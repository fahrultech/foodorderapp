import { API_URL } from './api-url.ts';

/**
 * The sitemap snapshot state machine, extracted VERBATIM from
 * `app/sitemap.ts` (session 243, Phase 36 #2) so the TTL semantics have a
 * PR-time unit rung (`e2e/sitemap-snapshot.test.mjs`, node:test) instead of
 * only the nightly k6 amortization gate. Behavior is byte-identical: every
 * log line below is the exact template the session-242 web-log scanner
 * parses, and the scanner's source-drift guard now reads THIS file.
 *
 * Crawl-cost contract (session 237, Phase 34 #4):
 *
 * BEFORE that session the feed made ONE listRestaurants() call and silently
 * shipped only the API's DEFAULT PAGE — the roadmap's "full restaurant list"
 * premise was false above 20 rows (limit is clamped 1..50, default 20,
 * session 84). Crawlers got 20 entries no matter how many restaurants
 * existed. The fetch is now an explicit page walk (PAGE_LIMIT x MAX_PAGES)
 * with an id de-dup, so the feed covers min(total, MAX_PAGES * PAGE_LIMIT)
 * rows and warns once (SITEMAP_LIST_TRUNCATED) when the hard bound clips
 * the list.
 *
 * SITEMAP_TTL_SEC — bounded in-process snapshot knob, resolved ONCE per
 * module load, doctrine-identical to the API's HTTP_CACHE_TTL_SEC
 * (session 103): garbage/blank -> default, never crash, 0 = always-live
 * (today's pre-flip semantics). Default 600 s bounds the crawl cost to ONE
 * list walk per TTL window per server process AND keeps restaurant discovery
 * alive through an API outage (a fetch failure serves the LAST-GOOD snapshot
 * instead of collapsing to the static entries).
 *
 * The snapshot stores PATHS + stamps, never absolute URLs: absoluteSiteUrl
 * (session 234) must keep deriving the origin PER REQUEST in the caller so a
 * runtime-only NEXT_PUBLIC_SITE_URL override still moves every <loc> in
 * lockstep with robots.txt — even while the API is down.
 *
 * Testability without changing production semantics: createSitemapSnapshot
 * takes fully OPTIONAL deps (fetch impl, clock, logger, base URL, ttl); each
 * default binds LAZILY at call time — bare `fetch(...)`, `console.log`,
 * `Date.now()` — exactly the semantics of the inline code this replaced.
 * The module-level production instance is created once per server process
 * and keeps its own snapshot state; `app/sitemap.ts` only calls
 * `listRowsForSitemap()`.
 */

export const DEFAULT_SITEMAP_TTL_SEC = 600;
/** The API list route hard-clamps limit to 50 (clampToIntRange, session 84). */
export const PAGE_LIMIT = 50;
/** Crawl-cost bound for the walk: 40 pages = 2000 restaurants per build. */
export const MAX_PAGES = 40;

export function resolveSitemapTtlSec(raw: string | undefined | null): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_SITEMAP_TTL_SEC;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_SITEMAP_TTL_SEC;
  return Math.floor(n);
}

export type SnapshotRow = { pathname: string; lastModified: string | null };

export interface SnapshotDeps {
  /** Resolved TTL; defaults to the module-load env read (production shape). */
  ttlSec?: number;
  /** fetch impl; defaults to the live global at CALL time (production shape). */
  fetchFn?: (input: string, init?: unknown) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
  }>;
  /** Clock in epoch ms; defaults to Date.now() at call time. */
  now?: () => number;
  /** API origin; defaults to the lib/api-url binding read per call. */
  apiUrl?: string;
  /** Info sink for the STORED marker; defaults to console.log at call time. */
  log?: (line: string) => void;
  /** Warn sink for the SERVED / TRUNCATED / unavailable markers. */
  warn?: (line: string) => void;
}

export interface SitemapSnapshot {
  readonly ttlSec: number;
  /** Walk-or-hit entrypoint (the extracted listRowsForSitemap). */
  listRows(): Promise<SnapshotRow[]>;
  /** Raw walk, exposed for tests and future consumers (no snapshot touch). */
  fetchAllRestaurantRows(): Promise<SnapshotRow[]>;
  /** Read-only view of the internal state (null = nothing stored yet). */
  peek(): { rows: SnapshotRow[]; storedAtMs: number } | null;
}

export function createSitemapSnapshot(overrides: SnapshotDeps = {}): SitemapSnapshot {
  const ttlSec =
    overrides.ttlSec ??
    resolveSitemapTtlSec(
      (typeof process !== 'undefined' && process.env.SITEMAP_TTL_SEC) || undefined,
    );
  const callFetch =
    overrides.fetchFn ?? ((input: string, init?: unknown) => globalThis.fetch(input, init as RequestInit));
  const now = overrides.now ?? (() => Date.now());
  const apiUrlOf = overrides.apiUrl ? () => overrides.apiUrl as string : () => API_URL;
  const log = overrides.log ?? ((line: string) => console.log(line));
  const warn = overrides.warn ?? ((line: string) => console.warn(line));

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
      const res = await callFetch(`${apiUrlOf()}/restaurants?limit=${PAGE_LIMIT}&page=${page}`, {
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
        warn(
          `SITEMAP_LIST_TRUNCATED entries=${byPath.size} of total=${total} at MAX_PAGES=${MAX_PAGES}`,
        );
      }
    }
    return [...byPath].map(([pathname, lastModified]) => ({ pathname, lastModified }));
  }

  async function listRows(): Promise<SnapshotRow[]> {
    if (ttlSec > 0 && snapshot && now() - snapshot.storedAtMs < ttlSec * 1000) {
      // Snapshot hit: zero network, zero SQL. Deliberately not logged — this
      // is the hot crawler path.
      return snapshot.rows;
    }
    try {
      const rows = await fetchAllRestaurantRows();
      if (ttlSec > 0) {
        snapshot = { rows, storedAtMs: now() };
        log(`SITEMAP_SNAPSHOT_STORED entries=${rows.length}`);
      }
      return rows;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (ttlSec > 0 && snapshot) {
        warn(
          `SITEMAP_SNAPSHOT_SERVED entries=${snapshot.rows.length} stale_sec=${Math.floor(
            (now() - snapshot.storedAtMs) / 1000,
          )} after list failure (${reason})`,
        );
        return snapshot.rows;
      }
      // TTL=0 (or no snapshot yet): keep the sitemap endpoint available
      // during an API outage; the homepage remains a valid discovery entry
      // and a later crawl can pick up restaurants.
      warn(`sitemap restaurant list unavailable (${reason}); serving static entries only`);
      return [];
    }
  }

  return {
    ttlSec,
    listRows,
    fetchAllRestaurantRows,
    peek: () => snapshot,
  };
}

/**
 * The production instance: created once per server process, resolves
 * SITEMAP_TTL_SEC off the environment at module load (the original inline
 * const semantics), and keeps its own snapshot state from here on.
 */
const production = createSitemapSnapshot();

/** TTL as resolved for THIS process at module load (0 = always-live). */
export const SITEMAP_TTL_SEC = production.ttlSec;

/** Rows (paths + stamps) the sitemap feed ships for this request. */
export async function listRowsForSitemap(): Promise<SnapshotRow[]> {
  return production.listRows();
}
