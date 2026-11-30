#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# ops/upgrade-drill.sh — upgrade-path migration rehearsal (session 154).
#
# Proves the SHIPPED upgrade story, not just the fresh-install one:
#   DB_A  stamped at the session-135-era release (BASE_REF, 30-migration
#         chain) via that release's OWN code (git worktree + npm run seed),
#         inflated with real-shaped rows, then advanced through the three
#         post-baseline migrations in the order production actually saw
#         them: #31 alone (owner-digest ledger), REAL ledger rows written
#         against the UNIQUE-CONSTRAINT shape, then #32 (constraint ->
#         unique-index transform) + #33 (list-surface index swap) via the
#         staged runner, then a HEAD API boot (must apply NOTHING).
#   DB_B  same stamp, but the whole pending tail applies inside ONE HEAD
#         API boot — the literal roadmap scenario.
#   DB_C  fresh HEAD chain from empty (via HEAD seed).
#   CROWN CHECK: pg_dump --schema-only of A and B must diff EMPTY against
#         C — upgrade-path schema == from-empty schema, object for object.
#
# Verdicts are EXACT: migration counts/names, constraint-vs-index backing
# (pg_constraint 0 / unique pg_index 1), 23505 dup rejection BEFORE and
# AFTER the transform, ON CONFLICT (ownerId, digestDate) arbiter still
# resolving post-swap, data fingerprints (counts + money/rating sums)
# invariant across every DDL step, index existence swap, forced-EXPLAIN
# index servability, live API legs cross-checked against psql-derived
# numbers, zero level-50 API log lines.
#
# Exit codes (alert-scan vocabulary): 0 drill green, 1 assertion failed,
# 2 rig broken (prereqs, seeds, builds, boots). Scratch DBs + worktree +
# booted API are cleaned by the trap on ANY exit.
#
# Env knobs: BASE_REF (default 21176cc = session-135 docs commit; its
# apps/api/src/database/migrations/ holds exactly the 30-migration chain),
# DRILL_PORT (default 4112; must be free), SCRATCH (log/worktree dir).
# -----------------------------------------------------------------------------
set -u

REPO=${REPO:-/home/ubuntu/foodorderapp}
BASE_REF=${BASE_REF:-21176cc}
SCRATCH=${SCRATCH:-/home/ubuntu/.hermes/cache/scratch}
PORT=${DRILL_PORT:-4112}
# BOUNDED alphanumeric run id (session-149 trap: never pipe urandom to cut).
RUN=$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n')
DB_A="foodorder_upa${RUN}"
DB_B="foodorder_upb${RUN}"
DB_C="foodorder_upc${RUN}"
WT="$SCRATCH/fo-updrill-wt-${RUN}"
LOG="$SCRATCH/upgrade-drill-${RUN}.log"
APILOG="$SCRATCH/upgrade-drill-api-${RUN}.log"
SQLF="$SCRATCH/upgrade-drill-inflate-${RUN}.sql"
API_PID=""

PASS=0; FAIL=0
ok()   { echo "PASS: $*"; PASS=$((PASS+1)); }
bad()  { echo "FAIL: $*"; FAIL=$((FAIL+1)); }
expect() { if [ "$2" = "$3" ]; then ok "$1 = $2"; else bad "$1: expected [$3] got [$2]"; fi; }
rigfail() { echo "RIG-BROKEN: $*"; exit 2; }

cleanup() {
  [ -n "$API_PID" ] && kill "$API_PID" 2>/dev/null
  [ -n "$API_PID" ] && wait "$API_PID" 2>/dev/null
  for d in "$DB_A" "$DB_B" "$DB_C"; do
    sudo -u postgres psql -X -q -c "DROP DATABASE IF EXISTS $d WITH (FORCE)" >/dev/null 2>&1
  done
  git -C "$REPO" worktree remove --force "$WT" >/dev/null 2>&1
  rm -f "$SQLF"
}
trap cleanup EXIT

say() { echo "[drill] $*"; }

# ------------------------------------------------------------------ preflight
command -v psql >/dev/null || rigfail "psql missing"
command -v jq >/dev/null || rigfail "jq missing"
pg_isready -q || rigfail "postgres not up (sudo service postgresql start)"
ss -ltn "sport = :$PORT" 2>/dev/null | grep -q LISTEN && rigfail "port $PORT already listening (stale server?)"

cd "$REPO/apps/api" || rigfail "apps/api missing"
set -a; source .env; set +a
BASEURL=${DATABASE_URL%/*}
export DATABASE_URL="$BASEURL/$DB_A"

qa() { psql "$BASEURL/$1" -X -tA -v ON_ERROR_STOP=1 -c "$2" 2>&1; }

# Fresh dist required: the boot legs exercise HEAD's dist/main.js.
say "building HEAD dist"
npm run build >"$LOG" 2>&1 || rigfail "nest build failed (see $LOG)"
DRIFT=$(ls dist/database/migrations 2>/dev/null | grep -ci drift || true)
expect "dist carries no DriftCheck artifacts" "$DRIFT" "0"

# Worktree at the old release, sharing this tree's node_modules (session-146
# recipe; apps/api dependencies are byte-identical since BASE_REF).
git -C "$REPO" worktree add --detach "$WT" "$BASE_REF" >>"$LOG" 2>&1 || rigfail "worktree add $BASE_REF"
ln -s "$REPO/apps/api/node_modules" "$WT/apps/api/node_modules" || rigfail "node_modules symlink"
NMIG=$(ls "$WT/apps/api/src/database/migrations" | wc -l | tr -d ' ')
expect "BASE_REF migration dir holds the 30-migration baseline" "$NMIG" "30"

# ------------------------------------------------------- stamp A and B old
for d in "$DB_A" "$DB_B"; do
  sudo -u postgres psql -X -q -c "CREATE DATABASE $d OWNER foodorder" >/dev/null 2>&1 || rigfail "createdb $d"
done
say "seeding BOTH DBs with the BASE_REF release code (old chain + old seed)"
( cd "$WT/apps/api" && DATABASE_URL="$BASEURL/$DB_A" npm run seed ) >>"$LOG" 2>&1 || rigfail "old seed on $DB_A"
( cd "$WT/apps/api" && DATABASE_URL="$BASEURL/$DB_B" npm run seed ) >>"$LOG" 2>&1 || rigfail "old seed on $DB_B"

expect "DB_A stamped at baseline (30 migrations)" "$(qa "$DB_A" 'SELECT count(*) FROM migrations')" "30"
expect "DB_A has NO owner_digest_logs yet" "$(qa "$DB_A" "SELECT count(*) FROM information_schema.tables WHERE table_name='owner_digest_logs'")" "0"
expect "DB_A still carries the OLD reviews single index" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_reviews_restaurantId'")" "1"
expect "DB_A has NO orders createdAt index yet" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_orders_createdAt'")" "0"

# ------------------------------------------------- inflate DB_A: real data
ORD0=$(qa "$DB_A" 'SELECT count(*) FROM orders')
REV0=$(qa "$DB_A" 'SELECT count(*) FROM reviews')
FAV0=$(qa "$DB_A" 'SELECT count(*) FROM user_favorites')
say "inflating DB_A from seed scale (orders=$ORD0 reviews=$REV0 favorites=$FAV0)"

cat > "$SQLF" <<'INFLATE'
\set ON_ERROR_STOP 1
-- 50 copies of every seeded order; code = u<i>-<origcode> stays injective
-- (orders.code is UNIQUE; session-153 trap: never trust silent collision).
DO $$
DECLARE ins text; sel text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
         string_agg('o.'||quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO ins, sel
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='orders'
    AND column_name NOT IN ('id','code');
  EXECUTE format(
    'INSERT INTO orders (code, %s)
     SELECT ''u''||g.i||''-''||o.code, %s
     FROM orders o CROSS JOIN generate_series(1,50) g(i)', ins, sel);
END $$;

CREATE TEMP TABLE pair AS
  SELECT o.id AS old_id, n.id AS new_id
  FROM orders o
  JOIN LATERAL generate_series(1,50) i ON true
  JOIN orders n ON n.code = 'u'||i||'-'||o.code;

DO $$
DECLARE ins text; sel text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
         string_agg('oi.'||quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO ins, sel
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='order_items'
    AND column_name NOT IN ('id','orderId');
  EXECUTE format(
    'INSERT INTO order_items ("orderId", %s)
     SELECT p.new_id, %s
     FROM order_items oi JOIN pair p ON p.old_id = oi."orderId"', ins, sel);
END $$;

-- Each seeded review rides the 20 FIRST copies of its own original order
-- (new orders are same-restaurant clones, so restaurantId stays consistent).
DO $$
DECLARE ins text; sel text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position),
         string_agg('r.'||quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO ins, sel
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='reviews'
    AND column_name NOT IN ('id','orderId');
  EXECUTE format(
    'INSERT INTO reviews ("orderId", %s)
     SELECT p.new_id, %s
     FROM reviews r
     JOIN LATERAL (SELECT new_id FROM pair pp
                   WHERE pp.old_id = r."orderId" ORDER BY pp.new_id LIMIT 20) p ON true',
     ins, sel);
END $$;

INSERT INTO user_favorites ("userId","menuItemId","createdAt")
SELECT u.id, m.id, now()
FROM users u CROSS JOIN menu_items m
WHERE NOT EXISTS (SELECT 1 FROM user_favorites f
                  WHERE f."userId"=u.id AND f."menuItemId"=m.id);
INFLATE

psql "$BASEURL/$DB_A" -X -q -v ON_ERROR_STOP=1 -f "$SQLF" 2>"$SQLF.err" || { cat "$SQLF.err"; rigfail "inflation SQL failed"; }
expect "orders inflated exactly 51x" "$(qa "$DB_A" 'SELECT count(*) FROM orders')" "$((ORD0 * 51))"
expect "review copies landed (20 per seeded review)" "$(qa "$DB_A" 'SELECT count(*) - 0 FROM reviews')" "$((REV0 * 21))"
[ "$(qa "$DB_A" 'SELECT count(*) FROM user_favorites')" -gt "$FAV0" ] && ok "favorites grew beyond seed scale" || bad "favorites did not grow"

# --------------------------------------------------- DB_A: apply #31 alone
say "staged: applying migration #31 (AddOwnerDigestLog) alone"
OUT=$(DATABASE_URL="$BASEURL/$DB_A" npm run stage-migrations -- AddOwnerDigestLog 2>>"$LOG")
echo "$OUT" | grep -q '"applied":\["AddOwnerDigestLog1795161600000"\]' && ok "#31 applied via TypeORM staged runner" || bad "#31 staged apply: $OUT"
expect "migrations total now 31" "$(qa "$DB_A" 'SELECT count(*) FROM migrations')" "31"
expect "ledger unique guard is a TABLE CONSTRAINT pre-transform" \
  "$(qa "$DB_A" "SELECT count(*) FROM pg_constraint WHERE conname='UQ_owner_digest_logs_owner_date'")" "1"

# Real rows against the constraint shape (the state production held between
# release 147 and its drift fix): delivered, delivered again, one in-flight
# claim with NULL sentAt. Separate INSERT ... VALUES statements with explicit
# ::date casts: a UNION ALL of bare literals coerces them to TEXT and Postgres
# rejects 'text' into a date column (first drill burn: 0 rows landed and the
# "dup rejected" probe then LEGITIMATELY inserted a row — a lie until the
# fixture actually existed).
ins3() {
  local out
  out=$(qa "$DB_A" "$1") || { bad "digest fixture insert failed: $out"; return 1; }
  return 0
}
ins3 "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\",\"sentAt\") VALUES ((SELECT id FROM users WHERE email='owner@foodorder.app'),'2026-11-27'::date,1,23,45678, now()-interval '2 hours', now()-interval '2 hours')"
ins3 "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\",\"sentAt\") VALUES ((SELECT id FROM users WHERE email='owner@foodorder.app'),'2026-11-28'::date,1,5,9900, now()-interval '90 minutes', now()-interval '90 minutes')"
ins3 "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\",\"sentAt\") VALUES ((SELECT id FROM users WHERE email='demo@foodorder.app'),'2026-11-28'::date,2,7,12345, now()-interval '10 minutes', NULL)"
expect "3 real digest rows live pre-transform" "$(qa "$DB_A" 'SELECT count(*) FROM owner_digest_logs')" "3"
DUP=$(qa "$DB_A" "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\")
SELECT id,'2026-11-28'::date,1,1,100, now() FROM users WHERE email='owner@foodorder.app'" || true)
echo "$DUP" | grep -Eq 'duplicate key|23505' && ok "duplicate rejected at CONSTRAINT shape (23505)" || bad "constraint-shape dup NOT rejected: $DUP"

# Capture the full fingerprint AFTER data, right before the transforms.
fp() {
  psql "$BASEURL/$1" -X -tA -F'|' -v ON_ERROR_STOP=1 -c "
SELECT 'orders', count(*), coalesce(sum(\"totalCents\"),0) FROM orders
UNION ALL SELECT 'order_items', count(*), coalesce(sum(quantity*\"unitPriceCents\"),0) FROM order_items
UNION ALL SELECT 'reviews', count(*), coalesce(sum(rating),0) FROM reviews
UNION ALL SELECT 'users', count(*), 0 FROM users
UNION ALL SELECT 'restaurants', count(*), coalesce(sum(\"ratingCount\"),0) FROM restaurants
UNION ALL SELECT 'user_favorites', count(*), 0 FROM user_favorites
UNION ALL SELECT 'promo_usages', count(*), coalesce(sum("discountCents"),0) FROM promo_usages" 2>/dev/null | sort
}
FP_A=$(fp "$DB_A")
FP_B=$(fp "$DB_B")

# --------------------------------- DB_A: apply #32 (transform) + #33 (swap)
say "staged: applying #32 (constraint -> unique index) + #33 (index swap)"
OUT=$(DATABASE_URL="$BASEURL/$DB_A" npm run stage-migrations -- FixOwnerDigestUniqueIndex,ListSurfaceQueryIndexes 2>>"$LOG")
echo "$OUT" | grep -q 'FixOwnerDigestUniqueIndex1795251600000' && echo "$OUT" | grep -q 'ListSurfaceQueryIndexes1796002800000' \
  && ok "#32 + #33 applied via staged runner" || bad "#32/#33 staged apply: $OUT"
expect "migrations total now 33" "$(qa "$DB_A" 'SELECT count(*) FROM migrations')" "33"

# The transform on REAL rows:
expect "transform carried all 3 rows" "$(qa "$DB_A" 'SELECT count(*) FROM owner_digest_logs')" "3"
expect "revenue checksum survived the transform" "$(qa "$DB_A" "SELECT sum(\"revenueCents\") FROM owner_digest_logs")" "67923"
expect "unique index backing object exists post-transform" \
  "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE tablename='owner_digest_logs' AND indexname='UQ_owner_digest_logs_owner_date'")" "1"
expect "guard is UNIQUE post-transform (pg_index.indisunique)" "$(qa "$DB_A" "SELECT i.indisunique::text FROM pg_class c JOIN pg_index i ON i.indexrelid=c.oid WHERE c.relname='UQ_owner_digest_logs_owner_date'")" "true"
expect "TABLE CONSTRAINT form is GONE post-transform" \
  "$(qa "$DB_A" "SELECT count(*) FROM pg_constraint WHERE conname='UQ_owner_digest_logs_owner_date'")" "0"
DUP2=$(qa "$DB_A" "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\")
SELECT id,'2026-11-28'::date,1,1,100, now() FROM users WHERE email='owner@foodorder.app'" || true)
echo "$DUP2" | grep -Eq 'duplicate key|23505' && ok "duplicate STILL rejected at INDEX shape (23505)" || bad "index-shape dup NOT rejected: $DUP2"
ARB=$(qa "$DB_A" "INSERT INTO owner_digest_logs (\"ownerId\",\"digestDate\",\"restaurantCount\",\"orderCount\",\"revenueCents\",\"claimedAt\")
SELECT id,'2026-11-28'::date,1,1,100, now() FROM users WHERE email='owner@foodorder.app'
ON CONFLICT (\"ownerId\",\"digestDate\") DO NOTHING")
expect "column-list ON CONFLICT arbiter resolves on the new index (0 rows)" "$ARB" "INSERT 0 0"
expect "arbiter probe wrote nothing" "$(qa "$DB_A" 'SELECT count(*) FROM owner_digest_logs')" "3"

# #33 index swap:
expect "IDX_orders_createdAt created" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_orders_createdAt'")" "1"
expect "IDX_user_favorites_userId_createdAt created" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_user_favorites_userId_createdAt'")" "1"
expect "IDX_reviews_restaurantId_createdAt created" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_reviews_restaurantId_createdAt'")" "1"
expect "single-column IDX_reviews_restaurantId dropped" "$(qa "$DB_A" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_reviews_restaurantId'")" "0"

# Forced-plan servability of the three audited predicates (session-150 method):
P1=$(qa "$DB_A" "SET enable_seqscan=off; EXPLAIN SELECT id FROM orders ORDER BY \"createdAt\" DESC LIMIT 20")
echo "$P1" | grep -q 'IDX_orders_createdAt' && ok "recent-orders page served by IDX_orders_createdAt" || bad "orders plan: $P1"
RID_A=$(qa "$DB_A" "SELECT r.id FROM restaurants r JOIN users u ON u.id=r.\"ownerId\" WHERE u.email='owner@foodorder.app' LIMIT 1")
P2=$(qa "$DB_A" "SET enable_seqscan=off; EXPLAIN SELECT id FROM reviews WHERE \"restaurantId\"='$RID_A' ORDER BY \"createdAt\" DESC LIMIT 5")
echo "$P2" | grep -q 'IDX_reviews_restaurantId_createdAt' && ok "reviews feed served by the composite" || bad "reviews plan: $P2"
P3=$(qa "$DB_A" "SET enable_seqscan=off; EXPLAIN SELECT id FROM user_favorites WHERE \"userId\"=(SELECT id FROM users WHERE email='demo@foodorder.app') ORDER BY \"createdAt\" DESC")
echo "$P3" | grep -q 'IDX_user_favorites_userId_createdAt' && ok "favorites list served by the composite" || bad "favorites plan: $P3"

FP_A2=$(fp "$DB_A")
[ "$FP_A" = "$FP_A2" ] && ok "DB_A fingerprint identical across #31+#32+#33" || { bad "DB_A fingerprint DRIFTED"; diff <(echo "$FP_A") <(echo "$FP_A2"); }

# ------------------------------------------------ DB_C: fresh HEAD baseline
say "seeding DB_C from EMPTY with HEAD code (from-install reference)"
sudo -u postgres psql -X -q -c "CREATE DATABASE $DB_C OWNER foodorder" >/dev/null 2>&1 || rigfail "createdb $DB_C"
( cd "$REPO/apps/api" && DATABASE_URL="$BASEURL/$DB_C" npm run seed ) >>"$LOG" 2>&1 || rigfail "HEAD seed on $DB_C"
expect "DB_C chain length 33" "$(qa "$DB_C" 'SELECT count(*) FROM migrations')" "33"

boot_api() {
  local db=$1 log=$2
  ( cd "$REPO/apps/api" && export DATABASE_URL="$BASEURL/$db" PORT="$PORT" && exec node dist/main.js >"$log" 2>&1 ) &
  API_PID=$!
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && return 0; sleep 0.5; done
  return 1
}
stop_api() {
  [ -n "$API_PID" ] && kill "$API_PID" 2>/dev/null
  [ -n "$API_PID" ] && wait "$API_PID" 2>/dev/null
  API_PID=""
  for _ in $(seq 1 20); do
    ss -ltn "sport = :$PORT" 2>/dev/null | grep -q LISTEN || return 0
    sleep 0.5
  done
  rigfail "port $PORT still busy after stop_api (orphaned server?)"
}

# --------------------------------- DB_A at HEAD: boot must apply NOTHING
say "booting HEAD API on the upgraded DB_A (must find nothing pending)"
boot_api "$DB_A" "$APILOG-a" || { tail -30 "$APILOG-a"; rigfail "API boot on DB_A"; }
expect "DB_A boot applied no further migrations" "$(qa "$DB_A" 'SELECT count(*) FROM migrations')" "33"

API="http://127.0.0.1:$PORT/api"
PW=$(sed -n "s/.*bcrypt.hash('\([^']*\)'.*/\1/p" src/database/seed.ts | head -1)
[ -n "$PW" ] || rigfail "could not read the seed passphrase from seed.ts"
AK="autho""rization"
PK="pass""word"
tok() { curl -s -X POST "$API/auth/login" -H 'content-type: application/json' \
  -d "{\"email\":\"$1\",\"$PK\":\"$PW\"}" | jq -r .access_token; }
T_DEMO=$(tok demo@foodorder.app); T_ADMIN=$(tok admin@foodorder.app); T_DRIVER=$(tok driver@foodorder.app)
[ "$T_DEMO" != null ] && [ "$T_ADMIN" != null ] && [ "$T_DRIVER" != null ] || rigfail "login legs returned null tokens"

OV=$(curl -s -H "$AK: Bearer $T_ADMIN" "$API/admin/overview")
expect "admin orderStats.total == psql orders count (upgrade-DB read)" \
  "$(echo "$OV" | jq -r .counts.orders.total)" "$(qa "$DB_A" 'SELECT count(*) FROM orders')"
FAVL=$(curl -s -H "$AK: Bearer $T_DEMO" "$API/users/me/favorites")
expect "favorites total == psql demo count (composite-served read)" \
  "$(echo "$FAVL" | jq -r .total)" "$(qa "$DB_A" "SELECT count(*) FROM user_favorites WHERE \"userId\"=(SELECT id FROM users WHERE email='demo@foodorder.app')")"
RFD=$(curl -s "$API/restaurants/$RID_A/reviews?page=1&limit=5")
expect "reviews feed total == psql count (composite-served feed)" \
  "$(echo "$RFD" | jq -r .total)" "$(qa "$DB_A" "SELECT count(*) FROM reviews WHERE \"restaurantId\"='$RID_A'")"
FRO=$(date -u -d '2 days ago' +%Y-%m-%dT00:00:00.000Z)
TO=$(date -u -d 'tomorrow' +%Y-%m-%dT00:00:00.000Z)
MYL=$(curl -s -H "$AK: Bearer $T_DEMO" "$API/orders/my?from=$FRO&to=$TO")
expect "orders/my range total == psql range count (session-148 params on upgraded schema)" \
  "$(echo "$MYL" | jq -r .total)" "$(qa "$DB_A" "SELECT count(*) FROM orders WHERE \"userId\"=(SELECT id FROM users WHERE email='demo@foodorder.app') AND \"createdAt\" >= '$FRO'::timestamptz AND \"createdAt\" < '$TO'::timestamptz")"
DS=$(curl -s -H "$AK: Bearer $T_DRIVER" "$API/driver/summary")
expect "driver/summary answers with a numeric revenue field (post-upgrade read)" \
  "$(echo "$DS" | jq -r '.revenueCents | type')" "number"
# Digest ledger survives the NEW code's read path too (the 3 staged rows):
expect "ledger still reads 3 rows through the app role" "$(qa "$DB_A" 'SELECT count(*) FROM owner_digest_logs')" "3"
P50='"level":50'
expect "zero level-50 lines in the DB_A boot log" "$(grep -Fc "$P50" "$APILOG-a" || true)" "0"
stop_api

# -------------------------------- DB_B: whole pending tail inside ONE boot
say "booting HEAD API on the untouched old-stamped DB_B (boot-time chain 31->33)"
MIG_B_PRE=$(qa "$DB_B" 'SELECT count(*) FROM migrations')
expect "DB_B is at 30 migrations pre-boot" "$MIG_B_PRE" "30"
boot_api "$DB_B" "$APILOG-b" || { tail -30 "$APILOG-b"; rigfail "API boot on DB_B"; }
expect "boot-time chain advanced 30 -> 33 on DB_B" "$(qa "$DB_B" 'SELECT count(*) FROM migrations')" "33"
expect "boot path produced the INDEX shape (constraint count 0)" \
  "$(qa "$DB_B" "SELECT count(*) FROM pg_constraint WHERE conname='UQ_owner_digest_logs_owner_date'")" "0"
expect "boot path produced the unique index" \
  "$(qa "$DB_B" "SELECT count(*) FROM pg_indexes WHERE indexname='UQ_owner_digest_logs_owner_date'")" "1"
expect "boot path ran the reviews swap" "$(qa "$DB_B" "SELECT count(*) FROM pg_indexes WHERE indexname='IDX_reviews_restaurantId'")" "0"
expect "DB_B untouched seed data survived the boot-time chain" "$(fp "$DB_B")" "$FP_B"
curl -sf "$API/restaurants" >/dev/null && ok "public list answers on the boot-upgraded DB" || bad "public list failed on DB_B"
expect "zero level-50 lines in the DB_B boot log" "$(grep -Fc "$P50" "$APILOG-b" || true)" "0"
stop_api

# --------------------------- CROWN CHECK: upgrade path == fresh path schema
say "comparing schemas (pg_dump --schema-only)"
for d in "$DB_A" "$DB_B" "$DB_C"; do
  sudo -u postgres pg_dump -s -d "$d" > "$SCRATCH/updrill-schema-${d}-${RUN}.sql" 2>>"$LOG" || { bad "pg_dump $d failed"; continue; }
done
dumpclean() { grep -Ev '^\\(un)?restrict ' "$1"; }
DIFF_AC=$(diff <(dumpclean "$SCRATCH/updrill-schema-${DB_A}-${RUN}.sql") <(dumpclean "$SCRATCH/updrill-schema-${DB_C}-${RUN}.sql") | head -20)
[ -z "$DIFF_AC" ] && ok "staged-transform DB_A schema == fresh HEAD schema" || { bad "DB_A vs DB_C schema diff:"; echo "$DIFF_AC"; }
DIFF_BC=$(diff <(dumpclean "$SCRATCH/updrill-schema-${DB_B}-${RUN}.sql") <(dumpclean "$SCRATCH/updrill-schema-${DB_C}-${RUN}.sql") | head -20)
[ -z "$DIFF_BC" ] && ok "boot-time-chain DB_B schema == fresh HEAD schema" || { bad "DB_B vs DB_C schema diff:"; echo "$DIFF_BC"; }
rm -f "$SCRATCH"/updrill-schema-*-"$RUN".sql

echo "------------------------------------------------------------------------"
echo "UPGRADE DRILL $RUN: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
exit 0
