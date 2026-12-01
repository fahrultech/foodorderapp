import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Owner payout ledger (docs/ROADMAP.md Phase 19, Product loop, session 156):
 *  1. `restaurants.commissionBps` — the platform commission for the restaurant
 *     in INTEGER BASIS POINTS (0..3000 = 0%..30%; the CHECK mirrors the DTO
 *     bounds so a bypassed validation can never store nonsense). DEFAULT 0:
 *     every seeded/legacy row closes net == gross until an admin sets a rate.
 *     `select: false` on the entity keeps it OUT of every default read — the
 *     commission contract is never public payload.
 *  2. `restaurant_payouts` — the APPEND-ONLY ledger. Money triangle and
 *     snapshot shape are DB-enforced: net == gross - commission, the id
 *     snapshot is a jsonb ARRAY, and orderCount == its length. The UNIQUE
 *     (restaurantId, periodStart, periodEnd) triple is the concurrent
 *     re-close backstop; PayoutsService additionally refuses any OVERLAPPING
 *     window, so one completed order can never ride two payouts.
 *
 * Timestamps are `timestamp` (no time zone) on purpose: the window bounds
 * must live in the SAME domain as orders.completedAt, which is a naive
 * column since InitSchema.
 */
export class AddPayoutLedger1796089200000 implements MigrationInterface {
  name = 'AddPayoutLedger1796089200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "restaurants" ADD "commissionBps" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurants" ADD CONSTRAINT "CHK_restaurants_commission_bps" CHECK ("commissionBps" >= 0 AND "commissionBps" <= 3000)`,
    );
    await queryRunner.query(`
      CREATE TABLE "restaurant_payouts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "restaurantId" uuid NOT NULL,
        "periodStart" TIMESTAMP NOT NULL,
        "periodEnd" TIMESTAMP NOT NULL,
        "grossCents" integer NOT NULL,
        "commissionCents" integer NOT NULL,
        "netCents" integer NOT NULL,
        "orderCount" integer NOT NULL,
        "orderIds" jsonb NOT NULL,
        "closedById" uuid NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_restaurant_payouts_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_restaurant_payouts_window" UNIQUE ("restaurantId", "periodStart", "periodEnd"),
        CONSTRAINT "CHK_restaurant_payouts_window_ordered" CHECK ("periodEnd" > "periodStart"),
        CONSTRAINT "CHK_restaurant_payouts_gross_cents" CHECK ("grossCents" >= 0),
        CONSTRAINT "CHK_restaurant_payouts_commission_cents" CHECK ("commissionCents" >= 0 AND "commissionCents" <= "grossCents"),
        CONSTRAINT "CHK_restaurant_payouts_net_triangle" CHECK ("netCents" = "grossCents" - "commissionCents"),
        CONSTRAINT "CHK_restaurant_payouts_order_count" CHECK ("orderCount" >= 0),
        CONSTRAINT "CHK_restaurant_payouts_order_ids_array" CHECK (jsonb_typeof("orderIds") = 'array'),
        CONSTRAINT "CHK_restaurant_payouts_order_ids_count" CHECK ("orderCount" = jsonb_array_length("orderIds")),
        CONSTRAINT "FK_restaurant_payouts_restaurantId" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_restaurant_payouts_closedById" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "restaurant_payouts"`);
    await queryRunner.query(
      `ALTER TABLE "restaurants" DROP CONSTRAINT "CHK_restaurants_commission_bps"`,
    );
    await queryRunner.query(
      `ALTER TABLE "restaurants" DROP COLUMN "commissionBps"`,
    );
  }
}
