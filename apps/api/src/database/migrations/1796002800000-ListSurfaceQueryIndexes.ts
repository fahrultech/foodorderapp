import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase 17 (session 150): query-logger audit of the remaining list surfaces
 * (docs/PERFORMANCE.md, "List-surface query-logger audit"). Bracketed windows
 * against a scratch DB inflated to 4k orders / 4k reviews / 1.5M favorites /
 * 156k menu items — statements pulled verbatim from `log_statement='all'` and
 * EXPLAINed before/after — caught three indexless sorts:
 *
 * 1. ADMIN GET /admin/overview recent-orders page (OrdersService-less plain
 *    repo find): ORDER BY createdAt DESC LIMIT 20 planned as a Seq Scan +
 *    top-N heapsort over the WHOLE orders table every request.
 *    IDX_orders_createdAt turns it into a backward index scan stopping at the
 *    LIMIT (4.5ms -> 0.16ms on the scratch DB).
 * 2. GET /users/me/favorites: WHERE userId ORDER BY createdAt DESC rode only
 *    the UNIQUE (userId, menuItemId) prefix — predicate served, sort NOT
 *    (20.7ms full-sort of every heart on the 1.5M-row scratch table).
 *    IDX_user_favorites_userId_createdAt serves both halves (9.6ms).
 * 3. GET /restaurants/:id/reviews (public feed page): the single-column
 *    IDX_reviews_restaurantId served the predicate but materialised + sorted
 *    the restaurant's ENTIRE review set per request (4.0ms); replaced by
 *    IDX_reviews_restaurantId_createdAt — backward scan straight into the
 *    LIMIT/OFFSET window (0.17ms, order-free). The single-column index is
 *    dropped: the composite's leftmost prefix covers restaurantId-only
 *    predicates (the recomputeRating COUNT and the delete paths), so write
 *    amplification stays flat.
 *
 * The owner menu list was audited too and is an explicit NO-CHANGE: its
 * groups-IN + items queries are already constant 2-statement and the items
 * scan (restaurantId equality over ~1000 rows, ORDER BY category,name)
 * measures 5.4ms with or without a candidate (restaurantId, category, name)
 * composite — the planner refuses the composite at that row width — so no
 * index ships for it this session (recorded in PERFORMANCE.md).
 */
export class ListSurfaceQueryIndexes1796002800000 implements MigrationInterface {
  name = 'ListSurfaceQueryIndexes1796002800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_orders_createdAt" ON "orders" ("createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_user_favorites_userId_createdAt" ON "user_favorites" ("userId", "createdAt") `,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_reviews_restaurantId"`);
    await queryRunner.query(
      `CREATE INDEX "IDX_reviews_restaurantId_createdAt" ON "reviews" ("restaurantId", "createdAt") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_reviews_restaurantId_createdAt"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_reviews_restaurantId" ON "reviews" ("restaurantId") `,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_user_favorites_userId_createdAt"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_orders_createdAt"`);
  }
}
