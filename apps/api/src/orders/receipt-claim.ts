import { EntityManager } from 'typeorm';
import { normalizeContactEmail } from './orders.service';
import { rowsOfQueryResult } from './stock-restock';

/**
 * Receipt claim — register-time adoption of guest orders (docs/ROADMAP.md
 * Phase 24 #1).
 *
 * A guest checkout stores its `contactEmail` as the receipt proof. When
 * someone later REGISTERS with that same email, the new account adopts the
 * orphaned guest orders: `userId NULL -> new id`, so they appear in
 * `/orders/my`, the GDPR export and every bearer rung exactly like orders
 * the account placed directly (history parity). One append-only
 * `order_status_audits` row per adopted order (source `claim`,
 * from == to == the order's live status) records WHO moved WHAT.
 *
 * Doctrines this file deliberately honors:
 * - THE PROOF IS THE REGISTRATION ITSELF. The claim compares only against
 *   the email the caller just used to create an account — the same
 *   knowledge contract the guest receipt read runs on (session 76: exact
 *   normalized contact-email match unlocks). `claimGuestOrdersForEmail`
 *   is NEVER exposed as an HTTP surface: the register response is constant
 *   regardless of how many orders moved, so no email-existence oracle is
 *   added anywhere (no-oracle, session 76/135).
 * - CAS on `userId IS NULL`: a row that already belongs to an account is
 *   untouchable — two registrations can never race an order between them,
 *   and re-registering a taken email (409 long before this code runs)
 *   stays inert.
 * - `normalizeContactEmail` is the SAME single function the checkout write
 *   path and the read ladder use, so casing/whitespace can never drift —
 *   the claim fires exactly for emails that already pass rung 3.
 * - The receipt READ doctrine ("proof never becomes a SQL predicate",
 *   query-surface-audit REGISTRY `OrdersController.one`) is about the
 *   ladder: the email must not turn GET /orders/:id into a search. This is
 *   the opposite direction — a write at account creation over the caller's
 *   own proof, on a bounded, indexed, constant-response path.
 *
 * Deliberately plain (a shared function over an EntityManager, no Nest DI),
 * same philosophy as stock-restock.ts / stale-order-sweep.ts, so the HTTP
 * register path and any future backfill script run the exact same code.
 * Session-71 trap pinned: DML-with-RETURNING comes back as a
 * `[rows, rowCount]` TUPLE on this stack — normalize via rowsOfQueryResult.
 */

/** Identity of one adopted order — what the caller (and logs) may know. */
export interface ClaimedOrderRef {
  id: string;
  code: string;
  status: string;
}

/**
 * Abuse guard, not a happy-path limit: adoption runs INSIDE the register
 * transaction, so a mailbox stamped onto thousands of guest orders could
 * otherwise make the signup pay for thousands of audit inserts. Orders
 * beyond the cap simply stay guest-owned (the receipts still read on the
 * proof rungs; the claim stays correct, just batch-capped).
 */
export const MAX_CLAIM_ORDERS_PER_REGISTER = 200;

/**
 * Adopt every guest order whose stored contact email equals (normalized)
 * `email`, as one unit of work. Returns the moved rows in arbitrary order.
 * Zero matches -> zero statements beyond the one UPDATE probe, empty list.
 */
export async function claimGuestOrdersForEmail(
  em: EntityManager,
  userId: string,
  email: string,
): Promise<ClaimedOrderRef[]> {
  const normalized = normalizeContactEmail(email);
  // Defensive: a caller without a usable email claims nothing (register's
  // DTO already rejects non-emails; scripts must not be able to NULL-match).
  if (!normalized) return [];

  // The partial index IDX_orders_contactEmail_guest (WHERE "userId" IS
  // NULL) serves this predicate. The id IN (SELECT ... LIMIT) cap keeps the
  // whole unit of work bounded; the outer predicates stay duplicated so
  // the statement is still a correct no-cap claim if the cap is raised.
  const updated = await em.query(
    `UPDATE orders SET "userId" = $1
     WHERE "userId" IS NULL AND "contactEmail" = $2
       AND id IN (
         SELECT id FROM orders
         WHERE "userId" IS NULL AND "contactEmail" = $2
         LIMIT $3
       )
     RETURNING id, code, "status"`,
    [userId, normalized, MAX_CLAIM_ORDERS_PER_REGISTER],
  );
  const rows = rowsOfQueryResult(updated) as Array<Record<string, unknown>>;

  const claimed: ClaimedOrderRef[] = [];
  for (const row of rows) {
    const id = String(row.id);
    const status = String(row.status);
    // Append-only ledger entry: claiming never moved the order through a
    // status, so from == to. Actor = the brand-new customer; the email
    // snapshot keeps the audit legible after an erasure clears the FK.
    // Distinct params per column — $1 is the ORDER id and must never be
    // bound into the USER-FK slot (live-smoke caught the reuse, session 187).
    await em.query(
      `INSERT INTO order_status_audits
         ("orderId", "fromStatus", "toStatus", "source", "actorUserId", "actorRole", "actorEmail")
       VALUES ($1, $2, $2, 'claim', $3, 'customer', $4)`,
      [id, status, userId, normalized],
    );
    claimed.push({ id, code: String(row.code), status });
  }
  return claimed;
}
