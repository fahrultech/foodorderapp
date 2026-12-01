import {
  DEFAULT_HTTP_CACHE_TTL_SEC,
  HttpCacheStore,
  MAX_HTTP_CACHE_ENTRIES,
  cacheTargetOf,
  etagFor,
  etagMatches,
  parseIfNoneMatch,
  privateCacheTargetOf,
  resolveTtlSec,
  type CacheEntry,
} from './http-cache';

/**
 * Unit contract for the public-read HTTP cache core (session 103).
 * The LIVE behaviour (304 without running the handler, metrics visibility)
 * is pinned by http-cache.integration.spec.ts over the real middleware
 * chain; this file pins the pure logic the middleware is built on.
 */

const RID = '2f4a5b6c-7d8e-4f90-8a1b-2c3d4e5f6071';

describe('resolveTtlSec — HTTP_CACHE_TTL_SEC doctrine', () => {
  it('unset/empty/garbage/negative fall back to the default; 0 means off', () => {
    expect(resolveTtlSec(undefined)).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec(null)).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('')).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('   ')).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('abc')).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('-5')).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('Infinity')).toBe(DEFAULT_HTTP_CACHE_TTL_SEC);
    expect(resolveTtlSec('0')).toBe(0);
    expect(resolveTtlSec('30')).toBe(30);
    expect(resolveTtlSec('7.9')).toBe(7); // floor, never throw
  });
});

describe('cacheTargetOf — the EXPLICIT whitelist', () => {
  it('covers exactly the three public browse reads (plus optional trailing slash)', () => {
    expect(cacheTargetOf('/api/restaurants')).toEqual({ routePath: '/api/restaurants', restaurantId: null });
    expect(cacheTargetOf('/api/restaurants/')).toEqual({ routePath: '/api/restaurants', restaurantId: null });
    expect(cacheTargetOf('/api/search')).toEqual({ routePath: '/api/search', restaurantId: null });
    expect(cacheTargetOf(`/api/restaurants/${RID}`)).toEqual({
      routePath: '/api/restaurants/:id',
      restaurantId: RID,
    });
  });

  it('lowercases the uuid (bucket-key invariant, session 98)', () => {
    const upper = RID.toUpperCase();
    expect(cacheTargetOf(`/api/restaurants/${upper}`)?.restaurantId).toBe(RID);
  });

  it('rejects sub-paths, non-uuid segments, sibling routes and deeper shapes', () => {
    expect(cacheTargetOf(`/api/restaurants/${RID}/menu`)).toBeNull();
    expect(cacheTargetOf(`/api/restaurants/${RID}/reviews`)).toBeNull();
    expect(cacheTargetOf('/api/restaurants/meta/cuisines')).toBeNull();
    expect(cacheTargetOf('/api/restaurants/mine')).toBeNull();
    expect(cacheTargetOf('/api/restaurants/not-a-uuid')).toBeNull();
    expect(cacheTargetOf('/api/restaurants')).not.toBeNull();
    expect(cacheTargetOf('/api/search/extra')).toBeNull();
    expect(cacheTargetOf('/api/orders')).toBeNull();
    expect(cacheTargetOf('/api/health')).toBeNull();
    expect(cacheTargetOf('/api/docs-json')).toBeNull();
  });
});

describe('privateCacheTargetOf — the store-free private revalidation whitelist (sessions 152 + 157)', () => {
  const RID = '2f4a5b6c-7d8e-4f90-8a1b-2c3d4e5f6071';
  const RID_UPPER = '2F4A5B6C-7D8E-4F90-8A1B-2C3D4E5F6071';

  it('covers the two audited identity reads + the owner portal pair (+ trailing slash)', () => {
    expect(privateCacheTargetOf('/api/users/me/favorites')).toEqual({
      routePath: '/api/users/me/favorites',
    });
    expect(privateCacheTargetOf('/api/users/me/favorites/')).toEqual({
      routePath: '/api/users/me/favorites',
    });
    expect(privateCacheTargetOf('/api/reviews/my')).toEqual({ routePath: '/api/reviews/my' });
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders`)).toEqual({
      routePath: '/api/restaurants/:id/orders',
    });
    // the REAL analytics route nests under the inbox controller prefix
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/analytics`)).toEqual({
      routePath: '/api/restaurants/:id/orders/analytics',
    });
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/`)).toEqual({
      routePath: '/api/restaurants/:id/orders',
    });
    // uuid test is case-insensitive (ParseUUIDPipe accepts both; the
    // template rides req.path verbatim so casing never splits a bucket).
    expect(privateCacheTargetOf(`/api/restaurants/${RID_UPPER}/orders/analytics`)).toEqual({
      routePath: '/api/restaurants/:id/orders/analytics',
    });
  });

  it('is DISJOINT from the public store whitelist', () => {
    for (const p of [
      '/api/users/me/favorites',
      '/api/reviews/my',
      `/api/restaurants/${RID}/orders`,
      `/api/restaurants/${RID}/orders/analytics`,
    ]) {
      expect(cacheTargetOf(p)).toBeNull();
      expect(privateCacheTargetOf(p)).not.toBeNull();
    }
  });

  it('rejects every other authenticated read — no store, no headers elsewhere', () => {
    expect(privateCacheTargetOf('/api/orders/my')).toBeNull();
    expect(privateCacheTargetOf('/api/users/me/notification-settings')).toBeNull();
    expect(privateCacheTargetOf('/api/users/me/export')).toBeNull();
    expect(privateCacheTargetOf('/api/users/me/favorites/extra')).toBeNull();
    expect(privateCacheTargetOf('/api/reviews/my/extra')).toBeNull();
    expect(privateCacheTargetOf('/api/reviews')).toBeNull();
    expect(privateCacheTargetOf('/api/restaurants')).toBeNull();
  });

  it('owner pair is uuid-gated and EXACT-tail (session 157 SSE hazard)', () => {
    // bare detail and any non-uuid segment never arm (junk ids reach the
    // ParseUUIDPipe 400 and must stay header-free)
    expect(privateCacheTargetOf('/api/restaurants/2f4a5b6c')).toBeNull();
    expect(privateCacheTargetOf('/api/restaurants/meta/orders')).toBeNull();
    expect(privateCacheTargetOf('/api/restaurants/meta/orders/analytics')).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}`)).toBeNull(); // PUBLIC template
    // the SSE sibling: body capture would buffer the stream forever —
    // strictest exclusion in this whitelist.
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/stream`)).toBeNull();
    // order-scoped sub-resources (status/driver PATCH/GET shapes)
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/${RID}`)).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/anything/else`)).toBeNull();
    // unknown tails on a valid uuid (incl. the non-existent flat analytics
    // shape — the roadmap shorthand route, which the controller does NOT ship)
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/analytics`)).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/menu`)).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/payouts`)).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/analyticsx`)).toBeNull();
    expect(privateCacheTargetOf(`/api/restaurants/${RID}/orders/analytics/deep`)).toBeNull();
  });
});

describe('etagFor — strong hash over the exact bytes', () => {
  it('is deterministic, quoted, and body-sensitive', () => {
    const a = etagFor(Buffer.from('{"x":1}'));
    expect(a).toBe(etagFor(Buffer.from('{"x":1}')));
    expect(a).toMatch(/^"[0-9a-f]{32}"$/); // strong tag, never W/
    expect(a).not.toBe(etagFor(Buffer.from('{"x":2}')));
  });
});

describe('If-None-Match matching — RFC 9110 weak comparison', () => {
  const stored = etagFor(Buffer.from('body'));

  it('accepts the exact tag, a W/-prefixed tag and a comma list', () => {
    expect(etagMatches(stored, stored)).toBe(true);
    expect(etagMatches(`W/${stored}`, stored)).toBe(true);
    expect(etagMatches(`"other", ${stored}`, stored)).toBe(true);
    expect(etagMatches(` ${stored} , "x" `, stored)).toBe(true);
  });

  it('treats * as a wildcard match and rejects non-matches/absence', () => {
    expect(etagMatches('*', stored)).toBe(true);
    expect(etagMatches('"different"', stored)).toBe(false);
    expect(etagMatches(undefined, stored)).toBe(false);
    expect(etagMatches('', stored)).toBe(false);
    expect(parseIfNoneMatch(undefined)).toBeNull();
    expect(parseIfNoneMatch('*')).toEqual(['*']);
  });

  it('joins duplicate header lines (node hands arrays for repeated headers)', () => {
    expect(etagMatches(['"junk"', stored], stored)).toBe(true);
  });
});

describe('HttpCacheStore — bounded URL-keyed store', () => {
  const entry = (ms: number, body: string): CacheEntry => ({
    etag: `"e${ms}"`,
    body: Buffer.from(body),
    contentType: 'application/json; charset=utf-8',
    storedAtMs: ms,
  });

  it('get/set round-trip by exact URL key', () => {
    const store = new HttpCacheStore(10);
    store.set('/api/restaurants?limit=10', entry(1, 'a'));
    expect(store.get('/api/restaurants?limit=10')?.body.toString()).toBe('a');
    expect(store.get('/api/restaurants?limit=20')).toBeUndefined();
  });

  it('evicts the OLDEST-stored entry at the cap (re-set keeps its stamp)', () => {
    const store = new HttpCacheStore(2);
    store.set('u1', entry(100, 'a'));
    store.set('u2', entry(200, 'b'));
    store.set('u1', entry(150, 'a2')); // refresh VALUE only; storedAtMs 150 still newer than u2's 200? no: 150 < 200
    store.set('u3', entry(300, 'c')); // full -> evict oldest (u1 @150)
    expect(store.size).toBe(2);
    expect(store.get('u1')).toBeUndefined();
    expect(store.get('u2')?.body.toString()).toBe('b');
    expect(store.get('u3')?.body.toString()).toBe('c');
  });

  it('MAX_HTTP_CACHE_ENTRIES is the documented cap', () => {
    expect(MAX_HTTP_CACHE_ENTRIES).toBe(500);
  });

  // Session 138: the metrics registry tallies evictions THROUGH this exact
  // callback, so a cap drop must fire ONCE per real deletion — and a re-set
  // refresh, a clear(), or an under-cap set must never fire it.
  it('onEvict fires exactly once per ENTRY ACTUALLY DROPPED at the cap', () => {
    let evictions = 0;
    const store = new HttpCacheStore(2, () => {
      evictions += 1;
    });
    store.set('u1', entry(100, 'a')); // under cap: no fire
    expect(evictions).toBe(0);
    store.set('u1', entry(150, 'a2')); // re-set: refresh, no fire
    expect(evictions).toBe(0);
    store.set('u2', entry(200, 'b')); // fills to the cap: no fire yet
    expect(evictions).toBe(0);
    store.set('u3', entry(300, 'c')); // overflow: u1 dropped -> fire once
    expect(evictions).toBe(1);
    store.set('u4', entry(400, 'd')); // overflow again: oldest now u2 -> fire
    expect(evictions).toBe(2);
    expect(store.size).toBe(2);
    store.clear(); // clear is a reset, NOT an eviction
    expect(evictions).toBe(2);
  });
});
