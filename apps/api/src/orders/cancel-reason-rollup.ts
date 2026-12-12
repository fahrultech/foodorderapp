import { Repository } from 'typeorm';
import { blankToUndefined, clampToIntRange } from '../common/int-range';
import { Order, OrderCancelReason, OrderStatus } from './order.entity';

/**
 * Cancel-reason rollup (roadmap Phase 26 #1, API half).
 *
 * `cancelReasonCode`/`cancelReasonText` ship PER ORDER (session 165 wrote
 * them, phase 21 shows them on the customer receipt) but nobody could see
 * PATTERNS: this module aggregates cancelled orders by code over a bounded
 * window — one batched GROUP BY, consumed by the OWNER rung (scoped to the
 * restaurant, with the shared ownership gate) and the ADMIN rung (global).
 *
 * Wire truths baked into the shape:
 * - The window rides `cancelledAt` compared against the DB's OWN clock
 *   (`now() - make_interval(days => :days)`) so there is exactly ONE
 *   wall-clock source: a cancelled row with no `cancelledAt` cannot be
 *   placed in a time window at all and is honestly excluded.
 * - The aggregate runs through a QueryBuilder, which NEVER rides the eager
 *   `Order.items` relation (session 144/146 rule for orders-repo reads):
 *   one statement, no join, no N+1 — pinned live smoke-free by the unit
 *   spec and by the query-surface registry regexes.
 * - `cancelReasonCode` is nullable by contract (a bare cancel records
 *   NULL); the rollup keeps NULL as its own bucket so
 *   `cancelledTotal === SUM(items[].count)` can never hide unclassified
 *   cancels. Ordering is count DESC, then code ASC with the NULL bucket
 *   last AMONG COUNT TIES (count remains the primary pattern signal).
 * - DI-free by design (session 122/133 pattern): unit-specable and
 *   AST-referenceable by the query-surface audit registry.
 */

export const DEFAULT_CANCEL_ROLLUP_DAYS = 30;
export const MIN_CANCEL_ROLLUP_DAYS = 1;
export const MAX_CANCEL_ROLLUP_DAYS = 365;

export interface CancelReasonRollupItem {
  /** Controlled code from `OrderCancelReason`; NULL = no reason recorded. */
  code: OrderCancelReason | null;
  count: number;
  /** Newest cancel of this code inside the window (ISO instant). */
  lastCancelledAt: string | null;
}

export interface CancelReasonRollup {
  /** The RESOLVED window in days (what was actually applied). */
  windowDays: number;
  cancelledTotal: number;
  items: CancelReasonRollupItem[];
}

/** Raw driver row: bigint COUNT arrives as a string, timestamp as a Date. */
interface RollupRow {
  code: string | null;
  cnt: string | number;
  latest: Date | string | null;
}

/**
 * Closed-range guard for the window (the second rung; the DTO owns the
 * loud 400 on the wire). Direct service callers and any future cron
 * consumer can only ever land 1..365 days — junk collapses to the default,
 * never to an unbounded scan.
 */
export function resolveCancelRollupDays(raw: unknown): number {
  return clampToIntRange(
    blankToUndefined(raw),
    MIN_CANCEL_ROLLUP_DAYS,
    MAX_CANCEL_ROLLUP_DAYS,
    DEFAULT_CANCEL_ROLLUP_DAYS,
  );
}

/**
 * Pure row-normalizer, unit-tested directly: string bigint counts become
 * numbers, the driver Date becomes an ISO instant, the NULL-code bucket
 * survives as `code: null`, and the deterministic order (count DESC, code
 * ASC with NULL last) makes the response byte-stable for e2e pins.
 */
export function shapeCancelRollup(
  rows: RollupRow[],
  windowDays: number,
): CancelReasonRollup {
  const items: CancelReasonRollupItem[] = [];
  let cancelledTotal = 0;
  for (const row of rows) {
    const count = Number(row.cnt) || 0;
    cancelledTotal += count;
    const code =
      row.code === null || row.code === undefined
        ? null
        : (String(row.code) as OrderCancelReason);
    const latest =
      row.latest instanceof Date
        ? row.latest.toISOString()
        : row.latest === null || row.latest === undefined || row.latest === ''
          ? null
          : new Date(String(row.latest)).toISOString();
    items.push({ code, count, lastCancelledAt: latest });
  }
  items.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.code === null && b.code === null) return 0;
    if (a.code === null) return 1;
    if (b.code === null) return -1;
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  });
  return { windowDays, cancelledTotal, items };
}

/**
 * THE one batched statement behind both rungs. `restaurantId` present =
 * owner-scoped; absent = platform-wide (ADMIN). Returns the shaped rollup.
 */
export async function rollupCancelReasons(
  orders: Repository<Order>,
  opts: { days: number; restaurantId?: string },
): Promise<CancelReasonRollup> {
  const qb = orders
    .createQueryBuilder('o')
    .select('o.cancelReasonCode', 'code')
    .addSelect('COUNT(1)', 'cnt')
    .addSelect('MAX(o.cancelledAt)', 'latest')
    .where('o.status = :cancelled', { cancelled: OrderStatus.CANCELLED })
    .andWhere("o.cancelledAt >= now() - make_interval(days => :days)", {
      days: opts.days,
    });
  if (opts.restaurantId !== undefined) {
    qb.andWhere('o.restaurantId = :restaurantId', {
      restaurantId: opts.restaurantId,
    });
  }
  qb.groupBy('o.cancelReasonCode');
  const rows = await qb.getRawMany<RollupRow>();
  return shapeCancelRollup(rows, opts.days);
}
