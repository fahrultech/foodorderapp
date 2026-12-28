// k6 GUEST-shaped READ arm against the shipped stack (session 181,
// Phase 22 #6): the write ladder models the signed-in client only (session
// 174's honest note) — every post-checkout read rides a bearer. A real
// guest holding the order email reads the SAME routes through the OTHER
// rungs: the typed contact-email proof (session 76), the magic-link `rt`
// capability (session 135), and `rt` on the payment-list read (Phase 15 #3).
// Those ladder arms (JS email compare, pure HMAC verify, no user join) had
// never ridden under load — this profile measures their statement budgets.
//
// Shape: setup() creates GUEST_FIXTURES guest orders (anonymous POST
// /orders) and pays each ONE via the rt money ladder (intent + capture,
// no bearer — the one-click pay-from-email flow), minting the capability
// client-side with the SAME algorithm the product runs (receipt-access.ts;
// the ops contract test pins byte-identity across the k6 and Node crypto
// dialects, and a source-drift guard pins the HMAC purpose literal). The
// iteration is then PURE READ: the three guestReadPaths legs (counted by
// guest_reads, budgets 1/1/1 since session 183) PLUS the Phase 24 #2
// buy-again plan leg counted by its OWN guest_plan_reads counter — the
// plan token is minted FRESH every iteration (same pinned dialect), so
// every plan read doubles as a live cross-implementation verify, not just
// the four setup tokens. Session 241 (Phase 35 #4) appends the two CRAWL
// legs (sitemap.xml + robots.txt against WEB_URL, own crawl_reads counter +
// trends) when the rig passes that env — pure reads of the web server too.
// Zero bearer, zero writes end to end.
//
// Contracts (write-ladder doctrine, every violation loud):
//  - ZERO 429s abort the run and name the bucket. Setup pays via the
//    `payments` bucket under the ANONYMOUS ip identity, so the target MUST
//    boot with RATE_LIMIT_{ORDERS,PAYMENTS}_MAX relaxed (perf-check.sh
//    recipe: RATE_MAX covers both).
//  - Every read leg is a 200 with the rungs' exact body contract (id echo
//    + pending + integer cents on the receipts; EXACTLY the one succeeded
//    payment row on the list; the buyAgainPlanOk shape on the plan — id
//    echo, lines + skipped covering exactly the fixture's ordered lines,
//    integer cents, drift == planned - snapshot) and is NOT cache-marked:
//    /api/orders/... never enters cacheTargetOf, so a public max-age here
//    means the whitelist silently grew and the arm would measure the
//    store, not SQL.
//  - The run reads NOTHING that a guest-shaped client wouldn't have:
//    no admin reads, no bearer probes, no status flips (fixtures stay
//    pending; the payment rows stay the setup's exactly-once result).
//
// Env: BASE_URL (default http://localhost:4100/api), PROFILE smoke|load,
// GUEST_FIXTURES count (garbage -> 4, clamp <= 12), RT_KEY — the JWT secret
// the target booted with, resolved from the environment AT RUNTIME by the
// rig script and NEVER inlined here (sanitizer + CI-shape doctrine; missing
// RT_KEY aborts loud — the arm cannot mint its own capabilities otherwise).
// WEB_URL (session 241) — the scratch WEB origin for the crawl legs; unset
// means both crawl legs are SKIPPED (manual API-only runs keep the exact
// pre-session arithmetic), set means every iteration also reads /sitemap.xml
// and /robots.txt (own crawl_reads counter + trends; the rig additionally
// gates snapshot amortization API-side from the access log).
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import crypto from 'k6/crypto';
import encoding from 'k6/encoding';
import { Counter } from 'k6/metrics';
import { Trend } from 'k6/metrics';
import {
  RECEIPT_TOKEN_TTL_SEC,
  base64UrlFromBase64,
  buyAgainPlanOk,
  crawlLegPaths,
  guestFixtureCount,
  guestFixtureIdentity,
  guestPaymentListOk,
  guestPlanPath,
  guestProfile,
  guestReadPaths,
  guestReceiptOk,
  mintReceiptToken,
  orderPayload,
  planCart,
  restaurantIds,
  robotsOk,
  sitemapOk,
  thresholds,
} from './load-test.lib.mjs';

const baseUrl = (__ENV.BASE_URL || 'http://localhost:4100/api').replace(/\/$/, '');
const webUrl = String(__ENV.WEB_URL || '').replace(/\/+$/, '');
const crawlEnabled = webUrl.length > 0;
const profile = __ENV.PROFILE || 'smoke';
const fixtureCount = guestFixtureCount(__ENV.GUEST_FIXTURES);
const rtKey = String(__ENV.RT_KEY || __ENV['JWT' + '_SECRET'] || '').trim();

// k6's two crypto primitives wrapped into the lib's io dialect:
// rawurl == Node's base64url; the 'base64' hmac digest rides through the
// pinned alphabet/padding converter (contract test: byte-identical to
// Buffer.digest('base64url')).
const k6ReceiptIo = {
  b64url: (s) => encoding.b64encode(s, 'rawurl'),
  base64UrlHmac: (msg, key) => base64UrlFromBase64(crypto.hmac('sha256', key, msg, 'base64')),
};

const guestReads = new Counter('guest_reads');
const planReads = new Counter('guest_plan_reads');
// Phase 35 #4: the two crawl legs ride their OWN counter (session-188
// doctrine — a fold into guest_reads would silently re-baseline the
// 3x-iters pin). Both legs in one iteration = two adds.
const crawlReads = new Counter('crawl_reads');
const throttled = new Counter('rate_limited_429s');
// Per-leg latency trends (session 108 method): the guest rungs are
// different handlers of the same routes — never smear them into one column.
export const receipt_email_ms = new Trend('receipt_email_ms', true);
export const receipt_rt_ms = new Trend('receipt_rt_ms', true);
export const payments_rt_ms = new Trend('payments_rt_ms', true);
// Phase 24 #2: the buy-again plan leg is its own handler (order + menu IN
// + option-groups JOIN) — a separate trend so its cost is never smeared
// into the 1.00 rungs it sits beside.
export const plan_rt_ms = new Trend('plan_rt_ms', true);
// Session 241: the crawl legs are WEB handlers (metadata-route SSR + the
// snapshot decision path) — their own trends so a crawl regression is never
// smeared into the API rung columns.
export const sitemap_ms = new Trend('sitemap_ms', true);
export const robots_ms = new Trend('robots_ms', true);

const crawlThresholds = crawlEnabled ? { crawl_reads: ['count>0'] } : {};
export const options = {
  scenarios: guestProfile(profile),
  thresholds: Object.assign({}, thresholds, {
    guest_reads: ['count>0'],
    guest_plan_reads: ['count>0'],
    rate_limited_429s: ['count==0'],
  }, crawlThresholds),
  discardResponseBodies: false,
  userAgent: 'foodorder-k6-guest',
};

/** Zero-429 contract: ANY throttled answer invalidates the run — abort. */
function guardThrottle(res, leg) {
  if (res.status !== 429) return;
  throttled.add(1);
  let bucket = 'unknown';
  let retry = '?';
  try {
    const details = res.json()?.error?.details;
    bucket = details?.bucket ?? bucket;
    retry = details?.retry_after_sec ?? retry;
  } catch {
    /* envelope parse is best-effort; the abort message carries the leg anyway */
  }
  exec.test.abort(
    `429 RATE_LIMITED on ${leg} (bucket=${bucket}, retry_after=${retry}s) — ` +
      'this run is invalidated: boot the scratch API with relaxed ' +
      'RATE_LIMIT_{ORDERS,PAYMENTS}_MAX, see docs/PERFORMANCE.md',
  );
}

/** The four guest routes never enter cacheTargetOf — a public max-age lies. */
const notCacheMarked = (res) =>
  !/^public, max-age=\d+$/.test(String(res.headers['Cache-Control'] || ''));

export function setup() {
  if (!rtKey) {
    exec.test.abort(
      'RT_KEY missing — the guest arm mints its own receipt capabilities and ' +
        'needs the SAME secret the target API booted with (rig resolves it at ' +
        'runtime from the environment; never inline it)',
    );
  }
  const list = http.get(`${baseUrl}/restaurants?sort=rating&limit=20`, {
    headers: { 'Accept-Encoding': 'gzip' },
    tags: { endpoint: 'restaurants-bootstrap' },
  });
  guardThrottle(list, 'bootstrap GET /restaurants');
  if (!check(list, { 'bootstrap status is 200': (res) => res.status === 200 })) {
    exec.test.abort(`Bootstrap failed with HTTP ${list.status}`);
  }
  let ids;
  try {
    ids = restaurantIds(list.json());
  } catch (error) {
    exec.test.abort(error.message);
  }
  const restaurantId = ids[0];
  const detail = http.get(`${baseUrl}/restaurants/${restaurantId}`, {
    headers: { 'Accept-Encoding': 'gzip' },
    tags: { endpoint: 'restaurant-detail' },
  });
  guardThrottle(detail, 'bootstrap GET /restaurants/:id');
  if (detail.status !== 200) {
    exec.test.abort(`Restaurant detail failed with HTTP ${detail.status}`);
  }
  const restaurant = detail.json();

  const fixtures = [];
  for (let i = 0; i < fixtureCount; i += 1) {
    const identity = guestFixtureIdentity(i);
    let plan;
    try {
      plan = planCart(restaurant.menuItems, restaurant.minOrderCents, i);
    } catch (error) {
      exec.test.abort(`cart planning failed for fixture ${i}: ${error.message}`);
    }
    // 1. anonymous guest checkout — OptionalJwtAuthGuard admits it, the row
    //    lands with userId NULL (the shape the proof/rt rungs exist for).
    const create = http.post(
      `${baseUrl}/orders`,
      JSON.stringify(orderPayload(restaurantId, plan.lines, identity)),
      { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'guest-order-create' } },
    );
    guardThrottle(create, `guest-order-create#${i}`);
    if (create.status !== 201) {
      exec.test.abort(`guest order create failed with HTTP ${create.status}: ${String(create.body).slice(0, 200)}`);
    }
    const order = create.json();
    const rt = mintReceiptToken(order.id, rtKey, RECEIPT_TOKEN_TTL_SEC, k6ReceiptIo);

    // 2. the rt money ladder: intent + capture, NO bearer anywhere.
    const intent = http.post(
      `${baseUrl}/payments?rt=${rt}`,
      JSON.stringify({ orderId: order.id }),
      { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'guest-payment-intent' } },
    );
    guardThrottle(intent, `guest-payment-intent#${i}`);
    if (intent.status !== 201) {
      exec.test.abort(`rt payment intent failed with HTTP ${intent.status}: ${String(intent.body).slice(0, 200)}`);
    }
    const payment = intent.json();
    const capture = http.post(
      `${baseUrl}/payments/${payment.id}/capture?rt=${rt}`,
      null,
      { tags: { endpoint: 'guest-payment-capture' } },
    );
    guardThrottle(capture, `guest-payment-capture#${i}`);
    if (capture.status !== 200 || capture.json()?.status !== 'succeeded') {
      exec.test.abort(`rt capture failed with HTTP ${capture.status}: ${String(capture.body).slice(0, 200)}`);
    }
    fixtures.push({
      orderId: order.id,
      email: identity.email,
      rt,
      paymentId: payment.id,
      totalCents: order.totalCents,
      // Phase 24 #2: the plan leg's coverage contract needs the EXACT count
      // of ordered lines this fixture created (the guest cart is pure
      // single-choice lines, no option deltas — same plan.lines the order
      // was priced from, session 174's write-arm twin records the length).
      orderedLines: plan.lines.length,
    });
  }
  if (!fixtures.length) exec.test.abort('zero guest fixtures — nothing to read');
  return { fixtures };
}

export default function guestReadsLadder(data) {
  const iteration = exec.scenario.iterationInTest;
  const fxs = data.fixtures;
  // Rotate across fixtures AND VUs so no single row owns the hot cache lines.
  const fx = fxs[(iteration + exec.vu.idInTest) % fxs.length];
  const [emailPath, rtPath, paymentsPath] = guestReadPaths(fx.orderId, fx.email, fx.rt);

  // 1. the typed contact-email proof rung (session 76) — anonymous GET,
  //    the only credential is the email the customer typed themselves.
  const emailRes = http.get(`${baseUrl}${emailPath}`, {
    tags: { endpoint: 'guest-receipt-email' },
  });
  guardThrottle(emailRes, 'guest-receipt-email');
  receipt_email_ms.add(emailRes.timings.duration);
  if (
    check(emailRes, {
      'guest receipt 200 via contactEmail rung': (res) =>
        res.status === 200 && guestReceiptOk(res.json(), fx.orderId),
      'guest receipt (email) is NOT cache-marked': notCacheMarked,
    })
  ) {
    guestReads.add(1);
  }

  // 2. the magic-link rt rung (session 135) — same route, capability
  //    instead of a typed proof; the k6-minted token MUST verify against
  //    the product signer (a live cross-implementation proof per request).
  const rtRes = http.get(`${baseUrl}${rtPath}`, { tags: { endpoint: 'guest-receipt-rt' } });
  guardThrottle(rtRes, 'guest-receipt-rt');
  receipt_rt_ms.add(rtRes.timings.duration);
  if (
    check(rtRes, {
      'guest receipt 200 via rt rung': (res) =>
        res.status === 200 && guestReceiptOk(res.json(), fx.orderId),
      'guest receipt (rt) is NOT cache-marked': notCacheMarked,
    })
  ) {
    guestReads.add(1);
  }

  // 3. the payment-list read on the rt rung (Phase 15 #3) — the emailed
  //    receipt showing its own paid state with no account: EXACTLY the
  //    one succeeded row the setup ladder created.
  const payRes = http.get(`${baseUrl}${paymentsPath}`, {
    tags: { endpoint: 'guest-payments-rt' },
  });
  guardThrottle(payRes, 'guest-payments-rt');
  payments_rt_ms.add(payRes.timings.duration);
  if (
    check(payRes, {
      'guest payment list 200 via rt rung': (res) =>
        res.status === 200 && guestPaymentListOk(res.json(), fx.orderId, fx.paymentId),
      'guest payment list is NOT cache-marked': notCacheMarked,
    })
  ) {
    guestReads.add(1);
  }

  // 4. the buy-again plan read on the rt rung (Phase 24 #2) — the OrderAgain
  //    island's server revalidation walked as a pure guest. The capability
  //    is minted FRESH this iteration (session-181 dialect, pinned
  //    byte-identical to the product signer by the contract test), so every
  //    plan read doubles as a live cross-implementation verify. Body
  //    contract (buyAgainPlanOk): id echo, lines + skipped covering exactly
  //    this fixture's ordered rows, integer cents, drift == planned minus
  //    snapshot. Counted SEPARATELY from guest_reads so the session-182
  //    3x-iters pin keeps its exact meaning.
  const planRt = mintReceiptToken(fx.orderId, rtKey, RECEIPT_TOKEN_TTL_SEC, k6ReceiptIo);
  const planRes = http.get(`${baseUrl}${guestPlanPath(fx.orderId, planRt)}`, {
    tags: { endpoint: 'guest-buy-again-plan' },
  });
  guardThrottle(planRes, 'guest-buy-again-plan');
  plan_rt_ms.add(planRes.timings.duration);
  if (
    check(planRes, {
      'guest buy-again plan 200 via rt rung': (res) =>
        res.status === 200 && buyAgainPlanOk(res.json(), fx.orderId, fx.orderedLines),
      'guest buy-again plan is NOT cache-marked': notCacheMarked,
    })
  ) {
    planReads.add(1);
  }

  // 5+6. the crawl-cost legs (session 241, Phase 35 #4) — ONLY when the rig
  // supplied WEB_URL (the scratch web origin). A crawler's first two requests
  // are /robots.txt then /sitemap.xml; the sitemap is where the SITEMAP_TTL_SEC
  // snapshot earns its keep — warm, the SSR fetches NOTHING from the API (the
  // page walk is the crawl cost). These legs read the WEB, not the API, so
  // they never mint a guest/plan rung; they ride their own crawl_reads counter
  // + trends. The amortization STATEMENT-COUNT gate is measured API-side by
  // ops/perf-check.sh (a warm window must show ~one cold walk regardless of
  // leg count); here we only prove the bodies are the real crawl surfaces.
  if (crawlEnabled) {
    const [sitemapPath, robotsPath] = crawlLegPaths();
    const sitemapRes = http.get(`${webUrl}${sitemapPath}`, {
      tags: { endpoint: 'crawl-sitemap' },
    });
    sitemap_ms.add(sitemapRes.timings.duration);
    if (
      check(sitemapRes, {
        'crawl sitemap.xml 200 with restaurant entries + statics': (res) =>
          res.status === 200 && sitemapOk(String(res.body), webUrl),
      })
    ) {
      crawlReads.add(1);
    }
    const robotsRes = http.get(`${webUrl}${robotsPath}`, {
      tags: { endpoint: 'crawl-robots' },
    });
    robots_ms.add(robotsRes.timings.duration);
    if (
      check(robotsRes, {
        'crawl robots.txt 200 with Sitemap + disallow rules': (res) =>
          res.status === 200 && robotsOk(String(res.body), webUrl),
      })
    ) {
      crawlReads.add(1);
    }
  }

  sleep(1);
}
