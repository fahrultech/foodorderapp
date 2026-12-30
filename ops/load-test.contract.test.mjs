import assert from 'node:assert/strict';
import {
  GUEST_FIXTURES_DEFAULT,
  GUEST_FIXTURES_MAX,
  MAX_LINE_QTY,
  MIXED_LEGS,
  RECEIPT_TOKEN_PURPOSE,
  RECEIPT_TOKEN_TTL_SEC,
  REPLAYS_PER_ITERATION,
  SITEMAP_WALK_QUERY,
  authProfile,
  base64UrlFromBase64,
  browsePath,
  buyAgainPlanOk,
  cacheBrowsePath,
  crawlLegPaths,
  guestFixtureCount,
  guestFixtureIdentity,
  guestPaymentListOk,
  guestPlanPath,
  guestProfile,
  guestReadPaths,
  guestReceiptOk,
  isStrongEtag,
  loadProfile,
  mintReceiptToken,
  mixSearchUrl,
  mixedLegKind,
  mixedProfile,
  nextStatusesOk,
  orderPayload,
  planCart,
  postCheckoutReadPaths,
  restaurantIds,
  revalidateProfile,
  robotsOk,
  sitemapOk,
  thresholds,
  writeProfile,
} from './load-test.lib.mjs';

assert.deepEqual(restaurantIds({ items: [{ id: 'r1' }, { id: 'r2' }] }), ['r1', 'r2']);
assert.throws(() => restaurantIds({ items: [] }), /restaurant ids/i);
assert.throws(() => restaurantIds({}), /restaurant ids/i);

assert.equal(browsePath(0, 'abc'), '/restaurants?sort=rating&limit=20');
assert.equal(browsePath(1, 'abc'), '/restaurants/meta/cuisines');
assert.equal(browsePath(2, 'abc'), '/restaurants/abc');
assert.equal(browsePath(3, 'abc'), '/restaurants?search=rice&limit=20');
assert.equal(browsePath(4, 'abc'), '/search?q=nasi&limit=10');
assert.equal(browsePath(5, 'abc'), '/restaurants?sort=rating&limit=20');

const smoke = loadProfile('smoke');
assert.equal(smoke.browse.executor, 'constant-vus');
assert.equal(smoke.browse.vus, 1);
assert.equal(smoke.browse.duration, '15s');

const load = loadProfile('load');
assert.equal(load.browse.executor, 'ramping-vus');
assert.deepEqual(load.browse.stages, [
  { duration: '30s', target: 10 },
  { duration: '1m', target: 25 },
  { duration: '1m', target: 25 },
  { duration: '30s', target: 0 },
]);
assert.throws(() => loadProfile('unknown'), /profile/i);

assert.equal(thresholds.http_req_failed[0], 'rate<0.01');
assert.equal(thresholds.http_req_duration[0], 'p(95)<500');
assert.equal(thresholds.checks[0], 'rate>0.99');

// --- authenticated write scenario (session 82) ------------------------------

assert.equal(MAX_LINE_QTY, 50, 'must mirror CreateOrderItemDto @Max(50)');

const menu = [
  { id: 'cheap', priceCents: 500, isAvailable: true },
  { id: 'mid', priceCents: 20000, isAvailable: true },
  { id: 'gone', priceCents: 30000, isAvailable: false },
];
// cheapest rotated-first dish: quantity grows to clear the minimum
assert.deepEqual(planCart(menu, 1000, 0).lines, [{ menuItemId: 'cheap', quantity: 2 }]);
// offset rotates the starting dish so iterations spread across the menu
assert.deepEqual(planCart(menu, 1000, 1).lines, [{ menuItemId: 'mid', quantity: 1 }]);
// unavailable dishes are never picked, whatever the offset
for (let i = 0; i < 4; i += 1) {
  assert.ok(planCart(menu, 1, i).lines.every((l) => l.menuItemId !== 'gone'));
}
// per-line cap spills onto a second line
const spill = planCart(
  [
    { id: 'a', priceCents: 100, isAvailable: true },
    { id: 'b', priceCents: 10000, isAvailable: true },
  ],
  6000,
  0,
);
assert.deepEqual(spill.lines, [
  { menuItemId: 'a', quantity: 50 },
  { menuItemId: 'b', quantity: 1 },
]);
assert.equal(spill.subtotalCents, 15000);
// impossible menu and empty menu are fixture drift, not perf results
assert.throws(() => planCart([{ id: 'x', priceCents: 100, isAvailable: true }], 6000), /cannot reach min/i);
assert.throws(() => planCart([{ id: 'x', priceCents: 100, isAvailable: false }], 1), /orderable/i);
assert.throws(() => planCart([], 1), /orderable/i);
assert.throws(() => planCart(undefined, 1), /orderable/i);
// sold-out rows (stock 0) are excluded
assert.throws(() => planCart([{ id: 'z', priceCents: 900, isAvailable: true, stock: 0 }], 1), /orderable/i);

const payload = orderPayload('r1', [{ menuItemId: 'm1', quantity: 2 }], {
  name: 'LT',
  phone: '+62 811 00001',
  email: 'lt@load.test',
  address: 'Jl. Load Test 1',
});
assert.equal(payload.restaurantId, 'r1');
assert.deepEqual(payload.items, [{ menuItemId: 'm1', quantity: 2 }]);
assert.equal(payload.customerName, 'LT');
assert.equal(payload.contactEmail, 'lt@load.test');
// no client-supplied money survives the DTO surface
assert.ok(!('totalCents' in payload) && !('deliveryFeeCents' in payload) && !('promoCode' in payload));

const authSmoke = authProfile('smoke');
assert.equal(authSmoke.checkout.executor, 'constant-vus');
assert.equal(authSmoke.checkout.vus, 1);
const authLoad = authProfile('load');
assert.equal(authLoad.checkout.executor, 'ramping-vus');
assert.deepEqual(authLoad.checkout.stages, [
  { duration: '20s', target: 5 },
  { duration: '40s', target: 10 },
  { duration: '1m', target: 10 },
  { duration: '20s', target: 0 },
]);
assert.throws(() => authProfile('unknown'), /profile/i);

// --- conditional-GET replay scenario (session 104) ---------------------------

assert.equal(REPLAYS_PER_ITERATION, 2);

// The replay rotation must cover EVERY route template session 103
// whitelisted in cacheTargetOf — session 126 added the fourth URL shape,
// /api/search (the rotation previously only "searched" through the list
// `search=` filter, a DIFFERENT route; meta/cuisines can never 304 and
// stays OUT).
assert.equal(cacheBrowsePath(0, 'abc'), '/restaurants?sort=rating&limit=20');
assert.equal(cacheBrowsePath(1, 'abc'), '/restaurants/abc');
assert.equal(cacheBrowsePath(2, 'abc'), '/restaurants?search=rice&limit=20');
assert.equal(cacheBrowsePath(3, 'abc'), '/search?q=nasi&limit=10');
assert.equal(cacheBrowsePath(4, 'abc'), '/restaurants?sort=rating&limit=20');
for (let i = 0; i < 12; i += 1) {
  const p = cacheBrowsePath(i, 'abc');
  assert.ok(!p.includes('/meta/'), `replay path ${p} is not cache-whitelisted`);
}
// Mirror of the cacheTargetOf EXACT-PATH truth (query string stripped):
// every replay path must map to one of the three whitelisted templates —
// '/api/restaurants', '/api/restaurants/<uuid>' or '/api/search'. Anything
// else would be a transparent pass-through whose replay 200s and fails the
// profile's own abort contract; the pin catches the mistake at test time.
const contractIds = [
  'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  'ffffffff-1111-2222-3333-444444444444',
];
const CACHE_TEMPLATES = new Set(['/restaurants', '/search']);
for (let i = 0; i < 12; i += 1) {
  const p = cacheBrowsePath(i, contractIds[i % 2]);
  const pathOnly = p.split('?')[0];
  if (CACHE_TEMPLATES.has(pathOnly)) continue;
  assert.ok(pathOnly.startsWith('/restaurants/'), `replay path ${p} matches no whitelist template`);
  assert.equal(pathOnly.split('/').length, 3, `replay path ${p} is a sub-path`);
}
// session-103 cacheTargetOf truth: '/restaurants/<id>' is only a cache target
// when the id is a uuid — the replay profile must never hand it anything else.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
for (let i = 0; i < 12; i += 1) {
  const p = cacheBrowsePath(i, contractIds[i % 2]);
  const seg = p.startsWith('/restaurants/') ? p.slice('/restaurants/'.length) : null;
  assert.ok(seg === null || UUID_RE.test(seg), `replay detail path ${p} is not uuid-gated`);
}

// isStrongEtag mirrors etagFor: quoted, no W/ prefix (session 103 emits
// '"<sha256-32hex>"'; Express's weak auto-etag must NOT pass).
assert.equal(isStrongEtag('"0123456789abcdef0123456789abcdef"'), true);
assert.equal(isStrongEtag('W/"0123456789abcdef0123456789abcdef"'), false);
assert.equal(isStrongEtag('"a"'), true, 'quoted and non-empty is a strong tag');
assert.equal(isStrongEtag('unquoted'), false);
assert.equal(isStrongEtag(undefined), false);
assert.equal(isStrongEtag('""'), false);

const condSmoke = revalidateProfile('smoke');
assert.equal(condSmoke.revalidate.executor, 'constant-vus');
assert.equal(condSmoke.revalidate.vus, 1);
assert.equal(condSmoke.revalidate.duration, '15s');
const condLoad = revalidateProfile('load');
assert.equal(condLoad.revalidate.executor, 'ramping-vus');
assert.deepEqual(
  condLoad.revalidate.stages,
  loadProfile('load').browse.stages,
  'revalidate load must keep the browse VU shape for comparable latency columns',
);
assert.throws(() => revalidateProfile('unknown'), /profile/i);

// --- write ladder over the cached+compressed stack (session 121) -----------

const writeSmoke = writeProfile('smoke');
assert.equal(writeSmoke.ladder.executor, 'constant-vus');
assert.equal(writeSmoke.ladder.vus, 1);
assert.equal(writeSmoke.ladder.duration, '30s');
const writeLoad = writeProfile('load');
assert.equal(writeLoad.ladder.executor, 'ramping-vus');
assert.deepEqual(writeLoad.ladder.stages, [
  { duration: '20s', target: 3 },
  { duration: '40s', target: 5 },
  { duration: '1m', target: 5 },
  { duration: '20s', target: 0 },
], 'write ladder plateau stays MODEST (5 VUs) — roadmap Phase 12 wording');
assert.throws(() => writeProfile('unknown'), /profile/i);
// The write ladder reuses the same pure cart/payload helpers as the auth
// scenario — pin that the rotation dish plan is byte-stable across both.
assert.deepEqual(
  planCart(menu, 1000, 0),
  planCart(menu, 1000, 0),
  'planCart must stay deterministic for cross-baseline comparability',
);

// --- post-checkout READ ladder (session 174, Phase 21 #5) ------------------

// ONE ordered triple, receipt first (the rung that proves the row is
// readable at all), then the public probe, then the bearer buy-again plan.
// No query strings, uuid interpolated verbatim — the profile's URLs come
// from here, so what the docs measure and what the gate runs can't diverge.
const READ_UUID = '0e12ab34-cd56-4ef0-9a8b-7c6d5e4f3a2b';
assert.deepEqual(postCheckoutReadPaths(READ_UUID), [
  `/orders/${READ_UUID}`,
  `/orders/${READ_UUID}/next-statuses`,
  `/orders/${READ_UUID}/buy-again-plan`,
]);
assert.deepEqual(
  postCheckoutReadPaths(READ_UUID),
  postCheckoutReadPaths(READ_UUID),
  'read-ladder paths must stay byte-stable for cross-baseline comparability',
);
for (const p of postCheckoutReadPaths(READ_UUID)) {
  assert.ok(!p.includes('?'), `read leg ${p} must not carry query strings`);
  assert.ok(p.startsWith('/orders/'), `read leg ${p} left the receipt family`);
}

// nextStatusesOk: the fresh-pending contract is MEMBERSHIP (confirmed rides;
// session-145 machine), not array length — shapes that fake it go false.
assert.equal(nextStatusesOk({ next: ['confirmed', 'cancelled'] }), true);
assert.equal(nextStatusesOk({ next: ['confirmed'] }), true);
assert.equal(nextStatusesOk({ next: [] }), false, 'empty ladder is a dead machine');
assert.equal(nextStatusesOk({ next: ['cancelled'] }), false, 'fresh pending must offer accept');
assert.equal(nextStatusesOk({ next: 'confirmed' }), false, 'string is not the ladder array');
assert.equal(nextStatusesOk({ next: [1] }), false, 'ladder entries are status tokens');
assert.equal(nextStatusesOk({}), false);
assert.equal(nextStatusesOk(undefined), false);

// buyAgainPlanOk: id echo + exact ordered coverage + INTEGER cents + the
// drift-subtraction identity. Every negative is a class the roadmap's
// money-honesty rules forbid shipping silently.
const goodPlan = {
  orderId: READ_UUID,
  lines: [{}, {}],
  skipped: [],
  clamped: [],
  addedUnits: 3,
  plannedSubtotalCents: 2500,
  snapshotSubtotalCents: 2400,
  priceDriftCents: 100,
};
assert.equal(buyAgainPlanOk(goodPlan, READ_UUID, 2), true);
assert.equal(buyAgainPlanOk({ ...goodPlan, priceDriftCents: 0 }, READ_UUID, 2), false,
  'drift must equal planned - snapshot, never an independent number');
assert.equal(buyAgainPlanOk({ ...goodPlan, orderId: 'other' }, READ_UUID, 2), false);
assert.equal(buyAgainPlanOk(goodPlan, READ_UUID, 3), false,
  'lines + skipped must cover EXACTLY the ordered rows (no silent loss)');
assert.equal(buyAgainPlanOk({ ...goodPlan, lines: [{}], skipped: [{}], }, READ_UUID, 2), true,
  'named skips count as coverage');
assert.equal(buyAgainPlanOk({ ...goodPlan, plannedSubtotalCents: 2500.5 }, READ_UUID, 2), false,
  'money stays integer cents');
assert.equal(buyAgainPlanOk({ ...goodPlan, addedUnits: '3' }, READ_UUID, 2), false);
assert.equal(buyAgainPlanOk({ ...goodPlan, clamped: undefined }, READ_UUID, 2), false);
assert.equal(buyAgainPlanOk(undefined, READ_UUID, 2), false);
assert.equal(buyAgainPlanOk(null, READ_UUID, 2), false);

// --- mixed hit/miss RATIO scenario (session 128, Phase 14 #1) --------------

assert.deepEqual(MIXED_LEGS, ['capture', 'revalidate', 'recycle']);
// The leg cycle is one of each class per iteration in exactly this order:
// 'capture' FIRST (the ETag the other two legs reuse comes from it), and
// the long-run composition is a 1:1:1 miss/revalidation/served fleet —
// the "intermediate" session 104 left open.
assert.equal(mixedLegKind(0), 'capture');
assert.equal(mixedLegKind(1), 'revalidate');
assert.equal(mixedLegKind(2), 'recycle');
assert.equal(mixedLegKind(3), 'capture', 'cycle wraps to capture');
for (let i = 0; i < 60; i += 1) {
  const kinds = [0, 1, 2].map((l) => mixedLegKind(i * 3 + l)).join(',');
  assert.equal(kinds, 'capture,revalidate,recycle', `iteration ${i} leg order`);
}

// Discovery URL: unique q keyed on (runTag, vu, iteration) — the ONLY
// whitelisted template with an unbounded key space is /api/search (the
// bounded store's eviction behavior is the point at load rate). Byte-stable
// for identical inputs, and NEVER carrying meta/ or a sub-path.
assert.equal(mixSearchUrl('k128run', 3, 17), '/search?q=k128run.3.17&limit=5');
assert.equal(mixSearchUrl('k128run', 3, 17), mixSearchUrl('k128run', 3, 17));
assert.notEqual(mixSearchUrl('k128run', 3, 17), mixSearchUrl('k128run', 3, 18));
assert.notEqual(mixSearchUrl('k128run', 3, 17), mixSearchUrl('k128run', 4, 17));
for (const args of [
  ['', 1, 1],
  ['Bad-Tag', 1, 1],
  ['UPPER', 1, 1],
  [null, 1, 1],
  ['tag.dotted', 1, 1],
]) {
  assert.throws(
    () => mixSearchUrl(...args),
    /RUN_TAG/i,
    `runTag ${JSON.stringify(args[0])} must fail loudly, not silently warm the cache`,
  );
}
const UUID_MIRROR = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
for (let i = 0; i < 30; i += 1) {
  const p = mixSearchUrl('k128pin', i % 25, i);
  assert.ok(p.startsWith('/search?q='), `mixed discovery path ${p} is not search-shaped`);
  assert.ok(!p.includes('/meta/'), `mixed path ${p} is not cache-whitelisted`);
  assert.ok(!UUID_MIRROR.test(p.split('?')[0].slice('/search'.length)), 'no sub-path');
}

const mixedSmoke = mixedProfile('smoke');
assert.equal(mixedSmoke.mixed.executor, 'constant-vus');
assert.equal(mixedSmoke.mixed.vus, 1);
assert.equal(mixedSmoke.mixed.duration, '15s');
const mixedLoad = mixedProfile('load');
assert.equal(mixedLoad.mixed.executor, 'ramping-vus');
assert.deepEqual(
  mixedLoad.mixed.stages,
  loadProfile('load').browse.stages,
  'mixed load must keep the browse VU shape for comparable latency columns',
);
assert.throws(() => mixedProfile('unknown'), /profile/i);

// --- private-read revalidation scenario (sessions 152 + 157) ---------------
// Cross-file drift guard: the k6 profile must rotate EXACTLY the route
// templates privateCacheTargetOf whitelists in the API middleware chain.
// A template leaving the whitelist silently turns the profile into a
// transparent pass-through whose replays 200 — the capture checks would
// abort, but only at RUN time; this pin catches the mistake at test time.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const profileSrc = readFileSync(join(here, 'load-test-private-replay.js'), 'utf8');
const armSrc = readFileSync(join(here, '../apps/api/src/common/http-cache/http-cache.ts'), 'utf8');
const privMatch = armSrc.match(/export function privateCacheTargetOf[\s\S]*?\n}/);
assert.ok(privMatch, 'privateCacheTargetOf not found in http-cache.ts');
const armTemplates = [
  ...new Set([...privMatch[0].matchAll(/routePath: '(\/api\/[^']+)'/g)].map((m) => m[1])),
];
assert.deepEqual(
  armTemplates.sort(),
  [
    '/api/restaurants/:id/orders',
    '/api/restaurants/:id/orders/analytics',
    '/api/reviews/my',
    '/api/users/me/favorites',
  ].sort(),
  'the API-side private whitelist must stay the audited four-route set',
);
for (const t of ['/users/me/favorites', '/reviews/my']) {
  assert.ok(profileSrc.includes(`'${t}'`), `profile leg for ${t} missing`);
  assert.ok(armTemplates.includes(`/api${t}`), `API whitelist lost ${t}`);
}
// Session 157: the two PARAMETRIC templates ride the profile's {rid}
// placeholder legs — derive the placeholder path from the API template
// itself so renaming a route on either side breaks this pin.
for (const t of armTemplates.filter((x) => x.includes(':id'))) {
  const placeholder = `/restaurants/{rid}${t.slice('/api/restaurants/:id'.length)}`;
  assert.ok(
    profileSrc.includes(`'${placeholder}'`),
    `profile leg for ${t} missing (expected placeholder path '${placeholder}')`,
  );
}
assert.ok(profileSrc.includes('revalidateProfile'), 'profile must reuse the shared revalidate VU shape');
assert.ok(profileSrc.includes("private_304: ['count>0']"), '304 counter threshold must exist');

// --- guest-shaped READ arm (session 181, Phase 22 #6) ----------------------
//
// The arm's crypto must be the PRODUCT's algorithm run through k6's primitive
// dialects. Three independent computations of one token must land BYTE-
// IDENTICAL: (a) the lib mint with Node Buffer 'base64url' io (what the
// product itself does), (b) the lib mint with the SIMULATED k6 io (std
// base64 + the base64UrlFromBase64 converter — the exact calls the profile
// makes via k6/encoding + k6/crypto), (c) a from-scratch mirror of
// receipt-access.ts written straight into this test. Any alphabet/padding/
// ordering drift reds here instead of 404-ing every rt leg at run time.
import { createHmac } from 'node:crypto';

assert.equal(RECEIPT_TOKEN_PURPOSE, 'foodorder:receipt-access:v1');
assert.equal(RECEIPT_TOKEN_TTL_SEC, 3600, 'arm TTL: short vs the 72h product default, huge vs any run window');

const RT_UUID = '7f3a9c21-58d4-4b6a-9e02-c1a7d3b5f840';
const RT_SECRET = 'unit-contract-secret-181';
const RT_NOW = Date.UTC(2026, 11, 7, 9, 0, 0); // fixed epoch — no wall-clock drift in pins
const rtExpSec = Math.floor(RT_NOW / 1000) + RECEIPT_TOKEN_TTL_SEC;
const rtPayloadB64 = Buffer.from(`${RT_UUID}|${rtExpSec}`, 'utf8').toString('base64url');
const rtSigB64 = createHmac('sha256', RT_SECRET)
  .update(`foodorder:receipt-access:v1|${rtPayloadB64}`, 'utf8')
  .digest('base64url');
const rtExpected = `${rtPayloadB64}.${rtSigB64}`;

const nodeIo = {
  b64url: (s) => Buffer.from(s, 'utf8').toString('base64url'),
  base64UrlHmac: (msg, key) => createHmac('sha256', key).update(msg, 'utf8').digest('base64url'),
};
const k6SimIo = {
  // k6/encoding.b64encode(s, 'rawurl') == std base64 with the URL alphabet and
  // no padding; k6/crypto.hmac(..., 'base64') == std base64 of the digest.
  b64url: (s) => base64UrlFromBase64(Buffer.from(s, 'utf8').toString('base64')),
  base64UrlHmac: (msg, key) => base64UrlFromBase64(createHmac('sha256', key).update(msg, 'utf8').digest('base64')),
};
assert.equal(mintReceiptToken(RT_UUID, RT_SECRET, RECEIPT_TOKEN_TTL_SEC, nodeIo, RT_NOW), rtExpected);
assert.equal(mintReceiptToken(RT_UUID, RT_SECRET, RECEIPT_TOKEN_TTL_SEC, k6SimIo, RT_NOW), rtExpected);
assert.equal(mintReceiptToken(RT_UUID, RT_SECRET, RECEIPT_TOKEN_TTL_SEC, nodeIo, RT_NOW),
  mintReceiptToken(RT_UUID, RT_SECRET, RECEIPT_TOKEN_TTL_SEC, k6SimIo, RT_NOW),
  'the two dialects must be indistinguishable on the wire');
assert.ok(!/[+/=]/.test(rtExpected), 'the token is URL-safe end to end (no percent-encoding needed)');
assert.throws(() => mintReceiptToken(RT_UUID, '', 60, nodeIo), /secret/);

// base64UrlFromBase64 IS Buffer 'base64url': byte-equal on inputs engineered
// to hit BOTH alphabet swaps and all three padding lengths (0xFB/0xFF bytes
// force '+' and '/' into the std output).
for (const len of [1, 2, 3, 4, 5, 6, 33]) {
  const buf = Buffer.alloc(len, 0xff);
  buf[len - 1] = 0xfb; // guarantee a URL-alphabet char in the last quartet
  assert.equal(base64UrlFromBase64(buf.toString('base64')), buf.toString('base64url'), `len ${len}`);
}

// Product-side verifier mirror (semantics of verifyReceiptAccessToken): the
// minted token VALIDATES, and every tamper class DENIES — the same canonical
// outcome the ladder turns into the 404 family.
function verifyReceiptMirror(token, orderId, secret, nowMs) {
  const dot = token.lastIndexOf('.');
  if (dot <= 0 || dot === token.length - 1) return false;
  const p64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expect = createHmac('sha256', secret).update(`foodorder:receipt-access:v1|${p64}`, 'utf8').digest('base64url');
  if (expect !== sig) return false;
  const payload = Buffer.from(p64, 'base64url').toString('utf8');
  const sep = payload.lastIndexOf('|');
  const bound = payload.slice(0, sep);
  const exp = Number.parseInt(payload.slice(sep + 1), 10);
  return bound === orderId && Number.isFinite(exp) && expSecLive(exp, nowMs);
}
const expSecLive = (exp, nowMs) => exp * 1000 > nowMs;
assert.equal(verifyReceiptMirror(rtExpected, RT_UUID, RT_SECRET, RT_NOW), true);
assert.equal(verifyReceiptMirror(rtExpected, RT_UUID, RT_SECRET, (rtExpSec + 1) * 1000), false, 'expired denies');
assert.equal(verifyReceiptMirror(rtExpected, RT_UUID, 'other-secret', RT_NOW), false, 'foreign secret denies');
assert.equal(
  verifyReceiptMirror(rtExpected, '00000000-0000-4000-8000-000000000000', RT_SECRET, RT_NOW),
  false,
  'a valid token for ANOTHER order denies (exact capability binding)',
);
const flippedSig = `${rtPayloadB64}.${rtSigB64.slice(0, -1)}${rtSigB64.endsWith('A') ? 'B' : 'A'}`;
assert.equal(verifyReceiptMirror(flippedSig, RT_UUID, RT_SECRET, RT_NOW), false, 'tampered sig denies');
// Expiry floor: ttl 0/NaN mints max(1, floor) — never a zero-second capability.
const floored = mintReceiptToken(RT_UUID, RT_SECRET, 0, nodeIo, RT_NOW);
assert.equal(verifyReceiptMirror(floored, RT_UUID, RT_SECRET, RT_NOW + 500), true, 'ttl 0 floors to +1s');

// SOURCE-DRIFT GUARD (private-replay idiom): if the product rotates PURPOSE,
// changes the HMAC input, the encoding, the payload join order, or the
// expiry floor, these extractions break THIS test — the arm's mirror can
// never silently outlive the algorithm it mirrors.
const receiptSrc = readFileSync(join(here, '../apps/api/src/orders/receipt-access.ts'), 'utf8');
const purposeLit = receiptSrc.match(/const PURPOSE = '([^']+)'/);
assert.ok(purposeLit, 'PURPOSE literal not found in receipt-access.ts');
assert.equal(purposeLit[1], RECEIPT_TOKEN_PURPOSE, 'lib PURPOSE mirror drifted from the product');
assert.ok(
  receiptSrc.includes(".update(`${PURPOSE}|${payloadB64}`)"),
  'HMAC input shape changed — update the mint mirror AND this guard together',
);
assert.ok(receiptSrc.includes('`${orderId}|${expSec}`'), 'payload join order changed');
assert.ok(receiptSrc.includes("toString('base64url')"), 'token encoding changed');
assert.ok(receiptSrc.includes('`${payloadB64}.${sigB64}`'), 'token concatenation changed');
assert.ok(receiptSrc.includes('Math.max(1, Math.floor(ttlSec))'), 'expiry floor changed');

// The guest READ family: ONE ordered triple, proof rung first (the rung the
// customer types), rt receipt second, payment list third. contactEmail is
// ALWAYS percent-encoded (session-132 truth: a raw '+' decodes to a SPACE
// and the leg would honestly 404 — the plus-case pin is the regression net);
// the rt token rides verbatim because minting is URL-safe by construction.
const rtLeg = 'abc.def';
assert.deepEqual(guestReadPaths(RT_UUID, 'g+1@load.test', rtLeg), [
  `/orders/${RT_UUID}?contactEmail=g%2B1%40load.test`,
  `/orders/${RT_UUID}?rt=${rtLeg}`,
  `/orders/${RT_UUID}/payments?rt=${rtLeg}`,
]);
const triple = guestReadPaths(RT_UUID, 'plain@load.test', rtLeg);
assert.deepEqual(triple, guestReadPaths(RT_UUID, 'plain@load.test', rtLeg), 'paths must be byte-stable across runs');
assert.ok(triple.every((p) => p.startsWith('/orders/') && p.includes('=')), 'every guest leg is a parameterized receipt-family read');
assert.ok(triple[2].startsWith(`/orders/${RT_UUID}/payments?rt=`), 'the payments read is order-scoped with the capability');
for (const p of triple) {
  assert.equal((p.match(/\?/g) || []).length, 1, `leg ${p} carries exactly one query string`);
  assert.ok(!p.includes('/my/'), `guest legs never ride the bearer history route: ${p}`);
}

// Phase 24 #2 — the FOURTH guest leg: plan on the rt rung, the sibling of
// the triple (guestReadPaths stays an ordered triple so the guest_reads 3x
// analyzer pin keeps its exact meaning). The route template is source-drift
// guarded against orders.controller.ts: a route move must red this selftest,
// never silently 404 the leg at run time.
assert.equal(
  guestPlanPath(RT_UUID, rtLeg),
  `/orders/${RT_UUID}/buy-again-plan?rt=${rtLeg}`,
  'the plan leg is the buy-again route on the rt capability',
);
assert.equal(guestPlanPath(RT_UUID, rtLeg), guestPlanPath(RT_UUID, rtLeg), 'plan path is byte-stable');
assert.equal((guestPlanPath(RT_UUID, rtLeg).match(/\?/g) || []).length, 1, 'exactly one query string');
assert.ok(!guestPlanPath(RT_UUID, rtLeg).includes('/my/'), 'the plan leg never rides a bearer route');
const ordersCtlSrc = readFileSync(join(here, '../apps/api/src/orders/orders.controller.ts'), 'utf8');
assert.ok(
  ordersCtlSrc.includes("@Get(':id/buy-again-plan')"),
  'buy-again-plan route template moved — update guestPlanPath AND this guard together',
);

// guestReceiptOk: id echo + fresh pending + integer cents. Every negative is
// a rung that unlocked the WRONG row or a fixture the arm mutated.
const fxOrder = { id: RT_UUID, status: 'pending', totalCents: 4600 };
assert.equal(guestReceiptOk(fxOrder, RT_UUID), true);
assert.equal(guestReceiptOk({ ...fxOrder, id: 'other' }, RT_UUID), false);
assert.equal(guestReceiptOk({ ...fxOrder, status: 'confirmed' }, RT_UUID), false, 'the arm never touches statuses');
assert.equal(guestReceiptOk({ ...fxOrder, totalCents: 46.5 }, RT_UUID), false, 'money stays integer cents');
assert.equal(guestReceiptOk({ ...fxOrder, totalCents: '4600' }, RT_UUID), false);
assert.equal(guestReceiptOk(undefined, RT_UUID), false);

// guestPaymentListOk: EXACTLY the one succeeded row the setup ladder made.
const fxPay = [{ id: 'pay-1', orderId: RT_UUID, status: 'succeeded', amountCents: 4600 }];
assert.equal(guestPaymentListOk(fxPay, RT_UUID, 'pay-1'), true);
assert.equal(guestPaymentListOk([], RT_UUID, 'pay-1'), false, 'the fixture WAS paid — an empty list means the money ladder broke');
assert.equal(guestPaymentListOk([fxPay[0], fxPay[0]], RT_UUID, 'pay-1'), false, 'exactly one intent per guest fixture');
assert.equal(guestPaymentListOk([{ ...fxPay[0], status: 'pending' }], RT_UUID, 'pay-1'), false);
assert.equal(guestPaymentListOk([{ ...fxPay[0], orderId: 'other' }], RT_UUID, 'pay-1'), false);
assert.equal(guestPaymentListOk([{ ...fxPay[0], amountCents: 46.5 }], RT_UUID, 'pay-1'), false);
assert.equal(guestPaymentListOk(undefined, RT_UUID, 'pay-1'), false);

// Fixture knobs + identity: garbage -> default, ceiling hard-capped, and the
// identity email is a plain [a-z0-9] address (the encoder is still pinned
// for exotic inputs above).
assert.equal(guestFixtureCount(undefined), GUEST_FIXTURES_DEFAULT);
assert.equal(guestFixtureCount(''), GUEST_FIXTURES_DEFAULT);
assert.equal(guestFixtureCount('junk'), GUEST_FIXTURES_DEFAULT);
assert.equal(guestFixtureCount('0'), GUEST_FIXTURES_DEFAULT);
assert.equal(guestFixtureCount('-3'), GUEST_FIXTURES_DEFAULT);
assert.equal(guestFixtureCount('7.9'), 7);
assert.equal(guestFixtureCount('12'), GUEST_FIXTURES_MAX);
assert.equal(guestFixtureCount('9999'), GUEST_FIXTURES_MAX);
const gid = guestFixtureIdentity(3);
assert.equal(gid.email, 'loadtest-guest3@load.test');
assert.ok(/^[a-z0-9@.+-]+$/.test(gid.email), 'identity emails never need encoding');
assert.ok(gid.phone.startsWith('+62 '), 'ID-market shaped phone like every other k6 identity');

// Profile shape: the load arm runs the WRITE LADDER's executor verbatim —
// the parity table compares per-leg budgets at the same plateau.
const guestSmoke = guestProfile('smoke');
assert.equal(guestSmoke.guest.executor, 'constant-vus');
assert.equal(guestSmoke.guest.vus, 1);
assert.equal(guestSmoke.guest.duration, '30s');
assert.deepEqual(
  guestProfile('load').guest.stages,
  writeProfile('load').ladder.stages,
  'guest load must keep the write-ladder VU shape for comparable numbers',
);
assert.throws(() => guestProfile('unknown'), /profile/i);

// The profile file itself: it exists, uses the ONE-source lib helpers, and
// carries NO authenticated leg — 'Bearer ' must never appear (the guest
// truth is that the guest HAS no token), and the secret arrives from env
// only (no JWT secret literal, no inlined value).
const guestSrc = readFileSync(join(here, 'load-test-guest.js'), 'utf8');
assert.ok(!guestSrc.includes('Bearer'), 'the guest arm must stay token-free end to end');
assert.ok(guestSrc.includes('guestReadPaths'), 'the profile must build URLs from the lib');
assert.ok(guestSrc.includes('guestPlanPath'), 'the plan leg URL must ride the pinned lib helper');
assert.ok(guestSrc.includes('mintReceiptToken'), 'the profile must mint via the pinned lib helper');
// Phase 24 #2 design rule: the plan leg counts into its OWN counter — a
// fold into guest_reads would silently re-baseline the session-182 3x pin.
assert.ok(
  /planReads\.add\(1\)/.test(guestSrc) && !/guestReads\.add\(1\);\s*\n\s*sleep/.test(guestSrc),
  'the plan leg must add to guest_plan_reads, never to guest_reads',
);
assert.ok(!/JWT[_]?SECRET\s*=\s*[^$\s]/.test(guestSrc), 'no JWT secret literal may ever land on disk in the arm');
assert.ok(guestSrc.includes('__ENV.RT_KEY'), 'the secret arrives via RT_KEY, resolved by the rig at runtime');

// --- crawl-cost legs (session 241, Phase 35 #4) ----------------------------

// The two web routes ride ONE source, byte-stable, exact literals (the
// contract test is the ONLY place the route shapes are pinned outside the
// profile itself — a Next route move must red here, never 404 at run time).
const WEB_ORIGIN = 'http://127.0.0.1:4121';
assert.deepEqual(crawlLegPaths(), ['/sitemap.xml', '/robots.txt']);
assert.deepEqual(crawlLegPaths(), crawlLegPaths(), 'crawl legs are byte-stable');
assert.ok(crawlLegPaths().every((p) => !p.startsWith('/api/')), 'crawl legs are WEB routes, never API paths');

// sitemapOk: the served XML body, checked against the RUN's own origin.
// Fixture reproduces the real Next metadata-sitemap serializer shape.
const SITEMAP_FIXTURE = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  `<url><loc>${WEB_ORIGIN}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
  `<url><loc>${WEB_ORIGIN}/map</loc><changefreq>weekly</changefreq><priority>0.9</priority></url>`,
  `<url><loc>${WEB_ORIGIN}/restaurants/0f9a2b3c-4d5e-6f70-8192-a3b4c5d6e7f8</loc><lastmod>2026-12-01T00:00:00.000Z</lastmod></url>`,
  '</urlset>',
].join('');
assert.equal(sitemapOk(SITEMAP_FIXTURE, WEB_ORIGIN), true);
assert.equal(sitemapOk(SITEMAP_FIXTURE.replace(/<url><loc>[^<]*restaurants[^]*?<\/url>/, ''), WEB_ORIGIN), false,
  'no restaurant entries = the pre-session-237 silent-truncation bug class');
assert.equal(sitemapOk(SITEMAP_FIXTURE, 'http://127.0.0.1:9999'), false, 'origin cross-check, never a literal');
assert.equal(sitemapOk(SITEMAP_FIXTURE.replace('</urlset>', ''), WEB_ORIGIN), false, 'torn XML envelope');
assert.equal(sitemapOk('<!DOCTYPE html><html><body>Server Error</body></html>', WEB_ORIGIN), false);
assert.equal(sitemapOk('', WEB_ORIGIN), false);
assert.equal(sitemapOk(undefined, WEB_ORIGIN), false);
assert.equal(sitemapOk(SITEMAP_FIXTURE, ''), false, 'no origin -> never passes');

// robotsOk: the served robots.txt body — the SAME literals the e2e seo
// suite pins on the wire (User-Agent casing comes from Next's serializer).
const ROBOTS_FIXTURE = [
  'User-Agent: *',
  'Allow: /',
  'Disallow: /dashboard',
  'Disallow: /account',
  `Sitemap: ${WEB_ORIGIN}/sitemap.xml`,
  `Host: ${WEB_ORIGIN}`,
  '',
].join('\n');
assert.equal(robotsOk(ROBOTS_FIXTURE, WEB_ORIGIN), true);
assert.equal(
  robotsOk(ROBOTS_FIXTURE.replace(`Sitemap: ${WEB_ORIGIN}/sitemap.xml`, 'Sitemap: https://elsewhere.test/sitemap.xml'), WEB_ORIGIN),
  false,
  'the Sitemap line must point at the run\'s own origin',
);
assert.equal(robotsOk(SITEMAP_FIXTURE, WEB_ORIGIN), false);
assert.equal(robotsOk('', WEB_ORIGIN), false);
assert.equal(robotsOk(undefined, WEB_ORIGIN), false);

// SOURCE-DRIFT guards (session 139/238 doctrine — a product move REDS the
// selftest instead of silently vacuating the amortization gate):
//  1. the API-side walk-shape grep mirrors the product PAGE_LIMIT + fetch
//     template AND the perf-check.sh grep string — all three byte-equal;
//  2. robots stays request-dynamic (session 234 contract) and keeps its
//     Sitemap line derivation.
assert.equal(SITEMAP_WALK_QUERY, 'limit=50&page=');
// Session 243: the walk (PAGE_LIMIT + the fetch template) lives in the
// extracted snapshot module; app/sitemap.ts is now a thin caller.
const webSrc = readFileSync(join(here, '..', 'apps', 'web', 'lib', 'sitemap-snapshot.ts'), 'utf8');
const pageLimit = /const PAGE_LIMIT = (\d+)/.exec(webSrc)?.[1];
assert.equal(pageLimit, '50', 'sitemap PAGE_LIMIT moved — update SITEMAP_WALK_QUERY + the perf-check grep together');
assert.ok(
  webSrc.includes('limit=${PAGE_LIMIT}&page=${page}'),
  'the walk fetch template moved — the API-side access-line grep follows it',
);
assert.equal(SITEMAP_WALK_QUERY, `limit=${pageLimit}&page=`, 'the lib mirror matches the product literal');
const rigSrc = readFileSync(join(here, 'perf-check.sh'), 'utf8');
assert.ok(
  rigSrc.includes(`WALK_GREP='GET /api/restaurants?${SITEMAP_WALK_QUERY}'`),
  'perf-check.sh must grep the exact walk shape (API global prefix + list route)',
);
// Phase 37 #5: the ceiling drill's mirrors must ride the PRODUCT bound.
// MAX_PAGES had no ops-side mirror before session 251 — a silent bound move
// would make the drill inert above a real ceiling (or fire it below one).
const maxPages = /const MAX_PAGES = (\d+)/.exec(webSrc)?.[1];
assert.equal(maxPages, '40', 'sitemap MAX_PAGES moved — update TRUNC_MAX_PAGES in perf-check.sh together');
const rigPageLimit = /TRUNC_PAGE_LIMIT=(\d+)/.exec(rigSrc)?.[1];
const rigMaxPages = /TRUNC_MAX_PAGES=(\d+)/.exec(rigSrc)?.[1];
assert.equal(rigPageLimit, pageLimit, 'the rig PAGE_LIMIT mirror drifted from the product literal');
assert.equal(rigMaxPages, maxPages, 'the rig MAX_PAGES mirror drifted from the product literal');
assert.ok(
  rigSrc.includes('TRUNC_CEILING=$((TRUNC_PAGE_LIMIT * TRUNC_MAX_PAGES))'),
  'the rig ceiling must be DERIVED from the two mirrors, never a third literal',
);
assert.ok(
  rigSrc.includes('(( CRAWL_PAGES > TRUNC_MAX_PAGES )) && CRAWL_PAGES=$TRUNC_MAX_PAGES'),
  'the crawl-pages budget must CLIP at MAX_PAGES — a clipped walk costs 40 fetches, not ceil(total/50) (session 251 live-caught)',
);

// Phase 38 #3: the ADMIN overview mirrors the SAME product bound for its
// crawl-coverage DTO block (apps/api/src/admin/sitemap-coverage.ts). Same
// discipline as the rig mirrors above: a silent move on either side REDS
// this selftest, and the ceiling must stay DERIVED, never a third literal.
const apiMirrorSrc = readFileSync(
  join(here, '..', 'apps', 'api', 'src', 'admin', 'sitemap-coverage.ts'),
  'utf8',
);
const apiPageLimit = /export const SITEMAP_PAGE_LIMIT = (\d+)/.exec(apiMirrorSrc)?.[1];
const apiMaxPages = /export const SITEMAP_MAX_PAGES = (\d+)/.exec(apiMirrorSrc)?.[1];
assert.equal(apiPageLimit, pageLimit, 'the API SITEMAP_PAGE_LIMIT mirror drifted from the product literal');
assert.equal(apiMaxPages, maxPages, 'the API SITEMAP_MAX_PAGES mirror drifted from the product literal');
assert.ok(
  apiMirrorSrc.includes('SITEMAP_PAGE_LIMIT * SITEMAP_MAX_PAGES'),
  'the API ceiling must be DERIVED from the two mirrors, never a third literal',
);
// The overview must actually SURFACE the block (a dead export would pass
// every grep above while the admin panel keeps shipping the old shape).
const apiServiceSrc = readFileSync(
  join(here, '..', 'apps', 'api', 'src', 'admin', 'admin.service.ts'),
  'utf8',
);
assert.ok(
  apiServiceSrc.includes('sitemap: computeSitemapCoverage(restaurantTotal)'),
  'overview() must embed the coverage block derived from restaurantTotal (no extra query)',
);
// The drill arms on the marker tokens too — pin the rig greps against the
// same literals the scanner pins in web-log-scan.test.mjs (source drift here
// would silently skip the whole ceiling block on a renamed line).
assert.ok(
  rigSrc.includes("grep -cF 'SITEMAP_LIST_TRUNCATED'"),
  'the ceiling drill must grep the exact product warn token',
);
assert.ok(
  rigSrc.includes('select(.name=="sitemap_list_truncated" and .fired==true)'),
  'the ceiling drill must require the CRITICAL rule to be the FIRED one',
);
const robotsSrc = readFileSync(join(here, '..', 'apps', 'web', 'app', 'robots.ts'), 'utf8');
assert.ok(robotsSrc.includes("dynamic = 'force-dynamic'"), 'robots went build-static — the crawl leg would measure a baked page, not the live surface (session 234)');
assert.ok(robotsSrc.includes("absoluteSiteUrl('/sitemap.xml')"), 'the robots Sitemap derivation moved — update robotsOk together');

// Profile source pins: the crawl legs are rig-paired through __ENV.WEB_URL,
// ride the ONE-source helpers, count into their OWN counter, and add the
// crawl_reads threshold ONLY when enabled (the pre-241 manual run keeps its
// exact threshold set). Folding into guest_reads would break the existing
// '/guestReads.add(1);\n sleep' pin above — that stays the drift canary.
assert.ok(guestSrc.includes('__ENV.WEB_URL'), 'the crawl legs are rig-paired via WEB_URL');
assert.ok(guestSrc.includes('crawlLegPaths'), 'crawl URLs ride the ONE-source lib helper');
assert.ok(guestSrc.includes('sitemapOk') && guestSrc.includes('robotsOk'), 'the legs enforce the lib body contracts');
assert.ok(/crawlReads\.add\(1\)/.test(guestSrc), 'the crawl legs count into crawl_reads');
assert.ok(
  guestSrc.includes("crawlEnabled ? { crawl_reads: ['count>0'] } : {}"),
  'the crawl threshold exists ONLY when the legs ran (pre-241 shape stays exact)',
);

console.log('load-test contract: ok (browse + auth + conditional + write + mixed + private-replay + guest-read + crawl)');
