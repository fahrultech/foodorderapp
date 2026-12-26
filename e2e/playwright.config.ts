import { defineConfig } from '@playwright/test';

/**
 * Smoke suite contract:
 * - The seeded dev database is a prerequisite (see e2e/README.md); tests
 *   assert against known seed fixtures (Warung Nusantara, Seoul Street,
 *   demo@foodorder.app, the WARUNGHEMAT promo, FO-SEED* orders).
 * - `webServer` boots the API and the web app if they are not already
 *   running; when you already have them up (as during development) they are
 *   reused as-is. On a cold tree the web entry builds Next.js first, which
 *   can take a couple of minutes.
 * - Single worker on purpose: the suite shares one dev database and one
 *   rate-limit identity per IP (this test server raises ALL buckets to
 *   100/min — prod defaults are auth 10, orders 30, payments 10), and
 *   parallel order-creating tests would also race the localStorage-free
 *   guest flow assumptions. Keep it serial until each test gets its own DB.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // The json reporter feeds e2e/check-fixture-timings.mjs — the session-106
  // CI ceiling over the `fixture-timing` annotations stamped by
  // helpers/fixtures.ts. Keep it in the list even locally: the gate always
  // reads the same artifact the suite produces.
  // PW_JSON_OUTPUT (session 161, flake-net): lets the bounded re-seed RETRY
  // arm write its subset report to a different file so the canonical
  // full-suite results.json feeding the timing gate is never clobbered.
  // Unset => today's behavior, byte-for-byte.
  reporter: [['list'], ['html', { open: 'never' }], ['json', { outputFile: process.env.PW_JSON_OUTPUT || 'playwright-report/results.json' }]],
  use: {
    baseURL: process.env.E2E_WEB_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: [
    {
      // The functional suite deliberately exercises many distinct account
      // roles in one serial minute. Rate-limit behavior has its own API
      // integration specs; raise only this test server's auth bucket so adding
      // a role flow cannot make unrelated browser tests order-dependent.
      // RATE_LIMIT_PAYMENTS_MAX=100 (session 136, CI run 180): the same
      // per-BUCKET trap session 78 caught by hand became structural once
      // zz-pay-magic-link joined the tail - pay-order + live-feed +
      // zz-pay-magic-link + zz-restaurant-eta cross 10 payment POSTs inside
      // one sliding minute, and the payOrder 429 backoffs accumulate INSIDE
      // the OUTER timed leg (nesting does not credit out), tripping the
      // fixture-timing ceiling on an innocent spec. The payments-limiter
      // contract itself is API-spec territory.
      // RATE_LIMIT_ORDERS_MAX=100 (session 167, CI run 234): the SAME
      // per-bucket class is now closed for `orders`. The tail receipt/rt/
      // offline family (zz-magic-link, zz-pay-magic-link, zz-receipt-offline,
      // zz-offline-shell-receipt, zz-restaurant-eta, zz-tracking-polish,
      // zz-cancel-reason) crosses 30 POST /orders + POST /orders/:id/cancel
      // calls inside one sliding minute on some runs — both routes share the
      // orders bucket — and createOrder's expect-201 then honestly fails on
      // a 429 whose MEMBERSHIP moves run to run, exactly the run-234 red-set
      // signature (a fresh CI container rules out the :4000-survivor
      // suspect). Orders-limiter behavior stays API-spec territory
      // (rate-limit.integration.spec.ts), per the session-136 doctrine.
      // HTTP_CACHE_TTL_SEC=0 (session 103): write-then-assert flows and the
      // seed-absolute specs must never read a cached copy of a public browse
      // response; the caching contract lives in API specs + the live smoke.
      command: 'RATE_LIMIT_AUTH_MAX=100 RATE_LIMIT_ORDERS_MAX=100 RATE_LIMIT_PAYMENTS_MAX=100 HTTP_CACHE_TTL_SEC=0 node dist/main.js',
      cwd: '../apps/api',
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'npm run build && npm run start',
      cwd: '../apps/web',
      url: process.env.E2E_WEB_URL || 'http://localhost:3000',
      reuseExistingServer: true,
      timeout: 300_000,
      // SITEMAP_TTL_SEC=0 (session 237): the suite's sitemap legs pair the
      // SERVED feed against LIVE API reads (seo.spec lastmod leg, session 235
      // harness note). A snapshot with any TTL>0 would let an earlier
      // mutation-in-suite (review POSTs bump restaurant `updatedAt`) serve a
      // stale list into that pairing and forge a FAIL — the suite must see
      // always-live semantics. The snapshot arms themselves are live-smoke
      // territory (scratch boots with real TTLs). Pinned by
      // e2e/boot-env-contract.test.mjs; a removal goes red in CI.
      env: { SITEMAP_TTL_SEC: '0' },
    },
  ],
});
