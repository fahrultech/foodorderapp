import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Receipt claim support (docs/ROADMAP.md Phase 24 #1, session 187).
 *
 * Register-time adoption of guest receipts needs two schema facts:
 * 1. `claim` joins the append-only audit source vocabulary — the register
 *    flow writes one `order_status_audits` row per adopted order (from == to,
 *    the claim never moves a status). Same rebuild pattern as every prior
 *    CHECK-domain extension: drop + re-add the named constraint; applied
 *    rows are never edited.
 * 2. The adoption UPDATE runs per signup over "guest orders for one proof
 *    email" — a PARTIAL index on contactEmail (live guest rows only) keeps
 *    it an index probe instead of an orders-wide scan, and stays tiny as
 *    claimed rows leave the predicate.
 *
 * down(): reverting the CHECK while `claim` rows exist would fail loudly
 * (the constraint validates existing rows) — intentional: shipped history
 * is never silently destroyed, same doctrine as CapOrderNote.
 */
export class AddReceiptClaim1796711800000 implements MigrationInterface {
  name = 'AddReceiptClaim1796711800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "order_status_audits" DROP CONSTRAINT "CHK_order_status_audits_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_audits" ADD CONSTRAINT "CHK_order_status_audits_source" CHECK ("source" IN ('owner','admin','driver','customer','stale_sweep','claim'))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_orders_contactEmail_guest" ON "orders" ("contactEmail") WHERE "userId" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_orders_contactEmail_guest"`);
    await queryRunner.query(
      `ALTER TABLE "order_status_audits" DROP CONSTRAINT "CHK_order_status_audits_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "order_status_audits" ADD CONSTRAINT "CHK_order_status_audits_source" CHECK ("source" IN ('owner','admin','driver','customer','stale_sweep'))`,
    );
  }
}
