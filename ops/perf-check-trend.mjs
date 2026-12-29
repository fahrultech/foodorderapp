#!/usr/bin/env node
// ops/perf-check-trend.mjs — nightly-trend VIEWER over the perf-check
// verdict history (Phase 37 #2, session 248).
//
// Session 245 made `ops/perf-check.sh` APPEND one compact JSONL record per
// run and made `alert-scan.ts` read only the NEWEST valid record (the
// dead-nightly sentinel). Nothing ever read the file BACK as a series, so
// "has the nightly been slowly degrading?" was still archaeology. This
// reader turns the history into two answers on every perf-check finish()
// (the shell prints its stdout through the `perf-check: trend: ` prefix):
//
//   - verdict streak + tally over the whole retained window (<= 20 lines),
//   - a per-profile p95 min/median/max table per arm (write/guest),
//     the fixture-timing-summary shape: aggregate stats + recent history,
//     never a single-point verdict.
//
// Honesty rules this reader is built to, each with a node:test arm in
// ops/perf-check-trend.test.mjs:
//   * Torn/garbage lines are SKIPPED, never hidden behind — same tolerance
//     the session-245 sentinel and session-110 fixture history learned.
//   * Future stamps are counted (`future=N`) and the age is clamped to 0 —
//     a skewed clock must never make a run look "0.5h newer" or negative.
//   * Old-shape records (pre-248, no p95 fields) stay VALID for streak/tally
//     and contribute to nothing in the p95 columns (n counts real samples
//     only — the column says exactly how many samples back the min/med/max).
//   * Absent p95 samples print as a bare dash, never 0 — a missing number
//     must not read as "fast".
//   * The viewer NEVER gates: it reports. Verdict authority stays with
//     perf-check.sh (0/1/2) and alert-scan. Exit codes here describe only
//     whether a trend COULD be computed: 0 table printed, 2 no history.
//
// Usage:
//   node ops/perf-check-trend.mjs [PATH] [--json]
// Path precedence mirrors the writer: explicit arg > PERF_CHECK_HISTORY >
// $HOME/.cache/foodorder/perf-check-history.jsonl; with none resolvable it
// exits 2 (an unconfigured host simply has no history).
'use strict';

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Same derivation as ops/perf-check.sh (HISTORY_FILE) and alert-scan's
 *  default path — the three must agree or the viewer reads a different
 *  file than the writer wrote. */
export function resolveHistoryPath(env, argPath) {
  const explicit = (argPath ?? '').trim();
  if (explicit) return explicit;
  const knob = (env.PERF_CHECK_HISTORY ?? '').trim();
  if (knob) return knob;
  const home = (env.HOME ?? '').trim();
  if (!home) return '';
  return join(home, '.cache', 'foodorder', 'perf-check-history.jsonl');
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v) => (typeof v === 'string' ? v : null);

/**
 * Split raw JSONL text into VALID records (file order = oldest first) and
 * a torn count. A record is valid iff it parses to an object whose `ts` is
 * a parseable date string AND whose `verdict` is a string. Everything else
 * (broken JSON, scalars, missing fields) counts as torn — deliberately the
 * same validity definition the session-245 sentinel applies, so the viewer
 * and the pager can never disagree about which lines count.
 */
export function parseHistory(text) {
  const records = [];
  let torn = 0;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      torn += 1;
      continue;
    }
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
      torn += 1;
      continue;
    }
    const ts = str(rec.ts);
    const tsMs = ts === null ? Number.NaN : Date.parse(ts);
    const verdict = str(rec.verdict);
    if (ts === null || verdict === null || !Number.isFinite(tsMs)) {
      torn += 1;
      continue;
    }
    records.push({
      ts,
      tsMs,
      verdict,
      exitCode: num(rec.exitCode),
      arms: str(rec.arms),
      profile: str(rec.profile),
      p95Write: num(rec.p95Write),
      p95Guest: num(rec.p95Guest),
    });
  }
  return { records, torn };
}

/** Even counts average the two middle values (no hidden convention: the
 *  test pins both parities). null when no samples. */
function stats(values) {
  const v = values.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return { n: v.length, min: v[0], median, max: v[v.length - 1] };
}

/**
 * Pure aggregation over parseHistory().records. `nowMs` is injectable so
 * the future-stamp and age arms are deterministic.
 */
export function computeTrend(records, nowMs) {
  if (!records.length) return null;
  // Trailing run of the NEWEST verdict; older same-verdict runs separated
  // by any switch do NOT join it (the test pins the reset).
  const streak = { verdict: records[records.length - 1].verdict, count: 1 };
  for (let i = records.length - 2; i >= 0 && records[i].verdict === streak.verdict; i -= 1) {
    streak.count += 1;
  }
  const tally = {};
  let future = 0;
  const profiles = {};
  for (const r of records) {
    tally[r.verdict] = (tally[r.verdict] ?? 0) + 1;
    if (r.tsMs > nowMs) future += 1;
    const key = r.profile ?? '(none)';
    const p = (profiles[key] ??= {
      runs: 0,
      green: 0,
      regression: 0,
      rigBroken: 0,
      writeSamples: [],
      guestSamples: [],
    });
    p.runs += 1;
    if (r.verdict === 'green') p.green += 1;
    else if (r.verdict === 'regression') p.regression += 1;
    else if (r.verdict === 'rig-broken') p.rigBroken += 1;
    if (r.p95Write !== null) p.writeSamples.push(r.p95Write);
    if (r.p95Guest !== null) p.guestSamples.push(r.p95Guest);
  }
  const newest = records[records.length - 1];
  for (const p of Object.values(profiles)) {
    p.p95 = { write: stats(p.writeSamples), guest: stats(p.guestSamples) };
    delete p.writeSamples;
    delete p.guestSamples;
  }
  return {
    count: records.length,
    firstTs: records[0].ts,
    lastTs: newest.ts,
    // Same clamp + one-decimal rounding as the session-245 sentinel: age is
    // never negative, and a skewed clock still reports ageHours 0.
    ageHours: Math.max(0, Math.round(((nowMs - newest.tsMs) / 3_600_000) * 10) / 10),
    future,
    streak,
    tally,
    profiles,
  };
}

const fmtMs = (x) => (x === null || x === undefined ? '' : x.toFixed(1).replace(/\.0$/, ''));

function statsCell(s) {
  if (!s) return '  —';
  return ` ${fmtMs(s.min)}/${fmtMs(s.median)}/${fmtMs(s.max)} (n=${s.n})`;
}

/** Human table — array of plain-text lines; the shell caller prefixes
 *  each with `perf-check: trend: `. fixture-timing-summary shape: one
 *  header line, one verdict line, then an aligned per-profile table. */
export function renderTrend(trend) {
  if (!trend) return [];
  const lines = [];
  lines.push(
    `history ${trend.count} record(s) ${trend.firstTs} .. ${trend.lastTs} ` +
      `(newest ${trend.ageHours}h ago, future-stamped ${trend.future})`,
  );
  const tally = Object.entries(trend.tally)
    .map(([v, n]) => `${v}=${n}`)
    .sort()
    .join(' ');
  lines.push(`verdicts ${tally} | streak ${trend.streak.verdict} x${trend.streak.count}`);
  lines.push(
    'profile        runs  green/reg/broken   write p95 min/med/max      guest p95 min/med/max',
  );
  for (const [name, p] of Object.entries(trend.profiles)) {
    lines.push(
      `${name.padEnd(14)} ${String(p.runs).padStart(4)}  ` +
        `${String(p.green).padStart(5)}/${String(p.regression).padStart(2)}/${String(p.rigBroken).padStart(6)}   ` +
        `${statsCell(p.p95.write).padEnd(24)}` +
        `${statsCell(p.p95.guest)}`,
    );
  }
  return lines;
}

// ---- CLI ----
if (process.argv[1] && process.argv[1].endsWith('perf-check-trend.mjs')) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const pathArg = args.find((a) => !a.startsWith('--'));
  const path = resolveHistoryPath(process.env, pathArg);
  const bail = (msg) => {
    process.stderr.write(`trend: ${msg}\n`);
    process.exit(2);
  };
  if (!path) bail('no history path (arg/PERF_CHECK_HISTORY/HOME all unset)');
  if (!existsSync(path)) bail(`no history file at ${path}`);
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (err) {
    bail(`history unreadable at ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const { records, torn } = parseHistory(raw);
  const trend = computeTrend(records, Date.now());
  if (!trend) bail(`no valid records in ${path} (torn=${torn})`);
  if (json) {
    process.stdout.write(JSON.stringify({ ...trend, torn, path }) + '\n');
  } else {
    process.stdout.write(renderTrend(trend).join('\n') + '\n');
    if (torn) process.stderr.write(`trend: skipped ${torn} torn line(s) in ${path}\n`);
  }
}
