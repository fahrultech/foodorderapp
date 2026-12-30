// ops/perf-check.analyze.mjs selftests (node --test, browser-free).
// Session 124, Phase 13: the scheduled perf-regression verdict MUST not be
// a rubber stamp — every rule gets a positive pin AND a boundary/negative
// case, mirroring the check-bundle-budget.test.mjs doctrine: a dead gate is
// worse than no gate because it launders silence into confidence.
//
// Synthetic summaries below reproduce the REAL grafana/k6:2.3.0
// summary-export shape (flat values under metrics.<name>; rate metrics
// expose `value`; never-incremented custom counters are ABSENT — all four
// shapes verified against actual container output this session).
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeSummary } from './perf-check.analyze.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, 'perf-check.analyze.mjs');

/** Session-121 smoke-arm shape: 29 iters, p95 16.6ms, 29/29 paid, clean. */
function healthySummary(overrides = {}) {
  return {
    metrics: {
      iterations: { count: 29, rate: 0.96 },
      http_reqs: { count: 147, rate: 4.86 },
      http_req_duration: { avg: 7.4, med: 6.1, min: 0.9, max: 61.2, 'p(90)': 12.4, 'p(95)': 16.6 },
      http_req_failed: { passes: 147, fails: 0, value: 0 },
      checks: { passes: 352, fails: 0, value: 1 },
      orders_placed: { count: 29, rate: 0.96 },
      payments_captured: { count: 29, rate: 0.96 },
      ...overrides,
    },
  };
}

test('healthy sample (session-121 smoke-arm shape) is green with k6Rc 0', () => {
  const r = analyzeSummary(healthySummary(), { k6Rc: 0 });
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
  assert.deepEqual(r.reasons, []);
  assert.equal(r.facts.ordersPlaced, 29);
  assert.equal(r.facts.p95Ms, 16.6);
});

test('absent rate_limited_429s counter means zero, not unknown', () => {
  const r = analyzeSummary(healthySummary(), {});
  assert.equal(r.facts.throttled429, 0);
  assert.equal(r.verdict, 'green');
});

test('p95 exactly AT the ceiling does not fire; one unit over does', () => {
  const at = analyzeSummary(healthySummary({
    http_req_duration: { 'p(95)': 120 },
  }), { p95MaxMs: 120 });
  assert.equal(at.verdict, 'green');
  const over = analyzeSummary(healthySummary({
    http_req_duration: { 'p(95)': 120.01 },
  }), { p95MaxMs: 120 });
  assert.equal(over.verdict, 'regression');
  assert.match(over.reasons.join(' '), /p95 120\.01 ms exceeds ceiling 120 ms/);
});

test('rate_limited_429s > 0 is a regression (limiter-shaped run)', () => {
  const r = analyzeSummary(healthySummary({
    rate_limited_429s: { count: 2, rate: 0.01 },
  }), {});
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /rate_limited_429s 2/);
});

test('zero orders_placed is a regression even when everything else is green', () => {
  const r = analyzeSummary(healthySummary({
    orders_placed: { count: 0, rate: 0 },
    payments_captured: { count: 0, rate: 0 },
  }), {});
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /orders_placed count is 0/);
});

test('capture ratio boundary: ceil(30*0.95)=29 ok, 28 of 30 fires', () => {
  const ok = analyzeSummary(healthySummary({
    orders_placed: { count: 30 },
    payments_captured: { count: 29 },
  }), {});
  assert.equal(ok.verdict, 'green');
  const bad = analyzeSummary(healthySummary({
    orders_placed: { count: 30 },
    payments_captured: { count: 28 },
  }), {});
  assert.equal(bad.verdict, 'regression');
  assert.match(bad.reasons.join(' '), /payments_captured 28 < 95% of orders_placed 30/);
});

test('http_req_failed rate over 1% is a regression', () => {
  const r = analyzeSummary(healthySummary({
    http_req_failed: { passes: 145, fails: 3, value: 0.02 },
  }), {});
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /http_req_failed rate 0\.02/);
});

test('checks pass rate under 0.99 is a regression; exactly 0.99 is not', () => {
  const bad = analyzeSummary(healthySummary({
    checks: { passes: 348, fails: 5, value: 0.985 },
  }), {});
  assert.equal(bad.verdict, 'regression');
  const edge = analyzeSummary(healthySummary({
    checks: { passes: 297, fails: 3, value: 0.99 },
  }), {});
  assert.equal(edge.verdict, 'green');
});

test('k6 exit 99 (crossed internal thresholds) is a regression', () => {
  const r = analyzeSummary(healthySummary(), { k6Rc: 99 });
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /exit 99/);
});

test('k6 exit 108 (exec.test.abort) invalidates the run: rig-broken, not green', () => {
  // A profile abort can leave a THIN summary that would otherwise pass the
  // JSON rules; the run-level classification must veto before the result
  // rules judge (29 iters would be "enough", but the sample is not real).
  const r = analyzeSummary(healthySummary(), { k6Rc: 108 });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /ABORTED/);
});

test('unknown k6 exit code is rig-broken', () => {
  const r = analyzeSummary(healthySummary(), { k6Rc: 7 });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /exit 7/);
});

test('thin sample (< min iterations) is rig-broken, not a false green', () => {
  const r = analyzeSummary(healthySummary({
    iterations: { count: 2, rate: 0.1 },
  }), { k6Rc: 0 });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /iterations 2 < min 5/);
});

test('garbage summaries are rig-broken, never a silent green', () => {
  for (const junk of [null, undefined, {}, { metrics: null }, { metrics: { iterations: { count: 50 } } }]) {
    const r = analyzeSummary(junk, { k6Rc: 0 });
    assert.ok(r.verdict === 'rig-broken', `junk ${JSON.stringify(junk)} -> ${r.verdict}`);
  }
});

test('missing p(95) on an otherwise fat sample is rig-broken', () => {
  const r = analyzeSummary(healthySummary({
    http_req_duration: { avg: 5 },
  }), { k6Rc: 0 });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /p\(95\) missing/);
});

// ---------------------------------------------------------------------------
// CLI contract: exit codes + stdout JSON (what ops/perf-check.sh consumes).
// ---------------------------------------------------------------------------

function runCli(args, input) {
  const dir = mkdtempSync(join(tmpdir(), 'perfcheck-'));
  const file = join(dir, 'summary.json');
  writeFileSync(file, typeof input === 'string' ? input : JSON.stringify(input));
  try {
    const out = execFileSync(process.execPath, [CLI, '--summary', file, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out: out.trim() };
  } catch (error) {
    return { code: error.status, out: String(error.stdout || '').trim() };
  }
}

test('CLI exits 0 + green JSON on a healthy summary', () => {
  const r = runCli(['--k6-rc', '0'], healthySummary());
  assert.equal(r.code, 0, r.out);
  assert.equal(JSON.parse(r.out).verdict, 'green');
});

test('CLI exits 1 + names the regression when the ceiling is tightened', () => {
  const r = runCli(['--k6-rc', '0', '--p95-max', '10'], healthySummary());
  assert.equal(r.code, 1, r.out);
  const parsed = JSON.parse(r.out);
  assert.equal(parsed.verdict, 'regression');
  assert.match(parsed.reasons.join(' '), /p95 16\.60 ms exceeds ceiling 10 ms/);
});

test('CLI exits 2 on unparseable summary content (rig-broken)', () => {
  const r = runCli(['--k6-rc', '0'], 'this is not json {{{');
  assert.equal(r.code, 2, r.out);
  assert.equal(JSON.parse(r.out).verdict, 'rig-broken');
});

test('CLI exits 2 on a garbage knob value (rig-broken input)', () => {
  const r = runCli(['--p95-max', 'banana'], healthySummary());
  assert.equal(r.code, 2, r.out);
  assert.match(JSON.parse(r.out).reasons.join(' '), /--p95-max expects a number/);
});

// ---------------------------------------------------------------------------
// GUEST ARM (session 182, Phase 23 #1; Phase 24 #2 folded the buy-again plan
// leg in as a FOURTH read on its own guest_plan_reads counter). The guest
// read arm folded into the scheduled gate. Summary shape mirrors
// ops/load-test-guest.js's REAL smoke-arm export (session 181 measured the
// 3-leg shape: 30 iters / 104 reqs / guest_reads 90; the 4-leg shape:
// 30 iters / 134 reqs = 30x4+14 / guest_reads 90 / guest_plan_reads 30):
// every iteration rides exactly three ladder read legs plus the plan leg,
// two checks each, plus the 2 bootstrap + 3-per-fixture setup calls.
// ---------------------------------------------------------------------------

/** Post-Phase-24 smoke-arm guest shape: 30 iters, fixtures 4, clean. */
function healthyGuestSummary(iters = 30, fixtures = 4, overrides = {}) {
  return {
    metrics: {
      iterations: { count: iters, rate: 1.0 },
      http_reqs: { count: iters * 4 + 2 + 3 * fixtures, rate: 3.3 },
      http_req_duration: { avg: 6.1, med: 5.2, min: 1.1, max: 44.0, 'p(90)': 9.4, 'p(95)': 12.8 },
      http_req_failed: { passes: iters * 4 + 2 + 3 * fixtures, fails: 0, value: 0 },
      checks: { passes: 1 + iters * 8, fails: 0, value: 1 },
      guest_reads: { count: iters * 3, rate: 3.0 },
      guest_plan_reads: { count: iters, rate: 1.0 },
      rate_limited_429s: { count: 0, rate: 0 },
      receipt_email_ms: { avg: 6.0, 'p(95)': 11.2 },
      receipt_rt_ms: { avg: 6.2, 'p(95)': 12.0 },
      payments_rt_ms: { avg: 7.1, 'p(95)': 14.4 },
      plan_rt_ms: { avg: 8.4, 'p(95)': 16.1 },
      ...overrides,
    },
  };
}

test('guest arm: healthy summary is green and exposes guest facts', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'guest' });
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
  assert.equal(r.facts.guestReads, 90);
  assert.equal(r.facts.guestPlanReads, 30);
  assert.equal(r.facts.fixtures, 4);
  assert.equal(r.facts.expectedRequests, 134);
});

test('guest arm: the write-ladder counters are NOT required (absent orders_placed is fine)', () => {
  // The guest export carries no orders_placed/payments_captured at all —
  // the branch must never judge write rules over a guest summary.
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'guest' });
  assert.equal(r.facts.ordersPlaced, 0);
  assert.equal(r.verdict, 'green');
});

test('guest arm: default --arm write KEEPS the old facts shape byte-identical', () => {
  const w = analyzeSummary(healthySummary(), { k6Rc: 0 });
  assert.equal(w.facts.arm, undefined);
  assert.deepEqual(Object.keys(w.facts), [
    'k6Rc', 'iterations', 'requests', 'p95Ms', 'avgMs',
    'ordersPlaced', 'paymentsCaptured', 'throttled429', 'failedRate', 'checksPassRate',
  ]);
});

test('guest arm: guest_reads 0 (or absent counter) is a regression', () => {
  const zero = analyzeSummary(
    healthyGuestSummary(30, 4, { guest_reads: { count: 0, rate: 0 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(zero.verdict, 'regression');
  assert.match(zero.reasons.join(' '), /guest_reads count is 0/);
  const absent = analyzeSummary(
    healthyGuestSummary(30, 4, { guest_reads: undefined }),
    { k6Rc: 0, arm: 'guest' },
  );
  const stripped = healthyGuestSummary();
  delete stripped.metrics.guest_reads;
  const absent2 = analyzeSummary(stripped, { k6Rc: 0, arm: 'guest' });
  assert.equal(absent2.verdict, 'regression');
  assert.match(absent2.reasons.join(' '), /guest_reads count is 0/);
  assert.equal(absent.verdict, 'regression');
});

test('guest arm: guest_reads 89 of 90 — a leg failed its body contract', () => {
  const r = analyzeSummary(
    healthyGuestSummary(30, 4, {
      guest_reads: { count: 89, rate: 2.97 },
      checks: { passes: 239, fails: 2, value: 0.9917 },
    }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /guest_reads 89 != 3 x iterations 30/);
});

test('guest arm: guest_plan_reads 0 (or absent counter) is a regression', () => {
  const zero = analyzeSummary(
    healthyGuestSummary(30, 4, { guest_plan_reads: { count: 0, rate: 0 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(zero.verdict, 'regression');
  assert.match(zero.reasons.join(' '), /guest_plan_reads count is 0/);
  const stripped = healthyGuestSummary();
  delete stripped.metrics.guest_plan_reads;
  const absent = analyzeSummary(stripped, { k6Rc: 0, arm: 'guest' });
  assert.equal(absent.verdict, 'regression');
  assert.match(absent.reasons.join(' '), /guest_plan_reads count is 0/);
});

test('guest arm: guest_plan_reads 29 of 30 — the plan leg failed its body contract', () => {
  const r = analyzeSummary(
    healthyGuestSummary(30, 4, {
      guest_plan_reads: { count: 29, rate: 0.97 },
      checks: { passes: 239, fails: 2, value: 0.9917 },
    }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /guest_plan_reads 29 != 1 x iterations 30/);
});

test('guest arm: the 3x guest_reads pin SURVIVES the 4-leg fold (plan rides its own counter)', () => {
  // The Phase 24 #2 design rule: folding the plan leg must NOT re-baseline
  // guest_reads to 4x — a summary that counts the plan inside guest_reads
  // (120) is exactly the shape-drift the separate counter exists to catch.
  const r = analyzeSummary(
    healthyGuestSummary(30, 4, { guest_reads: { count: 120, rate: 4.0 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /guest_reads 120 != 3 x iterations 30/);
});

test('guest arm: request arithmetic pins the FIXTURE count (134 vs fixtures 3 expects 131)', () => {
  const r = analyzeSummary(healthyGuestSummary(30, 4), {
    k6Rc: 0,
    arm: 'guest',
    guestFixtures: 3,
  });
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /http_reqs 134 != 131 \(iterations 30 x 4 legs \+ 2 bootstrap \+ 3 x 3 setup fixtures\)/);
});

test('guest arm: one extra request (a leg shape drift) fires the arithmetic rule', () => {
  const r = analyzeSummary(
    healthyGuestSummary(30, 4, { http_reqs: { count: 135, rate: 3.4 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /http_reqs 135 != 134/);
});

test('guest arm: p95 ceiling and 429 rules are SHARED with the write arm', () => {
  const slow = analyzeSummary(
    healthyGuestSummary(30, 4, { http_req_duration: { 'p(95)': 120.01 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(slow.verdict, 'regression');
  assert.match(slow.reasons.join(' '), /p95 120\.01 ms exceeds ceiling 120 ms/);
  const throttled = analyzeSummary(
    healthyGuestSummary(30, 4, { rate_limited_429s: { count: 1, rate: 0.01 } }),
    { k6Rc: 0, arm: 'guest' },
  );
  assert.equal(throttled.verdict, 'regression');
  assert.match(throttled.reasons.join(' '), /rate_limited_429s 1/);
});

test('guest arm: k6 exit 108 (aborted — RT_KEY missing / bootstrap dead) stays rig-broken', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 108, arm: 'guest' });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /ABORTED/);
});

test('guest arm: exit 99 names the GUEST threshold set', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 99, arm: 'guest' });
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /guest_reads count>0/);
  assert.match(r.reasons.join(' '), /guest_plan_reads count>0/);
  const w = analyzeSummary(healthySummary(), { k6Rc: 99 });
  assert.doesNotMatch(w.reasons.join(' '), /guest_reads/);
});

test('unknown arm is rig-broken, never a silent write judgement of a guest file', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'browse' });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /unknown arm 'browse'/);
});

test('CLI: --arm guest green + --arm garbage exits 2 (input invalid)', () => {
  const ok = runCli(['--k6-rc', '0', '--arm', 'guest', '--guest-fixtures', '4'], healthyGuestSummary());
  assert.equal(ok.code, 0, ok.out);
  assert.equal(JSON.parse(ok.out).facts.guestReads, 90);
  const bad = runCli(['--k6-rc', '0', '--arm', 'ladder'], healthySummary());
  assert.equal(bad.code, 2, bad.out);
  assert.match(JSON.parse(bad.out).reasons.join(' '), /--arm expects write\|guest/);
  const badN = runCli(['--arm', 'guest', '--guest-fixtures', 'four'], healthyGuestSummary());
  assert.equal(badN.code, 2, badN.out);
  assert.match(JSON.parse(badN.out).reasons.join(' '), /--guest-fixtures expects a number/);
});

// ---------------------------------------------------------------------------
// CRAWL GATE (session 241, Phase 35 #4) — the guest arm's sitemap/robots
// legs + the SITEMAP_TTL_SEC amortization rules. The 6-leg shape mirrors
// ops/load-test-guest.js with WEB_URL set: iters*6 requests, crawl_reads
// 2-per-iteration, per-leg sitemap_ms/robots_ms trends. The API-side walk
// fetch / snapshot store COUNTS arrive from ops/perf-check.sh as options —
// these cases pin every rule at its boundary, plus the non-vacuity doctrine:
// missing measurements must be RIG-BROKEN, never a silent green.
// ---------------------------------------------------------------------------

/** Post-session-241 smoke shape: 30 iters, fixtures 4, one cold walk, clean. */
function healthyCrawlSummary(iters = 30, fixtures = 4, overrides = {}) {
  return healthyGuestSummary(iters, fixtures, {
    http_reqs: { count: iters * 6 + 2 + 3 * fixtures, rate: 4.4 },
    http_req_failed: { passes: iters * 6 + 2 + 3 * fixtures, fails: 0, value: 0 },
    checks: { passes: 1 + iters * 10, fails: 0, value: 1 },
    crawl_reads: { count: iters * 2, rate: 2.0 },
    sitemap_ms: { avg: 2.1, 'p(95)': 4.4 },
    robots_ms: { avg: 1.3, 'p(95)': 2.2 },
    ...overrides,
  });
}

/** Smoke window: 32 s < TTL 600 -> windows 1+2(headroom), pages 1 -> ceiling 3. */
const crawlOpts = (o = {}) => ({
  k6Rc: 0,
  arm: 'guest',
  crawlArms: 'on',
  walkFetches: 1,
  snapshotStores: 1,
  crawlPages: 1,
  crawlWindowSec: 32,
  sitemapTtl: 600,
  ...o,
});

test('crawl: healthy summary is green and exposes the crawl facts', () => {
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts());
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
  assert.equal(r.facts.crawlReads, 60);
  assert.equal(r.facts.expectedRequests, 194); // 30*6 + 2 + 3*4
  assert.equal(r.facts.crawlWindows, 3);
  assert.equal(r.facts.crawlFetchCeiling, 3);
});

test('crawl: OFF keeps the guest facts key set byte-identical to session-188', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'guest' });
  assert.equal(r.verdict, 'green');
  const keys = Object.keys(r.facts);
  assert.deepEqual(keys, [
    'k6Rc', 'iterations', 'requests', 'p95Ms', 'avgMs', 'ordersPlaced',
    'paymentsCaptured', 'throttled429', 'failedRate', 'checksPassRate',
    'arm', 'guestReads', 'guestPlanReads', 'fixtures', 'expectedRequests',
  ]);
});

test('crawl: ON appends exactly the four crawl fact keys (additive only)', () => {
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts());
  const off = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'guest' });
  const onKeys = Object.keys(r.facts);
  assert.deepEqual(onKeys.slice(0, 15), Object.keys(off.facts));
  assert.deepEqual(onKeys.slice(15), ['crawlArms', 'crawlReads', 'crawlWindows', 'crawlFetchCeiling']);
});

test('crawl: --crawl-arms on REQUIRES --arm guest (never judges the write file)', () => {
  const r = analyzeSummary(healthySummary(), { k6Rc: 0, crawlArms: 'on' });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /requires --arm guest/);
});

test('crawl: unknown --crawl-arms value is rig-broken', () => {
  const r = analyzeSummary(healthyGuestSummary(), { k6Rc: 0, arm: 'guest', crawlArms: 'maybe' });
  assert.equal(r.verdict, 'rig-broken');
  assert.match(r.reasons.join(' '), /expected on\|off/);
});

test('crawl: MISSING measurements are rig-broken, never a silent green (dead-gate doctrine)', () => {
  const missing = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetches: undefined }));
  assert.equal(missing.verdict, 'rig-broken');
  assert.match(missing.reasons.join(' '), /--walk-fetches/);
  const zeroPages = analyzeSummary(healthyCrawlSummary(), crawlOpts({ crawlPages: 0 }));
  assert.equal(zeroPages.verdict, 'rig-broken');
  assert.match(zeroPages.reasons.join(' '), /--crawl-pages \(needs >= 1\)/);
  const negTtl = analyzeSummary(healthyCrawlSummary(), crawlOpts({ sitemapTtl: -1 }));
  assert.equal(negTtl.verdict, 'rig-broken');
  assert.match(negTtl.reasons.join(' '), /--sitemap-ttl/);
});

test('crawl: crawl_reads 0 (or absent counter) is a regression', () => {
  const zero = analyzeSummary(
    healthyCrawlSummary(30, 4, { crawl_reads: { count: 0, rate: 0 } }),
    crawlOpts(),
  );
  assert.equal(zero.verdict, 'regression');
  assert.match(zero.reasons.join(' '), /crawl_reads count is 0/);
  const stripped = healthyCrawlSummary();
  delete stripped.metrics.crawl_reads;
  const absent = analyzeSummary(stripped, crawlOpts());
  assert.equal(absent.verdict, 'regression');
  assert.match(absent.reasons.join(' '), /crawl_reads count is 0/);
});

test('crawl: crawl_reads 59 of 60 — a leg failed its body contract', () => {
  const r = analyzeSummary(
    healthyCrawlSummary(30, 4, { crawl_reads: { count: 59, rate: 1.97 } }),
    crawlOpts(),
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /crawl_reads 59 != 2 x iterations 30/);
});

test('crawl: a pre-241 4-leg summary with crawl ON is an arithmetic drift', () => {
  // 134 requests (4 legs) while the gate expects 194 (6 legs): the shape
  // drifted between profile and rig pairing.
  const r = analyzeSummary(healthyGuestSummary(), crawlOpts());
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /http_reqs 134 != 194 \(iterations 30 x 6 legs/);
});

test('crawl: the amortization ceiling fires when EVERY leg walks', () => {
  // Broken snapshot: 30 iterations x 1 page = 30 fetches vs ceiling 3.
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetches: 30, snapshotStores: 30 }));
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /sitemap snapshot amortization regressed: 30 walk fetches in 32s exceed ceiling 3/);
});

test('crawl: the LIVENESS FLOOR reds a vacuous gate (zero walk fetches seen)', () => {
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetches: 0, snapshotStores: 0 }));
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /crawl gate vacuous: 0 walk fetches < 1 pages/);
});

test('crawl: a partial walk (fetches not a whole number of pages) reds', () => {
  // 2 pages per walk; 3 fetches is one walk + a torn second — grep-shape split.
  const r = analyzeSummary(
    healthyCrawlSummary(),
    crawlOpts({ walkFetches: 3, snapshotStores: 2, crawlPages: 2 }),
  );
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /not a whole number of 2-page walks/);
});

test('crawl: multi-page cold walk that amortizes is GREEN, pages scale the ceiling', () => {
  // 130 restaurants -> 3 pages; TTL window fully amortized: exactly 3 fetches.
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetches: 3, snapshotStores: 1, crawlPages: 3 }));
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
});

test('crawl: snapshot-store lines disagreeing with implied walks reds', () => {
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetches: 3, snapshotStores: 2, crawlPages: 1 }));
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /SITEMAP_SNAPSHOT_STORED lines 2 != 3 walks/);
});

test('crawl: ttl=0 (always-live boot) — windows = iterations, stores rule INERT', () => {
  // Every leg may walk; 30 fetches across 30+2 windows is green, and stores
  // are never expected (TTL=0 never stores) — 0 stores must NOT red.
  const ok = analyzeSummary(healthyCrawlSummary(), crawlOpts({ sitemapTtl: 0, walkFetches: 30, snapshotStores: 0 }));
  assert.equal(ok.verdict, 'green', JSON.stringify(ok.reasons));
  const over = analyzeSummary(healthyCrawlSummary(), crawlOpts({ sitemapTtl: 0, walkFetches: 33, snapshotStores: 0 }));
  assert.equal(over.verdict, 'regression');
  assert.match(over.reasons.join(' '), /exceed ceiling 32 \(32 TTL windows/);
});

test('crawl: --walk-fetches-max overrides the derived ceiling (tighten-to-prove knob)', () => {
  const r = analyzeSummary(healthyCrawlSummary(), crawlOpts({ walkFetchesMax: 0 }));
  assert.equal(r.verdict, 'regression');
  assert.match(r.reasons.join(' '), /exceed ceiling 0 \(.*--walk-fetches-max override\)/);
});

test('crawl: exit 99 names crawl_reads only when the arms are ON', () => {
  const on = analyzeSummary(healthyCrawlSummary(), { ...crawlOpts(), k6Rc: 99 });
  assert.match(on.reasons.join(' '), /crawl_reads count>0/);
  const off = analyzeSummary(healthyGuestSummary(), { k6Rc: 99, arm: 'guest' });
  assert.doesNotMatch(off.reasons.join(' '), /crawl_reads/);
});

test('CLI: --crawl-arms round trip + garbage exits 2', () => {
  const ok = runCli(
    ['--k6-rc', '0', '--arm', 'guest', '--crawl-arms', 'on', '--walk-fetches', '1',
     '--snapshot-stores', '1', '--crawl-pages', '1', '--crawl-window-sec', '32', '--sitemap-ttl', '600'],
    healthyCrawlSummary(),
  );
  assert.equal(ok.code, 0, ok.out);
  assert.equal(JSON.parse(ok.out).facts.crawlReads, 60);
  const bad = runCli(['--arm', 'guest', '--crawl-arms', 'ladder'], healthyGuestSummary());
  assert.equal(bad.code, 2, bad.out);
  assert.match(JSON.parse(bad.out).reasons.join(' '), /--crawl-arms expects on\|off/);
  const badN = runCli(
    ['--arm', 'guest', '--crawl-arms', 'on', '--walk-fetches', 'many'],
    healthyCrawlSummary(),
  );
  assert.equal(badN.code, 2, badN.out);
  assert.match(JSON.parse(badN.out).reasons.join(' '), /--walk-fetches expects a number/);
});

// ---------------------------------------------------------------------------
// CEILING ARMS (session 252, Phase 38 #1) — the unit twin of session 251's
// live ceiling drill on the 2010-row corpus. THE CLIP TRUTH: a corpus above
// MAX_PAGES x PAGE_LIMIT costs EXACTLY MAX_PAGES (40) fetches per walk —
// fetchAllRestaurantRows breaks at page 41, it is never fetched. Feeding the
// uncapped ceil(2010/50)=41 into the gate fabricated three RED reasons on a
// correct product (run 1: liveness 40>=41, stores 1!=40/41, shell control
// 160!=4x41). The drill numbers mirrored below come straight from run 2:
// 29 iters / 188 reqs / crawl_reads 58 / window 33 s / ttl 600 / fetches 40 /
// stores 1 / pages 40 (clipped) — so these fixtures guard the clip fix in
// CI, not just live.
// ---------------------------------------------------------------------------

/** Run-2 shape: 29 iters, 33 s window, ttl 600, pages CLIPPED at 40. */
const ceilingOpts = (o = {}) =>
  crawlOpts({ walkFetches: 40, snapshotStores: 1, crawlPages: 40, crawlWindowSec: 33, ...o });

test('ceiling: the clipped 40-page cold walk amortizes GREEN at the drill numbers', () => {
  const r = analyzeSummary(healthyCrawlSummary(29), ceilingOpts());
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
  assert.equal(r.facts.crawlReads, 58); // 29 x 2 — the live drill's count
  assert.equal(r.facts.expectedRequests, 188); // 29*6 + 2 + 3*4 — run 2 exact
  assert.equal(r.facts.crawlWindows, 3); // floor(33/600)+1+2
  assert.equal(r.facts.crawlFetchCeiling, 120); // (w+3) x 40 — the scaled formula
});

test('ceiling: the ceiling rule is LIVE at the clipped shape (4 walks in 1 window reds)', () => {
  // Un-amortized: every sitemap leg walks (4 stores implied). The only
  // reason may be the ceiling itself — liveness/whole/stores all pass at
  // 160 fetches of 40-page walks, proving the arm measures the ceiling rule.
  const r = analyzeSummary(
    healthyCrawlSummary(29),
    ceilingOpts({ walkFetches: 160, snapshotStores: 4 }),
  );
  assert.equal(r.verdict, 'regression');
  assert.equal(r.reasons.length, 1, JSON.stringify(r.reasons));
  assert.match(r.reasons[0], /160 walk fetches in 33s exceed ceiling 120 \(3 TTL windows x 40 pages/);
});

test('ceiling: pages-mismatch red (fetches 40 vs uncapped ceil 41) — the run-1 bug class', () => {
  // If the rig ever forgets the MAX_PAGES clip, a correct 40-fetch walk
  // fabricates liveness + stores REDs (the shell-control twin lives in the
  // TTL=0 arms below). This arm is the fixture guard for exactly that.
  const r = analyzeSummary(healthyCrawlSummary(29), ceilingOpts({ crawlPages: 41 }));
  assert.equal(r.verdict, 'regression');
  assert.equal(r.reasons.length, 2, JSON.stringify(r.reasons));
  assert.match(r.reasons[0], /crawl gate vacuous: 40 walk fetches < 41 pages/);
  assert.match(r.reasons[1], /SITEMAP_SNAPSHOT_STORED lines 1 != 0\.9756\d+ walks implied by 40 fetches/);
});

test('ceiling: TTL=0 live control at the clipped walk (K=4 x 40 = 160) is GREEN, stores inert', () => {
  // The drill's always-live control: 4 sitemap reads x 40 pages = 160
  // fetches, stores 0 (TTL=0 never stores). windows = iters + headroom.
  const r = analyzeSummary(
    healthyCrawlSummary(29),
    ceilingOpts({ sitemapTtl: 0, walkFetches: 160, snapshotStores: 0 }),
  );
  assert.equal(r.verdict, 'green', JSON.stringify(r.reasons));
  assert.equal(r.facts.crawlWindows, 31); // 29 + 2
  assert.equal(r.facts.crawlFetchCeiling, 1240); // 31 x 40
});

test('ceiling: control vs uncapped ceil (160 fetches, pages 41) reds the whole-walk rule — the 160!=164 shell class', () => {
  // Same fixture, forgot-the-clip pages value: 160 is not a whole number of
  // 41-page walks. Analyzer-side twin of the run-1 shell control drift.
  const r = analyzeSummary(
    healthyCrawlSummary(29),
    ceilingOpts({ sitemapTtl: 0, walkFetches: 160, snapshotStores: 0, crawlPages: 41 }),
  );
  assert.equal(r.verdict, 'regression');
  assert.equal(r.reasons.length, 1, JSON.stringify(r.reasons));
  assert.match(r.reasons[0], /walk fetches 160 is not a whole number of 41-page walks/);
});

test('CLI: --crawl-pages 40 ceiling shape round trips to exit 0 with the scaled ceiling', () => {
  const r = runCli(
    ['--k6-rc', '0', '--arm', 'guest', '--crawl-arms', 'on', '--walk-fetches', '40',
     '--snapshot-stores', '1', '--crawl-pages', '40', '--crawl-window-sec', '33', '--sitemap-ttl', '600'],
    healthyCrawlSummary(29),
  );
  assert.equal(r.code, 0, r.out);
  const parsed = JSON.parse(r.out);
  assert.equal(parsed.verdict, 'green');
  assert.equal(parsed.facts.crawlFetchCeiling, 120);
});
