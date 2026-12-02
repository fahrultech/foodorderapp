import { rowsOfQueryResult } from '../orders/stock-restock';

/**
 * Cross-table integrity audit (Phase 20 Ops item, session 163).
 *
 * The schema's FKs and CHECKs already prevent single-table corruption, but
 * nothing today continuously checks the CROSS-TABLE promises the services
 * maintain only by convention: every order has lines, every line's dish
 * belongs to the ordering restaurant, terminal statuses carry their
 * timestamps, restock markers agree with status, and the money ladder
 * (SUM(lines) = subtotal, subtotal - discount + fee = total) still adds up.
 * A migration bug, a hand-edit with psql, or a future code regression that
 * writes two tables in two transactions is silent until a customer sees a
 * wrong receipt — this scanner makes it loud instead.
 *
 * Contract style follows the two established runners: the pure logic lives
 * HERE (one implementation, zero Nest imports) and is shared by BOTH
 * GET /admin/integrity and the standalone `ops/integrity-audit.sh` cron —
 * exactly the restock-repair pattern (script + admin route on the same
 * function). Exit-code classes mirror alert-scan:
 *   0 = clean · 1 = findings · 2 = the SCAN ITSELF broke
 * ("the building is on fire" must never page like "the smoke detector is
 * broken", and a broken probe must never read as healthy).
 *
 * Design rules this file owns:
 * - Every probe is SELECT-only: safe to run on a live DB, on top of a live
 *   API, repeatedly, at any hour. No writes, no locks beyond plain reads.
 * - One `bodySql` per invariant; the COUNT and the capped SAMPLE queries are
 *   BOTH derived from it, so a reported count and its samples can never
 *   drift apart (same predicate doctrine as the ORPHAN_WHERE fragment in
 *   stock-restock-repair.ts).
 * - Every body selects the violating row's own PK as the first column
 *   (`id`), which is what the sample ORDER BY pins on.
 * - Column names are DOUBLE-QUOTED: this schema is camelCase and psql folds
 *   unquoted identifiers to lowercase.
 * - A probe that ERRORS (missing relation, permission) marks its entry
 *   `count: null, error: <message>` and the whole report becomes `broken` —
 *   partial visibility is still useful to an operator, but it can never
 *   collapse to "clean".
 */

/** Minimal surface the audit needs — EntityManager, DataSource and test
 *  stubs all satisfy it. `query` results are normalized through
 *  rowsOfQueryResult, so the [rows, rowCount] tuple shape is handled. */
export interface IntegritySqlRunner {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export const DEFAULT_INTEGRITY_RESTOCK_GRACE_MINUTES = 120;
export const DEFAULT_INTEGRITY_SAMPLE_CAP = 10;
export const MAX_INTEGRITY_SAMPLE_CAP = 100;

export interface IntegrityConfig {
  /** restock_backlog_overdue only: how long a cancelled order may sit
   *  unrestocked before the nightly audit calls it overdue. Deliberately
   *  far above RESTOCK_REPAIR_GRACE_MINUTES (10): the repair timer drains
   *  healthy orphans within ~40 min, so anything older than 2h means the
   *  repair chain itself died — a finding the alerts (which reset on
   *  restart) could have missed. */
  restockGraceMinutes: number;
  /** per-invariant sample cap on returned violating ids. */
  sampleCap: number;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && Number.isInteger(n) && n > 0 ? n : fallback;
}

export function resolveIntegrityConfig(
  env: NodeJS.ProcessEnv = process.env,
): IntegrityConfig {
  return {
    restockGraceMinutes: positiveInt(
      env.INTEGRITY_RESTOCK_GRACE_MINUTES,
      DEFAULT_INTEGRITY_RESTOCK_GRACE_MINUTES,
    ),
    // Clamped: an absurd cap would turn the sample query into a dump.
    sampleCap: Math.min(
      positiveInt(env.INTEGRITY_SAMPLE_CAP, DEFAULT_INTEGRITY_SAMPLE_CAP),
      MAX_INTEGRITY_SAMPLE_CAP,
    ),
  };
}

/** $1 is bound to restockGraceMinutes for probes that declare usesGrace. */
export interface IntegrityInvariant {
  id: string;
  description: string;
  /** Violating-row SELECT. First column MUST be the row PK (`id`). */
  bodySql: string;
  usesGrace?: boolean;
}

export const INTEGRITY_INVARIANTS: IntegrityInvariant[] = [
  {
    id: 'order_without_items',
    description: 'orders with zero order_items rows (a receipt that renders nothing)',
    bodySql: `SELECT o.id, o.code, o.status, o."createdAt"
       FROM orders o
       WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi."orderId" = o.id)`,
  },
  {
    id: 'foreign_dish_line',
    description:
      'order_items whose menu dish belongs to a DIFFERENT restaurant than the order',
    bodySql: `SELECT oi.id, oi."orderId", o.code AS "orderCode", oi."menuItemId",
          m."restaurantId" AS "dishRestaurantId", o."restaurantId" AS "orderRestaurantId"
       FROM order_items oi
       JOIN menu_items m ON m.id = oi."menuItemId"
       JOIN orders o ON o.id = oi."orderId"
       WHERE m."restaurantId" <> o."restaurantId"`,
  },
  {
    id: 'promo_usage_without_order',
    description: 'promo_usages whose orderId matches no order (redemptions with no receipt)',
    bodySql: `SELECT pu.id, pu."orderId", pu."promoId"
       FROM promo_usages pu
       LEFT JOIN orders o ON o.id = pu."orderId"
       WHERE o.id IS NULL`,
  },
  {
    id: 'terminal_status_without_timestamp',
    description:
      'orders in a terminal status missing its step timestamp (completed without completedAt, cancelled without cancelledAt)',
    bodySql: `SELECT o.id, o.code, o.status, o."completedAt", o."cancelledAt"
       FROM orders o
       WHERE (o.status = 'completed' AND o."completedAt" IS NULL)
          OR (o.status = 'cancelled' AND o."cancelledAt" IS NULL)`,
  },
  {
    id: 'payment_without_order',
    description: 'payments whose orderId matches no order (money with no receipt)',
    bodySql: `SELECT p.id, p."orderId", p.status, p."amountCents"
       FROM payments p
       LEFT JOIN orders o ON o.id = p."orderId"
       WHERE o.id IS NULL`,
  },
  {
    id: 'review_off_non_completed',
    description: 'reviews whose order is missing or not in status completed',
    bodySql: `SELECT r.id, r."orderId", r.rating, o.code AS "orderCode", o.status
       FROM reviews r
       LEFT JOIN orders o ON o.id = r."orderId"
       WHERE o.id IS NULL OR o.status <> 'completed'`,
  },
  {
    id: 'restock_marker_without_cancel',
    description:
      'orders carrying a stockRestockedAt marker while NOT cancelled (units returned with no cancel to return them for)',
    bodySql: `SELECT o.id, o.code, o.status, o."stockRestockedAt"
       FROM orders o
       WHERE o."stockRestockedAt" IS NOT NULL AND o.status <> 'cancelled'`,
  },
  {
    id: 'restock_backlog_overdue',
    description:
      'cancelled orders past the grace window with a non-empty decrement snapshot still awaiting stock return (the repair chain is stuck)',
    usesGrace: true,
    // Same predicate shape as the session-73 orphan scan (jsonb_array_length
    // folds "present AND non-empty"; a NULL snapshot is NOT an orphan).
    bodySql: `SELECT o.id, o.code, o."updatedAt"
       FROM orders o
       WHERE o.status = 'cancelled'
         AND o."stockRestockedAt" IS NULL
         AND jsonb_array_length(o."stockDecrements") > 0
         AND o."updatedAt" < now() - ($1 * interval '1 minute')`,
  },
  {
    id: 'order_total_mismatch',
    description:
      'orders whose totalCents <> subtotalCents - discountCents + deliveryFeeCents (the create-time money ladder no longer adds up)',
    bodySql: `SELECT o.id, o.code, o."subtotalCents", o."discountCents",
          o."deliveryFeeCents", o."totalCents"
       FROM orders o
       WHERE o."totalCents" <> o."subtotalCents" - o."discountCents" + o."deliveryFeeCents"`,
  },
  {
    id: 'subtotal_mismatch',
    description:
      'orders whose subtotalCents <> SUM(quantity * unitPriceCents) over their own lines',
    bodySql: `SELECT o.id, o.code, o."subtotalCents", s."linesCents"
       FROM orders o
       JOIN (SELECT "orderId", SUM(quantity * "unitPriceCents") AS "linesCents"
               FROM order_items GROUP BY "orderId") s ON s."orderId" = o.id
       WHERE o."subtotalCents" <> s."linesCents"`,
  },
];

export interface IntegrityInvariantResult {
  id: string;
  description: string;
  /** Violating rows. null when the PROBE itself failed (see error). */
  count: number | null;
  /** Up to config.sampleCap violating rows (empty when count is 0 or null). */
  samples: Array<Record<string, unknown>>;
  /** Probe failure message; null on a healthy probe. */
  error: string | null;
}

export type IntegrityStatus = 'clean' | 'violations' | 'broken';

export interface IntegrityAuditReport {
  generatedAt: string;
  status: IntegrityStatus;
  /** Convenience mirror of status === 'clean'. */
  ok: boolean;
  /** Sum of readable counts. A broken probe contributes 0 — status carries
   *  the break instead of fabricating an arithmetic blend of junk. */
  totalViolations: number;
  config: { restockGraceMinutes: number; sampleCap: number };
  invariants: IntegrityInvariantResult[];
}

/** COUNT arm from the SAME bodySql the samples come from. */
function countSqlFor(bodySql: string): string {
  return `SELECT COUNT(1) AS cnt FROM (${bodySql}) q`;
}

/** Sample arm: ORDER BY q.id keeps the cap deterministic across runs
 *  (uuid PKs, insertion order is irrelevant). The cap is an internally
 *  resolved integer, clamped by resolveIntegrityConfig — never user text. */
function sampleSqlFor(bodySql: string, cap: number): string {
  return `SELECT * FROM (${bodySql}) q ORDER BY q.id LIMIT ${cap}`;
}

async function probeInvariant(
  runner: IntegritySqlRunner,
  inv: IntegrityInvariant,
  config: IntegrityConfig,
): Promise<IntegrityInvariantResult> {
  const params = inv.usesGrace ? [config.restockGraceMinutes] : [];
  try {
    const countRows = rowsOfQueryResult(
      await runner.query(countSqlFor(inv.bodySql), params),
    );
    // bigint columns arrive from pg as STRINGS — Number() is the honest read.
    const count = Number((countRows[0] as Record<string, unknown> | undefined)?.cnt ?? 0);
    const samples =
      count > 0 ? rowsOfQueryResult(await runner.query(sampleSqlFor(inv.bodySql, config.sampleCap), params)) : [];
    return {
      id: inv.id,
      description: inv.description,
      count: Number.isFinite(count) ? count : 0,
      samples,
      error: null,
    };
  } catch (err) {
    return {
      id: inv.id,
      description: inv.description,
      count: null,
      samples: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Runs every invariant and folds the results into one report. Probes run
 * concurrently against the caller's pool; any probe error downgrades the
 * whole report to 'broken' while still returning the healthy probes' rows
 * (an operator seeing one broken detector should also see whether the
 * others found fire).
 */
export async function runIntegrityAudit(
  runner: IntegritySqlRunner,
  config: IntegrityConfig = resolveIntegrityConfig(),
): Promise<IntegrityAuditReport> {
  const invariants = await Promise.all(
    INTEGRITY_INVARIANTS.map((inv) => probeInvariant(runner, inv, config)),
  );
  const broken = invariants.some((i) => i.count === null);
  const totalViolations = invariants.reduce(
    (n, i) => n + (typeof i.count === 'number' ? i.count : 0),
    0,
  );
  const status: IntegrityStatus = broken
    ? 'broken'
    : totalViolations > 0
      ? 'violations'
      : 'clean';
  return {
    generatedAt: new Date().toISOString(),
    status,
    ok: status === 'clean',
    totalViolations,
    config,
    invariants,
  };
}

/** Scheduler contract: broken scan outranks findings outranks silence. */
export function integrityExitCode(report: IntegrityAuditReport): 0 | 1 | 2 {
  if (report.status === 'broken') return 2;
  return report.totalViolations > 0 ? 1 : 0;
}
