/**
 * Payout ledger arithmetic (Phase 19, session 156) — pure functions, no DI.
 * Money is integer cents everywhere (the repo-wide rule); commission lives
 * in INTEGER BASIS POINTS on the restaurant (1 bp = 0.01%).
 */

/** Upper commission bound, mirrored by the DB CHECK CHK_restaurants_commission_bps. */
export const MAX_COMMISSION_BPS = 3000;

/**
 * Commission for a gross amount: round-half-up of grossCents x bps / 10000.
 * Rounding is a CLOSE-TIME decision frozen into the ledger row — a later
 * commissionBps change never rewrites history. grossCents is a SUM of
 * integer cents (never negative), so Math.round is exactly "half up" here.
 */
export function commissionForCents(grossCents: number, commissionBps: number): number {
  return Math.round((grossCents * commissionForCentsGuard(commissionBps)) / 10000);
}

/** Defensive clamp for the arithmetic path; the DTO/DB own the real bounds. */
function commissionForCentsGuard(commissionBps: number): number {
  if (!Number.isInteger(commissionBps) || commissionBps < 0) return 0;
  return commissionBps > MAX_COMMISSION_BPS ? MAX_COMMISSION_BPS : commissionBps;
}
