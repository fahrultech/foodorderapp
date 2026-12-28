#!/usr/bin/env node
/**
 * Web-log CRAWL SENTINEL scan (Phase 36 Ops, session 242).
 *
 * The web process logs crawl-integrity facts to stdout that nobody reads
 * between deploys (lib/sitemap-snapshot.ts, extracted from app/sitemap.ts in
 * session 243; the walk/TTL logic is sessions 237/241):
 *
 *   SITEMAP_LIST_TRUNCATED    - the feed clipped at MAX_PAGES x PAGE_LIMIT
 *                               (2000 restaurants): silent SEO loss above the
 *                               ceiling, exactly ONE line means it happened
 *                               -> CRITICAL rule (count >= truncatedMin,
 *                               default min 1).
 *   SITEMAP_SNAPSHOT_SERVED   - the sitemap answered from the last-good
 *                               snapshot because the API list failed. Rare
 *                               is fine (a blip); a STORM means the outage
 *                               is persisting and the snapshot is MASKING
 *                               it -> WARNING rule (count > stormMin).
 *   SITEMAP_SNAPSHOT_STORED   - one walk actually fetched + stored
 *                               (informational: the session-241 amortization
 *                               witness, never alerts).
 *   "sitemap restaurant list unavailable" - outage with NO snapshot to
 *                               serve: static-only sitemap (informational
 *                               count here; the k6 gate + perf docs own it).
 *
 * Exit codes mirror ops/alert-scan.sh doctrine:
 *   0 = ok            1 = ALERTING (a rule fired)
 *   2 = scan broken   (source unreadable / produced no lines — a dead smoke
 *                       detector never reports a quiet gate, session 115)
 *
 * Sources (window WEB_LOG_SINCE_MIN, default 1440 = "same day"):
 *   - a FILE PATH (WEB_LOG_PATH or --log): the last WEB_LOG_TAIL_MB (default
 *     8) bytes. `next start` writes BARE lines (no timestamps): the bounded
 *     tail IS the window (windowEnforced=false in the report — honest about
 *     it, the tail bound is operator-configured).
 *   - docker logs (compose shape): --docker NAME / WEB_LOG_CONTAINER, else
 *     `docker compose ps -q web` against WEB_LOG_COMPOSE_FILE. The leg runs
 *     `docker logs -t --since <min>m --tail <lines>` so lines carry
 *     RFC3339 stamps and the window is enforced server-side AND re-checked
 *     here (mixed streams: marker lines WITHOUT a stamp on an otherwise
 *     timestamped stream are SKIPPED and counted, never laundered into ok).
 *
 * Stdlib only, NO side effects on import (unit-tested via
 * ops/web-log-scan.test.mjs, incl. a source-drift guard: the marker tokens
 * below must still EXIST in apps/web/lib/sitemap-snapshot.ts — a renamed log
 * line fails the selftest, not the nightly). No credentials anywhere: this scan
 * reads LOGS, never the database or the API.
 *
 * Usage:
 *   node ops/web-log-scan.mjs --log /var/log/foodorder-web.log
 *   WEB_LOG_PATH=/var/log/foodorder-web.log ops/web-log-scan.sh
 *   ops/web-log-scan.sh --json          # docker/compose source, one line
 *
 * Env knobs (CLI flags win):
 *   WEB_LOG_PATH            file to scan (blank/unset -> docker leg)
 *   WEB_LOG_CONTAINER       docker container name (else compose ps -q web)
 *   WEB_LOG_COMPOSE_FILE    compose file for the ps fallback
 *                           (default: repo docker-compose.yml)
 *   WEB_LOG_SINCE_MIN       window in minutes (default 1440; 0 = whole tail)
 *   WEB_LOG_TAIL_MB         file tail cap (default 8) AND docker maxBuffer
 *   WEB_LOG_DOCKER_TAIL     docker --tail line bound (default 20000)
 *   WEB_LOG_TRUNCATED_MIN   >= N truncated lines fires (default 1, floor 1)
 *   WEB_LOG_SERVED_STORM_MIN  > N served-fallback lines fires (default 5)
 */

import { existsSync, openSync, readSync, fstatSync, closeSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = {
  sinceMin: 1440,
  tailMb: 8,
  dockerTail: 20000,
  truncatedMin: 1,
  stormMin: 5,
};

/** Marker tokens, byte-identical to apps/web/lib/sitemap-snapshot.ts console lines. */
export const MARKER_TOKENS = {
  truncated: 'SITEMAP_LIST_TRUNCATED',
  served: 'SITEMAP_SNAPSHOT_SERVED',
  stored: 'SITEMAP_SNAPSHOT_STORED',
  unavailable: 'sitemap restaurant list unavailable',
};

/**
 * Leading timestamp of a docker logs -t / journald-redirect / PG-style line.
 * Group 1 = the parsable instant (ISO with optional fractional + zone).
 */
export const TS_PREFIX_RE =
  /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/;

/** Best-effort detail capture from a matched marker line (never required). */
function detailOf(kind, rest) {
  const entries = /entries=(\d+)/.exec(rest);
  if (!entries) return { kind };
  const d = { kind, entries: Number(entries[1]) };
  const total = /of total=(\d+)/.exec(rest);
  if (total) d.total = Number(total[1]);
  const stale = /stale_sec=(\d+)/.exec(rest);
  if (stale) d.staleSec = Number(stale[1]);
  return d;
}

/**
 * Sequential parse of a web log tail. Returns
 * { lines, contentLines, timestampedLines, events: [{kind, tsMs|null, detail}] }.
 * `contentLines` counts NON-BLANK lines — the caller's dead-source gate
 * needs it: a whitespace-only log must exit 2, never report a green scan
 * (session 115 dead-gate doctrine).
 * Does NOT apply the window (caller does, so fixtures stay boring).
 */
export function parseWebLog(text) {
  const lines = text.split('\n');
  const events = [];
  let timestampedLines = 0;
  let contentLines = 0;
  for (const raw of lines) {
    if (raw.length === 0) continue;
    contentLines += 1;
    const tm = TS_PREFIX_RE.exec(raw);
    const tsMs = tm ? Date.parse(tm[1].replace(' ', 'T').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : null;
    if (tsMs !== null && Number.isFinite(tsMs)) timestampedLines += 1;
    const stamp = Number.isFinite(tsMs) ? tsMs : null;
    // Order matters only for disjointness; the tokens never co-occur.
    for (const [kind, token] of Object.entries(MARKER_TOKENS)) {
      const at = raw.indexOf(token);
      if (at === -1) continue;
      events.push({ kind, tsMs: stamp, detail: detailOf(kind, raw.slice(at)) });
      break;
    }
  }
  return { lines: lines.length, contentLines, timestampedLines, events };
}

/**
 * Apply the recency window. A stream with NO timestamps anywhere cannot
 * be windowed by clock: the bounded tail IS the window (windowEnforced
 * false). A timestamped stream SKIPS un-stamped marker lines (counted in
 * skippedUntimestamped — dead-grep never silently shrinks a count).
 */
export function windowEvents(parsed, { nowMs, sinceMin }) {
  if (parsed.timestampedLines === 0 || !(sinceMin > 0)) {
    return { inWindow: parsed.events, windowEnforced: false, skippedUntimestamped: 0 };
  }
  const cutoff = nowMs - sinceMin * 60_000;
  const inWindow = [];
  let skippedUntimestamped = 0;
  for (const e of parsed.events) {
    if (e.tsMs === null) {
      skippedUntimestamped += 1;
      continue;
    }
    if (e.tsMs >= cutoff) inWindow.push(e);
  }
  return { inWindow, windowEnforced: true, skippedUntimestamped };
}

/** In-window counts per marker kind (+ last-seen detail per kind). */
export function summarizeEvents(inWindow) {
  const counts = { truncated: 0, served: 0, stored: 0, unavailable: 0 };
  const latest = {};
  for (const e of inWindow) {
    counts[e.kind] += 1;
    if (e.tsMs === null || !latest[e.kind] || e.tsMs >= latest[e.kind].tsMs) {
      latest[e.kind] = { tsMs: e.tsMs, detail: e.detail };
    }
  }
  return { counts, latest };
}

/**
 * Pure rule evaluation (alert-scan vocabulary): returns
 * { rules: [{name, severity, fired, ...}], status: 'ok' | 'alerting' }.
 *   sitemap_list_truncated          CRITICAL  count >= truncatedMin (floor 1)
 *   sitemap_snapshot_served_storm   WARNING   count > stormMin
 */
export function evaluateRules(counts, { truncatedMin = DEFAULTS.truncatedMin, stormMin = DEFAULTS.stormMin } = {}) {
  const rules = [
    {
      name: 'sitemap_list_truncated',
      severity: 'critical',
      count: counts.truncated,
      atLeast: truncatedMin,
      fired: counts.truncated >= truncatedMin,
      meaning:
        'the sitemap feed clipped at MAX_PAGES x PAGE_LIMIT — restaurants above the 2000-row ceiling are invisible to crawlers',
    },
    {
      name: 'sitemap_snapshot_served_storm',
      severity: 'warning',
      count: counts.served,
      greaterThan: stormMin,
      fired: counts.served > stormMin,
      meaning:
        'the sitemap repeatedly answered from the last-good snapshot — the restaurant API list path is failing and the snapshot is masking it',
    },
  ];
  return { rules, status: rules.some((r) => r.fired) ? 'alerting' : 'ok' };
}

/** Full report object from parse pieces (pure, unit-testable). */
export function buildReport({ source, scanned, window, counts, latest, thresholds, rules, status, tailTruncated }) {
  return {
    generatedAt: new Date().toISOString(),
    source,
    window,
    scanned: { ...scanned, tailTruncated: tailTruncated === true },
    counts,
    latest: Object.fromEntries(
      Object.entries(latest).map(([k, v]) => [k, { at: v.tsMs === null ? null : new Date(v.tsMs).toISOString(), ...v.detail }]),
    ),
    thresholds,
    rules,
    status,
  };
}

function numKnob(raw, fallback, floor) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < (floor ?? 0)) return fallback;
  return Math.floor(n);
}

export function resolveConfig(env, argv) {
  const flag = (name) => {
    const inline = argv.find((a) => a.startsWith(`--${name}=`));
    if (inline) return inline.slice(name.length + 3);
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const pathFlag = flag('log');
  const dockerFlag = flag('docker');
  const sinceRaw = flag('since-min') ?? env.WEB_LOG_SINCE_MIN;
  const path = (pathFlag ?? String(env.WEB_LOG_PATH ?? '')).trim();
  return {
    source: dockerFlag !== undefined ? 'docker' : path ? 'path' : 'docker',
    logFile: path || null,
    container: dockerFlag || String(env.WEB_LOG_CONTAINER ?? '').trim() || null,
    composeFile:
      flag('compose') || String(env.WEB_LOG_COMPOSE_FILE ?? '').trim() || null,
    sinceMin: numKnob(sinceRaw, DEFAULTS.sinceMin, 0),
    tailMb: numKnob(flag('tail-mb') ?? env.WEB_LOG_TAIL_MB, DEFAULTS.tailMb, 1),
    dockerTail: numKnob(flag('docker-tail') ?? env.WEB_LOG_DOCKER_TAIL, DEFAULTS.dockerTail, 1),
    truncatedMin: Math.max(1, numKnob(flag('truncated-min') ?? env.WEB_LOG_TRUNCATED_MIN, DEFAULTS.truncatedMin, 0)),
    stormMin: numKnob(flag('storm-min') ?? env.WEB_LOG_SERVED_STORM_MIN, DEFAULTS.stormMin, 0),
    json: argv.includes('--json'),
    nowMs: Number(flag('now') ?? NaN) || Date.now(),
  };
}

/** Tail-bounded read (same shape as ops/slow-statements.mjs). */
export function readTail(path, maxBytes) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    let off = 0;
    while (off < buf.length) {
      const n = readSync(fd, buf, off, buf.length - off, start + off);
      if (n <= 0) break;
      off += n;
    }
    const text = buf.subarray(0, off).toString('utf8');
    if (start > 0) {
      const first = text.indexOf('\n');
      return { text: first === -1 ? '' : text.slice(first + 1), truncatedAt: start };
    }
    return { text, truncatedAt: 0 };
  } finally {
    closeSync(fd);
  }
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function dockerContainerId(cfg, deps) {
  if (cfg.container) return cfg.container;
  const composeFile = cfg.composeFile || resolve(REPO_ROOT, 'docker-compose.yml');
  try {
    const out = deps.exec('docker', ['compose', '-f', composeFile, 'ps', '-q', 'web'], {
      encoding: 'utf8',
    });
    const id = String(out || '').trim().split('\n')[0];
    return id || null;
  } catch {
    return null;
  }
}

const defaultDeps = {
  exec(cmd, args, opts) {
    return execFileSync(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  },
};

function emit(cfg, payload, failReason) {
  if (failReason) {
    const fail = { generatedAt: new Date().toISOString(), status: 'unavailable', error: failReason };
    if (cfg.json) console.log(JSON.stringify(fail));
    else console.error(`web-log-scan: ${failReason}`);
    return 2;
  }
  if (cfg.json) console.log(JSON.stringify(payload));
  else {
    const out = [];
    out.push(`web-log-scan report @ ${payload.generatedAt}`);
    out.push(
      `source=${payload.source.kind}:${payload.source.ref} lines=${payload.scanned.lines} ` +
        `window=${payload.window.sinceMin || 'full'}min enforced=${payload.window.windowEnforced ? 'yes' : 'no (bare web log — bounded tail IS the window)'}`,
    );
    out.push(
      `counts truncated=${payload.counts.truncated} served=${payload.counts.served} ` +
        `stored=${payload.counts.stored} unavailable=${payload.counts.unavailable}`,
    );
    if (payload.window.skippedUntimestamped > 0) {
      out.push(`note: ${payload.window.skippedUntimestamped} marker line(s) WITHOUT a timestamp were skipped (mixed stream)`);
    }
    if (payload.scanned.tailTruncated) out.push('note: tail cap hit — older lines were NOT scanned');
    for (const r of payload.rules) {
      const cond = r.severity === 'critical' ? `>= ${r.atLeast}` : `> ${r.greaterThan}`;
      out.push(`  ${r.fired ? 'ALERT' : 'ok   '} [${r.severity}] ${r.name}: ${r.count} (fires ${cond})`);
    }
    for (const r of payload.rules.filter((x) => x.fired)) out.push(`  why: ${r.name} — ${r.meaning}`);
    console.log(out.join('\n'));
  }
  return payload.status === 'alerting' ? 1 : 0;
}

function run(env, argv, deps) {
  const cfg = resolveConfig(env, argv);
  let source;
  let text;
  let tailTruncated = false;
  if (cfg.source === 'path') {
    source = { kind: 'file', ref: cfg.logFile };
    if (!cfg.logFile) return { exit: 2, reason: 'no log path: set WEB_LOG_PATH or pass --log' };
    if (!existsSync(cfg.logFile) || !statSync(cfg.logFile).isFile()) {
      return { exit: 2, reason: `log file not readable: ${cfg.logFile}` };
    }
    try {
      const t = readTail(cfg.logFile, cfg.tailMb * 1024 * 1024);
      text = t.text;
      tailTruncated = t.truncatedAt > 0;
    } catch (err) {
      return { exit: 2, reason: `log file not readable: ${cfg.logFile} (${err.message})` };
    }
  } else {
    const container = dockerContainerId(cfg, deps);
    if (!container) {
      return {
        exit: 2,
        reason:
          'no web log source: no WEB_LOG_PATH/--log and no docker target (container WEB_LOG_CONTAINER absent and `docker compose ps -q web` answered nothing)',
      };
    }
    source = { kind: 'docker', ref: container };
    const args = ['logs', '-t', '--tail', String(cfg.dockerTail)];
    if (cfg.sinceMin > 0) args.push('--since', `${cfg.sinceMin}m`);
    args.push(container);
    try {
      text = String(deps.exec('docker', args, { encoding: 'utf8', maxBuffer: cfg.tailMb * 1024 * 1024 }));
    } catch (err) {
      return { exit: 2, reason: `docker logs failed for ${container}: ${err.message}` };
    }
  }

  const parsed = parseWebLog(text);
  if (parsed.contentLines === 0) {
    return { exit: 2, reason: `source produced no lines (${source.kind}:${source.ref}) — a dead log is NOT a quiet gate` };
  }
  const win = windowEvents(parsed, { nowMs: cfg.nowMs, sinceMin: cfg.sinceMin });
  const { counts, latest } = summarizeEvents(win.inWindow);
  const { rules, status } = evaluateRules(counts, { truncatedMin: cfg.truncatedMin, stormMin: cfg.stormMin });
  const report = buildReport({
    source,
    scanned: { lines: parsed.lines, timestampedLines: parsed.timestampedLines },
    window: { sinceMin: cfg.sinceMin, windowEnforced: win.windowEnforced, skippedUntimestamped: win.skippedUntimestamped },
    counts,
    latest,
    thresholds: { truncatedMin: cfg.truncatedMin, stormMin: cfg.stormMin },
    rules,
    status,
    tailTruncated,
  });
  if (rules.some((r) => r.fired)) {
    for (const r of rules.filter((x) => x.fired)) {
      const last = report.latest[r.name === 'sitemap_list_truncated' ? 'truncated' : 'served'];
      console.error(`web-log-scan: ALERT [${r.severity}] ${r.name} (${r.count})${last ? ` last=${JSON.stringify(last)}` : ''}`);
    }
  }
  return { exit: emit(cfg, report, null), report };
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const result = run(process.env, process.argv.slice(2), defaultDeps);
  if (result.exit === 2 && result.reason) emit(resolveConfig(process.env, process.argv.slice(2)), null, result.reason);
  process.exitCode = result.exit;
}
