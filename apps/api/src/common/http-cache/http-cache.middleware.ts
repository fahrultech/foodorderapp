import type { NextFunction, Request, Response } from 'express';
import type { CacheCounter } from '../metrics/request-metrics';
import {
  type CacheTarget,
  HttpCacheStore,
  cacheTargetOf,
  etagFor,
  etagMatches,
  privateCacheTargetOf,
} from './http-cache';

/**
 * Public-read HTTP cache middleware (session 103) + the private-read
 * REVALIDATION arm (session 152, Phase 18 #2).
 *
 * PUBLIC arm — GET /api/restaurants, GET /api/restaurants/:id (uuid) and
 * GET /api/search for ANONYMOUS requests:
 *
 * - Fresh entry (within TTL) + matching If-None-Match  -> 304, the handler
 *   NEVER runs (zero SQL — proven live via the query logger).
 * - Fresh entry, no (or non-matching) If-None-Match    -> 200 served
 *   straight from the store, again zero SQL.
 * - Miss / stale entry -> handler runs, the JSON 200 body is captured,
 *   hashed and stored; a stale revalidation whose recomputed ETag still
 *   matches If-None-Match answers 304 without sending the bytes (the DB
 *   read already happened — honest, that is what TTL expiry means).
 *
 * PRIVATE arm — bearer'd GET on the whitelisted private templates
 * (`privateCacheTargetOf`: /api/users/me/favorites, /api/reviews/my, and
 * the uuid-gated owner portal pair /api/restaurants/:id/orders +
 * /api/restaurants/:id/orders/analytics — session 157).
 * Deliberately STORE-FREE: no body is ever keyed into HttpCacheStore, so
 * a cross-identity leak is impossible BY CONSTRUCTION and the invalida-
 * tion contract ("a write can never serve a stale hearts list") holds by
 * construction too — the validator is sha256 of THIS request's freshly
 * computed bytes, never a value learned from an earlier one. The handler
 * always runs (full SQL); only the BODY collapses on a matching
 * If-None-Match replay. Headers shipped on a JSON 200: strong `ETag`,
 * `Cache-Control: private, no-cache` (shared caches must never store,
 * the client's private copy must always revalidate) and `Vary:
 * Authorization` as the honest dimension marker. The two headers are
 * set PREEMPTIVELY before routing: a response carrying `no-cache` makes
 * Express's own freshness layer (the `fresh` module) always evaluate
 * req.fresh=false, so Express can never sneak a weak-ETag 304 out from
 * under this wrapper — the decision stays in one place on every leg.
 * Non-200 legs (401, 4xx, 5xx) keep the preemptive private, no-cache
 * verdict (a correct, conservative statement about a personal response)
 * but get NO ETag and NO body touching.
 *
 * Anything else (POST, bearer'd request on a non-private path, sub-path,
 * health, docs) is fully transparent: no headers are touched except
 * Express's own defaults. With ttlSec<=0 the ENTIRE feature — both arms
 * — is off, exactly the documented HTTP_CACHE_TTL_SEC=0 meaning; the
 * private arm inherits that off-switch so no second knob exists.
 *
 * ORDER-SENSITIVE: register LAST, after the metrics AND the pino-http
 * middlewares. Both hook `res.on('finish')` when THEY run for a request;
 * when this middleware short-circuits before routing, only requests that
 * passed through both are logged/counted — which is exactly the placement
 * that keeps served 304s visible in the metrics and the access log.
 *
 * Attribution on the short-circuit path: Express never routed the request,
 * so `req.route` would be absent and the finish-time template resolution
 * (session 98 contract) would degrade the sample to a normalized url and
 * drop restaurant attribution. This middleware therefore stamps
 * `req.route.path` with the EXACT controller template it whitelisted —
 * explicit attribution from a whitelist, never a url-shape heuristic.
 * The private arm needs NO stamp: its handler always runs, so the REAL
 * req.route is present on every leg.
 */
export interface HttpCacheMiddlewareOptions {
  ttlSec: number;
  store: HttpCacheStore;
  /**
   * Cache-dimension recorder (session 138). OPTIONAL on purpose: specs and
   * any other embedding may run the chain uncounted. The store's OWN
   * evictions ride the store's onEvict, never this callback — every event
   * class has exactly ONE producer, so totals can never double-count.
   */
  onCacheEvent?: (counter: CacheCounter) => void;
}

const CACHE_CONTROL_NO_VARIANT = new Set(['content-length', 'content-type', 'transfer-encoding']);

/** Null-safe cache-event fold — the recorder is optional by design. */
function record(
  onCacheEvent: ((counter: CacheCounter) => void) | undefined,
  counter: CacheCounter,
): void {
  if (onCacheEvent) onCacheEvent(counter);
}

function toBuffer(chunk: unknown, encoding?: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === 'string') {
    return Buffer.from(chunk, (typeof encoding === 'string' ? encoding : 'utf8') as BufferEncoding);
  }
  return Buffer.from(String(chunk));
}

function setCacheHeaders(res: Response, etag: string, ttlSec: number): void {
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', `public, max-age=${ttlSec}`);
  // The anonymous response is what this store caches; declaring the
  // dimension keeps any downstream cache honest if the route ever grows
  // a bearer-derived field (the middleware itself already opts out then).
  res.setHeader('Vary', 'Authorization');
}

function markTemplate(req: Request, target: CacheTarget): void {
  // Only when routing did NOT happen; a captured response keeps the REAL
  // req.route the Express router set. The value is the route PATH template
  // — routeKeyOf adds the METHOD itself at finish time (session 98
  // composition), exactly like a matched request would.
  if (!(req as { route?: unknown }).route) {
    (req as { route?: { path: string } }).route = { path: target.routePath };
  }
}

/**
 * Session-152 extraction of the session-103 capture wrapper, now shared by
 * BOTH arms. res.write/res.end are patched so the response bytes are
 * collected instead of reaching the socket during the handler; at end the
 * finisher inspects (and may mutate: statusCode, headers) the response and
 * returns whether the captured bytes are sent or the leg ends bodiless.
 * The original end chain is the browse-compression wrapper ABOVE us —
 * bodies handed back flow through the SAME gzip path as uncached
 * responses, which is exactly why the ETag stays a hash of the DECODED
 * bytes (session-108 contract, unchanged).
 */
function installBodyCapture(
  res: Response,
  finisher: (info: { body: Buffer; contentType: string }) => { sendBody: boolean },
): void {
  const originalEnd = res.end.bind(res);
  const chunks: Buffer[] = [];

  res.write = function (chunk?: unknown, encodingOrCb?: unknown, cb?: unknown): boolean {
    let encoding: unknown;
    let callback: unknown = cb;
    if (typeof encodingOrCb === 'function') {
      callback = encodingOrCb;
    } else {
      encoding = encodingOrCb;
    }
    if (chunk !== undefined && chunk !== null && chunk !== '') {
      chunks.push(toBuffer(chunk, encoding));
    }
    if (typeof callback === 'function') (callback as () => void)();
    return true;
  } as typeof res.write;

  res.end = function (chunk?: unknown, encodingOrCb?: unknown, cb?: unknown): Response {
    let encoding: unknown;
    let callback: unknown = cb;
    if (typeof chunk === 'function') {
      callback = chunk;
      chunk = undefined;
    } else if (typeof encodingOrCb === 'function') {
      callback = encodingOrCb;
    } else {
      encoding = encodingOrCb;
    }
    if (chunk !== undefined && chunk !== null && chunk !== '') {
      chunks.push(toBuffer(chunk, encoding));
    }
    const body = Buffer.concat(chunks);
    const contentType = String(res.getHeader('content-type') ?? '');
    const { sendBody } = finisher({ body, contentType });
    if (typeof callback === 'function') (callback as () => void)();
    return sendBody ? originalEnd(body) : originalEnd();
  } as typeof res.end;
}

export function createHttpCacheMiddleware(options: HttpCacheMiddlewareOptions) {
  const { ttlSec, store, onCacheEvent } = options;
  const ttlMs = ttlSec * 1000;

  return function httpCacheMiddleware(req: Request, res: Response, next: NextFunction): void {
    if (ttlSec <= 0 || req.method !== 'GET') {
      next();
      return;
    }
    if (req.headers.authorization !== undefined) {
      // Bearer opts out of the STORE (session 103). The ONLY bearer'd
      // reads that see any cache header are the private whitelist
      // templates (four since session 157), and only as store-free
      // revalidation (session 152): every other authenticated route
      // stays byte-transparent.
      const privateTarget = privateCacheTargetOf(requestPath(req));
      if (!privateTarget) {
        next();
        return;
      }
      servePrivateRevalidation(req, res, next);
      return;
    }
    const target = cacheTargetOfRequest(req);
    if (!target) {
      next();
      return;
    }

    const urlKey = req.url; // path + query — different filters, different entries
    const entry = store.get(urlKey);
    const fresh = entry !== undefined && Date.now() - entry.storedAtMs < ttlMs;

    if (fresh && entry) {
      markTemplate(req, target);
      if (etagMatches(req.headers['if-none-match'], entry.etag)) {
        record(onCacheEvent, 'revalidations'); // fresh-store 304: zero SQL
        res.statusCode = 304;
        setCacheHeaders(res, entry.etag, ttlSec);
        res.end();
        return;
      }
      record(onCacheEvent, 'hits'); // 200 straight from the store: zero SQL
      res.statusCode = 200;
      res.setHeader('Content-Type', entry.contentType);
      res.setHeader('Content-Length', entry.body.length);
      setCacheHeaders(res, entry.etag, ttlSec);
      res.end(entry.body);
      return;
    }

    // Miss or stale: run the handler, capture the bytes, store + validate.
    // Session 140 (Phase 16 #2): this entry point IS the honest cache
    // denominator — a whitelisted anonymous GET whose handler ran, i.e.
    // the miss the store could have served. Counted EXACTLY ONCE here,
    // whatever the handler finally answers (200 capture, stale 304, 4xx
    // passthrough), so hits/(hits+eligible) derives a true served-from-
    // cache rate. Disabled arms (ttl<=0), bearer'd and non-whitelisted
    // requests returned above and never inflate it. The private arm is
    // deliberately NOT part of this denominator: it never has a store
    // side, so mixing it in would silently deflate the public
    // served-from-cache rate the admin cards derive.
    record(onCacheEvent, 'eligible');
    installBodyCapture(res, ({ body, contentType }) => {
      if (res.statusCode === 200 && contentType.includes('application/json')) {
        const etag = etagFor(body);
        store.set(urlKey, { etag, body, contentType, storedAtMs: Date.now() });
        record(onCacheEvent, 'stores'); // captured into the store (cap evictions ride onEvict)
        setCacheHeaders(res, etag, ttlSec);
        if (etagMatches(req.headers['if-none-match'], etag)) {
          // Stale revalidation with an unchanged body: handler DID read
          // (unavoidable without cheap server-side versioning), the
          // response only skips the bytes.
          record(onCacheEvent, 'revalidations');
          res.statusCode = 304;
          for (const header of CACHE_CONTROL_NO_VARIANT) res.removeHeader(header);
          return { sendBody: false };
        }
        return { sendBody: true };
      }
      return { sendBody: body.length > 0 };
    });

    next();
  };

  /**
   * Store-free ETag revalidation for the private read templates
   * (session 152; owner portal pair added session 157). Handler ALWAYS
   * runs; the only thing this arm decides is whether the freshly
   * computed bytes are sent or just validated.
   */
  function servePrivateRevalidation(req: Request, res: Response, next: NextFunction): void {
    // Preemptive before routing: `no-cache` pins req.fresh=false in
    // Express's own freshness evaluation (the `fresh` module treats a
    // response carrying no-cache as ALWAYS stale), so no weak-ETag
    // 304 can ever be answered above this wrapper. Vary is the honest
    // dimension marker for anything downstream.
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('Vary', 'Authorization');

    installBodyCapture(res, ({ body, contentType }) => {
      if (res.statusCode === 200 && contentType.includes('application/json')) {
        const etag = etagFor(body);
        res.setHeader('ETag', etag);
        if (etagMatches(req.headers['if-none-match'], etag)) {
          // Third revalidations arm (see request-metrics doc): the
          // handler read the live rows; the match proves the client's
          // stored copy is CURRENT, so the bytes collapse. A 304 here
          // can never be stale BY CONSTRUCTION.
          record(onCacheEvent, 'revalidations');
          res.statusCode = 304;
          for (const header of CACHE_CONTROL_NO_VARIANT) res.removeHeader(header);
          return { sendBody: false };
        }
      }
      return { sendBody: true };
    });

    next();
  }
}

function requestPath(req: Request): string {
  return req.path ?? (req.url ?? '/').split('?')[0];
}

function cacheTargetOfRequest(req: Request): CacheTarget | null {
  return cacheTargetOf(requestPath(req));
}
