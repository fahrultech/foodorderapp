// Session 243 (Phase 36 #2): PR-time unit rung for the sitemap snapshot
// state machine extracted into apps/web/lib/sitemap-snapshot.ts.
//
// Before this file the TTL semantics (store / in-TTL hit / expiry re-fetch /
// outage last-good / TTL=0 bypass / garbage->default) lived inline in
// app/sitemap.ts and were exercised ONLY by the nightly k6 amortization gate
// (session 241) — the e2e suite boots with SITEMAP_TTL_SEC=0 on purpose, so a
// state-machine regression could ship for a full day before anything noticed.
//
// Every expectation is a BYTE PIN against the exact template the session-242
// web-log scanner parses: `ops/web-log-scan.mjs` is imported HERE (emitted
// lines go through the real parseWebLog as a round-trip arm), and the
// scanner's source-drift guard now points at the new module file. A renamed
// marker fails PR CI on BOTH sides of the wire.
//
// Node >= 22.18 strips the .ts types natively (strip-only mode): the module
// tree this imports (lib/sitemap-snapshot -> lib/api-url) is deliberately
// free of enums / parameter properties — that constraint is WHY api-url.ts
// exists (lib/api.ts's ApiError uses a parameter property and can never ride
// this import graph). CI runs this file on the Ops-script-selftests line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_SITEMAP_TTL_SEC,
  MAX_PAGES,
  PAGE_LIMIT,
  createSitemapSnapshot,
  resolveSitemapTtlSec,
} from '../apps/web/lib/sitemap-snapshot.ts';
import { MARKER_TOKENS, parseWebLog } from '../ops/web-log-scan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(HERE, rel), 'utf8');

// ------------------------------------------------------------ harness ----

/** `page`-tagged rows so multi-page walks NEVER collide on the de-dup key. */
function pageBody(page, count, total) {
  return {
    items: Array.from({ length: count }, (_, i) => ({
      id: `p${page}r${i}`,
      updatedAt: `2026-01-01T00:0${page % 10}:${String(i % 60).padStart(2, '0')}Z`,
    })),
    total,
  };
}

/**
 * Programmable API + clock + log capture. A page number resolves to:
 * an explicit per-page arm -> the default arm -> an empty list body.
 * Arms: a body object (200), { http: status } (answered not-ok), or
 * { throw: message } (network error).
 */
function harness({ ttlSec = 600, nowMs = 1_000_000 } = {}) {
  const byPage = new Map();
  let defaultArm; // undefined => { body: { items: [], total: 0 } }
  const urls = [];
  const inits = [];
  const logs = [];
  const warns = [];
  let clock = nowMs;
  let calls = 0;

  const fetchFn = async (url, init) => {
    calls += 1;
    urls.push(url);
    inits.push(init);
    const m = /[?&]page=(\d+)/.exec(url);
    const page = m ? Number(m[1]) : -1;
    const arm = byPage.has(page) ? byPage.get(page) : defaultArm ?? { body: { items: [], total: 0 } };
    if (arm.throw !== undefined) throw new Error(arm.throw);
    if (arm.http !== undefined) {
      return { ok: false, status: arm.http, json: async () => ({}) };
    }
    const body = typeof arm.body === 'function' ? arm.body(page) : arm.body;
    return { ok: true, status: 200, json: async () => body };
  };

  const snap = createSitemapSnapshot({
    ttlSec,
    fetchFn,
    now: () => clock,
    apiUrl: 'http://api.test/api',
    log: (line) => logs.push(line),
    warn: (line) => warns.push(line),
  });

  return {
    snap,
    urls,
    inits,
    logs,
    warns,
    get calls() {
      return calls;
    },
    advance: (ms) => {
      clock += ms;
    },
    serveAll: (makeBody) => {
      defaultArm = { body: makeBody };
      byPage.clear();
    },
    servePage: (page, body) => byPage.set(page, { body }),
    failAll: (arm) => {
      defaultArm = arm;
      byPage.clear();
    },
    failPage: (page, arm) => byPage.set(page, arm),
  };
}

/** Runs fn, returning only the log/warn lines IT emitted. */
async function emitted(h, fn) {
  const l0 = h.logs.length;
  const w0 = h.warns.length;
  const out = await fn();
  return { lines: [...h.logs.slice(l0), ...h.warns.slice(w0)], out };
}

// ------------------------------------------------- ttl resolution ----

test('resolveSitemapTtlSec: unset/blank/garbage/negative/Infinity -> default, never crash', () => {
  assert.equal(resolveSitemapTtlSec(undefined), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec(null), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec(''), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec('   '), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec('soon'), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec('-1'), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec(Infinity), DEFAULT_SITEMAP_TTL_SEC);
  assert.equal(resolveSitemapTtlSec(NaN), DEFAULT_SITEMAP_TTL_SEC);
});

test('resolveSitemapTtlSec: numeric strings floor; "0" means always-live', () => {
  assert.equal(resolveSitemapTtlSec('600'), 600);
  assert.equal(resolveSitemapTtlSec('0'), 0);
  assert.equal(resolveSitemapTtlSec('3e2'), 300);
  assert.equal(resolveSitemapTtlSec('650.9'), 650);
  // Honest verbatim semantics: a sub-1s TTL floors to 0 = bypass (any future
  // guard would consciously re-pin this line).
  assert.equal(resolveSitemapTtlSec('0.4'), 0);
});

// ---------------------------------------------------- fresh walk ----

test('fresh walk (TTL>0): exact list-route page shapes, stores, logs STORED byte-exact', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, pageBody(1, 50, 120));
  h.servePage(2, pageBody(2, 50, 120));
  h.servePage(3, pageBody(3, 20, 120));
  const { lines } = await emitted(h, async () => {
    const rows = await h.snap.listRows();
    assert.equal(rows.length, 120);
    assert.deepEqual(rows[0], {
      pathname: '/restaurants/p1r0',
      lastModified: '2026-01-01T00:01:00Z',
    });
    return rows;
  });
  assert.deepEqual(h.urls, [
    'http://api.test/api/restaurants?limit=50&page=1',
    'http://api.test/api/restaurants?limit=50&page=2',
    'http://api.test/api/restaurants?limit=50&page=3',
  ]);
  for (const init of h.inits) assert.deepEqual(init, { cache: 'no-store' });
  assert.deepEqual(lines, ['SITEMAP_SNAPSHOT_STORED entries=120']);
  const st = h.snap.peek();
  assert.equal(st.rows.length, 120);
  assert.equal(st.storedAtMs, 1_000_000, 'storedAt rides the injected clock');
});

// -------------------------------------------------- in-TTL hit ----

test('in-TTL hit: second call is ZERO network, returns the identical array, logs nothing', async () => {
  const h = harness({ ttlSec: 600 });
  h.serveAll((page) => pageBody(page, 20, 20));
  const first = await h.snap.listRows();
  assert.equal(h.calls, 1);
  const second = await h.snap.listRows();
  assert.equal(h.calls, 1, 'the hot crawler path must not re-fetch');
  assert.equal(second, first, 'snapshot rows are handed out by reference');
  assert.equal(h.logs.length, 1, 'the hit path is deliberately silent');
});

test('TTL boundary: age === ttl-1ms is a hit, age === ttl EXACTLY misses (strict < pin)', async () => {
  const h = harness({ ttlSec: 10 });
  h.serveAll((page) => pageBody(page, 10, 10));
  await h.snap.listRows();
  h.advance(10 * 1000 - 1);
  await h.snap.listRows();
  assert.equal(h.calls, 1, 'one ms before expiry must still hit');
  h.advance(1);
  await h.snap.listRows();
  assert.equal(h.calls, 2, 'at exactly the TTL the window is over — re-fetch');
  assert.deepEqual(h.logs, [
    'SITEMAP_SNAPSHOT_STORED entries=10',
    'SITEMAP_SNAPSHOT_STORED entries=10',
  ]);
});

test('expiry re-fetch replaces the snapshot with the fresh walk', async () => {
  const h = harness({ ttlSec: 100 });
  h.serveAll((page) => pageBody(page, 50, 150));
  const before = await h.snap.listRows();
  assert.equal(before.length, 150);
  h.advance(101 * 1000);
  const after = await h.snap.listRows();
  assert.notEqual(after, before, 'a re-walk mints a new array');
  assert.equal(h.snap.peek().rows.length, 150);
  assert.equal(h.calls, 6, 'two full walks of 3 pages each');
});

// ------------------------------------------------------ outage ----

test('outage after a good walk: serves LAST-GOOD, SERVED line byte-exact, failure never stores', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, pageBody(1, 50, 120));
  h.servePage(2, pageBody(2, 50, 120));
  h.servePage(3, pageBody(3, 20, 120));
  const good = await h.snap.listRows();
  h.advance(651_000);
  h.failAll({ http: 500 });
  const served = await h.snap.listRows();
  assert.equal(served, good);
  assert.deepEqual(h.logs, ['SITEMAP_SNAPSHOT_STORED entries=120']);
  assert.deepEqual(h.warns, [
    'SITEMAP_SNAPSHOT_SERVED entries=120 stale_sec=651 after list failure (restaurants list answered HTTP 500)',
  ]);
});

test('repeated outage keeps serving the SAME last-good and lets stale_sec grow (failure leg never refreshes the baseline)', async () => {
  const h = harness({ ttlSec: 1 });
  h.serveAll((page) => pageBody(page, 30, 30));
  await h.snap.listRows();
  h.failAll({ http: 503 });
  h.advance(1_000); // exactly at the TTL boundary -> miss -> fail -> SERVED
  await h.snap.listRows();
  h.advance(1_000);
  await h.snap.listRows();
  assert.deepEqual(h.warns.map((w) => /stale_sec=(\d+)/.exec(w)[1]), ['1', '2']);
  assert.equal(h.calls, 3, 'each outage call attempted exactly one fresh walk');
  assert.equal(h.snap.peek().storedAtMs, 1_000_000, 'stale baseline is the ORIGINAL store');
});

test('network throw embeds the error message in the SERVED reason (non-HTTP failure shape)', async () => {
  const h = harness({ ttlSec: 600 });
  h.serveAll((page) => pageBody(page, 7, 7));
  await h.snap.listRows();
  h.advance(601_000);
  h.failAll({ throw: 'fetch failed' });
  const { lines } = await emitted(h, () => h.snap.listRows());
  assert.deepEqual(lines, [
    'SITEMAP_SNAPSHOT_SERVED entries=7 stale_sec=601 after list failure (fetch failed)',
  ]);
});

test('outage with NO snapshot: [] + the unavailable line (static entries only)', async () => {
  const h = harness({ ttlSec: 600 });
  h.failAll({ throw: 'ECONNREFUSED' });
  const rows = await h.snap.listRows();
  assert.deepEqual(rows, []);
  assert.equal(h.snap.peek(), null, 'nothing was ever stored');
  assert.deepEqual(h.warns, [
    'sitemap restaurant list unavailable (ECONNREFUSED); serving static entries only',
  ]);
});

test('a PARTIAL walk never overwrites a good snapshot (session 237 rule)', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, pageBody(1, 50, 120));
  h.servePage(2, pageBody(2, 50, 120));
  h.servePage(3, pageBody(3, 20, 120));
  const good = await h.snap.listRows();
  // Expire, then: page 1 answers FRESH, page 2 fails — the half walk must
  // neither store nor replace anything.
  h.advance(601_000);
  h.failAll({ http: 500 });
  h.servePage(1, pageBody(9, 50, 200));
  const { out: served, lines } = await emitted(h, () => h.snap.listRows());
  assert.equal(served, good, 'the OLD complete snapshot answers, not the half walk');
  assert.equal(h.snap.peek().rows, good, 'state untouched');
  assert.equal(h.calls, 5, 'the partial walk stopped at the failing page 2');
  assert.deepEqual(lines, [
    'SITEMAP_SNAPSHOT_SERVED entries=120 stale_sec=601 after list failure (restaurants list answered HTTP 500)',
  ]);
});

test('TTL=0: every call is a live walk, nothing is ever stored, outage NEVER serves a snapshot', async () => {
  const h = harness({ ttlSec: 0 });
  h.serveAll((page) => pageBody(page, 9, 9));
  await h.snap.listRows();
  await h.snap.listRows();
  assert.equal(h.calls, 2, 'always-live bypass');
  assert.equal(h.snap.peek(), null);
  assert.deepEqual(h.logs, [], 'no STORED line at TTL=0');
  h.failAll({ throw: 'connection reset' });
  const { lines } = await emitted(h, async () => {
    assert.deepEqual(await h.snap.listRows(), []);
  });
  assert.deepEqual(lines, [
    'sitemap restaurant list unavailable (connection reset); serving static entries only',
  ]);
});

// ------------------------------------------------ walk mechanics ----

test('walk stops on total even with a full last page (no trailing empty fetch)', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, pageBody(1, 50, 50));
  const rows = await h.snap.listRows();
  assert.equal(h.calls, 1);
  assert.equal(rows.length, 50);
});

test('junk payload: non-array items + junk total still stops and stores zero rows', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, { items: null, total: 'many' });
  const rows = await h.snap.listRows();
  assert.deepEqual(rows, []);
  // Honest verbatim shape: an EMPTY successful walk stores an empty snapshot.
  assert.deepEqual(h.logs, ['SITEMAP_SNAPSHOT_STORED entries=0']);
});

test('de-dup by path, id-less rows skipped, a LATER duplicate may OVERWRITE the stamp', async () => {
  const h = harness({ ttlSec: 600 });
  h.servePage(1, {
    items: [{ id: 'dup' }, { id: 'dup', updatedAt: 'U' }, {}, null],
    total: 2,
  });
  // Verbatim Map.set semantics (pins the extract): one path, last stamp wins.
  const rows = await h.snap.listRows();
  assert.deepEqual(rows, [{ pathname: '/restaurants/dup', lastModified: 'U' }]);
});

test('MAX_PAGES bound: TRUNCATED fires ONCE with exact counts; a short final page never fires it', async () => {
  const h = harness({ ttlSec: 0 });
  h.serveAll((page) => pageBody(page, PAGE_LIMIT, 1_000_000_000));
  const rows = await h.snap.listRows();
  assert.equal(h.calls, MAX_PAGES);
  assert.equal(rows.length, MAX_PAGES * PAGE_LIMIT);
  assert.deepEqual(h.warns, [
    'SITEMAP_LIST_TRUNCATED entries=2000 of total=1000000000 at MAX_PAGES=40',
  ]);

  const g = harness({ ttlSec: 0 });
  g.serveAll((page) => pageBody(page, PAGE_LIMIT, 1_000_000_000));
  g.servePage(MAX_PAGES, pageBody(MAX_PAGES, 20, 1_000_000_000));
  const gRows = await g.snap.listRows();
  assert.equal(gRows.length, (MAX_PAGES - 1) * PAGE_LIMIT + 20);
  assert.deepEqual(g.warns, [], 'the list exhausted at the cap — no truncation claim');
});

// ------------------------------ emitter <-> scanner round-trip truth ----

test('all four emitted marker lines PARSE through the real web-log scanner', async () => {
  const captured = [];

  const a = harness({ ttlSec: 600 });
  a.servePage(1, pageBody(1, 50, 120));
  a.servePage(2, pageBody(2, 50, 120));
  a.servePage(3, pageBody(3, 20, 120));
  captured.push(...(await emitted(a, () => a.snap.listRows())).lines); // STORED
  a.advance(601_000);
  a.failAll({ http: 500 });
  captured.push(...(await emitted(a, () => a.snap.listRows())).lines); // SERVED

  const b = harness({ ttlSec: 0 });
  b.serveAll((page) => pageBody(page, PAGE_LIMIT, 1_000_000_000));
  captured.push(...(await emitted(b, () => b.snap.listRows())).lines); // TRUNCATED

  const c = harness({ ttlSec: 600 });
  c.failAll({ throw: 'fetch failed' });
  captured.push(...(await emitted(c, () => c.snap.listRows())).lines); // unavailable

  for (const line of captured) {
    assert.ok(
      Object.values(MARKER_TOKENS).some((t) => line.includes(t)),
      `emitted line matches no scanner token: ${line}`,
    );
  }
  const { events } = parseWebLog(captured.join('\n'));
  assert.deepEqual(
    events.map((e) => e.kind),
    ['stored', 'served', 'truncated', 'unavailable'],
  );
  const byKind = Object.fromEntries(events.map((e) => [e.kind, e.detail]));
  assert.equal(byKind.stored.entries, 120);
  assert.equal(byKind.served.entries, 120);
  assert.equal(byKind.served.staleSec, 601);
  assert.equal(byKind.truncated.entries, 2000);
  assert.equal(byKind.truncated.total, 1_000_000_000);
  // The nightly scanner therefore reads EXACTLY what this module writes.
});

// ------------------------------------------------ production wiring ----

test('DRIFT GUARD: markers + walk grammar live in lib/sitemap-snapshot.ts, wiring intact', () => {
  const libSrc = read('../apps/web/lib/sitemap-snapshot.ts');
  const routeSrc = read('../apps/web/app/sitemap.ts');
  for (const token of Object.values(MARKER_TOKENS)) {
    assert.ok(libSrc.includes(token), `marker token gone from the lib module: ${token}`);
  }
  assert.ok(libSrc.includes('SITEMAP_LIST_TRUNCATED entries='), 'entries= leg gone');
  assert.ok(libSrc.includes(' of total='), 'total= leg gone');
  assert.ok(libSrc.includes(' at MAX_PAGES='), 'MAX_PAGES leg gone');
  assert.ok(libSrc.includes('SITEMAP_SNAPSHOT_SERVED entries='), 'served entries= leg gone');
  assert.ok(libSrc.includes(' stale_sec='), 'stale_sec= leg gone');
  assert.ok(libSrc.includes('SITEMAP_SNAPSHOT_STORED entries='), 'stored entries= leg gone');
  assert.ok(libSrc.includes('limit=${PAGE_LIMIT}&page=${page}'), 'walk fetch template moved');

  // The route must be a THIN caller: no snapshot state, no TTL math, no
  // markers left behind — still force-dynamic, still delegating.
  assert.match(routeSrc, /export const dynamic = 'force-dynamic'/);
  assert.ok(routeSrc.includes("import { listRowsForSitemap } from '@/lib/sitemap-snapshot'"));
  assert.ok(routeSrc.includes('await listRowsForSitemap()'));
  for (const gone of ['let snapshot', 'SITEMAP_SNAPSHOT_STORED', 'resolveSitemapTtlSec', 'PAGE_LIMIT']) {
    assert.ok(!routeSrc.includes(gone), `app/sitemap.ts still carries moved machinery: ${gone}`);
  }

  // TTL resolved from env exactly once, on the module's own default path.
  assert.equal(
    (libSrc.match(/process\.env\.SITEMAP_TTL_SEC/g) || []).length,
    1,
    'the env read must stay single (resolved once at module load for production)',
  );
});

test('DRIFT GUARD: the API-origin definition is BYTE-EQUAL across its two homes', () => {
  // Same doctrine as site-origin.test.mjs for the SITE origin: lib/api.ts
  // (client graph — untouchable without a uniform bundle shift) and
  // lib/api-url.ts (node-loadable twin for the pure snapshot module) must
  // define the origin identically; a future edit that moves one home REDS
  // here instead of forking the fallback.
  const TWIN = `const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';`;
  const homes = {
    'lib/api.ts': read('../apps/web/lib/api.ts'),
    'lib/api-url.ts': read('../apps/web/lib/api-url.ts'),
  };
  for (const [name, src] of Object.entries(homes)) {
    assert.ok(
      src.includes(TWIN),
      `${name} no longer carries the byte-identical API_URL definition`,
    );
    assert.ok(src.includes('export { API_URL };'), `${name} no longer exports the binding`);
  }
  // lib/api.ts must stay the re-export surface pages/components expect.
  assert.match(homes['lib/api.ts'], /export \{ API_URL \};/);
});

test('production singleton: module-load TTL resolve, own state, and the 0/garbage arms (dynamic imports)', async () => {
  const saved = { ttl: process.env.SITEMAP_TTL_SEC, fetch: globalThis.fetch };
  const realLog = console.log;
  const realWarn = console.warn;
  let seq = 0;
  try {
    const boot = async (envVal) => {
      if (envVal === undefined) delete process.env.SITEMAP_TTL_SEC;
      else process.env.SITEMAP_TTL_SEC = envVal;
      // Cache-buster query = a FRESH module instance (fresh env resolve +
      // fresh snapshot state) — exactly what one more `next start` process
      // would be for this knob.
      const mod = await import(`../apps/web/lib/sitemap-snapshot.ts?selftest=${++seq}`);
      const lines = { log: [], warn: [] };
      let calls = 0;
      globalThis.fetch = async (url) => {
        calls += 1;
        assert.ok(
          String(url).startsWith('http://localhost:4000/api/restaurants?limit=50&page='),
          `production default walks the single-source API origin: ${url}`,
        );
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [{ id: 'x1', updatedAt: 'STAMP' }], total: 1 }),
        };
      };
      console.log = (line) => lines.log.push(line);
      console.warn = (line) => lines.warn.push(line);
      const first = await mod.listRowsForSitemap();
      const hits = calls;
      const second = await mod.listRowsForSitemap();
      console.log = realLog;
      console.warn = realWarn;
      return { mod, calls, hits, lines, first, second };
    };

    const warm = await boot('7');
    assert.equal(warm.mod.SITEMAP_TTL_SEC, 7, 'production TTL resolves from env at module load');
    assert.equal(warm.hits, 1, 'the module-load env read is what the walk honored');
    assert.equal(warm.calls, 1, 'the second call rode the module-kept snapshot');
    assert.equal(warm.second, warm.first);
    assert.deepEqual(warm.lines.log, ['SITEMAP_SNAPSHOT_STORED entries=1']);
    assert.deepEqual(warm.lines.warn, []);

    const junk = await boot('garbage!');
    assert.equal(junk.mod.SITEMAP_TTL_SEC, DEFAULT_SITEMAP_TTL_SEC, 'garbage -> default');
    assert.equal(junk.calls, 1);

    const live = await boot('0');
    assert.equal(live.mod.SITEMAP_TTL_SEC, 0, 'TTL=0 survives module load');
    assert.equal(live.calls, 2, 'always-live: every request walks');
    assert.deepEqual(live.lines.log, [], 'the bypass never stores or logs');
  } finally {
    globalThis.fetch = saved.fetch;
    console.log = realLog;
    console.warn = realWarn;
    if (saved.ttl === undefined) delete process.env.SITEMAP_TTL_SEC;
    else process.env.SITEMAP_TTL_SEC = saved.ttl;
  }
});
