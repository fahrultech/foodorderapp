#!/usr/bin/env bash
# FoodOrder WEB-LOG crawl sentinel scan — cron/systemd entrypoint (Phase 36, session 242).
#
# Thin wrapper: it execs ops/web-log-scan.mjs, which counts the sitemap
# sentinel lines the WEB process writes to stdout (SITEMAP_LIST_TRUNCATED =
# the crawl feed clipped at the 2000-row ceiling -> CRITICAL; a
# SITEMAP_SNAPSHOT_SERVED storm = an API outage the snapshot is masking ->
# WARNING) and turns the verdict into scheduler exit codes:
#
#   0 = healthy      — cron stays silent
#   1 = ALERTING     — a sentinel rule fired; MAILTO / OnFailure= notifies
#   2 = scan broken  — no readable log source (a dead log never reports a
#                      quiet gate)
#
# The scan needs NO credentials: it reads logs, never the database or the
# API. Sources: a file tail (WEB_LOG_PATH — e.g. the systemd
# StandardOutput=append: target of the web unit, or a tee'd `next start`
# log) or `docker logs` against the compose 'web' service (compose shape,
# timestamps via -t, window via --since).
#
# Env knobs (full contract in the header of ops/web-log-scan.mjs):
#   WEB_LOG_PATH  WEB_LOG_CONTAINER  WEB_LOG_COMPOSE_FILE  WEB_LOG_SINCE_MIN
#   WEB_LOG_TAIL_MB  WEB_LOG_DOCKER_TAIL  WEB_LOG_TRUNCATED_MIN
#   WEB_LOG_SERVED_STORM_MIN
#
# Usage:
#   ops/web-log-scan.sh --log /var/log/foodorder-web.log
#   WEB_LOG_CONTAINER=foodorder-web-1 ops/web-log-scan.sh --json
#
# Exit codes mirror the node script (0 · 1 · 2).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

command -v node >/dev/null || { echo "web-log-scan: node not found in PATH" >&2; exit 2; }

exec node "$SCRIPT_DIR/web-log-scan.mjs" "$@"
