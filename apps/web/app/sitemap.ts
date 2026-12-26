import type { MetadataRoute } from 'next';
import { API_URL } from '@/lib/api';
import { absoluteSiteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * Crawl-cost contract (session 237, Phase 34 #4).
 *
 * BEFORE this session the feed made ONE listRestaurants() call and silently
 * shipped only the API's DEFAULT PAGE — the roadmap's "full restaurant list"
 * premise was false above 20 rows (limit is clamped 1..50, default 20,
 * session 84). Crawlers got 20 entries no matter how many restaurants
 * existed. The fetch is now an explicit page walk (PAGE_LIMIT x MAX_PAGES)
 * with an id de-dup, so the feed covers min(total, MAX_PAGES * PAGE_LIMIT)
 * rows and warns once (SITEMAP_LIST_TRUNCATED) when the hard bound clips
 * the list.
 *
 * SITEMAP_TTL_SEC — bounded in-process snapshot knob, resolved ONCE at module
 * load, doctrine-identical to the API's HTTP_CACHE_TTL_SEC (session 103):
 * garbage/blank -> default, never crash, 0 = always-live (today's pre-flip
 * semantics). Default 600 s bounds the crawl cost to ONE list walk per TTL
 * window per server process AND keeps restaurant discovery alive through an
 * API outage (a fetch failure serves the LAST-GOOD snapshot instead of
 * collapsing to the two static entries).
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
 *
 * The snapshot stores PATHS + stamps, never absolute URLs: absoluteSiteUrl
 * (session 234) must keep deriving the origin PER REQUEST so a runtime-only
 * NEXT_PUBLIC_SITE_URL override still moves every <loc> in lockstep with
 * robots.txt — even while the API is down.
 */

const DEFAULT_SITEMAP_TTL_SEC = 600;
/** The API list route hard-clamps limit to 50 (clampToIntRange, session 84). */
const PAGE_LIMIT = 50;
/** Crawl-cost bound for the walk: 40 pages = 2000 restaurants per build. */
const MAX_PAGES = 40;

function resolveSitemapTtlSec(raw: string | undefined | null): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_SITEMAP_TTL_SEC;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_SITEMAP_TTL_SEC;
  return Math.floor(n);
}

const SITEMAP_TTL_SEC = resolveSitemapTtlSec(process.env.SITEMAP_TTL_SEC);

type SnapshotRow = { pathname: string; lastModified: string | null };
let snapshot: { rows: SnapshotRow[]; storedAtMs: number } | null = null;

/**
 * Walk `/restaurants?limit=50&page=N` until the list is exhausted or the
 * bound is hit. Requires the session-237 `r.id ASC` tiebreaker in the API
 * list ORDER BY — without a unique final key, rows tied on the primary sort
 * column can shift across pages between requests and the walk skips and
 * duplicates in the same sweep. De-duped by id as the second line of
 * defense; a duplicate page slot must never become a duplicate <loc>.
 * One complete walk per call: a page that fails ABORTS the whole walk (the
 * caller then serves the last-good snapshot if one exists — a half-list
 * never overwrites a good one).
 */
async function fetchAllRestaurantRows(): Promise<SnapshotRow[]> {
  const byPath = new Map<string, string | null>();
  let total = Infinity;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetch(`${API_URL}/restaurants?limit=${PAGE_LIMIT}&page=${page}`, {
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`restaurants list answered HTTP ${res.status}`);
    const body = (await res.json()) as {
      items?: Array<{ id?: string; updatedAt?: string }>;
      total?: number;
    };
    const items = Array.isArray(body.items) ? body.items : [];
    if (Number.isFinite(body.total)) total = Number(body.total);
    for (const item of items) {
      if (!item?.id) continue;
      byPath.set(`/restaurants/${item.id}`, item.updatedAt ?? null);
    }
    if (items.length < PAGE_LIMIT || byPath.size >= total) break;
    if (page === MAX_PAGES) {
      console.warn(
        `SITEMAP_LIST_TRUNCATED entries=${byPath.size} of total=${total} at MAX_PAGES=${MAX_PAGES}`,
      );
    }
  }
  return [...byPath].map(([pathname, lastModified]) => ({ pathname, lastModified }));
}

async function listRowsForSitemap(): Promise<SnapshotRow[]> {
  if (SITEMAP_TTL_SEC > 0 && snapshot && Date.now() - snapshot.storedAtMs < SITEMAP_TTL_SEC * 1000) {
    // Snapshot hit: zero network, zero SQL. Deliberately not logged — this
    // is the hot crawler path.
    return snapshot.rows;
  }
  try {
    const rows = await fetchAllRestaurantRows();
    if (SITEMAP_TTL_SEC > 0) {
      snapshot = { rows, storedAtMs: Date.now() };
      console.log(`SITEMAP_SNAPSHOT_STORED entries=${rows.length}`);
    }
    return rows;
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (SITEMAP_TTL_SEC > 0 && snapshot) {
      console.warn(
        `SITEMAP_SNAPSHOT_SERVED entries=${snapshot.rows.length} stale_sec=${Math.floor(
          (Date.now() - snapshot.storedAtMs) / 1000,
        )} after list failure (${reason})`,
      );
      return snapshot.rows;
    }
    // TTL=0 (or no snapshot yet): keep the sitemap endpoint available
    // during an API outage; the homepage remains a valid discovery entry
    // and a later crawl can pick up restaurants.
    console.warn(`sitemap restaurant list unavailable (${reason}); serving static entries only`);
    return [];
  }
}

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
