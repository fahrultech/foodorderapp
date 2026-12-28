import type { MetadataRoute } from 'next';
import { absoluteSiteUrl } from '@/lib/site';
import { listRowsForSitemap } from '@/lib/sitemap-snapshot';

export const dynamic = 'force-dynamic';

/**
 * Feed SHAPE + lastmod contract (sessions 235/237). The crawl-cost state
 * machine — page walk, SITEMAP_TTL_SEC snapshot store/hit/expiry, outage
 * last-good serve, and its four marker lines — lives in
 * `@/lib/sitemap-snapshot` since session 243 (byte-identical extraction,
 * PR-time pinned by the node:test matrix in `e2e/sitemap-snapshot.test.mjs`).
 *
 * Rows arrive as PATHS + stamps, never absolute URLs: absoluteSiteUrl
 * (session 234) must keep deriving the origin PER REQUEST so a runtime-only
 * NEXT_PUBLIC_SITE_URL override still moves every <loc> in lockstep with
 * robots.txt — even while the API is down.
 *
 * lastmod contract (session 235) rides the snapshot unchanged: entries carry
 * their OWN row stamp (updatedAt, always on the list payload) — Next's
 * serializer passes a string through verbatim, so the wire ISO arrives
 * byte-identical. Under a snapshot the stamp can LAG real edits by at most
 * the TTL — never ahead: an under-claimed lastmod is stale, not false. The
 * two static entries ship NO lastmod BY DECISION: their content moves with
 * deploys, not with row writes, so no honest timestamp exists — a fabricated
 * constant (or max-of-rows, which would claim a redesign only when a
 * restaurant happened to be edited) is worse than none.
 */

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries: MetadataRoute.Sitemap = [
    {
      url: absoluteSiteUrl('/'),
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      // Public storefront map (session 70) — static entry, crawlable even
      // while the API is down and the map itself renders a no-data state.
      url: absoluteSiteUrl('/map'),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
  ];

  for (const row of await listRowsForSitemap()) {
    const entry: MetadataRoute.Sitemap[number] = {
      url: absoluteSiteUrl(row.pathname),
      changeFrequency: 'weekly',
      priority: 0.8,
    };
    if (row.lastModified) entry.lastModified = row.lastModified;
    entries.push(entry);
  }

  return entries;
}
