import * as http from 'http';
import { Writable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import { Controller, Get, INestApplication, MessageEvent, Module, NotFoundException, Param, Post, Query, Sse } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Observable, of } from 'rxjs';
import type { Logger as PinoInstance } from 'pino';
import { createHttpLoggingMiddleware } from '../logging/http-logging';
import { createRootLogger, PinoLoggerService } from '../logging/pino-logger';
import { requestIdMiddleware } from '../logging/request-id.middleware';
import { RequestMetricsRegistry } from '../metrics/request-metrics';
import { createRequestMetricsMiddleware } from '../metrics/request-metrics.middleware';
import { createBrowseCompressionMiddleware } from './browse-compression';
import { etagFor, HttpCacheStore } from './http-cache';
import { createHttpCacheMiddleware } from './http-cache.middleware';

/**
 * Production middleware chain over a real HTTP server (sessions 103/108):
 *   requestId -> metrics -> pino-http access logging -> browse gzip -> public-read cache
 * Pins the four contracts unit tests CANNOT prove:
 *  1. a revalidated fresh hit answers 304 WITHOUT the handler ever running
 *     (the live zero-SQL claim, mirrored here with handler call counters);
 *  2. served 304s are still VISIBLE to the metrics registry and the access
 *     log — the cache middleware must be registered AFTER both hook their
 *     'finish' listeners (chain placement = main.ts ordering comment);
 *  3. restaurant attribution survives the routing skip: the fabricated
 *     whitelist template keeps the sample on `GET /api/restaurants/:id`
 *     and TOPS UP the bucket WITHOUT minting one for a cold id;
 *  4. everything else (sub-paths, bearer requests OUTSIDE the two private
 *     revalidation templates (session 152), POST, HEAD, non-uuid segments)
 *     is byte-transparent — no Cache-Control ever appears.
 */

const RID = '2f4a5b6c-7d8e-4f90-8a1b-2c3d4e5f6071';
const OTHER_RID = '3a5b6c7d-8e9f-4a01-9b2c-3d4e5f607182';

const calls = {
  list: 0,
  detail: 0,
  menu: 0,
  search: 0,
  cuisines: 0,
  favorites: 0,
  myReviews: 0,
  inbox: 0,
  ownerAnalytics: 0,
  stream: 0,
};
let version = 1; // flip to change every body WITHOUT re-booting
let pv = 1; // private-probe body version (session 152 describes only)
let ov = 1; // owner-portal probe body version (session 157 describe only)

@Controller('restaurants')
class RestaurantsProbeController {
  @Get()
  list(): Record<string, unknown> {
    calls.list += 1;
    return { items: [{ id: RID, name: 'Probe Warung' }], total: 1, v: version };
  }

  @Get('meta/cuisines')
  cuisines(): Record<string, unknown> {
    calls.cuisines += 1;
    return { cuisines: ['probe'] };
  }

  @Get(':id')
  one(@Param('id') id: string): Record<string, unknown> {
    calls.detail += 1;
    return { id, v: version };
  }

  @Get(':id/menu')
  menu(@Param('id') id: string): Record<string, unknown> {
    calls.menu += 1;
    return { id, menu: [] };
  }

  @Post()
  create(): Record<string, unknown> {
    return { created: true };
  }
}

@Controller('search')
class SearchProbeController {
  @Get()
  search(@Query('q') q?: string): Record<string, unknown> {
    calls.search += 1;
    // Session 140: a FAILING whitelisted read — the capture branch still
    // ran (eligible counts once), but a 4xx must never be stored/served.
    if (q === 'boom') throw new NotFoundException('probe');
    return { q: q ?? null, hits: [], v: version };
  }
}

@Controller('users')
class UsersProbeController {
  @Get('me/favorites')
  favorites(): Record<string, unknown> {
    calls.favorites += 1;
    return { items: [{ menuItemId: 'probe-1', v: pv }], total: 1 };
  }
}

@Controller('reviews')
class ReviewsProbeController {
  @Get('my')
  mine(): Record<string, unknown> {
    calls.myReviews += 1;
    return { items: [{ id: 'probe-r', v: pv }], total: 1 };
  }
}

/**
 * Session 157 twin of the real RestaurantOrdersController templates:
 * GET /restaurants/:id/orders (inbox), GET /restaurants/:id/analytics, and
 * the SSE sibling GET /restaurants/:id/orders/stream which MUST stay out
 * of the private arm (a body-captured event stream never ends).
 */
@Controller('restaurants/:id/orders')
class OwnerOrdersProbeController {
  @Get()
  inbox(@Param('id') id: string): Record<string, unknown> {
    calls.inbox += 1;
    return { items: [{ id: 'ord-1', v: ov }], total: 1, page: 1, limit: 20, counts: {}, rid: id };
  }

  @Get('analytics')
  analytics(@Param('id') id: string): Record<string, unknown> {
    calls.ownerAnalytics += 1;
    return { grossRevenueCents: 1000 * ov, completedOrderCount: ov, peakHourUtc: 12, hourly: [], rid: id };
  }

  @Sse('stream')
  stream(): Observable<MessageEvent> {
    calls.stream += 1;
    return of({ type: 'hello', data: { rid: 'probe' } } as MessageEvent);
  }
}

@Module({
  controllers: [
    RestaurantsProbeController,
    SearchProbeController,
    UsersProbeController,
    ReviewsProbeController,
    OwnerOrdersProbeController,
  ],
})
class ProbeModule {}

interface FullResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  bytes: Buffer;
}

function request(app: INestApplication, method: string, path: string, headers?: Record<string, string>): Promise<FullResponse> {
  return new Promise((resolve, reject) => {
    const server = app.getHttpServer() as http.Server;
    const port = (server.address() as { port: number }).port;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const bytes = Buffer.concat(chunks);
        resolve({ status: res.statusCode!, headers: res.headers, bytes, body: bytes.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function bootChain(ttlSec: number, minBytes = 0, storeCap = 50): Promise<{
  app: INestApplication;
  registry: RequestMetricsRegistry;
  store: HttpCacheStore;
  lines: Record<string, unknown>[];
  root: PinoInstance;
}> {
  const registry = new RequestMetricsRegistry();
  // Session 138: the SAME wiring HttpCacheService installs in production —
  // store cap evictions tally through onEvict, middleware branches through
  // onCacheEvent, both into one registry (ONE producer per event class).
  const store = new HttpCacheStore(storeCap, () => registry.recordCache('evictions'));
  const lines: Record<string, unknown>[] = [];
  let buf = '';
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      buf += chunk.toString();
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (line.length > 0) lines.push(JSON.parse(line));
      }
      cb();
    },
  });
  const root = createRootLogger({ level: 'debug', stream });
  const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
  const app = moduleRef.createNestApplication();
  // EXACT production order (main.ts, sessions 103 + 108): gzip BEFORE the
  // cache (its res.end wrapper must be installed while the cache serves
  // from the store), cache LAST of the four. minBytes=0 keeps the gzip
  // layer inert so the cache-era assertions stay byte-for-byte.
  app.setGlobalPrefix('api');
  app.use(requestIdMiddleware);
  app.use(createRequestMetricsMiddleware(registry));
  app.use(createHttpLoggingMiddleware(root));
  app.use(createBrowseCompressionMiddleware({ minBytes }));
  app.use(createHttpCacheMiddleware({
    ttlSec,
    store,
    onCacheEvent: (counter) => registry.recordCache(counter),
  }));
  app.useLogger(new PinoLoggerService(root));
  await app.listen(0);
  return { app, registry, store, lines, root };
}

async function drain(root: PinoInstance): Promise<void> {
  await new Promise<void>((resolve) => root.flush(() => resolve()));
  await new Promise((resolve) => setImmediate(resolve));
}

const STRONG_ETAG_RE = /^"[0-9a-f]{32}"$/;

describe('public-read http cache — live middleware chain', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;
  let store: HttpCacheStore;
  let lines: Record<string, unknown>[];
  let root: PinoInstance;

  beforeAll(async () => {
    ({ app, registry, store, lines, root } = await bootChain(60));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });

  afterAll(async () => {
    await app.close();
  });

  it('miss -> 200 with strong ETag + public max-age; hit within TTL -> served WITHOUT the handler', async () => {
    const first = await request(app, 'GET', '/api/restaurants');
    expect(first.status).toBe(200);
    expect(first.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(first.headers['cache-control']).toBe('public, max-age=60');
    expect(first.headers.vary).toBe('Authorization');
    expect(calls.list).toBe(1);

    const again = await request(app, 'GET', '/api/restaurants');
    expect(again.status).toBe(200);
    expect(again.body).toBe(first.body); // byte-identical from the store
    expect(calls.list).toBe(1); // handler NEVER re-ran within the TTL

    const revalidated = await request(app, 'GET', '/api/restaurants', { 'if-none-match': first.headers.etag! });
    expect(revalidated.status).toBe(304);
    expect(revalidated.body).toBe('');
    expect(revalidated.headers.etag).toBe(first.headers.etag);
    expect(revalidated.headers['cache-control']).toBe('public, max-age=60');
    expect(calls.list).toBe(1); // the live zero-SQL claim, mirrored

    // weak tag from a spec-compliant intermediary must also match
    const weak = await request(app, 'GET', '/api/restaurants', { 'if-none-match': `W/${first.headers.etag}` });
    expect(weak.status).toBe(304);
    expect(calls.list).toBe(1);
  });

  it('served 304s stay visible: metrics samples + access lines incl. the 3xx class', async () => {
    const row = registry.snapshot().routes.find((r) => r.route === 'GET /api/restaurants');
    expect(row).toBeDefined(); // fabricated template, NOT a normalized-url ghost
    expect(row!.requests).toBe(4); // 200 miss + 200 stored + 304 + 304 weak
    expect(row!.byStatus['3xx']).toBe(2);
    expect(row!.byStatus['2xx']).toBe(2);
    await drain(root);
    const access304 = lines.filter(
      (l) => (l.res as { statusCode?: number } | undefined)?.statusCode === 304,
    );
    expect(access304.length).toBe(2);
    for (const l of access304) {
      expect((l.metrics as { status_class?: string }).status_class).toBe('3xx');
    }
  });

  it('restaurant detail: 2xx mints the bucket, a served 304 tops it up, keys never change', async () => {
    const before = registry.snapshot().totals.restaurantKeys;
    const detail = await request(app, 'GET', `/api/restaurants/${RID}`);
    expect(detail.status).toBe(200);
    expect(calls.detail).toBe(1);
    expect(detail.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(registry.snapshot().totals.restaurantKeys).toBe(before + 1);
    expect(registry.restaurantSnapshot(RID).totals.byStatus).toEqual({ '2xx': 1, '3xx': 0, '4xx': 0, '5xx': 0 });

    const reval = await request(app, 'GET', `/api/restaurants/${RID}`, { 'if-none-match': detail.headers.etag! });
    expect(reval.status).toBe(304);
    expect(calls.detail).toBe(1);
    expect(registry.snapshot().totals.restaurantKeys).toBe(before + 1); // top-up, no new key
    const snap = registry.restaurantSnapshot(RID);
    expect(snap.totals.byStatus).toEqual({ '2xx': 1, '3xx': 1, '4xx': 0, '5xx': 0 });
    expect(snap.routes.map((r) => r.route)).toEqual(['GET /api/restaurants/:id']);
  });

  it('sub-paths, sibling routes, bearer requests, POST and HEAD are byte-transparent', async () => {
    const menu = await request(app, 'GET', `/api/restaurants/${RID}/menu`);
    expect(menu.headers['cache-control']).toBeUndefined();

    const cuisines = await request(app, 'GET', '/api/restaurants/meta/cuisines');
    expect(cuisines.headers['cache-control']).toBeUndefined();

    const bad = await request(app, 'GET', '/api/restaurants/not-a-uuid');
    expect(bad.headers['cache-control']).toBeUndefined(); // non-uuid -> the :id handler ran, never cached

    const authed = await request(app, 'GET', '/api/restaurants', { authorization: 'Bearer unit-*-jwt' });
    expect(authed.headers['cache-control']).toBeUndefined();
    expect(calls.list).toBe(2); // bearer request went to the handler

    const post = await request(app, 'POST', '/api/restaurants');
    expect(post.status).toBe(201);
    expect(post.headers['cache-control']).toBeUndefined();

    const head = await request(app, 'HEAD', '/api/restaurants');
    expect(head.headers['cache-control']).toBeUndefined();
  });

  it('search is keyed per URL: different q values are separate entries', async () => {
    const a = await request(app, 'GET', '/api/search?q=bakso');
    const b = await request(app, 'GET', '/api/search?q=pecel');
    expect(a.headers.etag).not.toBe(b.headers.etag);
    expect(calls.search).toBe(2);
    const revalA = await request(app, 'GET', '/api/search?q=bakso', { 'if-none-match': a.headers.etag! });
    expect(revalA.status).toBe(304);
    expect(calls.search).toBe(2);
    expect(store.size).toBeGreaterThanOrEqual(4);
  });

  it('cold-id wildcard revalidation cannot mint: Express-native 304, nothing stored, bucket stays zero', async () => {
    const cold = await request(app, 'GET', `/api/restaurants/${OTHER_RID}`, { 'if-none-match': '*' });
    // RFC 9110: `*` is a conditional success whenever a representation
    // exists — here Express's OWN res.send freshness logic answers 304
    // (weak auto-etag) BEFORE our capture layer ever sees a 200, so the
    // handler read happens but NOTHING is stored and — the session-103
    // mint rule, live — a 3xx cannot create a bucket.
    expect(cold.status).toBe(304);
    expect(cold.headers.etag).toMatch(/^W\/".*"$/);
    expect(registry.restaurantSnapshot(OTHER_RID).totals.requests).toBe(0);

    // The FIRST UNCONDITIONAL 200 goes through our capture: handler runs,
    // the strong tag is minted and the entry is stored — the honest order.
    const warm = await request(app, 'GET', `/api/restaurants/${OTHER_RID}`);
    expect(warm.status).toBe(200);
    expect(warm.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(registry.restaurantSnapshot(OTHER_RID).totals.byStatus['2xx']).toBe(1);
    expect(registry.restaurantSnapshot(OTHER_RID).totals.byStatus['3xx']).toBe(0);
    const before = calls.detail;

    // NOW the fresh revalidation is ours: 304 with the STRONG tag and
    // zero handler work — the bucket only tops up.
    const reval = await request(app, 'GET', `/api/restaurants/${OTHER_RID}`, {
      'if-none-match': warm.headers.etag!,
    });
    expect(reval.status).toBe(304);
    expect(reval.headers.etag).toBe(warm.headers.etag);
    expect(calls.detail).toBe(before);
    expect(registry.restaurantSnapshot(OTHER_RID).totals.byStatus['3xx']).toBe(1);
  });
});

describe('public-read http cache — cache-dimension tally, exact (sessions 138+140)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;

  // OWN bootChain so the counters are hand-pinnable to the ladder
  // below — the shared first describe accumulates across five `it` blocks
  // and cannot carry exact absolutes without ordering fragility.
  beforeAll(async () => {
    ({ app, registry } = await bootChain(60, 0, 50));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });
  afterAll(async () => {
    await app.close();
  });

  it('miss=store+eligible, fresh-200=hit, INM=revalidation; non-targets + bearer count NOTHING', async () => {
    expect(registry.snapshot().totals.cache).toEqual({
      hits: 0,
      stores: 0,
      evictions: 0,
      revalidations: 0,
      eligible: 0, // session 140: the hit-rate denominator — nothing ran yet
    });

    const first = await request(app, 'GET', '/api/restaurants');
    expect(first.status).toBe(200);
    expect(registry.snapshot().totals.cache).toEqual({
      hits: 0,
      stores: 1, // captured
      evictions: 0,
      revalidations: 0,
      eligible: 1, // the handler ran: this miss is a store-servable read
    });

    const hit = await request(app, 'GET', '/api/restaurants'); // fresh, no INM
    expect(hit.status).toBe(200);
    expect(registry.snapshot().totals.cache).toMatchObject({ hits: 1, stores: 1 });

    const reval = await request(app, 'GET', '/api/restaurants', { 'if-none-match': first.headers.etag! });
    expect(reval.status).toBe(304);
    expect(registry.snapshot().totals.cache).toEqual({
      hits: 1,
      stores: 1,
      evictions: 0,
      revalidations: 1, // fresh-store 304, zero SQL
      eligible: 1, // neither the hit nor the fresh 304 ran the handler
    });

    // A second fresh hit after the revalidation still tallies (order-free:
    // the entry is unchanged).
    const hit2 = await request(app, 'GET', '/api/restaurants');
    expect(hit2.status).toBe(200);
    expect(registry.snapshot().totals.cache).toMatchObject({ hits: 2, stores: 1, revalidations: 1, eligible: 1 });

    // Every opt-out path leaves the tally EXACTLY where it was.
    await request(app, 'GET', '/api/restaurants', { authorization: 'Bearer unit-*-jwt' });
    await request(app, 'GET', `/api/restaurants/${RID}/menu`);
    await request(app, 'POST', '/api/restaurants');
    await request(app, 'HEAD', '/api/restaurants');
    expect(registry.snapshot().totals.cache).toEqual({
      hits: 2,
      stores: 1,
      evictions: 0,
      revalidations: 1,
      eligible: 1, // bearer/sub-path/POST/HEAD never reach the capture branch
    });
  });

  it('STALE revalidation with unchanged bytes tallies store+revalidation+eligible (never a hit)', async () => {
    // OWN ttl=1 boot: the fresh store CANNOT go stale on the ladder above
    // (TTL 60 s), and a stale entry re-running the handler is precisely the
    // arm whose honesty needs pinning — session-103's "the DB read already
    // happened" case, now visible in the tally.
    const stale = await bootChain(1, 0, 50);
    try {
      const before = stale.registry.snapshot().totals.cache;
      expect(before).toEqual({ hits: 0, stores: 0, evictions: 0, revalidations: 0, eligible: 0 });
      const first = await request(stale.app, 'GET', '/api/restaurants');
      expect(stale.registry.snapshot().totals.cache.stores).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 1200)); // TTL expiry
      const reval = await request(stale.app, 'GET', '/api/restaurants', {
        'if-none-match': first.headers.etag!,
      });
      expect(reval.status).toBe(304);
      // handler RE-RAN (unavoidable without server-side versioning), the
      // unchanged bytes RE-CAPTURED (store #2) and the 304 folded as a
      // revalidation — NOT a hit: this branch never served store bytes.
      expect(stale.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 2,
        evictions: 0,
        revalidations: 1,
        eligible: 2, // BOTH requests ran the handler: the miss AND the stale re-read
      });
    } finally {
      await stale.app.close();
    }
  });

  it('disabled feature counts NOTHING: ttl=0 passes every whitelisted read through', async () => {
    const off = await bootChain(0, 0, 50);
    try {
      const a = await request(off.app, 'GET', '/api/restaurants');
      expect(a.headers['cache-control']).toBeUndefined();
      await request(off.app, 'GET', '/api/restaurants');
      await request(off.app, 'GET', '/api/restaurants', { 'if-none-match': a.headers.etag ?? '' });
      expect(off.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 0,
        evictions: 0,
        revalidations: 0,
        eligible: 0, // a disabled feature has no cache-eligible requests at all
      });
    } finally {
      await off.app.close();
    }
  });
});

describe('public-read http cache — eviction tally at the cap (session 138)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;

  // cap=1: every NEW distinct URL evicts the previous single entry, so the
  // onEvict fold is exercised exactly once per overflow — the ONE event
  // class the middleware branches never emit.
  beforeAll(async () => {
    ({ app, registry } = await bootChain(60, 0, 1));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });
  afterAll(async () => {
    await app.close();
  });

  it('overflow records evictions WITHOUT touching hits/stores/revalidations shape; every store rode an eligible', async () => {
    const a = await request(app, 'GET', '/api/restaurants'); // store #1
    expect(registry.snapshot().totals.cache).toMatchObject({ evictions: 0, stores: 1 });
    const b = await request(app, 'GET', '/api/search?q=x'); // store #2 -> evicts #1
    expect(registry.snapshot().totals.cache).toMatchObject({ evictions: 1, stores: 2 });
    const c = await request(app, 'GET', '/api/search?q=y'); // store #3 -> evicts #2
    expect(registry.snapshot().totals.cache).toMatchObject({ evictions: 2, stores: 3 });
    // the just-evicted /api/restaurants is a MISS now: re-store, evict #3
    const again = await request(app, 'GET', '/api/restaurants');
    expect(again.status).toBe(200);
    expect(registry.snapshot().totals.cache).toEqual({
      hits: 0,
      stores: 4,
      evictions: 3,
      revalidations: 0,
      eligible: 4, // all four requests were handler passes: stores <= eligible
    });
    // a fresh hit on the surviving entry tallies a hit, no new store/evict
    await request(app, 'GET', '/api/restaurants');
    expect(registry.snapshot().totals.cache).toMatchObject({ hits: 1, stores: 4, evictions: 3 });
    void a;
    void b;
    void c;
  });

  it('a whitelisted 4xx passthrough counts eligible ONCE and stores nothing (session 140)', async () => {
    const before = registry.snapshot().totals.cache;
    const boom = await request(app, 'GET', '/api/search?q=boom');
    expect(boom.status).toBe(404); // the error body, transparent to the cache layer
    expect(boom.headers['cache-control']).toBeUndefined(); // never a stored validator
    const after = registry.snapshot().totals.cache;
    expect(after.eligible).toBe(before.eligible + 1); // the handler DID run
    expect(after.stores).toBe(before.stores); // nothing captured, nothing evicted
    expect(after.evictions).toBe(before.evictions);
    expect(after.hits).toBe(before.hits);
    expect(after.revalidations).toBe(before.revalidations);
    // a SECOND read of the same 4xx URL is eligible again — a failure is
    // never remembered (no negative caching).
    const boom2 = await request(app, 'GET', '/api/search?q=boom');
    expect(boom2.status).toBe(404);
    expect(registry.snapshot().totals.cache.eligible).toBe(before.eligible + 2);
    expect(registry.snapshot().totals.cache.stores).toBe(before.stores);
  });
});

describe('public-read http cache — HTTP_CACHE_TTL_SEC=0 disables the feature (e2e boot path)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await bootChain(0));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });

  afterAll(async () => {
    await app.close();
  });

  it('every whitelisted read passes fully transparent — no cache headers, handler every time', async () => {
    const a = await request(app, 'GET', '/api/restaurants');
    expect(a.status).toBe(200);
    expect(a.headers['cache-control']).toBeUndefined();
    const b = await request(app, 'GET', '/api/restaurants', { 'if-none-match': a.headers.etag ?? '' });
    expect(b.headers['cache-control']).toBeUndefined();
    expect(calls.list).toBe(2); // both requests hit the handler
  });
});

describe('public-read http cache — TTL expiry + stale revalidation (ttl=1s)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;
  let root: PinoInstance;

  beforeAll(async () => {
    ({ app, registry, root } = await bootChain(1));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });

  afterAll(async () => {
    await app.close();
  });

  it('after expiry the handler re-runs; unchanged bytes still answer 304, changed bytes 200 with a NEW etag', async () => {
    const first = await request(app, 'GET', `/api/restaurants/${RID}`);
    expect(first.status).toBe(200);
    const etag1 = first.headers.etag!;
    expect(calls.detail).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    // Stale revalidation: the DB read HAPPENS (no cheap server-side
    // versioning exists) but identical bytes still skip the transfer.
    // NOTE: every capture RE-STAMPS the entry, so each stale phase below
    // needs its own sleep.
    const staleReval = await request(app, 'GET', `/api/restaurants/${RID}`, { 'if-none-match': etag1 });
    expect(staleReval.status).toBe(304);
    expect(calls.detail).toBe(2);
    expect(staleReval.headers.etag).toBe(etag1);

    await new Promise((resolve) => setTimeout(resolve, 1200));

    // Same stale rule, unchanged body, NO revalidation -> handler re-runs
    // and the full 200 goes out again.
    const stalePlain = await request(app, 'GET', `/api/restaurants/${RID}`);
    expect(stalePlain.status).toBe(200);
    expect(calls.detail).toBe(3);

    version = 2;
    await new Promise((resolve) => setTimeout(resolve, 1200));

    const changed = await request(app, 'GET', `/api/restaurants/${RID}`, { 'if-none-match': etag1 });
    expect(changed.status).toBe(200);
    expect(changed.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(changed.headers.etag).not.toBe(etag1);
    expect(JSON.parse(changed.body).v).toBe(2);

    // bucket tally across the whole TTL episode: 3 fresh-ish 200s + 1 304,
    // all one minted key
    const snap = registry.restaurantSnapshot(RID);
    expect(snap.totals.byStatus['2xx']).toBe(3);
    expect(snap.totals.byStatus['3xx']).toBe(1);
    expect(snap.routes.find((r) => r.route === 'GET /api/restaurants/:id')!.requests).toBe(4);
  });
});

describe('browse gzip layer over the same chain (session 108 — order IS the contract)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;
  let root: PinoInstance;
  let lines: Record<string, unknown>[];
  let gzipEtag = '';
  let decodedCapture = '';

  // minBytes=64: the list probe body (~95 B) clears it, the detail probe
  // (~51 B) deliberately does not — one real boot exercises BOTH arms.
  beforeAll(async () => {
    ({ app, registry, root, lines } = await bootChain(60, 64));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    version = 1;
  });

  afterAll(async () => {
    await app.close();
  });

  it('gzip capture: encoded 200 whose ETag is the hash of the DECODED bytes', async () => {
    const gz = await request(app, 'GET', '/api/restaurants', { 'accept-encoding': 'gzip' });
    expect(gz.status).toBe(200);
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(gz.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(gz.headers['cache-control']).toBe('public, max-age=60');
    const decoded = gunzipSync(gz.bytes);
    decodedCapture = decoded.toString('utf8');
    gzipEtag = gz.headers.etag!;
    // THE rule of this layer: the validator names the uncompressed payload
    // — what the store hashed and what any encoding round-trips to.
    expect(etagFor(decoded)).toBe(gzipEtag);
    // the encoded length is sent byte-exact (no chunked fallback)
    expect(gz.headers['content-length']).toBe(String(gz.bytes.length));
    const vary = new Set(
      String(gz.headers.vary)
        .split(',')
        .map((p) => p.trim().toLowerCase()),
    );
    expect([...vary].sort()).toEqual(['accept-encoding', 'authorization']);
    expect(calls.list).toBe(1);
  });

  it('identity variant of the SAME stored entry: byte-transparent, SAME ETag, cache Vary stays pinned', async () => {
    const id = await request(app, 'GET', '/api/restaurants');
    expect(id.status).toBe(200);
    expect(id.headers['content-encoding']).toBeUndefined();
    expect(id.headers.etag).toBe(gzipEtag);
    expect(id.headers.vary).toBe('Authorization'); // never extended for an identity response
    expect(Buffer.compare(Buffer.from(id.body, 'utf8'), Buffer.from(decodedCapture, 'utf8'))).toBe(0);
    expect(calls.list).toBe(1); // served from the store — the no-AE preflight left the cache fully in charge
  });

  it('store-served gzip hit re-encodes WITHOUT the handler and decodes identically', async () => {
    const gz2 = await request(app, 'GET', '/api/restaurants', { 'accept-encoding': 'gzip' });
    expect(gz2.status).toBe(200);
    expect(gz2.headers['content-encoding']).toBe('gzip');
    expect(gz2.headers.etag).toBe(gzipEtag);
    expect(gunzipSync(gz2.bytes).toString('utf8')).toBe(decodedCapture);
    expect(calls.list).toBe(1); // ORDER PROOF: registering gzip AFTER the cache would leave this hit identity
  });

  it('gzip revalidation answers 304 with no body and NO Content-Encoding', async () => {
    const reval = await request(app, 'GET', '/api/restaurants', {
      'accept-encoding': 'gzip',
      'if-none-match': gzipEtag,
    });
    expect(reval.status).toBe(304);
    expect(reval.bytes.length).toBe(0);
    expect(reval.headers['content-encoding']).toBeUndefined();
    expect(reval.headers.etag).toBe(gzipEtag);
    expect(calls.list).toBe(1);
  });

  it('below-threshold browse body keeps identity bytes even when gzip is wanted', async () => {
    const detail = await request(app, 'GET', `/api/restaurants/${RID}`, { 'accept-encoding': 'gzip' });
    expect(detail.status).toBe(200);
    expect(detail.headers['content-encoding']).toBeUndefined();
    expect(JSON.parse(detail.body).id).toBe(RID);
    expect(detail.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(detail.headers.vary).toBe('Authorization');
  });

  it('scope: non-whitelisted routes and HEAD never encode; bearer opts out of CACHE only, not of encoding', async () => {
    const cuisines = await request(app, 'GET', '/api/restaurants/meta/cuisines', { 'accept-encoding': 'gzip' });
    expect(cuisines.headers['content-encoding']).toBeUndefined();
    expect(cuisines.headers['cache-control']).toBeUndefined();

    const head = await request(app, 'HEAD', '/api/restaurants', { 'accept-encoding': 'gzip' });
    expect(head.headers['content-encoding']).toBeUndefined();
    expect(head.bytes.length).toBe(0);

    const authed = await request(app, 'GET', '/api/restaurants', {
      'accept-encoding': 'gzip',
      authorization: 'Bearer unit-*-jwt',
    });
    expect(authed.status).toBe(200);
    expect(authed.headers['content-encoding']).toBe('gzip');
    // Bearer opts out of the CACHE entirely — no strong validator, only
    // Express's own automatic weak ETag (res.send freshness) remains.
    expect(authed.headers.etag).toMatch(/^W\/"[^"]+"$/);
    expect(authed.headers['cache-control']).toBeUndefined();
    expect(gunzipSync(authed.bytes).toString('utf8')).toContain('Probe Warung');
  });

  it('the gzip variants tally onto the SAME template key for metrics', async () => {
    const row = registry.snapshot().routes.find((r) => r.route === 'GET /api/restaurants');
    expect(row).toBeDefined();
    // capture(2xx) + identity store hit(2xx) + gzip store hit(2xx) + 304(3xx) + bearer(2xx)
    expect(row!.requests).toBe(5);
    expect(row!.byStatus['2xx']).toBe(4);
    expect(row!.byStatus['3xx']).toBe(1);
    await drain(root);
    const access200 = lines.filter((l) => {
      const req = l.req as { method?: string; url?: string } | undefined;
      const res = l.res as { statusCode?: number } | undefined;
      return res?.statusCode === 200 && req?.url === '/api/restaurants' && req?.method === 'GET';
    });
    expect(access200.length).toBe(4); // every encoded GET 200 kept its access line (HEAD excluded)
  });
});

// ---------------------------------------------------------------------------
// Session 152 (Phase 18 #2): the STORE-FREE private revalidation arm.
// GET /api/users/me/favorites and GET /api/reviews/my with a bearer answer
// a strong ETag recomputed from THIS request's live bytes plus
// `Cache-Control: private, no-cache`. Contracts pinned here that unit tests
// cannot prove:
//  1. no private body EVER joins the URL-keyed store (cross-identity leak
//     class impossible by construction);
//  2. a matching If-None-Match collapses ONLY the bytes — the handler runs
//     (the honest no-zero-SQL arm), the 304 ships no Content-Length;
//  3. INVALIDATION CONTRACT: a changed body between two reads CANNOT
//     answer 304 — the validator is a hash of the just-computed bytes, so
//     a stale hearts list is unreachable BY CONSTRUCTION;
//  4. every other bearer'd route stays byte-transparent (session-103 rule
//     intact) and ttl=0 turns BOTH arms off.
// ---------------------------------------------------------------------------
describe('private-read ETag revalidation — live chain (session 152)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;
  let store: HttpCacheStore;
  const BEARER = { authorization: 'Bearer unit-*-jwt' };

  beforeAll(async () => {
    ({ app, registry, store } = await bootChain(60, 0, 50));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    pv = 1;
  });
  afterAll(async () => {
    await app.close();
  });

  it('bearer favorites read: 200 with strong ETag over the live bytes + private, no-cache; the STORE stays empty', async () => {
    const c0 = calls.favorites;
    const first = await request(app, 'GET', '/api/users/me/favorites', BEARER);
    expect(first.status).toBe(200);
    expect(first.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(first.headers.etag).toBe(etagFor(first.bytes)); // validator == THIS body
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(String(first.headers.vary ?? '').toLowerCase()).toContain('authorization');
    expect(calls.favorites).toBe(c0 + 1); // handler ran (guard/auth semantics stay its own business)
    expect(store.size).toBe(0); // STORE-FREE: private bytes never enter the URL-keyed store
  });

  it('matching If-None-Match: 304 with zero body bytes; handler STILL ran (bandwidth-only collapse, honest)', async () => {
    const first = await request(app, 'GET', '/api/reviews/my', BEARER);
    expect(first.status).toBe(200);
    const c0 = calls.myReviews;
    const reval = await request(app, 'GET', '/api/reviews/my', {
      ...BEARER,
      'if-none-match': first.headers.etag!,
    });
    expect(reval.status).toBe(304);
    expect(reval.bytes.length).toBe(0);
    expect(reval.headers.etag).toBe(first.headers.etag);
    expect(reval.headers['cache-control']).toBe('private, no-cache');
    expect(reval.headers['content-length']).toBeUndefined();
    expect(reval.headers['content-type']).toBeUndefined();
    expect(calls.myReviews).toBe(c0 + 1); // the read happened; only the bytes collapsed
    expect(store.size).toBe(0); // a revalidation stores nothing either
  });

  it('INVALIDATION CONTRACT: changed bytes between reads can NEVER answer 304 (new etag, full body)', async () => {
    const before = await request(app, 'GET', '/api/users/me/favorites', BEARER);
    expect(before.status).toBe(200);
    pv = 2; // a heart toggle changed the list between the two reads
    try {
      const after = await request(app, 'GET', '/api/users/me/favorites', {
        ...BEARER,
        'if-none-match': before.headers.etag!,
      });
      expect(after.status).toBe(200); // NEVER 304
      expect(after.headers.etag).not.toBe(before.headers.etag);
      expect(JSON.parse(after.body).items[0].v).toBe(2); // the fresh bytes, not the client's stale copy
    } finally {
      pv = 1;
    }
  });

  it('non-private bearer routes and anonymous private-template reads stay byte-transparent', async () => {
    const authedPublic = await request(app, 'GET', '/api/restaurants', BEARER);
    expect(authedPublic.headers['cache-control']).toBeUndefined(); // session-103 rule intact

    const authedOther = await request(app, 'GET', '/api/orders/my', BEARER); // no probe route -> 404
    expect(authedOther.headers['cache-control']).toBeUndefined(); // whitelist gate: not even the 404 leg

    const anonPrivate = await request(app, 'GET', '/api/users/me/favorites');
    expect(anonPrivate.status).toBe(200); // probes carry no guards (the REAL route 401s)
    expect(anonPrivate.headers['cache-control']).toBeUndefined(); // the private arm needs a bearer
    expect(anonPrivate.headers.etag).toMatch(/^W\//); // only Express's own weak tag, untouched
  });

  it('POST and HEAD on a private template are fully transparent', async () => {
    const post = await request(app, 'POST', '/api/users/me/favorites', BEARER); // no probe POST -> 404
    expect(post.headers['cache-control']).toBeUndefined();
    const head = await request(app, 'HEAD', '/api/users/me/favorites', BEARER);
    expect(head.headers['cache-control']).toBeUndefined();
  });

  it('the private 304 folds into revalidations ONLY; private 200s and public tallies are undisturbed', async () => {
    const t = await bootChain(60, 0, 50);
    try {
      const B = { authorization: 'Bearer unit-*-jwt' };
      expect(t.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 0,
        evictions: 0,
        revalidations: 0,
        eligible: 0,
      });
      await request(t.app, 'GET', '/api/users/me/favorites', B); // private 200 capture leg: NOTHING tallies
      await request(t.app, 'GET', '/api/reviews/my', B); // private 200 again: still NOTHING
      expect(t.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 0,
        evictions: 0,
        revalidations: 0,
        eligible: 0, // the public served-from-cache denominator stays pure (session 140)
      });
      const first = await request(t.app, 'GET', '/api/users/me/favorites', B);
      const reval = await request(t.app, 'GET', '/api/users/me/favorites', {
        ...B,
        'if-none-match': first.headers.etag!,
      });
      expect(reval.status).toBe(304);
      expect(t.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 0,
        evictions: 0,
        revalidations: 1, // third arm rides revalidations, never stores/hits/eligible
        eligible: 0,
      });
      const pub = await request(t.app, 'GET', '/api/restaurants'); // public miss still tallies alone
      expect(pub.status).toBe(200);
      expect(t.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 1,
        evictions: 0,
        revalidations: 1,
        eligible: 1,
      });
    } finally {
      await t.app.close();
    }
  });

  it('HTTP_CACHE_TTL_SEC=0 turns BOTH arms off: private reads pass fully transparent', async () => {
    const off = await bootChain(0, 0, 50);
    try {
      const priv = await request(off.app, 'GET', '/api/users/me/favorites', {
        authorization: 'Bearer unit-*-jwt',
      });
      expect(priv.status).toBe(200);
      expect(priv.headers['cache-control']).toBeUndefined();
      expect(priv.headers.etag).toMatch(/^W\//); // Express's own weak tag only
      const plain = await request(off.app, 'GET', '/api/users/me/favorites', {
        authorization: 'Bearer unit-*-jwt',
      });
      expect(plain.status).toBe(200);
      expect(plain.headers['cache-control']).toBeUndefined(); // no arm, no headers, ever
      // NOTE (session-103 wire truth restated): a cold If-None-Match replay
      // HERE can still be answered 304 by EXPRESS's own res.send freshness
      // against that weak tag — that is NOT this feature and must not be
      // confused with the private arm; with the feature off we pin only
      // "we touched nothing".
    } finally {
      await off.app.close();
    }
  });
});

describe('owner portal private revalidation — live chain (session 157)', () => {
  let app: INestApplication;
  let registry: RequestMetricsRegistry;
  let store: HttpCacheStore;
  const BEARER = { authorization: 'Bearer unit-*-jwt' };

  beforeAll(async () => {
    ({ app, registry, store } = await bootChain(60, 0, 50));
    for (const k of Object.keys(calls)) calls[k as keyof typeof calls] = 0;
    ov = 1;
  });
  afterAll(async () => {
    await app.close();
  });

  it('bearer inbox read: 200 + strong ETag over the live bytes + private, no-cache; store stays empty', async () => {
    const c0 = calls.inbox;
    const first = await request(app, 'GET', `/api/restaurants/${RID}/orders`, BEARER);
    expect(first.status).toBe(200);
    expect(first.headers.etag).toMatch(STRONG_ETAG_RE);
    expect(first.headers.etag).toBe(etagFor(first.bytes)); // validator == THIS body
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(String(first.headers.vary ?? '').toLowerCase()).toContain('authorization');
    expect(calls.inbox).toBe(c0 + 1);
    expect(store.size).toBe(0); // STORE-FREE: owner bytes never enter the URL-keyed store
  });

  it('analytics INM replay: 304 zero body bytes; handler STILL ran (bytes collapse, not SQL)', async () => {
    const first = await request(app, 'GET', `/api/restaurants/${RID}/orders/analytics`, BEARER);
    expect(first.status).toBe(200);
    expect(first.headers.etag).toBe(etagFor(first.bytes));
    const c0 = calls.ownerAnalytics;
    const reval = await request(app, 'GET', `/api/restaurants/${RID}/orders/analytics`, {
      ...BEARER,
      'if-none-match': first.headers.etag!,
    });
    expect(reval.status).toBe(304);
    expect(reval.bytes.length).toBe(0);
    expect(reval.headers.etag).toBe(first.headers.etag);
    expect(reval.headers['content-length']).toBeUndefined();
    expect(reval.headers['content-type']).toBeUndefined();
    expect(calls.ownerAnalytics).toBe(c0 + 1); // the aggregate query ran; only bytes collapsed
    expect(store.size).toBe(0);
  });

  it('INVALIDATION CONTRACT: a completed order (body change) can NEVER 304 the inbox', async () => {
    const before = await request(app, 'GET', `/api/restaurants/${RID}/orders`, BEARER);
    expect(before.status).toBe(200);
    ov = 2; // a new order landed between the two reads
    try {
      const after = await request(app, 'GET', `/api/restaurants/${RID}/orders`, {
        ...BEARER,
        'if-none-match': before.headers.etag!,
      });
      expect(after.status).toBe(200); // NEVER 304
      expect(after.headers.etag).not.toBe(before.headers.etag);
      expect(JSON.parse(after.body).items[0].v).toBe(2); // fresh rows, not the client's stale copy
    } finally {
      ov = 1;
    }
  });

  it('SSE sibling /orders/stream stays FULLY TRANSPARENT (capture would hang the stream)', async () => {
    const c0 = calls.stream;
    const res = await request(app, 'GET', `/api/restaurants/${RID}/orders/stream`, BEARER);
    expect(res.status).toBe(200);
    expect(calls.stream).toBe(c0 + 1);
    // Nest's own SSE default is EXACTLY 'private, no-cache, no-store,
    // must-revalidate, max-age=0, no-transform' (@nestjs/core sse-stream.js)
    // — its prefix collides with the arm signature, so the honest pin is
    // the FULL Nest value (the arm's exact 'private, no-cache' would prove
    // a capture) plus the ABSENCE of a strong ETag the arm would stamp.
    expect(res.headers['cache-control']).toBe(
      'private, no-cache, no-store, must-revalidate, max-age=0, no-transform',
    );
    expect(res.headers.etag).toBeUndefined(); // the arm never validated this body
    expect(String(res.headers['content-type'] ?? '')).toContain('text/event-stream');
    expect(res.body).toContain('event: hello'); // bytes flowed, nothing buffered
    expect(store.size).toBe(0);
  });

  it('non-uuid and deeper segments on the owner templates are header-free', async () => {
    const junk = await request(app, 'GET', '/api/restaurants/meta/orders', BEARER); // probe has no pipe: 200, but NO arm headers
    expect(junk.status).toBe(200);
    expect(junk.headers['cache-control']).toBeUndefined();
    expect(junk.headers.etag).toMatch(/^W\//); // Express's own weak tag only

    const deeper = await request(app, 'GET', `/api/restaurants/${RID}/orders/anything`, BEARER); // 404
    expect(deeper.status).toBe(404);
    expect(deeper.headers['cache-control']).toBeUndefined(); // whitelist gate: not even the 404 leg

    const anon = await request(app, 'GET', `/api/restaurants/${RID}/orders/analytics`); // no bearer -> public rules: not a target
    expect(anon.headers['cache-control']).toBeUndefined();
    expect(anon.headers.etag).toMatch(/^W\//);
  });

  it('owner 304s tally revalidations ONLY; eligible denominator stays pure', async () => {
    const t = await bootChain(60, 0, 50);
    try {
      const B = { authorization: 'Bearer unit-*-jwt' };
      const cap = await request(t.app, 'GET', `/api/restaurants/${RID}/orders`, B);
      expect(cap.status).toBe(200);
      expect(t.registry.snapshot().totals.cache).toEqual({
        hits: 0,
        stores: 0,
        evictions: 0,
        revalidations: 0,
        eligible: 0, // capture leg tallies NOTHING (session-152 arm rule)
      });
      const reval = await request(t.app, 'GET', `/api/restaurants/${RID}/orders`, {
        ...B,
        'if-none-match': cap.headers.etag!,
      });
      expect(reval.status).toBe(304);
      expect(t.registry.snapshot().totals.cache.revalidations).toBe(1);
      expect(t.registry.snapshot().totals.cache.eligible).toBe(0);
      expect(t.registry.snapshot().totals.cache.stores).toBe(0);
    } finally {
      await t.app.close();
    }
  });

  it('HTTP_CACHE_TTL_SEC=0 turns the owner legs off too', async () => {
    const off = await bootChain(0, 0, 50);
    try {
      const leg = await request(off.app, 'GET', `/api/restaurants/${RID}/orders/analytics`, {
        authorization: 'Bearer unit-*-jwt',
      });
      expect(leg.status).toBe(200);
      expect(leg.headers['cache-control']).toBeUndefined();
      expect(leg.headers.etag).toMatch(/^W\//);
    } finally {
      await off.app.close();
    }
  });
});
