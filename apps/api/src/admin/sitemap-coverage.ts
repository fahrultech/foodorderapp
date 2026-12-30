/**
 * Sitemap crawl-coverage mirror (Phase 38 #3, session 254).
 *
 * WHY THIS FILE EXISTS: the sitemap snapshot walks the restaurant list
 * with a hard fetch bound (PAGE_LIMIT x MAX_PAGES, session 237/251).
 * Above that ceiling the feed is BLIND to the tail and the only signal
 * today is the SITEMAP_LIST_TRUNCATED CRITICAL line in the web logs —
 * invisible inside the ADMIN panel where ops actually look. This module
 * computes the coverage numbers from data the admin overview already
 * counts (restaurantTotal), so the panel answers "how much of the fleet
 * can crawlers even find?" BEFORE the nightly scan reports anything.
 *
 * DRIFT DISCIPLINE (same as the ops mirrors in ops/perf-check.sh, pinned
 * by ops/load-test.contract.test.mjs): the two constants below MIRROR the
 * product literals in apps/web/lib/sitemap-snapshot.ts. A silent move on
 * either side REDS that selftest; the ceiling is always DERIVED from the
 * two mirrors, never spelled as a third literal.
 */

/** Mirror of apps/web/lib/sitemap-snapshot.ts PAGE_LIMIT (API list-route clamp, session 84). */
export const SITEMAP_PAGE_LIMIT = 50;
/** Mirror of apps/web/lib/sitemap-snapshot.ts MAX_PAGES (walk cost bound, session 251). */
export const SITEMAP_MAX_PAGES = 40;

/** Derived walk ceiling: restaurants reachable by one clipped sitemap walk. */
export const SITEMAP_WALK_CEILING = SITEMAP_PAGE_LIMIT * SITEMAP_MAX_PAGES;

export interface SitemapCoverage {
  /** Total restaurants on the platform (the API-side count, live at read time). */
  totalRestaurants: number;
  /** min(total, ceiling) — exactly what the sitemap walk can publish. */
  crawlableRestaurants: number;
  /** The derived PAGE_LIMIT x MAX_PAGES ceiling the walk clips at. */
  crawlCeiling: number;
  /** True when the tail is blind: total > ceiling (the SITEMAP_LIST_TRUNCATED condition). */
  truncated: boolean;
}

/**
 * Pure arithmetic over the overview's existing restaurant total — ZERO
 * extra queries and zero new statements on the route (session-146
 * statement discipline intact). total = 0 is a healthy 100% (nothing is
 * hidden), mirroring the snapshot module's short-page semantics.
 */
export function computeSitemapCoverage(totalRestaurants: number): SitemapCoverage {
  const total = Number.isFinite(totalRestaurants) && totalRestaurants > 0 ? Math.floor(totalRestaurants) : 0;
  const crawlable = Math.min(total, SITEMAP_WALK_CEILING);
  return {
    totalRestaurants: total,
    crawlableRestaurants: crawlable,
    crawlCeiling: SITEMAP_WALK_CEILING,
    truncated: total > SITEMAP_WALK_CEILING,
  };
}
