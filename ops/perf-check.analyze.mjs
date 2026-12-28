// perf-check ANALYZER — turns a k6 summary-export JSON (v2.x flat shape) +
// the k6 process exit code into the scheduled perf regression verdict
// (Phase 13 Test item, session 124; GUEST ARM folded in session 182,
// Phase 23 #1). Mirrors the alert-scan exit-code doctrine: 0 green · 1
// regression · 2 rig broken.
//
// WHY the verdict is computed HERE and not trusted from the k6 exit code
// alone: exit 99 DOES fire on crossed INTERNAL thresholds (measured on the
// real container this session), but the ladder's own thresholds are loose
// (p95<500 ms) — a 4x latency regression against the 120 ms baseline ceiling
// this check guards would still exit 0. So: the exit code classifies the
// RUN (completed / aborted / broken), the JSON classifies the RESULT.
//
// Summary JSON shape pinned by ops/perf-check.analyze.test.mjs (and by the
// two synthetic probes run against the real grafana/k6:2.3.0 container):
//   metrics.<counter>        { count, rate }
//   metrics.<trend>          { avg, med, min, max, "p(90)", "p(95)", ... }
//   metrics.http_req_failed  { passes, fails, value }   value = failure RATE
//   metrics.checks           { passes, fails, value }   value = PASS rate
//   per-metric "thresholds": { "<expr>": true }  — true means CROSSED
// Custom counters that were never add()-ed may be ABSENT from the export;
// absence of rate_limited_429s therefore means zero, not unknown.
//
// Usage (CLI):
//   node ops/perf-check.analyze.mjs --summary FILE --k6-rc N \
//        [--arm write|guest] [--guest-fixtures N] \
//        [--p95-max MS] [--min-iterations N] [--capture-min-ratio R] \
//        [--fail-max R] [--checks-min R]
// stdout: compact one-line JSON verdict (facts + reasons).
// exit:   0 green · 1 regression · 2 rig broken (unreadable summary,
//         invalid knobs, aborted/broken k6 run, sample too thin to judge).
//
// ARMS (session 182): --arm write (DEFAULT — every existing write-ladder
// verdict pin stays byte-identical) judges the ladder's counters
// (orders_placed, payments_captured). --arm guest judges the GUEST READ
// arm's shape instead: guest_reads must equal 3 x iterations (every read
// leg passed its body contract) and guest_plan_reads must equal exactly
// 1 x iterations (the Phase 24 #2 buy-again plan leg rides its own counter,
// so the session-182 3x pin keeps its exact meaning), and http_reqs must
// equal the EXACT run arithmetic iters*4 + 2 bootstrap + 3*fixtures setup
// calls (the fixture count can never silently drift from what the rig will
// cross-check).
//
// CRAWL ARMS (session 241, Phase 35 #4): --crawl-arms on (rig-paired with
// the guest arm) extends the shape with the two WEB legs — crawl_reads must
// equal 2 x iterations and http_reqs becomes iters*6 + 2 + 3*fixtures — and
// adds the SNAPSHOT-AMORTIZATION gate the item exists for. The rig measured
// how many API list fetches in the page-walk shape (`?limit=50&page=`)
// reached the API inside the arm window (--walk-fetches N, counted from the
// pino access lines), alongside the web log's SITEMAP_SNAPSHOT_STORED lines
// (--snapshot-stores S), the pages one full walk costs (--crawl-pages P =
// ceil(restaurants/50) from the DB, never a remembered number), the window
// seconds (--crawl-window-sec) and the booted knob (--sitemap-ttl). Rules:
//   ceiling  fetches <= windows x P with windows = floor(sec/ttl)+1
//            (ttl=0 -> every sitemap read walks: windows = iterations);
//            --walk-fetches-max overrides the ceiling (tighten-to-prove knob)
//   liveness fetches >= P — the cold walk MUST land in the window: a grep
//            shape drift would otherwise leave the ceiling vacuously green
//            (session 115/238 dead-gate doctrine);
//   whole    fetches % P == 0 — walks arrive complete (a partial walk means
//            the grep or the walk shape split);
//   stores   S == fetches / P — one STORED line per walk, the web-log count
//            must agree with the API-side fetch count (ttl=0 never stores).
// Missing/unparsable crawl inputs are RIG-BROKEN, never a silent green.
'use strict';

const DEFAULTS = Object.freeze({
  p95MaxMs: 120, // ~7x the session-121 smoke-arm p95 (16.6 ms): flaky-box
  minIterations: 5, // 1 VU x 30 s lands ~29-30 iterations; below 5 the
  //                     measurement is not a measurement — rig verdict
  captureMinRatio: 0.95, // every ladder iteration captures its payment
  failMax: 0.01, // mirrors k6's own http_req_failed rate<0.01 threshold
  checksMin: 0.99, // mirrors checks rate>0.99
  guestFixtures: 4, // mirrors ops/load-test.lib.mjs GUEST_FIXTURES_DEFAULT
});

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Read metrics.<name> safely from a parsed summary. */
function metric(summary, name) {
  const m = summary?.metrics?.[name];
  return m && typeof m === 'object' ? m : null;
}

/**
 * Pure: analyze a parsed k6 summary-export object.
 * opts: { arm, guestFixtures, p95MaxMs, minIterations, captureMinRatio,
 *         failMax, checksMin, k6Rc }
 * Returns { verdict: 'green'|'regression'|'rig-broken', reasons: [], facts: {} }.
 * k6Rc (when provided) folds the process-level outcome in:
 *   0   completed, internal thresholds passed  -> judge the JSON
 *   99  completed, internal thresholds CROSSED -> regression by definition
 *   108 exec.test.abort (429/cache/bootstrap)  -> run invalidated: rig-broken
 *   anything else                              -> rig-broken
 */
export function analyzeSummary(summary, opts = {}) {
  const arm =
    opts.arm === undefined || opts.arm === null || opts.arm === '' ? 'write' : String(opts.arm);
  if (arm !== 'write' && arm !== 'guest') {
    return {
      verdict: 'rig-broken',
      reasons: [`unknown arm '${arm}' — expected write|guest`],
      facts: {},
    };
  }
  // Session 241: the crawl gate rides the GUEST arm only (the legs are part
  // of ops/load-test-guest.js); 'off'/absent keeps every pre-session shape
  // and fact key byte-identical.
  const crawlArms =
    opts.crawlArms === undefined || opts.crawlArms === null || opts.crawlArms === ''
      ? 'off'
      : String(opts.crawlArms);
  if (crawlArms !== 'off' && crawlArms !== 'on') {
    return {
      verdict: 'rig-broken',
      reasons: [`unknown --crawl-arms '${crawlArms}' — expected on|off`],
      facts: {},
    };
  }
  const crawlOn = crawlArms === 'on';
  if (crawlOn && arm !== 'guest') {
    return {
      verdict: 'rig-broken',
      reasons: ['--crawl-arms on requires --arm guest (the crawl legs ride the guest profile)'],
      facts: {},
    };
  }
  const p95MaxMs = num(opts.p95MaxMs) ?? DEFAULTS.p95MaxMs;
  const minIterations = num(opts.minIterations) ?? DEFAULTS.minIterations;
  const captureMinRatio = num(opts.captureMinRatio) ?? DEFAULTS.captureMinRatio;
  const failMax = num(opts.failMax) ?? DEFAULTS.failMax;
  const checksMin = num(opts.checksMin) ?? DEFAULTS.checksMin;
  const guestFixtures = num(opts.guestFixtures) ?? DEFAULTS.guestFixtures;
  const k6Rc = num(opts.k6Rc);
  const reasons = [];

  // Crawl inputs: a missing/unparsable measurement must NEVER judge green —
  // classify as rig-broken BEFORE anything else (session 115's dead-gate
  // doctrine, the class sessions 139/238 keep hunting).
  let walkFetches = null;
  let snapshotStores = null;
  let crawlPages = null;
  let crawlWindowSec = null;
  let sitemapTtl = null;
  let walkFetchesMax = null;
  if (crawlOn) {
    walkFetches = num(opts.walkFetches);
    snapshotStores = num(opts.snapshotStores);
    crawlPages = num(opts.crawlPages);
    crawlWindowSec = num(opts.crawlWindowSec);
    sitemapTtl = num(opts.sitemapTtl);
    walkFetchesMax = num(opts.walkFetchesMax);
    const bad = [];
    if (!Number.isInteger(walkFetches) || walkFetches < 0) bad.push('--walk-fetches');
    if (!Number.isInteger(snapshotStores) || snapshotStores < 0) bad.push('--snapshot-stores');
    if (!Number.isInteger(crawlPages) || crawlPages < 1) bad.push('--crawl-pages (needs >= 1)');
    if (crawlWindowSec === null || crawlWindowSec < 0) bad.push('--crawl-window-sec');
    if (sitemapTtl === null || sitemapTtl < 0) bad.push('--sitemap-ttl');
    if (walkFetchesMax !== null && walkFetchesMax < 0) bad.push('--walk-fetches-max');
    if (bad.length) {
      return {
        verdict: 'rig-broken',
        reasons: [`crawl gate inputs missing/invalid: ${bad.join(', ')}`],
        facts: { arm: 'guest', crawlArms: true },
      };
    }
  }

  const metricsOk = summary && typeof summary === 'object' && summary.metrics;
  if (!metricsOk) {
    return {
      verdict: 'rig-broken',
      reasons: ['summary JSON unreadable or missing "metrics" — the k6 run never produced a result'],
      facts: {},
    };
  }

  const dur = metric(summary, 'http_req_duration');
  const iters = num(metric(summary, 'iterations')?.count);
  const reqs = num(metric(summary, 'http_reqs')?.count);
  const p95 = num(dur?.['p(95)']);
  const avg = num(dur?.avg);
  const ordersPlaced = num(metric(summary, 'orders_placed')?.count) ?? 0;
  const paymentsCaptured = num(metric(summary, 'payments_captured')?.count) ?? 0;
  const throttled = num(metric(summary, 'rate_limited_429s')?.count) ?? 0;
  const failedRate = num(metric(summary, 'http_req_failed')?.value);
  const checksRate = num(metric(summary, 'checks')?.value);

  const facts = {
    k6Rc,
    iterations: iters,
    requests: reqs,
    p95Ms: p95,
    avgMs: avg,
    ordersPlaced,
    paymentsCaptured,
    throttled429: throttled,
    failedRate,
    checksPassRate: checksRate,
  };
  if (arm === 'guest') {
    facts.arm = 'guest';
    facts.guestReads = num(metric(summary, 'guest_reads')?.count) ?? 0;
    facts.guestPlanReads = num(metric(summary, 'guest_plan_reads')?.count) ?? 0;
    facts.fixtures = guestFixtures;
    // Session 241: the crawl legs (2 per iteration) only join the arithmetic
    // when the rig booted them — the pre-session 4-leg shape stays EXACT.
    const legsPerIter = crawlOn ? 6 : 4;
    facts.expectedRequests = iters === null ? null : iters * legsPerIter + 2 + 3 * guestFixtures;
    if (crawlOn) {
      facts.crawlArms = true;
      facts.crawlReads = num(metric(summary, 'crawl_reads')?.count) ?? 0;
      // TTL windows a fully-amortized arm can produce: cold walk + one per
      // crossed expiry. ttl=0 means ALWAYS-LIVE (session 237's knob
      // semantics): every sitemap leg may walk, windows = iterations. A
      // small COLD_START_HEADROOM absorbs the concurrent-VU race on the very
      // first window (several VUs may walk before the store lands) without
      // weakening the gate: a genuinely BROKEN snapshot walks EVERY leg,
      // which is orders of magnitude above this ceiling at any run length.
      const COLD_START_HEADROOM = 2;
      facts.crawlWindows =
        sitemapTtl > 0
          ? Math.floor((crawlWindowSec ?? 0) / sitemapTtl) + 1 + COLD_START_HEADROOM
          : iters === null
            ? null
            : iters + COLD_START_HEADROOM;
      facts.crawlFetchCeiling =
        walkFetchesMax !== null
          ? walkFetchesMax
          : facts.crawlWindows === null || crawlPages === null
            ? null
            : facts.crawlWindows * crawlPages;
    }
  }

  // ---- run-level classification from the k6 exit code -------------------
  if (k6Rc === 99) {
    reasons.push(
      arm === 'guest'
        ? 'k6 internal thresholds crossed (exit 99) — one of: http_req_failed rate<0.01 / p95<500 / p99<1000 / checks rate>0.99 / guest_reads count>0 / guest_plan_reads count>0' +
            (crawlOn ? ' / crawl_reads count>0' : '') +
            ' / zero-429'
        : 'k6 internal thresholds crossed (exit 99) — one of: http_req_failed rate<0.01 / p95<500 / checks rate>0.99 / orders>0 / zero-429',
    );
  } else if (k6Rc !== null && k6Rc !== 0) {
    reasons.push(
      `k6 run did not complete normally (exit ${k6Rc})` +
        (k6Rc === 108
          ? ' — the profile ABORTED (zero-429 / cache-contract / bootstrap guard fired): the sample is invalid, not the app'
          : ' — script/config error'),
    );
    return { verdict: 'rig-broken', reasons, facts };
  }

  // ---- sample must be thick enough to judge -----------------------------
  if (iters === null || iters < minIterations) {
    reasons.push(
      `iterations ${iters ?? 'missing'} < min ${minIterations} — no meaningful sample (dead API? VU starvation?)`,
    );
    return { verdict: 'rig-broken', reasons, facts };
  }
  if (p95 === null) {
    reasons.push('http_req_duration p(95) missing from the summary — unreadable k6 shape');
    return { verdict: 'rig-broken', reasons, facts };
  }

  // ---- regression rules (ordered: latency first — the drift this catches) --
  if (p95 > p95MaxMs) {
    reasons.push(`http_req_duration p95 ${p95.toFixed(2)} ms exceeds ceiling ${p95MaxMs} ms`);
  }
  if (throttled > 0) {
    reasons.push(`rate_limited_429s ${throttled} > 0 — the limiter shaped this run (boot-rate knobs drifted?)`);
  }
  if (arm === 'guest') {
    // The guest arm READS ONLY: an iteration that completed all three ladder
    // legs with bodies passing their contract contributes exactly 3
    // guest_reads, plus exactly 1 guest_plan_reads from the Phase 24 #2
    // buy-again leg (own counter — the 3x pin keeps its meaning), and the
    // WHOLE run is exact arithmetic (4 reads/iter + 2 bootstrap + 3 setup
    // writes per fixture). Anything else means the arm measured something
    // other than what docs/PERFORMANCE.md records for it.
    if (facts.guestReads === 0) {
      reasons.push('guest_reads count is 0 — the guest arm never completed a read leg');
    } else if (facts.guestReads !== iters * 3) {
      reasons.push(
        `guest_reads ${facts.guestReads} != 3 x iterations ${iters} — some read legs failed their body contract`,
      );
    }
    if (facts.guestPlanReads === 0) {
      reasons.push('guest_plan_reads count is 0 — the buy-again plan leg never completed');
    } else if (facts.guestPlanReads !== iters) {
      reasons.push(
        `guest_plan_reads ${facts.guestPlanReads} != 1 x iterations ${iters} — some plan legs failed their body contract`,
      );
    }
    if (reqs !== facts.expectedRequests) {
      reasons.push(
        `http_reqs ${reqs} != ${facts.expectedRequests} (iterations ${iters} x ${crawlOn ? 6 : 4} legs + 2 bootstrap + 3 x ${guestFixtures} setup fixtures) — the guest arm's request arithmetic drifted`,
      );
    }
    if (crawlOn) {
      // Session 241 — the amortization gate the crawl legs exist for.
      if (facts.crawlReads === 0) {
        reasons.push('crawl_reads count is 0 — the crawl legs never completed');
      } else if (facts.crawlReads !== iters * 2) {
        reasons.push(
          `crawl_reads ${facts.crawlReads} != 2 x iterations ${iters} — some crawl leg failed its body contract`,
        );
      }
      if (walkFetches < crawlPages) {
        reasons.push(
          `crawl gate vacuous: ${walkFetches} walk fetches < ${crawlPages} pages of one cold walk — the sitemap never fetched the API through the walk shape inside the window (grep pattern drifted or the web server never walked)`,
        );
      } else if (walkFetches % crawlPages !== 0) {
        reasons.push(
          `walk fetches ${walkFetches} is not a whole number of ${crawlPages}-page walks — partial walk / grep-shape split`,
        );
      } else if (facts.crawlFetchCeiling !== null && walkFetches > facts.crawlFetchCeiling) {
        reasons.push(
          `sitemap snapshot amortization regressed: ${walkFetches} walk fetches in ${crawlWindowSec}s exceed ceiling ${facts.crawlFetchCeiling} (${facts.crawlWindows} TTL windows x ${crawlPages} pages, ttl=${sitemapTtl}${walkFetchesMax !== null ? `, --walk-fetches-max override` : ''})`,
        );
      }
      if (sitemapTtl > 0 && snapshotStores !== walkFetches / crawlPages) {
        reasons.push(
          `SITEMAP_SNAPSHOT_STORED lines ${snapshotStores} != ${walkFetches / crawlPages} walks implied by ${walkFetches} fetches — web-log/API-side window disagreement`,
        );
      }
    }
  } else {
    if (ordersPlaced === 0) {
      reasons.push('orders_placed count is 0 — the write ladder never wrote');
    }
    if (ordersPlaced > 0 && paymentsCaptured < Math.ceil(ordersPlaced * captureMinRatio)) {
      reasons.push(
        `payments_captured ${paymentsCaptured} < ${captureMinRatio * 100}% of orders_placed ${ordersPlaced}`,
      );
    }
  }
  if (failedRate !== null && failedRate > failMax) {
    reasons.push(`http_req_failed rate ${failedRate} exceeds ${failMax}`);
  }
  if (checksRate !== null && checksRate < checksMin) {
    reasons.push(`checks pass rate ${checksRate} below ${checksMin}`);
  }

  const verdict = reasons.length ? 'regression' : 'green';
  return { verdict, reasons, facts };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const NUMERIC_KNOBS = Object.freeze({
  '--p95-max': 'p95MaxMs',
  '--min-iterations': 'minIterations',
  '--capture-min-ratio': 'captureMinRatio',
  '--fail-max': 'failMax',
  '--checks-min': 'checksMin',
  '--k6-rc': 'k6Rc',
  '--guest-fixtures': 'guestFixtures',
  // Session 241 crawl gate (only judged with --crawl-arms on --arm guest):
  '--walk-fetches': 'walkFetches',
  '--snapshot-stores': 'snapshotStores',
  '--crawl-pages': 'crawlPages',
  '--crawl-window-sec': 'crawlWindowSec',
  '--sitemap-ttl': 'sitemapTtl',
  '--walk-fetches-max': 'walkFetchesMax',
});

export function parseArgs(argv) {
  const out = { summaryPath: null, opts: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--summary') {
      out.summaryPath = argv[(i += 1)] ?? null;
    } else if (flag === '--arm') {
      const value = argv[(i += 1)];
      if (value !== 'write' && value !== 'guest') {
        throw new Error(`--arm expects write|guest, got ${JSON.stringify(value)}`);
      }
      out.opts.arm = value;
    } else if (flag === '--crawl-arms') {
      const value = argv[(i += 1)];
      if (value !== 'on' && value !== 'off') {
        throw new Error(`--crawl-arms expects on|off, got ${JSON.stringify(value)}`);
      }
      out.opts.crawlArms = value;
    } else if (NUMERIC_KNOBS[flag]) {
      const raw = argv[(i += 1)];
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        throw new Error(`${flag} expects a number, got ${JSON.stringify(raw)}`);
      }
      out.opts[NUMERIC_KNOBS[flag]] = value;
    } else {
      throw new Error(`unknown flag ${flag}`);
    }
  }
  if (!out.summaryPath) throw new Error('--summary FILE is required');
  return out;
}

async function main() {
  const fs = await import('node:fs');
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
    const raw = fs.readFileSync(parsed.summaryPath, 'utf8');
    parsed.summary = JSON.parse(raw);
  } catch (error) {
    process.stdout.write(
      JSON.stringify({ verdict: 'rig-broken', reasons: [`analyzer input invalid: ${error.message}`], facts: {} }) + '\n',
    );
    process.exit(2);
  }
  const result = analyzeSummary(parsed.summary, parsed.opts);
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exit(result.verdict === 'green' ? 0 : result.verdict === 'regression' ? 1 : 2);
}

if (process.argv[1] && process.argv[1].endsWith('perf-check.analyze.mjs')) {
  main().catch((error) => {
    process.stderr.write(`perf-check.analyze: unexpected failure: ${error.stack}\n`);
    process.exit(2);
  });
}
