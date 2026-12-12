import { EntityManager, LessThan, Repository } from 'typeorm';
import { Order, OrderCancelReason, OrderStatus } from './order.entity';
import { rowsOfQueryResult } from './stock-restock';

/**
 * Auto-cancel stale *pending* orders (roadmap Phase 5 — "Scheduled cron:
 * auto-cancel stale pending orders").
 *
 * A customer can place an order as a guest (checkout is open by design) and
 * simply walk away. Until a human acts on it, a `pending` order is not a
 * commitment — it holds prep capacity and (for stock-managed dishes) reserved
 * units hostage, and it pollutes the owner inbox with phantom demand. This
 * sweep drains that backlog: any order still in `pending` after the stale
 * window moves to `cancelled` through the single legal edge the status
 * machine allows out of `pending`. Reserved units are returned by the
 * CALLERS via `restockCancelledOrder` (service + cron script both do), not
 * here — this module stays plain, repository-shaped and dependency-free.
 *
 * Only `pending` is eligible on purpose. Once an owner has confirmed/started
 * an order, cancelling is a human decision the machine must never make, and
 * the customer already has their own self-cancel path (`OrdersService.cancel`).
 *
 * The logic is deliberately plain (a shared function taking a repository, no
 * Nest DI) so BOTH the cron runner script and the service can call the exact
 * same code — one implementation, no drift.
 */

/** Minutes after which an untouched `pending` order is considered abandoned. */
export const DEFAULT_STALE_ORDER_MINUTES = 45;
/** Max orders a single sweep run will touch, so a pathological backlog drains
 *  gradually instead of one unbounded query. */
export const DEFAULT_STALE_ORDER_BATCH = 500;

export interface StaleSweepOptions {
  /** Clock source — injectable so tests and the caller control "now". */
  now?: Date;
  /** Overrides `STALE_ORDER_MINUTES` for this call. */
  staleMinutes?: number;
  /** Overrides `STALE_ORDER_BATCH` for this call (max rows to cancel). */
  limit?: number;
  /** Called once per cancelled order (live SSE emit / logging hook). */
  onCancelled?: (order: Order) => void | Promise<void>;
  /** Pre-resolved config (used by the service wrapper); read from env otherwise. */
  config?: { staleMinutes: number; limit: number };
}

export interface StaleSweepReport {
  staleMinutes: number;
  /** ISO instant; an order is stale when createdAt < cutoff. */
  cutoff: string;
  /** Candidates selected this run (=== cancelled, since every candidate is cancelled). */
  scanned: number;
  cancelled: number;
  /** True when the run filled its whole batch — more stale rows likely remain, re-run to drain. */
  capped: boolean;
  orders: { id: string; code: string }[];
}

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Ops-tunable knobs without a redeploy, mirroring the rate-limit config style. */
export function resolveStaleSweepConfig(
  env: NodeJS.ProcessEnv = process.env,
): { staleMinutes: number; limit: number } {
  return {
    staleMinutes: positiveInt(env.STALE_ORDER_MINUTES, DEFAULT_STALE_ORDER_MINUTES),
    limit: positiveInt(env.STALE_ORDER_BATCH, DEFAULT_STALE_ORDER_BATCH),
  };
}

/**
 * Scan and cancel abandoned pending orders. Oldest-first, bounded per run.
 * `cancelledAt` is written-once (same policy as `OrdersService.applyStatus`) so
 * the tracking timeline keeps a true, non-overwritable cancel instant.
 *
 * `repo` is narrowed to `find | save` so callers can pass a full Repository, a
 * DataSource repository, or a test double.
 */
export async function runStaleOrderSweep(
  orders: Pick<Repository<Order>, 'find' | 'save'>,
  options: StaleSweepOptions = {},
): Promise<StaleSweepReport> {
  const cfg = options.config ?? resolveStaleSweepConfig();
  const staleMinutes = options.staleMinutes ?? cfg.staleMinutes;
  const limit = options.limit ?? cfg.limit;
  const now = options.now ?? new Date();
  const cutoff = new Date(now.getTime() - staleMinutes * 60_000);

  const candidates = await orders.find({
    where: { status: OrderStatus.PENDING, createdAt: LessThan(cutoff) },
    order: { createdAt: 'ASC' },
    take: limit,
    // Session 146 (Phase 17 eager audit): the sweep reads/writes order
    // SCALARS only (status, cancelledAt, code for the report, and the
    // stockDecrements jsonb COLUMN for restock). Dropping the eager items
    // ride saves the join AND two per-order cascade-diff SELECTs inside
    // save() (probe: 8 stmts per save with items loaded, 5 without) —
    // multiplied by a full batch of candidates.
    loadEagerRelations: false,
  });

  const cancelled: { id: string; code: string }[] = [];
  for (const order of candidates) {
    order.status = OrderStatus.CANCELLED;
    if (!order.cancelledAt) order.cancelledAt = now;
    // Cancel reason (roadmap Phase 20): the MACHINE knows its own reason —
    // every swept order carries `stale_timeout`, written-once alongside the
    // cancelledAt policy. A pre-set reason on a pending row is impossible
    // (only cancels write it), so this never overwrites a human's answer.
    if (!order.cancelReasonCode) order.cancelReasonCode = OrderCancelReason.STALE_TIMEOUT;
    await orders.save(order);
    cancelled.push({ id: order.id, code: order.code });
    await options.onCancelled?.(order);
  }

  return {
    staleMinutes,
    cutoff: cutoff.toISOString(),
    scanned: candidates.length,
    cancelled: cancelled.length,
    capped: candidates.length === limit && limit > 0,
    orders: cancelled,
  };
}

/**
 * Count the pending orders the sweep WOULD cancel at this instant, capped
 * only by the age floor itself (no batch cap — a backlog larger than
 * STALE_ORDER_BATCH must still be seen whole). The alert twin of the
 * candidate predicate above: `status = pending AND createdAt < cutoff`,
 * same enum literal, same naive-local timestamp column compared against a
 * JS cutoff (identical wire mechanics to LessThan(cutoff) — session 156's
 * wall-clock truth applies to BOTH paths the same way, so the alert number
 * and the sweep's drain set cannot disagree). One indexed statement (the
 * session-32 status + createdAt indexes); the `pending_backlog` alert rule
 * (Phase 26) reads it through `PendingBacklogObserver`.
 */
export async function countStalePending(
  manager: Pick<EntityManager, 'query'>,
  cutoff: Date,
): Promise<number> {
  // em.query SELECT shape is normalized through the shared tuple guard
  // (session 71: this driver hands DML-with-RETURNING as [rows, rowCount]).
  const rows = rowsOfQueryResult(
    await manager.query(
      `SELECT count(*)::int AS n FROM "orders" WHERE "status" = $1 AND "createdAt" < $2`,
      [OrderStatus.PENDING, cutoff],
    ),
  );
  return Number(rows[0]?.n ?? 0);
}
