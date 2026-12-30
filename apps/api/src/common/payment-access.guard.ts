import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Payment rung guard (Phase 15 #3 — "one-click pay from the magic link").
 *
 * Payments stay an AUTHENTICATED action: a `Bearer` header is verified
 * EXACTLY like `JwtAuthGuard` (an invalid/expired bearer 401s — the caller
 * tried to authenticate and is never silently downgraded to a guest rung).
 * The new arm: a request with NO Authorization header but WITH an `rt`
 * query parameter PRESENTED is admitted to the controller so the service
 * can verify the magic-link capability (verification needs the loaded
 * order/payment row, so it lives in the ladder, not the guard).
 *
 * Baselines this deliberately preserves:
 * - anonymous WITHOUT any presented `rt` → the byte-identical
 *   401 'Missing bearer token' envelope of session 47's pins (the
 *   service is never touched);
 * - anonymous WITH any `rt` presentation (junk, foreign, expired,
 *   repeated-key array transport) → the canonical 404 of session 133/135's
 *   no-oracle baseline, produced by the service-level verification.
 *
 * The guard checks PRESENCE only (`'rt' in req.query`), never validity —
 * a repeated `?rt=a&rt=b` arrives as an ARRAY pre-pipe (session-132 wire
 * truth), passes presence here, is String()-coerced by the global pipe,
 * and DENIES at the pure verifier.
 */
@Injectable()
export class PaymentAccessGuard extends JwtAuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.['authorization'] ?? '';
    if (header.startsWith('Bearer ')) {
      // A bearer attempt is a bearer attempt: valid attaches req.user,
      // invalid/expired keeps the untouched JwtAuthGuard 401 semantics.
      return super.canActivate(context);
    }
    if (req.query && 'rt' in req.query && req.query.rt != null) {
      return true; // capability presented — the service ladder verifies it
    }
    throw new UnauthorizedException('Missing bearer token');
  }
}

/**
 * Refund-LEDGER read rung (Phase 38 #4 — customer-side refund ledger).
 *
 * The audit trail was ADMIN-only (session 40); the receipt family's typed
 * guest proof `?contactEmail=` now unlocks it for the order's own customer
 * too, exactly like GET /orders/:id rung 3. So this guard extends
 * PaymentAccessGuard with ONE additional admission: an anonymous caller
 * that presents a `contactEmail` query parameter (PRESENCE only — the
 * normalized compare against the loaded row happens in the service ladder,
 * same in-memory doctrine as OrdersController.one).
 *
 * Every other baseline is INHERITED byte-identically from the parent:
 * - bearer attempt: strict JwtAuthGuard (invalid/expired 401, never
 *   downgraded — a failed auth is never silently reinterpreted as guest);
 * - anonymous WITH `rt`: admitted, verified against the payment's ORDER id
 *   by the service ladder;
 * - anonymous WITHOUT any proof: the untouched 401 'Missing bearer token'
 *   (pinned since session 47 and re-pinned by the receipt-envelope sweep's
 *   "refunds route sits OUTSIDE the payments bucket" leg).
 */
@Injectable()
export class RefundLedgerAccessGuard extends PaymentAccessGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string = req.headers?.['authorization'] ?? '';
    if (!header.startsWith('Bearer ') && req.query?.contactEmail != null) {
      return true; // typed guest proof presented — the ladder compares it
    }
    return super.canActivate(context);
  }
}
