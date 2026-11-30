#!/usr/bin/env bash
# Enable PostgreSQL slow-STATEMENT SAMPLING for the app database
# (Phase 18 Ops, session 153).
#
# log_min_duration_sample (+ log_statement_sample_rate) is the PG13+
# counterpart of log_min_duration_statement: instead of logging EVERY
# statement over the threshold, PostgreSQL flips a coin per statement and
# logs the sampled ones that exceeded the threshold. That is the right
# tool for a busy app DB: bounded log volume, long-tail still visible.
#
# ops/slow-statements.mjs turns those log lines into the report; the
# alert-scan runner consumes the report as the `slow_statements` signal.
#
# WHY a separate script: reading (the report) must never need ALTER
# privileges; only this one-shot arm does. The GUC is per-DATABASE
# (ALTER DATABASE), so it never disturbs other databases on the cluster
# and survives restarts. New connections pick it up immediately — the API
# pool only re-arms after a restart, so the script says so (it does not
# restart anything).
#
# Env (never printed): DATABASE_URL (else read from apps/api/.env).
# Args:  $1 = sample threshold ms (default ${SLOW_SAMPLE_MS:-100})
#        SLOW_SAMPLE_RATE = 0..1 (default 1.0 — slow statements are
#        rare by definition; drop it on a noisy cluster)
#
# Usage:
#   ops/enable-slow-sampling.sh            # arm at 100ms, full sampling
#   ops/enable-slow-sampling.sh 250        # arm at 250ms
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

URL="${DATABASE_URL:-}"
if [[ -z "$URL" && -f "$REPO_ROOT/apps/api/.env" ]]; then
  URL="$(grep -m1 '^DATABASE_URL=' "$REPO_ROOT/apps/api/.env" | cut -d= -f2- | tr -d '"')"
fi
[[ -n "$URL" ]] || { echo "enable-slow-sampling: DATABASE_URL not found (env or apps/api/.env)" >&2; exit 2; }

# DB name = last path segment of the URL (only the NAME is ever printed).
DB="${URL%%\?*}"; DB="${DB##*/}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || { echo "enable-slow-sampling: could not derive a safe database name from DATABASE_URL" >&2; exit 2; }

MS="${1:-${SLOW_SAMPLE_MS:-100}}"
RATE="${SLOW_SAMPLE_RATE:-1.0}"
[[ "$MS" =~ ^[0-9]+$ ]] || { echo "enable-slow-sampling: threshold must be an integer of ms" >&2; exit 2; }
[[ "$RATE" =~ ^0*(1(\.0+)?|0?\.[0-9]+)$ ]] || { echo "enable-slow-sampling: SLOW_SAMPLE_RATE must be a number in (0,1]" >&2; exit 2; }

command -v sudo >/dev/null 2>&1 || { echo "enable-slow-sampling: sudo not found" >&2; exit 2; }
id postgres >/dev/null 2>&1 || { echo "enable-slow-sampling: no local postgres OS user; on a managed/container cluster run the two ALTER DATABASE statements below as an admin role instead." >&2; exit 2; }
PSQL_ADMIN=(sudo -u postgres psql -X -q -v ON_ERROR_STOP=1)

"${PSQL_ADMIN[@]}" -c "ALTER DATABASE \"$DB\" SET log_min_duration_sample = $MS"
"${PSQL_ADMIN[@]}" -c "ALTER DATABASE \"$DB\" SET log_statement_sample_rate = $RATE"

echo "enable-slow-sampling: database $DB now samples statements >= ${MS}ms at rate $RATE."
echo "  New connections pick this up immediately; the RUNNING API pool re-arms"
echo "  only after its next reconnect — restart the API to arm pooled reads now."
echo "  Verify: psql \"\$DATABASE_URL\" -c 'SELECT pg_sleep(($MS::int+50)/1000.0)' then"
echo "  look for a 'LOG:  duration:' line in the cluster log (ops/slow-statements.mjs)."
