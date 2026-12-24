/**
 * The single source of truth for the private route prefixes — the
 * authenticated / transactional surfaces that must never be indexed or
 * crawled. Consumed by BOTH sides of the crawl guard:
 *
 *   - `app/robots.ts`  -> emits these as the robots.txt `Disallow:` set
 *   - `next.config.mjs` -> emits `X-Robots-Tag: noindex, nofollow` for the
 *     matching route group (`/prefix/:path*`) on every served response
 *
 * robots.txt is only ADVISORY (a crawler can ignore it); the response header
 * is enforced by the server, so the two MUST stay aligned — a prefix in one
 * list but not the other is either a silent exposure or a contradiction.
 * Both lists are derived from this one array, so they cannot drift.
 *
 * `e2e/tests/seo.spec.ts` pins this set against the SERVED robots.txt AND the
 * SERVED headers, so adding / removing a prefix here fails CI until the
 * review is conscious.
 *
 */
export const PRIVATE_ROUTE_PREFIXES = /** @type {readonly string[]} */ (
  Object.freeze([
    '/account',
    '/addresses',
    '/admin',
    '/checkout',
    '/dashboard',
    '/driver',
    '/favorites',
    '/login',
    '/orders',
    '/register',
  ])
);
