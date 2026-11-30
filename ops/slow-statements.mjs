#!/usr/bin/env node
/**
 * Slow-STATEMENT capture report (Phase 18 Ops, session 153).
 *
 * Two jobs, one report:
 *
 *  1. SAMPLE ANALYSIS — PostgreSQL's `log_min_duration_sample` (per-DB, see
 *     ops/enable-slow-sampling.sh) writes `LOG:  duration: N ms  statement:`
 *     (and `execute <unnamed>:` driver-shaped) lines into the cluster log.
 *     This script reads that log (tail-bounded, no server privileges
 *     needed — the Debian cluster ships postgres:adm 0640 and the ops user
 *     is in `adm`), filters to the app database and a recent window,
 *     normalizes each statement into a literal-free TEMPLATE, and aggregates
 *     per template (count / avg / max / last seen). Any template whose MAX
 *     duration reaches the alert threshold makes the report ALERTING.
 *
 *  2. REGRESSION FLOOR — the three session-150 composite indexes are
 *     first-class citizens now: the exact audited predicates
 *     (admin recent-orders, favorites-by-user, reviews feed page + join-free
 *     count) are EXPLAINed live against the app database. When a plain plan
 *     prefers a Seq Scan (legitimately — small tables), a second pass with
 *     enable_seqscan=off proves the AUDITED index (matched BY NAME) is
 *     still reachable: that keeps the verdict distribution-independent
 *     (session-150 pitfall: plan verdicts depend on row counts) AND honest
 *     about drops — a forced plan that routes around the regression with
 *     some unrelated index + Sort is still the flip the floor exists to
 *     catch. A predicate whose audited index cannot serve even when seq
 *     scans are forbidden is FLIPPED: the report names it and goes
 *     ALERTING.
 *
 * Exit codes mirror ops/alert-scan.sh vocabulary:
 *   0 = ok         1 = alerting (slow template over threshold OR a floor
 *                      probe flipped back to Seq Scan)
 *   2 = broken     (log file unreadable — the report says why; alert-scan
 *                      maps this to "unavailable" and NEVER pages on it)
 *
 * Stdlib only, NO side effects on import (unit-tested via
 * ops/slow-statements.test.mjs). The database URL is read from the
 * environment or the untracked apps/api/.env and is NEVER printed; only the
 * database NAME appears in the report. Statement parameters (`DETAIL:`
 * lines) are never parsed — templates carry no user data.
 *
 * Usage:
 *   node ops/slow-statements.mjs                 # human summary
 *   node ops/slow-statements.mjs --json          # one machine line (alert-scan)
 *   node ops/slow-statements.mjs --no-floor      # log analysis only
 *
 * Env knobs (CLI flags win):
 *   PG_LOG_FILE         cluster log path (default /var/log/postgresql/postgresql-16-main.log)
 *   SLOW_DB             database filter  (default: name inside DATABASE_URL; "all" disables)
 *   SLOW_MS_MIN         slow floor for the table      (default 100)
 *   SLOW_MS_ALERT       max-duration alert threshold  (default 1000)
 *   SLOW_SINCE_HOURS    window to scan                (default 24; 0 = whole tail)
 *   SLOW_TAIL_MB        max log bytes to read         (default 64)
 *   DATABASE_URL        floor DSN (else read from apps/api/.env)
 */

import { existsSync, openSync, readSync, fstatSync, closeSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = {
  logFile: '/var/log/postgresql/postgresql-16-main.log',
  minMs: 100,
  alertMs: 1000,
  sinceHours: 24,
  tailMb: 64,
};

// A cluster log line on the Debian stderr collector, e.g.
// 2026-11-30 16:13:35.901 CST [1801513] foodorder@foodorder LOG:  statement: SELECT 1
// Live-proven (session 153): multi-line statements continue on lines that
// START WITH A TAB and carry no prefix; DETAIL:/ERROR:/STATEMENT: lines are
// separate prefixed records.
const PREFIX_RE =
  /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+) \S+ \[(\d+)\] ([^\s@]*)@(\S+) ([A-Z]+):\s+(.*)$/;
// duration: 201.680 ms  statement: ...   (the optional "sample N" token is
// emitted by some builds/versions — tolerated either way, see DEVLOG 153)
const DURATION_RE =
  /^duration:\s+([0-9.]+) ms(?:\s+sample\s+\d+)?\s+(statement|parse|bind|setup|plan|execute(?:\s+[^:]+)?)\s*:\s?(.*)$/;

const UUID_RE =
  /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;

/** Literal-free, whitespace-normalized statement template (the group key). */
export function templateOf(sql) {
  let s = sql
    .replace(/'(?:[^']|'')*'/g, '?') // quoted literals (incl. '' escapes)
    .replace(UUID_RE, '?')
    .replace(/\$\d+/g, '?')
    .replace(/\b\d[\d.]*(?:e[+-]?\d+)?\b/gi, '?')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/\(\s*\?(?:\s*,\s*\?)+\s*\)/g, '(?)'); // IN lists collapse
  return s;
}

/**
 * Sequential log parse. Returns duration records
 * {tsMs, db, ms, phase, sql}. `phase` is 'statement' | 'execute' | ...
 * Exported for the unit spec; does NOT filter (db/window are the caller's
 * job so fixtures can pass everything).
 */
export function parseLog(text) {
  const records = [];
  let open = null; // {tsMs, db, ms, phase, sqlParts:[]}
  const flush = () => {
    if (open) {
      records.push({ ...open, sql: open.parts.join('\n').trim() });
      open = null;
    }
  };
  for (const raw of text.split('\n')) {
    if (open && raw.startsWith('\t')) {
      open.parts.push(raw.slice(1));
      continue;
    }
    flush();
    const m = PREFIX_RE.exec(raw);
    if (!m) continue; // any other non-tab line is unattributed text: skip
    const [, ts, , , db, level, msg] = m;
    if (level !== 'LOG') continue; // ERROR/STATEMENT/DETAIL carry no duration
    const d = DURATION_RE.exec(msg);
    if (!d) continue;
    open = {
      tsMs: Date.parse(ts.replace(' ', 'T')),
      db,
      ms: Number.parseFloat(d[1]),
      phase: d[2].startsWith('execute') ? 'execute' : d[2],
      parts: [d[3]],
    };
  }
  flush();
  return records;
}

/** Aggregate duration records into per-template rows, slowest max first. */
export function aggregate(records, { minMs = DEFAULTS.minMs, db = null, sinceMs = 0 } = {}) {
  const byTemplate = new Map();
  let considered = 0;
  for (const r of records) {
    if (db && db !== 'all' && r.db !== db) continue;
    if (sinceMs && r.tsMs < sinceMs) continue;
    considered += 1;
    if (!(r.ms >= minMs)) continue;
    const key = templateOf(r.sql);
    let row = byTemplate.get(key);
    if (!row) {
      row = {
        template: key,
        count: 0,
        sumMs: 0,
        maxMs: 0,
        lastTsMs: 0,
        example: r.sql.replace(/\s+/g, ' ').slice(0, 240),
        phases: new Set(),
      };
      byTemplate.set(key, row);
    }
    row.count += 1;
    row.sumMs += r.ms;
    row.maxMs = Math.max(row.maxMs, r.ms);
    row.lastTsMs = Math.max(row.lastTsMs, r.tsMs);
    row.phases.add(r.phase);
  }
  return {
    considered,
    slow: [...byTemplate.values()]
      .map((r) => ({
        template: r.template,
        count: r.count,
        avgMs: Math.round((r.sumMs / r.count) * 1000) / 1000,
        maxMs: r.maxMs,
        lastSeen: Number.isFinite(r.lastTsMs) ? new Date(r.lastTsMs).toISOString() : null,
        example: r.example,
        phases: [...r.phases].sort(),
      }))
      .sort((a, b) => b.maxMs - a.maxMs || b.count - a.count),
  };
}

/** True when the EXPLAIN plan JSON walks a Seq Scan over `table`. */
export function planHasSeqScan(planJson, table) {
  const stack = Array.isArray(planJson) ? [...planJson] : [planJson];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node['Node Type'] === 'Seq Scan' && node['Relation Name'] === table) return true;
    // top-level EXPLAIN JSON entries wrap the root node under `Plan`
    if (node.Plan && typeof node.Plan === 'object') stack.push(node.Plan);
    if (Array.isArray(node.Plans)) stack.push(...node.Plans);
    if (Array.isArray(node['InitPlan'])) stack.push(...node['InitPlan']);
    if (Array.isArray(node['SubPlan'])) stack.push(...node['SubPlan']);
  }
  return false;
}

/**
 * True when the plan reads through the AUDITED index by name. Name matching
 * (not "any index on the table") is what makes the drop case honest: with
 * enable_seqscan=off the planner happily serves a missing composite from an
 * UNRELATED index plus an explicit Sort — which is still the regression the
 * floor exists to catch (session-153 drill: DROP IDX_orders_createdAt
 * planned Sort -> Index Scan on the status index).
 */
export function planUsesIndex(planJson, indexName) {
  const stack = Array.isArray(planJson) ? [...planJson] : [planJson];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node['Index Name'] === indexName) return true;
    if (node.Plan && typeof node.Plan === 'object') stack.push(node.Plan);
    if (Array.isArray(node.Plans)) stack.push(...node.Plans);
    if (Array.isArray(node['InitPlan'])) stack.push(...node['InitPlan']);
    if (Array.isArray(node['SubPlan'])) stack.push(...node['SubPlan']);
  }
  return false;
}

// The session-150 regression floor: the exact audited predicates, verbatim
// shapes (docs/PERFORMANCE.md findings 1-3). `%s` binds a fixture uuid.
export const FLOOR_PROBES = [
  {
    name: 'orders-recent-page',
    table: 'orders',
    index: 'IDX_orders_createdAt',
    fixture: null,
    sql: 'SELECT "o"."id" FROM "orders" "o" ORDER BY "o"."createdAt" DESC LIMIT 20',
  },
  {
    name: 'favorites-list-by-user',
    table: 'user_favorites',
    index: 'IDX_user_favorites_userId_createdAt',
    fixture: "SELECT \"userId\" FROM \"user_favorites\" ORDER BY \"createdAt\" DESC LIMIT 1|SELECT \"id\" FROM \"users\" LIMIT 1",
    sql: 'SELECT "f"."userId" FROM "user_favorites" "f" WHERE "f"."userId" = \'%s\' ORDER BY "f"."createdAt" DESC',
  },
  {
    name: 'reviews-feed-page',
    table: 'reviews',
    index: 'IDX_reviews_restaurantId_createdAt',
    fixture: 'SELECT "restaurantId" FROM "reviews" LIMIT 1|SELECT "id" FROM "restaurants" LIMIT 1',
    sql: 'SELECT "r"."id" FROM "reviews" "r" WHERE "r"."restaurantId" = \'%s\' ORDER BY "r"."createdAt" DESC LIMIT 20 OFFSET 0',
  },
  {
    name: 'reviews-feed-count',
    table: 'reviews',
    index: 'IDX_reviews_restaurantId_createdAt',
    fixture: 'SELECT "restaurantId" FROM "reviews" LIMIT 1|SELECT "id" FROM "restaurants" LIMIT 1',
    sql: 'SELECT COUNT(1) AS "cnt" FROM "reviews" "r" WHERE "r"."restaurantId" = \'%s\'',
  },
];

/** psql one-liner runner: {ok, out} or {ok:false, error} with creds masked. */
export function psqlRun(dsn, sql, timeoutMs = 15000) {
  try {
    const out = execFileSync(
      'psql',
      [dsn, '-X', '-q', '-tA', '-v', 'ON_ERROR_STOP=1', '-c', sql],
      { encoding: 'utf8', timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 },
    );
    return { ok: true, out: out.trim() };
  } catch (err) {
    const raw = String((err && (err.stderr || err.message)) || err);
    // Belt-and-braces: a psql error CAN embed the connection string.
    return { ok: false, error: raw.replace(/\S+:\S+@\S+/g, '[redacted]').slice(0, 200) };
  }
}

/**
 * Run the floor probes against `dsn`. Verdicts:
 *   index        — no Seq Scan over the table on the plain EXPLAIN
 *   soft-seq     — seq on plain pass, but the AUDITED index serves the
 *                  forced pass (enable_seqscan=off): small-table cost truth,
 *                  NOT a regression, exit-neutral
 *   flipped      — the audited index cannot serve even with seq scan
 *                  forbidden: it is gone (or the predicate lost
 *                  sargability). This also catches a forced plan that
 *                  hides the regression behind an unrelated index + Sort
 *                  (ALERT)
 *   skipped      — no fixture rows to bind / probe not applicable
 *   unavailable  — psql/DB unreachable (report says so; exit-neutral)
 */
export function runFloorProbes(dsn, probes = FLOOR_PROBES) {
  const results = [];
  let unavailable = false;
  const cache = new Map();
  for (const probe of probes) {
    let sql = probe.sql;
    if (probe.fixture) {
      let value = cache.get(probe.fixture);
      if (value === undefined) {
        value = null;
        for (const fq of probe.fixture.split('|')) {
          const r = psqlRun(dsn, fq);
          if (r.ok && /^[0-9a-fA-F-]{36}$/.test(r.out)) {
            value = r.out;
            break;
          }
        }
        cache.set(probe.fixture, value);
      }
      if (!value) {
        results.push({ name: probe.name, table: probe.table, index: probe.index, verdict: 'skipped', note: 'no fixture rows to bind' });
        continue;
      }
      sql = sql.replace('%s', value);
    }
    const plain = psqlRun(dsn, `EXPLAIN (FORMAT JSON) ${sql}`);
    if (!plain.ok) {
      unavailable = true;
      results.push({ name: probe.name, table: probe.table, index: probe.index, verdict: 'unavailable', note: plain.error });
      continue;
    }
    let plan;
    try {
      plan = JSON.parse(plain.out);
    } catch {
      unavailable = true;
      results.push({ name: probe.name, table: probe.table, index: probe.index, verdict: 'unavailable', note: 'unparsable EXPLAIN JSON' });
      continue;
    }
    if (!planHasSeqScan(plan, probe.table)) {
      results.push({ name: probe.name, table: probe.table, index: probe.index, verdict: 'index' });
      continue;
    }
    const forced = psqlRun(dsn, `SET enable_seqscan = off; EXPLAIN (FORMAT JSON) ${sql}`);
    if (!forced.ok) {
      unavailable = true;
      results.push({ name: probe.name, table: probe.table, index: probe.index, verdict: 'unavailable', note: forced.error });
      continue;
    }
    let fplan;
    try {
      fplan = JSON.parse(forced.out);
    } catch {
      fplan = null;
    }
    results.push(
      fplan && planUsesIndex(fplan, probe.index)
        ? { name: probe.name, table: probe.table, index: probe.index, verdict: 'soft-seq', note: 'planner prefers seq at current row counts; audited index proven reachable' }
        : { name: probe.name, table: probe.table, index: probe.index, verdict: 'flipped', note: `Seq Scan over "${probe.table}" even with enable_seqscan=off — ${probe.index} gone or predicate lost sargability` },
    );
  }
  const flips = results.filter((r) => r.verdict === 'flipped').map((r) => r.name);
  return {
    status: unavailable && flips.length === 0 && results.every((r) => r.verdict === 'unavailable')
      ? 'unavailable'
      : flips.length
        ? 'alerting'
        : 'ok',
    probes: results,
    flips,
  };
}

/** Compose the full report object from parts (unit-testable pure core). */
export function buildReport({ logFile, db, considered, slow, floor, thresholds, lines }) {
  const alertingTemplates = slow.filter((t) => t.maxMs >= thresholds.alertMs);
  const flips = floor && floor.flips ? floor.flips : [];
  return {
    generatedAt: new Date().toISOString(),
    logFile,
    db,
    thresholds,
    scanned: { lines, durationStatements: considered },
    slow,
    slowOverAlertThreshold: alertingTemplates.map((t) => t.template),
    floor: floor || { status: 'skipped', probes: [], flips: [] },
    status: alertingTemplates.length || flips.length ? 'alerting' : 'ok',
  };
}

// ---------------------------------------------------------------- CLI ----

function readEnvFile(path) {
  const env = {};
  try {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {
    /* missing .env is legal (CI / other hosts) */
  }
  return env;
}

function num(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--no-floor') opts.noFloor = true;
    else if (a === '--log') opts.logFile = argv[++i];
    else if (a === '--db') opts.db = argv[++i];
    else if (a === '--min-ms') opts.minMs = Number(argv[++i]);
    else if (a === '--alert-ms') opts.alertMs = Number(argv[++i]);
    else if (a === '--since-hours') opts.sinceHours = Number(argv[++i]);
    else if (a === '--tail-mb') opts.tailMb = Number(argv[++i]);
  }
  return opts;
}

/** Tail-bounded read: the last `maxBytes` of the file, first partial line dropped. */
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

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoEnv = readEnvFile(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', '.env'));
  const env = { ...repoEnv, ...process.env };
  const cfg = {
    logFile: opts.logFile || env.PG_LOG_FILE || DEFAULTS.logFile,
    minMs: num(opts.minMs ?? env.SLOW_MS_MIN, DEFAULTS.minMs),
    alertMs: num(opts.alertMs ?? env.SLOW_MS_ALERT, DEFAULTS.alertMs),
    sinceHours: num(opts.sinceHours ?? env.SLOW_SINCE_HOURS, DEFAULTS.sinceHours),
    tailMb: num(opts.tailMb ?? env.SLOW_TAIL_MB, DEFAULTS.tailMb),
    json: opts.json === true,
    noFloor: opts.noFloor === true,
  };
  const dsn = env.DATABASE_URL || '';
  let db = opts.db || env.SLOW_DB || null;
  if (!db && dsn) {
    try {
      db = decodeURIComponent(new URL(dsn).pathname.replace(/^\//, '')) || null;
    } catch {
      db = null;
    }
  }
  db = db || 'all';

  if (!existsSync(cfg.logFile)) {
    const fail = { generatedAt: new Date().toISOString(), error: `log file not readable: ${cfg.logFile}`, status: 'unavailable' };
    if (cfg.json) console.log(JSON.stringify(fail));
    else console.error(`slow-statements: ${fail.error}`);
    process.exitCode = 2;
    return;
  }

  const { text, truncatedAt } = readTail(cfg.logFile, cfg.tailMb * 1024 * 1024);
  const lines = text.split('\n').length;
  const sinceMs = cfg.sinceHours > 0 ? Date.now() - cfg.sinceHours * 3600_000 : 0;
  const records = parseLog(text);
  const { considered, slow } = aggregate(records, { minMs: cfg.minMs, db, sinceMs });

  let floor = null;
  if (cfg.noFloor) floor = { status: 'skipped', probes: [], flips: [], note: '--no-floor' };
  else if (!dsn) floor = { status: 'skipped', probes: [], flips: [], note: 'no DATABASE_URL for the EXPLAIN probes' };
  else floor = runFloorProbes(dsn);

  const report = buildReport({
    logFile: cfg.logFile,
    db,
    considered,
    slow: slow.slice(0, 20),
    floor,
    thresholds: { minMs: cfg.minMs, alertMs: cfg.alertMs },
    lines,
  });
  if (truncatedAt > 0) report.scanned.tailTruncated = true;

  if (cfg.json) {
    console.log(JSON.stringify(report));
  } else {
    console.log(`slow-statements report @ ${report.generatedAt}`);
    console.log(`log=${cfg.logFile} db=${db} window=${cfg.sinceHours || 'full'}h min=${cfg.minMs}ms alert=${cfg.alertMs}ms lines=${lines} durationRecords=${considered}`);
    if (!slow.length) console.log('no statements over the slow floor in the window');
    for (const t of report.slow) {
      console.log(`  ${String(t.maxMs).padStart(9)} ms max | ${t.count}x avg ${t.avgMs} | [${t.phases.join(',')}] ${t.template.slice(0, 110)}`);
    }
    if (report.slowOverAlertThreshold.length) {
      console.log(`ALERT: ${report.slowOverAlertThreshold.length} template(s) at/over ${cfg.alertMs} ms`);
    }
    console.log(`floor: ${report.floor.status}${floor ? ` (${report.floor.probes.map((p) => `${p.name}=${p.verdict}`).join(', ')})` : ''}`);
    for (const p of (report.floor.probes || []).filter((x) => x.verdict !== 'index')) {
      console.log(`  ${p.verdict.toUpperCase()} ${p.name}: ${p.note || ''}`);
    }
  }
  process.exitCode = report.status === 'alerting' ? 1 : 0;
}

// Import-safe: the unit spec imports the pure functions; only direct runs fire.
const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) main();
