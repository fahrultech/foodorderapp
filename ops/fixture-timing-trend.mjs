#!/usr/bin/env node
// ops/fixture-timing-trend.mjs — fixture-timing TREND PROBE for the
// nightly sentinel (Phase 40 #5, session 266).
//
// e2e/check-fixture-timings.mjs has merged a run-over-run JSONL history
// (fixture-timing-history.jsonl, capped to ~20 prior runs + this run)
// since session 110 — but only the e2e job itself ever read it: a leg
// creeping past the ceiling burned a CI slot and then went silent. This
// probe is the morning echo: it reads that SAME history file, reports the
// slowest legs as % of ceiling (trend TOP = 5 rows), and exits non-zero
// when the NEWEST record measured any leg past its ceiling. alert-scan
// spawns it as its FIFTH side-read and merges `fixture_creep` into the
// page on exit 1 — same contract shape as slow-statements (18) /
// disk-usage (19) / p95-trend (22) / nightly-verdict (36).
//
// Fire model (deliberate):
//   * authority is the NEWEST dated record only — "the last suite run
//     measured a leg past the ceiling". An older violation with a clean
//     newest run has been fixed and the page CLEARS on its own; the
//     historical view rides violationRuns/streakRuns, never the verdict.
//   * staleness NEVER pages here: local suite cadence has legitimate
//     gaps (Sunday rest day, targeted runs), so ageHours is a disclosed
//     column, not a rule. The gate itself still fails the run in real
//     time; this probe only makes the trend visible in the morning.
//   * PATH SEMANTICS mirror the session-245 nightly read: an EXPLICIT
//     ALERT_FIXTURE_HISTORY that is missing/empty/has no real (dated)
//     record IS a dead gate (pages — the operator wired the path); the
//     silent repo default (e2e/fixture-timing-history.jsonl, exactly
//     where the gate writes) with no file means "this host never ran the
//     suite" — unavailable, never pages.
//   * FETCH-* sentinel rows (session 110: valid, empty labels, NO `at`)
//     count as records but can never be the newest — the newest is
//     decided among DATED records only. Torn/garbage lines are skipped
//     and counted, never hidden behind.
//   * Ceilings come from the gate's own knobs so writer and reader can
//     never disagree: FIXTURE_TIMING_CEILING_MS (work legs, default
//     15000) and FIXTURE_TIMING_WAIT_CEILING_MS (.limiter-wait legs,
//     default 90000); a label is a wait leg iff it ends in the gate's
//     '.limiter-wait' suffix. Non-finite/non-positive/garbage falls back
//     to the default (stricter than the gate's NaN-inert compare, on
//     purpose: a pager must never be silenced by a typo'd knob).
//
// Usage:
//   node ops/fixture-timing-trend.mjs [PATH] [--json]
// Exit codes follow the spawn-probe doctrine: 0 ok, 1 alerting (a leg is
// past the ceiling in the newest run, or the CONFIGURED history is dead),
// 2 unavailable (default path never written, file unreadable, no records).
// --json prints exactly one compact machine line (alert-scan parses the
// LAST stdout line); without it a human table prints instead.
'use strict';

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_WORK_CEILING_MS = 15_000;
export const DEFAULT_WAIT_CEILING_MS = 90_000;
export const TOP_N = 5;
const WAIT_SUFFIX = '.limiter-wait';

/**
 * Path precedence: positional arg > ALERT_FIXTURE_HISTORY (the ONLY
 * source that marks the read `configured` — an operator wired it) >
 * the repo-relative default the e2e gate itself writes to.
 */
export function resolveHistoryPath(env, argPath) {
  const explicit = (argPath ?? '').trim();
  if (explicit) return { path: explicit, configured: false };
  const knob = (env.ALERT_FIXTURE_HISTORY ?? '').trim();
  if (knob) return { path: knob, configured: true };
  const here = dirname(fileURLToPath(import.meta.url)); // ops/
  return { path: join(here, '..', 'e2e', 'fixture-timing-history.jsonl'), configured: false };
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ceilingFor = (label, ceilings) =>
  String(label).endsWith(WAIT_SUFFIX) ? ceilings.wait : ceilings.work;

function positiveCeiling(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Split raw JSONL text into VALID records (file order kept) + a torn
 * count. Validity matches the gate's own merge rule (session 110): an
 * object with a plain-object `labels`. `at`/`runId` are kept when
 * present, but an UNDATED record (a FETCH- sentinel) is still valid —
 * it simply can never be the newest (computeTrend decides among DATED
 * records only). Per-label entries keep only finite `max` numbers.
 */
export function parseFixtureRecords(text) {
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
    if (!rec.labels || typeof rec.labels !== 'object' || Array.isArray(rec.labels)) {
      torn += 1;
      continue;
    }
    const labels = {};
    for (const [label, e] of Object.entries(rec.labels)) {
      const max = e && num(e.max);
      if (max === null || max < 0) continue; // garbage entry: label ignored, record stands
      labels[label] = { max, n: num(e.n) };
    }
    const atMs = typeof rec.at === 'string' ? Date.parse(rec.at) : NaN;
    records.push({
      labels,
      at: typeof rec.at === 'string' ? rec.at : null,
      atMs: Number.isFinite(atMs) ? atMs : null,
      runId: typeof rec.runId === 'string' ? rec.runId : null,
    });
  }
  return { records, torn };
}

/**
 * Pure trend math over parsed records. `nowMs` only feeds ageHours
 * (future-clamped to 0, one decimal). Returns null when NO dated record
 * exists (caller maps that to alerting when configured, unavailable
 * otherwise — "the gate never reported a real run").
 */
export function computeTrend(records, opts = {}) {
  const ceilings = {
    work: positiveCeiling(opts.ceiling, DEFAULT_WORK_CEILING_MS),
    wait: positiveCeiling(opts.waitCeiling, DEFAULT_WAIT_CEILING_MS),
  };
  const nowMs = num(opts.nowMs) ?? Date.now();
  const dated = records
    .filter((r) => r.atMs !== null)
    .sort((a, b) => a.atMs - b.atMs || String(a.runId ?? '').localeCompare(String(b.runId ?? '')));
  if (dated.length === 0) return null;
  const newest = dated[dated.length - 1];

  // Per-label aggregates across the whole merged window.
  const agg = new Map();
  for (const r of dated) {
    for (const [label, e] of Object.entries(r.labels)) {
      const a = agg.get(label) || { label, runs: 0, max: -1, recent: [] };
      a.runs += 1;
      if (e.max > a.max) a.max = e.max;
      a.recent.push(e.max);
      agg.set(label, a);
    }
  }
  const violatedIn = (r) =>
    Object.entries(r.labels)
      .filter(([label, e]) => e.max > ceilingFor(label, ceilings))
      .map(([label]) => label);
  const violationRuns = dated.filter((r) => violatedIn(r).length > 0).length;
  let streakRuns = 0;
  for (let i = dated.length - 1; i >= 0; i -= 1) {
    if (violatedIn(dated[i]).length === 0) break;
    streakRuns += 1;
  }
  const pctOf = (ms, ceiling) => Math.round((ms / ceiling) * 100);
  const top = [...agg.values()]
    .map((a) => {
      const ceiling = ceilingFor(a.label, ceilings);
      return {
        label: a.label,
        maxMs: a.max,
        ceiling,
        pct: pctOf(a.max, ceiling),
        runs: a.runs,
        lastMax: a.recent[a.recent.length - 1],
        exceeded: a.max > ceiling,
      };
    })
    .sort((x, y) => y.pct - x.pct || y.maxMs - x.maxMs || x.label.localeCompare(y.label))
    .slice(0, TOP_N);
  const violated = violatedIn(newest);
  const ageHours = Math.max(0, Math.round(((nowMs - newest.atMs) / 3_600_000) * 10) / 10);
  return {
    status: violated.length > 0 ? 'alerting' : 'ok',
    records: records.length,
    datedRecords: dated.length,
    ceilings: { work: ceilings.work, wait: ceilings.wait },
    newestRunId: newest.runId,
    newestAt: newest.at,
    ageHours,
    violated,
    violationRuns,
    streakRuns,
    top,
  };
}

/** Human table (the perf-check-trend viewer shape: aggregate + history). */
export function renderTable(trend) {
  const lines = [
    `fixture-timing trend: ${trend.datedRecords} dated run(s) of ${trend.records} record(s) ` +
      `— newest ${trend.newestRunId ?? '(unknown run)'} at ${trend.newestAt ?? '—'} ` +
      `(age ${trend.ageHours}h)`,
    `ceilings: work ${trend.ceilings.work}ms · limiter-wait ${trend.ceilings.wait}ms ` +
      `— fire condition: a leg past its ceiling in the NEWEST run ` +
      `(violation runs ${trend.violationRuns}, trailing streak ${trend.streakRuns})`,
  ];
  if (trend.top.length === 0) lines.push('  (no per-label rows in the merged window)');
  for (const t of trend.top) {
    const flag = t.exceeded ? 'OVER' : t.pct >= 60 ? 'near' : 'ok  ';
    lines.push(
      `  ${flag} ${String(t.maxMs).padStart(6)}ms ${String(t.pct).padStart(4)}% ` +
        `(ceiling ${t.ceiling}, ${t.runs} run(s))  ${t.label}`,
    );
  }
  if (trend.violated.length > 0) {
    lines.push(`VIOLATION in the newest run: ${trend.violated.join(', ')}`);
  }
  return lines;
}

/**
 * Read + decide in one call (never throws; every failure class lands on
 * a verdict). `configured` semantics are documented in the header.
 */
export function probeHistory(env, opts = {}) {
  const { path, configured } = resolveHistoryPath(env, opts.argPath);
  const dead = (error) =>
    configured ? { status: 'alerting', error } : { status: 'unavailable', error };
  if (!path) return dead('no history path resolvable');
  let raw;
  try {
    raw = existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch (err) {
    return dead(`history unreadable at ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw.trim()) {
    return configured
      ? dead(`configured fixture history is empty or absent: ${path} — the gate never reported`)
      : dead(`no fixture-timing history at ${path} — this host never ran the suite`);
  }
  const { records, torn } = parseFixtureRecords(raw);
  if (records.length === 0) {
    return dead(`no valid fixture-history record in ${path} (torn=${torn})`);
  }
  const trend = computeTrend(records, {
    ceiling: env.FIXTURE_TIMING_CEILING_MS,
    waitCeiling: env.FIXTURE_TIMING_WAIT_CEILING_MS,
    nowMs: opts.nowMs,
  });
  if (!trend) {
    return configured
      ? dead(`fixture history holds only undated sentinel rows — no real suite run in ${path}`)
      : { status: 'unavailable', records: records.length, torn, error: 'only FETCH sentinels here — no dated suite record' };
  }
  return { ...trend, torn, path };
}

// ---- CLI ----
const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const argPath = args.find((a) => !a.startsWith('--'));
  const verdict = probeHistory(process.env, { argPath });
  if (verdict.status === 'unavailable') {
    process.stderr.write(`fixture-timing trend: ${verdict.error}\n`);
    if (json) process.stdout.write(JSON.stringify(verdict) + '\n');
    process.exitCode = 2;
  } else if (json) {
    process.stdout.write(JSON.stringify(verdict) + '\n');
    process.exitCode = verdict.status === 'alerting' ? 1 : 0;
  } else {
    if (verdict.error) {
      process.stdout.write(`fixture-timing trend: ${verdict.error}\n`);
    } else {
      process.stdout.write(renderTable(verdict).join('\n') + '\n');
      if (verdict.torn) process.stderr.write(`fixture-timing trend: skipped ${verdict.torn} torn line(s) in ${verdict.path}\n`);
    }
    process.exitCode = verdict.status === 'alerting' ? 1 : 0;
  }
}
