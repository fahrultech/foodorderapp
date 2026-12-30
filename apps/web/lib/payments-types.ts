/**
 * Web mirror of the API's PaymentStatus enum (apps/api/src/payments/
 * payment.entity.ts). `failed` is terminal for the row — a retry is a NEW
 * intent; `refunded` means the FULL captured amount came back (partial
 * refunds stay `succeeded` and carry `refundedCents` underneath).
 */
export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

/**
 * One payment attempt against an order, as `POST /payments`,
 * `POST /payments/:id/capture` and `GET /orders/:orderId/payments` return
 * it. Amounts are integer cents (server-snapshots of order.totalCents —
 * never client input). `clientSecret` only exists on the create response.
 */
export interface PaymentAttempt {
  id: string;
  orderId: string;
  /** Gateway adapter that handled it ('mock' today; 'stripe'/'xendit' later). */
  provider: string;
  status: PaymentStatus;
  amountCents: number;
  /** ISO 4217 code of the snapshot (single-currency deployment: IDR). */
  currency: string;
  providerRef: string | null;
  failureReason: string | null;
  succeededAt: string | null;
  /** Cumulative cents refunded against this row (0 while nothing came back). */
  refundedCents: number;
  refundedAt: string | null;
  createdAt: string;
}

/**
 * Web mirror of one row of the API's `payment_refunds` audit table
 * (apps/api/src/payments/payment-refund.entity.ts) — one LANDED refund,
 * written in the SAME transaction as the balance update it explains.
 * Declined/errored attempts never appear. Amounts are integer cents.
 */
export interface PaymentRefundEntry {
  id: string;
  paymentId: string;
  /** Gateway adapter that executed the refund; snapshot like PaymentAttempt.provider. */
  provider: string;
  /** Provider-side refund ref (null when the adapter returned none). */
  providerRefundRef: string | null;
  /** THIS refund's amount in integer cents (partial refunds = multiple rows). */
  amountCents: number;
  /** Payment.refundedCents AFTER this row landed — the running balance. */
  refundedAfterCents: number;
  /** ISO timestamp of the landed refund (oldest-first in the response). */
  createdAt: string;
}
