#!/usr/bin/env bash
# FoodOrder alert SCAN — cron/systemd entrypoint (Phase 8 Ops, session 86).
#
# Polls the RUNNING API's `GET /api/admin/alerts` (the SAME ops/alerts rule
# engine the periodic `request_metrics` pino fold line carries) and turns the
# verdict into scheduler exit codes:
#
#   0 = healthy      — cron stays silent
#   1 = ALERTING     — error_budget / p95_latency / route_key_overflow /
#                      snapshot_stale / rate_limit_pressure /
#                      restock_repair_backlog / email_delivery_failure /
#                      cache_saturation / integrity_findings fired, or the
#                      slow-statements / disk-usage / p95-trend /
#                      nightly-verdict / fixture-timing-trend side-reports
#                      went ALERTING;
#                      cron MAILTO (or systemd's OnFailure= unit) notifies
#   2 = scan broken  — API unreachable, bad credentials, unexpected shape
#
# Why HTTP and not direct DB access like the other ops scripts: the metrics
# registry lives IN the API process (cumulative-since-boot, session 80) —
# the durability rows the trend side-read needs (session 178) are exposed
# THROUGH the API (GET /api/admin/metrics/trend), so the scan still needs
# no database credentials at all.
#
# Requires a dedicated ADMIN service account (never a personal login — the
# scan rotates through it every run and its email shows up in alert mails).
# Credentials come from the environment / the untracked apps/api/.env that
# dotenv loads inside `npm run alert-scan`; they are NEVER stored here.
#
# Env knobs:
#   ALERT_SCAN_BASE_URL    API base incl. /api (default http://localhost:4000/api)
#   ALERT_SCAN_EMAIL       ADMIN account email        (required)
#   ALERT_SCAN_PASSWORD    ADMIN account password     (required)
#   ALERT_SCAN_TIMEOUT_MS  per-request timeout        (default 10000)
#   ALERT_SCAN_ESCALATE_AFTER  consecutive alerting evaluations (persisted
#     streak + this scan) that bump the page note    (default 3)
#     (Phase 11: on alerting the scan also reads GET /api/admin/alerts/
#     history; >= threshold appends an "ESCALATION" stderr line and
#     escalated=true in the stdout JSON. Exit codes unchanged.)
#   ALERT_SCAN_SLOW_STATEMENTS  "off" skips the slow-statements side-read
#     (Phase 18 session 153: the scan runs `node ops/slow-statements.mjs
#     --json` after the HTTP verdict; an alerting report merges
#     slow_statements into firingRules and forces exit 1; an unavailable
#     read never changes the exit code — it rides slowStatements in JSON)
#   ALERT_SCAN_SLOW_SCRIPT   override path to the analyzer script
#     (default: repo ops/slow-statements.mjs)
#   ALERT_SCAN_DISK_USAGE    "off" skips the disk-floor side-read
#     (Phase 19 session 158: the scan runs `node ops/disk-usage.mjs
#     --json` after the HTTP verdict; an alerting report merges
#     disk_usage into firingRules and forces exit 1; an unavailable
#     read never changes the exit code — it rides diskUsage in JSON)
#   ALERT_SCAN_DISK_SCRIPT   override path to the disk probe
#     (default: repo ops/disk-usage.mjs)
#   ALERT_SCAN_P95_TREND     "off" skips the persisted p95-trend side-read
#     (Phase 22 session 178: the scan additionally GETs
#     /api/admin/metrics/trend — per-window p95 estimates derived from the
#     `metrics_snapshots` rows, so a restart that zeroes the live histogram
#     cannot blind the chronic-latency signal. A chronic verdict (trailing
#     TWO consecutive windows strictly above the server's
#     ALERT_P95_MS_MAX) merges p95_trend into firingRules, escalates
#     ok -> alerting, forces exit 1 and appends a "P95 TREND" stderr note;
#     an unavailable read (store error, durability disabled, HTTP/shape
#     failure) never changes the exit code — it rides p95Trend in JSON.
#     With the read ON a healthy poll is three requests instead of two.)
#   DISK_USAGE_PATHS / DISK_USED_PCT_MAX / DISK_FREE_MB_MIN
#     disk probe knobs — see the header of ops/disk-usage.mjs
#   ALERT_NIGHTLY / ALERT_NIGHTLY_HISTORY / ALERT_NIGHTLY_STALE_HOURS
#     nightly-verdict side-read (Phase 36 session 245) — see the header of
#     src/scripts/alert-scan.ts. The read watches ops/perf-check.sh's JSONL
#     history (PERF_CHECK_HISTORY, default $HOME/.cache/foodorder/
#     perf-check-history.jsonl); for a timer install set the SAME absolute
#     path on BOTH units (PrivateTmp=true would otherwise hide /tmp).
#   ALERT_FIXTURE_TREND / ALERT_FIXTURE_HISTORY / ALERT_FIXTURE_TREND_SCRIPT
#     fixture-timing trend side-read (Phase 40 session 266) — the scan runs
#     `node ops/fixture-timing-trend.mjs --json` after the HTTP verdict.
#     A NEWEST-RUN leg past its ceiling merges fixture_creep into
#     firingRules and forces exit 1 (self-clearing: a clean newer run
#     stops the page); the trend top-5 always rides the stdout JSON as
#     fixtureTrend. The read defaults to the repo e2e/fixture-timing-
#     history.jsonl the e2e gate writes — an EXPLICIT ALERT_FIXTURE_HISTORY
#     that is missing/empty pages (dead gate), the silent default absent
#     does not. Ceiling knobs FIXTURE_TIMING_CEILING_MS /
#     FIXTURE_TIMING_WAIT_CEILING_MS are shared with the e2e gate itself.
#   PG_LOG_FILE / SLOW_DB / SLOW_MS_MIN / SLOW_MS_ALERT / SLOW_SINCE_HOURS
#     analyzer knobs — see the header of ops/slow-statements.mjs
#
# Usage:
#   ops/alert-scan.sh                       # scan the local API
#   ALERT_SCAN_BASE_URL=https://app.example/api ops/alert-scan.sh
#
# Exit codes mirror the node script (0 · 1 · 2).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
API_DIR="$REPO_ROOT/apps/api"

command -v npm >/dev/null || { echo "alert-scan: npm not found in PATH" >&2; exit 2; }
[[ -d "$API_DIR" ]] || { echo "alert-scan: $API_DIR not found" >&2; exit 2; }

cd "$API_DIR"
exec npm run --silent alert-scan
