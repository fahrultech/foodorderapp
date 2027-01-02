// ops/fixture-timing-trend.mjs selftests (node --test, browser-free).
// Phase 40 #5 (session 266): the probe turns the fixture-timing history
// into the morning signal alert-scan pages from. Every shape a WRONG
// reader would launder into a clean table gets a RED-capable arm here:
// sentinel-vs-dated newest selection, ceiling-class split on the
// .limiter-wait suffix, self-clearing fire model (old violation, clean
// newest), configured-vs-default absence semantics, garbage-knob fallback.
// CLI-shape doctrine mirrors perf-check-trend.test.mjs: pure functions
// pinned directly, the wire contract (args, exit codes, streams) pinned
// via execFileSync with a CLEAN env (join(tmpdir(), prefix) — never the
// TMPDIR var; session-153 CI trap).
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveHistoryPath,
  parseFixtureRecords,
  computeTrend,
  renderTable,
  probeHistory,
  DEFAULT_WORK_CEILING_MS,
  DEFAULT_WAIT_CEILING_MS,
  TOP_N,
} from './fixture-timing-trend.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, 'fixture-timing-trend.mjs');
const NOW = Date.parse('2027-01-02T04:00:00Z');

/** Gate-shape record factory: {v,runId,sha,at,labels:{label:{n,max}}}. */
function rec(overrides = {}) {
  return JSON.stringify({
    v: 1,
    runId: 'r-1',
    sha: 'abc123',
    at: '2027-01-01T04:00:00Z',
    labels: { createOrder: { n: 87, max: 45 } },
    ...overrides,
  });
}

function runCli(args, env = {}) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { rc: 0, stdout, stderr: '' };
  } catch (err) {
    return { rc: err.status, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

const madeDirs = new Set();
function tmp(label) {
  const d = mkdtempSync(join(tmpdir(), `fo-fxt-${label}-`));
  madeDirs.add(d);
  return d;
}
process.on('exit', () => {
  for (const d of madeDirs) {
    try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

// ---------- resolveHistoryPath ----------

test('path precedence: arg wins unconfigured; ALERT_FIXTURE_HISTORY marks configured; repo default matches the gate', () => {
  const arg = resolveHistoryPath({ ALERT_FIXTURE_HISTORY: '/env/path.jsonl' }, '/arg/path.jsonl');
  assert.deepEqual(arg, { path: '/arg/path.jsonl', configured: false });
  const env = resolveHistoryPath({ ALERT_FIXTURE_HISTORY: ' /env/path.jsonl ' }, '');
  assert.deepEqual(env, { path: '/env/path.jsonl', configured: true });
  const dflt = resolveHistoryPath({}, undefined);
  assert.ok(dflt.path.endsWith(join('e2e', 'fixture-timing-history.jsonl')));
  // The default resolves to the repo checkout this ops file lives in.
  assert.equal(resolve(dflt.path, '..'), resolve(HERE, '..', 'e2e'));
  assert.equal(dflt.configured, false);
});

// ---------- parseFixtureRecords ----------

test('torn and garbage lines are skipped and counted; valid records survive; garbage label ENTRIES drop without killing the record', () => {
  const file = join(tmp('parse'), 'h.jsonl');
  writeFileSync(
    file,
    [
      rec({ runId: 'a' }),
      '{"v":1,"runId":"bad"', // torn JSON
      '"a scalar"', // parses, not an object
      JSON.stringify({ runId: 'nolabels', at: '2027-01-01T05:00:00Z' }), // labels missing
      rec({ runId: 'b', labels: { ok: { n: 2, max: 10 }, bad: { n: 1, max: 'x' }, neg: { max: -5 } } }),
      '',
    ].join('\n') + '\n',
  );
  const { records, torn } = parseFixtureRecords(readFileSync(file, 'utf8'));
  assert.equal(records.length, 2);
  assert.equal(torn, 3); // torn JSON + scalar + labels-missing
  assert.deepEqual(Object.keys(records[1].labels).sort(), ['ok']);
});

test('FETCH sentinels (empty labels, NO at) parse as valid undated records', () => {
  const { records, torn } = parseFixtureRecords('{"v":1,"runId":"FETCH-list-9-403","labels":{}}');
  assert.equal(torn, 0);
  assert.equal(records.length, 1);
  assert.equal(records[0].atMs, null);
  assert.equal(records[0].runId, 'FETCH-list-9-403');
});

// ---------- computeTrend ----------

const trendOf = (recs, opts = {}) =>
  computeTrend(recs.map((r) => parseFixtureRecords(typeof r === 'string' ? r : rec(r)).records[0]), opts);

test('NEWEST record violation fires; an older violation under a clean newest run only reports', () => {
  const t = trendOf([
    { at: '2027-01-01T00:00:00Z', labels: { slowLeg: { n: 1, max: 20000 } } },
    { at: '2027-01-02T00:00:00Z', labels: { slowLeg: { n: 1, max: 100 } } },
  ], { nowMs: NOW });
  assert.equal(t.status, 'ok'); // newest is clean — the page clears itself
  assert.deepEqual(t.violated, []);
  assert.equal(t.violationRuns, 1);
  assert.equal(t.streakRuns, 0);
  assert.equal(t.top[0].maxMs, 20000); // history aggregate still visible
  const t2 = trendOf([
    { at: '2027-01-01T00:00:00Z', labels: { slowLeg: { n: 1, max: 100 } } },
    { at: '2027-01-02T00:00:00Z', labels: { slowLeg: { n: 1, max: 16000 } } },
  ], { nowMs: NOW });
  assert.equal(t2.status, 'alerting');
  assert.deepEqual(t2.violated, ['slowLeg']);
  assert.equal(t2.top[0].exceeded, true);
  assert.ok(t2.top[0].pct > 100);
});

test('trailing streak counts consecutive violating runs from the newest backwards', () => {
  const t = trendOf([
    { at: '2026-12-30T00:00:00Z', labels: { a: { n: 1, max: 99 } } },
    { at: '2026-12-31T00:00:00Z', labels: { a: { n: 1, max: 15001 } } },
    { at: '2027-01-01T00:00:00Z', labels: { a: { n: 1, max: 15001 } } },
    { at: '2027-01-02T00:00:00Z', labels: { a: { n: 1, max: 20000 } } },
  ], { nowMs: NOW });
  assert.equal(t.violationRuns, 3);
  assert.equal(t.streakRuns, 3);
});

test('.limiter-wait legs ride the 90s ceiling, work legs the 15s one; a misfire would be a 15s violation', () => {
  const t = trendOf([
    { at: '2027-01-02T00:00:00Z', labels: { 'payOrder.limiter-wait': { n: 3, max: 16000 } } },
  ], { nowMs: NOW });
  assert.equal(t.status, 'ok');
  assert.equal(t.top[0].ceiling, DEFAULT_WAIT_CEILING_MS);
  assert.equal(t.top[0].exceeded, false);
  const over = trendOf([
    { at: '2027-01-02T00:00:00Z', labels: { 'payOrder.limiter-wait': { n: 3, max: 90001 } } },
  ], { nowMs: NOW });
  assert.equal(over.status, 'alerting');
});

test('top rows: pct-descending, capped at TOP_N, tie broken by maxMs then label', () => {
  const labels = {};
  for (let i = 1; i <= 8; i += 1) labels[`leg-${i}`] = { n: 1, max: i * 1000 };
  const t = trendOf([{ at: '2027-01-02T00:00:00Z', labels }], { nowMs: NOW });
  assert.equal(t.top.length, TOP_N);
  assert.deepEqual(t.top.map((x) => x.label), ['leg-8', 'leg-7', 'leg-6', 'leg-5', 'leg-4']);
  const ties = trendOf([
    { at: '2027-01-02T00:00:00Z', labels: { 'b-9000': { max: 9000 }, 'a-9000': { max: 9000 }, tiny: { max: 1 } } },
  ], { nowMs: NOW });
  assert.deepEqual(ties.top.map((x) => x.label), ['a-9000', 'b-9000', 'tiny']);
});

test('ceiling knobs: overrides apply, garbage/zero/negative fall back to the defaults (a typo cannot silence the pager)', () => {
  const leg = [{ at: '2027-01-02T00:00:00Z', labels: { a: { n: 1, max: 16000 } } }];
  assert.equal(trendOf(leg, { ceiling: '20000', nowMs: NOW }).status, 'ok');
  assert.equal(trendOf(leg, { ceiling: '500', nowMs: NOW }).status, 'alerting');
  for (const junk of ['maybe', '0', '-5', '']) {
    const t = trendOf(leg, { ceiling: junk, nowMs: NOW });
    assert.equal(t.status, 'alerting');
    assert.equal(t.ceilings.work, DEFAULT_WORK_CEILING_MS);
  }
});

test('undated records never win the newest slot; only-sentinels yields null; future stamps clamp age to 0', () => {
  const t = trendOf([
    { at: '2027-01-02T00:00:00Z', labels: { a: { max: 100 } } },
    '{"v":1,"runId":"FETCH-list-9-403","labels":{}}', // appended AFTER — still undated
  ], { nowMs: NOW });
  assert.equal(t.newestRunId, 'r-1'); // the dated rec()-default row stayed newest
  assert.equal(t.status, 'ok');
  const onlySentinels = trendOf(['{"v":1,"runId":"FETCH-a","labels":{}}'], { nowMs: NOW });
  assert.equal(onlySentinels, null);
  const future = trendOf([{ at: '2027-01-05T00:00:00Z', labels: { a: { max: 1 } } }], { nowMs: NOW });
  assert.equal(future.ageHours, 0);
});

// ---------- probeHistory (absence semantics) ----------

test('MISSING configured path pages; missing arg/default path is unavailable — the 245 doctrine re-applied', () => {
  const d = tmp('probe');
  const missing = join(d, 'nope.jsonl');
  const configured = probeHistory({ ALERT_FIXTURE_HISTORY: missing }, { nowMs: NOW });
  assert.equal(configured.status, 'alerting');
  assert.match(configured.error, /never reported/);
  assert.equal(existsSync(missing), false); // a read never creates the file
  const viaArg = probeHistory({}, { argPath: missing, nowMs: NOW });
  assert.equal(viaArg.status, 'unavailable');
  assert.match(viaArg.error, /never ran the suite/);
});

test('sentinel-only configured history pages; via default-style arg it stays unavailable', () => {
  const d = tmp('sent');
  const file = join(d, 'h.jsonl');
  writeFileSync(file, JSON.stringify({ v: 1, runId: 'FETCH-list-9-403', labels: {} }) + '\n');
  assert.equal(probeHistory({ ALERT_FIXTURE_HISTORY: file }, { nowMs: NOW }).status, 'alerting');
  assert.equal(probeHistory({}, { argPath: file, nowMs: NOW }).status, 'unavailable');
});

test('a clean configured history yields ok with the top rows riding', () => {
  const d = tmp('clean');
  const file = join(d, 'h.jsonl');
  writeFileSync(file, rec({ labels: { a: { n: 1, max: 120 }, b: { n: 1, max: 60 } } }) + '\n');
  const v = probeHistory({ ALERT_FIXTURE_HISTORY: file }, { nowMs: NOW });
  assert.equal(v.status, 'ok');
  assert.equal(v.top[0].label, 'a');
  assert.equal(v.records, 1);
  assert.equal(v.datedRecords, 1);
});

// ---------- CLI wire shape ----------

test('CLI --json: one parseable last line; exit 1 on newest-run violation, 0 clean, 2 unreadable-arg', () => {
  const d = tmp('cli');
  const bad = join(d, 'bad.jsonl');
  const good = join(d, 'good.jsonl');
  const both = (labels) => JSON.stringify({ v: 1, runId: 'r', at: '2027-01-02T00:00:00Z', labels });
  writeFileSync(bad, both({ slow: { n: 1, max: 16000 } }) + '\n');
  writeFileSync(good, both({ fast: { n: 1, max: 50 } }) + '\n');
  const badRun = runCli([bad, '--json'], { ALERT_FIXTURE_HISTORY: bad });
  assert.equal(badRun.rc, 1);
  const parsed = JSON.parse(badRun.stdout.trim().split('\n').pop());
  assert.equal(parsed.status, 'alerting');
  assert.deepEqual(parsed.violated, ['slow']);
  const goodRun = runCli([good, '--json']);
  assert.equal(goodRun.rc, 0);
  assert.equal(JSON.parse(goodRun.stdout).status, 'ok');
  const unread = runCli([join(d, 'ghost.jsonl')]);
  assert.equal(unread.rc, 2);
  assert.match(unread.stderr, /never ran the suite/);
});

test('CLI human mode prints the table; configured-missing pages with rc 1 and an error line', () => {
  const d = tmp('cli2');
  const file = join(d, 'h.jsonl');
  writeFileSync(file, rec({ labels: { a: { n: 2, max: 16000 } } }) + '\n');
  const human = runCli([file, '--json'], { FIXTURE_TIMING_CEILING_MS: '20000' });
  assert.equal(human.rc, 0); // ceiling override makes 16000 legal
  const table = runCli([file]);
  assert.equal(table.rc, 1);
  assert.match(table.stdout, /fixture-timing trend: 1 dated run\(s\)/);
  assert.match(table.stdout, /VIOLATION in the newest run: a/);
  const deadCfg = runCli([], { ALERT_FIXTURE_HISTORY: join(d, 'ghost.jsonl') });
  assert.equal(deadCfg.rc, 1);
  assert.match(deadCfg.stdout, /never reported/);
});

test('renderTable flags OVER/near/ok per row', () => {
  const t = trendOf([
    {
      at: '2027-01-02T00:00:00Z',
      labels: { over: { max: 20000 }, near: { max: 12000 }, ok: { max: 100 } },
    },
  ], { nowMs: NOW });
  const rows = renderTable(t).join('\n');
  assert.match(rows, /OVER .*over/);
  assert.match(rows, /near .*near/);
  assert.match(rows, /ok\s+.*\bok\b/);
});
