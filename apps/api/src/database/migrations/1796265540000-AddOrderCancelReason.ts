import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Order cancellation reason (docs/ROADMAP.md Phase 20, session 165).
 *
 * The four paths into `cancelled` (customer self-cancel, owner portal,
 * ADMIN backdoor, stale sweep) record WHO and THROUGH-WHICH-source in
 * `order_status_audits` but never WHY. Two nullable columns on the order:
 *
 *  1. `cancelReasonCode`  — controlled vocabulary; the CHECK domain lists
 *     exactly the `OrderCancelReason` enum values from order.entity.ts.
 *     Kept as varchar + CHECK (like the status-audit source column), NOT a
 *     native pg enum: adding/removing reasons must stay a one-line migration.
 *  2. `cancelReasonText`  — optional free-text detail (varchar 255), erased
 *     on account deletion like `note`; the code survives erasure.
 *
 * No backfill: every existing row (including the seeded cancelled orders)
 * stays NULL/NULL — a NULL reason means "no reason was recorded", never
 * "no reason existed". The stale sweep stamps `stale_timeout` going
 * forward; human paths may carry a reason or stay bare.
 */
export class AddOrderCancelReason1796265540000 implements MigrationInterface {
  name = 'AddOrderCancelReason1796265540000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN "cancelReasonCode" character varying(24) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN "cancelReasonText" character varying(255) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "CHK_orders_cancel_reason_code" CHECK ("cancelReasonCode" IS NULL OR ("cancelReasonCode" IN ('customer_request','out_of_stock','restaurant_closed','payment_failed','delivery_issue','suspected_fraud','stale_timeout','other')))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "CHK_orders_cancel_reason_code"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "cancelReasonText"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "cancelReasonCode"`);
  }
}
