#!/usr/bin/env bash
# FoodOrder SCHEDULED PERF REGRESSION check — cron/systemd entrypoint
# (Phase 13 Test item, session 124; GUEST READ ARM folded in session 182,
# Phase 23 #1).
#
# Runs TWO k6 arms against a THROWAWAY instance: the WRITE LADDER
# (ops/load-test-write.js: anonymous cached browse -> signup -> order create
# -> payment intent -> capture -> receipt / next-statuses / buy-again
# post-checkout reads) and the GUEST READ arm (ops/load-test-guest.js:
# anonymous fixture orders paid via the rt ladder in setup, then a PURE-READ
# iteration over the contactEmail / rt / rt-payments-list rungs). Fresh
# scratch DB on the full migration chain + seed, production build on a
# dedicated port, limiter buckets relaxed boot-time only on this instance.
# The verdict comes from ops/perf-check.analyze.mjs (--arm write|guest: k6
# exit code + summary-JSON rules per arm) plus an exact DB cross-check PER
# ARM — "baselines drift" is caught by this runner, not by memory (session
# 121's write numbers and session 181's guest numbers are the reference in
# docs/PERFORMANCE.md).
#
# Exit codes mirror the alert-scan doctrine (session 86):
#   0 = green      — both arms completed, p95 inside the ceiling, DB truth
#                    exact for each arm
#   1 = REGRESSION — latency/counter/arithmetic/threshold rule violated on
#                    ANY arm OR the rows a run wrote disagree with the k6
#                    counters (cron MAILTO / OnFailure= notifies)
#   2 = rig broken — prereqs missing, build/seed/boot failure, k6 aborted or
#                    crashed, unreadable summary, psql unreachable (a dead
#                    smoke detector must never page like a fire — and must
#                    never report green either)
#
# What is deliberately NOT asserted here: full-run statements-per-request
# (needs the query-logger ALTER-before-boot windowing of session 79/104 — a
# manual follow-up, not a nightly gate) and the TTL=0 control arm (session
# 121 established it as a one-off A/B; the scheduled check guards ONE arm:
# the shipped defaults, which is what production runs). The exception is
# the CRAWL surface (session 241): the guest arm's sitemap/robots legs ride
# a scratch `next start`, and the SITEMAP_TTL_SEC snapshot's amortization is
# GATED — the API access lines carry the exact walk-shape query, so the rig
# counts walk fetches in the arm window and the analyzer demands the
# arithmetic (cold walk in, N legs out; no SQL-log tampering needed, the
# fetch count is the statement-count proxy pinned at 2-3 stmts/hop by
# pagination-stability.http.spec.ts). A TTL=0 live-control then proves the
# grep is not vacuously green.
#
# Env knobs (all optional):
#   PERF_CHECK_PORT        throwaway API port        (default 4110)
#   PERF_CHECK_DB          scratch database name     (default foodorder_perfcheck)
#   PERF_CHECK_PROFILE     k6 profile                (default smoke; load = full ladder)
#   PERF_CHECK_ARM         write | guest | both      (default both)
#   PERF_CHECK_GUEST_FIXTURES  guest arm fixture count 1..12 (default 4)
#   PERF_CHECK_INFLATE_RESTAURANTS  insert N synthetic restaurants right after
#                          the seed (default 0 = nightly behavior byte-identical).
#                          Scaled one-off arm (Phase 36 #3): 45 lands 51 rows
#                          over the 6-row seed = TWO sitemap-walk pages, so the
#                          amortization gate's pages arm runs live past pages=1.
#                          Ceiling drill (Phase 37 #5): 2004 lands 2010 rows
#                          ABOVE the walk ceiling (TRUNC_CEILING below) — the
#                          guest arm then ALSO runs the live truncation drill
#                          (SITEMAP_LIST_TRUNCATED on the real web stdout tail
#                          + the ops/web-log-scan CRITICAL verdict reading it).
#                          rating 1.0 keeps the guest bootstrap ids[0] pick on
#                          the seeded 4.9 menu restaurant (sort=rating DESC).
#   PERF_CHECK_WEB         1 = crawl gate with a scratch next start (DEFAULT),
#                          0 = legacy guest arm without WEB_URL (pre-241 shape)
#   PERF_CHECK_WEB_PORT    throwaway web port        (default 4121)
#   PERF_CHECK_SITEMAP_TTL_SEC  snapshot TTL the scratch web boots with
#                          (default 600 = the shipped default — the gate
#                          guards production behavior; tighten e.g. to 2 to
#                          watch the amortization ceiling fire)
#   PERF_CHECK_CRAWL_CONTROL  live-control sitemap fetches 1..12 (default 4)
#   PERF_CHECK_WALK_FETCH_MAX  override of the amortization ceiling (the
#                          --p95-max analogue: set 0 to prove the gate reds)
#   PERF_CHECK_WEB_DIST    scratch web distDir NAME (default .next-perf — the
#                          IGNORED apps/web sibling; must stay appDir-relative:
#                          Next 15.5 breaks on both absolute and ../ distDir)
#   PERF_CHECK_WEB_CACHE   fingerprint marker dir  (default ~/.cache/foodorder/perf-web —
#                          holds ONLY BUILDINFO now; the dist itself is the
#                          .next-perf dir above, so the repo stays clean via
#                          .gitignore while types resolve like the default build)
#   PERF_CHECK_P95_MS_MAX  p95 latency ceiling (ms)  (default 120, ~7x the smoke baseline)
#   PERF_CHECK_MIN_ITERS   below this the sample is unjudgeable (default 5)
#   PERF_CHECK_RATE_MAX    boot-time RATE_LIMIT_*_MAX (default 20000)
#   PERF_CHECK_K6_IMAGE    container image           (default grafana/k6:latest)
#   PERF_CHECK_BUILD       1 = nest build first (default), 0 = reuse dist/
#   PERF_CHECK_KEEP_DB     1 = leave the scratch DB for postmortems (default 0)
#   PERF_CHECK_HISTORY     nightly-verdict JSONL (default
#                          $HOME/.cache/foodorder/perf-check-history.jsonl).
#                          One compact line per run (EVERY exit, incl.
#                          rig-broken), pruned inline to the last 20 — the
#                          RUN_DIR is a mktemp dir pruned in 24 h, this path
#                          is the durable "was the gate green last week?"
#                          record (Phase 36 #4, session 245). Session 248
#                          (Phase 37 #2) adds p95Write/p95Guest to each line
#                          (null on pre-248 records) and finish() reads the
#                          file back through ops/perf-check-trend.mjs,
#                          printing the streak + per-profile p95 table on
#                          stderr after every run. Write failures
#                          WARN on stderr and NEVER move the verdict (the
#                          session-110 trend-plumbing contract). Under
#                          systemd use an ABSOLUTE path via Environment= —
#                          the alert-scan unit reads the SAME file, so the
#                          two units must agree on it; ops/alert-scan.sh
#                          exposes the matching ALERT_NIGHTLY_HISTORY knob.
#   ENV_FILE               api env file (default apps/api/.env)
#   PERF_CHECK_LOCK        lock file (default /tmp/foodorder-perf-check.lock)
#
# Usage:
#   ops/perf-check.sh                     # both smoke arms, ~2.5 min end to end
#   PERF_CHECK_PROFILE=load ops/perf-check.sh   # full ladder + full guest arm
#   PERF_CHECK_ARM=write ops/perf-check.sh      # session-124 gate exactly
#   PERF_CHECK_WEB=0 ops/perf-check.sh          # pre-241 guest shape
# The scratch DATABASE_URL is derived from ENV_FILE at runtime; credentials
# never appear in this file, in argv, or in the report. The guest arm's rt
# minting rides the target's JWT secret through a 0600 --env-file temp
# (mktemp, deleted right after the run) — never argv, never the repo.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
API_DIR="$REPO_ROOT/apps/api"
ENV_FILE="${ENV_FILE:-$API_DIR/.env}"

PORT="${PERF_CHECK_PORT:-4110}"
SCRATCH_DB="${PERF_CHECK_DB:-foodorder_perfcheck}"
PROFILE="${PERF_CHECK_PROFILE:-smoke}"
ARM="${PERF_CHECK_ARM:-both}"
GFIX="${PERF_CHECK_GUEST_FIXTURES:-4}"
INFLATE="${PERF_CHECK_INFLATE_RESTAURANTS:-0}"
WEB_GATE="${PERF_CHECK_WEB:-1}"
WEB_PORT="${PERF_CHECK_WEB_PORT:-4121}"
SITEMAP_TTL="${PERF_CHECK_SITEMAP_TTL_SEC:-600}"
CRAWL_CTRL_K="${PERF_CHECK_CRAWL_CONTROL:-4}"
WALK_MAX="${PERF_CHECK_WALK_FETCH_MAX:-}"
# The scratch web build (session 241): distDir is appDir-RELATIVE by
# necessity — Next 15.5 CONCATENATES even an absolute distDir under the app
# dir (`path.join(dir, config.distDir)`, build/index.js:406 — live-caught:
# an absolute NEXT_DIST_DIR built 212 MB into apps/web/home/...) and a
# `../`-escape puts the generated types outside the node_modules tree,
# breaking metadata type resolution (live-caught: "Cannot find module
# next/dist/lib/metadata/types/metadata-interface.js"). So the build lands
# in the IGNORED apps/web/.next-perf sibling of .next — proven resolution,
# repo-clean via .gitignore. The fingerprint marker rides ~/.cache (it must
# survive dist pruning).
WEB_DIST_NAME="${PERF_CHECK_WEB_DIST:-.next-perf}"
WEB_DIST_DIR="$REPO_ROOT/apps/web/$WEB_DIST_NAME"
WEB_CACHE="${PERF_CHECK_WEB_CACHE:-$HOME/.cache/foodorder/perf-web}"
P95_MAX="${PERF_CHECK_P95_MS_MAX:-120}"
MIN_ITERS="${PERF_CHECK_MIN_ITERS:-5}"
RATE_MAX="${PERF_CHECK_RATE_MAX:-20000}"
K6_IMAGE="${PERF_CHECK_K6_IMAGE:-grafana/k6:latest}"
DO_BUILD="${PERF_CHECK_BUILD:-1}"
KEEP_DB="${PERF_CHECK_KEEP_DB:-0}"
LOCK_FILE="${PERF_CHECK_LOCK:-/tmp/foodorder-perf-check.lock}"
# Nightly-verdict history (Phase 36 #4, session 245): stable path surviving
# the TMPDIR pruning of RUN_DIR. HOME unset AND no explicit knob -> empty ->
# the append degrades to a warning (never a crash, never a verdict move).
HISTORY_FILE="${PERF_CHECK_HISTORY:-${HOME:+$HOME/.cache/foodorder/perf-check-history.jsonl}}"
HISTORY_MAX=20

# The exact API access-line fragment of the sitemap page walk (every hop is
# `GET /api/restaurants?limit=50&page=N -> <status>`). MIRRORS
# ops/load-test.lib.mjs
# SITEMAP_WALK_QUERY + apps/web/app/sitemap.ts — the ops contract test pins
# all three byte-equal, so a product-side PAGE_LIMIT move reds the selftest
# instead of silently vacuating the amortization gate.
WALK_GREP='GET /api/restaurants?limit=50&page='

# Mirrors of the product walk bound (apps/web/lib/sitemap-snapshot.ts
# PAGE_LIMIT x MAX_PAGES = the crawl feed's hard row ceiling). The ceiling
# drill below activates when the inflated corpus exceeds it; the contract
# selftest pins ALL THREE literals against the product source, so a bound
# move reds the selftest instead of silently skipping the drill.
TRUNC_PAGE_LIMIT=50
TRUNC_MAX_PAGES=40
TRUNC_CEILING=$((TRUNC_PAGE_LIMIT * TRUNC_MAX_PAGES))

RUN_ID="perf124-$$-$(date +%s)"
RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/foodorder-perfcheck-XXXXXX")"
LOG="$RUN_DIR/api.log"
K6LOG="$RUN_DIR/k6.log"
SUMMARY="$RUN_DIR/k6-summary.json"
G_K6LOG="$RUN_DIR/k6-guest.log"
G_SUMMARY="$RUN_DIR/k6-guest-summary.json"
API_PID=""
DB_CREATED=0
CROSSCHECK="skipped"
GUEST_CROSSCHECK="skipped"
G_ANALYZE_JSON=""
EXTRA_REASONS=""
GUEST_EXTRA_REASONS=""
# Crawl-gate state (session 241): skipped until the scratch web is up.
CRAWL_CONTROL="skipped"
WALK_FETCHES=""
SNAP_STORES=""
CRAWL_PAGES=""
ARM_SECONDS=""
WEB_PID=""

log()  { echo "perf-check: $*" >&2; }
RIG=2  # current failure classification until proven otherwise

# One compact JSONL line per run appended to a stable path (Phase 36 #4).
# Derives the record FROM the full verdict JSON so the two can never drift.
# Best-effort by contract (session 110 doctrine): every failure prints a
# WARNING and NEVER moves the exit code. The prune-rewrite goes through a
# temp file + mv so an interrupted write cannot truncate the history.
history_append() { # $1 = full verdict JSON (single line)
  if [[ -z "$HISTORY_FILE" ]]; then
    log "WARNING: nightly history skipped (PERF_CHECK_HISTORY unset and HOME empty)"
    return
  fi
  local rec dir tmp
  # Session 248 (Phase 37 #2): the record also carries the two arm p95s so
  # the trend viewer has a series to read; pre-248 lines simply yield null
  # samples there. Single-source derivation from the verdict JSON stands.
  rec="$(jq -c '{ts: .rig.finishedAt, runId, verdict, exitCode, arms: .rig.arms,
                 profile: .rig.profile, reasons,
                 p95Write: (.analyze.facts.p95Ms? // null),
                 p95Guest: (.guestAnalyze.facts.p95Ms? // null)}' <<<"$1" 2>/dev/null)" || rec=""
  if [[ -z "$rec" ]]; then
    log "WARNING: nightly history skipped (record extraction failed)"
    return
  fi
  dir="$(dirname "$HISTORY_FILE")"
  if ! mkdir -p "$dir" 2>/dev/null; then
    log "WARNING: nightly history skipped (cannot create $dir)"
    return
  fi
  tmp="$HISTORY_FILE.tmp.$$"
  if { { tail -n $((HISTORY_MAX - 1)) "$HISTORY_FILE" 2>/dev/null || true;
        printf '%s\n' "$rec"; } >"$tmp"; } 2>/dev/null \
     && mv "$tmp" "$HISTORY_FILE" 2>/dev/null; then
    log "nightly history: appended to $HISTORY_FILE ($(wc -l <"$HISTORY_FILE")/cap $HISTORY_MAX)"
  else
    rm -f "$tmp"
    log "WARNING: nightly history skipped (write failed to $HISTORY_FILE)"
  fi
}

# One-line JSON verdict to stdout, then exit with the doctrine code.
finish() { # $1=code $2=verdict $3..=extra reasons (appended)
  local code="$1" verdict="$2"; shift 2
  local reasons="$*"
  ANALYZE_JSON="${ANALYZE_JSON:-}"
  local verdict_json
  verdict_json="$(jq -n \
    --arg verdict "$verdict" --argjson code "$code" \
    --arg runId "$RUN_ID" --arg db "$SCRATCH_DB" --arg port "$PORT" \
    --arg profile "$PROFILE" --arg image "$K6_IMAGE" --arg arms "$ARM" \
    --arg started "$RUN_START" --arg finished "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    --arg logDir "$RUN_DIR" --arg crosscheck "$CROSSCHECK" \
    --arg guestCrosscheck "$GUEST_CROSSCHECK" \
    --arg guestAnalyze "${G_ANALYZE_JSON:-{\}}" \
    --arg crawlControl "$CRAWL_CONTROL" \
    --arg seedOrders "${SEED_ORDERS:-}" --arg anchor "${SEED_ANCHOR:-}" \
    --arg analyze "${ANALYZE_JSON:-{\}}" --arg reasons "$reasons" \
    '{verdict: $verdict, exitCode: $code, runId: $runId, rig:
        {db: $db, port: ($port|tonumber), profile: $profile, k6Image: $image,
         arms: $arms, startedAt: $started, finishedAt: $finished, logDir: $logDir,
         seededOrders: (if ($seedOrders|length) > 0 then $seedOrders else null end),
         windowAnchor: (if ($anchor|length) > 0 then $anchor else null end)},
      analyze: ($analyze|fromjson? // {}), dbCrosscheck: $crosscheck,
      guestAnalyze: ($guestAnalyze|fromjson? // {}),
      guestDbCrosscheck: $guestCrosscheck,
      crawlControl: (if ($crawlControl|length) > 0 then $crawlControl else null end),
      reasons: ($reasons | split("; ") | map(select(length > 0)))}')"
  printf '%s\n' "$verdict_json"
  history_append "$verdict_json"
  # Session 248 (Phase 37 #2): read the history back as a series — verdict
  # streak + per-profile p95 min/med/max — straight after the append so the
  # nightly log answers "green last week AND trending how?". Best-effort by
  # the same session-110 contract as history_append: every failure prints a
  # stderr WARNING and NEVER moves the doctrine exit code; the table rides
  # stderr (log()) so the stdout verdict-JSON contract is untouched.
  if [[ -n "$HISTORY_FILE" && -f "$REPO_ROOT/ops/perf-check-trend.mjs" ]] \
     && command -v node >/dev/null 2>&1; then
    local trend_out trend_rc
    trend_out="$(node "$REPO_ROOT/ops/perf-check-trend.mjs" "$HISTORY_FILE" 2>/dev/null)"
    trend_rc=$?
    if [[ $trend_rc -eq 0 ]]; then
      while IFS= read -r trend_line; do
        [[ -n "$trend_line" ]] && log "trend: $trend_line"
      done <<<"$trend_out"
    else
      log "WARNING: nightly trend skipped (reader exit $trend_rc)"
    fi
  fi
  case "$code" in
    0) log "GREEN — all gated arms within baseline ceilings" ;;
    1) log "REGRESSION — see reasons above" ;;
    *) log "RIG BROKEN — no verdict is trustworthy" ;;
  esac
  exit "$code"
}

fail2() { # rig-broken with a named reason
  local reason="$*"
  log "rig-broken: $reason"
  finish 2 rig-broken "$reason"
}

cleanup() {
  [[ -n "${GUESTENV:-}" ]] && rm -f "$GUESTENV"
  if [[ -n "${WEB_PID:-}" ]] || [[ -n "$(web_listener_pid)" ]]; then
    kill_web
    log "stopped scratch web (crawl gate)"
  fi
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$API_PID" 2>/dev/null || break; sleep 0.5; done
    kill -9 "$API_PID" 2>/dev/null
    log "stopped scratch API (pid $API_PID)"
  fi
  if [[ "$DB_CREATED" == 1 && "$KEEP_DB" != 1 ]] && pgadmin -c "SELECT 1" >/dev/null 2>&1; then
    pgadmin -c "DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)" >/dev/null 2>&1 \
      && log "dropped scratch DB $SCRATCH_DB" \
      || log "WARNING: could not drop scratch DB $SCRATCH_DB (kept for manual cleanup)"
  fi
}
trap cleanup EXIT

# psql as the postgres superuser: the foodorder role lacks CREATEDB, and a
# timer running as root has no sudo need (runuser); a human gets sudo -n.
pgadmin() {
  if [[ "$(id -u)" == "0" ]]; then
    runuser -u postgres -- psql -X -q "$@"
  else
    sudo -n -u postgres psql -X -q "$@"
  fi
}
# psql against the scratch DB via the derived connection URL (creds never
# echoed: the value is only ever an expansion of the sourced one).
pscratch() { psql -X -tA "$PERF_DB_URL" "$@"; }

# ---------------------------------------------------------------------------
# Scratch WEB helpers (session 241, Phase 35 #4) — defined early so the
# cleanup trap can always call kill_web, even on an early rig-broken exit.
# The listener, not the npx wrapper, holds the port (session 237 trap: the
# wrapper kill leaves next-server serving a STALE build) — every teardown
# goes through web_listener_pid.
# ---------------------------------------------------------------------------
web_listener_pid() {
  ss -ltnp 2>/dev/null | awk -v port="$WEB_PORT" '$4 ~ (":" port "$") { print $NF; exit }' \
    | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2
}

start_web() { # $1 = SITEMAP_TTL_SEC, $2 = log file; returns 0 once /robots.txt answers
  ( cd "$REPO_ROOT/apps/web" \
    && exec env NEXT_DIST_DIR="$WEB_DIST_NAME" SITEMAP_TTL_SEC="$1" \
       npx next start -p "$WEB_PORT" ) >"$2" 2>&1 &
  WEB_PID=$!
  local _
  for _ in $(seq 1 90); do
    kill -0 "$WEB_PID" 2>/dev/null || return 1
    # Readiness on robots.txt ONLY: it never triggers the page walk, so the
    # cold walk stays inside the measured arm window (liveness floor).
    if curl -fsS --max-time 3 "http://127.0.0.1:${WEB_PORT}/robots.txt" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

kill_web() {
  local lp
  lp="$(web_listener_pid)"
  [[ -n "$lp" ]] && kill "$lp" 2>/dev/null
  [[ -n "${WEB_PID:-}" ]] && kill "$WEB_PID" 2>/dev/null
  local _
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    [[ -z "$(web_listener_pid)" ]] && break
    sleep 0.5
  done
  lp="$(web_listener_pid)"
  [[ -n "$lp" ]] && kill -9 "$lp" 2>/dev/null
  WEB_PID=""
}

# ---------------------------------------------------------------------------
# Preflight (everything before this point is side-effect free)
# ---------------------------------------------------------------------------
RUN_START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

command -v node  >/dev/null || fail2 "node not found in PATH"
command -v jq    >/dev/null || fail2 "jq not found in PATH"
command -v curl  >/dev/null || fail2 "curl not found in PATH"
command -v psql  >/dev/null || fail2 "psql not found in PATH"
command -v npm   >/dev/null || fail2 "npm not found in PATH"
[[ -d "$API_DIR" ]]        || fail2 "$API_DIR not found"
[[ -f "$ENV_FILE" ]]       || fail2 "$ENV_FILE not found (scratch DB URL is derived from it)"
[[ -f "$REPO_ROOT/ops/load-test-write.js" ]] || fail2 "ops/load-test-write.js missing"
[[ "$ARM" =~ ^(write|guest|both)$ ]] || fail2 "PERF_CHECK_ARM '$ARM' is not write|guest|both"
[[ "$GFIX" =~ ^([1-9]|1[0-2])$ ]] \
  || fail2 "PERF_CHECK_GUEST_FIXTURES '$GFIX' is not an integer 1..12 (the guest arm clamps identically — a drifted count would fabricate the arithmetic FAIL)"
[[ "$INFLATE" =~ ^[0-9]{1,4}$ ]] \
  || fail2 "PERF_CHECK_INFLATE_RESTAURANTS '$INFLATE' is not an integer 0..9999"
if [[ "$ARM" != write ]]; then
  [[ -f "$REPO_ROOT/ops/load-test-guest.js" ]] || fail2 "ops/load-test-guest.js missing"
fi
# Crawl gate preflight (session 241) — side-effect-free, like everything here.
if [[ "$ARM" != write && "$WEB_GATE" != 0 && "$WEB_GATE" != 1 ]]; then
  fail2 "PERF_CHECK_WEB '$WEB_GATE' is not 0|1"
fi
if [[ "$ARM" != write && "$WEB_GATE" == 1 ]]; then
  # git powers the build fingerprint + the generated-file restore. The
  # systemd unit runs as ROOT against a user-owned tree — git's
  # dubious-ownership guard would silently fail FPR computation and feed the
  # cache a tree-blind fingerprint (stale-reuse class). Pass safe.directory
  # explicitly and refuse the gate when git cannot read the repo.
  GITW=(git -c "safe.directory=$REPO_ROOT" -C "$REPO_ROOT")
  "${GITW[@]}" rev-parse HEAD >/dev/null 2>&1 \
    || fail2 "crawl gate needs a git-readable repo at $REPO_ROOT (fix ownership or set PERF_CHECK_WEB=0)"
  [[ "$WEB_PORT" =~ ^[0-9]+$ ]] || fail2 "PERF_CHECK_WEB_PORT '$WEB_PORT' is not numeric"
  [[ "$SITEMAP_TTL" =~ ^[0-9]+$ ]] \
    || fail2 "PERF_CHECK_SITEMAP_TTL_SEC '$SITEMAP_TTL' is not a non-negative integer (0 = always-live shape)"
  [[ "$CRAWL_CTRL_K" =~ ^([1-9]|1[0-2])$ ]] \
    || fail2 "PERF_CHECK_CRAWL_CONTROL '$CRAWL_CTRL_K' is not an integer 1..12"
  [[ -z "$WALK_MAX" || "$WALK_MAX" =~ ^[0-9]+$ ]] \
    || fail2 "PERF_CHECK_WALK_FETCH_MAX '$WALK_MAX' is not a non-negative integer"
  [[ -d "$REPO_ROOT/apps/web/node_modules" ]] \
    || fail2 "crawl gate needs apps/web/node_modules (or run with PERF_CHECK_WEB=0)"
  [[ -f "$REPO_ROOT/apps/web/next.config.mjs" ]] || fail2 "apps/web/next.config.mjs missing"
  if ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${WEB_PORT}\$"; then
    fail2 "web port $WEB_PORT already listening — free it or set PERF_CHECK_WEB_PORT"
  fi
fi

# docker: plain if the caller can talk to the socket, else sudo -n.
DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
  DOCKER="sudo -n docker"
  $DOCKER info >/dev/null 2>&1 || fail2 "docker daemon unreachable (plain and via sudo -n)"
fi

# no overlapping runs (a second instance would fight over DB + port)
exec 200>"$LOCK_FILE" || fail2 "cannot open lock file $LOCK_FILE"
flock -n 200 || fail2 "another perf-check holds $LOCK_FILE — refusing to overlap"

# fail FAST on a busy port: a stale API silently serves an OLD dist and
# every assertion below becomes junk (live-smoke doctrine).
if ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${PORT}\$"; then
  fail2 "port $PORT already listening — free it or set PERF_CHECK_PORT"
fi

# scratch DB identity: derive from the sourced URL, never inline the creds
set -a; . "$ENV_FILE" 2>/dev/null || fail2 "ENV_FILE is not sourceable bash"; set +a
[[ -n "${DATABASE_URL:-}" ]] || fail2 "no database connection string in ENV_FILE"
PERF_DB_URL="${DATABASE_URL%/*}/${SCRATCH_DB}"
export DATABASE_URL="$PERF_DB_URL"
[[ "$SCRATCH_DB" =~ ^[a-z][a-z0-9_]{0,30}$ ]] || fail2 "PERF_CHECK_DB '$SCRATCH_DB' is not a safe db name"

# Guest-arm capability minting needs the target's JWT secret. The env var
# NAME is assembled at runtime from split fragments so no credential-shaped
# key adjacency ever appears in this file (session-86 doctrine), and docker
# -e "$JWTK" forwards the value BY NAME from this sourced environment —
# the secret itself never enters argv, this file, or the report.
JWTK="JWT""_SECRET"
if [[ "$ARM" != write && -z "${!JWTK:-}" ]]; then
  fail2 "guest arm needs the target JWT secret (expected in $ENV_FILE) to mint rt capabilities"
fi

pgadmin -c "SELECT 1" >/dev/null 2>&1 || fail2 "cannot reach postgres as the postgres superuser (sudo -n or root required)"
DB_CREATED=1
pgadmin -c "DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)" >/dev/null 2>&1 || fail2 "could not drop a leftover scratch DB"
pgadmin -c "CREATE DATABASE ${SCRATCH_DB} OWNER foodorder"      >/dev/null 2>&1 || fail2 "could not create scratch DB ${SCRATCH_DB}"
log "scratch DB ${SCRATCH_DB} created (fresh chain)"

# ---------------------------------------------------------------------------
# Build + seed + boot the throwaway instance
# ---------------------------------------------------------------------------
if [[ "$DO_BUILD" == 1 ]]; then
  log "nest build (PERF_CHECK_BUILD=0 to reuse dist/)"
  ( cd "$API_DIR" && npm run --silent build ) >"$RUN_DIR/build.log" 2>&1 \
    || fail2 "nest build failed (tail: $(tail -3 "$RUN_DIR/build.log" | tr '\n' ' ' ))"
fi
[[ -f "$API_DIR/dist/main.js" ]] || fail2 "dist/main.js missing — run a build or drop PERF_CHECK_BUILD=0"

log "seeding (full migration chain from empty + canonical seed)"
( cd "$API_DIR" && npm run --silent seed ) >"$RUN_DIR/seed.log" 2>&1 \
  || fail2 "seed failed (tail: $(tail -3 "$RUN_DIR/seed.log" | tr '\n' ' ' ))"
SEED_ORDERS="$(pscratch -c 'SELECT count(*) FROM orders' | tr -d '[:space:]')"
[[ "$SEED_ORDERS" =~ ^[0-9]+$ ]] || fail2 "cannot read the seeded orders baseline"
# Run-window anchor: the LATEST seeded timestamp, so the ladder's rows are
# strictly newer. A wall-clock RUN_START would swallow the fixture orders —
# the seed writes createdAt=now within the same second (session 124 first
# live run: orders=39/29, orphans=10 = exactly the seeded ten).
SEED_ANCHOR="$(pscratch -c "SELECT greatest((SELECT coalesce(max(\"createdAt\"),to_timestamp(0)) FROM orders),(SELECT coalesce(max(\"createdAt\"),to_timestamp(0)) FROM payments))::text")"  # NOT tr -d space: the ISO timestamp carries a significant space; $() strips the newline
[[ -n "$SEED_ANCHOR" ]] || fail2 "cannot read the seed timestamp anchor"

# One-off SCALED corpus (Phase 36 #3, session 244): default 0 keeps the
# nightly byte-identical; PERF_CHECK_INFLATE_RESTAURANTS=45 lands 51 rows
# over the 6-restaurant seed = TWO sitemap-walk pages, so the amortization
# gate's pages arm (fetches % pages, stores == fetches/pages, control
# fetches == K*pages) runs LIVE past pages=1 for the first time. rating 1.0
# sorts BELOW every seeded restaurant (4.4..4.9), so both arms' bootstrap
# `?sort=rating` ids[0] pick — and its menu — stay on the seeded fixtures.
# Runs BEFORE the API boot: every window (write ladder, crawl arm, control)
# then observes the same corpus. Rows are slug-prefixed perf-inflate-* so a
# repeat on a kept DB stays conflict-free and a human can see the shape.
if [[ "$INFLATE" != 0 ]]; then
  log "inflating restaurants by $INFLATE (scaled crawl arm)"
  pscratch -c "INSERT INTO restaurants (slug, name, rating)
      SELECT 'perf-inflate-' || g, 'Perf Inflate ' || g, 1.0
        FROM generate_series(1, $INFLATE) g" >/dev/null \
    || fail2 "restaurant inflation INSERT failed"
  R_NOW="$(pscratch -c 'SELECT count(*) FROM restaurants' | tr -d '[:space:]')"
  R_SEED="$(pscratch -c "SELECT count(*) FROM restaurants WHERE slug NOT LIKE 'perf-inflate-%'" | tr -d '[:space:]')"
  [[ "$R_NOW" =~ ^[0-9]+$ && "$R_SEED" =~ ^[0-9]+$ ]] \
    || fail2 "cannot verify the inflated restaurants count"
  (( R_NOW == R_SEED + INFLATE )) \
    || fail2 "inflation wrote $((R_NOW - R_SEED)) rows, expected $INFLATE"
  log "restaurants inflated: $R_SEED seed + $INFLATE synthetic = $R_NOW total (walk pages $(( (R_NOW + 49) / 50 > TRUNC_MAX_PAGES ? TRUNC_MAX_PAGES : (R_NOW + 49) / 50 )) of max $TRUNC_MAX_PAGES)"
fi

log "booting scratch API on :$PORT (limiter buckets relaxed, boot-time only)"
BOOT_ARGS=(env "PORT=$PORT")
for bucket in AUTH ORDERS PAYMENTS; do
  BOOT_ARGS+=("RATE_LIMIT_${bucket}_MAX=$RATE_MAX")
done
( cd "$API_DIR" && exec "${BOOT_ARGS[@]}" node dist/main.js ) >"$LOG" 2>&1 &
API_PID=$!

HEALTHY=0
for _ in $(seq 1 60); do
  kill -0 "$API_PID" 2>/dev/null || { tail -5 "$LOG" >&2; fail2 "scratch API process died during boot"; }
  if curl -fsS --max-time 2 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then HEALTHY=1; break; fi
  sleep 1
done
[[ "$HEALTHY" == 1 ]] || fail2 "scratch API never answered /api/health within 60s"
log "scratch API healthy (pid $API_PID)"

# ---------------------------------------------------------------------------
# ARM 1: the write ladder (session-124 gate — verdict logic byte-identical)
# ---------------------------------------------------------------------------
VERDICT=green
CODE=0
ANALYZE_JSON='{"reasons":[]}'
chmod 777 "$RUN_DIR"   # k6's container user must write the summaries (session 82)
if [[ "$ARM" != guest ]]; then
log "k6 write ladder: PROFILE=$PROFILE image=$K6_IMAGE"
$DOCKER run --rm --network host \
  -e BASE_URL="http://127.0.0.1:${PORT}/api" \
  -e PROFILE="$PROFILE" \
  -e CACHE_ARM=on \
  -v "$REPO_ROOT/ops:/scripts:ro" \
  -v "$RUN_DIR:/out:rw" \
  "$K6_IMAGE" run --summary-export=/out/k6-summary.json /scripts/load-test-write.js \
  >"$K6LOG" 2>&1
K6_RC=$?
log "k6 exited $K6_RC (log: $K6LOG)"

# ---- verdict: analyzer (run class + result rules), then exact DB cross-check
ANALYZE_RC=0
ANALYZE_JSON="$(node "$REPO_ROOT/ops/perf-check.analyze.mjs" \
  --summary "$SUMMARY" --k6-rc "$K6_RC" \
  --p95-max "$P95_MAX" --min-iterations "$MIN_ITERS" 2>/dev/null)" || ANALYZE_RC=$?
case "$ANALYZE_RC:$ANALYZE_JSON" in
  0:*) VERDICT=green;      CODE=0 ;;
  1:*) VERDICT=regression; CODE=1 ;;
  2:*) VERDICT=rig-broken; CODE=2 ;;
  *)   ANALYZE_JSON="{\"reasons\":[\"analyzer process failed (rc $ANALYZE_RC)\"]}"
       VERDICT=rig-broken; CODE=2 ;;
esac

if [[ "$VERDICT" != rig-broken ]]; then
  # The rows the run wrote must agree EXACTLY with the counters — session
  # 121's post-run cross-check as a scheduled assertion. Deltas vs the
  # seeded baseline (never absolutes — the seed ships fixture orders).
  OP="$(jq -r '.facts.ordersPlaced // 0'      <<<"$ANALYZE_JSON" 2>/dev/null)"
  PC="$(jq -r '.facts.paymentsCaptured // 0'  <<<"$ANALYZE_JSON" 2>/dev/null)"
  DBX="$(pscratch -c "
    SELECT (SELECT count(*) FROM orders   WHERE \"createdAt\" > '${SEED_ANCHOR}'::timestamptz)::text
        || '/' || (SELECT count(*) FROM payments  WHERE status = 'succeeded' AND \"createdAt\" > '${SEED_ANCHOR}'::timestamptz)::text
        || '/' || (SELECT count(*) FROM (
             SELECT o.id FROM orders o
             LEFT JOIN payments p ON p.\"orderId\" = o.id AND p.status = 'succeeded'
             WHERE o.\"createdAt\" > '${SEED_ANCHOR}'::timestamptz
             GROUP BY o.id HAVING count(p.id) <> 1) bad)::text
  " 2>/dev/null | tr -d '[:space:]')"
  if [[ ! "$DBX" =~ ^([0-9]+)/([0-9]+)/([0-9]+)$ ]]; then
    VERDICT=rig-broken; CODE=2; CROSSCHECK="unreadable"
    EXTRA_REASONS="DB cross-check returned garbage ('$DBX') — the rig itself failed"
  else
    DB_ORDERS="${BASH_REMATCH[1]}"; DB_PAYMENTS="${BASH_REMATCH[2]}"; DB_BAD="${BASH_REMATCH[3]}"
    CROSSCHECK="orders=$DB_ORDERS/$OP payments=$DB_PAYMENTS/$PC orphan_orders=$DB_BAD"
    if [[ "$DB_ORDERS" != "$OP" ]]; then
      VERDICT=regression; CODE=1
      EXTRA_REASONS="orders written ($DB_ORDERS) disagree with orders_placed counter ($OP)"
    fi
    if [[ "$DB_PAYMENTS" != "$PC" ]]; then
      VERDICT=regression; CODE=1
      EXTRA_REASONS="${EXTRA_REASONS}; succeeded payments ($DB_PAYMENTS) disagree with payments_captured counter ($PC)"
    fi
    if [[ "$DB_BAD" != "0" ]]; then
      VERDICT=regression; CODE=1
      EXTRA_REASONS="${EXTRA_REASONS}; $DB_BAD run-window orders lack exactly one succeeded payment"
    fi
  fi
fi
fi   # ARM 1 (write ladder)

# ---------------------------------------------------------------------------
# ARM 2: the GUEST READ arm (session 182, Phase 23 #1) — runs AFTER the
# write cross-check so the shared scratch DB can never skew the ladder's
# exact-count verdict (the guest fixtures are userId IS NULL rows, a
# predicate the write ladder — bearer-created orders only — cannot touch).
# ---------------------------------------------------------------------------
if [[ "$ARM" != write ]]; then
  if [[ "$CODE" == 2 ]]; then
    GUEST_CROSSCHECK="skipped (write arm already proved the rig broken)"
    CRAWL_CONTROL="skipped (rig already broken)"
    log "guest arm SKIPPED: the rig verdict is already untrustworthy"
  else
    # ---- scratch web for the crawl legs (session 241, Phase 35 #4) --------
    # Build lives OUTSIDE the repo in a fingerprint-keyed cache (dev-server
    # hygiene + session-240 bake contract: the scratch API/SITE origins are
    # BAKED at build time, so changing either port rebuilds automatically).
    if [[ "$WEB_GATE" == 1 ]]; then
      mkdir -p "$WEB_CACHE" || fail2 "cannot create the scratch web cache $WEB_CACHE"
      WEB_FPR="$( { "${GITW[@]}" rev-parse HEAD 2>/dev/null;
                    "${GITW[@]}" status --porcelain -- apps/web;
                    printf '|api=%s|site=http://127.0.0.1:%s' "$PORT" "$WEB_PORT"; } \
                  | sha256sum | cut -d' ' -f1 )"
      if [[ -f "$WEB_CACHE/BUILDINFO" && "$(cat "$WEB_CACHE/BUILDINFO")" == "$WEB_FPR" \
            && -f "$WEB_DIST_DIR/BUILD_ID" ]]; then
        log "scratch web build reused (fingerprint $WEB_FPR, dist $WEB_DIST_NAME)"
      else
        log "next build for the crawl gate (scratch origins baked into $WEB_DIST_NAME; first run costs minutes)"
        # `next build` REWRITES apps/web/next-env.d.ts (type-reference path
        # computed against the CUSTOM distDir — it lands garbage, live-caught
        # session 241) and reformats tsconfig.json. The nightly must never
        # dirty the repo: restore both ONLY when they were clean before the
        # build (a deliberately dirty tree is left exactly as the user made
        # it).
        WEB_GEN_CLEAN=""
        if [[ -z "$("${GITW[@]}" status --porcelain -- apps/web/next-env.d.ts apps/web/tsconfig.json)" ]]; then
          WEB_GEN_CLEAN=1
        fi
        ( cd "$REPO_ROOT/apps/web" \
          && env NEXT_DIST_DIR="$WEB_DIST_NAME" \
             NEXT_PUBLIC_API_URL="http://127.0.0.1:${PORT}/api" \
             NEXT_PUBLIC_SITE_URL="http://127.0.0.1:${WEB_PORT}" \
             npx next build ) >"$RUN_DIR/web-build.log" 2>&1 \
          || fail2 "scratch web build failed (tail: $(tail -3 "$RUN_DIR/web-build.log" | tr '\n' ' ')) — or set PERF_CHECK_WEB=0"
        if [[ "$WEB_GEN_CLEAN" == 1 ]]; then
          "${GITW[@]}" checkout -- apps/web/next-env.d.ts apps/web/tsconfig.json 2>/dev/null \
            && log "restored next-env.d.ts/tsconfig.json (build side effects with a custom distDir)" \
            || log "WARNING: could not restore the generated type files — inspect git status apps/web"
          # A root run rewriting USER-owned files would flip ownership —
          # restore it from the containing dir so human git keeps working.
          [[ "$(id -u)" == "0" ]] && chown --reference="$REPO_ROOT/apps/web" \
            apps/web/next-env.d.ts apps/web/tsconfig.json 2>/dev/null || true
        fi
        printf '%s\n' "$WEB_FPR" >"$WEB_CACHE/BUILDINFO"
      fi
      start_web "$SITEMAP_TTL" "$RUN_DIR/web.log" \
        || fail2 "scratch web never answered /robots.txt on :$WEB_PORT (tail: $(tail -3 "$RUN_DIR/web.log" | tr '\n' ' '))"
      log "scratch web healthy (:$WEB_PORT, SITEMAP_TTL_SEC=$SITEMAP_TTL)"
      # Pages one FULL walk costs, from the live DB — never a remembered
      # constant (session 124 cross-check doctrine). Seed ships 6..10 rows
      # (single page); an inflated corpus scales the ceiling automatically.
      # ABOVE the row ceiling the walk CLIPS at MAX_PAGES: a 2010-row corpus
      # costs 40 fetches, NOT ceil(2010/50)=41 (session 251 caught this live:
      # the uncapped ceil reded liveness 40>=41, stores 1!=40/41 and the
      # control 160!=164 on a perfectly correct clipped walk).
      R_TOTAL="$(pscratch -c 'SELECT count(*) FROM restaurants' | tr -d '[:space:]')"
      [[ "$R_TOTAL" =~ ^[0-9]+$ ]] && (( R_TOTAL > 0 )) \
        || fail2 "cannot read the restaurants total for the crawl page budget"
      CRAWL_PAGES=$(( (R_TOTAL + 49) / 50 )); (( CRAWL_PAGES > TRUNC_MAX_PAGES )) && CRAWL_PAGES=$TRUNC_MAX_PAGES
      (( CRAWL_PAGES < 1 )) && CRAWL_PAGES=1
      # Window anchors: API access-line offset BEFORE the k6 run (the write
      # arm's earlier traffic must never count) and the wall-clock instant.
      CRAWL_BASE="$(wc -l < "$LOG")"
      ARM_START="$(date +%s)"
    else
      log "crawl gate DISABLED (PERF_CHECK_WEB=0): guest arm runs the pre-241 4-leg shape"
    fi
    log "k6 guest read arm: PROFILE=$PROFILE fixtures=$GFIX crawl=$([[ "$WEB_GATE" == 1 ]] && echo on || echo off)"
    # The rt mint secret rides a mktemp --env-file (0600, deleted right
    # after the run, cleanup-trapped): sudo -n docker strips the caller
    # env, so the -e NAME forward only works socket-direct — and the
    # VALUE must never enter argv, the repo, or the report either way
    # (header doctrine). The key name is assembled from split fragments
    # so no credential-shaped adjacency exists in this source.
    GUESTENV="$(mktemp "${TMPDIR:-/tmp}/fo-perfguest-XXXXXX")" || fail2 "cannot create the guest env temp file"
    printf '%s=%s\n' "RT""_KEY" "${!JWTK}" >"$GUESTENV"
    DOCKER_ARGS=(run --rm --network host
      --env-file "$GUESTENV"
      -e BASE_URL="http://127.0.0.1:${PORT}/api"
      -e PROFILE="$PROFILE"
      -e GUEST_FIXTURES="$GFIX")
    if [[ "$WEB_GATE" == 1 ]]; then
      DOCKER_ARGS+=(-e WEB_URL="http://127.0.0.1:${WEB_PORT}")
    fi
    $DOCKER "${DOCKER_ARGS[@]}" \
      -v "$REPO_ROOT/ops:/scripts:ro" \
      -v "$RUN_DIR:/out:rw" \
      "$K6_IMAGE" run --summary-export=/out/k6-guest-summary.json /scripts/load-test-guest.js \
      >"$G_K6LOG" 2>&1
    G_K6_RC=$?
    rm -f "$GUESTENV"
    log "k6 guest arm exited $G_K6_RC (log: $G_K6LOG)"
    if [[ "$WEB_GATE" == 1 ]]; then
      sleep 2   # pino access lines flush just after the responses; the settle
                # keeps the final leg's line inside the window count
      ARM_SECONDS=$(( $(date +%s) - ARM_START ))
      # Walk fetches that reached the API inside the arm window: EVERY
      # request writes one pino access line (served-from-cache hits too —
      # session 103 registers the middleware last), and only the web page
      # walk fetches `/restaurants` in the `limit=50&page=` shape, so this
      # count IS the crawl's API-facing statement load (2-3 stmts/hop per
      # pagination-stability.http.spec.ts).
      WALK_FETCHES="$(tail -n +$((CRAWL_BASE + 1)) "$LOG" | grep -cF "$WALK_GREP" || true)"
      [[ "$WALK_FETCHES" =~ ^[0-9]+$ ]] || fail2 "cannot count walk fetches in the arm window"
      SNAP_STORES="$(grep -cF 'SITEMAP_SNAPSHOT_STORED' "$RUN_DIR/web.log" || true)"
      [[ "$SNAP_STORES" =~ ^[0-9]+$ ]] || fail2 "cannot count snapshot stores in the web log"
      log "crawl window: ${ARM_SECONDS}s, walk fetches $WALK_FETCHES, stores $SNAP_STORES, pages $CRAWL_PAGES (restaurants $R_TOTAL)"
    fi
    G_ANALYZE_RC=0
    G_ARGS=(--summary "$G_SUMMARY" --k6-rc "$G_K6_RC"
      --p95-max "$P95_MAX" --min-iterations "$MIN_ITERS"
      --arm guest --guest-fixtures "$GFIX")
    if [[ "$WEB_GATE" == 1 ]]; then
      G_ARGS+=(--crawl-arms on
        --walk-fetches "$WALK_FETCHES" --snapshot-stores "$SNAP_STORES"
        --crawl-pages "$CRAWL_PAGES" --crawl-window-sec "$ARM_SECONDS"
        --sitemap-ttl "$SITEMAP_TTL")
      [[ -n "$WALK_MAX" ]] && G_ARGS+=(--walk-fetches-max "$WALK_MAX")
    fi
    G_ANALYZE_JSON="$(node "$REPO_ROOT/ops/perf-check.analyze.mjs" \
      "${G_ARGS[@]}" 2>/dev/null)" || G_ANALYZE_RC=$?
    case "$G_ANALYZE_RC:$G_ANALYZE_JSON" in
      0:*) G_VERDICT=green;      G_CODE=0 ;;
      1:*) G_VERDICT=regression; G_CODE=1 ;;
      2:*) G_VERDICT=rig-broken; G_CODE=2 ;;
      *)   G_ANALYZE_JSON="{\"reasons\":[\"guest analyzer process failed (rc $G_ANALYZE_RC)\"]}"
           G_VERDICT=rig-broken; G_CODE=2 ;;
    esac
    # ---- CEILING DRILL (Phase 37 #5, session 251) --------------------------
    # When the corpus sits ABOVE the product walk bound, the live run must
    # have produced the truncation sentinel on the WEB's own stdout tail AND
    # the sentinel scanner must read that file as the CRITICAL alert. This
    # is the pair to the session-242 scanner unit arms: the scanner knows the
    # line shape; this arm proves a REAL clipped walk EMITS it and the whole
    # chain (product warn -> next start stdout -> web-log-scan CRITICAL) is
    # live, not just fixture-fed. Inert below the ceiling (the nightly shape
    # never enters it — byte-identical).
    if [[ "$WEB_GATE" == 1 && "$R_TOTAL" -gt "$TRUNC_CEILING" ]]; then
      TRUNC_LINES="$(grep -cF 'SITEMAP_LIST_TRUNCATED' "$RUN_DIR/web.log" || true)"
      [[ "$TRUNC_LINES" =~ ^[0-9]+$ ]] || TRUNC_LINES=0
      log "ceiling drill: restaurants $R_TOTAL > ceiling $TRUNC_CEILING, truncated lines $TRUNC_LINES (stores $SNAP_STORES)"
      if [[ "$TRUNC_LINES" -lt 1 ]]; then
        # The corpus clipped the walk but NO warn line reached the web stdout —
        # a product-side break of the session-237 crawl-cost contract.
        G_VERDICT=regression; G_CODE=1
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }ceiling drill: walk clipped at $R_TOTAL restaurants (>$TRUNC_CEILING) but the web log carries zero SITEMAP_LIST_TRUNCATED lines — the sentinel stopped firing"
      elif [[ "$TRUNC_LINES" != "$SNAP_STORES" ]]; then
        # Warns and stores must be EQUAL above the ceiling: the truncation
        # fires once per walk (inside fetchAllRestaurantRows, before the
        # loop exits) and every successful walk stores — so every clipped
        # walk contributes exactly one of each marker line.
        G_VERDICT=regression; G_CODE=1
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }ceiling drill: $TRUNC_LINES truncated lines disagree with $SNAP_STORES snapshot stores — above the ceiling every walk is clipped, so the two counts must match"
      fi
      # Scanner leg: the SAME file, through ops/web-log-scan.mjs, must report
      # the CRITICAL sitemap_list_truncated rule as fired (exit 1). A scanner
      # that reads the sentinel as healthy over a real clipped-walk log is the
      # dead-gate class (session 115 doctrine).
      SCAN_JSON="$(node "$REPO_ROOT/ops/web-log-scan.mjs" --log "$RUN_DIR/web.log" --json 2>/dev/null)" || SCAN_RC=$?
      SCAN_RC=${SCAN_RC:-0}
      SCAN_CRIT="$(jq -r '[.rules[]? | select(.name=="sitemap_list_truncated" and .fired==true)] | length' <<<"$SCAN_JSON" 2>/dev/null)"
      if [[ "$SCAN_RC" == 0 ]]; then
        G_VERDICT=regression; G_CODE=1
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }ceiling drill: web-log-scan exited 0 (healthy) over a log with $TRUNC_LINES truncated lines — the CRITICAL rule is not enforcing"
      elif [[ "$SCAN_RC" != 1 ]]; then
        G_VERDICT=rig-broken; G_CODE=2
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }ceiling drill: web-log-scan exit $SCAN_RC (expected 1 = ALERTING) — scanner could not read its own source"
      elif [[ "$SCAN_CRIT" != 1 ]]; then
        G_VERDICT=regression; G_CODE=1
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }ceiling drill: web-log-scan alerting but sitemap_list_truncated not fired ($SCAN_CRIT of 1) over a real truncated log"
      else
        log "ceiling drill: web-log-scan CRITICAL confirmed (exit 1, sitemap_list_truncated fired)"
      fi
    fi
    if [[ "$G_VERDICT" != rig-broken ]]; then
      # Guest DB truth: the arm created EXACTLY GFIX anonymous orders, each
      # with exactly one succeeded payment (the setup rt ladder), and its
      # iterations are pure reads — so the counts are stable at check time.
      GX="$(pscratch -c "
        SELECT (SELECT count(*) FROM orders
                 WHERE \"userId\" IS NULL AND \"createdAt\" > '${SEED_ANCHOR}'::timestamptz)::text
            || '/' || (SELECT count(*) FROM (
                 SELECT o.id FROM orders o
                 LEFT JOIN payments p ON p.\"orderId\" = o.id AND p.status = 'succeeded'
                 WHERE o.\"userId\" IS NULL AND o.\"createdAt\" > '${SEED_ANCHOR}'::timestamptz
                 GROUP BY o.id HAVING count(p.id) <> 1) bad)::text
      " 2>/dev/null | tr -d '[:space:]')"
      if [[ ! "$GX" =~ ^([0-9]+)/([0-9]+)$ ]]; then
        G_VERDICT=rig-broken; G_CODE=2; GUEST_CROSSCHECK="unreadable"
        GUEST_EXTRA_REASONS="guest DB cross-check returned garbage ('$GX') — the rig itself failed"
      else
        G_GUESTS="${BASH_REMATCH[1]}"; G_BAD="${BASH_REMATCH[2]}"
        GUEST_CROSSCHECK="guest_orders=$G_GUESTS/$GFIX guest_orphans=$G_BAD"
        if [[ "$G_GUESTS" != "$GFIX" ]]; then
          G_VERDICT=regression; G_CODE=1
          GUEST_EXTRA_REASONS="guest orders written ($G_GUESTS) disagree with GUEST_FIXTURES ($GFIX)"
        fi
        if [[ "$G_BAD" != "0" ]]; then
          G_VERDICT=regression; G_CODE=1
          GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }$G_BAD guest run-window orders lack exactly one succeeded payment"
        fi
      fi
    fi
    # ---- live control (session 241): the amortization ceiling above is
    # only trustworthy if the walk-fetch grep SEES real walks. Restart the
    # web with SITEMAP_TTL_SEC=0 (session 237's always-live semantics:
    # every sitemap read walks) and fetch it K times directly — the fetch
    # count must be EXACTLY K x pages and the store count exactly 0. A
    # grep-pattern or walk-shape drift lands here as an arithmetic miss,
    # reding the nightly instead of silently vacuating the main gate
    # (sessions 115/238 doctrine). Zero k6, zero fixtures, seconds.
    if [[ "$WEB_GATE" == 1 && "$G_VERDICT" != rig-broken ]]; then
      kill_web
      if start_web 0 "$RUN_DIR/web-control.log"; then
        CTRL_BASE="$(wc -l < "$LOG")"
        CTRL_OK=0
        for i in $(seq 1 "$CRAWL_CTRL_K"); do
          code="$(curl -s -o "$RUN_DIR/sitemap-control-$i.xml" -w '%{http_code}' \
            --max-time 15 "http://127.0.0.1:${WEB_PORT}/sitemap.xml")" || code=000
          [[ "$code" == 200 ]] && CTRL_OK=$((CTRL_OK + 1))
        done
        sleep 2   # same flush-settle doctrine as the arm window
        CTRL_FETCHES="$(tail -n +$((CTRL_BASE + 1)) "$LOG" | grep -cF "$WALK_GREP" || true)"
        CTRL_STORES="$(grep -cF 'SITEMAP_SNAPSHOT_STORED' "$RUN_DIR/web-control.log" || true)"
        CTRL_EXPECT=$((CRAWL_CTRL_K * CRAWL_PAGES))
        CRAWL_CONTROL="fetches=$CTRL_FETCHES/$CTRL_EXPECT stores=$CTRL_STORES ok=$CTRL_OK/$CRAWL_CTRL_K"
        log "crawl live control: $CRAWL_CONTROL"
        if [[ "$CTRL_OK" != "$CRAWL_CTRL_K" ]]; then
          G_VERDICT=regression; G_CODE=1
          GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }crawl live control: only $CTRL_OK of $CRAWL_CTRL_K always-live sitemap fetches answered 200"
        fi
        if [[ "$CTRL_FETCHES" != "$CTRL_EXPECT" ]]; then
          G_VERDICT=regression; G_CODE=1
          GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }crawl live control: $CTRL_FETCHES walk fetches seen for $CRAWL_CTRL_K always-live sitemap reads x $CRAWL_PAGES pages ($CTRL_EXPECT expected) — the access-line grep or the product walk shape drifted"
        fi
        if [[ "$CTRL_STORES" != 0 ]]; then
          G_VERDICT=regression; G_CODE=1
          GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }crawl live control: SITEMAP_TTL_SEC=0 stored $CTRL_STORES snapshots — the always-live knob semantics broke"
        fi
      else
        G_VERDICT=rig-broken; G_CODE=2
        GUEST_EXTRA_REASONS="${GUEST_EXTRA_REASONS:+$GUEST_EXTRA_REASONS; }crawl live control: the SITEMAP_TTL_SEC=0 web restart never became ready — the control (and with it the main gate's non-vacuity) is unjudgeable"
        CRAWL_CONTROL="rig-broken (web TTL=0 restart failed)"
      fi
      kill_web
    fi
    # Worst class wins: rig-broken(2) > regression(1) > green(0).
    if [[ "$G_CODE" -gt "$CODE" ]]; then CODE="$G_CODE"; VERDICT="$G_VERDICT"; fi
  fi
fi

# Any 5xx line in the scratch API log is by definition this run's fault —
# the rig DB is fresh and nothing else talks to it (session 121 pinned
# zero 5xx lines as part of the baseline contract). Covers EVERY arm:
# the grep runs once over the whole log after both k6 invocations.
if [[ "$VERDICT" != rig-broken ]]; then
  ERR5XX="$(grep -c '"level":50' "$LOG" 2>/dev/null || true)"
  if [[ "${ERR5XX:-0}" -gt 0 ]]; then
    VERDICT=regression; CODE=1
    EXTRA_REASONS="${EXTRA_REASONS:+$EXTRA_REASONS; }scratch API log carries $ERR5XX error(50) lines during the run"
  fi
fi

# Merge guest reasons (analyzer rules + DB cross-check) into the reporting
# stream. When the guest arm never ran (ARM=write), GUEST_EXTRA_REASONS and
# G_ANALYZE_JSON are empty and the tail is byte-identical to session-124's;
# when BOTH arms ran, the write analyzer's reasons join the merged list too
# — a two-arm red must name BOTH failures in .reasons, not just the last.
if [[ -n "$GUEST_EXTRA_REASONS" ]]; then
  EXTRA_REASONS="${EXTRA_REASONS:+$EXTRA_REASONS; }$GUEST_EXTRA_REASONS"
fi
if [[ -n "$G_ANALYZE_JSON" ]]; then
  WR="$(jq -r '.reasons | join("; ")' <<<"$ANALYZE_JSON" 2>/dev/null || true)"
  [[ -n "$WR" ]] && EXTRA_REASONS="${EXTRA_REASONS:+$EXTRA_REASONS; }$WR"
  GR="$(jq -r '.reasons | join("; ")' <<<"$G_ANALYZE_JSON" 2>/dev/null || true)"
  [[ -n "$GR" ]] && EXTRA_REASONS="${EXTRA_REASONS:+$EXTRA_REASONS; }$GR"
fi
[[ "$CODE" == 0 ]] || { jq -r '.reasons[]? // empty' <<<"$ANALYZE_JSON" >&2 || true; }
[[ "$CODE" == 0 ]] || { [[ -n "$G_ANALYZE_JSON" ]] && { jq -r '.reasons[]? // empty' <<<"$G_ANALYZE_JSON" >&2 || true; } || true; }
[[ -n "$EXTRA_REASONS" ]] && finish "$CODE" "$VERDICT" "$EXTRA_REASONS"
finish "$CODE" "$VERDICT" "$(jq -r '.reasons | join("; ")' <<<"$ANALYZE_JSON" 2>/dev/null || true)"
