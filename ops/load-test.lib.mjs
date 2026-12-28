export const thresholds = Object.freeze({
  http_req_failed: ['rate<0.01'],
  http_req_duration: ['p(95)<500', 'p(99)<1000'],
  checks: ['rate>0.99'],
});

const profiles = Object.freeze({
  smoke: Object.freeze({
    browse: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '15s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    browse: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      stages: Object.freeze([
        Object.freeze({ duration: '30s', target: 10 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '30s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '10s',
    }),
  }),
});

export function loadProfile(name) {
  const profile = profiles[name];
  if (!profile) {
    throw new Error(`Unknown load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

export function restaurantIds(payload) {
  const ids = payload?.items
    ?.map((item) => item?.id)
    .filter((id) => typeof id === 'string' && id.length > 0);
  if (!ids?.length) throw new Error('No restaurant ids found in bootstrap response.');
  return ids;
}

// Session 126 (Phase 13 cache-whitelist decision item): the rotation gained
// the `/api/search` leg — the third whitelisted cache TARGET template never
// had k6 traffic (session 104's leftover note). `?q=` is this route's param
// (the restaurant LIST filter is `search=` — different route, different
// param; mixing them up silently measures the wrong surface).
export function browsePath(iteration, restaurantId) {
  const paths = [
    '/restaurants?sort=rating&limit=20',
    '/restaurants/meta/cuisines',
    `/restaurants/${restaurantId}`,
    '/restaurants?search=rice&limit=20',
    '/search?q=nasi&limit=10',
  ];
  return paths[iteration % paths.length];
}

// ---------------------------------------------------------------------------
// Authenticated WRITE scenario (session 82). The cart on the storefront is
// client-side localStorage, so its API-side equivalent is the menu browse +
// order-create pair the checkout page submits. The pure parts (cart planning,
// payload shape, profiles) live here so load-test.contract.test.mjs pins them
// under `node --test` — the same reason the browse helpers live here.
// ---------------------------------------------------------------------------

/** Mirrors CreateOrderItemDto's @Max(50) — keep the two in lockstep. */
export const MAX_LINE_QTY = 50;

const AUTH_PROFILES = Object.freeze({
  smoke: Object.freeze({
    checkout: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '30s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    checkout: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      // Write-path iterations are heavier than browse (a transactional
      // order + two payment calls + stock guard), so the plateau is 10 VUs,
      // not the public browse profile's 25.
      stages: Object.freeze([
        Object.freeze({ duration: '20s', target: 5 }),
        Object.freeze({ duration: '40s', target: 10 }),
        Object.freeze({ duration: '1m', target: 10 }),
        Object.freeze({ duration: '20s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '15s',
    }),
  }),
});

export function authProfile(name) {
  const profile = AUTH_PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown auth load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

/**
 * Pure: pick order lines from a restaurant-detail payload that clear the
 * restaurant's minOrderCents (integer cents — the server recomputes every
 * money figure regardless). Dishes spell the availability flag `isAvailable`
 * on this API; `available`/`stock` are tolerated for future payloads.
 * `offset` rotates the starting dish so consecutive iterations spread load
 * across the menu instead of hammering one row (one dish per line, quantity
 * capped at MAX_LINE_QTY, spilling to a second line when needed).
 * Throws when the menu cannot satisfy the minimum — that is fixture drift,
 * not a perf result, and the caller aborts the test on it.
 */
export function planCart(menuItems, minOrderCents, offset = 0) {
  const pool = (Array.isArray(menuItems) ? menuItems : []).filter(
    (m) =>
      m &&
      typeof m.id === 'string' &&
      m.id.length > 0 &&
      Number.isFinite(m.priceCents) &&
      m.priceCents > 0 &&
      m.isAvailable !== false &&
      m.available !== false &&
      m.stock !== 0,
  );
  if (!pool.length) throw new Error('No orderable dishes in menu payload');
  const start = ((offset % pool.length) + pool.length) % pool.length;
  const rotated = pool.slice(start).concat(pool.slice(0, start));
  const target = Math.max(Number.isFinite(minOrderCents) ? minOrderCents : 0, 1);
  const lines = [];
  let subtotalCents = 0;
  for (const dish of rotated) {
    if (subtotalCents >= target) break;
    const need = target - subtotalCents;
    const quantity = Math.min(MAX_LINE_QTY, Math.max(1, Math.ceil(need / dish.priceCents)));
    lines.push({ menuItemId: dish.id, quantity });
    subtotalCents += quantity * dish.priceCents;
  }
  if (subtotalCents < target) {
    throw new Error(
      `Menu cannot reach min order ${target} cents within per-line cap ${MAX_LINE_QTY}`,
    );
  }
  return { lines, subtotalCents };
}

/**
 * Pure: CreateOrderDto body for a signed-in test customer. Deliberately
 * carries NO money fields — subtotal/fee/total/promo are recomputed
 * server-side (see OrdersService.create). The contact triple is required
 * unless the flow switches to a saved deliveryAddressId.
 */
export function orderPayload(restaurantId, lines, identity) {
  return {
    restaurantId,
    items: lines,
    customerName: identity.name,
    contactPhone: identity.phone,
    contactEmail: identity.email,
    deliveryAddress: identity.address,
  };
}

// ---------------------------------------------------------------------------
// Conditional-GET replay scenario (session 104, PERFORMANCE.md rec 6). The
// public browse profile never sends If-None-Match — k6 does not implement an
// HTTP cache — so the session-103 ETag layer only saves server-side SQL there.
// This scenario measures the 304 path head-on: one unconditional GET captures
// the ETag, then replays it, and every replay MUST be a 304 (read-only
// fixture, so the bytes never change).
// ---------------------------------------------------------------------------

/**
 * Pure: pick a replayable browse path. Session 126 (Phase 13 cache-whitelist
 * decision) completed the rotation with the FOURTH URL shape: `/api/search`
 * — the third route template `cacheTargetOf` whitelists (restaurant list,
 * uuid detail, list-with-search all rode here since session 104, but the
 * search route itself had zero replay traffic: the list `search=` filter is
 * a DIFFERENT route). `/restaurants/meta/cuisines` stays OUT: the whitelist
 * deliberately excludes SUB-PATHS, it can never answer 304, and slipping it
 * in here would make the honest 304 checks fail at runtime, not silently
 * measure the wrong thing. The contract test pins every shape here IS a
 * cacheTargetOf hit.
 */
export function cacheBrowsePath(iteration, restaurantId) {
  const paths = [
    '/restaurants?sort=rating&limit=20',
    `/restaurants/${restaurantId}`,
    '/restaurants?search=rice&limit=20',
    '/search?q=nasi&limit=10',
  ];
  return paths[iteration % paths.length];
}

/** Number of If-None-Match replays issued after each capture request. */
export const REPLAYS_PER_ITERATION = 2;

/**
 * Pure: a STRONG ETag is a quoted entity-tag without the `W/` prefix —
 * exactly what session 103's `etagFor` emits (`"<sha256-32hex>"`). A weak
 * tag would mean Express's auto-etag leaked past our layer (cold `*` case),
 * which is not what this profile is measuring.
 */
export function isStrongEtag(value) {
  return (
    typeof value === 'string' &&
    value.startsWith('"') &&
    value.endsWith('"') &&
    value.length > 2 &&
    !value.startsWith('W/')
  );
}

// ---------------------------------------------------------------------------
// Mixed hit/miss RATIO scenario (session 128, Phase 14 #1 — session 104's
// "intermediates" leftover). The browse profile is (steady-state) an all-
// capture fleet, the conditional profile is capture+revalidation; a REAL
// fleet interleaves: every page view is a fresh URL (miss -> capture),
// back-navigation revalidates the etag (hit -> 304), and plain refresh
// re-requests unconditionally (hit -> 200 served from the store, zero SQL).
// This scenario cycles exactly one leg of each class per iteration on the
// SAME URL, so the long-run composition is 1 miss : 1 revalidation : 1
// served — a 2/3 hit ratio with EXACTLY ONE handler run per iteration.
// The statement-window cross-check can therefore PREDICT the server cost:
// ~2 statements per capture and (near) zero elsewhere, and any drift IS
// the eviction/TTL-edge signal the profile exists to expose.
//
// Discoveries are unique `/api/search?q=` URLs because that whitelisted
// template is the only one with an unbounded key space — which is precisely
// what real fleet misses are (session 126's KEEP-decision fan-out, now
// measured at LOAD rate). The recycle/revalidate legs follow within ~ms on
// the just-captured URL, so they ride the RESIDENT entry (the bounded 500-
// entry store at these insert rates keeps recent keys alive for seconds).
// ---------------------------------------------------------------------------

/** The deterministic per-iteration leg cycle for the mixed profile. */
export const MIXED_LEGS = Object.freeze(['capture', 'revalidate', 'recycle']);

/**
 * Pure: which leg class runs at position `legIndex` of the fleet cycle.
 * 0 -> capture (unconditional GET on a fresh URL, MUST 200 + capture),
 * 1 -> revalidate (If-None-Match with the just-captured tag, MUST 304
 *      within the resident window; a 200 means the entry vanished first —
 *      honest TTL/eviction signal, counted, never hidden),
 * 2 -> recycle (same URL, NO If-None-Match — the "fresh hit" served
 *      straight from the store: 200, full bytes, zero SQL).
 */
export function mixedLegKind(legIndex) {
  const i = ((legIndex % MIXED_LEGS.length) + MIXED_LEGS.length) % MIXED_LEGS.length;
  return MIXED_LEGS[i];
}

/**
 * Pure: build the per-(VU, iteration) discovery URL — unique `q` keyed on
 * the run tag so two runs on one scratch DB can never share a store entry
 * (and a forgotten RUN_TAG is a loud error, not a silent warm-cache lie).
 * The q token is lowercase [a-z0-9]+ separators only: safe in a query
 * string without encoding, and the search route's sanitizer keeps it
 * index-served (session 84/126 doctrine).
 */
export function mixSearchUrl(runTag, vuId, iteration) {
  if (!/^[a-z0-9]+$/.test(String(runTag || ''))) {
    throw new Error(`RUN_TAG must be lowercase alphanumeric, got: ${runTag}`);
  }
  return `/search?q=${runTag}.${vuId}.${iteration}&limit=5`;
}

const MIXED_PROFILES = Object.freeze({
  smoke: Object.freeze({
    mixed: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '15s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    mixed: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      // Same VU shape as the public browse load profile so the latency
      // columns compare directly; each iteration carries 3 requests
      // (one per leg class), like the conditional replay profile.
      stages: Object.freeze([
        Object.freeze({ duration: '30s', target: 10 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '30s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '10s',
    }),
  }),
});

export function mixedProfile(name) {
  const profile = MIXED_PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown mixed load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

const REVALIDATE_PROFILES = Object.freeze({
  smoke: Object.freeze({
    revalidate: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '15s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    revalidate: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      // Same VU shape as the public browse load profile so the latency
      // columns compare directly; each iteration carries
      // 1 + REPLAYS_PER_ITERATION requests.
      stages: Object.freeze([
        Object.freeze({ duration: '30s', target: 10 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '1m', target: 25 }),
        Object.freeze({ duration: '30s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '10s',
    }),
  }),
});

export function revalidateProfile(name) {
  const profile = REVALIDATE_PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown revalidate load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

// ---------------------------------------------------------------------------
// WRITE ladder over the cached+compressed stack (session 121, Phase 12).
// Session 104's conditional profile never exercised writes: this scenario
// pairs an ANONYMOUS cache-whitelisted browse GET (the session-82 ladder's
// detail read carried a bearer, which opts out of the cache entirely — so
// the write baseline predates the cache and never measured it under writes)
// with the create -> intent -> capture ladder, under the SHIPPED
// HTTP_CACHE_TTL_SEC and compression defaults. Same executor shape as the
// auth profile, plateau 5 not 10: the ladder now carries an extra browse
// request per iteration, so the request rate lands in the same band.
// Session 174 completed the iteration with the full post-checkout read
// ladder (receipt / next-statuses / buy-again — helpers below), so the
// collapsed statement budgets ride under load from then on: 7 requests per
// iteration.
// ---------------------------------------------------------------------------

const WRITE_PROFILES = Object.freeze({
  smoke: Object.freeze({
    ladder: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '30s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    ladder: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      stages: Object.freeze([
        Object.freeze({ duration: '20s', target: 3 }),
        Object.freeze({ duration: '40s', target: 5 }),
        Object.freeze({ duration: '1m', target: 5 }),
        Object.freeze({ duration: '20s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '15s',
    }),
  }),
});

export function writeProfile(name) {
  const profile = WRITE_PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown write load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

/**
 * The POST-CHECKOUT READ family for every order the ladder places
 * (session 174, Phase 21 #5): the receipt GET (rung 1, since session 121),
 * the status-transition probe (rung 2 — PUBLIC route: no bearer is the
 * shipped contract), and the buy-again revalidation (rung 3, the
 * OrderAgain island's server authority, session 149). Session 169/170
 * collapsed these reads to their 1/1/3-statement budgets in-process —
 * but no k6 profile ever rode them under load, so a regression back to
 * eager hydration would have stayed invisible to the scheduled gate.
 * ONE source for all three paths: the profile builds its URLs here and
 * load-test.contract.test.mjs pins the exact ordered triple, so the
 * measured surface can never drift from the documented one.
 */
export function postCheckoutReadPaths(orderId) {
  return [
    `/orders/${orderId}`,
    `/orders/${orderId}/next-statuses`,
    `/orders/${orderId}/buy-again-plan`,
  ];
}

/**
 * Pure: the transition probe's `{next:[...]}` for a FRESH pending order.
 * Non-empty and carrying `confirmed` is the session-145-pinned status
 * machine (pending -> confirmed/cancelled are the only edges); membership
 * is pinned, not array length, so the machine can still evolve without
 * invalidating old baselines.
 */
export function nextStatusesOk(json) {
  const next = json?.next;
  return (
    Array.isArray(next) &&
    next.length > 0 &&
    next.every((s) => typeof s === 'string') &&
    next.includes('confirmed')
  );
}

// ---------------------------------------------------------------------------
// GUEST-shaped read arm (session 181, Phase 22 #6).
//
// The write ladder models the SIGNED-IN client only (session 174's honest
// note): its post-checkout reads ride the bearer rung. A real guest whose
// order email just arrived reads the SAME routes through different rungs —
// the typed `?contactEmail=` proof (session 76), the magic-link `?rt=`
// capability (session 135), and `?rt=` on the payment-list read (Phase 15
// #3, session 136). The guest rungs execute different ladder code (JS email
// compare / pure HMAC verify instead of the bearer JWT + owner join), so
// their statement budgets had NEVER ridden under load. This arm measures
// them: fixtures are guest orders PAID VIA rt (the one-click pay-from-email
// money ladder), then each iteration performs the three guest READS —
// anonymous, zero bearer, zero writes.
// ---------------------------------------------------------------------------

/**
 * Mirror of the product constant in apps/api/src/orders/receipt-access.ts
 * (the domain-separation prefix of the HMAC). The contract test extracts the
 * literal from that source and fails on drift — this mirror can never
 * silently outlive a purpose rotation.
 */
export const RECEIPT_TOKEN_PURPOSE = 'foodorder:receipt-access:v1';

/**
 * The arm mints SHORTER capabilities than the product default (72h): one
 * hour is orders of magnitude above any run window, and a forgotten scratch
 * token expires by itself. The mint below mirrors the product algorithm,
 * it is NOT the product signer (k6 cannot require dist/).
 */
export const RECEIPT_TOKEN_TTL_SEC = 3600;

/** Fixture count: default, hard ceiling (setup writes 3 requests per fixture). */
export const GUEST_FIXTURES_DEFAULT = 4;
export const GUEST_FIXTURES_MAX = 12;

/**
 * Pure: GUEST_FIXTURES parse — unset/garbage/non-positive -> default,
 * fractional floors, big values clamp to the ceiling (repo doctrine:
 * a knob is never a crash, never a surprise).
 */
export function guestFixtureCount(raw) {
  const n = Number(String(raw === undefined || raw === null ? '' : raw).trim());
  if (!Number.isFinite(n) || n <= 0) return GUEST_FIXTURES_DEFAULT;
  return Math.min(Math.floor(n), GUEST_FIXTURES_MAX);
}

/**
 * Pure: the fixture customer identity (proof rung compares the STORED
 * normalized email, so create and read must carry the SAME string — one
 * source, like orderPayload). Plain [a-z0-9] addresses: no encoding
 * surprises on the read leg; the contract test still pins the encoder for
 * exotic inputs.
 */
export function guestFixtureIdentity(i) {
  return {
    name: `K6 Guest ${i}`,
    phone: `+62 812 66${String(i).padStart(3, '0')}`,
    address: 'Jl. K6 Guest 1',
    email: `loadtest-guest${i}@load.test`,
  };
}

/**
 * Pure: std/raw base64 -> base64url. Byte-identical to Node's
 * Buffer.toString('base64url') (the alphabet swap plus padding removal),
 * which is what the PRODUCT signer uses — the contract test proves the
 * equivalence, so the k6 dialect (k6/crypto 'base64' output) can never
 * mint a token the server's verifier would reject on alphabet/padding.
 */
export function base64UrlFromBase64(b64) {
  return String(b64).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Pure receipt-capability mint mirroring the product algorithm:
 *   base64url("<orderId>|<expEpochSec>") + "." + base64url(hmac_sha256(PURPOSE + "|" + payloadB64))
 * `io` injects the two primitives so the SAME function body runs under k6
 * (k6/encoding rawurl + k6/crypto base64 -> base64UrlFromBase64) and under
 * the contract test (Node Buffer 'base64url' AND the simulated k6 path) —
 * all three dialects must land byte-identical (pinned).
 * The expiry arithmetic mirrors issueReceiptAccessToken exactly:
 * floor(now/1000) + max(1, floor(ttlSec)).
 */
export function mintReceiptToken(orderId, secret, ttlSec, io, nowMs = Date.now()) {
  if (!secret) throw new Error('receipt access tokens need a non-empty secret');
  const expSec = Math.floor(nowMs / 1000) + Math.max(1, Math.floor(ttlSec));
  const payloadB64 = io.b64url(`${orderId}|${expSec}`);
  const sigB64 = io.base64UrlHmac(`${RECEIPT_TOKEN_PURPOSE}|${payloadB64}`, secret);
  return `${payloadB64}.${sigB64}`;
}

/**
 * The guest READ family, ONE source (same doctrine as postCheckoutReadPaths:
 * what the profile runs and what the docs measure can never drift):
 *  1. receipt via the typed contact-email proof rung,
 *  2. receipt via the magic-link rt rung,
 *  3. payment list via the rt rung.
 * contactEmail is percent-encoded (session-132 wire truth: a RAW '+' in a
 * query decodes to a SPACE before normalizeContactEmail runs, so a
 * plus-address would honestly 404); the rt token is URL-safe by
 * construction and rides verbatim.
 */
export function guestReadPaths(orderId, contactEmail, rt) {
  return [
    `/orders/${orderId}?contactEmail=${encodeURIComponent(contactEmail)}`,
    `/orders/${orderId}?rt=${rt}`,
    `/orders/${orderId}/payments?rt=${rt}`,
  ];
}

/**
 * Phase 24 #2 — the FOURTH guest leg: the buy-again plan read on the rt
 * rung, the OrderAgain island's server ladder (session 149) opened with NO
 * bearer. Kept OUT of the guestReadPaths triple on purpose: the session
 * 181/182/183 pins (ordered triple, guest_reads == 3 x iterations) stay
 * byte-identical, and the plan rides its own guest_plan_reads counter and
 * its own budget line. The rt token rides verbatim (URL-safe by
 * construction); the contract test pins the route template against
 * orders.controller.ts, so a route move reds the selftest instead of
 * silently 404-ing the leg at run time.
 */
export function guestPlanPath(orderId, rt) {
  return `/orders/${orderId}/buy-again-plan?rt=${rt}`;
}

/**
 * Pure: the receipt body unlocked by a guest rung — id echo (the rung read
 * THIS row), still `pending` (the arm never touches statuses), and the
 * total an integer-cents value.
 */
export function guestReceiptOk(json, orderId) {
  return (
    !!json &&
    json.id === orderId &&
    json.status === 'pending' &&
    Number.isInteger(json.totalCents) &&
    json.totalCents > 0
  );
}

/**
 * Pure: the payment-list body on the rt rung — EXACTLY the one succeeded
 * row the setup money ladder created (the guest fixture paid once via
 * intent+capture), integer cents, and the row names this order.
 */
export function guestPaymentListOk(json, orderId, paymentId) {
  return (
    Array.isArray(json) &&
    json.length === 1 &&
    json[0]?.id === paymentId &&
    json[0]?.orderId === orderId &&
    json[0]?.status === 'succeeded' &&
    Number.isInteger(json[0]?.amountCents) &&
    json[0].amountCents > 0
  );
}

const GUEST_PROFILES = Object.freeze({
  smoke: Object.freeze({
    guest: Object.freeze({
      executor: 'constant-vus',
      vus: 1,
      duration: '30s',
      gracefulStop: '5s',
    }),
  }),
  load: Object.freeze({
    guest: Object.freeze({
      executor: 'ramping-vus',
      startVUs: 0,
      // Same executor shape as the write ladder's load profile (plateau 5):
      // the parity claim compares per-leg statement budgets at the same VU
      // plateau, so the run shapes must be identical, not merely similar.
      stages: Object.freeze([
        Object.freeze({ duration: '20s', target: 3 }),
        Object.freeze({ duration: '40s', target: 5 }),
        Object.freeze({ duration: '1m', target: 5 }),
        Object.freeze({ duration: '20s', target: 0 }),
      ]),
      gracefulRampDown: '10s',
      gracefulStop: '15s',
    }),
  }),
});

export function guestProfile(name) {
  const profile = GUEST_PROFILES[name];
  if (!profile) {
    throw new Error(`Unknown guest load-test profile: ${name}. Expected smoke or load.`);
  }
  return profile;
}

// ---------------------------------------------------------------------------
// CRAWL-COST legs (session 241, Phase 35 #4). The guest profile gained the
// two routes a crawler hits FIRST — the web server's /sitemap.xml and
// /robots.txt. They ride the WEB origin (the sitemap snapshot lives in the
// Next process, not the API), so the profile takes a second base URL
// (WEB_URL); unset means the legs are skipped and every pre-session pin
// keeps its exact meaning. What the legs GATE is amortization: session 237's
// SITEMAP_TTL_SEC snapshot means a warm sitemap.xml request fetches NOTHING
// from the API (the page walk's list hops are the crawl cost), so during an
// arm window the API must see only ONE cold walk (ceil(restaurants/PAGE_LIMIT)
// list fetches) no matter how many sitemap legs ran. ops/perf-check.sh
// counts the walk-shaped fetches from the API's own access lines (pino logs
// the FULL req.url, query included — apps/api/src/common/logging/http-
// logging.ts customSuccessMessage) and feeds the analyzer the exact number.
// ---------------------------------------------------------------------------

/**
 * The API-side walk-shape fragment the page walk emits on every hop. MIRRORS
 * apps/web/lib/sitemap-snapshot.ts (`limit=${PAGE_LIMIT}&page=${page}` with
 * PAGE_LIMIT = 50) — the ops contract test pins BOTH the product literal and
 * the perf-check.sh grep string against this constant, so a product-side
 * PAGE_LIMIT change or a route move reds the selftest instead of silently
 * vacuating the amortization gate.
 */
export const SITEMAP_WALK_QUERY = 'limit=50&page=';

/**
 * Pure: the two crawl legs in iteration order, ONE source (the write-arm
 * postCheckoutReadPaths doctrine — what the profile runs and what the docs
 * measure can never drift; the contract test pins the literals against
 * apps/web/app/sitemap.ts + robots.ts).
 */
export function crawlLegPaths() {
  return ['/sitemap.xml', '/robots.txt'];
}

/**
 * Pure: the served sitemap.xml body contract, all-against-the-run's own
 * WEB origin (never a literal, session 235's cross-check doctrine):
 *  - an XML document (<urlset> envelope),
 *  - BOTH static entries (home + /map, session 62/70),
 *  - AT LEAST ONE /restaurants/<id> entry — the page-walk proof: a sitemap
 *    that silently lost the restaurant list (the pre-session-237 bug class)
 *    fails the leg instead of re-baselining the docs.
 */
export function sitemapOk(text, origin) {
  if (typeof text !== 'string' || !origin) return false;
  const body = text.trimStart();
  if (!body.startsWith('<?xml')) return false;
  if (!body.includes('<urlset') || !body.includes('</urlset>')) return false;
  if (!body.includes(`<loc>${origin}/</loc>`)) return false;
  if (!body.includes(`<loc>${origin}/map</loc>`)) return false;
  return body.includes(`<loc>${origin}/restaurants/`);
}

/**
 * Pure: the served robots.txt body contract — the SAME literals the e2e
 * seo suite pins (User-Agent casing is what Next 15 emits on the wire,
 * session 229/233), plus the Sitemap line pointing at the run's own origin.
 */
export function robotsOk(text, origin) {
  if (typeof text !== 'string' || !origin) return false;
  return (
    text.includes('User-Agent: *') &&
    text.includes('Allow: /') &&
    text.includes('Disallow:') &&
    text.includes(`Sitemap: ${origin}/sitemap.xml`)
  );
}

/**
 * Pure: the buy-again plan shape — money stays INTEGER CENTS (hard rule),
 * every ordered line rides OR is named-skipped (never silently dropped:
 * lines + skipped cover exactly what the iteration created), and the
 * drift field is the documented subtraction, never an independent number.
 */
export function buyAgainPlanOk(json, orderId, orderedLines) {
  if (!json || json.orderId !== orderId) return false;
  const ints = [
    json.addedUnits,
    json.plannedSubtotalCents,
    json.snapshotSubtotalCents,
    json.priceDriftCents,
  ];
  return (
    Array.isArray(json.lines) &&
    Array.isArray(json.skipped) &&
    Array.isArray(json.clamped) &&
    json.lines.length + json.skipped.length === orderedLines &&
    ints.every(Number.isInteger) &&
    json.plannedSubtotalCents - json.snapshotSubtotalCents === json.priceDriftCents
  );
}
