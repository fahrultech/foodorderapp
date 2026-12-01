#!/usr/bin/env node
/**
 * Disk-floor PROBE (Phase 19 Ops, session 158).
 *
 * The retention policy (docs/LOGGING.md) caps the PG16 cluster log, the
 * slow-statement sampling it carries, and the app journal by SIZE — but a
 * policy is a promise, not a proof: disk still fills from installs, dumps,
 * and logs nobody rotated. This probe is the backstop: it measures free
 * space and used-percent on the filesystems BEHIND configured paths and
 * goes ALERTING when either bound is crossed:
 *
 *   - usedPct STRICTLY above DISK_USED_PCT_MAX  (default 85), or
 *   - free MiB STRICTLY below DISK_FREE_MB_MIN  (default 512)
 *
 * Same strict-comparison + tightened-0 doctrine as the ALERT_* ceilings
 * (0 is legal on both knobs to prove the chain; garbage/negative/blank
 * fall back to the defaults — a typo must never silently disarm the
 * detector or make it page constantly).
 *
 * The numbers are the POSIX statvfs pair: free = f_bavail (what an
 * unprivileged writer actually gets, reserved blocks excluded), used =
 * f_blocks - f_bfree, capacity = used + free — matching `df -P` so a
 * human re-checking with df reads the SAME percentages.
 *
 * Consumers:
 *   - humans:  node ops/disk-usage.mjs              (table, exit code)
 *   - the poller: alert-scan spawns `--json` and merges `disk_usage`
 *     into firingRules on alerting; an UNAVAILABLE read (no configured
 *     path observable) never changes the scan exit code — the
 *     slow-statements side-read doctrine (session 153): a silent
 *     detector must be spotted, not felt.
 *
 * Exit codes mirror the ops vocabulary:
 *   0 = ok (every path measured, none crossed)
 *   1 = alerting (at least one path crossed a bound)
 *   2 = unavailable (NO path could be measured: missing dirs, EACCES,
 *       unparseable knobs are impossible by policy) — report says why.
 *
 * Stdlib only, NO side effects on import (unit-tested via
 * ops/disk-usage.test.mjs with injected statfs/exists stubs — the selftest
 * NEVER touches the real disk, so CI runs it in a clean env).
 *
 * Env knobs (CLI flags win):
 *   DISK_USAGE_PATHS   comma-separated paths (default
 *                      /var/log/postgresql,/var/lib/postgresql — the PG log
 *                      dir and the data dir; add the backups dir when the
 *                      dump target moves off the root fs)
 *   DISK_USED_PCT_MAX  used-percent ceiling      (default 85)
 *   DISK_FREE_MB_MIN   absolute free floor, MiB  (default 512)
 *
 * Usage:
 *   node ops/disk-usage.mjs
 *   node ops/disk-usage.mjs --json
 *   node ops/disk-usage.mjs --paths=/mnt/data,/backups --free-mb-min=2048
 */

import { statfsSync, existsSync } from 'node:fs';

export const DEFAULTS = {
  paths: ['/var/log/postgresql', '/var/lib/postgresql'],
  usedPctMax: 85,
  freeMbMin: 512,
};

const MiB = 1024 * 1024;
const round1 = (n) => Math.round(n * 10) / 10;

/** Knob parsing per the ALERT_* ceiling policy: unset/blank/garbage/
 *  below-floor falls back; `0` IS legal on both (chain-proof arms). */
export function numberKnob(raw, fallback, floor) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < floor) return fallback;
  return n;
}

/** CLI --flag=value beats env beats default; junk flags fall back like env. */
export function resolveProbeConfig(
  env = {},
  argv = [],
) {
  const flag = (name) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`));
    return hit ? hit.slice(name.length + 3) : undefined;
  };
  const rawPaths = (flag('paths') ?? env.DISK_USAGE_PATHS ?? '').trim();
  const parsed = rawPaths
    ? rawPaths
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p !== '')
    : [];
  // An empty-or-all-blank list falls back to the defaults — a typo'd knob
  // must never silently turn the detector into a no-op.
  const paths = parsed.length ? parsed : [...DEFAULTS.paths];
  return {
    paths,
    usedPctMax: numberKnob(flag('used-pct-max') ?? env.DISK_USED_PCT_MAX, DEFAULTS.usedPctMax, 0),
    freeMbMin: numberKnob(flag('free-mb-min') ?? env.DISK_FREE_MB_MIN, DEFAULTS.freeMbMin, 0),
    json: argv.includes('--json'),
  };
}

/**
 * One path's statvfs facts. Returns a row with status 'ok'|'alerting' and
 * numbers, or status 'missing'/'error' with no numbers (never a fabricated
 * zero — a path that cannot be measured is an honest gap, matching the
 * storeError doctrine of the DB-backed alert rules).
 */
export function measurePath(path, cfg, { statfs = statfsSync, exists = existsSync } = {}) {
  if (!exists(path)) {
    return { path, status: 'missing', error: 'path does not exist', reasons: [] };
  }
  let s;
  try {
    s = statfs(path, { bigint: true });
  } catch (err) {
    return {
      path,
      status: 'error',
      error: `statfs failed: ${err && err.code ? err.code : String(err)}`,
      reasons: [],
    };
  }
  const usedMb = Number((s.blocks - s.bfree) * s.bsize) / MiB;
  const freeMb = Number(s.bavail * s.bsize) / MiB;
  const capacityMb = usedMb + freeMb;
  const usedPct = capacityMb > 0 ? (usedMb / capacityMb) * 100 : null;
  const reasons = [];
  if (usedPct !== null && usedPct > cfg.usedPctMax) {
    reasons.push(`used ${round1(usedPct)}% exceeds the ${cfg.usedPctMax}% ceiling`);
  }
  if (freeMb < cfg.freeMbMin) {
    reasons.push(`free ${round1(freeMb)} MiB is below the ${cfg.freeMbMin} MiB floor`);
  }
  return {
    path,
    status: reasons.length ? 'alerting' : 'ok',
    usedPct: usedPct === null ? null : round1(usedPct),
    freeMb: round1(freeMb),
    capacityMb: round1(capacityMb),
    reasons,
  };
}

/** Fold per-path rows into the report: only MEASURED rows vote. Zero
 *  measured rows (all missing/error) is an honest 'unavailable'. */
export function summarize(rows, cfg) {
  const measured = rows.filter((r) => r.status === 'ok' || r.status === 'alerting');
  const firing = measured.filter((r) => r.status === 'alerting');
  const status = measured.length === 0 ? 'unavailable' : firing.length > 0 ? 'alerting' : 'ok';
  const errors = rows
    .filter((r) => r.status === 'missing' || r.status === 'error')
    .map((r) => `${r.path}: ${r.error}`);
  return {
    status,
    ...(status === 'unavailable'
      ? { error: `no configured path measurable (${errors.join('; ') || 'no paths configured'})` }
      : errors.length
        ? { unreadable: errors }
        : {}),
    thresholds: { usedPctMax: cfg.usedPctMax, freeMbMin: cfg.freeMbMin },
    paths: measured.map((r) => r.path),
    mounts: rows,
    worstUsedPct: measured.length ? Math.max(...measured.map((r) => r.usedPct ?? 0)) : null,
    minFreeMb: measured.length ? Math.min(...measured.map((r) => r.freeMb ?? Infinity)) : null,
    firingPaths: firing.map((r) => r.path),
  };
}

export function buildReport(env, argv, deps) {
  const cfg = resolveProbeConfig(env, argv);
  return { cfg, report: summarize(cfg.paths.map((p) => measurePath(p, cfg, deps)), cfg) };
}

function humanLine(r) {
  const nums =
    r.freeMb === undefined
      ? r.error
      : `used ${r.usedPct}% · free ${r.freeMb} MiB (cap ${r.capacityMb} MiB)`;
  const why = r.reasons && r.reasons.length ? ` — ${r.reasons.join('; ')}` : '';
  return `disk-usage ${r.status.toUpperCase().padEnd(11)} ${r.path}: ${nums}${why}`;
}

export function humanReport(report) {
  const lines = report.mounts.map(humanLine);
  lines.push(
    `disk-usage VERDICT ${report.status.toUpperCase()} (ceiling ${report.thresholds.usedPctMax}% used, floor ${report.thresholds.freeMbMin} MiB free)`,
  );
  return lines.join('\n');
}

/* c8 ignore start — CLI entry only */
if (process.argv[1] && process.argv[1].endsWith('disk-usage.mjs')) {
  const { cfg, report } = buildReport(process.env, process.argv.slice(2));
  if (cfg.json) {
    // One machine line: paths + numbers only, NEVER anything secret.
    console.log(JSON.stringify(report));
  } else {
    console.log(humanReport(report));
  }
  process.exitCode = report.status === 'alerting' ? 1 : report.status === 'unavailable' ? 2 : 0;
}
/* c8 ignore stop */
