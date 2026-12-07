import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kitchen-note length cap (docs/ROADMAP.md Phase 22, session 179).
 *
 * `orders.note` shipped as an uncapped `text` column; the ONLY size guard
 * on the write path was the transport-level 413 (a ~100 KB body limit),
 * so a several-KB instruction stored happily and shipped to every
 * display surface (receipt hero card, kitchen board, driver handoff).
 * This narrows the column to varchar(500) — the same width the
 * `CreateOrderDto` validator (@MaxLength of the shared
 * ORDER_NOTE_MAX_LENGTH constant) and the checkout textarea now enforce.
 *
 * text -> varchar(500) is a plain constrained cast: Postgres rejects it
 * only if an EXISTING row exceeds the cap (none can arrive over the
 * capped wire; the seed notes are short). No CHECK, no backfill, no
 * index — the width is the constraint. The generator was deliberately
 * NOT used: its diff also wanted to rebuild every migration-only FK/CHECK
 * and the trgm indexes the entities do not describe (destructive for the
 * gin opclasses) — same hand-written doctrine as AddOrderCancelReason.
 */
export class CapOrderNote1796624255606 implements MigrationInterface {
  name = 'CapOrderNote1796624255606';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" ALTER COLUMN "note" TYPE character varying(500)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" ALTER COLUMN "note" TYPE text`);
  }
}
