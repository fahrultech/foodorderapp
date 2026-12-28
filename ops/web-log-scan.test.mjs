import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import {
  DEFAULTS,
  MARKER_TOKENS,
  TS_PREFIX_RE,
  buildReport,
  evaluateRules,
  parseWebLog,
  resolveConfig,
  summarizeEvents,
  windowEvents,
} from './web-log-scan.mjs';

// ---------------------------------------------------------------------------
// Fixtures: BYTE-SHAPES emitted by apps/web/lib/sitemap-snapshot.ts
// (sessions 237/241; extracted from app/sitemap.ts in session 243).
// The source-drift guard below fails if the product lines ever change shape.
// ---------------------------------------------------------------------------
const LINE_STORED = 'SITEMAP_SNAPSHOT_STORED entries=6';
const LINE_TRUNCATED = 'SITEMAP_LIST_TRUNCATED entries=2000 of total=2006 at MAX_PAGES=40';
const LINE_SERVED =
  'SITEMAP_SNAPSHOT_SERVED entries=6 stale_sec=650 after list failure (restaurants list answered HTTP 500)';
const LINE_UNAVAILABLE = 'sitemap restaurant list unavailable (fetch failed); serving static entries only';
const NOISE_LINES = [
  '   ▲ Next.js 15.5.4',
  '   ✓ Ready in 512ms',
  ' ○ Compiling /sitemap.xml ...',
];

const NOW = Date.parse('2026-12-28T12:00:00Z');
const stamp = (iso) => `${iso}.123456789Z `; // docker logs -t shape

// ---------------------------------------------------------------- parse ----

test('plain next-start stream: bare lines parse, zero timestamps', () => {
  const p = parseWebLog([...NOISE_LINES, LINE_STORED, LINE_TRUNCATED, LINE_SERVED, LINE_UNAVAILABLE].join('\n'));
  assert.equal(p.timestampedLines, 0);
  assert.equal(p.events.length, 4);
  assert.deepEqual(
    p.events.map((e) => e.kind),
    ['stored', 'truncated', 'served', 'unavailable'],
  );
  assert.equal(p.events.every((e) => e.tsMs === null), true);
});

test('marker detail parsing: entries / total / stale_sec captured per kind', () => {
  const p = parseWebLog(`${LINE_TRUNCATED}\n${LINE_SERVED}`);
  assert.deepEqual(p.events[0].detail, { kind: 'truncated', entries: 2000, total: 2006 });
  assert.deepEqual(p.events[1].detail, { kind: 'served', entries: 6, staleSec: 650 });
});

test('docker -t stream: RFC3339 prefixes parse to tsMs, noise lines count as timestamped', () => {
  const text = [
    `${stamp('2026-12-28T11:00:00')}   Ready in 500ms`,
    `${stamp('2026-12-28T11:30:00')}${LINE_STORED}`,
    `${stamp('2026-12-28T11:31:00')}${LINE_SERVED}`,
  ].join('\n');
  const p = parseWebLog(text);
  assert.equal(p.timestampedLines, 3);
  assert.equal(p.events[0].tsMs, Date.parse('2026-12-28T11:30:00.123456789Z'));
});

test('TS_PREFIX_RE does NOT fire on a bare marker line (no false stamps)', () => {
  assert.equal(TS_PREFIX_RE.test(LINE_STORED), false);
  assert.equal(TS_PREFIX_RE.test('2026-12-28T11:30:00Z ' + LINE_STORED), true);
});

test('non-blank line counting: blank tail stays a dead source witness', () => {
  const p = parseWebLog('\n\n   \n'.replace('   \n', '\n'));
  assert.equal(p.contentLines, 0);
  const q = parseWebLog('\n' + LINE_STORED + '\n\n');
  assert.equal(q.contentLines, 1);
});

// --------------------------------------------------------------- window ----

test('bare stream: window is NOT enforced — the bounded tail IS the window', () => {
  const p = parseWebLog(`${LINE_SERVED}\n${LINE_SERVED}`);
  const w = windowEvents(p, { nowMs: NOW, sinceMin: 1440 });
  assert.equal(w.windowEnforced, false);
  assert.equal(w.inWindow.length, 2);
  assert.equal(w.skippedUntimestamped, 0);
});

test('timestamped stream: cutoff filters old events, sinceMin=0 disables the window', () => {
  const text = [
    `${stamp('2026-12-26T11:30:00')}${LINE_SERVED}`, // > 24h old
    `${stamp('2026-12-28T11:30:00')}${LINE_SERVED}`, // inside
    `${stamp('2026-12-28T11:59:59')}${LINE_TRUNCATED}`, // inside
  ].join('\n');
  const p = parseWebLog(text);
  const w = windowEvents(p, { nowMs: NOW, sinceMin: 1440 });
  assert.equal(w.windowEnforced, true);
  assert.equal(w.inWindow.length, 2);
  assert.deepEqual(w.inWindow.map((e) => e.kind), ['served', 'truncated']);
  const off = windowEvents(p, { nowMs: NOW, sinceMin: 0 });
  assert.equal(off.windowEnforced, false);
  assert.equal(off.inWindow.length, 3);
});

test('mixed stream: un-stamped marker lines are SKIPPED and COUNTED, never laundered', () => {
  const text = [`${stamp('2026-12-26T11:30:00')}${LINE_SERVED}`, LINE_TRUNCATED].join('\n');
  const p = parseWebLog(text);
  const w = windowEvents(p, { nowMs: NOW, sinceMin: 1440 });
  assert.equal(w.windowEnforced, true);
  assert.equal(w.inWindow.length, 0);
  assert.equal(w.skippedUntimestamped, 1);
});

// ------------------------------------------------------------- summarize ----

test('summarizeEvents: per-kind counts + latest detail (newest stamp wins)', () => {
  const events = [
    { kind: 'served', tsMs: NOW - 60_000, detail: { kind: 'served', entries: 6, staleSec: 10 } },
    { kind: 'served', tsMs: NOW, detail: { kind: 'served', entries: 6, staleSec: 900 } },
    { kind: 'truncated', tsMs: null, detail: { kind: 'truncated', entries: 2000, total: 2006 } },
  ];
  const { counts, latest } = summarizeEvents(events);
  assert.deepEqual(counts, { truncated: 1, served: 2, stored: 0, unavailable: 0 });
  assert.equal(latest.served.detail.staleSec, 900);
});

// ---------------------------------------------------------------- rules ----

test('truncated rule is CRITICAL at a SINGLE line (default min 1)', () => {
  const ok = evaluateRules({ truncated: 0, served: 0, stored: 1, unavailable: 0 }, { truncatedMin: 1, stormMin: 5 });
  assert.equal(ok.status, 'ok');
  const fired = evaluateRules({ truncated: 1, served: 0, stored: 0, unavailable: 0 }, { truncatedMin: 1, stormMin: 5 });
  assert.equal(fired.status, 'alerting');
  assert.equal(fired.rules[0].fired, true);
  assert.equal(fired.rules[0].severity, 'critical');
  assert.equal(fired.rules[1].fired, false);
});

test('storm rule fires STRICTLY ABOVE N (count == N stays ok)', () => {
  const at = evaluateRules({ truncated: 0, served: 5, stored: 0, unavailable: 0 }, { truncatedMin: 1, stormMin: 5 });
  assert.equal(at.status, 'ok');
  const above = evaluateRules({ truncated: 0, served: 6, stored: 0, unavailable: 0 }, { truncatedMin: 1, stormMin: 5 });
  assert.equal(above.status, 'alerting');
  assert.equal(above.rules[1].fired, true);
  assert.equal(above.rules[1].severity, 'warning');
});

test('stored/unavailable are informational: they NEVER fire a rule', () => {
  const r = evaluateRules({ truncated: 0, served: 0, stored: 999, unavailable: 999 }, { truncatedMin: 1, stormMin: 5 });
  assert.equal(r.status, 'ok');
});

// ------------------------------------------------------------ config ----

test('resolveConfig: flags win over env; garbage -> DEFAULTS; truncatedMin floor 1', () => {
  const c = resolveConfig(
    {
      WEB_LOG_PATH: '/env/path.log',
      WEB_LOG_SINCE_MIN: '120',
      WEB_LOG_SERVED_STORM_MIN: 'not-a-number',
      WEB_LOG_TRUNCATED_MIN: '0',
    },
    ['--log', '/flag/path.log', '--since-min=30'],
  );
  assert.equal(c.source, 'path');
  assert.equal(c.logFile, '/flag/path.log');
  assert.equal(c.sinceMin, 30);
  assert.equal(c.stormMin, DEFAULTS.stormMin);
  assert.equal(c.truncatedMin, 1, 'floor 1: a 0-threshold critical rule would fire on silence');

  const d = resolveConfig({ WEB_LOG_PATH: '  ' }, []);
  assert.equal(d.source, 'docker', 'blank WEB_LOG_PATH falls through to the compose leg');
  const e = resolveConfig({}, ['--docker', 'my-web-1']);
  assert.deepEqual({ source: e.source, container: e.container }, { source: 'docker', container: 'my-web-1' });
});

// ------------------------------------------------------- source drift ----

test('DRIFT GUARD: marker tokens + key= grammar still live in apps/web/lib/sitemap-snapshot.ts', () => {
  const src = readFileSync(
    join(fileURLToPath(new URL('.', import.meta.url)), '..', 'apps', 'web', 'lib', 'sitemap-snapshot.ts'),
    'utf8',
  );
  for (const token of Object.values(MARKER_TOKENS)) assert.ok(src.includes(token), `marker token gone: ${token}`);
  // The scanner parses key= shapes out of the lines; if the product drops
  // one, the latest-detail pins below go red FIRST — name the culprit.
  assert.ok(src.includes('SITEMAP_LIST_TRUNCATED entries='), 'entries= leg gone from the truncated line');
  assert.ok(src.includes(' of total='), 'total= leg gone from the truncated line');
  assert.ok(src.includes(' at MAX_PAGES='), 'MAX_PAGES leg gone from the truncated line');
  assert.ok(src.includes('SITEMAP_SNAPSHOT_SERVED entries='), 'entries= leg gone from the served line');
  assert.ok(src.includes(' stale_sec='), 'stale_sec= leg gone from the served line');
  assert.ok(src.includes('SITEMAP_SNAPSHOT_STORED entries='), 'entries= leg gone from the stored line');
  // Session 243 moved the emitter app/sitemap.ts -> lib/sitemap-snapshot.ts;
  // the route must still DELEGATE (a rewritten route that stops calling the
  // module would keep this guard green over a dead scanner feed).
  const route = readFileSync(
    join(fileURLToPath(new URL('.', import.meta.url)), '..', 'apps', 'web', 'app', 'sitemap.ts'),
    'utf8',
  );
  assert.ok(
    route.includes("from '@/lib/sitemap-snapshot'") && route.includes('await listRowsForSitemap()'),
    'app/sitemap.ts no longer consumes the snapshot module',
  );
});

test('fixture BYTE-IDENTITY: fixtures match the templates the product emits', () => {
  // Rebuild each product template with fixture values and compare bytes —
  // the parse tests above are only as honest as these shapes.
  const mk = (size, total, max) => `${MARKER_TOKENS.truncated} entries=${size} of total=${total} at MAX_PAGES=${max}`;
  assert.equal(mk(2000, 2006, 40), LINE_TRUNCATED);
  assert.equal(`${MARKER_TOKENS.served} entries=6 stale_sec=650 after list failure (x)`, LINE_SERVED.replace(/\([^)]*\)$/, '(x)'));
  assert.equal(`${MARKER_TOKENS.stored} entries=6`, LINE_STORED);
});

// ------------------------------------------------------------- report ----

test('buildReport: stable key set + latest serializes tsMs to ISO or null', () => {
  const r = buildReport({
    source: { kind: 'file', ref: '/x.log' },
    scanned: { lines: 10, timestampedLines: 0 },
    window: { sinceMin: 1440, windowEnforced: false, skippedUntimestamped: 0 },
    counts: { truncated: 1, served: 0, stored: 2, unavailable: 0 },
    latest: {
      truncated: { tsMs: NOW, detail: { kind: 'truncated', entries: 2000, total: 2006 } },
      stored: { tsMs: null, detail: { kind: 'stored', entries: 6 } },
    },
    thresholds: { truncatedMin: 1, stormMin: 5 },
    rules: [{ name: 'x', fired: true }],
    status: 'alerting',
    tailTruncated: false,
  });
  assert.deepEqual(Object.keys(r).sort(), [
    'counts',
    'generatedAt',
    'latest',
    'rules',
    'scanned',
    'source',
    'status',
    'thresholds',
    'window',
  ]);
  assert.equal(r.latest.truncated.at, new Date(NOW).toISOString());
  assert.equal(r.latest.stored.at, null);
  assert.equal(r.latest.truncated.entries, 2000);
});

// ----------------------------------------------------------------- CLI ----

const SCRIPT = fileURLToPath(new URL('./web-log-scan.mjs', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'web-log-scan-test-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

function cli(args, env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
  return r;
}

function fixtureLog(name, body) {
  const p = join(tmp, name);
  writeFileSync(p, body);
  return p;
}

test('CLI healthy arm: only stored lines -> exit 0, json status ok', () => {
  const log = fixtureLog('healthy.log', [...NOISE_LINES, LINE_STORED, LINE_STORED].join('\n') + '\n');
  const r = cli(['--log', log, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.status, 'ok');
  assert.deepEqual(j.counts, { truncated: 0, served: 0, stored: 2, unavailable: 0 });
  assert.equal(j.window.windowEnforced, false);
});

test('CLI truncated arm: ONE line -> exit 1 naming the critical rule (human + json)', () => {
  const log = fixtureLog('trunc.log', NOISE_LINES.join('\n') + '\n' + LINE_TRUNCATED + '\n');
  const j = JSON.parse(cli(['--log', log, '--json']).stdout);
  assert.equal(j.status, 'alerting');
  assert.equal(j.rules.find((x) => x.name === 'sitemap_list_truncated').fired, true);
  assert.equal(j.latest.truncated.total, 2006);
  const h = cli(['--log', log]);
  assert.equal(h.status, 1);
  assert.match(h.stdout, /ALERT \[critical\] sitemap_list_truncated: 1 \(fires >= 1\)/);
  assert.match(h.stderr, /web-log-scan: ALERT \[critical\] sitemap_list_truncated/);
});

test('CLI storm arm: env-knobbed threshold decides the verdict', () => {
  const log = fixtureLog('storm.log', Array(3).fill(LINE_SERVED).join('\n') + '\n');
  assert.equal(cli(['--log', log]).status, 0, 'default stormMin 5: 3 served lines are a blip, not a storm');
  const r = cli(['--log', log, '--json'], { WEB_LOG_SERVED_STORM_MIN: '2' });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).rules.find((x) => x.name === 'sitemap_snapshot_served_storm').fired, true);
});

test('CLI window arm on a timestamped (docker -t shaped) file: old markers drop out', () => {
  const log = fixtureLog(
    'window.log',
    [`${stamp('2026-12-26T10:00:00')}${LINE_TRUNCATED}`, `${stamp('2026-12-28T11:00:00')}${LINE_SERVED}`].join('\n') + '\n',
  );
  const r = cli(['--log', log, '--json', '--since-min', '1440', '--now', String(NOW)]);
  assert.equal(r.status, 0, 'the truncated line is 2 days old — outside the same-day window');
  const j = JSON.parse(r.stdout);
  assert.equal(j.window.windowEnforced, true);
  assert.deepEqual(j.counts, { truncated: 0, served: 1, stored: 0, unavailable: 0 });
});

test('CLI broken-source arms: missing file and empty log BOTH exit 2', () => {
  const missing = cli(['--log', join(tmp, 'does-not-exist.log'), '--json']);
  assert.equal(missing.status, 2);
  assert.equal(JSON.parse(missing.stdout).status, 'unavailable');
  const empty = fixtureLog('empty.log', '\n\n');
  const dead = cli(['--log', empty, '--json']);
  assert.equal(dead.status, 2);
  assert.match(dead.stdout, /no lines|dead log/i);
});

test('CLI docker arm without a resolvable container exits 2 with a named reason', () => {
  // PATH stripped of docker: execFileSync ENOENTs on BOTH the compose ps
  // probe and any direct leg — the scan must classify that as broken, not ok.
  const r = cli(['--docker', 'foodorder-web-1', '--json'], { PATH: tmp });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /docker logs failed|no web log source/i);
});
