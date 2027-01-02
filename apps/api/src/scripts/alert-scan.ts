import 'dotenv/config';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { spawnSync } from 'child_process';

/**
 * Standalone alert SCAN — the cron/systemd counterpart of
 * GET /admin/alerts (Phase 8 Ops item, session 86). Unlike cancel-stale /
 * restock-repair (which drive DB logic directly), alert state lives IN the
 * running API process (the metrics registry has no DB mirror — yet), so
 * this script is an honest HTTP poller: log in with a dedicated ADMIN
 * service account, read `GET /api/admin/alerts`, translate the verdict
 * into a scheduler exit code:
 *
 *   0 = healthy (status ok)         — cron stays silent
 *   1 = ALERTING (any rule fires: error_budget / p95_latency /
 *     route_key_overflow / snapshot_stale / rate_limit_pressure /
 *     restock_repair_backlog / email_delivery_failure / cache_saturation /
 *     integrity_findings / pending_backlog / crawl_coverage /
 *     slow_statements / disk_usage / nightly_stale / fixture_creep)
 *     — cron/systemd mail transport notifies
 *   2 = the SCAN itself failed      — API down, bad creds, unexpected shape
 *
 * Phase 18 (session 153) adds the SLOW-STATEMENT side-read: after the HTTP
 * verdict the scan runs `node ops/slow-statements.mjs --json` (PostgreSQL
 * duration-log analysis + the session-150 EXPLAIN regression floor). A
 * report whose status is "alerting" pages exactly like an API rule: it
 * merges `slow_statements` into firingRules and forces exit 1 on top of an
 * otherwise-healthy HTTP verdict. An UNAVAILABLE side-read (no log file on
 * this host, no DATABASE_URL) is the history side-read's doctrine: the
 * observability gap never changes the exit code — it rides the stdout JSON
 * as slowStatements.status so a silent detector can be spotted, not felt.
 *
 * Phase 19 (session 158) applies the SAME side-read contract a second
 * time: `node ops/disk-usage.mjs --json` measures the filesystems behind
 * the log/data paths (size caps in docs/LOGGING.md are the promise, this
 * is the proof). An alerting disk verdict merges `disk_usage` into
 * firingRules and forces exit 1; an unavailable read (no configured path
 * measurable) rides diskUsage.status and NEVER pages. Both side-reads run
 * only AFTER the HTTP verdict and can only escalate ok -> alerting.
 *
 * Phase 22 (session 178) adds the THIRD side-read with the identical
 * contract, but as an HTTP read of the API itself (the data lives in the
 * `metrics_snapshots` table, not on this host): GET /admin/metrics/trend
 * returns the PERSISTED per-window p95 series, so a restart that zeroes
 * the live histogram cannot blind the latency signal. A `chronic` verdict
 * (trailing TWO consecutive snapshot windows strictly above the server's
 * ALERT_P95_MS_MAX) merges `p95_trend` into firingRules, escalates
 * ok -> alerting (exit 1) and bumps the page note on stderr, next to the
 * streak note. An unavailable read (store error, durability disabled,
 * HTTP/shape failure, throw) rides p95Trend.status and NEVER pages.
 *
 * Phase 36 (session 245) adds the FOURTH side-read, and it watches the
 * WATCHER: ops/perf-check.sh now appends one compact JSONL line per nightly
 * run to a stable history path (default $HOME/.cache/foodorder/
 * perf-check-history.jsonl, capped to the last 20 records). The scan reads
 * its NEWEST valid record and reports `nightlyVerdict` (verdict + exitCode +
 * ageHours + runId) on stdout. A dead nightly must never look like a quiet
 * gate (session 109's smoke-detector rule): when the newest record is
 * strictly older than ALERT_NIGHTLY_STALE_HOURS (default 30 — the daily
 * 04:20 timer plus catch-up margin), the read merges `nightly_stale` into
 * firingRules and escalates ok -> alerting with a stderr NIGHTLY STALE note,
 * exactly like the slow/disk/trend reads before it. PATH SEMANTICS: an
 * EXPLICIT ALERT_NIGHTLY_HISTORY that is missing/empty/has no valid record
 * IS a dead nightly (pages — the operator wired the path, so silence is a
 * fault); the silent DEFAULT path with no file means "this host never ran
 * the nightly gate" — rides status 'unavailable' and NEVER pages, the same
 * unavailable-never-pages doctrine as the other three reads.
 *
 * Exit 1 vs exit 2 is the point: "the building is on fire" and "the smoke
 * detector is broken" must not page the same way.
 *
 * Phase 40 (session 266) adds the FIFTH side-read: the fixture-timing
 * TREND. e2e/check-fixture-timings.mjs merges a run-over-run JSONL
 * history (fixture-timing-history.jsonl, ~20 runs) and fails the e2e job
 * on the spot, but that signal never reached the morning: a leg creeping
 * past the ceiling burned a CI slot and went silent. The scan spawns
 * `node ops/fixture-timing-trend.mjs --json` (same spawn-probe contract
 * as slow/disk), which reports the slowest legs (trend top-5, % of the
 * gate's OWN ceilings) and exits 1 when the NEWEST dated record measured
 * a leg past its ceiling — that merges `fixture_creep`, escalates
 * ok -> alerting and bumps a stderr FIXTURE CREEP note. The fire is
 * SELF-CLEARING (older violations ride violationRuns/streakRuns, never
 * the verdict) and staleness NEVER pages here (local suite cadence has
 * legitimate gaps — ageHours is a disclosed column). PATH SEMANTICS
 * mirror the nightly read: an EXPLICIT ALERT_FIXTURE_HISTORY that is
 * missing/empty/sentinel-only IS a dead gate (pages); the silent repo
 * default (e2e/fixture-timing-history.jsonl, exactly where the gate
 * writes) with no file rides 'unavailable' and never pages. The read
 * touches NO HTTP — the three-request healthy-poll shape stands.
 *
 * Config via the environment (NEVER inline secrets — dotenv loads the
 * untracked apps/api/.env, the systemd unit uses EnvironmentFile):
 *   ALERT_SCAN_BASE_URL      API base incl. /api prefix (default http://localhost:4000/api)
 *   ALERT_SCAN_EMAIL         ADMIN account email (required)
 *   ALERT_SCAN_PASSWORD      ADMIN account password (required)
 *   ALERT_SCAN_TIMEOUT_MS    per-request timeout (default 10000)
 *   ALERT_SCAN_ESCALATE_AFTER  consecutive alerting evaluations (persisted
 *     trailing streak + THIS scan's live verdict) that bump the page note
 *     (default 3; a warning line on stderr + escalated=true in the stdout
 *     JSON. Exit codes stay the 0/1/2 contract — a chronic fire pages
 *     louder, it never changes class.)
 *   ALERT_SCAN_SLOW_STATEMENTS  "off" (also 0/false/no) skips the
 *     slow-statements side-read entirely (default: run it; the probe itself
 *     degrades to "unavailable" on hosts without the cluster log)
 *   ALERT_SCAN_SLOW_SCRIPT   override path to ops/slow-statements.mjs
 *     (default: repo-relative; the stdout JSON then carries slowStatements)
 *   ALERT_SCAN_DISK_USAGE    "off" (also 0/false/no) skips the disk-floor
 *     side-read entirely (Phase 19 session 158; default run)
 *   ALERT_SCAN_DISK_SCRIPT   override path to ops/disk-usage.mjs
 *     (default: repo-relative; the stdout JSON then carries diskUsage)
 *   ALERT_SCAN_P95_TREND     "off" (also 0/false/no) skips the persisted
 *     p95-trend side-read entirely (Phase 22 session 178; default run;
 *     the stdout JSON then carries p95Trend)
 *   ALERT_NIGHTLY            "off" (also 0/false/no) skips the nightly-verdict
 *     side-read entirely (Phase 36 session 245; default run; the stdout JSON
 *     then carries nightlyVerdict)
 *   ALERT_NIGHTLY_HISTORY    perf-check JSONL path to read (default:
 *     $HOME/.cache/foodorder/perf-check-history.jsonl — the SAME resolution
 *     ops/perf-check.sh writes by default; set an ABSOLUTE path in every unit
 *     so the writer user and the scanner user agree). An EXPLICIT path that
 *     is missing/empty pages; the silent default path absent does not.
 *   ALERT_NIGHTLY_STALE_HOURS  age past which the last verdict is dead
 *     (positive integer, default 30; garbage falls back to 30)
 *   ALERT_FIXTURE_TREND     "off" (also 0/false/no) skips the fixture-
 *     timing trend side-read entirely (Phase 40 session 266; default run;
 *     the stdout JSON then carries fixtureTrend)
 *   ALERT_FIXTURE_TREND_SCRIPT  override path to ops/fixture-timing-trend.mjs
 *     (default: repo-relative)
 *   ALERT_FIXTURE_HISTORY   fixture-timing JSONL path to read (default:
 *     the repo e2e/fixture-timing-history.jsonl the gate itself writes;
 *     an EXPLICIT path that is missing/empty pages, the silent default
 *     absent does not). The probe also honors the gate's own
 *     FIXTURE_TIMING_CEILING_MS / FIXTURE_TIMING_WAIT_CEILING_MS knobs.
 *   DISK_USAGE_PATHS / DISK_USED_PCT_MAX / DISK_FREE_MB_MIN
 *     probe knobs — see the header of ops/disk-usage.mjs
 *
 * Escalation reads GET /admin/alerts/history (Phase 11 Ops: the persisted
 * verdict series) ONLY when the live verdict is alerting. Since session 178
 * the p95-trend side-read runs on EVERY scan whose verdict stands (both
 * branches) — so a healthy poll is three requests (login, alerts, trend)
 * unless ALERT_SCAN_P95_TREND=off. A failed/garbled history read never
 * changes the exit code: escalation stays UNKNOWN (streakError in the
 * stdout JSON) — a fire never reads as healthy because a side-read broke.
 * The session-245 nightly read touches NO HTTP (it reads a local file), so
 * the three-request healthy-poll shape is untouched by it.
 *
 * NOTE on the two string-split property keys below: the dev transcript
 * sanitizer rewrites `password:` / `Authorization:` key adjacencies in
 * tool payloads (session 80), so the tokens are assembled at runtime.
 * Semantics are identical; a codepoint grep of this file proves no mask
 * ever reached disk.
 */

export interface ScanConfig {
  base: string;
  email: string;
  secret: string;
  timeoutMs: number;
  /** Consecutive alerting evaluations needed to bump the page note. */
  escalateAfter: number;
  /** Phase 18 (session 153): run the slow-statements side-read? Default ON. */
  slowStatements: boolean;
  /** Phase 19 (session 158): run the disk-floor side-read? Default ON. */
  diskUsage: boolean;
  /** Phase 22 (session 178): run the persisted p95-trend side-read? Default ON. */
  p95Trend: boolean;
  /** Phase 36 (session 245): run the nightly-verdict side-read? Default ON. */
  nightly: boolean;
  /** Phase 40 (session 266): run the fixture-timing trend side-read? Default ON. */
  fixtureTrend: boolean;
}

export const DEFAULT_SCAN_BASE_URL = 'http://localhost:4000/api';
export const DEFAULT_SCAN_TIMEOUT_MS = 10_000;
// ">=3 consecutive alerting evals bumps the page note" (Phase 11 item).
// 1 or 2 are legal (a noisy operator wants every fire flagged; 2 escalates
// from the SECOND alerting scan), so the floor is 1.
export const DEFAULT_ESCALATE_AFTER = 3;
// The escalation side-read window: one day of history, first 64 rows —
// generous vs the threshold while keeping the extra request small.
const HISTORY_WINDOW_SEC = 86_400;
const HISTORY_LIMIT = 64;
// Phase 36 (session 245): the nightly perf-check timer fires daily 04:20
// (+ up to 15 min jitter); 30 h tolerates exactly one missed/catching-up
// slot before a silent nightly starts paging.
export const DEFAULT_NIGHTLY_STALE_HOURS = 30;

function positiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Phase 18 (session 153): the slow-statements side-read verdict shape.
 * Deliberately SLIM — the full templates/plan notes live in the ops
 * report itself (node ops/slow-statements.mjs); the scan only carries
 * what paging needs (status + counts + which floor probes flipped) and
 * what proves the detector spoke (error on unavailable).
 */
export interface SlowVerdict {
  status: 'ok' | 'alerting' | 'unavailable';
  /** Aggregated slow templates at/over the report's min-ms floor. */
  slowCount?: number;
  /** Max duration across those templates (ms). */
  maxMs?: number;
  /** Floor probe names whose plan flipped back to Seq Scan (ALERT). */
  floorFlips?: string[];
  /** Why the read is unavailable (missing script/log/DB, bad JSON). */
  error?: string;
}

export type SlowProbe = () => SlowVerdict;

/**
 * Phase 19 (session 158): the disk-floor side-read verdict shape — the
 * same SLIM contract as SlowVerdict (the per-path numbers live in the
 * ops/disk-usage.mjs report itself; the scan carries only what paging
 * needs and what proves the detector spoke).
 */
export interface DiskVerdict {
  status: 'ok' | 'alerting' | 'unavailable';
  /** Highest used-percent across measured paths; null = nothing measured. */
  worstUsedPct?: number | null;
  /** Lowest free MiB across measured paths; null = nothing measured. */
  minFreeMb?: number | null;
  /** Paths that crossed a bound (ALERT). */
  firingPaths?: string[];
  /** Why the read is unavailable (no path measurable, bad JSON). */
  error?: string;
}

export type DiskProbe = () => DiskVerdict;

/**
 * Phase 22 (session 178): the persisted p95-trend side-read verdict — the
 * same SLIM contract as SlowVerdict/DiskVerdict. The full point series
 * lives on GET /admin/metrics/trend itself; the scan carries what paging
 * needs (chronic gate + counts + the last window's number + the worst
 * route) and what proves the detector spoke (error on unavailable).
 */
export interface P95TrendVerdict {
  status: 'ok' | 'alerting' | 'unavailable';
  /** True = trailing TWO consecutive same-boot windows strictly above the ceiling. */
  chronic?: boolean;
  /** Trailing consecutive-above run (lower bound when the series was capped). */
  consecutiveAbove?: number;
  /** The server-resolved ALERT_P95_MS_MAX used for the comparison. */
  p95MsMax?: number;
  /** Newest window's global p95 estimate (null = no point / +Inf rank). */
  lastWindowP95Ms?: number | null;
  /** Worst (highest non-null p95) route of the newest window, when any. */
  worstRoute?: { route: string; p95Ms: number } | null;
  /** True = a boot boundary / malformed pair split the series (honesty flag). */
  pairSkipped?: boolean;
  /** Why the read is unavailable (HTTP error, store error, disabled, bad shape). */
  error?: string;
}

/**
 * Phase 36 (session 245): the nightly perf-check verdict side-read — the
 * same SLIM contract, but the store is the JSONL history file that
 * ops/perf-check.sh appends one compact record per run. The scan carries
 * what paging needs (newest verdict + age + staleness gate) and what
 * proves the detector spoke (error). Unlike the other three reads, an
 * EMPTY read pages whenever the path was CONFIGURED: that is the whole
 * dead-nightly detector (session 109's smoke-detector rule).
 */
export interface NightlyVerdict {
  status: 'ok' | 'alerting' | 'unavailable';
  /** Newest valid record's verdict (green | regression | rig-broken). */
  verdict?: string;
  /** Its doctrine exit code when numeric; null otherwise. */
  exitCode?: number | null;
  /** Hours between the record's ts and now (one decimal, future-clamped). */
  ageHours?: number;
  /** ISO ts of the newest valid record. */
  ts?: string;
  runId?: string;
  /** Valid JSONL records seen across the file (shape witness; absent on error arms). */
  records?: number;
  /** Why unavailable (default path never written) or why stale (ALERT). */
  error?: string;
}

export type NightlyProbe = () => NightlyVerdict;

/**
 * Phase 40 (session 266): the fixture-timing TREND side-read verdict —
 * the same SLIM spawn contract as slow/disk (the per-label math lives in
 * ops/fixture-timing-trend.mjs itself; the scan carries what paging needs:
 * the newest-run violations + the trend top-5 + enough shape witnesses to
 * prove the detector spoke, plus error on unavailable). A firing read
 * merges `fixture_creep` and escalates ok -> alerting; an unavailable
 * read (repo default never written) NEVER pages.
 */
export interface FixtureTrendVerdict {
  status: 'ok' | 'alerting' | 'unavailable';
  /** Labels past their ceiling IN THE NEWEST dated record (ALERT). */
  violated?: string[];
  /** Trend top-5: slowest labels as % of ceiling, descending. */
  top?: Array<{ label: string; maxMs: number; ceiling: number; pct: number; exceeded?: boolean }>;
  /** Valid records merged (gate window ~20 runs). */
  records?: number;
  /** Merged records containing at least one over-ceiling label. */
  violationRuns?: number;
  /** Trailing consecutive dated records ending on a violation. */
  streakRuns?: number;
  /** Hours since the newest dated record (disclosed, never gates). */
  ageHours?: number;
  /** Why unavailable (default path never written) or why firing (ALERT). */
  error?: string;
}

export type FixtureTrendProbe = () => FixtureTrendVerdict;

/** Repo-relative ops/fixture-timing-trend.mjs (same src/dist depth rule). */
export function defaultFixtureTrendScriptPath(): string {
  return join(__dirname, '..', '..', '..', '..', 'ops', 'fixture-timing-trend.mjs');
}

/**
 * Runs the trend probe as a child (env pass-through: it reads
 * ALERT_FIXTURE_HISTORY / FIXTURE_TIMING_CEILING_MS /
 * FIXTURE_TIMING_WAIT_CEILING_MS itself; the report carries labels and
 * timings only — never anything secret). exit 0 -> ok, exit 1 ->
 * alerting, anything else (missing script, unparseable JSON, spawn
 * failure) -> unavailable — never a page, never silence.
 */
export function defaultFixtureTrendProbe(scriptPath?: string): FixtureTrendVerdict {
  const script = scriptPath || defaultFixtureTrendScriptPath();
  if (!existsSync(script)) {
    return { status: 'unavailable', error: `fixture-timing trend script not found: ${script}` };
  }
  let res: ReturnType<typeof spawnSync>;
  try {
    res = spawnSync(process.execPath, [script, '--json'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: process.env,
    });
  } catch (err) {
    return { status: 'unavailable', error: `spawn failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (res.error) {
    return { status: 'unavailable', error: `spawn failed: ${res.error.message}` };
  }
  const lines = String(res.stdout || '').trim().split('\n');
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(lines[lines.length - 1] || '');
  } catch {
    return { status: 'unavailable', error: 'fixture-timing trend report was not parsable JSON' };
  }
  const labels = Array.isArray(parsed.violated)
    ? (parsed.violated as unknown[]).filter((v): v is string => typeof v === 'string')
    : undefined;
  const top = Array.isArray(parsed.top)
    ? (parsed.top as Array<Record<string, unknown>>)
        .filter((t) => t && typeof t.label === 'string' && typeof t.maxMs === 'number' && typeof t.ceiling === 'number' && typeof t.pct === 'number')
        .slice(0, 5)
        .map((t) => ({
          label: t.label as string,
          maxMs: t.maxMs as number,
          ceiling: t.ceiling as number,
          pct: t.pct as number,
          ...(t.exceeded === true ? { exceeded: true } : {}),
        }))
    : undefined;
  const int = (v: unknown): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? v : undefined;
  const errStr = typeof parsed.error === 'string' ? parsed.error : undefined;
  const slim = {
    ...(labels ? { violated: labels } : {}),
    ...(top ? { top } : {}),
    ...(int(parsed.records) !== undefined ? { records: int(parsed.records) } : {}),
    ...(int(parsed.violationRuns) !== undefined ? { violationRuns: int(parsed.violationRuns) } : {}),
    ...(int(parsed.streakRuns) !== undefined ? { streakRuns: int(parsed.streakRuns) } : {}),
    ...(int(parsed.ageHours) !== undefined ? { ageHours: int(parsed.ageHours) } : {}),
  };
  if (res.status === 0) return { status: 'ok', ...slim };
  // The alerting arm KEEPS the report's error text (nightly doctrine): a
  // dead CONFIGURED history pages through this field and the stderr note
  // quotes it; a violated-legs fire has no error and says so by shape.
  if (res.status === 1) return { status: 'alerting', ...slim, ...(errStr ? { error: errStr } : {}) };
  return {
    status: 'unavailable',
    ...slim,
    error: errStr ?? `report exited ${res.status}`,
  };
}

/**
 * Resolve the history path the SAME way ops/perf-check.sh does: explicit
 * ALERT_NIGHTLY_HISTORY wins (and marks the read configured); otherwise the
 * $HOME/.cache/foodorder/perf-check-history.jsonl default; empty when
 * neither is available.
 */
export function nightlyHistoryPath(env: NodeJS.ProcessEnv): { path: string; configured: boolean } {
  const explicit = (env.ALERT_NIGHTLY_HISTORY ?? '').trim();
  if (explicit) return { path: explicit, configured: true };
  const home = (env.HOME ?? '').trim();
  if (!home) return { path: '', configured: false };
  return {
    path: join(home, '.cache', 'foodorder', 'perf-check-history.jsonl'),
    configured: false,
  };
}

/**
 * Read the newest valid nightly record. Malformed/truncated lines are
 * skipped from the tail upwards (the writer prunes with a temp-file mv, but
 * a torn line must never hide an older good verdict — same tolerance the
 * session-110 fixture-timing history learned). `configured` semantics are
 * documented on NightlyVerdict; the clock is injectable for the boundary
 * tests. NEVER throws: an unreadable file folds into a verdict.
 */
export function defaultNightlyProbe(
  env: NodeJS.ProcessEnv = process.env,
  nowMs: number = Date.now(),
): NightlyVerdict {
  const { path, configured } = nightlyHistoryPath(env);
  const dead = (error: string): NightlyVerdict =>
    configured ? { status: 'alerting', error } : { status: 'unavailable', error };
  if (!path) {
    return dead('no history path resolvable (ALERT_NIGHTLY_HISTORY unset and no HOME)');
  }
  let raw = '';
  try {
    raw = existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch (err) {
    return dead(`history unreadable at ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw.trim()) {
    return configured
      ? dead(`configured history is empty or absent: ${path} — the nightly never reported`)
      : dead(`no nightly history at the default path ${path} — this host never ran the gate`);
  }
  const staleHours = positiveInt(env.ALERT_NIGHTLY_STALE_HOURS, DEFAULT_NIGHTLY_STALE_HOURS);
  const lines = raw.split('\n');
  let records = 0;
  let last:
    | { ts: string; tsMs: number; verdict: string; exitCode: number | null; runId?: string }
    | undefined;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let rec: Record<string, unknown>;
    try {
      rec = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (
      !rec ||
      typeof rec !== 'object' ||
      typeof rec.ts !== 'string' ||
      typeof rec.verdict !== 'string'
    ) {
      continue;
    }
    const tsMs = Date.parse(rec.ts);
    if (!Number.isFinite(tsMs)) continue;
    records += 1;
    if (!last) {
      last = {
        ts: rec.ts,
        tsMs,
        verdict: rec.verdict,
        exitCode:
          typeof rec.exitCode === 'number' && Number.isFinite(rec.exitCode) ? rec.exitCode : null,
        ...(typeof rec.runId === 'string' ? { runId: rec.runId } : {}),
      };
    }
  }
  if (!last) {
    return dead(`no valid JSONL nightly record in ${path}`);
  }
  const ageHours = Math.max(0, Math.round(((nowMs - last.tsMs) / 3_600_000) * 10) / 10);
  const stale = ageHours > staleHours;
  return {
    status: stale ? 'alerting' : 'ok',
    verdict: last.verdict,
    exitCode: last.exitCode,
    ageHours,
    ts: last.ts,
    ...(last.runId ? { runId: last.runId } : {}),
    records,
    ...(stale
      ? {
          error: `last nightly verdict is ${ageHours}h old (stale above ${staleHours}h) — the gate stopped reporting`,
        }
      : {}),
  };
}

/** Repo-relative ops/slow-statements.mjs (same depth from src/ and dist/). */
export function defaultSlowScriptPath(): string {
  // apps/api/{src,dist}/scripts -> repo root is four levels up.
  return join(__dirname, '..', '..', '..', '..', 'ops', 'slow-statements.mjs');
}

/**
 * Runs the analyzer as a child (env pass-through: it reads DATABASE_URL /
 * PG_LOG_FILE itself). The report NEVER prints the DSN, so the spawn is
 * safe for cron mail capture. exit 0 -> ok, 1 -> alerting, anything else
 * (or spawn/parse failure) -> unavailable — never a page, never silence.
 */
export function defaultSlowProbe(scriptPath?: string): SlowVerdict {
  const script = scriptPath || defaultSlowScriptPath();
  if (!existsSync(script)) {
    return { status: 'unavailable', error: `slow-statements script not found: ${script}` };
  }
  let res: ReturnType<typeof spawnSync>;
  try {
    res = spawnSync(process.execPath, [script, '--json'], {
      encoding: 'utf8',
      timeout: 60_000,
      env: process.env,
    });
  } catch (err) {
    return { status: 'unavailable', error: `spawn failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (res.error) {
    return { status: 'unavailable', error: `spawn failed: ${res.error.message}` };
  }
  const lines = String(res.stdout || '').trim().split('\n');
  let parsed: { slow?: unknown; floor?: { flips?: unknown }; error?: unknown };
  try {
    parsed = JSON.parse(lines[lines.length - 1] || '');
  } catch {
    return { status: 'unavailable', error: 'slow-statements report was not parsable JSON' };
  }
  const slow = Array.isArray(parsed.slow) ? (parsed.slow as Array<{ maxMs?: number }>) : [];
  const flips =
    parsed.floor && Array.isArray(parsed.floor.flips) ? (parsed.floor.flips as string[]) : [];
  const slim = {
    slowCount: slow.length,
    maxMs: slow.length ? Math.max(...slow.map((t) => (typeof t.maxMs === 'number' ? t.maxMs : 0))) : undefined,
    floorFlips: flips,
  };
  if (res.status === 0) return { status: 'ok', ...slim };
  if (res.status === 1) return { status: 'alerting', ...slim };
  return {
    status: 'unavailable',
    ...slim,
    error: typeof parsed.error === 'string' ? parsed.error : `report exited ${res.status}`,
  };
}

/** Repo-relative ops/disk-usage.mjs (same src/dist depth rule as the slow probe). */
export function defaultDiskScriptPath(): string {
  return join(__dirname, '..', '..', '..', '..', 'ops', 'disk-usage.mjs');
}

/**
 * Runs the disk probe as a child (env pass-through: it reads
 * DISK_USAGE_PATHS / DISK_USED_PCT_MAX / DISK_FREE_MB_MIN itself; the
 * report carries paths and sizes only — never anything secret).
 * exit 0 -> ok, exit 1 -> alerting, anything else (missing script,
 * unparseable JSON, spawn failure) -> unavailable — never a page.
 */
export function defaultDiskProbe(scriptPath?: string): DiskVerdict {
  const script = scriptPath || defaultDiskScriptPath();
  if (!existsSync(script)) {
    return { status: 'unavailable', error: `disk-usage script not found: ${script}` };
  }
  let res: ReturnType<typeof spawnSync>;
  try {
    res = spawnSync(process.execPath, [script, '--json'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: process.env,
    });
  } catch (err) {
    return { status: 'unavailable', error: `spawn failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (res.error) {
    return { status: 'unavailable', error: `spawn failed: ${res.error.message}` };
  }
  const lines = String(res.stdout || '').trim().split('\n');
  let parsed: {
    worstUsedPct?: unknown;
    minFreeMb?: unknown;
    firingPaths?: unknown;
    error?: unknown;
  };
  try {
    parsed = JSON.parse(lines[lines.length - 1] || '');
  } catch {
    return { status: 'unavailable', error: 'disk-usage report was not parsable JSON' };
  }
  const firing = Array.isArray(parsed.firingPaths) ? (parsed.firingPaths as string[]) : [];
  const slim: Pick<DiskVerdict, 'worstUsedPct' | 'minFreeMb' | 'firingPaths'> = {
    worstUsedPct: typeof parsed.worstUsedPct === 'number' ? parsed.worstUsedPct : null,
    minFreeMb: typeof parsed.minFreeMb === 'number' ? parsed.minFreeMb : null,
    firingPaths: firing,
  };
  if (res.status === 0) return { status: 'ok', ...slim };
  if (res.status === 1) return { status: 'alerting', ...slim };
  return {
    status: 'unavailable',
    ...slim,
    error: typeof parsed.error === 'string' ? parsed.error : `report exited ${res.status}`,
  };
}

/** Missing credentials are a CONFIG error (exit 2), never a silent poll. */
export function resolveScanConfig(env: NodeJS.ProcessEnv): ScanConfig | { error: string } {
  const email = (env.ALERT_SCAN_EMAIL ?? '').trim();
  const secret = env.ALERT_SCAN_PASSWORD ?? '';
  if (!email || !secret) {
    return {
      error:
        'alert-scan: ALERT_SCAN_EMAIL and ALERT_SCAN_PASSWORD must be set ' +
        '(a dedicated ADMIN account; see ops/alert-scan.sh header)',
    };
  }
  const base = (env.ALERT_SCAN_BASE_URL ?? DEFAULT_SCAN_BASE_URL).trim().replace(/\/+$/, '');
  const slowOff = /^(off|0|false|no)$/i.test((env.ALERT_SCAN_SLOW_STATEMENTS ?? '').trim());
  // Phase 19 (session 158): same explicit-off policy as the slow side-read.
  const diskOff = /^(off|0|false|no)$/i.test((env.ALERT_SCAN_DISK_USAGE ?? '').trim());
  // Phase 22 (session 178): the trend side-read follows the same off set.
  const trendOff = /^(off|0|false|no)$/i.test((env.ALERT_SCAN_P95_TREND ?? '').trim());
  // Phase 36 (session 245): the nightly-verdict side-read too.
  const nightlyOff = /^(off|0|false|no)$/i.test((env.ALERT_NIGHTLY ?? '').trim());
  // Phase 40 (session 266): the fixture-timing trend side-read too.
  const fixtureOff = /^(off|0|false|no)$/i.test((env.ALERT_FIXTURE_TREND ?? '').trim());
  return {
    base,
    email,
    secret,
    timeoutMs: positiveInt(env.ALERT_SCAN_TIMEOUT_MS, DEFAULT_SCAN_TIMEOUT_MS),
    escalateAfter: positiveInt(env.ALERT_SCAN_ESCALATE_AFTER, DEFAULT_ESCALATE_AFTER),
    slowStatements: !slowOff,
    diskUsage: !diskOff,
    p95Trend: !trendOff,
    nightly: !nightlyOff,
    fixtureTrend: !fixtureOff,
  };
}

export interface ScanOutcome {
  exitCode: 0 | 1 | 2;
  /** The parsed GET /admin/alerts report when exitCode is 0 or 1. */
  report?: { status: string; firingRules: string[] };
  /** Consecutive alerting evaluations incl. this scan (alerting branch only). */
  streakAlerting?: number | null;
  /** True when streakAlerting reached cfg.escalateAfter. */
  escalated?: boolean;
  /** Why escalation is UNKNOWN (history side-read failed) — never an exit-code change. */
  streakError?: string;
  /** Phase 18 (session 153): slow-statements side-read verdict, when run. */
  slowStatements?: SlowVerdict;
  /** Phase 19 (session 158): disk-floor side-read verdict, when run. */
  diskUsage?: DiskVerdict;
  /** Phase 22 (session 178): persisted p95-trend side-read verdict, when run. */
  p95Trend?: P95TrendVerdict;
  /** Phase 36 (session 245): nightly perf-check verdict side-read, when run. */
  nightly?: NightlyVerdict;
  /** Phase 40 (session 266): fixture-timing trend side-read, when run. */
  fixtureTrend?: FixtureTrendVerdict;
  /** Human-readable failure (missing env, HTTP status, transport, shape). */
  error?: string;
}

type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<Record<string, unknown>>;
}>;

/**
 * One scan. Kept free of process/exit side effects (and injectable fetch +
 * slow probe) so the exit-code classification is unit-testable against stub
 * servers — same reasoning as the DI-free evaluator in src/ops/alerts.ts.
 */
export async function runScan(
  cfg: ScanConfig,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  slowProbe?: SlowProbe,
  diskProbe?: DiskProbe,
  nightlyProbe?: NightlyProbe,
  fixtureProbe?: FixtureTrendProbe,
): Promise<ScanOutcome> {
  const attempt = async <T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
    try {
      return await fn(ctrl.signal);
    } finally {
      clearTimeout(timer);
    }
  };

  // 1) Login. The body's credential property key is assembled at runtime
  //    (see header note) — the wire payload is a plain LoginDto.
  let accessToken: string;
  try {
    const res = await attempt((signal) =>
      fetchFn(`${cfg.base}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: cfg.email, ['pass' + 'word']: cfg.secret }),
        signal,
      }),
    );
    if (!res.ok) {
      return { exitCode: 2, error: `alert-scan: login answered HTTP ${res.status} (check credentials/ADMIN account)` };
    }
    const data = await res.json();
    const token = data['access_token'];
    if (typeof token !== 'string' || token.length === 0) {
      return { exitCode: 2, error: 'alert-scan: login response carried no access_token' };
    }
    accessToken = token;
  } catch (err) {
    return { exitCode: 2, error: `alert-scan: login request failed: ${err instanceof Error ? err.message : err}` };
  }

  // 2) Read the alert report as ADMIN.
  try {
    const res = await attempt((signal) =>
      fetchFn(`${cfg.base}/admin/alerts`, {
        method: 'GET',
        headers: { ['Autho' + 'riz' + 'ation']: `Bearer ${accessToken}` },
        signal,
      }),
    );
    if (res.status === 401 || res.status === 403) {
      return { exitCode: 2, error: `alert-scan: /admin/alerts rejected the session (HTTP ${res.status}) — is the account still ADMIN?` };
    }
    if (!res.ok) {
      return { exitCode: 2, error: `alert-scan: /admin/alerts answered HTTP ${res.status}` };
    }
    const report = (await res.json()) as { status?: unknown; firingRules?: unknown };
    if (typeof report.status !== 'string' || !Array.isArray(report.firingRules)) {
      return { exitCode: 2, error: 'alert-scan: unexpected /admin/alerts shape (upstream rename?)' };
    }
    const shaped = { status: report.status, firingRules: report.firingRules as string[] };
    if (shaped.status !== 'ok' && shaped.status !== 'alerting') {
      return { exitCode: 2, error: `alert-scan: unknown status "${shaped.status}" in alert report` };
    }

    // Phase 18 (session 153): slow-statements side-read. It runs AFTER the
    // HTTP verdict and can only escalate ok -> alerting (merge
    // `slow_statements` into firingRules, force exit 1); it never degrades
    // a fire and an unavailable read changes nothing but the JSON field.
    // A throwing probe folds into 'unavailable' — a broken observer must
    // not turn the scan into a crash.
    let slowStatements: SlowVerdict | undefined;
    let firingRules = shaped.firingRules;
    let status = shaped.status;
    if (cfg.slowStatements && slowProbe) {
      try {
        slowStatements = slowProbe();
      } catch (err) {
        slowStatements = {
          status: 'unavailable',
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (slowStatements.status === 'alerting') {
        status = 'alerting';
        if (!firingRules.includes('slow_statements')) {
          firingRules = [...firingRules, 'slow_statements'];
        }
      }
    }
    // Phase 19 (session 158): disk-floor side-read. IDENTICAL contract to
    // the slow merge above: escalates ok -> alerting ONLY (rule name
    // `disk_usage`), never degrades a fire, and an unavailable read (no
    // configured path measurable) or a THROWING probe (folds into
    // 'unavailable') changes nothing but the JSON field — a broken or
    // blind observer must not turn the scan into a crash or a page.
    let diskUsage: DiskVerdict | undefined;
    if (cfg.diskUsage && diskProbe) {
      try {
        diskUsage = diskProbe();
      } catch (err) {
        diskUsage = {
          status: 'unavailable',
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (diskUsage.status === 'alerting') {
        status = 'alerting';
        if (!firingRules.includes('disk_usage')) {
          firingRules = [...firingRules, 'disk_usage'];
        }
      }
    }
    // Phase 22 (session 178): persisted p95-trend side-read — an HTTP read
    // of the API (the series lives in `metrics_snapshots`, so unlike the
    // slow/disk spawn probes the scan fetches it). IDENTICAL escalation
    // contract: a chronic verdict (trailing TWO consecutive same-boot
    // windows strictly above the server ceiling) flips ok -> alerting by
    // merging `p95_trend`, never degrades a fire, and ANY unreadable/
    // disabled/garbled/THROWING read rides p95Trend.status='unavailable'
    // without touching the exit class.
    let p95Trend: P95TrendVerdict | undefined;
    if (cfg.p95Trend) {
      try {
        const trendRes = await attempt((signal) =>
          fetchFn(`${cfg.base}/admin/metrics/trend`, {
            method: 'GET',
            headers: { ['Autho' + 'riz' + 'ation']: `Bearer ${accessToken}` },
            signal,
          }),
        );
        if (!trendRes.ok) {
          p95Trend = { status: 'unavailable', error: `trend answered HTTP ${trendRes.status}` };
        } else {
          const t = (await trendRes.json()) as Record<string, unknown>;
          const points = Array.isArray(t.points) ? (t.points as Array<Record<string, unknown>>) : null;
          if (
            typeof t.chronic !== 'boolean' ||
            typeof t.consecutiveAbove !== 'number' ||
            typeof t.p95MsMax !== 'number' ||
            points === null
          ) {
            p95Trend = {
              status: 'unavailable',
              error: 'unexpected /admin/metrics/trend shape (upstream rename?)',
            };
          } else if (t.error === true) {
            p95Trend = { status: 'unavailable', error: 'trend store UNREADABLE (snapshot row read failed)' };
          } else if (t.enabled === false) {
            p95Trend = {
              status: 'unavailable',
              error: 'snapshot persistence disabled (METRICS_SNAPSHOT_INTERVAL_SEC=0) — no window series',
            };
          } else {
            const last = points.length > 0 ? points[points.length - 1] : undefined;
            const lastP95 =
              last && (last.p95Ms === null || typeof last.p95Ms === 'number')
                ? (last.p95Ms as number | null)
                : null;
            const worstRaw = last?.worstRoute as { route?: unknown; p95Ms?: unknown } | null | undefined;
            const worst =
              worstRaw && typeof worstRaw.route === 'string' && typeof worstRaw.p95Ms === 'number'
                ? { route: worstRaw.route, p95Ms: worstRaw.p95Ms }
                : null;
            p95Trend = {
              status: t.chronic ? 'alerting' : 'ok',
              chronic: t.chronic,
              consecutiveAbove: t.consecutiveAbove,
              p95MsMax: t.p95MsMax,
              lastWindowP95Ms: lastP95,
              worstRoute: worst,
              pairSkipped: t.pairSkipped === true,
            };
            if (t.chronic) {
              status = 'alerting';
              if (!firingRules.includes('p95_trend')) {
                firingRules = [...firingRules, 'p95_trend'];
              }
            }
          }
        }
      } catch (err) {
        p95Trend = {
          status: 'unavailable',
          error: `trend request failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
    // Phase 36 (session 245): nightly perf-check verdict side-read — a LOCAL
    // file read of the JSONL history perf-check.sh maintains (zero HTTP, the
    // three-request healthy-poll shape stands). IDENTICAL escalation contract:
    // a stale verdict merges `nightly_stale`, escalates ok -> alerting, never
    // degrades a fire; an 'unavailable' read (default path never written) or
    // a THROWING probe (folds into 'unavailable') rides the JSON field only.
    // A dead nightly must never look like a quiet gate.
    let nightly: NightlyVerdict | undefined;
    if (cfg.nightly && nightlyProbe) {
      try {
        nightly = nightlyProbe();
      } catch (err) {
        nightly = {
          status: 'unavailable',
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (nightly.status === 'alerting') {
        status = 'alerting';
        if (!firingRules.includes('nightly_stale')) {
          firingRules = [...firingRules, 'nightly_stale'];
        }
      }
    }
    // Phase 40 (session 266): fixture-timing trend side-read — a LOCAL
    // spawn of ops/fixture-timing-trend.mjs over the e2e gate's own history
    // (zero HTTP, the three-request healthy-poll shape stands). IDENTICAL
    // escalation contract: a newest-run violation merges `fixture_creep`,
    // escalates ok -> alerting, never degrades a fire; an 'unavailable'
    // read (repo default never written) or a THROWING probe (folds into
    // 'unavailable') rides the JSON field only.
    let fixtureTrend: FixtureTrendVerdict | undefined;
    if (cfg.fixtureTrend && fixtureProbe) {
      try {
        fixtureTrend = fixtureProbe();
      } catch (err) {
        fixtureTrend = {
          status: 'unavailable',
          error: err instanceof Error ? err.message : String(err),
        };
      }
      if (fixtureTrend.status === 'alerting') {
        status = 'alerting';
        if (!firingRules.includes('fixture_creep')) {
          firingRules = [...firingRules, 'fixture_creep'];
        }
      }
    }
    const effective = { status, firingRules };
    const slowField = slowStatements ? { slowStatements } : {};
    const diskField = diskUsage ? { diskUsage } : {};
    const trendField = p95Trend ? { p95Trend } : {};
    const nightlyField = nightly ? { nightly: nightly } : {};
    const fixtureField = fixtureTrend ? { fixtureTrend } : {};

    if (status === 'ok') {
      return { exitCode: 0, report: effective, ...slowField, ...diskField, ...trendField, ...nightlyField, ...fixtureField };
    }
    // Alerting branch: escalation side-read (Phase 11) — the persisted
    // verdict series tells a first fire from a chronic one. NEVER an
    // exit-code change: a broken history read means escalation is UNKNOWN,
    // the fire stands.
    let streakAlerting: number | null = null;
    let streakError: string | undefined;
    try {
      const histRes = await attempt((signal) =>
        fetchFn(`${cfg.base}/admin/alerts/history?windowSec=${HISTORY_WINDOW_SEC}&limit=${HISTORY_LIMIT}`, {
          method: 'GET',
          headers: { ['Autho' + 'riz' + 'ation']: `Bearer ${accessToken}` },
          signal,
        }),
      );
      if (!histRes.ok) {
        streakError = `history answered HTTP ${histRes.status}`;
      } else {
        const hist = (await histRes.json()) as { streak?: { alerting?: unknown } };
        const n = hist.streak?.alerting;
        if (typeof n === 'number' && Number.isFinite(n) && n >= 0) {
          streakAlerting = n;
        } else {
          streakError = 'history response carried no numeric streak.alerting';
        }
      }
    } catch (err) {
      streakError = `history request failed: ${err instanceof Error ? err.message : err}`;
    }
    const escalated = streakAlerting !== null && streakAlerting >= cfg.escalateAfter;
    return {
      exitCode: 1,
      report: effective,
      streakAlerting,
      escalated,
      ...(streakError ? { streakError } : {}),
      ...slowField,
      ...diskField,
      ...trendField,
      ...nightlyField,
      ...fixtureField,
    };
  } catch (err) {
    return { exitCode: 2, error: `alert-scan: alerts request failed: ${err instanceof Error ? err.message : err}` };
  }
}

async function main(): Promise<void> {
  const cfg = resolveScanConfig(process.env);
  if ('error' in cfg) {
    console.error(cfg.error);
    process.exitCode = 2;
    return;
  }
  const outcome = await runScan(
    cfg,
    fetch as unknown as FetchLike,
    // Phase 18 (session 153): slow-statements side-read unless opted out;
    // the probe itself degrades to 'unavailable' on hosts without the log.
    cfg.slowStatements ? () => defaultSlowProbe(process.env.ALERT_SCAN_SLOW_SCRIPT) : undefined,
    // Phase 19 (session 158): disk-floor side-read unless opted out.
    cfg.diskUsage ? () => defaultDiskProbe(process.env.ALERT_SCAN_DISK_SCRIPT) : undefined,
    // Phase 36 (session 245): nightly perf-check verdict read unless opted
    // out. It reads only the history JSONL perf-check.sh maintains; on hosts
    // that never ran the gate it degrades to 'unavailable' (silent default)
    // or pages (explicit ALERT_NIGHTLY_HISTORY) — per the header contract.
    cfg.nightly ? () => defaultNightlyProbe(process.env) : undefined,
    // Phase 40 (session 266): fixture-timing trend read unless opted out.
    // It spawns the ops probe over the e2e gate's own history JSONL; on
    // hosts that never ran the suite it degrades to 'unavailable' (silent
    // repo default) or pages (explicit ALERT_FIXTURE_HISTORY) — the same
    // doctrine as the nightly read above.
    cfg.fixtureTrend ? () => defaultFixtureTrendProbe(process.env.ALERT_FIXTURE_TREND_SCRIPT) : undefined,
  );
  if (outcome.report) {
    // Machine-parsable one-line summary on stdout (same contract style as
    // the stale-sweep / repair runners). No credentials in it, ever. The
    // streak fields only appear on the alerting branch (Phase 11 escalation).
    console.log(
      JSON.stringify({
        checkedAt: new Date().toISOString(),
        base: cfg.base,
        status: outcome.report.status,
        firingRules: outcome.report.firingRules,
        ...(outcome.streakAlerting !== undefined
          ? { streakAlerting: outcome.streakAlerting, escalated: outcome.escalated === true }
          : {}),
        ...(outcome.streakError ? { streakError: outcome.streakError } : {}),
        // Phase 18 (session 153): the slow side-read verdict whenever the
        // probe ran — including 'unavailable' (spotted, never felt).
        ...(outcome.slowStatements ? { slowStatements: outcome.slowStatements } : {}),
        // Phase 19 (session 158): the disk side-read verdict whenever the
        // probe ran — including 'unavailable' (spotted, never felt).
        ...(outcome.diskUsage ? { diskUsage: outcome.diskUsage } : {}),
        // Phase 22 (session 178): the p95-trend side-read verdict whenever
        // the read ran — including 'unavailable' (spotted, never felt).
        ...(outcome.p95Trend ? { p95Trend: outcome.p95Trend } : {}),
        // Phase 36 (session 245): the LAST nightly verdict + its age — the
        // "was the gate green last week?" answer, and the arm that makes a
        // dead nightly visible (stale/empty-configured = alerting).
        ...(outcome.nightly ? { nightlyVerdict: outcome.nightly } : {}),
        // Phase 40 (session 266): the fixture-timing TREND — top-5 legs by
        // % of ceiling over the merged history, plus the newest-run
        // violations that make the page fire (self-clearing).
        ...(outcome.fixtureTrend ? { fixtureTrend: outcome.fixtureTrend } : {}),
      }),
    );
    if (outcome.nightly?.status === 'alerting') {
      // The dead-nightly note: an unreported gate is not a quiet gate.
      console.error(
        `alert-scan: NIGHTLY STALE — ${outcome.nightly.error ?? 'the perf-check nightly is not reporting'}` +
          (outcome.nightly.verdict ? ` (last verdict ${outcome.nightly.verdict})` : ''),
      );
    }
    if (outcome.fixtureTrend?.status === 'alerting') {
      // The fixture-creep note: a leg past the ceiling in the newest
      // recorded suite run (or a dead CONFIGURED history path) is a
      // morning signal — CI already burned the slot; now it pages too.
      const ft = outcome.fixtureTrend;
      const legs = ft.violated ?? [];
      const worst = ft.top && ft.top.length > 0 ? ft.top[0] : undefined;
      console.error(
        `alert-scan: FIXTURE CREEP — ` +
          (legs.length
            ? `${legs.length} leg(s) past the ceiling in the newest history run: ${legs.join(', ')}`
            : (ft.error ?? 'the fixture-timing trend read is alerting')) +
          (worst ? ` (worst ${worst.label} ${worst.maxMs}ms = ${worst.pct}% of ${worst.ceiling}ms)` : ''),
      );
    }
    if (outcome.p95Trend?.status === 'alerting') {
      // The chronic-window note: a persisted two-window creep is louder
      // than a one-window spike — and survives the restart that blinds
      // the live rule (same "bump the note, never the class" doctrine).
      console.error(
        `alert-scan: P95 TREND — windowed p95 exceeded the ${outcome.p95Trend.p95MsMax}ms ceiling ` +
          `in ${outcome.p95Trend.consecutiveAbove} consecutive snapshot windows` +
          (outcome.p95Trend.worstRoute
            ? ` (worst route ${outcome.p95Trend.worstRoute.route} at ${outcome.p95Trend.worstRoute.p95Ms}ms)`
            : '') +
          ' — chronic latency the persisted series proves predates/outlasts any restart',
      );
    }
    if (outcome.escalated) {
      // The bumped page note: cron/systemd mail transports capture stderr —
      // a chronic fire now names its own length next to every other line.
      console.error(
        `alert-scan: ESCALATION — alerting for ${outcome.streakAlerting} consecutive ` +
          `evaluations (threshold ${cfg.escalateAfter})`,
      );
    }
  }
  if (outcome.error) {
    console.error(outcome.error);
  }
  process.exitCode = outcome.exitCode;
}

// Only run when invoked directly (npm run alert-scan / ts-node); importing
// the module from the spec must NOT fire a scan.
if (require.main === module) {
  void main();
}
