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
#                      slow-statements / disk-usage side-reports went
#                      ALERTING;
#                      cron MAILTO (or systemd's OnFailure= unit) notifies
#   2 = scan broken  — API unreachable, bad credentials, unexpected shape
#
# Why HTTP and not direct DB access like the other ops scripts: the metrics
# registry lives IN the API process (cumulative-since-boot, session 80) —
# there is no DB mirror to query from outside. Snapshot persistence for true
# time windows is the next Phase 8 Ops item.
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
#   DISK_USAGE_PATHS / DISK_USED_PCT_MAX / DISK_FREE_MB_MIN
#     disk probe knobs — see the header of ops/disk-usage.mjs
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
