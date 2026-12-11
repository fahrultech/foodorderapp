#!/usr/bin/env node
/**
 * Session 161 - flake-net: a BOUNDED re-seed retry policy for the e2e suite.
 *
 * The suite ships a documented once-per-seed contract (DEVLOG): three specs
 * assert SEED-ABSOLUTE state and fail when state they do not own was
 * consumed earlier in the same seed lifetime:
 *   - admin.spec.ts            absolute user/restaurant/order counts
 *   - owner-analytics.spec.ts  the seeded gross-revenue fixture
 *   - zz-driver-portal.spec.ts consumes FO-SEED3's preparing state
 * Today such a failure is indistinguishable from a real regression in the
 * CI report. This runner draws the line EXECUTABLY:
 *
 *   1. Run the full suite once. The JSON report (playwright-report/
 *      results.json) stays the CANONICAL artifact for the session-106
 *      fixture-timing gate: the retry arm writes results-attempt2.json via
 *      the PW_JSON_OUTPUT override, so it never clobbers the full report.
 *   2. Green first pass => exit 0 (a completeness guard proves the net is
 *      ALIVE: every guarded spec must appear in the report, or the gate
 *      would be vacuously green - session-106/110 doctrine).
 *   3. Failures => retry ONLY when EVERY failed test lives in the guarded
 *      seed-absolute set. One cycle, never more: re-seed via `npm run seed`
 *      (full TRUNCATE reset, the dev-host re-run recipe) and re-run just
 *      the failed guarded spec files.
 *   4. The verdict ANNOTATION names the mechanism, so a re-seed rescue is
 *      never mistaken for a green regression suite, and a fresh-seed
 *      failure is called out as a genuine regression:
 *        retry GREEN => ::warning  "suite-contract once-per-seed state"
 *        retry RED   => ::error    "genuine regression (fresh seed did not fix it)"
 *      Everything else fails FAST with zero re-runs: unguarded failures,
 *      a nonzero exit with no parseable failed tests (config/webServer/
 *      infra crash), an unreadable report, or a broken re-seed.
 *
 * Real invocations are injected through deps so the whole decision table
 * is unit-testable with zero browsers (flake-net.test.mjs, run BEFORE this
 * file in the CI e2e job and in the api job's ops-selftests line).
 *
 * Env (rig overrides; CI runs with none set):
 *   FLAKE_NET_GUARDS        comma-separated guarded file names
 *   FLAKE_NET_ATTEMPT2_OUT  attempt-2 report path (default below)
 *   FLAKE_NET_SEED_CMD      shell command that re-seeds (default npm run seed)
 * Positional args pass through to the FIRST playwright invocation only
 * (local subset loops; the completeness guard is skipped when set).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The seed-absolute specs - the ONLY files a state failure may hide behind. */
export const GUARD_SPECS = Object.freeze([
  'admin.spec.ts',
  'owner-analytics.spec.ts',
  'zz-driver-portal.spec.ts',
]);

/** Report of the canonical first pass, whatever the reporter wrote. */
export const ATTEMPT1_REPORT = 'playwright-report/results.json';
export const ATTEMPT2_REPORT = 'playwright-report/results-attempt2.json';

const baseName = (file) => String(file || '').split(/[\\/]/).pop();

/**
 * Flatten a Playwright JSON report into failed tests + the set of spec
 * files that ran. A test counts as failed when its outcome is unexpected
 * or flaky, or any attempt result says failed/timedOut/interrupted.
 */
export function collectFailures(doc) {
  const failed = [];
  const seen = new Set();
  const visit = (suite, inheritFile) => {
    const file = baseName(suite.file ?? inheritFile);
    for (const spec of suite.specs || []) {
      const specFile = baseName(spec.file ?? file);
      for (const t of spec.tests || []) {
        if (specFile) seen.add(specFile);
        const statuses = (t.results || []).map((r) => r && r.status);
        const bad =
          t.status === 'unexpected' ||
          t.status === 'flaky' ||
          statuses.includes('failed') ||
          statuses.includes('timedOut') ||
          statuses.includes('interrupted');
        if (bad) failed.push({ file: specFile, title: spec.title ?? '' });
      }
    }
    for (const child of suite.suites || []) visit(child, file);
  };
  for (const s of (doc && doc.suites) || []) visit(s, undefined);
  return { failed, seen };
}

/**
 * Session 198 (Phase 25 #1 evidence channel) - failure EXCERPTS as
 * annotations. The Actions job LOG and the playwright-report ARTIFACT both
 * need repo auth (403/401 proven on the red pair), while check-run
 * annotations are anonymously GETtable (the bundle-gate channel since
 * session 110). Until now a red run only named the FAILED FILES - the pair
 * under investigation (zz-restaurant-eta + zz-tracking-polish) went 5 red /
 * 5 green across runs 273-284 with nobody able to read WHY. This extractor
 * turns each failed test into a one-line ::error carrying file, spec title
 * and the first non-empty line of its real error text (multi-line matcher
 * output collapses to one line; control/newline characters are stripped so
 * no line can forge a second workflow command), capped so the verdict
 * annotation above it never gets pushed out by GitHub's ~10-annotation
 * ceiling. Pure function of the doc, so flake-net.test.mjs unit-tables it
 * with zero browsers.
 */
const EXCERPT_MAX_CHARS = 360;
export const EXCERPT_LIMIT = 8;

/** Collapse any error payload to one safe annotation line (null if empty). */
export function excerptLine(message) {
  if (typeof message !== 'string') return null;
  // strip control chars (incl. \r \n \t and the ANSI escape \x1b Playwright
  // colors can emit), collapse runs of spaces, trim
  const flat = message
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  if (!flat) return null;
  // ' [...]' is a 6-char marker: keep total <= EXCERPT_MAX_CHARS.
  return flat.length > EXCERPT_MAX_CHARS ? `${flat.slice(0, EXCERPT_MAX_CHARS - 6)} [...]` : flat;
}

/**
 * Failed-test excerpts from a Playwright JSON report: [{ file, title, text }]
 * for tests collectFailures would flag, in report order, capped at limit.
 * Tests whose report carries NO readable error text are skipped silently
 * (the file-level verdict line already names them) - exactly what keeps the
 * pre-session-198 fakeDoc table byte-unchanged.
 */
export function collectFailureExcerpts(doc, limit = EXCERPT_LIMIT) {
  const out = [];
  const push = (entry) => {
    if (out.length < limit) out.push(entry);
  };
  const visit = (suite, inheritFile) => {
    const file = baseName(suite.file ?? inheritFile);
    for (const spec of suite.specs || []) {
      const specFile = baseName(spec.file ?? file);
      for (const t of spec.tests || []) {
        const results = t.results || [];
        const bad =
          t.status === 'unexpected' ||
          t.status === 'flaky' ||
          results.some((r) => r && ['failed', 'timedOut', 'interrupted'].includes(r.status));
        if (!bad) continue;
        // First attempt that carries any error text wins; retries repeat it.
        let text = null;
        for (const r of results) {
          for (const e of (r && r.errors) || []) {
            text = excerptLine(e && e.message);
            if (text) break;
          }
          if (text) break;
        }
        if (text) push({ file: specFile, title: spec.title ?? '', text });
      }
      if (out.length >= limit) return;
    }
    for (const child of suite.suites || []) {
      visit(child, file);
      if (out.length >= limit) return;
    }
  };
  for (const s of (doc && doc.suites) || []) visit(s, undefined);
  return out;
}

/**
 * Emit the excerpts as ::error annotations after a verdict line, sharing one
 * `shown x/y` budget note so a capped set never masquerades as complete.
 */
function annotateExcerpts(line, doc) {
  const all = collectFailureExcerpts(doc, Infinity);
  const shown = collectFailureExcerpts(doc, EXCERPT_LIMIT);
  for (const x of shown) {
    line('error', `e2e failure :: ${x.file} :: ${x.title} :: ${x.text}`);
  }
  if (all.length > shown.length) {
    line('error', `e2e failure excerpts capped at ${shown.length} of ${all.length} failed tests with error text`);
  }
}

/**
 * The whole policy, dependency-free. deps:
 *   runPlaywright(args, extraEnv) -> { code, doc }   doc: parsed report or null
 *   seed()                        -> { ok, detail }
 *   emit(level, message)                            workflow-command sink
 *   guards (default GUARD_SPECS), attempt1Args (default []),
 *   attempt2Out (default ATTEMPT2_REPORT)
 * Returns the process exit code.
 */
export function runFlakeNet(deps) {
  const guards = deps.guards ?? GUARD_SPECS;
  const attempt1Args = deps.attempt1Args ?? [];
  const attempt2Out = deps.attempt2Out ?? ATTEMPT2_REPORT;
  const { runPlaywright, seed, emit } = deps;

  const line = (level, msg) => emit(level, msg);

  const a1 = runPlaywright(attempt1Args, {});
  const r1 = a1.doc ? collectFailures(a1.doc) : null;

  if (a1.code === 0 && (!r1 || r1.failed.length === 0)) {
    if (attempt1Args.length === 0) {
      const missing = guards.filter((g) => r1 && !r1.seen.has(g));
      if (missing.length > 0) {
        line('error', `flake-net: guard spec(s) never ran in the full-suite report (${missing.join(', ')}) - the net is vacuous. Renamed or filtered away?`);
        return 1;
      }
      console.log(`flake-net: attempt 1 green (${r1 ? r1.seen.size : 0} spec files) - no re-seed retry needed`);
    } else {
      console.log('flake-net: attempt 1 green on a FILTERED run - completeness guard skipped by design');
    }
    return 0;
  }

  if (!a1.doc) {
    line('error', `flake-net: playwright exited ${a1.code} and the JSON report is unreadable - infrastructure failure, NOT retried`);
    return 1;
  }
  if (r1.failed.length === 0) {
    line('error', `flake-net: playwright exited ${a1.code} with ZERO failed tests in the report (global/config/webServer crash) - not state, NOT retried`);
    // session 198: the crash text lives at the report ROOT (doc.errors),
    // not under any spec - surface it on the same anonymous channel.
    for (const e of (a1.doc.errors || []).slice(0, 4)) {
      const text = excerptLine(e && e.message);
      if (text) line('error', `e2e crash :: ${text}`);
    }
    return 1;
  }

  const files1 = [...new Set(r1.failed.map((f) => f.file))].sort();
  const outside = files1.filter((f) => !guards.includes(f));
  if (outside.length > 0) {
    line('error', `flake-net: failure(s) outside the seed-absolute guard set (${outside.join(', ')}) - genuine failure, no re-seed (bounded policy)`);
    // session 198: the anonymous evidence channel - file names alone could
    // not root-cause the CI red pair; ship the per-test error excerpts.
    annotateExcerpts(line, a1.doc);
    return 1;
  }

  line('warning', `flake-net: attempt 1 failed ONLY in seed-absolute specs (${files1.join(', ')}) - re-seeding and retrying them ONCE`);
  const s = seed();
  if (!s.ok) {
    line('error', `flake-net: re-seed FAILED (${s.detail}) - attempt-1 red stands, no retry attempted`);
    return 1;
  }

  const a2 = runPlaywright(files1.map((f) => `tests/${f}`), { PW_JSON_OUTPUT: attempt2Out });
  if (!a2.doc) {
    line('error', `flake-net: retry report unreadable (${attempt2Out}) - cannot prove the retry, staying RED (exit ${a2.code})`);
    return 1;
  }
  const r2 = collectFailures(a2.doc);
  if (a2.code === 0 && r2.failed.length === 0) {
    line('warning', `flake-net: RE-SEED RETRY GREEN - ${files1.join(', ')} passed against a fresh seed: the attempt-1 failure was the documented once-per-seed suite contract, NOT a regression`);
    return 0;
  }
  const files2 = [...new Set(r2.failed.map((f) => f.file))].sort();
  line('error', `flake-net: RE-SEED RETRY STILL FAILED (${files2.join(', ') || 'no parseable retry failure'}) - GENUINE REGRESSION: a fresh seed did not fix it (retry exit ${a2.code})`);
  // session 198: same channel for the retry arm - after the re-seed these
  // are the failures a fresh database cannot explain away.
  annotateExcerpts(line, a2.doc);
  return 1;
}

/* ---------------------------------------------------------------- runner */

/**
 * Wrap a playwright runner so the canonical attempt-1 report SURVIVES the
 * retry. The html reporter wipes its output folder at the START of every
 * invocation — a live arm-B run (session 161) showed the retry deleting
 * the full-suite results.json the fixture-timing gate reads. Pure io is
 * injected so this is unit-testable without spawning anything.
 */
export function preservingRun(innerRun, canonicalPath, io = { existsSync, readFileSync, writeFileSync }) {
  return (args, extraEnv) => {
    const isRetry = Boolean(extraEnv && extraEnv.PW_JSON_OUTPUT);
    const keep = isRetry && io.existsSync(canonicalPath) ? io.readFileSync(canonicalPath) : null;
    const res = innerRun(args, extraEnv);
    if (keep !== null) io.writeFileSync(canonicalPath, keep);
    return res;
  };
}

function defaultDeps(attempt1Args) {
  const guardsRaw = (process.env.FLAKE_NET_GUARDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const attempt2Out = process.env.FLAKE_NET_ATTEMPT2_OUT || ATTEMPT2_REPORT;
  const parse = (p) => {
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };
  const innerRun = (args, extraEnv) => {
    const res = spawnSync('npx', ['playwright', 'test', ...args], {
      cwd: HERE,
      stdio: 'inherit',
      env: { ...process.env, ...extraEnv },
    });
    const out = extraEnv.PW_JSON_OUTPUT || ATTEMPT1_REPORT;
    return { code: res.status ?? 1, doc: parse(isAbsolute(out) ? out : join(HERE, out)) };
  };
  return {
    guards: guardsRaw.length ? guardsRaw : GUARD_SPECS,
    attempt1Args,
    attempt2Out,
    runPlaywright: preservingRun(innerRun, join(HERE, ATTEMPT1_REPORT)),
    seed() {
      const cmd = process.env.FLAKE_NET_SEED_CMD;
      const res = cmd
        ? spawnSync(cmd, { cwd: join(HERE, '..', 'apps', 'api'), shell: true, stdio: 'inherit' })
        : spawnSync('npm', ['run', 'seed'], { cwd: join(HERE, '..', 'apps', 'api'), stdio: 'inherit' });
      return { ok: (res.status ?? 1) === 0, detail: `exit ${res.status}` };
    },
    emit(level, msg) {
      console.log(`::${level} title=flake-net::${msg}`);
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  process.exit(runFlakeNet(defaultDeps(process.argv.slice(2))));
}
