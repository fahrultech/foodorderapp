#!/usr/bin/env bash
# FoodOrder nightly integrity AUDIT — cron/systemd entrypoint.
#
# Scans the CROSS-TABLE invariants the schema's FKs and CHECKs cannot
# express (order without items, lines pointing at foreign restaurants'
# dishes, promo usages without orders, terminal status without its
# timestamp, payments without orders, reviews off non-completed orders,
# restock marker vs status, and both money-ladder recomputes) using the
# SAME shared scanner as GET /api/admin/integrity — one implementation,
# no drift between the schedule and on-demand reads.
#
# Thin wrapper: hands off to `npm run integrity-audit` in apps/api, whose
# dotenv loader reads DATABASE_URL from the untracked apps/api/.env —
# credentials are never on a command line or stored in this file. Every
# probe is SELECT-only, so a run on top of a live API is always safe.
# Since session 164 the SAME scanner also rides the alert engine live
# (integrity_findings on GET /api/admin/alerts + the verdict series), so
# corruption reaches an operator through both paths: this nightly exit
# ladder pages even when the API is down, and the live rule surfaces
# between runs.
#
# Env knobs (all optional; see src/ops/integrity.ts):
#   INTEGRITY_RESTOCK_GRACE_MINUTES  overdue window for a pending restock
#                                    orphan (default 120)
#   INTEGRITY_SAMPLE_CAP             violating ids per invariant reported
#                                    (default 10, clamped to 100)
#
# Usage:
#   ops/integrity-audit.sh
#   INTEGRITY_RESTOCK_GRACE_MINUTES=30 ops/integrity-audit.sh
#
# Exit codes mirror the node script (the alert-scan contract):
#   0 = clean      — cron/systemd stays silent
#   1 = findings   — at least one cross-table violation (JSON report on
#                    stdout names the invariants + sample rows; stderr
#                    carries the human summary)
#   2 = scan broke — connect failed or a probe errored. Pages DIFFERENTLY
#                    from findings: "smoke detector broken" is not
#                    "building on fire", and a broken probe never reads
#                    as healthy.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
API_DIR="$REPO_ROOT/apps/api"

command -v npm >/dev/null || { echo "integrity-audit: npm not found in PATH" >&2; exit 2; }
[[ -d "$API_DIR" ]] || { echo "integrity-audit: $API_DIR not found" >&2; exit 2; }

echo "integrity-audit: scanning cross-table invariants (grace ${INTEGRITY_RESTOCK_GRACE_MINUTES:-120}min, sample cap ${INTEGRITY_SAMPLE_CAP:-10})" >&2
cd "$API_DIR"
exec npm run --silent integrity-audit
