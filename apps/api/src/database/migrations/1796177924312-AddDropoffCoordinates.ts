import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Drop-off map pins (docs/ROADMAP.md Phase 19 UX follow-up, session 160).
 *
 * Two coordinated changes:
 *  1. `delivery_addresses.latitude`/`longitude` — the OPTIONAL WGS84 pin a
 *     customer attaches to a saved address (the address stays valid TEXT
 *     without it). Same decimal-degree pair the storefront map already uses
 *     for restaurants (`AddRestaurantCoordinates`).
 *  2. `orders.dropoffLatitude`/`dropoffLongitude` — an IMMUTABLE snapshot of
 *     that pair copied onto the order at create time when a saved address is
 *     chosen, so a receipt plots where the food actually went even after the
 *     book is edited later. NULL for guest free-text orders and for
 *     coordinate-less saved rows.
 *
 * CHECK domains mirror the shared `common/map-coordinates.ts` bounds exactly
 * (`-90..90` / `-180..180`), each column checked independently so a raw-SQL
 * half pair — blocked at the service layer — still cannot produce
 * out-of-earth geometry. No backfill: existing rows/orders simply stay NULL
 * and the receipt renders the honest-note / single-pin branch for them.
 */
export class AddDropoffCoordinates1796177924312 implements MigrationInterface {
  name = 'AddDropoffCoordinates1796177924312';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" ADD COLUMN "latitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" ADD COLUMN "longitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" ADD CONSTRAINT "CHK_delivery_addresses_latitude_range" CHECK ("latitude" IS NULL OR ("latitude" BETWEEN -90 AND 90))`,
    );
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" ADD CONSTRAINT "CHK_delivery_addresses_longitude_range" CHECK ("longitude" IS NULL OR ("longitude" BETWEEN -180 AND 180))`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN "dropoffLatitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN "dropoffLongitude" double precision NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "CHK_orders_dropoff_latitude_range" CHECK ("dropoffLatitude" IS NULL OR ("dropoffLatitude" BETWEEN -90 AND 90))`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "CHK_orders_dropoff_longitude_range" CHECK ("dropoffLongitude" IS NULL OR ("dropoffLongitude" BETWEEN -180 AND 180))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "CHK_orders_dropoff_longitude_range"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "CHK_orders_dropoff_latitude_range"`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "dropoffLongitude"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN "dropoffLatitude"`);
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" DROP CONSTRAINT "CHK_delivery_addresses_longitude_range"`,
    );
    await queryRunner.query(
      `ALTER TABLE "delivery_addresses" DROP CONSTRAINT "CHK_delivery_addresses_latitude_range"`,
    );
    await queryRunner.query(`ALTER TABLE "delivery_addresses" DROP COLUMN "longitude"`);
    await queryRunner.query(`ALTER TABLE "delivery_addresses" DROP COLUMN "latitude"`);
  }
}
