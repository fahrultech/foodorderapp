// ops/perf-check-trend.mjs selftests (node --test, browser-free).
// Phase 37 #2 (session 248): the roadmap names four honesty shapes — torn
// lines, future stamps, all-red streaks, single record — and each is a
// RED-capable arm here, because a trend viewer that CRASHES on a torn line
// (or silently counts a garbage row as a run) launders a broken history
// into a clean-looking table. CLI-shape doctrine mirrors
// perf-check.analyze.test.mjs: pure functions pinned directly, the wire
// contract (args, exit codes, streams) pinned via execFileSync.
'use strict';

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveHistoryPath,
  parseHistory,
  computeTrend,
  renderTrend,
} from './perf-check-trend.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, 'perf-check-trend.mjs');
const NOW = Date.parse('2026-12-29T04:00:00Z');

/** Writer-shape record factory (session 248 extended shape). */
function rec(overrides = {}) {
  return JSON.stringify({
    ts: '2026-12-29T03:00:00Z',
    runId: 'perf124-1-1',
    verdict: 'green',
    exitCode: 0,
    arms: 'write',
    profile: 'smoke',
    reasons: [],
    p95Write: 16.6,
    p95Guest: null,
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
    return { rc: 0, stdout };
  } catch (err) {
    return { rc: err.status, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

// ---------- parseHistory: torn lines ----------

test('torn and garbage lines are skipped and counted, valid lines keep file order', () => {
  const text = [
    rec({ ts: '2026-12-28T03:00:00Z' }),
    '{"ts":"2026-12-29T03:00:00Z","verdict":"gree', // torn mid-write
    'not json at all',
    '',
    rec({ ts: '2026-12-29T03:00:00Z', verdict: 'regression' }),
  ].join('\n');
  const { records, torn } = parseHistory(text);
  assert.equal(torn, 2);
  assert.equal(records.length, 2);
  assert.equal(records[0].ts, '2026-12-28T03:00:00Z'); // oldest first
  assert.equal(records[1].verdict, 'regression');
});

test('structural garbage is torn, not a record: arrays, missing ts, dead date, non-string verdict', () => {
  const text = [
    '[1,2,3]',
    '{"verdict":"green"}',
    '{"ts":"yesterday-ish","verdict":"green"}',
    '{"ts":"2026-12-29T03:00:00Z","verdict":7}',
    '42',
  ].join('\n');
  const { records, torn } = parseHistory(text);
  assert.deepEqual(records, []);
  assert.equal(torn, 5);
});

test('old-shape (pre-248) records stay valid with null p95 fields', () => {
  const old = JSON.stringify({
    ts: '2026-12-27T03:00:00Z',
    runId: 'r1',
    verdict: 'green',
    exitCode: 0,
    arms: 'both',
    profile: 'smoke',
    reasons: [],
  });
  const { records, torn } = parseHistory(old);
  assert.equal(torn, 0);
  assert.equal(records.length, 1);
  assert.equal(records[0].p95Write, null);
  assert.equal(records[0].p95Guest, null);
});

// ---------- computeTrend: the four roadmap-named shapes ----------

test('single record: min = median = max, streak x1, fresh age 0', () => {
  const { records } = parseHistory(rec({ ts: '2026-12-29T04:00:00Z', p95Write: 21.5 }));
  const t = computeTrend(records, NOW);
  assert.equal(t.count, 1);
  assert.equal(t.streak.count, 1);
  assert.equal(t.streak.verdict, 'green');
  assert.equal(t.ageHours, 0);
  assert.equal(t.future, 0);
  const s = t.profiles.smoke.p95.write;
  assert.deepEqual(s, { n: 1, min: 21.5, median: 21.5, max: 21.5 });
  assert.equal(t.profiles.smoke.p95.guest, null);
});

test('future stamps: age clamps to 0, counted, never negative, streak still honest', () => {
  const text = [
    rec({ ts: '2026-12-29T03:00:00Z' }),
    rec({ ts: '2026-12-29T09:00:00Z', verdict: 'regression' }), // 5 h ahead
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  assert.equal(t.future, 1);
  assert.equal(t.ageHours, 0);
  assert.equal(t.streak.verdict, 'regression');
  assert.equal(t.streak.count, 1);
});

test('all-red streak: five regressions after older greens report the trailing run only', () => {
  const text = [
    rec({ ts: '2026-12-26T03:00:00Z' }),
    rec({ ts: '2026-12-27T03:00:00Z', verdict: 'rig-broken' }),
    ...[1, 2, 3, 4, 5].map((i) =>
      rec({ ts: `2026-12-28T0${i}:00:00Z`, verdict: 'regression' }),
    ),
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  assert.deepEqual(t.streak, { verdict: 'regression', count: 5 });
  assert.deepEqual(t.tally, { green: 1, 'rig-broken': 1, regression: 5 });
});

test('streak RESETS at a verdict switch: red-red-green is x1, never x3', () => {
  const text = [
    rec({ ts: '2026-12-28T01:00:00Z', verdict: 'regression' }),
    rec({ ts: '2026-12-28T02:00:00Z', verdict: 'regression' }),
    rec({ ts: '2026-12-28T03:00:00Z', verdict: 'green' }),
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  assert.deepEqual(t.streak, { verdict: 'green', count: 1 });
});

// ---------- per-profile p95 table ----------

test('profiles split; even-count median averages the two middle values; guest column stays null without samples', () => {
  const text = [
    rec({ ts: '2026-12-28T01:00:00Z', profile: 'smoke', p95Write: 10 }),
    rec({ ts: '2026-12-28T02:00:00Z', profile: 'smoke', p95Write: 30 }),
    rec({ ts: '2026-12-28T03:00:00Z', profile: 'smoke', p95Write: 20, p95Guest: 8 }),
    rec({ ts: '2026-12-28T04:00:00Z', profile: 'smoke', p95Write: 40, p95Guest: 4 }),
    rec({ ts: '2026-12-28T05:00:00Z', profile: 'load', p95Write: 60, verdict: 'rig-broken', exitCode: 2 }),
    rec({ ts: '2026-12-28T06:00:00Z', profile: null }), // profile missing -> (none)
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  const smoke = t.profiles.smoke;
  assert.deepEqual(smoke.p95.write, { n: 4, min: 10, median: 25, max: 40 });
  assert.deepEqual(smoke.p95.guest, { n: 2, min: 4, median: 6, max: 8 });
  assert.deepEqual(
    { runs: smoke.runs, green: smoke.green, regression: smoke.regression, rigBroken: smoke.rigBroken },
    { runs: 4, green: 4, regression: 0, rigBroken: 0 },
  );
  assert.deepEqual(t.profiles.load.p95.write, { n: 1, min: 60, median: 60, max: 60 });
  assert.equal(t.profiles['(none)'].runs, 1);
  assert.equal(t.profiles['(none)'].p95.write.n, 1); // p95Write survives null profile
});

test('null p95 samples never enter the stats (n counts real samples only)', () => {
  const text = [
    rec({ ts: '2026-12-28T01:00:00Z', p95Write: null }),
    rec({ ts: '2026-12-28T02:00:00Z', p95Write: 12 }),
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  assert.deepEqual(t.profiles.smoke.p95.write, { n: 1, min: 12, median: 12, max: 12 });
  assert.equal(t.profiles.smoke.runs, 2);
});

// ---------- render ----------

test('render: header + verdict line + one table row per profile; missing guest prints a dash, never 0', () => {
  const text = [
    rec({ ts: '2026-12-28T01:00:00Z' }),
    rec({ ts: '2026-12-28T02:00:00Z', profile: 'load', p95Write: null }),
  ].join('\n');
  const t = computeTrend(parseHistory(text).records, NOW);
  const lines = renderTrend(t);
  assert.equal(lines.length, 5); // history + verdicts + table header + 2 profile rows
  assert.match(lines[0], /history 2 record\(s\)/);
  assert.match(lines[1], /streak green x2/);
  assert.match(lines[2], /^profile\s+runs/);
  assert.match(lines[3], /^smoke\s+1\s+1\/\s*0\/\s*0\s+16\.6\/16\.6\/16\.6 \(n=1\)\s+—\s*$/);
  assert.match(lines[4], /^load\s+1\s+1\/\s*0\/\s*0\s+—\s+—\s*$/);
  assert.doesNotMatch(lines.join(''), /guest.*0 \(n=/);
});

// ---------- CLI contract ----------

test('CLI over a temp history: table on stdout exit 0; --json parses; torn tail still reports the older valid records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pctrend-'));
  try {
    const hist = join(dir, 'h.jsonl');
    writeFileSync(
      hist,
      [rec({ ts: '2026-12-28T01:00:00Z' }), rec({ ts: '2026-12-28T02:00:00Z', verdict: 'regression', p95Write: 90 }), '{"verdict":"torn'].join('\n'),
    );
    const ok = runCli([hist]);
    assert.equal(ok.rc, 0, ok.stderr);
    assert.match(ok.stdout, /streak regression x1/);
    assert.match(ok.stdout, /history 2 record\(s\)/);
    const js = runCli([hist, '--json']);
    assert.equal(js.rc, 0, js.stderr);
    const parsed = JSON.parse(js.stdout);
    assert.equal(parsed.count, 2);
    assert.equal(parsed.torn, 1);
    assert.equal(parsed.profiles.smoke.p95.write.max, 90);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI exits 2 (never a crash, never a fake table) on: missing file, empty file, all-torn file, unresolvable path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pctrend2-'));
  try {
    const missing = join(dir, 'nope.jsonl');
    assert.equal(runCli([missing]).rc, 2);
    const empty = join(dir, 'empty.jsonl');
    writeFileSync(empty, '');
    assert.equal(runCli([empty]).rc, 2);
    const torn = join(dir, 'torn.jsonl');
    writeFileSync(torn, 'x{oops\n{"ts":"bad",');
    assert.equal(runCli([torn]).rc, 2);
    // no HOME, no env knob, no arg -> exit 2 (stderr note, not a stack)
    const unres = runCli([]);
    assert.equal(unres.rc, 2);
    assert.match(unres.stderr, /no history path/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('path precedence: explicit arg beats PERF_CHECK_HISTORY, which beats the HOME default; PERF_CHECK_HISTORY also works alone', () => {
  assert.equal(resolveHistoryPath({}, '/a/b'), '/a/b');
  assert.equal(resolveHistoryPath({ PERF_CHECK_HISTORY: '/env/path' }, ''), '/env/path');
  assert.equal(resolveHistoryPath({ PERF_CHECK_HISTORY: '/env/path' }, '/arg/path'), '/arg/path');
  assert.equal(resolveHistoryPath({ HOME: '/home/u' }, ''), '/home/u/.cache/foodorder/perf-check-history.jsonl');
  assert.equal(resolveHistoryPath({}, ''), '');
  const dir = mkdtempSync(join(tmpdir(), 'pctrend3-'));
  try {
    const hist = join(dir, 'via-env.jsonl');
    writeFileSync(hist, rec({}));
    const viaEnv = runCli(['--json'], { PERF_CHECK_HISTORY: hist });
    assert.equal(viaEnv.rc, 0, viaEnv.stderr);
    assert.equal(JSON.parse(viaEnv.stdout).count, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
