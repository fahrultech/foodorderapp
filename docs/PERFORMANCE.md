# API load testing and baselines

Six k6 workloads live in `ops/` (plus `load-test-mixed.js`, the hit/miss
ratio fleet of the November 24 session — full table in its own section below):

- `ops/load-test.js` — the READ-ONLY public storefront baseline. It bootstraps
  restaurant ids, then cycles through:

- `GET /api/restaurants?sort=rating&limit=20`
- `GET /api/restaurants/meta/cuisines`
- `GET /api/restaurants/:id`
- `GET /api/restaurants?search=rice&limit=20`

It does not create users, orders, payments, or other persistent data, and
never will — destructive traffic stays in its own scenario (below).

- `ops/load-test-auth.js` — the AUTHENTICATED WRITE scenario (session 82):
  per-VU signup, then browse → order → MOCK pay (intent → capture) →
  receipt/history reads. Runs ONLY against an isolated instance + disposable
  database; the full recipe is in "Authenticated write baseline" below.

- `ops/load-test-conditional.js` — the CONDITIONAL-GET replay scenario
  (session 104): one unconditional capture per iteration (asserts the
  session-103 cache headers) followed by two `If-None-Match` replays that
  MUST be 304. Read-only; aborts loudly if the target answers without a
  strong ETag + `Cache-Control: public` (e.g. `HTTP_CACHE_TTL_SEC=0`),
  because that would measure nothing. Since session 108 both legs send
  browser-shaped `Accept-Encoding: gzip` (k6's default is identity and
  would measure an unencoded wire the profile ships compression for),
  record per-leg `capture_ms`/`replay_ms` trends, and pin a numeric
  Content-Length on the capture — that header is the honest wire-size
  signal (k6 decompresses at the JS layer).

- `ops/load-test-private-replay.js` — the AUTHENTICATED private-read
  replay scenario (session 152, Phase 18 #2; owner portal pair added
  session 157, Phase 19 #2): per-VU signup + one seed-owner login with
  the restaurant id discovered via GET /restaurants/mine, then four
  bearer captures (`/users/me/favorites`, `/reviews/my`, and the owner
  pair `/restaurants/{rid}/orders` + `/restaurants/{rid}/orders/analytics`
  — the exact
  privateCacheTargetOf whitelist, drift-pinned in the contract test)
  followed by two `If-None-Match` replays each, which MUST be 304 with
  zero body bytes. The arm collapses BYTES, not SQL (the handler runs on
  every leg — the honest contract), so the run measures the browser-side
  revalidation economy: with REPLAYS_PER_ITERATION=2 the steady-state
  shape is exactly 4 full bodies per 8 collapsed ones per iteration
  (`private_full` / `private_304` counters). Read-only; aborts loudly if
  the captures answer without a strong ETag + `Cache-Control: private,
  no-cache` (e.g. `HTTP_CACHE_TTL_SEC=0` turns both cache arms off).

- `ops/load-test-write.js` — the WRITE LADDER over the cached+compressed
  stack (session 121, Phase 12; read ladder completed session 174, Phase 21
  #5): anonymous cache-whitelisted browse GET ->
  signup -> order create -> payment intent -> capture -> receipt GET +
  next-statuses probe + buy-again-plan revalidation (7 requests per
  iteration, the full post-checkout read family the real client makes).
  Contracts:
  ZERO 429s (any throttled response aborts the run, naming the bucket), and
  under `CACHE_ARM=on` (default) every browse response must prove the
  strong ETag + `Cache-Control: public` + the both-sides-of-1024B gzip
  threshold (>= decoded -> `Content-Encoding: gzip` + numeric encoded
  Content-Length; < -> byte-transparent identity). Each read leg also pins
  NOT-cache-marked (the whitelist family stays exactly the three public
  browse templates). `CACHE_ARM=off` pairs
  with an `HTTP_CACHE_TTL_SEC=0` boot for the control arm. Creates real
  rows: same isolated-rig rule as the auth scenario. This profile caught
  the `orders.code` birthday-collision 500 — see "Write ladder under the
  cached+compressed stack" below.

- `ops/load-test-guest.js` — the GUEST-shaped READ arm (session 181, Phase 22
  #6; Phase 24 #2 added the fourth leg; session 241 added the CRAWL legs):
  every read in the write ladder
  rides a bearer; a guest reaches the same routes through different rungs.
  `setup()` creates `GUEST_FIXTURES`
  anonymous orders and pays each
  once through the rt money ladder (intent + capture, no bearer — the
  one-click pay-from-email flow), minting the capability client-side with
  the product's own HMAC algorithm (dialect byte-identity + source-drift
  pinned in the contract test; the secret arrives via `RT_KEY`, resolved at
  run time). The iteration is then PURE READ: the same order's receipt
  through the `contactEmail` proof rung, through the `rt` rung, the
  payment list through `rt` (the three `guest_reads` legs), and — Phase 24
  #2 — the buy-again plan through a `rt` capability minted FRESH every
  iteration (its own `guest_plan_reads` counter + `plan_rt_ms` trend, so
  the 3x pin keeps its exact meaning): four legs, zero bearer, zero
  writes. Same
  ZERO-429 abort contract (the setup pays on the anonymous IP identity, so
  `RATE_LIMIT_PAYMENTS_MAX` must be relaxed at boot) and the same
  NOT-cache-marked pins: `/api/orders/...` never enters `cacheTargetOf`.
  Session 241 (Phase 35 #4): when the rig passes `WEB_URL` (the scratch
  `next start` origin), every iteration ALSO reads the crawler's two
  surfaces — `/sitemap.xml` + `/robots.txt` — on their own `crawl_reads`
  counter and `sitemap_ms`/`robots_ms` trends (legs 5+6; unset WEB_URL
  keeps the exact pre-session 4-leg shape). The web build is the
  FINGERPRINT-CACHED, GIT-IGNORED `apps/web/.next-perf` distDir sibling
  (appDir-relative — Next 15.5 mishandles absolute/escaped distDirs — and
  never the default `.next`, keeping scratch-baked origins out of every
  other boot; see "Crawl-cost legs" below).

Pure helpers (cart planning, payload shape, profiles) live in
`ops/load-test.lib.mjs` and are pinned by `ops/load-test.contract.test.mjs`
(`node --test ops/load-test.contract.test.mjs`).

The WRITE LADDER smoke arm is additionally guarded by a SCHEDULED runner —
`ops/perf-check.sh` (session 124): scratch DB + boot + k6 + exact DB
cross-check, exiting 0 green / 1 regression / 2 rig broken like the
alert-scan doctrine. Since session 182 the runner guards BOTH arms — the
write ladder AND the guest read arm. See "Scheduled write-ladder
regression check" below.

## Run it

With k6 installed:

```bash
BASE_URL=http://127.0.0.1:4000/api PROFILE=smoke k6 run ops/load-test.js
BASE_URL=http://127.0.0.1:4000/api PROFILE=load k6 run ops/load-test.js
BASE_URL=http://127.0.0.1:4000/api PROFILE=smoke k6 run ops/load-test-conditional.js
BASE_URL=http://127.0.0.1:4000/api PROFILE=smoke k6 run ops/load-test-private-replay.js   # per-VU signup -> bearer replay
BASE_URL=http://127.0.0.1:4000/api RUN_TAG=k128demo PROFILE=smoke k6 run ops/load-test-mixed.js  # RUN_TAG required (lowercase alnum)
BASE_URL=http://127.0.0.1:4100/api PROFILE=smoke k6 run ops/load-test-write.js   # scratch rig!
```

Or without a host installation:

```bash
sudo docker run --rm --network host \
  -v "$PWD/ops:/scripts:ro" \
  -e BASE_URL=http://127.0.0.1:4000/api \
  -e PROFILE=load \
  grafana/k6:latest run /scripts/load-test.js
```

Profiles:

- `smoke`: 1 VU for 15 seconds.
- `load`: ramp 0→10 VUs for 30 seconds, 10→25 for 1 minute, hold 25 for
  1 minute, then ramp to zero for 30 seconds.

The run fails when any threshold is missed:

- HTTP failure rate `< 1%`
- HTTP duration p95 `< 500 ms`
- HTTP duration p99 `< 1,000 ms`
- check success rate `> 99%`

Run only against an environment you are authorized to test. The default target
is localhost; set `BASE_URL` explicitly for every non-local run.

## Baseline — November 4, 2026

Environment:

- Local loopback between k6 and the production Nest build
- 2 vCPU (`AMD EPYC 7K62`), 1.9 GiB RAM
- Node.js 22.23.2
- PostgreSQL 16.15, canonical seed: 6 restaurants
- k6 2.3.0 in Docker

Results:

| Profile | Requests | Throughput | Failed | Checks | p95 | p99 | Max |
|---|---:|---:|---:|---:|---:|---:|---:|
| Smoke, 1 VU / 15 s | 75 | 4.98 req/s | 0% | 223/223 | 4.30 ms | 5.49 ms | 8.09 ms |
| Load, peak 25 VUs / 3 min | 15,027 | 83.41 req/s | 0% | 45,079/45,079 | 4.06 ms | 8.17 ms | 44.77 ms |

All thresholds passed and all 15,026 load-profile iterations completed without
interruption. `/api/health` still reported `status: ok` and `db: up` after the
run.

These numbers are a regression baseline, not a production capacity claim: the
client and server shared one host, there was no network/TLS/proxy overhead, and
the seed dataset is intentionally small.

## Authenticated write baseline — November 12, 2026 (session 82)

`ops/load-test-auth.js` implements recommendation 5 below: a full paying
customer cycle — **signup → browse → order → pay (MOCK gateway)** — kept in a
separate script so it is never mixed into the public browse baseline. One
iteration = 7 requests: auth signup (first iteration of each VU only),
`GET /restaurants/:id` (authenticated), `POST /orders`, `POST /payments`
(intent), `POST /payments/:id/capture`, `GET /orders/:id` (receipt, bearer
rung), `GET /orders/my?limit=5`, then 1 s think-time. The storefront cart is
client-side localStorage; its API-side equivalent is the menu browse +
order-create pair, and the cart plan (clear `minOrderCents` in integer cents,
per-line quantity capped at the DTO's 50, rotate dishes by iteration) is a
pure helper pinned by the ops contract test.

The scenario writes real rows, so the rig is isolated end-to-end:

```bash
# from apps/api, on top of the untracked .env — a scratch DB, relaxed guardrails
# (the JWT secret needs NO export — ConfigModule loads it from .env; the
#  process-env DATABASE_URL/PORT overrides below win over it)
export DATABASE_URL="${DATABASE_URL%/*}/foodorder_k6load" PORT=4100
export RATE_LIMIT_AUTH_MAX=20000 RATE_LIMIT_ORDERS_MAX=20000 RATE_LIMIT_PAYMENTS_MAX=20000
sudo -u postgres psql -c "CREATE DATABASE foodorder_k6load OWNER foodorder"
npm run migration:run && npm run seed && node dist/main.js &
# k6 hits it from docker (--network host); see the public section for the pattern:
#   -v "$PWD/ops:/scripts:ro" -e BASE_URL=http://127.0.0.1:4100/api -e PROFILE=smoke|load
#   grafana/k6:latest run --summary-export=/out/<tag>.json /scripts/load-test-auth.js
```

The relaxed buckets are boot-time env on this throwaway instance ONLY (the
default production limits — 10 auth / 30 orders / 10 payments per minute —
would 429-shed this traffic, and a 429 would pollute the latency sample).
Signup emails are always `loadtest-vu*@load.test`, which makes the post-run
database cross-check exact: every `orders_placed`/`payments_captured` counter
value was asserted against actual rows — orders all present, `pending`, each
holding exactly one `succeeded` payment; users = 1 (smoke) / 10 (load).

Profiles: `smoke` = 1 VU × 30 s. `load` = ramp to 5 VUs (20 s), to 10 (40 s),
hold 10 × 1 min, ramp down (20 s). The plateau is 10, not the browse
profile's 25: write iterations own a DB transaction, so this is the
apples-with-apples comparison for a write path.

Environment: same host as the November 4 baseline (2 vCPU EPYC, 1.9 GiB RAM,
Node 22.23.2, PostgreSQL 16.15, canonical 6-restaurant seed, k6 **v2.3.0** in
Docker, loopback). The payment-confirm gate stayed at its shipped default
(the flow pays and never owner-confirms, so it exercises the same path a
customer's does).

Results (all thresholds green, 0 failed checks):

| Profile | Iterations | Requests | Throughput | Failed | Checks | p95 | p99 | Max |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Smoke, 1 VU / 30 s | 29 | 176 | 5.76 req/s | 0% | 233/233 | 15.97 ms | 33.80 ms | 140.88 ms |
| Load, peak 10 VUs / 2m20s | 992 | 5,963 | 42.40 req/s | 0% | 7,937/7,937 | 13.69 ms | 24.14 ms | 126.76 ms |

The load profile sustained **~7.05 order-creates/s** (each: transactional
stock guard + order + line items + server re-pricing) plus 2 payment calls and
3 reads per iteration at sub-15 ms p95; average iteration wall time was 1.04 s
(think-time dominated — the server-side work was ~40 ms per iteration).
`/api/health` reported `status: ok` after the run; the scratch DB was dropped.

Same caveats as the public baseline: shared-host loopback, tiny seed dataset,
and the MOCK gateway settles synchronously — a real PSP round-trip will add
its own latency to the two payment calls, not to our server time.

Harness lessons from the first runs (all spec-side, zero product bugs):
k6's `Counter` is a **named** export of `k6/metrics`; a `http.post` with a
JSON string body but no `Content-Type` header reaches Nest as an unparsed
body (the 3 validation errors were correct behaviour); the summary-export
reports checks under `passes`/`fails` (not `pass`/`fail`); and the k6
container runs unprivileged, so the `--summary-export` directory must be
world-writable. Postgres side: `coalesce(<enum>, 'text')` needs an explicit
`::text`, and `GROUP BY 1` over a `col||'='||count(*)` expression is illegal —
group by the column.

## Storefront list-path audit — November 12, 2026 (session 79)

Phase 6 roadmap item "N+1 sweep on `/restaurants`". Method: Postgres
`log_statement='all'` scoped to a throwaway DB, seeded then inflated to
**8,994 restaurants + 53,955 menu items**, the API booted against it, and
every storefront list shape curl'd inside a marker-bracketed time window;
statement counts read back from the server log, plans via
`EXPLAIN (ANALYZE, BUFFERS)`.

Verdicts:

- **No N+1 exists.** `GET /restaurants` emits a CONSTANT 3 statements at
  `limit=1` and `limit=50` alike (list + count + ONE batched-IN hours pass —
  the session-68 batching holds). The old `menuItemCount subqueries` hint in
  the roadmap predates sessions 65–68's batched attaches and found nothing.
- **`/restaurants/meta/cuisines` was the real cost.** It loaded every row as
  a FULL entity (width 331, `ORDER BY name`, 3.1 MB quicksort at 9k rows) and
  de-duplicated in Node to answer a 12-value question. Now one
  `SELECT DISTINCT cuisine` (width 8, HashAggregate; plan cost 1054→486,
  and no 9k-object hydration per request in Node).
- **`search=` was un-indexable BY CONSTRUCTION.** `LOWER(col) LIKE '%t%'` —
  a function call on the column — can never use an index. Rewrote to plain
  `col ILIKE` (identical case-insensitive substring semantics) with LIKE
  metacharacters escaped, matching the `/api/search` rule; added the missing
  GIN `gin_trgm_ops` partner index on `cuisine` (session 69 covered
  name/description only, and an OR bitmap-scans only when EVERY arm has an
  index). Post-change plans: `bowl` BitmapOr over both trgm indexes
  (cost 553→489, heap hits 374→384 spread across bitmap fetches), selective
  `sate` touches **10 shared buffers vs 374** for the full scan, and the
  cuisine-only arm `east` is served by the new index (900 rows via
  `IDX_restaurants_cuisine_trgm`).
- **`city=` cost a 4th statement.** `leftJoin('r.cityEntity')` + skip/take
  flips TypeORM into its DISTINCT-ids two-query strategy. Replaced with a
  single-WHERE EXISTS semi-join (identical rows): probe back to 3 statements.
- **Sort indexes: deliberately NOT added.** The rating/createdAt/fee
  top-N sorts at 9k rows scan 374 pages already in `shared_buffers` and
  heapsort in ~40 kB — sub-millisecond. Adding btrees here would overfit,
  exactly the trap this document has warned about since November 4. If
  production telemetry shows the tables growing into hundreds of MBs,
  revisit `ORDER BY rating DESC` first.

## Admin panel bundle audit — November 14, 2026 (session 90)

Phase 8 roadmap item "admin panel bundle trim". Scope: client JS only,
the `/admin` route. Method: cold `rm -rf .next && next build` for the route
table, plus an EXACT measurement — summing gzip-9 sizes of every chunk
listed for `/admin` in `.next/app-build-manifest.json` (the rounded table
hides deltas this small).

Change: `TrafficPanel` moved from a static import to `next/dynamic`
(`ssr: false`). The page already renders it strictly behind
`metrics != null`, and a `dynamic()` chunk request only starts at first
RENDER — so the panel's chunk is fetched behind the `GET /api/admin/metrics`
round-trip, and on a metrics outage or 401 it is never downloaded at all.

Numbers (same tree, static import vs dynamic split):

| | BEFORE | AFTER | delta |
|---|---|---|---|
| `/admin` first-load JS (manifest gz sum) | 113,561 B | 113,295 B | **−266 B** (raw 386,660 → 384,466, −2,194 B) |
| route table | 4.84 kB · 114 kB | 4.54 kB · 113 kB | (rounding of the same gz bytes) |
| page chunk | 18,521 raw / 4,840 gz | 16,304 raw / 4,555 gz | panel code left the chunk |
| deferred async chunk | — | 5,818 raw / 1,962 gz | fetched only when metrics resolves |

Honest framing: the trim is SMALL because `TrafficPanel` is compact pure-DOM
React (no chart library — the "charts-adjacent DOM" label overstated it).
A successful visit nets −266 B gz (the async chunk costs more standalone
than inlined: `dynamic()` wrapper + its own compression dictionary). The
guaranteed win is the FAILURE path: zero panel bytes when metrics is
unavailable. No further split is warranted — the remaining 16 kB page chunk
is the three tables themselves, which are the route's reason to exist.

Verified: served-`/admin` HTML script tags list the new page chunk and
contain the async chunk hash **0 times** (not in first payload);
`admin-traffic.spec.ts` 2/2 green — lazy mount still mirrors the payload
DOM-for-DOM; full e2e suite green after the change.

## Public-read HTTP cache — November 18, 2026 (session 103)

`HTTP_CACHE_TTL_SEC` (default 15, `0` disables) puts a strong-sha256 ETag +
`Cache-Control: public, max-age=N` + `Vary: Authorization` in front of the
three anonymous public browse reads (`GET /api/restaurants`,
`GET /api/restaurants/:id`, `GET /api/search`), served from an in-process
URL-keyed store (500-entry cap, evict-oldest). The whole point is the DB:
the live smoke bracketed every request in query-logger windows and counted
statements per window:

| Window | Outcome | Statements |
|---|---|---|
| first read (capture) | 200 | 2–8 (real reads; list path = 2) |
| repeat read within TTL, no INM | 200 from store | **0** |
| `If-None-Match` within TTL | **304** | **0** |
| distinct `?limit=` variant first read | 200 | 4 |
| per-restaurant detail revalidation | 304 | **0** |
| after TTL expiry + INM, unchanged bytes | 304 | ≥1 — the read HAPPENS, the transfer is skipped |

The expiry row is the honest boundary: without a cheap server-side version
stamp, `max-age` only postpones the read, it does not cancel it after
expiry. What IS cancelled is the byte transfer and (within the TTL) the
read itself.

Metrics interaction (the roadmap asked for it): served hits keep their
samples because the cache middleware is registered after the metrics and
access-log listeners hook `finish`; the per-restaurant mint rule was
tightened from 2xx/3xx to **2xx only**, so a cold revalidation can never
mint a bucket, it only tops up `byStatus.3xx` (live: keys stable across a
304, `3xx` increments; the metrics-read exemption unchanged).

Latency shape: cache-served requests skip the pool entirely — on the live
dev boot a mixed capture/serve row averaged 5.8 ms across 4 samples with
the FIRST pool read still inside it; re-measure the served-only shape via
the k6 baseline (recommendation 6), which is where the throughput claim
belongs.
Staleness contract: `isOpenNow` on a cached copy can lag the clock by at
most the TTL; e2e boots the API with `HTTP_CACHE_TTL_SEC=0` so the suite
never reads a cached copy.

## Public browse re-baseline under the HTTP cache — November 18, 2026 (session 104)

PERFORMANCE.md recommendation 6: re-run the public browse profile now that
the three read routes are ETag-cached (session 103), as a NEW baseline —
never restated against the November 4 numbers. Same host (2 vCPU EPYC,
1.9 GiB RAM, Node 22.23.2, PostgreSQL 16.15, canonical 6-restaurant seed,
k6 **v2.3.0**), same scratch rig: fresh 28-migration chain + seed into
`foodorder_k6reb`, production build booted on :4100, k6 via `--network
host`. The API arm differs per run: `HTTP_CACHE_TTL_SEC=0` (control) vs
the shipped default `15`.

Results (all thresholds green, 100.00% checks, 0.00% failed requests):

| Profile | Arm | Iterations | Requests | Throughput | avg | p95 | p99 | Max |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| browse `load` | TTL=0 control | 14,982 | 14,983 | 83.15 req/s | 2.67 ms | 5.07 ms | 9.16 ms | 60.21 ms |
| browse `load` | **TTL=15 cached** | 15,111 | 15,112 | 83.86 req/s | 1.02 ms | **2.52 ms** | 4.7 ms | 37.63 ms |
| conditional `load` | TTL=15 replay | 15,048 | 45,145 | **250.74 req/s** | 0.55 ms | **1.29 ms** | 2.4 ms | 14.27 ms |

- **The cached arm halves p95** (5.07 → 2.52 ms) at identical iteration
  rate. k6 ships no HTTP cache and never sends `If-None-Match` on its own,
  so this gain is purely server-side: the served 200 skips the pool and
  the bytes hash.
- **The conditional arm measures the 304 path head-on**: 3 requests per
  iteration (1 capture + 2 replays, every replay answered 304 with the
  echoed ETag and an empty body — 150,481 checks all green). At the same
  25-VU shape the request count triples: 45,145 requests at 250.7 req/s,
  median 0.35 ms. This is the transfer-skipped ceiling, not a browse-
  throughput restatement.
- **Statements-per-request collapsed**, proven with the query logger
  (`log_statement='all'` ALTER DATABASE-scoped, marker-bracketed windows,
  run-unique markers, one full load profile each):

| Arm (load profile) | Requests | Logged statements | stmt/req |
|---|---:|---:|---:|
| browse TTL=0 (control) | 14,968 | 29,939 | **2.000** — the session-79 constant shape exactly |
| browse TTL=15 | 15,115 | 3,959 | **0.262** (7.6× collapse; ≈ the 25% always-SQL `meta/cuisines` quarter + per-URL TTL re-captures) |
| conditional TTL=15 | 45,139 | 144 | **0.003** (≈625× below control; 140 TTL re-capture SELECTs + one metrics-snapshot INSERT/DELETE cycle — replays never touch SQL) |

Harness lessons from the first conditional run (spec-side, zero product
bugs): k6 runs on Go, so response header names arrive **canonicalized**
over the JS bridge — `ETag` surfaces as `Etag`; reading `headers['ETag']`
yields undefined and the honest abort fired exactly as designed. The
profile's loud-abort contract (strong ETag + `Cache-Control: public` or
stop) is what caught it; TTL=0 itself stays byte-transparent (verified:
no `Cache-Control`, Express's weak auto-etag only, replay 200s — the
contract test keeps the three replay paths inside the session-103
whitelist, `/restaurants/meta/cuisines` deliberately excluded because it
can never 304).

## Response compression of the public browse payloads — November 19, 2026 (session 108)

Phase 10: gzip on top of the session-103 cache for the THREE whitelisted
reads (`GET /api/restaurants`, `/api/restaurants/:id`, `/api/search`). The
store keeps UNCOMPRESSED bytes and the strong ETag stays the sha256 of the
decoded payload — identical validator across the gzip and identity
variants (live curl proof: `sha256first32(gunzip(wire)) == ETag` on all
three paths, and the identity variant byte-equal to the decoded gzip
variant). `HTTP_COMPRESS_MIN_BYTES` (default 1024, `0` off, garbage ->
default) scopes the layer: non-whitelisted routes, HEAD, POST, 4xx/5xx and
sub-1 KiB bodies never see a res wrapper at all; `Vary` gains
`Accept-Encoding` ONLY on actually-encoded responses; 304s stay bodiless
and the zero-SQL revalidation claim survives under gzip (query-logger
window: 0 statements across a 304 + two store-served hits, one of them
re-encoded).

Results (all thresholds green, 100.00% checks, 0 failed requests; same
host and k6 v2.3.0 rig as session 104, fresh 28-migration scratch DB,
production build on :4100):

| Profile | Arm | Iterations | Requests | Throughput | avg | p95 | p99 | Max | data_received |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| conditional `load` | `HTTP_COMPRESS_MIN_BYTES=0` control | 15,043 | 45,130 | 250.58 req/s | 0.56 ms | 1.31 ms | 2.68 ms | 23.3 ms | 62.0 MB (1,375 B/req) |
| conditional `load` | **gzip (default)** | 15,022 | 45,067 | 250.32 req/s | 0.66 ms | 1.53 ms | 2.97 ms | 37.2 ms | **28.5 MB (633 B/req)** |
| capture leg only (`capture_ms` trend) | control | 15,043 | — | — | 0.605 ms | 1.32 ms | — | 23.3 ms | — |
| capture leg only (`capture_ms` trend) | **gzip** | 15,022 | — | — | 0.778 ms | 1.64 ms | — | 35.4 ms | list 6,914 -> 1,924 B (**72% off**) |

- **Wire bytes are the headline**: the conditional profile's total bytes
  received collapse 62.0 -> 28.5 MB (**54%**, driven by the per-path 72%
  on the restaurant list; the 304 replays are already bodiless and stay
  unchanged). The capture-leg `Content-Length` IS the encoded length
  (byte-exact, not chunked) — k6 reports it as 1,924 vs 6,914.
- **Throughput holds**: 250.32 vs 250.58 req/s at the identical 25-VU
  shape; the per-leg trends (new `capture_ms`/`replay_ms` in
  `ops/load-test-conditional.js`) put the gzip cost exactly where it
  belongs — the capture leg pays ~+0.3 ms at p95 for the per-request
  `gzipSync`, the replay leg is unchanged inside run noise. On this
  2 vCPU box the CPU was the constrained resource; headroom is bought
  with bandwidth, not latency.
- **The profile itself changed (session 108)**: k6 sends
  `Accept-Encoding: identity` by default, so BOTH arms now explicitly
  request `Accept-Encoding: gzip` (browser-shaped) and k6 decompresses at
  the JS layer — every existing check still reads decoded JSON; the raw
  `Content-Length` header is the honest wire-size signal. A loud
  numeric-`Content-Length` check was added to the capture contract.
- Cross-check against session 104: its control row (1.29 ms p95 aggregate,
  250.74 req/s) is what the B2 row reproduces — the replay-heavy shape is
  stable, and neither arm regressed it.

## Write ladder under the cached+compressed stack — November 23, 2026 (session 121)

Phase 12 Test item: session 104's conditional profile never exercised
writes, and the session-82 write ladder predates the cache and read the
restaurant detail BEARER'd — an anonymous-whitelist opt-out, so no write
baseline had ever touched the cached+compressed stack. `ops/load-test-write.js`
fills the gap: each iteration is an anonymous cacheable browse GET (also
proving the layers, or aborting), signup once per VU, order create, payment
intent + capture, and the bearer receipt read (pinned NOT cache-marked —
the layers stay byte-transparent off-whitelist).

**The first run did exactly what a write profile is for: it caught a REAL
product bug.** After 160 successful orders in the load arm (~200 rows on the
table counting seed + smoke), order-create answered 500 with
`duplicate key value violates unique constraint` on `orders.code`. The
column is UNIQUE while `generateCode()` drew 4 characters from the 31-char
alphabet via `Math.random()` with no collision guard — birthday-paradox
collision odds that grow QUADRATICALLY with table size (already ~2% by
200 rows, near-certain past ~1.6k), a time bomb that scales with business
volume (session 82's 992-order baseline sat on the lucky side of the curve).
Fixed in the same session: 6-char draws from `crypto.randomInt` (31^6 ~ 887M),
AND the create unit-of-work now re-runs up to 3 times on SQLSTATE 23505
with a FRESH code per attempt. The retry is safe by construction: the
failed INSERT rolls the whole transaction (stock decrements included) and
`em.save` re-mints the PK, so nothing double-takes; inside that transaction
the by-chance-collidable constraint is only the random code (promo caps
re-check under FOR UPDATE and raise plain 400s). Past the bound the
violation rethrows — the pre-fix behavior becomes the last resort, not the
first hit. +5 unit specs (`order-code-collision.spec.ts`) pin format, the
redraw-per-attempt, the non-unique pass-through, the exhaustion, and the
promo ledger surviving the extraction; a 13/13 live smoke proves the retry
DETERMINISTICALLY on the real driver — a BEFORE INSERT trigger raises 23505
on exactly the first two attempts (counter via `nextval`, since a table
UPDATE inside the trigger rolls back with every aborted transaction — first
smoke run burned that lesson), the bounded give-up writes NOTHING, and a
24-way concurrent create burst lands 24/201s with unique well-formed codes.

Rig: same host (2 vCPU EPYC, 1.9 GiB RAM, PostgreSQL 16, canonical
6-restaurant seed, k6 v2.3.0 in Docker `--network host`), fresh
`foodorder_k6write` on the full 29-migration chain + seed, production build
on :4100, `RATE_LIMIT_{AUTH,ORDERS,PAYMENTS}_MAX=20000` boot-time only on
this throwaway instance (shipped defaults are per-IP 10/30/10 per minute —
the payments bucket alone caps the ladder at 5 iterations/min/IP, so a
honest write baseline relaxes it exactly like session 82; the zero-429
assertion then proves THIS run was limiter-free). Arms: shipped defaults
(TTL 15 + gzip 1024) vs `HTTP_CACHE_TTL_SEC=0` control with compression
still ON (`CACHE_ARM=off` skips only the cache-header assertions).

Results (all thresholds green, 100.00% checks, 0 failed requests, 0 429s):

| Arm | Iters | Requests | req/s | avg | p95 | max | browse leg avg | write legs avg | Checks |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **cached (TTL 15, shipped)** | 506 | 2,536 | 18.09 | 6.05 ms | **12.71 ms** | 93.3 ms | **1.53 ms** | 25.6 ms | 6,076/6,076 |
| control (TTL 0, gzip on) | 505 | 2,531 | 18.01 | 7.01 ms | 13.79 ms | 128.0 ms | 5.22 ms | 26.8 ms | 4,546/4,546 |

Statements-per-request (query logger `log_statement='all'`, run-unique
`MARK_`-bracketed windows, `LOG: (statement|execute)` counted, DETAILs
ignored):

| Arm | Requests | Logged statements | stmt/req |
|---|---:|---:|---:|
| cached | 2,536 | 18,021 | **7.11** |
| control | 2,531 | 20,237 | **8.00** |

Honest reading: only an 11% collapse (vs the browse baseline's 7.6x) BECAUSE
the write legs dominate SQL — the cache covers ONE of five requests per
iteration. What it does buy: every in-TTL browse re-read costs ZERO
statements (browse leg 5.22 -> 1.53 ms avg) and the create+intent+capture
legs are untouched by the layers (~26 ms avg both arms) — compression and
cache are byte-transparent for writes, pinned per iteration by the receipt
check. (The cached window carries one 5-statement background snapshot tick;
the control window none.)

Post-run DB cross-check EXACT: 1,011 new orders in the two windows
(506+505 = the `orders_placed` counters), every one `pending` with exactly
one `succeeded` payment, 10 signup users (5 VUs x 2 arms), zero duplicate
`code` rows across the final 1,287-order table, zero rows outside the
seed-format + new-6-char grammar, zero 5xx lines in either API log window
(all post-fix 500s in the log belong to the deliberate smoke trigger).
`/api/health` `status: ok` after the run; scratch DB dropped.

Other harness lessons (all spec-side): the trigger helper table AND sequence
need `GRANT ... TO foodorder` — the trigger body runs as the APP role, and
an ungranted helper 42501s into a misleading 500 (the session-109 ownership
trap, re-earned); and a 500-class "PASS" must be attributed (the log stack
naming the simulated collision is now asserted, not the status code alone).

Smoke arm for the shape: 1 VU x 30 s, 29 iterations, 147 requests,
4.84 req/s, 352/352 checks, p95 16.6 ms, 0 429s.

## Search-shaped whitelist coverage — November 24, 2026 (session 126)

Phase 13's cache-whitelist decision item, resolved as **KEEP**: session
103 already whitelisted `GET /api/search` (full-URL keys, shared
500-entry evict-oldest store, template attribution) — the open part was
the explicit decision record (now in ARCHITECTURE.md) and the fact that
**no k6 profile ever rode the search route** (the list `search=` filter
is a different template; session 104's own leftover said so). Both
rotations gained a `/search?q=nasi&limit=10` leg: public browse is now a
FIVE-shape rotation, conditional replay a FOUR-shape one;
`ops/load-test.contract.test.mjs` pins every replay shape against the
`cacheTargetOf` template set (exact-path + uuid-gated mirror).

Live proof on a from-empty 29-migration scratch DB (TTL=60, snapshot
writer off, production dist on :4010; query-logger windows, run-unique
markers; 44/44 asserts, zero product bugs, zero 5xx, zero writes):

| Window | Outcome | Statements |
|---|---|---|
| `?q=nasi` capture | 200, strong quoted ETag, `public, max-age=60` | 3 |
| repeat within TTL, no INM | 200 served from store | **0** |
| `If-None-Match` within TTL | **304**, empty body | **0** |
| distinct `?q=sushi` first read | 200, DIFFERENT ETag (per-query keys) | 3 |
| bearer read | 200, NO Cache-Control (full opt-out) | 3 |
| anon repeat after bearer | still served, same ETag | **0** |
| 499 unique-query flood | every one captured | 998 (2/query) |
| newest flood entry replay | 304 — resident | **0** |
| OLDEST entry after the flood crossed the cap | 304, but honest re-read | 3 |
| 501st set: it evicted S2 too | capedge + S2 both re-read | 5 |

The eviction rows are the decision's spine: fan-out is real (a unique
`q` never hits), but the bounded store makes the worst case exactly a
re-read — never stale serving, never unbounded memory. Attribution
closes arithmetically: `GET /api/search` answered 6 requests as
`{2xx:5, 3xx:1}` after the ladder, 510 with `2xx+3xx` matching the total
after the churn, and the two k6 smoke arms grew the row to 579 with the
search legs included (conditional arm 74 iters / 223 reqs / 100% checks,
p95 2.15 ms — capture p95 3.90 vs replay p95 1.55; browse arm 75 iters /
76 reqs, 100% checks). These are SMOKE-arm numbers on a TTL=60 boot —
they do not restate session 104's load table, whose rotation recorded
there deliberately excludes the search leg as measured at the time.

API source untouched (jest delta 0, 102/1380), web delta 0.

## Five-shape browse LOAD re-baseline + mixed hit/miss ratio arms — November 24, 2026 (session 128)

Phase 14 #1, closing BOTH cache-era leftovers: session 126 recorded only
SMOKE-arm numbers for the new five-shape rotation (the load table still
described session 104's four shapes), and session 104's note that "a real
fleet interleaves capture and revalidation — a mixed hit/miss ratio
profile could cover intermediates" had never been built. Environment:
same host (2 vCPU EPYC, 1.9 GiB RAM, Node 22.23.2, PostgreSQL 16.15,
canonical 6-restaurant seed, k6 v2.3.0 via `--network host`), fresh
29-migration from-empty scratch DB, production dist on :4100, snapshot
writer OFF (`METRICS_SNAPSHOT_INTERVAL_SEC=0`) so every logged statement
belongs to the fleet, query logger ALTER DATABASE-scoped BEFORE boot,
marker-bracketed run-unique windows per arm.

Results (all thresholds green on every arm; 0.00% failed requests —
no 429s, no 5xx lines in any arm's API log):

| Profile | Arm | Iterations | Requests | Throughput | avg | p95 | p99 | Max | Checks |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| browse `load` | TTL=0 control (5 shapes) | 14,906 | 14,907 | 82.78 req/s | 3.69 ms | 8.33 ms | 15.09 ms | 65.63 ms | 44,719 |
| browse `load` | **TTL=15 cached (5 shapes)** | 15,104 | 15,105 | 83.90 req/s | 1.10 ms | **2.78 ms** | 5.57 ms | 29.45 ms | 45,313 |
| mixed `load` | 1 miss : 1 reval : 1 served, TTL=15 | 14,746 | 44,239 | **245.67 req/s** | 1.78 ms | 5.44 ms | 9.94 ms | 63.83 ms | 162,207 |

The cached arm reproduces session 104's headline on the completed
rotation: p95 8.33 to 2.78 ms at identical iteration rate (the added
search leg costs the control 2.4 stmt/req instead of 2.0, so only the
shape-comparable columns match the old table directly).

**The mixed ratio profile** (`ops/load-test-mixed.js`, shipped) cycles
three request classes per iteration on the SAME just-discovered URL — a
per-(VU, iteration) unique `/api/search?q=` key (the only whitelisted
template with an unbounded key space, i.e. what real misses are):
unconditional capture (true miss, handler runs, bytes stored),
`If-None-Match` revalidation (resident hit, 304, empty body), and an
unconditional recycle (fresh hit, 200 served from the store, zero SQL).
Measured composition: 14,746 of each class — every single revalidation
answered 304 (`revalidate_answered_200` absent, i.e. zero: no TTL or
eviction edge was hit in 44k requests) — and the latency split per
class: miss avg 3.74 ms / p95 7.84 / max 63.8; revalidation avg 0.84 /
p95 2.48; served avg 0.75 / p95 2.11.

Statements-per-request, from the query-logger windows (same method as
session 79/104: `LOG: (statement|execute)` lines between run-unique
markers, marker queries and DETAILs excluded):

| Arm (load profile) | Requests | Statements | stmt/req |
|---|---:|---:|---:|
| browse TTL=0 (5-shape control) | 14,907 | 35,776 | **2.400** — closes arithmetically, see constants below |
| browse TTL=15 | 15,105 | 3,460 | **0.229** (cuisines leg 3,021 + TTL re-captures 439, model 435) |
| mixed 1:1:1 | 44,239 | 29,494 | **0.667** = exactly 2 per iteration + 2 bootstrap |

Per-shape statement constants were PROBED on the same rig (five
marker-bracketed windows of 20 sequential curls, TTL=0 so every request
runs the handler): rating list 2, cuisines 1, restaurant detail 5, list
`search=` filter 1, `/search?q=nasi` 3 (matching q pays one more
statement than the 2 of a non-matching flood query — session 126's
flood truth). The control arm then closes EXACTLY, no fudge: 14,906
visits split 2,982 rating-list + 2,981 of each other shape, so
2,982 x 2 + 2,981 x (1 + 5 + 1 + 3) = 35,774, plus the 2 statements of
the k6 bootstrap list read = 35,776 measured.

The mixed arm's arithmetic is the whole point of a ratio profile: the
server cost is PREDICTED by the composition — miss fraction (1/3) times
statements per non-matching search capture (2) plus zero for both hit
classes — and the measured window equals the model to the last
statement (14,746 x 2 + 2 = 29,494). The bounded 500-entry store never
evicted a just-captured key out from under its own follow-up legs: at
plateau the insert rate is ~82.8 unique keys/s, so the eviction horizon
is ~6 s while the revalidate/recycle legs follow within 1 s of their
capture. That is session 126's KEEP decision confirmed at load rate —
fan-out misses are real, resident hits are free, and the worst case
stays exactly a re-read (it never even materialized here).

Reading notes:

- Wire bytes tell the 304 story: the mixed arm received 18 MB across
  44,239 requests (~406 B/req — two thirds empty 304s and tiny
  non-matching-search payloads) against the control's 43 MB across
  14,907 (~2.9 KB/req).
- `RUN_TAG` is REQUIRED (lowercase alnum, loud abort in setup): it keys
  the unique q so a rerun can never warm-survey an earlier arm's
  entries; the contract test pins the fail-loud matrix and the
  1:1:1 cycle order (`mixedLegKind` drives the legs, browse-identical
  VU stages, URL shape whitelist mirror).
- Ops-only increment: no API/web source touched (jest delta 0, web
  delta 0); `node --test ops/load-test.contract.test.mjs` green, and
  the CI ops gate (ci.yml line 55) runs the new pins automatically.

API source untouched. Scratch DB dropped after the runs.

## First Load JS+CSS budget gate — November 21, 2026 (session 115); ancestor-chain revision November 23, 2026 (session 118)

Phase 11 roadmap item "Perf: First Load JS budget gate". A zero-dep node
script, `apps/web/scripts/check-bundle-budget.mjs`, is the CI `web` job's
build-post step: after `next build` it reads `.next/app-build-manifest.json`
and FAILS the job when any core storefront route's exact first-load payload
exceeds the baseline table below.

Metric, as of session 118: gzip-9 sum of EVERY `.js` AND `.css` chunk
listed for the route's own manifest entry PLUS every ancestor layout entry
(`/layout` down to `${route}/layout`), each file counted once. The original
session-90 method summed only the route's OWN chunks, which session 117
proved blind: the root layout chunk and the global CSS chunk are not listed
for ANY pinned page, so SkipLink's real +209 B gz into `app/layout-*.js`
landed at margin +0 on all seven routes. Next's own printed table shares
the blind spot (its per-page `First Load JS` is Size + shared, no layout or
CSS rows) — the chain sum is deliberately broader: it is what the browser
actually loads on first paint. For `/` that is 135,768 B vs the printed
"107 kB": +6,749 B CSS, +12,087+2,148+4,117 B of client chunks reachable
only via the root layout, +3,704 B layout module.

Why exact bytes: the route table rounds to 1 kB and hides small deltas
(session 90 proved a 266 B gz win invisible there; session 117 a 209 B
layout loss).

Baseline = CI-MEASURED numbers (session 118): re-measured on a cold
`rm -rf .next && next build` from a CI-CLEAN checkout — no gitignored
`apps/web/.env.local`: a defined `NEXT_PUBLIC_API_URL` define-folds
`lib/api.ts`'s fallback branch and moved one shared client chunk (7621)
−39 B on EVERY route (session 115's +39-B anecdote was the same mechanism
seen through the old own-entry sums). Why CI is the source of truth:
absolute gzip sums are PATH-SENSITIVE — the `main-app-*` and
`app/layout-*` chunk hashes and sizes embed the checkout path, so the dev
box (`/home/...`-short) and the runner (`/home/runner/work/<repo>/<repo>`)
build those two chunks differently (measured by session 118's live A/B:
identical files everywhere else, −1/+6 B on exactly the two, under byte-
identical Node 22.23.2 + zlib 1.3.1-e00f703 on both sides; the Node-pin
arms of that A/B resolved to the SAME version, so it could not test a
Node delta — session 119 then proved one exists: the runner image moved
22.23.2 → 22.23.5 and rebuilt byte-identical app code, shifting every
route's sum exactly +5 B (annotation per-file diff across runs
45097501585/45120203711: ONE chunk, 2619-*.js, 3385 → 3390 gzip; shared
and counted once per chain, hence uniform). The web CI job is PINNED to
the measured version (22.23.5); a deliberate runner-Node upgrade now
means re-measuring the table on CI). The old own-entry sums agreed
across environments only because the path-embedded chunks happened to
compress to equal sizes there — luck the chain metric no longer relies
on. Runners are path-stable, so these numbers are; the local `next build`
gate run will show a phantom +4..+6 B margin on every route (local chunks
are the smaller side of the two path-embedded ones) — compare via
in-path `--print` A/B (session-117 doctrine) or read the CI annotations
the gate emits on failure (`bundle-budget`/`bundle-chain` titles,
anonymously API-readable). The prior CI-CLEAN reproducibility still
holds IN-PATH: the old-method own-entry sums of the same local build
reproduced the session-115 table byte for byte. Lockfile-pinned, so CI
rebuilds reproduce these bytes modulo runner-image changes. Tolerance is
ZERO by design — like the schema-drift gate, growth is either shrunk
back or re-measured deliberately on CI (or an exact-path replica build),
committing the new numbers WITH the change that grew the bundle.

Route set = the core storefront funnel (home, restaurant detail, cart,
checkout, map, receipt, order history) PLUS the portal/admin surfaces
(`/dashboard`, `/dashboard/analytics`, `/dashboard/kitchen`, `/driver`,
`/admin`) - portal coverage added by session 177 via the probe-and-adopt
CI cycle above - PLUS the owner board/menu/reviews and customer account
surfaces (`/dashboard/menu`, `/dashboard/reviews`, `/account`,
`/addresses`, `/favorites`, `/login`, `/register`) - slice 2 added by
session 203 via the same cycle. `/offline` is the only route that stays
unbudgeted (the SW shell has no app chunk to watch; split decisions of
the rest: sessions 90/114). Note the kitchen board ships at
`/dashboard/kitchen` (the roadmap's shorthand `/kitchen` is not a route).

Session-177 adoption (portal coverage — Phase 22 item 2): the five portal
rows below are CI-MEASURED numbers from probe run 47491904386 (web job
deliberately RED with budget 1; the portal rows led the table, so all five
`bundle-budget` annotations survived the ~10-entry truncation that swallowed
the two `/orders` informational rows - the failing run also proved the gate
ENFORCES portal rows, not just measures them). Runner toolchain confirmed by
the job's own notice: node v22.23.5, zlib 1.3.1-e00f703. Deltas vs the local
CI-clean build on the same tree: +3..+8 B (kitchen -2 B) - the session-118
phantom / session-159 wobble class, hence exact CI numbers adopted (one
documented re-adopt cycle accepted if a future leg lands over). The single
band-top exception: kitchen measured 156155 LOCALLY against CI 156153, so
its row adopts the higher leg (session-159 rule) and keeps both the CI gate
and local dev-time gate runs non-negative; the other four rows are exact CI.
In the SAME
run the five visible storefront rows measured exactly 13 B UNDER their
committed (padding-adopted) budgets - a free cross-check that this build
lineage is stable; those rows keep their headroom rather than being chased
down onto the baseline (session-159 doctrine).

Session-204 adoption (portal feed islands — UX verdict item): all three
portal pages moved their Socket.IO feed hook into ONE shared lazy island
(`apps/web/components/PortalWsIsland.tsx` behind `next/dynamic`, with
`LazyFeedBoundary` absorbing a failed chunk fetch). IN-PATH A/B on
CI-clean cold builds: the single-portal arms measured `/dashboard`
-12,199, `/dashboard/kitchen` -12,232 and `/driver` -12,201 with a UNIFORM
+19 B runtime-map tax on the other 18 rows; the shipped combined shape
measures -11,767 / -11,811 / -11,895 with UNIFORM +16 — the three portals
share ONE lazy chunk group, so the arms' taxes collapse into a single
runtime-map entry, while the island+boundary wrapper costs back ~0.4 kB of
page-chunk per portal route. The table adopts prior CI numbers plus the
COMBINED-arm measured deltas per row. Honesty ledger (session-197 rule):
an island fetches a 15,597 B gz group at mount (9829 12,683 + 6632 2,000 +
5349 914 — the same group the receipt island shares), so the win is the
CRITICAL PATH, not total bytes. Lowering the portal rows ratchets: a
change that static-imports the socket stack back into any portal page now
CI-reds `/dashboard`, `/dashboard/kitchen` or `/driver`.

Session-204 CI follow-up (run 50208020956): the first CI leg of the
new table red exactly three rows — `/register` 139586, `/checkout` 143127,
`/orders/my` 146586 vs budgets set 1..3 B lower — and the three portal
reductions PASSED with 9..14 B headroom, so the relief extrapolation held.
The three over rows are re-adopted to this run's measured legs (session-179
band-top protocol). `/cart` (adopted prior+1 = 140041) emitted NO error
annotation between its table-order neighbors => the leg measured within and
stays. Honest reading of the uniform leg: on THIS runner the +16 was NOT
uniform (register +16, checkout +4, orders/my -1 vs prior CI) — the
session-132/179 wobble class applies to extrapolated rows; adopt CI legs
first-run when a shift is small.

Session-203 adoption (slice 2 — Phase 26 item 3): the seven new rows are
CI-MEASURED via two deliberate-red probe runs. Probe A (run 48971926691,
web job 150624472537) led the table with `/dashboard/menu`,
`/dashboard/reviews`, `/account`, `/addresses`, `/favorites` at budget 1;
probe B (run 48973600219, web job 150629786133) did the same for `/login`
and `/register`. Band-top adoption (max of the runner leg vs the
CI-clean local build, .env.local aside, cold): menu 143,882 (local-led
by 2), reviews 141,769, account 140,428, addresses 140,473 (local-led
by 1), favorites 139,703, login 138,884, register 139,570 (all exact or
CI-led). Probe B's run re-measured the five already-adopted rows as a
free stability check: margins +0..+2, byte-stable across the two runs.
Both red runs also prove the gate ENFORCES the new rows, not just
measures them (the session-177 doctrine).

<!-- BUNDLE-BASELINE-START -->
| Route | Baseline First Load JS+CSS, full chain (B, CI-measured, node 22.23.5) |
|---|---|
| `/dashboard` | 145780 |
| `/dashboard/analytics` | 143615 |
| `/dashboard/kitchen` | 145114 |
| `/dashboard/menu` | 144095 |
| `/dashboard/reviews` | 142168 |
| `/driver` | 143852 |
| `/driver/[orderId]` | 143661 |
| `/admin` | 143139 |
| `/account` | 140634 |
| `/addresses` | 140678 |
| `/favorites` | 139909 |
| `/login` | 139098 |
| `/register` | 139784 |
| `/` | 136702 |
| `/restaurants/[id]` | 139776 |
| `/cart` | 140231 |
| `/checkout` | 143326 |
| `/map` | 138060 |
| `/orders/[id]` | 151628 |
| `/orders/my` | 147064 |

Session-263 adoption (Leaflet zoom thumb zone, Phase 40 #2): IN-PATH
A/B (HEAD cold build -> edited cold build, both CI-clean) measured a PURE
UNIFORM +37 B on ALL TWENTY rows (head 145693..136610 -> final 145730..136647
per row) — the ONE rule `.leaflet-container .leaflet-bar.leaflet-control-zoom
a` (44x44 + line-height 44) lives in the root globals CSS chunk every route
chain sums (session-118 full-chain method; an intermediate (0,2,1) selector
measured +30 — the longer final selector rides +7). Specificity (0,3,1)
beats BOTH Leaflet shapes regardless of the lazy-chunk cascade, and the
session-232 order truth was LIVE-CAUGHT this session: a same-(0,2,1) rule
`.leaflet-container .leaflet-bar a` TIES `.leaflet-touch .leaflet-bar a`
and the 360x800 audit STILL measured 30px — equal-specificity overrides
LOSE to the later lazy chunk. The two shapes: `.leaflet-bar a` (0,1,1,
26px) and `.leaflet-touch .leaflet-bar a` (0,2,1, 30px — the audit box).
Zero DOM change (no zoomControl:false, no custom buttons): the
focus-skip-a11y walk tail and the ring offsets ride the unchanged anchors;
zero new Tailwind utilities, zero new message keys; the /map storefront
zoom pair rides the same floor by construction. All twenty adopted
prior + 37; the local gate is OK with margins +42..+55 (inside the
session-141 local-vs-CI band). A CI re-measure of a few bytes is one
documented re-adopt cycle (session-190/179 protocol).

Session-262 adoption (shared header thumb-zone pass, Phase 40 #1):
IN-PATH stash/pop A/B (CI-clean, cold builds both arms) measured a PURE
UNIFORM +26 B on ALL TWENTY rows (head 145667..136584 -> new 145693..136610
per row) — this is the root-layout uniform class the previous three passes
deferred: the widened header (every nav handle `inline-flex min-h-11
items-center`, text links also `px-3`, theme/push/locale boxes 44x44) lives
in the app/layout chunk every route chain sums. Zero new Tailwind utilities
(tokens pre-compiled; the CSS chunk is byte-identical between the A/B arms —
the +26 is layout-chunk growth + id-map re-hash, session-149 class at +26),
zero new message keys, zero compact-only DOM. All twenty rows adopted
prior-adopted + 26; local margins land uniformly +50 (inside the
+42..+59 local-vs-adopted band, session-141 calibration). A CI re-measure of
a few bytes is one documented re-adopt cycle (session-190/179 protocol).

Session-261 adoption (history + receipt mobile parity pass #3, Phase 39 #5):
IN-PATH stash/pop A/B (CI-clean: .env.local aside, cold builds both arms)
measured `/orders/[id]` +71 B and `/orders/my` +38 B (the widened 44px
handles fold into the two routes' own chunks; PayButton/OrderVerify/
ReceiptBody/OrderAgainButton ride only these chains), `/dashboard` +5 B
(the shared CancelReasonDialog composer buttons also mount on the inbox),
and the session-149 map-wobble class: UNIFORM +1 B on the SEVENTEEN other
rows (the eight changed modules re-hash the shared id map — every token is
already compiled so the CSS chunk did not move; the lazy RateOrderCard
chunk is invisible to First Load, session-90 rule). Zero new message keys,
zero new Tailwind utilities, zero compact-only DOM (the sticky-footer audit
verdict was NO-GO on both surfaces — recorded in the DEVLOG). Rows adopted
prior-CI + exact measured delta; the two order routes keep the established
+46..+55 local-vs-adopted band (new-tree local 151510/146955) and the
+1-uniform rows keep their incidental headroom above it. A CI re-measure of
a few bytes is one documented re-adopt cycle (session-190/179 protocol).

Session-258 adoption (driver detail mobile parity, Phase 39 #2): IN-PATH
stash/pop A/B (CI-clean, cold builds both arms) measured a PURELY
PAGE-LOCAL growth: `/driver/[orderId]` +627 B (the compact-only sticky
ladder footer with its in-footer action-error strip, the NEXT_STATUS
rung, the busy-defer gates and the two padded 44px gate CTAs fold into
the detail page chunk) with the NINETEEN other rows byte-identical
(d=0). Zero new message keys (label/aria/busy text ride the board's
existing Portal keys) and zero new Tailwind utilities (the footer class
string is copied verbatim from `/driver`, so the shared CSS chunk is
byte-identical) — the uniform classes stayed inert by construction.
`/driver/[orderId]` re-adopted 142970 -> 143597 (= prior CI budget +
measured delta; the OLD arm read 142923 and every row read 42..55 B
under its committed number, the documented session-141 local-vs-CI
band; new-tree local reads +47 under the adopted row). A CI re-measure
of a few bytes is one documented re-adopt cycle (session-190/179
protocol).

Session-256 adoption (driver portal mobile parity, Phase 38 #5): IN-PATH
stash/pop A/B (CI-clean: .env.local aside, cold builds both arms) measured
a PURELY PAGE-LOCAL growth: `/driver` +374 B (the compact-only sticky job
footer, the extracted cue render helper, and the two padded 44px handles
fold into the driver page chunk) with the NINETEEN other rows
byte-identical (d=0). Zero new message keys (the footer label + aria ride
the card's existing Portal keys) and zero new Tailwind utilities (every
token — `inline-flex`, `min-h-11`, `shrink-0`, `truncate`, the cart bar's
safe-area arbitrary value — is already compiled app-wide), so the shared
chains stayed inert; `/driver/[orderId]` d=0 confirms no regroup. `/driver`
re-adopted 143414 -> 143788 (= prior CI budget + measured delta; local
margins byte-intact: new-tree local 143733 leaves +55, the established
band). A CI re-measure of a few bytes is one documented re-adopt cycle
(session-190 protocol).

Session-255 adoption (customer-side refund ledger on the receipt, Phase 38
#4): IN-PATH stash/pop A/B (CI-clean: .env.local aside, cold builds both
arms) measured the session-132 UNIFORM class: the one-key x two-locale
Order addition plus the lib/api list-payment-refunds growth moved EVERY
untouched row by EXACTLY +58 B (shared message-catalog/api chunk layer) —
and `/orders/[id]` by +278 (the +58 ride, plus +220 page-local for the
ledger fetch effect and the ul render). All twenty rows adopted prior-CI +
measured delta; local margins byte-intact (new-tree local reads +49..+55
under every adopted number, the established band). A CI re-measure of a
few bytes is one documented re-adopt cycle (session-190/179 protocol).

Session-254 adoption (admin crawl-coverage card, Phase 38 #3): IN-PATH
stash/pop A/B (CI-clean: .env.local aside, cold builds both arms) measured
a PURELY PAGE-LOCAL growth: `/admin` +149 B (the fourth CountCard, the
optional `suffix` prop and the coverage branch fold into the admin page
chunk) with the NINETEEN other rows byte-identical (d=0). The three-key x
two-locale Portal addition stayed below the shared-chain gzip floor (the
session-213/220 no-uniform shape) and the lib/api edit is interface-only
(erased at compile time, session-160 rule); zero new Tailwind combos (the
card reuses the existing CountCard classes). `/admin` re-adopted 142869 ->
143017 (= prior CI budget + measured delta; local margins byte-intact:
new-tree local 143006 leaves +11, the established band). A CI re-measure
of a few bytes is one documented re-adopt cycle (session-190 protocol).

Session-250 adoption (late-surface states parity, Phase 37 #4): IN-PATH
stash/pop A/B (CI-clean: .env.local aside, cold builds both arms) measured
SIX moved rows — `/dashboard/kitchen` +114, `/dashboard/reviews` +185,
`/driver` +126 (the grown `compact`-prop module folded into the chains that
inlined it), `/driver/[orderId]` −390 and `/orders/[id]` −392 (shared
regroup — the routes' chunk sets moved bytes across the union boundary once
OrderAgainButton joined the consumers; per-chunk attribution was not
preserved across the arms, only the exact per-ROUTE sums),
`/orders/my` +243 (OrderAgainButton now imports the furniture) — the other
FOURTEEN rows byte-identical. Zero new message keys, zero new Tailwind
utilities (every compact class exists app-wide), so the session-132/184
uniform classes did not fire. Rows adopted prior-CI + exact measured
delta; a CI re-measure of a few bytes is one documented re-adopt cycle
(session-190/179 protocol).

Session-231 adoption (driver-detail route-map card, Phase 33 #2):
IN-PATH stash/pop A/B (CI-clean: .env.local aside, cold builds both arms)
measured `/driver/[orderId]` +860 B PAGE-LOCAL (the route card section, the
second namespace instance and the OrderRouteMapView module folding into the
detail page chunk) PLUS the session-207/208 SHARED-REGROUP class on
`/orders/[id]` +569 B (OrderRouteMapView joins the receipt-driver module
intersection and the receipt chain regroups) — the other EIGHTEEN rows
byte-identical. The session-193 lazy-chunk UNIFORM class did NOT fire: the
dynamic() entry the card rides already existed in the runtime chunk map
(session 159) and this adoption adds zero new lazy entries, zero message
keys (the copy is the receipt's Order-namespace strings verbatim) and zero
new Tailwind combos (every class was already compiled app-wide). Rows
adopted prior-CI + exact measured delta; a CI re-measure of a few bytes on
the untouched thin-band rows is one documented re-adopt cycle
(session-190/179 protocol).

Session-228 measurement (driver-detail money furniture, Phase 32 #3 —
NO-GO, kept inline): the roadmap asked whether the items+money section
earns its first-paint bytes or should ride a disclosure. IN-PATH A/B
(CI-shape both arms: .env.local aside, cold builds; the HEAD arm printed
-2..-9 vs the committed CI rows — the documented session-118/120 local
phantom; deltas are the reading) on the fully implemented candidate (new
`dynamic()` import + collapsed `aria-expanded` disclosure reusing the
Portal.itemsLabel string, zero new catalog keys): the session-193
lazy-chunk UNIFORM class measured +18 B on nineteen of the twenty rows
(the runtime chunk-map grows a registration per new lazy entry) while
`/driver/[orderId]` printed -185 B — a TABLE-WIDE net +157 B. The
extracted chunk itself is 683 B gz (1815 raw) against the ~203 B it
vacated from the page chunk: an expanding courier pays +480 B plus one
extra round trip on exactly the pickup-verification journey the detail
page exists for (session-225 rationale), and a non-expanding visitor
saves only 185 B (<0.2% of the route) while every other route load pays
+18. Verdict: the furniture EARNED its bytes — the candidate was
reverted unshipped (zero app diff: no budget rows move, no chunk-absence
probe needed since nothing lazy ships, no dynamic-guard inventory move).
Numbers live here so any future split of this route starts from this
measurement instead of a fresh build.

Session-228 follow-up (same day, live CI): the docs-only push f9f171e->5f7530e
went RED on the web job with ZERO app diff — five genuinely-over rows,
byte-identical content: `/driver/[orderId]` measured 142442 (budget 142437,
+5), `/driver` 143230 (+1), `/dashboard/menu` 143973 (+1), `/register`
139662 (+1), `/checkout` 143204 (+1); the run's notices re-confirmed the
visible passing rows inside the band (margins +0..+5, session-179
pair-mapping by budget number). The session-177 exact-CI adoptions simply
had zero headroom against this run's leg — the documented +4..+10 wobble class.
Re-adopted ONLY the five over rows to this failing run's measured numbers;
passing rows keep their incidental headroom untouched. Expect this push's
web job green first-try.

Session-226 adoption (driver detail LIVE feed, Phase 32 #1): IN-PATH stash/pop
A/B (CI-clean: .env.local aside, cold builds both arms; the OLD arm printed
the committed table EXACTLY on all twenty rows — the baseline was honest)
measured the new dynamic-import registration as the session-193 lazy-chunk
UNIFORM class: +19 B on ALL nineteen existing rows (the PortalWsIsland chunk
already existed, yet the entry's map text grew the shared webpack runtime),
while `/driver/[orderId]` grew +1940 (19 uniform + 1921 page-local: feed
island mount, debounced re-read ladder, STATUS_CAP announce pair, poll rung).
Every row re-adopted prior-budget + measured delta, per the split-is-never-
table-safe doctrine; zero new message keys by construction (the announce and
sync-issue copy ride the inbox catalog).

Session-225 adoption (driver detail surface, Phase 31 #4): IN-PATH stash/pop
A/B (CI-clean: .env.local aside, cold builds both arms) measured the message-
catalog + lib/api edits as a UNIFORM class: +50 B on the ten portal/funnel
rows and +42 B on the eight lighter storefront/admin rows (the new keys and
the widened restaurant Pick ride the shared chain — session-132 class), while
`/driver` additionally grew +91 PAGE-LOCAL (cue Link, card deep link, the
id-carrying cue state pair) for +141 total. The nineteen existing rows were
re-adopted prior-budget + measured delta (local margins +2..+15 inside the
established band, session-220 shape). The NEW row `/driver/[orderId]` ships
at budget 1 as the session-177 DELIBERATE RED PROBE: its first CI leg lands
in the red run's `bundle-budget /driver/[orderId] measured=` annotation (the
row leads its section so the ~10-error cap never swallows it); the follow-up
ADOPTED band-top: run 51297051075 (web job 158462323182) measured the CI leg
at 140,494 B — 1 B under the local cold-build 140,495 — so the table carries
the local-led band-top 140495; the same run's notices re-confirmed every
re-adopted row on the runner (margins +4..+10, session-179 pair-mapping by
budget number). ADOPTED (session-225 follow-up).

Session-220 adoption (driver new-assignment cue, Phase 30 #3): IN-PATH
stash/pop A/B (CI-clean: .env.local aside, cold builds both arms) measured a
PURELY PAGE-LOCAL growth: `/driver` +234 B (the cue state trio, the
first-appearance gate in feedEvent, the busy/hidden deferral + flush
effects, and the cue row fold into the driver page chunk) with the
EIGHTEEN other rows byte-identical (d=0). The one PortalStates key x two
locales again stayed below the shared-chain gzip floor — the session-213/218
no-uniform shape — so no band-top pre-fund. Zero new Tailwind combos (the
cue row reuses the kitchen cue's exact class string). `/driver` re-adopted
142835 -> 143069 (= prior budget + measured delta, local margin +14 inside
the established band).

Session-218 adoption (kitchen cue actionable deep-link, Phase 30 #1):
IN-PATH stash/pop A/B (CI-clean: .env.local aside, cold builds both arms)
measured a PURELY PAGE-LOCAL growth: `/dashboard` +72 B (the mount deep-link
adoption effect + the selection-safe restaurant membership guard fold into
the dashboard page chunk) and `/dashboard/kitchen` +80 B (the cue Link wrapper,
href derivation, and CTA span) with the SEVENTEEN other rows byte-identical
(d=0). The one-key x two-locale Portal addition stayed below the shared-chain
gzip floor — the session-213 shape, whose no-uniform page-local adoption
held green through five following CI runs — so no band-top pre-fund this
session; a CI uniform wobble would cost one documented re-adopt cycle. Zero
new Tailwind combos (flex/w-full/justify-between/gap-2/flex-1/text-sky-700/
font-black all already compiled app-wide). Adopted rows = prior budget +
exact measured delta; local margins +9/+4 land inside the established
+4..+18 band.

Session-217 adoption (kitchen new-order cue, Phase 29 #4): IN-PATH
stash/pop A/B (CI-clean: .env.local aside, cold builds both arms) measured a
UNIFORM +2 B on all NINETEEN rows (one short Portal key x two locales riding
the shared message-catalog chain — the session-132 class at its lowest ever
leg) PLUS +239 B page-local on `/dashboard/kitchen` (241 total: the cue row,
the created-kind gate in the feedEvent callback, and the deferred-flush
machinery fold into the kitchen page chunk; the lib/use-order-feed.ts and
lib/ws-feed.ts edits ride the LAZY island chunk and the type-only ws-feed
export adds zero first-load bytes). Zero new Tailwind combos (every cue class
was already compiled app-wide). Adopted rows = prior budget + the exact
measured per-row delta, keeping every local margin byte-intact; a CI
re-measure of a few bytes is one documented re-adopt cycle if it lands.

Session-213 kitchen adoption (page-local, IN-PATH A/B): the lane-aging badge
touched `app/dashboard/kitchen/page.tsx` + two new Portal message keys. The
cold in-path A/B read `/dashboard/kitchen` 143764 (HEAD) -> 144029 (modified)
= +265 B with the other EIGHTEEN rows byte-identical — the messages-*.json
uniform class did not fire this time (a two-key Portal addition stayed inside
the kitchen page's own chunk graph locally). Adopted on the established
method: prior CI-measured number + measured delta (143807 + 265 = 144072);
no pre-guessing for the CI leg (session-141 calibration band ~+44..+59 B of
local-vs-CI headroom is already inside the adopted number).

Session-211 re-adopt (runner wobble, zero-web-diff push): the session-211
push touched ONLY an e2e spec + docs — `git diff` between the green 3965381
run and red run 50459656859 is apps/web 0 lines — yet the web gate went RED
on five rows over by exactly +5 B (/orders/my 146591/146586, /checkout
143132/143127, /cart 140046/140041, /register 139591/139586, /login
138905/138900) while every other row read under: the session-209 adoptions
measured EXACTLY at their adopted numbers (/dashboard/menu 143900/143900,
/dashboard/reviews 141790/141790 — the zero-headroom band again, green THIS
leg) and the dashboard/kitchen/analytics rows passed with −2..−6 B. Read
protocol followed: 22 annotations complete, failure side = five measured/
budget error pairs (error-first emission => no cap-swallow possible);
content-unchanged rows NOT pre-guessed upward; only the five genuinely-over
legs re-adopted to THIS failing run's measured numbers (the observed band
top). The five are precisely the 1..5 B-headroom leftovers of the
session-204 adoption — the wobble class has now cycled through both
session-208's and session-204's thin bands; the other fourteen rows keep
their incidental headroom.

Session-209 re-adopt (runner wobble, zero-web-diff push): the session-209
push touched ONLY e2e specs + docs — `git diff` between the green ef0f65f
run and d0c3aca is apps/web 0 lines — yet the web gate went RED on five
rows over by exactly +2..+5 B (menu 143900/143898, reviews 141790/141785,
account 140449/140444, addresses 140493/140489, favorites 139724/139719)
while every other row read byte-stable (/admin -4, /driver d=0,
/dashboard -3 — notices confirm the pass side). This is session-179's
WOBBLE CLASS on zero-headroom rows: session-208 adopted exact prior-CI +
delta on margins as thin as +0, so any runner drift over 0 breaks them.
Read protocol followed: annotations arrived complete (22 total, no
cap-swallow; failures pair each route with its bundle-chain), content-
unchanged rows NOT pre-guessed upward, only genuinely-over legs re-adopted
to THIS failing run's measured numbers (they are the observed band top).
The other fourteen rows keep their incidental headroom.

Session-208 adoption (Phase 27 #5 — island-boundary rule to the last five
lazy arms): IN-PATH A/B (CI-clean: .env.local aside, cold builds both arms)
measured the SHARED-REGROUP class again, this time in the FAVOURABLE
direction. `LazyFeedBoundary` gained five more static importers (admin,
analytics, OrderRouteMapView, RestaurantMapView, and the existing receipt
chain), so it left the 4-entry intersection into a wider shared chunk:
`/orders/[id]` −423 B gz, `/dashboard` −378, `/dashboard/kitchen` −353,
`/driver` −275, `/orders/my` −86 SHED, while the three newly-wrapping pages
grew page-local only — `/dashboard/analytics` +124, `/admin` +121, `/map`
+117 (boundary class + wrapper elements; `/map` picked the module up through
`RestaurantMapView` at its choke point). ELEVEN rows byte-identical. Rows
adopted prior-CI + measured delta; the five reductions ratchet any
re-inlining of the boundary into per-page copies. Budget gate on the final
local build: ALL 19 rows within budget, margins +0..+15.

Session-207 adoption (Phase 27 #3 — receipt island-boundary parity): the
IN-PATH A/B (CI-clean: .env.local aside, cold builds both arms) measured a
SHARED-CHUNK regrouping, not a page-local delta. Adding `LazyFeedBoundary`
to `ReceiptBody`'s static imports moved the module from the three portal page
chunks into a 4-entry intersection: `/orders/[id]` +554 B gz (boundary class
+ two wrapper elements), `/orders/my` +86 B (module-id text churn riding the
re-grouped shared chain — the route renders no boundary itself), while
`/dashboard` −40, `/dashboard/kitchen` −31 and `/driver` −9 SHED from the
extraction; the other FOURTEEN rows byte-identical. Rows adopted prior-CI +
measured delta; the three portal reductions ratchet any re-inlining. Budget
gate on the final local build: all 19 rows within budget, margins +0..+15.

Session-205 adoption (Phase 27 #1 — cancel-reason window picker): IN-PATH
A/B (CI-clean: .env.local aside, cold builds both arms) measured a PURELY
PAGE-LOCAL growth — `/dashboard/analytics` +253 B and `/admin` +266 B with
the SEVENTEEN other rows byte-identical (d=0). The picker is the card's own
module code riding each page chunk (session-201 fold, admin +13 the same
chunk-grouping wobble); the two new Portal keys x two locales fell BELOW
the gzip-9 floor on the shared chain, so unlike the session-201 uniform
+62 leg there is NOTHING to distribute. Zero new Tailwind combos — the
segment buttons reuse the orders/my date-range class strings verbatim.
Adopted rows = prior budget + exact measured delta, keeping the local
margins byte-intact (analytics +9, admin +12, both rows inside the
established +4..+18 CI band). A few-byte CI re-measure is one documented
re-adopt cycle (session-190 protocol); the 17 d=0 rows carry zero risk.

Session-201 adoption (Phase 26 #1 web half — cancel-reason rollup cards):
IN-PATH stash/pop A/B (CI-clean: .env.local aside, cold builds both arms)
measured a UNIFORM +62 B on all twelve rows PLUS page-local on top:
`/dashboard/analytics` +1,117 total and `/admin` +1,119 total (the
CancelRollupCard module folds into each page's own chunk; the admin leg
measures +2 more — the two pages land the shared card in slightly
different chunk groupings). The uniform leg is the session-132/172 class:
six new Portal keys x two locales + the two lib/api client methods ride
the shared chain; zero new Tailwind combos and zero new dynamic imports
(the card is a plain static section, no second lazy entry — the
session-193 chunk-map class does NOT apply). Adopted rows = prior budget +
the exact measured per-row delta, keeping every local margin byte-intact
(all twelve land in the established +4..+18 band against the new-tree
build). A CI re-measure of a few bytes is one documented re-adopt cycle
(session-190 protocol).

Session-197 adoption (Phase 25 #3 deferred-hydration audit): `ReceiptBody`
lazy-loads OrderLiveFeed (third lazy island; `ssr: true` default, the
`{!offline && ...}` gate is the code-split gate). IN-PATH stash/pop A/B
(CI-clean: .env.local aside, cold builds both arms) measured UNIFORM +43 B
on the rows that grow only through the shared chain (the new lazy entry
registers in the shared `webpack-*.js` runtime chunk-map — the session-193
class, this leg measuring the chunk 2388 -> 2431; +43, not +19, is simply
this entry's map text) — PLUS page-local relief on `/orders/[id]` of −14,701
(net −14,658 with the uniform leg): chunks 9829 (engine.io/socket.io-client,
12,716 B) and 2132 (feed transport wrapper, 2,451 B) LEAVE the receipt chain
entirely — it was the only budgeted storefront route carrying the socket
stack — while 5546 shed 359 B (the island's own component code) and 5719
REGROUPED +834 B (session-193 gotcha recurring: freed modules re-fold into
the neighbour chunk; the route-SUM is the honest measure). Three portal rows
measured NEGATIVE (dashboard −391, kitchen −352, driver −258): the split
reshuffles their shared-chunk graph favourably (their static `use-order-feed`
import keeps 9829 in their chains; the negatives are regrouping the A/B
exists to measure, adopted as seen). `/orders/my` measured −43 (byte-
plausible regroup of the order-route shared modules). PaymentPanel was
AUDITED lazy as a third arm and REJECTED on measurement: marginal relief
only 1,704 B (+20 uniform — the second lazy entry) against every live
receipt always paying the fetch, and it carries the route's core ACTION
(the pay CTA, ?pay=1 handoff) — starving it behind one more fetch is a UX
regression the ratchet must not buy (ARCHITECTURE chunk-policy rule,
network-trust + action-core splits). Adopted rows = prior budget + the exact
measured per-row delta; `/orders/[id]` RATCHETS DOWN 165417 -> 150759,
locking the −14,658 as the new ceiling. All twelve local margins land in the
established +4..+18 band. A CI re-measure of a few bytes is one documented
re-adopt cycle (session-190 protocol).

Session-195 adoption (signed-in receipt claim rung): IN-PATH stash/pop A/B
(CI-clean: .env.local moved aside, cold builds both arms) measured a UNIFORM
+13 B on all twelve rows PLUS +219 B page-local on `/orders/[id]` (total
+232 there). The uniform leg is the session-132/160 class arriving at the
band top the A/B protocol exists to catch: four new Order-namespace keys x
two locales + the `claimOrder` client method ride the shared chain, while
zero new Tailwind combos were introduced (the card reuses the compiled
amber container, the brand CTA classes and the `aria-disabled:cursor-wait`
/ `aria-disabled:opacity-50` pair). The receipt-local leg is the
client-gated claim card + the claim state machine in ReceiptBody — SSR DOM
unmoved for every existing spec, so only the pinned receipt route grows.
Adopted rows = prior budget + the exact measured per-row delta (+13, or
+232 for `/orders/[id]`), keeping every local margin byte-intact (all
twelve hold their prior +9..+15 headroom against the NEW-tree build).
A CI re-measure of a few bytes is one documented re-adopt cycle (session-190
protocol).

Session-193 adoption (Phase 24 #5 receipt-island code-split): `ReceiptBody`
now lazy-loads RateOrderCard via `next/dynamic` at the App-Router default
`ssr: true` (SSR HTML unchanged; the `{!offline && completed}` JSX gate is
the code-split gate — session-90 doctrine). CancelReasonShown was TRIED
lazy in the same position and REVERTED on measurement: its lazy chunk is
320 B gz but the genuine first-load relief was only ~111 B (the old chunk
mostly held modules the static receipt parts still need), and unlike the
rating card the offline RESTORE renders it client-side through a dead
network — 111 B never buys a ChunkLoadError surface (ARCHITECTURE chunk-
policy rule). IN-PATH A/B (same path, CI-clean .env.local aside, cold
builds): UNIFORM +19 B on all twelve rows (each new on-demand chunk
registers in the shared `webpack-*.js` runtime chunk-map — the rides-
everywhere class, halved vs the two-chunk leg's +38) PLUS page-local
−1024 B on `/orders/[id]` (net −1005; the lazy rating chunk measures
1728 B gz, fetched only by completed receipts), and the plain +19 uniform
on the other eleven rows. Adopted rows = prior budget + the exact measured
per-row delta — `/orders/[id]` RATCHETS DOWN 166190 -> 165185, locking the
reduction as the new ceiling (deliberate documented re-measure per the
script's own doctrine) — with every session-192 +4..+18 margin
byte-intact (new local margins +4..+18 across all twelve). A CI re-measure
of a few bytes is one documented re-adopt cycle (session-190 protocol).

Session-191 adoption (pure-busy rung completion — PayButton, ThemeSwitcher,
reviews Load-more, account notify/delete, reply composer clear): IN-PATH
stash/pop A/B (CI-clean: .env.local moved aside, cold build both arms)
measured a UNIFORM +37 B on all TWELVE rows PLUS +31 B page-local on
`/orders/[id]` (the PayButton attribute/class swap rides that route's own
chunk). The uniform leg is the session-184/189 class recurring with ZERO new
Tailwind combos (every converted rung reuses the already-compiled
`aria-disabled:cursor-wait` / `aria-disabled:opacity-50` rules) and ZERO
message-key changes — the ThemeSwitcher edit lands in the Header module the
root layout imports, which the session-118 ancestor-chain method counts on
EVERY budgeted route. Adopted rows = prior budget + the exact measured
per-row delta (+37, or +68 for `/orders/[id]`), keeping every row's
+4..+18 local margin byte-intact; a CI re-measure of a few bytes is one
documented re-adopt cycle (session-190 protocol).

Session-189 adoption (busy-disabled completion on /orders/my + addresses):
IN-PATH stash/pop A/B (CI-clean: .env.local moved aside, cold build both
arms) measured a UNIFORM +15 B on all TWELVE rows PLUS +15 B page-local on
`/orders/my` (testid + the aria attribute/class swap fold into the history
route's own chunk; the addresses page is NOT a budgeted route). The uniform
leg is the session-184 class recurring with ZERO new Tailwind combos (both
converted surfaces reuse the `aria-disabled:cursor-wait` /
`aria-disabled:opacity-50` rules the dashboard/menu/dialog chunks already
compiled) and ZERO message-key changes — the shift is the shared-chain
module-id/compression wobble the A/B protocol exists to catch, landing on
exactly the 184-era +15 value. Adopted rows = prior budget + the exact
measured per-row delta, keeping every row's +4..+18 local margin intact;
a CI re-measure of a few bytes is one documented re-adopt cycle.

Session-190 CI follow-up (auth-form busy-disabled slice): the IN-PATH A/B
measured UNIFORM ZERO on all twelve rows (the three changed pages are not
budgeted routes, zero new CSS combos, zero message keys) — the honest
NO-ADOPT verdict — yet CI run 48484374937 still went web-RED on ONE row:
`/dashboard/kitchen` measured 156189 vs budget 156185 (+4), annotations
proving every other row landed at or under its number (dashboard/analytics/
driver/admin measured EXACTLY at budget). This is the session-179 band-
wobble class recurring on byte-unchanged page chains (the failing run's
bundle-chain listing shows the shared webpack runtime chunk shifted — the
three added page-module attributes ride the module-id map). Per that
run's protocol: re-adopt ONLY the genuinely-over row to the failing run's
measured number (the observed band top); zero-margin rows that PASSED keep
their number — pre-chasing a wobble down onto every baseline is the
documented anti-pattern.

Session-187 adoption (receipt claim): IN-PATH stash/pop A/B (CI-clean:
.env.local moved aside, cold build both arms) measured BYTE-IDENTICAL sums
on eleven rows and page-local ONLY on `/orders/[id]` +120 (the client-gated
claim card in ReceiptBody + three Order-namespace message keys + the
useAuth thread; the card renders only post-hydration for a signed-out
viewer of an UNOWNED email-bearing receipt, so no existing spec's receipt
DOM moves). `/register` is not budgeted; its zero-DOM prefill effect does
not touch any listed route. Adopted row = prior CI-measured 165906 + the
exact measured delta. A CI uniform wobble from the message-key additions
(session-137 class) would cost one documented re-adopt cycle if it lands.

Session-186 adoption (magic-link buy-again rung): IN-PATH stash/pop A/B
(CI-clean: .env.local moved aside, cold build both arms) measured
BYTE-IDENTICAL sums on ten rows and page-local ONLY on the two order
routes: `/orders/[id]` +21 (ReceiptBody forwards the `?rt=` capability to
the OrderAgainButton mount + the prop threads into the plan call) and
`/orders/my` +20 (the same OrderAgainButton chunk is imported by the
history pills). No new message keys, no new CSS utility combos, no shared
lib/api change (the client method's `receiptToken` opt has existed since
session 149) — so the session-132 uniform class does NOT apply and the
other ten rows are untouched. Adopted rows = prior CI-measured + the
exact per-row measured delta (session-149/159/173 doctrine); the full
182-test e2e suite ran with the attributes already in the tree. A CI
re-measure of a few bytes is one documented re-adopt cycle if it lands.
CONFIRMED GREEN first-try: run 48255908888 — all five jobs (web build, E2E
182, API jest, PG15+PG16 drift) success; the two re-adopted order rows
(`165906` / `146400`) held within budget with no second cycle needed.

Session-184 adoption (busy-disabled -> aria-disabled conversion): IN-PATH
stash/pop A/B measured a UNIFORM +15 B on all TWELVE rows — the new
`aria-disabled:opacity-60` / `aria-disabled:cursor-not-allowed` utility
combos extend the SHARED CSS chunk every route loads (session-132 class;
ZERO messages-catalog changes this session) — plus page-local on top:
`/dashboard` +18 (inbox action attributes), `/orders/[id]` +20 (OrderVerify),
`/orders/my` +33 (the CancelReasonDialog also mounts on history cards; the
menu-page/dialog conversions fold into the NOT-BUDGETED /dashboard/menu
chunk). Adopted rows = prior budget + the exact per-row measured delta,
keeping each row's local-vs-CI-clean headroom intact (all 12 margin +4..+18
locally); a CI re-measure of a few bytes is one documented re-adopt cycle.

Session-179 adoption (kitchen-note length cap): IN-PATH stash/pop A/B on
the checkout `maxLength={500}` attribute measured +6 B PAGE-LOCAL on
`/checkout` and BYTE-IDENTICAL sums on the other eleven routes (a plain
React attribute folding into the checkout route's own chunk — no shared
chunk or messages-catalog change, so no uniform class this session; the
full 174-test suite ran with the attribute already in the tree). Adopted
row = prior CI-measured 142830 +6 = 142836 (session-173/172 doctrine); a
CI re-measure of a few bytes is one documented re-adopt cycle if it lands.

Session-179 CI follow-up (run 47767504022): the checkout prediction HELD —
`/checkout` measured 142829, 7 B UNDER the adopted 142836 (and a byte
BELOW the old 142830 — the page-local +6 A/B landed, CI-side legs cancel
it). The run instead went red on the FIVE PORTAL ROWS (+4..+6 over):
their content is byte-identical to the three green runs since the
session-177 probe-and-adopt, so this is the recorded wobble class
(session-159 mechanism proof: two CI runs of byte-identical web content
measuring UNIFORM +5 apart) hitting rows adopted to EXACT CI numbers
with zero headroom. Re-adopted per session-120/159 doctrine to THIS
failing run's measurements as the band top: dashboard 157874,
analytics 141737, kitchen 156159, driver 155075, admin 141108. The
storefront rows keep their incidental +7 headroom (never chase a wobbly
measurement down onto the baseline). `/orders/[id]` and `/orders/my`
were table rows 11-12 — beyond the ~10-annotation feed cap (session-177
truth) — so unmeasured; their content is unchanged since the last green
run and their budgets carry adoption headroom, no action.

Session-173 adoption (tracking-page delivery ETA tick): IN-PATH stash/pop A/B
measured +59 B PAGE-LOCAL on `/orders/[id]` (OrderLiveFeed tick effect + the
`data-eta-tick-sec` attribute + live-sync constant folding into the receipt
route's own chunk) and BYTE-IDENTICAL sums on the other six routes — the new
`ETA_REFRESH_INTERVAL_MS` export adds no bytes to chunks that never reference
it, so no uniform class this session. Adopted row = prior CI-measured row
+59 (session-149/159/172 doctrine); a CI re-measure of a few bytes is one
documented re-adopt cycle if it lands.

Session-172 adoption (customer-side cancel reason): IN-PATH stash/pop A/B
measured a UNIFORM +87 B on all seven routes (`CancelReason.shownLabel`
1 key x2 locales + the runtime `CANCEL_REASON_LABEL_KEYS` map in lib/api
riding the shared chain — session-132/138 class, pre-funded whole) and
page-local on top: `/orders/[id]` +157 B (ReceiptBody line + the shared
CancelReasonShown module folding into the receipt chunk), `/orders/my`
+19 B (card line; the module chunk is already counted on the receipt leg).
Rebuild reproduced the measured numbers byte-identically. Adopted rows =
prior CI-measured rows + the A/B deltas (session-149/159 doctrine); a CI
re-measure of a few bytes is one documented re-adopt cycle if it lands.

Session-168 adoption (a11y pass #3 — driver/kitchen/portal-tabs/menu-dialog):
IN-PATH stash/pop A/B measured a UNIFORM +25 B on all seven routes (1 key x2
locales `Portal.actionAria` + the PortalTabs/driver/kitchen/MenuItemForm
edits riding the shared chain — session-132/138 class, pre-funded whole).
Adopted rows = prior CI-measured rows +25; a CI re-measure of a few bytes is
one documented re-adopt cycle.

Session-166 adoption (cancel-reason composer): IN-PATH stash/pop A/B measured
a UNIFORM +134 B on all seven routes (the 15-key `CancelReason` catalog +
lib/api additions riding the shared chain — session-132/138 class, pre-funded
whole; rebuild reproduced the numbers exactly) and +1030 B on `/orders/my`
(+896 B page-local for the mounted dialog component on top of the uniform
class). `/dashboard` also carries the component but is not a budgeted route.
Per session-141/149 the adopted numbers are local deltas on the CI-measured
rows; a CI re-measure of a few bytes is one documented re-adopt cycle.

Session-149 adoption (server buy-again plan): IN-PATH stash/pop A/B measured
a UNIFORM +47 B on all seven routes (the 3-key OrderAgain catalog addition
+ lib/api type/helper riding the shared chain chunk — session-132 class,
pre-funded whole per session-138/140) and +377 B total on the two ORDER
routes (server-first island + drift panel: +330 B page-local on top of the
uniform class). Per the session-141 calibration the adopted numbers are
local deltas on the CI-measured rows; a CI re-measure of a few bytes is one
documented re-adopt cycle if it lands. CI FOLLOW-UP (run 46133968793): six
enumerated routes measured budget-1..budget-3 (local-to-CI shift +48..+50,
session-141 band); `/orders/my` read 145086 — ONE byte over the adoption —
re-adopted to the run's CI number per session-145 (only the genuinely-over
row moves; untouched rows keep their headroom). `/orders/[id]` fell off the
(truncated) annotation feed but provably fits the uniform shift: local
163804 + 48..50 <= budget 163854.

Session-151 adoption (driver daily summary): IN-PATH stash/pop A/B measured a
UNIFORM +18 B on all seven routes, reproduced identically across both arms
(lib/api driverSummary method + 7 Portal catalog keys riding the shared
chain — session-132 class, pre-funded whole per session-138/140). Adopted
rows = prior CI-measured rows + 18 per the session-149 doctrine.
Session-155 adoption (favorites grouping): the first CI gate on the change
went RED (+1..+3 B) even though the edit was PAGE-LOCAL to an UNPINNED route.
In-path stash/pop A/B proved the cause: UNIFORM +10 B on ALL seven routes —
a new import edge (StockBadge default + Menu-namespace hook use) reshuffled
the shared chain layout (session-132 class: the table is never page-local
safe without the A/B, and a positive LOCAL margin on the table's rows is NOT
evidence of CI headroom — the local-vs-CI phantom hides the sign). Adopted:
the five enumerated rows to run 46413522203's exact CI numbers (measured
budget-over +1 for `/`, +3 for the other four); the two TRUNCATED rows
(session-132 feed limit again) to the failing run's local-absolute + the
observed offset band's TOP (+42..+44 measured across the five known legs):
orders/[id] 163832+44=163876, orders/my 145064+44=145108. CONFIRMED GREEN: run
46415092637 passed every job on the adoption commit (the two band-top rows
came in within budget, no second cycle).
Session-156 adoption (owner payout ledger web card): the edit is
PAGE-LOCAL to the UNPINNED /dashboard/analytics route + lib/api type/method
+ nine Portal catalog keys, but per the session-155 lesson the table is
never assumed safe: IN-PATH stash/pop A/B measured a UNIFORM +13 B on all
seven routes (the messages-JSON shared-chain class of session-132/137/140).
Pre-funded per session-138/140: every budget row +13 (local-adopted delta
on the CI-measured rows); a CI re-measure of a few bytes is one documented
re-adopt cycle if it lands.
CONFIRMED GREEN first-try: CI run 46570223287 all five jobs success (bundle-budget +13 adoption held every route within budget, both PG15/PG16 drift checks zero, E2E 156 incl. zz-owner-payouts). No second re-adopt cycle was needed.
Session-159 adoption (tracking-page route map): IN-PATH stash/pop A/B
measured a UNIFORM +36 B on all seven routes (five Order-namespace
catalog keys x two locales riding the shared chain — session-132/137/140
class) PLUS +1,424 B page-local on `/orders/[id]` (ReceiptBody route card
+ the dynamic wrapper; the OrderRouteMap Leaflet chunk itself is ASYNC —
render-time only, invisible to the manifest sum, session-90 gate).
Adopted rows = prior CI-measured numbers +36 (six untouched routes) and
+1,417 total on `/orders/[id]`; the two derivations agree to the byte —
local-new + the per-row path-phantom offsets measured this session
(+42 cart, +43 home/restaurants/map, +44 checkout and the two order
routes) equal prior + 36 exactly, and the post-fix rebuild (extra
routeMapDropOff key) measured BYTE-IDENTICAL on the six untouched rows
with +7 B page-local on the receipt. A CI
re-measure of a few bytes is one documented re-adopt cycle if it lands.
CI FOLLOW-UP (run 46638596314): the +36 uniform prediction was BYTE-EXACT —
five untouched rows measured exactly AT the adopted budgets, /map 1 B under.
The receipt row went RED at 165312 vs 165306: the table kept the 4-key-era
+1,417 while the fix key added +7 that only the prose caught. Re-adopted
the single over row to this run's CI number 165312 (session-145 rule —
untouched rows keep their exact-hit headroom). WEB GATE CONFIRMED GREEN
on the re-adopt (run 46639779669 web job success; that run's E2E job
flaked on a docs-only tree — the code-identical first run passed 159/159,
local repeats x3 green; the NEXT run 46641882318 E2E came back 159/159
GREEN exactly as predicted for a retries:0 flake — the flake-net roadmap
item owns the re-seed-retry policy this exposed).
WOBBLE RE-ADOPT (run 46641882318): the SAME web content measured UNIFORM
+5 B on every enumerated route (webpack runtime hash flipped 10bd5a33->
5e5ae0fe between runs 2 and 3, sizes identical — a byte-for-byte
docs-only-diff CI run pair, session-120 wobble CLASS with a newly-proven
mechanism: the build itself is not deterministic at the +/-5 B level
across runners even with toolchain pins reported identical — node
v22.23.5 zlib 1.3.1-e00f703 on both legs). Exact-hit rows have ZERO
headroom against that wobble, so every row moves to run 46641882318's
number (the five enumerated at their measured +5; the two order rows the
TRUNCATED feed omitted — session-132 class — to their uniform-class
projections 165312+5 and 145157+5). This is not re-measuring downward
into a wobble — it adopts the TOP of the observed CI wobble band as
headroom, per the session-155 band-top doctrine.
Session-160 adoption (drop-off map pin): IN-PATH stash/pop A/B measured a
UNIFORM +0 B on six routes and +62 B page-local on `/orders/[id]`
(165269 -> 165331; OrderRouteMap two-pin + ReceiptBody legend + the two
Order catalog keys fold into the receipt chunk; the Addresses keys ride the
NOT-BUDGETED /addresses chunk, and lib/api edits are interface-only = erased
at compile time). Per the session-137 doctrine a messages/*.json addition is
pre-funded as a uniform class REGARDLESS of the local read — this 8-key x2
catalog growth matches the 137/138 class that measured local-zero and CI'd
+9 on all seven rows — so the band TOP +9 was adopted on every route, plus
the measured +62 on top for the receipt. Re-adopt cycles remain the fallback
if the CI phantom lands outside the offset band.

5; the two order rows the
TRUNCATED feed omitted — session-132 class — to their uniform-class
projections 165312+5 and 145157+5). This is not re-measuring downward
into a wobble — it adopts the TOP of the observed CI wobble band as
headroom, per the session-155 band-top doctrine.
Session-160 adoption (drop-off map pin): IN-PATH stash/pop A/B measured a
UNIFORM +0 B on six routes and +62 B page-local on `/orders/[id]`
(165269 -> 165331; OrderRouteMap two-pin + ReceiptBody legend + the two
Order catalog keys fold into the receipt chunk; the Addresses keys ride the
NOT-BUDGETED /addresses chunk, and lib/api edits are interface-only = erased
at compile time). Per the session-137 doctrine a messages/*.json addition is
pre-funded as a uniform class REGARDLESS of the local read — this 8-key x2
catalog growth matches the 137/138 class that measured local-zero and CI'd
+9 on all seven rows — so the band TOP +9 was adopted on every route, plus
the measured +62 on top for the receipt. Re-adopt cycles remain the fallback
if the CI phantom lands outside the offset band.

<!-- BUNDLE-BASELINE-END -->

Session-145 CI follow-up: the gate went red on session 144's HEAD (run
45981541633) and the SAME per-route sums reproduced byte-identically on
session 145's own push (run 45995537348) — two byte-identical failing runs
is a real tree shift, not the session-120 wobble (per session-118). Five
routes landed +1..+6 B over their tables. Re-adopted ONLY the five
over-budget rows to the failing runs' exact CI numbers (163460 / 137112 /
142436 / 139409 / 138945); `/` (measured 135871, UNDER its 135873) and
`/orders/my` (exactly AT 144408) keep their tables per the session-120
caveat (untouched rows retain incidental headroom rather than chasing a
shared-chunk drift down onto the baseline).


Session-141 CI follow-up: the first gate run (3e01f4e, run 45932682970) read
`/orders/[id]` 163454 (44 over the locally-measured adoption) and every
enumerated UNTOUCHED row 3-8 UNDER its table number (the uniform local-to-CI
shift on this build measured +44, session-118 class). Re-adopted ONLY the
over-budget row to the run's exact CI number; the under-budget rows keep
their incidental headroom (session-120 caveat). `/orders/my` was absent from
the (truncated) annotation feed and absorbed inside its headroom — the gate
listed exactly one failure.

Session-141 note: Phase 16 #3 (fully-offline receipt restore) adds
`OfflineRestoreIsland` + `OfflineCard` to the `/offline` page graph. No
messages edit (all keys reused) — no uniform class. The receipt-graph modules
(CachedReceiptFallback + its static ReceiptBody import chain) are now shared
by TWO route entries (`/orders/[id]` and `/offline`), which regroups chunk
boundaries: the local in-path gate reads `/orders/[id]` 163410 (+595 vs the
session-140 local HEAD sum 162815 — real eager-chain growth of the receipt
graph, not noise), the other six routes moved -3..+2 (noise). `/offline` is
NOT a budget route, so its own sum is invisible here by design; the row was
adopted to the local measure as the best pre-CI number — if the CI gate
reads a delta, re-adopt to ITS measurements (session-137/140 doctrine).

Session-140 note: Phase 16 #2 adds the fifth cache counter (`eligible`,
the hit-rate denominator) to the SAME additive shape. Web delta is the
TrafficPanel strip line + 1 Portal key x2 locales: the IN-PATH stash/pop
A/B measured UNIFORM -2 B on all seven routes (HEAD 135824/138895/139358/
142383/137063/162815/144357 -> tree 135822/138893/139356/142381/137061/
162813/144355) - an additive-key dictionary effect at noise magnitude,
not a positive class, so the CI-anchored table stays untouched (`/admin`
is not a budget route and `lib/api.ts` gained an optional field only -
type-only, zero emitted JS). If the CI gate reads a uniform +N, re-adopt
per session-137/138 doctrine.

Session-140 CI follow-up: the first gate run (d8608db, run 45819344073) read
the UNIFORM +4 B class (session 132 doctrine strikes again - the two
messages files' one added key each folds into the shared catalog chunk, and
the local in-path -2 B was precisely the blind-spot direction: a measured
local shift must not talk you OUT of pre-funding a message edit). Five rows
exceeded by exactly +4 (annotation pair byte-consistent); /orders/[id]
(measured 162861) and /orders/my (measured 144405) absorbed the shift
inside their session-137 headroom. Re-adopted the five failing rows to
THIS run's exact CI numbers (/ 135873, /restaurants/[id] 138944, /cart
139406, /checkout 142433, /map 137111); the two under-budget rows keep
their incidental headroom rather than chasing a wobble down (session-120
caveat).

Session-138 note: message-catalog edit (6 new Portal keys, HTTP-cache
card row) = UNIFORM class per session 132/137 doctrine — the IN-PATH
stash/pop A/B measured exactly +9 B on ALL SEVEN routes (clean 135815/
138886/139349/142374/137054/162806/144348 -> tree 135824/138895/139358/
142383/137063/162815/144357), byte-identical to the session-137 CI shift
magnitude. Rows pre-funded +9 onto the CI-anchored 137 numbers; `/admin`
and `/dashboard/analytics` (the only pages importing `TrafficPanel`) are
NOT budget-table routes, so the panel's own chunk movement is invisible
to this table by design. `lib/api.ts` gained TYPE-ONLY additions
(interface + optional field) — zero emitted JS, no chain shift. If the CI
gate disagrees, re-adopt to ITS measured numbers (session-137 doctrine).

Session-137 CI follow-up: the first gate run after that commit went RED
UNIFORM +9 B on ALL SEVEN routes (run 45779323226 annotations: five exact
measures 135860/138931/139393/142420/137098 vs the 136-137 table; the
/orders pair truncated as always in 171/173/175). CAUSE: the three new
Order message keys fold into the shared messages chunk every route's chain
carries - session-132's UNIFORM-+N CLASS, exactly why message edits are
never page-local. The +2905 in-path delta ABOVE is therefore the correct
page-local figure on top of the shared shift; rows re-adopted to this run's
CI numbers: +9 to all seven (162856->162865 and 144399 for the truncated
pair extrapolated per session 133 precedent - accepted first-try there).
Session-137 note: `/orders/[id]` only, +2905 B (159951 -> 162856). The
receipt body became a shared client component (`ReceiptBody.tsx`) so the
offline-restore island can re-render the SAME view from localStorage
(Phase 15 receipt resilience) - the page's presentation JSX moved from
zero-JS RSC into the route's own client chunk, which is the whole delta.
No shared-chain change: the other six routes' IN-PATH sums were
byte-identical across the stash/pop A/B builds (135815/138886/139349/
142374/137054/144348 on both sides), so ONLY this row moves; delta =
tree 162806 - HEAD 159901 measured in-path, added onto the CI-anchored
row like session 136. Cached-view extras (`CachedReceiptFallback`,
`lib/order-cache`, 3 new Order keys) ride the same page-local chunk.
Session-136 note: ALL SEVEN rows +42 B (the uniform class of a
`lib/api.ts` edit folding into the shared chain chunk every route carries -
session 132 doctrine) plus +195 B page-local on `/orders/[id]` = 237 total
(PaymentPanel's guest-magic-link branch + PayButton rt rung + the new
message key). Deltas measured IN-PATH (stash -> clean build -> --print ->
pop -> rebuild), CI-anchored by addition onto the run-175 table - the
phantom cancels because both builds shared this checkout path.
Session-133 note: ALL SEVEN rows +3 B (run 175 gate: 135806→135809,
138877→138880, 139339→139342, 142366→142369, 137044→137047 for the five
CI-named routes; the annotation feed truncated the two /orders rows as
in runs 171/173, so 159714/144348 are the uniform-shift extrapolation
from session 133's `api.getOrder` edit folding into the shared lib chunk
all seven chains carry — corrected from the next run's annotations if
anything disagrees). The SAME run's e2e job failed on the spec-side
`.env` read (CI has no untracked .env; the fixture now resolves the
secret like the API does: process env first, .env fallback — proven
4/4 on both arms locally before this push).
Session-132 note: ALL SEVEN routes re-adopted +28 B each
(135778→135806, 138849→138877, 139311→139339, 142338→142366,
137016→137044; then run 173's gate caught the remaining two:
159683→159711, 144317→144345) — session 131's CI web job failed on a
uniform +28 while its local run claimed margin. First triage adopted
only the five routes whose failures survived the (truncation-prone,
session-124-known) annotation feed; the rerun then proved the shift
touches EVERY route — session 131's `lib/api.ts` additions + EN/ID
message keys folded into the SHARED chunk all seven chains carry
(the session-118 lesson again: a "page-local" lib/api edit is never
chain-innocent). Both failing runs measured byte-identical per-route
sums — a real tree shift, not the session-120 wobble class.
The session-132 increment itself is API+docs only (web tree
byte-identical to session 131's, so these rows ARE its current truth).

Session-130 note: `/orders/my` re-adopted 144312 → 144317 — run 169's
gate caught the route page chunk at +5 B (4115 → 4120) on a web tree
BYTE-IDENTICAL to green run 168: the session-120 wobbly-measurement
class, not a product change (API-only increment). Every other route
measured exactly AT its row; only the genuinely-over row re-adopted to
this run's CI-measured number, untouched rows keep their headroom.
Session-127 note: `/orders/my` re-adopted 144309 → 144312 — run 164's
gate caught the order-again CANCELLED condition at +3 B over the old
row (local IN-PATH A/B measured +7 B gz for the same edit).
The five untouched routes measured a uniform 5 B UNDER their rows in
that run (shared chunk 2619 back at gzip 3385, the session-120
wobble) and deliberately keep that headroom.

Session-120 note: `/cart` re-adopted to the CI-measured 139306 (the
`mobile-cart-clear` testid cost +2 B over the old row). The SAME run
measured every untouched route 5 B UNDER the table — shared chunk
2619-*.js back at gzip 3385 despite the pinned runner node 22.23.5 — so
session 119's "runner Node patch drift" attribution is NOT the sole
stabilizer; the untouched rows deliberately keep that +5 headroom rather
than re-measuring a wobbly number down onto the baseline.

Session-124 note: CI run 159 (a DOCS-ONLY commit — zero web files) measured
`/cart` 139311, +5 B over the row, and failed the gate; the very next run
(160, same untouched web tree) passed it. The ±5 band is therefore
two-sided and live, exactly as session 120 suspected — `/cart` re-adopted
ONE LAST time to the failing run's CI-measured 139311 (session-120
ritual), untouched rows keep their incidental headroom. Postmortem of that
run also drove a gate fix: every row used to publish `::error` annotations
once ANY route violated, so exact-at-budget routes read as failures beside
the single real +5 B — annotations now carry per-route LEVEL (violated
`::error`, within-budget `::notice`, a passing gate emits zero `::error`),
pinned as the 16th selftest case.

The gate is dead-gate-proofed (session-106 doctrine): it fails on a missing
manifest, missing/empty/duplicate-row/unparseable baseline table, a baseline
route absent from the build (renamed/deleted route would otherwise freeze
the table silently), and a listed chunk absent on disk. The full decision
table lives in `scripts/check-bundle-budget.test.mjs` (16 node:test cases,
browser-free, spawned via the `BUNDLE_NEXT_DIR`/`BUNDLE_BASELINE_FILE`
knobs), INCLUDING the deliberate over-budget negative test (1 B over ->
exit 1 naming the route) the roadmap asked for, and since session 118 the
two chain negatives: a chunk listed ONLY under `/layout` tripping the gate
(the exact SkipLink blind spot) and the nested ancestor chain deduping a
chunk shared by four entries to one count. The CI web job runs
`node --test` before the real gate, and the ship run additionally proved
the negative live on the real `.next` with deliberately 1-byte baselines.

## Scheduled write-ladder regression check — November 24, 2026 (session 124)

Phase 13 Test item: session 121's baseline is now guarded by a RUNNER, not
by memory. `ops/perf-check.sh` builds a throwaway rig — drop/create scratch
DB on the full 29-migration chain + canonical seed, optional fresh
`nest build`, API on a dedicated port with boot-time relaxed limiter buckets
— runs the `ops/load-test-write.js` SMOKE arm via the `grafana/k6`
container (`--network host`, shipped cache/compression defaults), and
judges the run. Since session 182 the runner additionally guards the
GUEST READ arm (`ops/load-test-guest.js`) — see "Guest read arm folded
into the gate" at the end of this section. Exit codes mirror
`ops/alert-scan.sh` (session 86):

| Exit | Verdict | Triggers |
|---|---|---|
| 0 | green | every rule passes AND the DB cross-check is exact |
| 1 | REGRESSION | p95 over `PERF_CHECK_P95_MS_MAX` (default 120 ms, ~7x the smoke baseline); `rate_limited_429s` > 0; zero orders; capture shortfall < 95%; `http_req_failed` > 1%; checks pass-rate < 0.99; k6 crossed its own internal thresholds (exit 99); written rows DISAGREE with the k6 counters; any 5xx (pino `level:50`) line in the scratch API log |
| 2 | rig broken | missing prereq, build/seed/boot failure, port busy, overlapping run (flock), k6 ABORTED (exit 108 — the zero-429 / cache / bootstrap guard fired, so the sample is invalid), k6 crashed, unreadable summary, sample thinner than `PERF_CHECK_MIN_ITERS` (5), psql unreachable |

A dead smoke detector never reports green, and never pages like a fire:
the 1-vs-2 distinction is the paging policy downstream.

Anatomy: preflight (node/jq/curl/npm/psql/docker, `.env`, port free, flock)
→ scratch DB → `nest build` unless `PERF_CHECK_BUILD=0` (a stale dist
silently measures OLD code — the live-smoke fail-fast doctrine) → seed →
capture the LATEST seeded timestamp as the run-window anchor → boot +
`/api/health` poll → k6 smoke arm → `ops/perf-check.analyze.mjs` (k6 exit
class + result rules over the summary JSON) → exact DB cross-check + the
5xx log grep → one compact JSON verdict on stdout (facts, reasons, rig
metadata). The cleanup trap kills the API and drops the DB
(`PERF_CHECK_KEEP_DB=1` parks it for a postmortem).

Why the verdict splits exit-class vs JSON (measured against the real
container this session): k6 v2.3.0 exits 99 when its OWN thresholds cross,
but those are loose (p95<500 ms) — a 4x latency drift vs the 120 ms ceiling
this guard exists for would still exit 0. And `exec.test.abort` exits 108
while STILL exporting a (thin) summary: the run-level class must veto
before the result rules can be fooled by it. Summary-shape facts pinned by
the selftests: flat values under `metrics.<name>`; rate metrics expose
`value` (`http_req_failed` = failure rate, `checks` = pass rate); a never
incremented counter can be ABSENT from the export (absence of
`rate_limited_429s` means zero, not unknown).

Harness catch of the first live run (spec-side, zero product bugs): the
seed writes its 10 fixture orders with `createdAt = now`, so a wall-clock
RUN_START captured BEFORE the seed swallows them into the window — the
cross-check reported orders=39/29 with orphan_orders=10 = exactly the
seeded ten. The window is now strict `>` over `greatest(max(orders),
max(payments))` captured AFTER the seed; psql's ISO timestamp text keeps
its significant space (no `tr -d` on it).

Live proof on this host (smoke arm, 2026-11-24):

| Run | Iters | Reqs | p95 | avg | DB cross-check (orders, payments, orphans) | Exit |
|---|---:|---:|---:|---:|---|---:|
| green | 29 | 147 | 17.99 ms | 8.94 ms | 29/29, 29/29, 0 | 0 |
| regression (`--p95-max 5` live) | 29 | 147 | 18.01 ms | — | 29/29, 29/29, 0 | 1 |
| rig: busy port | — | — | — | — | scratch DB never created | 2 |
| rig: held flock | — | — | — | — | scratch DB never created | 2 |

p95 17.99 ms vs session 121's 16.6 ms smoke run: the arm is stable and the
120 ms default ceiling carries ~7x noise margin — tighten
`PERF_CHECK_P95_MS_MAX` deliberately when a new baseline lands.

Selftests: `ops/perf-check.analyze.test.mjs` — 18 `node --test` cases
(healthy pin, both boundary rules at exactly-AT and one-unit-over, 429>0,
zero orders, capture-ratio boundary `ceil(30*0.95)=29`, failed rate, checks
rate, k6 exit 0/99/108/7 classes, thin sample, garbage/missing-field
summaries, plus CLI process spawns asserting the 0/1/2 exit contract).
Wired into the CI `api` job next to the pure-helper contract test, so a
dead gate fails pushes, not just the nightly.

Scheduling: `ops/systemd/foodorder-perf-check.{service,timer}` — daily at
04:20 (65 min after the backup slot, `Persistent=true` catches up misses),
`TimeoutStartSec=20min` because systemd's default would SIGTERM a healthy
run mid-seed, `OnFailure=` wired to the same transport as the alert-scan
units. `PERF_CHECK_PROFILE=load` upgrades a run to the full 2.5-minute
ladder (session 121 load arm: 506 iters, p95 12.71 ms) — it fits the
daily slot too; the smoke arms ship as the default to keep the nightly
cost ~3 minutes for BOTH arms (guest smoke adds ~45 s).

Deliberately NOT gated here: full-run statements-per-request (needs the
session-79/104 query-logger ALTER-before-boot windowing — a manual
follow-up; the exception is the CRAWL surface since session 241, whose
walk-fetch count is gated from the API's own access lines — see "Crawl-cost
legs" below) and the TTL=0 control arm (session 121's one-off A/B — the
scheduled guard measures the stack PRODUCTION runs).

## Order-read path audit — November 27, 2026 (session 144)

### Guest read arm folded into the gate — December 7, 2026 (session 182)

Phase 23 #1: the nightly runner now guards BOTH arms — `PERF_CHECK_ARM`
(write | guest | both, DEFAULT both; `write` reproduces the session-124
gate byte-for-byte). The guest arm rides `ops/load-test-guest.js` AFTER
the write cross-check on the SAME scratch instance, so the ladder's
exact-count verdict is untouched; the guest DB truth separates its own
rows with the predicate the write ladder cannot produce: `userId IS NULL`
(bearer-created orders always carry a user).

Analyzer arm-awareness (`--arm guest --guest-fixtures N`): the run-class
gates (k6 exit, sample thickness, p95/present) are SHARED; the guest
branch replaces the write counters with the guest summary shape —
`guest_reads` must be 0-free and EXACTLY 3 x iterations (every read leg
passed its body contract), and `http_reqs` must equal the closed
arithmetic `iters*3 + 2 bootstrap + 3*fixtures setup` (session 181's
measured run shape: 30 iters / 104 reqs with the default 4 fixtures;
the *3 leg count was superseded to *4 — plus a `guest_plan_reads == iters`
rule — when Phase 24 #2 folded the buy-again plan leg, see the fold
section below). The
fixture count is a rig knob (`PERF_CHECK_GUEST_FIXTURES`, 1..12, garbage
= rig-broken pre-side-effect) threaded to BOTH the k6 env and the
analyzer, so a drift fails LOUD as an arithmetic disagreement instead of
silently judging a different run. Guest DB truth: exactly GUEST_FIXTURES
anonymous orders in the run window, each with exactly one succeeded
payment, orphans 0. The rt mint secret rides a 0600 mktemp `--env-file`
(deleted after the arm, cleanup-trapped) because `sudo -n docker` strips
the caller env — never argv, never the repo, never the report.

Live proof on this host (smoke profile, 2026-12-07, dist reused):

| Run | Arms | Verdict | Write arm | Guest arm |
|---|---|---|---|---|
| green | both | 0 | 28 iters / 198 reqs / p95 21.8 ms / crosscheck 28/28/0 | 30 iters / 104 reqs / guest_reads 90 / p95 11.1 ms / guest_orders 4/4 / orphans 0 |
| regression (`--p95-max 1`) | both | 1 | p95 22.11 > 1 named | p95 10.99 > 1 named |
| rig: garbage fixture knob | both | 2 | never started (preflight) | — |
| rig: bad ARM value | — | 2 | — | — |
| rig: no mint secret | guest | 2 | — | abort rc 108 classified rig-broken (sample invalid, not the app) |

First fold caught a real gate flaw before the write-ladder claim was
made: with both arms red the final `.reasons` carried only the LAST
analyzer's text — fixed by merging both arms' analyzer reasons into the
reporting stream when the guest ran (the write-only tail stays exactly
session-124's). Selftests grew 55 → 67 on the CI `node --test` line
(+12 guest-arm cases: healthy pin, guest_reads zero/partial, fixture
arithmetic, shared p95/429/108 rules, write-facts shape unchanged, CLI
--arm/--guest-fixtures contract), green plain and under `env -i`.

### Crawl-cost legs + the snapshot amortization gate — December 28, 2026 (session 241, Phase 35 #4)

Session 237 AUDITED the sitemap crawl cost (the table: always-live 120
stmts / 40 hops at a 2000-row corpus vs snapshot-hit 0/0) — but that truth
lived in this document. Phase 35 #4 turns the amortization into a GATED
assertion inside the nightly `ops/perf-check.sh` guest arm.

What runs, per guest iteration, once the rig passes `WEB_URL` (legs 5+6 on
their own `crawl_reads` counter + `sitemap_ms`/`robots_ms` trends, the
session-188 fold-proof doctrine):

- `GET {WEB_URL}/sitemap.xml` — body contract (`lib.mjs sitemapOk`): XML
  envelope + BOTH static entries + >=1 `/restaurants/<id>` entry, all
  matched against the RUN's own origin. The restaurant-entry requirement is
  the session-237 premise bug (silent 20-entry feed) made load-time red.
- `GET {WEB_URL}/robots.txt` — body contract (`robotsOk`): the SAME
  literals the e2e seo pins (`User-Agent: *`, `Allow: /`, `Disallow:`,
  `Sitemap:` at the run's origin).

The scratch web is a real CI-clean `next start`. Its build lands in the
IGNORED `apps/web/.next-perf` sibling of `.next` (new `NEXT_DIST_DIR` hook
in `next.config.mjs`) via a fingerprint of the web tree + the two ports —
changing an origin rebuilds automatically, per the session-240
deploy-environment contract. Both out-of-tree distDir shapes are TRAPS on
Next 15.5 (live-caught this session): an ABSOLUTE distDir is CONCATENATED
under the app dir (`path.join(dir, config.distDir)`, build/index.js — it
built 212 MB into `apps/web/home/ubuntu/.cache/...`), and a `../`-escape
moves the generated types out of the node_modules resolution tree
(`Cannot find module next/dist/lib/metadata/types/metadata-interface.js`)
— so the name stays appDir-relative AND inside the ignore net. `next
build` with a custom distDir also REWRITES next-env.d.ts (garbage
type-reference path) and reformats tsconfig.json: the rig restores both
when they were clean before the build. Readiness probes `/robots.txt`
ONLY — it never triggers the page walk, so the cold walk stays inside the
measured window.

The amortization gate is pure access-line arithmetic — zero postgres
tampering (the nightly's no-ALTER doctrine survives): the pino access line
carries the FULL `req.url`, and ONLY the web page walk fetches
`/restaurants?limit=50&page=N` (write/guest ladders never send `page=`), so
the rig counts `WALK_FETCHES` in the arm window and the analyzer enforces,
against numbers computed LIVE from the DB/logs (never remembered):

| rule | assertion | why it exists |
| --- | --- | --- |
| contract | `crawl_reads == 2 × iterations` | every crawl leg 200'd with its body shape |
| arithmetic | `http_reqs == iters×6 + 2 + 3×fixtures` | the 4→6 leg fold can't half-run (off-shape stays exact: `--crawl-arms off` reproduces the session-188 key set byte-identical, selftest-pinned) |
| liveness floor | `walk_fetches >= crawl_pages` | the gate must SEE one cold walk; a grep-pattern drift would make the ceiling vacuously green (sessions 115/238 doctrine) |
| whole walks | `walk_fetches % crawl_pages == 0` | walks arrive complete; a torn count = shape split |
| amortization ceiling | `walk_fetches <= (floor(window/ttl)+1+2) × pages` | the snapshot's promise: ONE walk per TTL window (+2 headroom absorbs the cold-start VU race) no matter how many crawl legs ran; a broken snapshot walks EVERY leg — orders of magnitude above the ceiling |
| store agreement | `snapshot_stores == walk_fetches / pages` | the web-log `SITEMAP_SNAPSHOT_STORED` count must match the API-side fetch count — two independent witnesses of the same walk |

`crawl_pages = ceil(count(restaurants)/50)` is read from the live DB — an
inflated corpus scales the ceiling automatically, seed scale = 1.

**Non-vacuity live-control** (the reason this isn't a soft gate): after the
k6 arm the rig RESTARTS the scratch web with `SITEMAP_TTL_SEC=0` (session
237's always-live semantics) and fetches `/sitemap.xml` K=4 times directly —
the walk fetches must then be EXACTLY `K × pages` (else the grep drifted or
the product walk shape moved: red, not silent), and `SITEMAP_SNAPSHOT_STORED`
must be exactly 0 (else the always-live knob broke). If that control can't
run, the whole crawl verdict is rig-broken — the main ceiling is only
trustworthy when its witness is proven alive.

Statement equivalence (why fetch-count gates statements): each cold walk hop
is the session-238-pinned list shape — 2 statements (short page: rows +
hours, lazyCount skips COUNT) or 3 (full page); one hop per page. The
frozen crawl load per window is therefore `2..3 × crawl_pages × windows`,
and a broken snapshot would multiply that by the leg count (~30 smoke
legs → ~60–90 extra statements per 30 s instead of ~2–3).

Measured live (scratch DB, seed scale = 6 restaurants, smoke profile, 2026-12-28; final `.next-perf` build shape):

| Run | Arms | Verdict | Numbers |
| --- | --- | --- | --- |
| crawl gate ON, fresh build | guest | 0 green | 30 iters / **194 reqs** (= 30×6 + 2 + 12 exact) / crawl_reads 60 / p95 12.06 ms / checks 100% / **window 34–39 s: 1 walk fetch, 1 store, ceiling 3** / sitemap_ms avg 4.2 med 2.6 max 32.7 (the ONE cold walk leg) / robots_ms avg 2.6 / live control fetches 4/4, stores 0, ok 4/4 / guest_orders 4/4 orphans 0 |
| crawl gate ON, second run | guest | 0 green | `scratch web build reused (dist .next-perf)` — same 194-req / 1-fetch / 1-store, tree clean |
| tighten-to-prove (`PERF_CHECK_WALK_FETCH_MAX=0`) | guest | 1 REGRESSION | single reason `sitemap snapshot amortization regressed: 1 walk fetches in 34s exceed ceiling 0 (3 TTL windows x 1 pages, ttl=600, --walk-fetches-max override)`; live control still 4/4; build restored next-env.d.ts/tsconfig.json (`git status apps/web` = only the intended next.config.mjs) |
| `PERF_CHECK_WEB=0` legacy shape | guest | 0 green | pre-241 arithmetic EXACT: 30 iters / 134 reqs / guest_reads 90, NO crawl keys in the facts (selftest-pinned key set) |
| busy web port (`PERF_CHECK_WEB_PORT=5432`) | — | 2 RIG-BROKEN | reason `web port 5432 already listening` fired in preflight; 4110/4121 untouched, no scratch side effects |

The first arm is the money shot: ~30 sitemap legs inside the window cost
the API exactly ONE page-walk (1 access-line fetch, 1 STORED line) — the
snapshot amortization session 237 measured by hand is now a nightly
ASSERTION, and the tightened-ceiling run proves that assertion has teeth.

Development note (honest): the two build-location bugs described above
(absolute NEXT_DIST_DIR concatenating 212 MB into `apps/web/home/`, and a
`../` escape breaking metadata type resolution) were caught BY running
this gate against the real stack — the shipped shape is the appDir-relative
ignored `.next-perf`, and every row above re-ran green on it.

Toggles: `PERF_CHECK_WEB=0` restores the exact pre-241 guest shape;
`PERF_CHECK_SITEMAP_TTL_SEC` retargets the booted TTL (the gate reads it
through to the analyzer); `PERF_CHECK_WALK_FETCH_MAX=0` is the
tighten-to-prove knob (the --p95-max analogue);
`PERF_CHECK_CRAWL_CONTROL` sizes the live-control fetch count (1..12).

Selftests: +17 analyzer cases (healthy, key-set byte-pin, rig-broken classes
for missing/invalid inputs, crawl_reads zero/partial, 4-vs-6 arithmetic,
ceiling, vacuous floor, partial walk, multi-page green arm, store
disagreement, ttl=0 arm, max-override, exit-99 text, CLI round trip) and
+~30 contract asserts (crawl path pair, origin cross-checks, torn-XML /
error-page negatives, PAGE_LIMIT + fetch-template + rig-grep source-drift
trio, robots force-dynamic + Sitemap derivation, profile WEB_URL pairing +
own-counter + conditional-threshold pins).

### Scaled one-off arm — pages=2, the multi-page ceiling runs LIVE — December 28, 2026 (session 244, Phase 36 #3)

The session-241 gate shipped and every nightly row above ran at SEED scale
(6 restaurants → `crawl_pages=1`), so the pages-multiplication in three
rules — the ceiling `<= (floor(window/ttl)+1+2) × pages`, the liveness
floor `>= pages`, and the live-control `== K × pages` — had only ever been
exercised by the analyzer's OWN unit fixtures (the 2-page / 3-page arms in
`perf-check.analyze.test.mjs`), never against a real two-page walk. Phase
36 #3 closes that gap with a one-off inflated corpus: `ops/perf-check.sh`
gained `PERF_CHECK_INFLATE_RESTAURANTS=N`, which — right after the seed,
BEFORE the API boot so every window (write ladder, crawl arm, live control)
observes the same data — inserts N synthetic `restaurants` rows via psql
(`rating 1.0` sorts them BELOW every seeded 4.4..4.9, so both arms'
`?sort=rating` bootstrap pick and its menu stay on the real fixtures;
slug-prefixed `perf-inflate-*` keeps the shape inspectable and the INSERT
conflict-free). `crawl_pages` reads the count from the LIVE DB (session-241
"never a remembered constant"), so `N=45` over the 6-row seed lands 51 rows
→ `ceil(51/50) = TWO` pages with zero CI/nightly change (default 0).

`PERF_CHECK_ARM=guest PERF_CHECK_INFLATE_RESTAURANTS=45 ops/perf-check.sh`
(smoke profile, scratch DB, real `next start` on :4121 booted with
SITEMAP_TTL_SEC=600, 2026-12-28), verdict **0 green**:

| measurement | value | exact rule hit |
| --- | --- | --- |
| restaurants | **6 seed + 45 synthetic = 51** | `R_NOW == R_SEED + INFLATE` self-verified |
| crawl_pages | **2** | `ceil(51/50)` from the live count |
| amortized window | 35 s / **2 walk fetches / 1 store** | cold walk = page 1 + page 2 (2 rows in the pino access log at 09:28:54, `page=1` then `page=2`), then ~30 sitemap legs served from the snapshot for ZERO further fetches — the `stores == fetches/pages` rule (1 == 2/2) with pages=2 |
| ceiling | **6** | `(floor(35/600)+1+2) × 2 = 6`; observed 2 ≤ 6, and it is DOUBLE the pages=1 ceiling of 3 — the multiplication is real, not a constant |
| liveness floor | 2 ≥ 2 | `>= pages` (not `>= 1`) — a one-page grep would have red |
| whole-walk | 2 % 2 == 0 | one COMPLETE 2-page walk, no torn page |
| live control (TTL=0 restart, K=4) | **8/8 fetches, 0 stores, ok 4/4** | `== K × pages` (4×2=8); the four control page-pairs at 09:29:28 are the second witness the walk fetches scale with pages, and stores stay 0 (always-live never snapshots) |
| guest arm shape | 30 iters / 194 reqs / crawl_reads 60 / guest_reads 90 / p95 12.5 ms / 4 fixtures orphans 0 | unchanged by the corpus size (crawl is read-side only; the 6-leg arithmetic is corpus-independent) |

The whole log's `page=` access lines were 10: exactly 2 (the arm's cold
walk) + 8 (the control's four always-live fetches) — no leak between the
two windows, and `SITEMAP_SNAPSHOT_STORED entries=51` (not 6) is the
third, web-log-side witness that the snapshot captured the inflated list.

Non-vacuity: this is the SAME live-control the nightly runs, but at pages=2
the `== K × pages` control would fabricate a FAIL if the grep collapsed the
two hops (it saw 8, not 4) — so the multi-page fetch-count is proven on the
wire, not just in the analyzer's fixtures. The amortization PROMISE holds
under scale: the ~30 sitemap legs inside the window cost the API exactly
ONE complete 2-page walk (2 list fetches, 2–3 statements each) — double the
pages=1 cold walk, and the snapshot still absorbs every repeat leg to
zero.

From now on the analyzer selftests keep the scaled arithmetic honest
(they already carried 2-page/3-page arms); this session's rig knob makes it
reproducible on demand. No CI workflow change — the nightly stays at seed
scale (pages=1) exactly as shipped in 241.

### Ceiling scale arm — pages clipped at MAX_PAGES, the TRUNCATED sentinel runs LIVE — December 30, 2026 (session 251, Phase 37 #5)

Session 244 proved the pages arm up to pages=2. The row CEILING itself
(`MAX_PAGES x PAGE_LIMIT = 40 x 50 = 2000`, session 237's crawl-cost bound)
had only ever been exercised by unit fixtures: `e2e/sitemap-snapshot.test.mjs`
fires the clip against a stub server and `ops/web-log-scan.test.mjs` feeds
the scanner canned lines. What nothing had proven end to end was the whole
chain on a REAL process: a clipped page walk inside `next start` writes
`SITEMAP_LIST_TRUNCATED` to the WEB's own stdout tail AND `ops/web-log-scan.sh`
reads exactly that file shape as the CRITICAL alert. This arm runs it.

`PERF_CHECK_ARM=guest PERF_CHECK_INFLATE_RESTAURANTS=2004 PERF_CHECK_BUILD=0
ops/perf-check.sh` (2010 rows over the 6-row seed = 10 above the ceiling;
smoke profile, scratch web on :4121 with SITEMAP_TTL_SEC=600), verdict
**0 green**:

| measurement | value | exact rule hit |
| --- | --- | --- |
| restaurants | **6 seed + 2004 synthetic = 2010** | `R_NOW == R_SEED + INFLATE` self-verified; inflation report reads `walk pages 40 of max 40` |
| crawl_pages | **40** (the CLIP) | `min(ceil(2010/50), MAX_PAGES)` — see the live-caught rig fix below; the walk stops at the bound, page 41 never exists |
| amortized window | 33 s / **40 walk fetches / 1 store** | cold walk = pages 1..40 then silence; 28 of the 29 sitemap legs (58 crawl_reads = both web legs x 29 iters) served from the snapshot for ZERO fetches — ceiling `(floor(33/600)+1+2) x 40 = 120`, liveness `40 >= 40`, whole `40 % 40 == 0`, stores `1 == 40/40` |
| **SITEMAP_LIST_TRUNCATED** | **1 line, `entries=2000 of total=2010 at MAX_PAGES=40`** | on the real `next start` stdout tail — the ten rows above the ceiling are the delta between total and entries; fired ONCE per clipped walk (1 == 1 stores) |
| snapshot size | `SITEMAP_SNAPSHOT_STORED entries=2000` (not 2010) | the web-log-side witness the feed genuinely CLIPPED |
| web-log-scan over the same file | **exit 1, `ALERT [critical] sitemap_list_truncated`** with `last={entries:2000,total:2010}`, storm rule ok | the CRITICAL verdict is produced by the SHIPPED scanner reading the SHIPPED emitter — the unit round-trip (session 243) now has a live twin |
| live control (TTL=0, K=4) | **160/160 fetches, 0 stores, ok 4/4** | `== K x pages` at the clip (4x40); `web-control.log` carries 4 truncated lines — once per always-live clipped walk |
| guest arm shape | 29 iters / 188 reqs (= expectedRequests EXACT) / crawl_reads 58 / p95 14.17 ms / 4 fixtures orphans 0 | corpus-independent arithmetic held |
| crawl leg latency | sitemap_ms med 8.94, **max 648.86 ms** (the one cold 40-page walk), avg 31.95 | amortization at the ceiling: worst-case crawl cost per TTL window is 40 API list fetches (~2-3 statements each, session-241 pin) and 0 thereafter until expiry — a crawler never pays more than ~0.65 s + a bounded walk no matter how large the corpus grows |

**Live-caught rig bug (first run of this arm, exit 1):** the crawl-pages
budget was `ceil(R_TOTAL/50)` = **41** while the clipped walk costs exactly
`MAX_PAGES` = **40** fetches. Three rules then REDed against a perfectly
correct product: liveness `40 >= 41`, stores `1 != 40/41`, control
`160 != 164`. Session 244 at pages=2 could not surface this — the ceil
equals the true cost only BELOW the ceiling. Fixed by clipping the budget
(`CRAWL_PAGES > TRUNC_MAX_PAGES -> TRUNC_MAX_PAGES`), which is a no-op for
the nightly shape (6 rows -> pages 1), pinned as a source-drift assert in
`ops/load-test.contract.test.mjs` together with the rig's `PAGE_LIMIT`/
`MAX_PAGES`/derived-ceiling mirrors — a product-side bound move now reds the
selftest instead of silently skipping (or mis-skipping) the drill.

The drill block itself asserts above the ceiling: >=1 truncated line in
web.log, truncated-count == store-count (every clipped walk warns once), and
the scanner's verdict (exit 1 + fired-set EXACTLY `sitemap_list_truncated`)
— regression when the sentinel stops firing, rig-broken when the scanner
itself cannot read its source. Fully inert below the ceiling, so the nightly
stream is byte-identical.

Operational meaning: above 2000 restaurants the sitemap silently goes blind
to the newest rows — that is a product decision (bounded crawl cost), but it
must never be SILENT: one line per clipped walk on the web stdout, and the
systemd `foodorder-web-log-scan` unit turns it into a CRITICAL page the
moment the corpus crosses the bound.

### Statement-budget side of the clipped walk — December 30, 2026 (session 253, Phase 38 #2)

Session 251 gated the FETCHES of a clipped walk (40 at any corpus above
`MAX_PAGES x PAGE_LIMIT`); the SQL side had only ever been windowed by
session 237 at EXACTLY 2000 rows (a total-bound finish, 120 = 40x3). What a
walk ABOVE the bound costs — clipped at page 40 with the TRUNCATED sentinel
live — had never been attributed hop by hop. One-off drill (scratchpad
`statement-budget.sh` + `analyze.py`, log_statement='all' rig, same
2010-row corpus as session 251: 6 seed + 2004 synthetic): scratch API on
:4125 with `HTTP_CACHE_TTL_SEC=0` + `METRICS_SNAPSHOT_INTERVAL_SEC=0` (the
worst-case all-live shape, zero in-process SQL ticks in the windows),
41 run-unique markers giving an EXCLUSIVE window per hop, 51-row arms
measured BEFORE inflation. Identity gate first: live `.total` == psql count.

**Statement budget (the exact answer).** Every one of the 40 hop-windows
carried EXACTLY 3 statements — `SELECT "r"."id" ... ORDER BY rating DESC,
id ASC LIMIT 50 OFFSET <hop>` + `SELECT COUNT(1) AS "cnt" FROM
"restaurants" "r"` + the batched `restaurant_hours IN ($1..$50)` read —
total **120, uniform h1..h40, zero drift**. The roadmap's "2-3 per hop ->
80-120" expectation sharpens: a CLIPPED walk always costs the maximum.
TypeORM `getManyAndCount`'s lazyCount arm (the 2-stmt shape,
`items.length < take` skips the COUNT) can only fire on a SHORT final page,
and a clipped walk's page 40 is full BY CONSTRUCTION — the bound cuts
mid-list, so the tail is never reached and the cost is CONSTANT 120 for
every corpus >= 2000 (the ten rows above the bound cost ZERO statements;
2010 == 2000 here, 251's fetch-side story mirrored SQL-side). 51-row
control: hop1 3, hop2 2 (1 item < take, lazyCount live), total 5 — and an
EMPTY page past the end still costs 3 (lazyCount returns undefined for
length 0 with skip > 0).

**EXPLAIN (ANALYZE, BUFFERS) arms** on the exact logged statements (param
literals from the DETAIL lines), 2010 vs 51 rows:

| arm | 2010 rows | 51 rows |
| --- | --- | --- |
| list hop OFFSET 0 | hit=41, 2.76 ms, top-N heapsort 38kB | hit=8, 0.12 ms, quicksort 34kB |
| list hop OFFSET 950 | hit=41, 2.48 ms, top-N heapsort 275kB | — |
| list hop OFFSET 1950 | hit=41, 2.35 ms, QUICKSORT 318kB | (hop2, OFFSET 50) hit=8, 0.12 ms, quicksort 34kB |
| count arm | hit=35, 0.43 ms (seq scan, width=0) | hit=2, 0.06 ms |
| hours arm (50-id IN) | hit=4, 0.04 ms | hit=4, 0.05 ms |
| per-hop total | 80 buffer pins, ~3 ms | 14 (last short hop 12) |
| per full walk | 3200 pins, ~0.12 s DB time, 0.46 s wall (40 direct API hops; session 251's end-to-end 0.65 s adds the web walk driver) | 26 pins, 5 stmts, 2 hops |

OFFSET deepening changes the SORT algorithm but not the buffers: top-N
heapsort while the skip bound is near, full quicksort at OFFSET 1950 (the
page needs rows 1951..2000 of the sorted run). All heap-resident (shared
hit only).

**Sort-index verdict (premise corrected).** The roadmap asked for "EXPLAIN
proof the rating-DESC/id-ASC sort stays index-served at 2010 rows" — the
premise is false BY CONSTRUCTION and the measurement proves it decisively:
`restaurants` carries PK(id), UQ(slug), btree(ownerId), btree(cityId) and
three GIN trgm indexes (pg_indexes readback) — nothing that can feed
`ORDER BY rating DESC, id ASC`. With `SET enable_seqscan = off` the planner
STILL picks the heap scan + sort (penalty cost 1e8+X, identical plan shape
and buffers): there is no alternative access path to prefer, not a cost
preference. Session 79's deliberate "no sort-index" decision is now
quantified at the ceiling: 41 pages scanned + ~2.5 ms sorted per hop, once
per TTL window, constant above 2000 rows — while a rating index would be
rewritten by EVERY review that recomputes `restaurants.rating`. Not worth
it at this shape; revisit only if the corpus grows ~10x (the walk stays 40
pages, but the per-hop heap scan scales linearly). Harness note: the
noseq arms measured ~117 ms until the cause was isolated — the 1e8 penalty
cost trips JIT (`jit_above_cost` 100000; A/B on the same query: 94.5 ms
with JIT, Functions 4 / Inlining 49 ms, vs the identical plan under
`jit=off`), not the plan.

**Walk integrity at ceiling (free bonus of the bodies).** 40 pages, each
200 with 50 items and total=2010, union of ids EXACTLY 2000 DISTINCT —
session 237's `r.id ASC` tiebreaker holds across OFFSET pages at the
ceiling, zero skip/duplicate overlap; page 41 never exists (clip), so the
ten blind rows are SQL-invisible too — only the SITEMAP_LIST_TRUNCATED
sentinel sees them, which is exactly why Phase 38 #3 must surface the
coverage number where an operator can.

Harness traps caught (six, ALL rig-side, zero product bugs): (1) pg logs
the `DETAIL:  parameters:` continuation WITHOUT the `LOG:` token —
classifying by LOG: silently drops every param map (hop-40 params then
EXPLAIN a page-1 statement); (2) the statement-text strip must consume the
whole prefix through `LOG:  execute <unnamed>:` — a leftover timestamp
makes every `startswith('SELECT ...')` classifier silently miss; (3) a
DELIMITER-CONSUMING findall (`(?:, \$n = |\Z)`) loses every other parameter
— the value terminator must be a zero-width lookahead; (4) text-identical
statements across hops (all 40 hours reads have the same `$1..$50` text)
collapse in any by-text param map — later hops overwrite earlier; (5) the
trailing bucket needs an explicit flush at parse end (Phase A has no marker
after the last one); (6) the 51-row arms MUST run before inflation —
measured after, their plans/estimates silently describe the 2010-row table
(A51/B2010 arms came out byte-identical until the split). Windows
otherwise behaved exactly per the session-79/150/151 doctrine: markers
`grep -v`-excluded from counts, run-unique marker tokens,
`ALTER DATABASE ... SET log_statement='all'` as postgres BEFORE the pool
connects, scratch-DB-name on every marker call.

### Nightly verdict history + the dead-nightly sentinel — December 28, 2026 (session 245, Phase 36 #4)

Problem: every perf-check verdict JSON carried the whole story but lived in
the mktemp `RUN_DIR` — pruned within 24 h, so "was the gate green last
week?" was archaeology, and a nightly that STOPPED running looked exactly
like a nightly that kept passing.

Writer (`ops/perf-check.sh`):

- `PERF_CHECK_HISTORY` (default `$HOME/.cache/foodorder/perf-check-history.jsonl`):
  `finish()` now derives ONE compact JSONL record FROM the full verdict JSON
  (`ts, runId, verdict, exitCode, arms, profile, reasons` — single source,
  cannot drift) and appends it on EVERY exit, rig-broken included. Inline
  prune to the last 20 records via `tail -n 19` + temp-file + `mv` (an
  interrupted write can never truncate the file). Best-effort by contract
  (session 110's trend-plumbing rule): every failure mode prints a stderr
  WARNING and NEVER moves the doctrine exit code.

Sentinel (`src/scripts/alert-scan.ts` fourth side-read, zero HTTP — the
three-request healthy-poll shape stands):

- The scan reads the newest VALID record (torn trailing lines are skipped,
  never hidden behind) and prints `nightlyVerdict`
  (`status/verdict/exitCode/ageHours/ts/runId/records[/error]`) in its
  stdout JSON.
- `ALERT_NIGHTLY_STALE_HOURS` (default 30 — daily 04:20 timer + jitter +
  one missed slot; garbage falls back): age STRICTLY above it merges
  `nightly_stale` into firingRules, escalates ok -> alerting and prints a
  `NIGHTLY STALE` stderr note — the session-109 rule that a dead detector
  must never look like a quiet gate.
- Path semantics split on CONFIGURATION: an explicit `ALERT_NIGHTLY_HISTORY`
  that is missing/empty/no-valid-record PAGES (the operator wired the path,
  silence is a fault); the silent default path with no file means "this host
  never ran the gate" and rides `status:'unavailable'`, never pages — the
  same unavailable-never-pages doctrine as the slow/disk/trend reads.
  `ALERT_NIGHTLY=off` skips the read entirely.
- Units: the example systemd pair pins the SAME absolute path on both sides
  (`StateDirectory=foodorder` + `Environment=PERF_CHECK_HISTORY=` on the
  writer, `Environment=ALERT_NIGHTLY_HISTORY=/var/lib/foodorder/...` on the
  scanner) — the writer unit runs as root (different `$HOME`) and the scanner
  runs with `PrivateTmp=true`, so a $HOME- or /tmp-derived default would
  silently desync the two.

Measured live (scratch history file + real dev API): green write arm ->
record `verdict=green exitCode=0 ts` exact; 24-line prefill + fast rig-broken
arm -> EXACTLY 20 records kept (sentinels 6..24 + the new
`rig-broken`/reasons line, first 5 dropped); default-path run wrote the
$HOME file. Scan arms: FRESH -> `nightlyVerdict {status:'ok', ageHours:0,
records:20}` and no rule; STALE-40h -> `nightly_stale` merged + stderr note;
configured-MISSING and configured-EMPTY -> alerting `never reported`;
DEFAULT-no-file -> `unavailable`, exit class untouched;
`ALERT_NIGHTLY=off` -> field absent. Unit rung: +14 jest cases
(`alert-scan.spec.ts` 50 -> 64; full suite 136/2186). Ops selftests 173
byte-identical (no pinned literals touched).

### Nightly trend view over the verdict history — December 29, 2026 (session 248, Phase 37 #2)

Problem: session 245's history answered only "was the LAST run healthy?" —
the 20-record file existed but NOTHING read it back as a series, so a slow
p95 slide still looked green at every single point. This session ships the
reader half of the loop.

Writer extension (`ops/perf-check.sh`, same single-source rule): the compact
record gains `p95Write`/`p95Guest` derived from the SAME verdict JSON
(`.analyze.facts.p95Ms` / `.guestAnalyze.facts.p95Ms`, null when the arm
never ran or on every pre-248 line). `finish()` then invokes
`ops/perf-check-trend.mjs` on the just-appended file and prints the table
through the `perf-check: trend: ` stderr prefix — stdout stays the pure
verdict-JSON contract, and the whole rung is best-effort by the session-110
doctrine (an unreadable history prints a WARNING and NEVER moves the exit
code; proven live, see arms below).

Reader (`ops/perf-check-trend.mjs`, standalone + imported by its tests):

- Validity definition is BYTE-EQUAL in doctrine to the session-245 sentinel
  (object + parseable `ts` + string `verdict`); torn/garbage lines are
  skipped and counted, an old-shape record stays valid but contributes to
  no p95 sample — the `(n=...)` suffix states exactly how many real samples
  back each min/med/max, and a missing arm prints a dash, never 0.
- Verdict line: whole-window tally + the TRAILING same-verdict streak
  (older runs separated by a switch never join it — the reset is pinned).
- Table: one row per `profile` with runs, green/reg/broken counts and
  per-arm p95 min/median/max (even counts average the middle pair).
- Clock honesty: `ageHours` uses the sentinel's clamp + one-decimal
  rounding, and future-stamped records are counted (`future-stamped N`)
  but never make the age negative.
- The viewer NEVER gates — verdict authority stays with perf-check.sh and
  alert-scan; exit codes describe only whether a trend COULD be computed
  (0 table, 2 no resolvable path / unreadable / no valid records).
- Path precedence mirrors the writer: explicit arg > `PERF_CHECK_HISTORY` >
  `$HOME/.cache/foodorder/perf-check-history.jsonl`.

Selftests: `ops/perf-check-trend.test.mjs` — 13 arms (the four roadmap-named
shapes torn/future/all-red/single plus parity with the sentinel's validity
rule, streak reset, even-median, null-sample exclusion, CLI exit codes and
path precedence). Ops selftests CI line +file: 173 -> 186 under `env -i`.

Measured live: prefill (2 old-shape + 1 new-shape + 1 torn line) +
`PERF_CHECK_ARM=garbage` -> record appended WITH the two null p95 fields,
stderr table read the older new-shape row back at `17.3/17.3/17.3 (n=1)
9.1/9.1/9.1 (n=1)`, torn line silently excluded (4 records over 5 lines),
streak `rig-broken x1` from the fresh append. Unwritable-directory history ->
both `WARNING: nightly history skipped` and `WARNING: nightly trend skipped
(reader exit 2)`, script exit untouched at 2. Full write arm on a scratch
history: p95 written to the record and table (numbers in the DEVLOG entry).

## Order-read path audit — November 27, 2026 (session 144)

Phase 16 roadmap item "query-logger + EXPLAIN audit of the ORDER reads".
Method (session-79 rig): scratch DB with `log_statement='all'` ALTER'd
BEFORE boot, full 30-migration chain from empty + seed, then INFLATED to
**8,004 orders / 15,617 order_items** (4,004 rows for the audited customer,
4,806 under the owner's restaurant); the compiled dist booted on :4100,
every request shape bracketed with unique psql markers, statement counts
parsed from the server log, plans via `EXPLAIN (ANALYZE, BUFFERS)`. A/B:
the SAME scratch DB was re-driven old-dist vs new-dist and every response
body compared byte-for-byte.

Verdicts:

- **`GET /orders/my` and the driver inbox have NO N+1: constant 3
  statements** — distinct-ids page query, ONE IN-batch row fetch (items +
  restaurant ride that single join), total. Identical at `limit=1` vs
  `limit=50`, with/without `status`, page 2 vs page 50, and after DOUBLING
  the volume (4,004 to 8,004 rows). Page plans are index-served: backward
  `IDX_orders_userId_createdAt` scan, 125 buffers / 0.32 ms; the inbox page
  rides `IDX_orders_restaurantId_createdAt` (250 buffers / 0.54 ms incl. a
  page-5 OFFSET). Session 32's index set already covers these paths; no
  new index added (composite `(userId, status, createdAt)` would overfit —
  the status-filtered scan stays bounded by the page LIMIT).
- **The owner inbox was the outlier: 14 statements per request.** Breakdown:
  the `getOwnedRestaurant` gate called the PUBLIC restaurant DETAIL read
  (full menu-item hydration + option groups + hours + ETA = 6 statements)
  where it only ever reads `{id, ownerId}`; `findAndCount` (3); and SIX
  per-status `repo.count({restaurantId, status})` calls — and because
  `Order.items` is an **EAGER relation, a plain repo count emits
  `COUNT(DISTINCT o.id) LEFT JOIN order_items`** — EXPLAIN: 287 buffers
  EACH, including a full seq scan of `order_items` (193 of the 287), so
  ~1,722 buffers + 6 round-trips just to fill the tab badges.
- **`POST /orders` paid the same DETAIL read** (needs only
  `minOrderCents`/`deliveryFeeCents`): 16 statements measured pre-fix.

Fixes (all response bodies proven byte-identical old vs new dist):

- New `RestaurantsService.findOrderScope(id)` — ONE projection statement
  (`select {id, ownerId, minOrderCents, deliveryFeeCents}`, no relations,
  no embeds). The ownership gate and the create pricing read use it; junk
  ids still answer null so every 404/403 semantic is untouched.
- `findForRestaurant`: the six eager-joined counts collapsed into ONE
  `GROUP BY status` (EXPLAIN: **index-only scan on
  `IDX_orders_restaurantId_status`, 8 buffers, 0 heap fetches, 0.87 ms —
  ~215x fewer buffers than ONE old arm**) whose per-status values serve
  BOTH `counts` (zero-filled for absent statuses) AND `total` (the
  filtered status's group, or the sum — exactly what the old separate
  count computed). 14 to **4** statements.
- `findMine` / `findForDriver`: `findAndCount` split into `find` + a
  join-free `COUNT(1)` QueryBuilder (QueryBuilder does NOT ride the eager
  relation — the old count scanned 8,073 buffers with the eager join,
  the new plain count 188). Same constant 3 statements, an empty page now
  costs 2.
- Create path 16 to **12** statements via the projection read.

Perf contracts now executable (not prose): the orders/driver spec fake
repos LOUDLY reject `findAndCount`/`count` on the audited methods, and
`findOrderScope` is pinned to one projection read with zero embed calls.

Caveats recorded honestly: the /orders/my count at 8k rows still seq-scans
(99.9% of the synthetic rows share the audited userId, so the planner is
right — at a realistic multi-user distribution the
`IDX_orders_userId_createdAt` prefix dominates); `Order.items` staying
`eager:true` means EVERY plain orders-repo find still joins items — the
lists need the items in the response anyway, but any future count-only
site must go through a QueryBuilder. Backlog item filed (Phase 17).

## Eager-relation inventory & opt-out flips — November 28, 2026 (session 146)

Phase 17 item: inventory EVERY remaining site where the single app-wide
eager relation (`Order.items`, `@OneToMany({ eager: true })`) rides reads
that never render line items. Method: a dist-level TypeORM probe (logger
`all`) pinned the exact SQL shapes, then the session-79/144 rig re-ran a
19-request flow against FRESH identical 3,010-order / 12,010-item scratch
DBs, OLD dist vs NEW dist, every route bracketed by run-unique markers in
`log_statement='all'`; response bodies were diffed byte-for-byte after
normalizing uuids/timestamps/order-codes.

Probe-pinned wire truths (typeorm 0.3.31):

- `repo.count()` on orders emits `COUNT(DISTINCT(o.id)) ... LEFT JOIN
  order_items`; `count({ loadEagerRelations: false })` emits a plain
  `COUNT(1)` with no join.
- `findOne({ where: { id } })` on orders costs TWO statements under the
  eager ride (distinct-ids probe + batched fetch, both joining
  order_items); the opt-out collapses it to ONE scalar SELECT.
- Explicit `relations` SURVIVE the opt-out (restaurant still hydrates), and
  eager is NESTED: `reviews.find({ relations: { order: true } })` also
  joined order_items on BOTH the fetch and the findAndCount COUNT arm.
- `orders.save()` on an entity whose eager `items` are loaded pays TWO
  extra cascade-diff SELECTs per save (8 statements vs 5 for the same
  status/note flip).

Verdict table (statements / order_items-touching lines, live-measured):

| Route (window) | old | new | decision |
|---|---|---|---|
| `GET /admin/overview` orders numbers | 19 stmts, 7 oi | 13 stmts, 0 oi | FLIP: seven eager `count()`s collapsed into ONE join-free `GROUP BY status` QB (session-144 inbox pattern); total = sum of the disjoint groups, absent statuses zero-filled — body byte-identical |
| `POST /payments` (intent) | 10 stmts, 2 oi | 9 stmts, 0 oi | FLIP: `loadEagerRelations: false` — the ladder reads order SCALARS only (status, totalCents, userId, restaurantId, code) |
| `POST /payments/:id/capture` | 7, 2 | 6, 0 | FLIP: same reason (cancelled-gate + attribution) |
| Status PATCH chain + async e-mails | 59, 26 | 59, 18 | KEEP the mutation-route reads (`items` ride the response — kitchen lanes and driver cards RENDER `res.data.items`); FLIP the async status-notice order read (`StatusEmailView` renders no line items) — that is the −8 oi |
| `POST /reviews` + `GET /reviews/my` + `GET /restaurants/:id/reviews` | 12, 7 | 11, 0 | FLIP: eligibility order read join-free; all review relation reads opt out of the NESTED eager ride (`toReviewRow` needs only `order.code`) |
| `POST /orders/ops/cancel-stale` (10 cancels) | 122, 42 | 101, 0 | FLIP: candidates find opts out — kills the join AND the per-order cascade-diff SELECTs inside `save()` (−21 statements at batch-10, scales linearly) |
| `DELETE /users/me` (GDPR guards) | 9, 1 | 9, 0 | FLIP: all three guard counts `loadEagerRelations: false` (same stmt count, join gone) |

Kept eager BY DESIGN (response or template embeds items): `findOneForViewer`
receipt ladder, `GET /orders/my` history, driver inbox, owner inbox, and
the four status/cancel mutation reads — the LEFT JOIN IS the batch fetch
for those payloads (session 144 proved constant-shape, index-served).
Restock paths (session 71/73) speak RAW SQL and never ride eager at all.
`restaurants.findOrderScope` is already a one-statement projection.

No new index: the global GROUP BY scans all statuses — a single seq scan
replaced seven join-scans (287+ buffers each per session 144's EXPLAIN),
and a lone `(status)` index (6 distinct values, global coverage) would be
planner-ignored at scale anyway; the admin overview is a rare dashboard,
not a hot path (session-79 no-overfit rule).

Perf contracts shipped executable (session-144 pattern): the admin spec
fake repo LOUDLY REJECTS `orders.count` and pins the exact QB chain;
payments/reviews/notifications/account-data/stale-sweep specs pin the
opt-out option on every flipped call.

## List-surface query-logger audit — November 30, 2026 (session 150)

The Phase 17 item finished the list-surface sweep: ADMIN recent-orders
(GET /admin/overview), favorites (GET /users/me/favorites), the public
reviews feed (GET /restaurants/:id/reviews), and the owner/public menu list
(GET /restaurants/:id/menu). Method = session 79/144: a scratch DB inflated
to 4,010 orders (+8,020 order_items to materialize the eager-join detector),
4,003 reviews, 1.5M favorites across 1,500 users, and 155,827 menu rows
across 156 restaurants; `ALTER DATABASE ... SET log_statement='all'` BEFORE
boot; per-request bracketed marker windows; statements pulled verbatim from
the server log and EXPLAINed (ANALYZE, BUFFERS) with bound parameters.

Constant-shape (the audit's pass criterion): statement counts are flat
across three data scales — admin overview 13 (5 recent-row reads +
5 user counts + 2 restaurant counts + 1 GROUP BY status), favorites 1
(single joined find), menu 2 (items + one groups-IN with choices), reviews
feed 4 when rows exist / 3 on an empty page (restaurant gate, distinct-ids
page, IN-batch fetch, count). Scale A vs B vs C windows matched exactly.

Findings and dispositions (all EXPLAIN-measured on the inflated DB):

1. `orders` had NO global `createdAt` index — the admin recent-orders page
   `ORDER BY createdAt DESC LIMIT 20` planned as full Seq Scan +
   HashAggregate + top-N sort (4.5 ms, O(orders)). Fix: `IDX_orders_createdAt`
   -> Index Scan Backward stopping at the LIMIT: 0.18 ms.
2. `user_favorites` only had the UNIQUE (userId, menuItemId) prefix —
   `WHERE userId ORDER BY createdAt DESC` fetched through it but full-sorted
   every heart (20.7 ms at 1006/1.5M). Fix: `IDX_user_favorites_userId_createdAt`
   -> 9.6 ms (bitmap on the composite; the per-user full read keeps a 522 kB
   quicksort — no LIMIT exists on the contract, that is the floor).
3. The reviews feed had the single-column `IDX_reviews_restaurantId`; the
   DISTINCT-ids page arm scanned + aggregated the restaurant's whole review
   set (4.0 ms) and `findAndCount`'s COUNT arm rode BOTH relation joins
   (`COUNT(DISTINCT id) ... LEFT JOIN orders ... LEFT JOIN users` + 190 kB
   sort, 5.1 ms) even with `loadEagerRelations:false` — the session-144 class
   surviving on explicit relations. Fixes: composite
   `IDX_reviews_restaurantId_createdAt` (replacing the single column — the
   leftmost prefix still serves `recomputeRating` and delete predicates)
   -> page arm 0.19 ms Index Scan Backward into the LIMIT; and the service
   split into `find` + join-free `COUNT(1)` QB (order/user are N:1, the
   DISTINCT could never deduplicate a row) -> 1.3 ms, zero sort.
4. Menu list: NO CHANGE, decided by measurement — a candidate
   (restaurantId, category, name) composite was EXPLAINed at realistic
   skew and the planner refused it (0.65%-selectivity wide rows; bitmap
   heap + 153 kB quicksort on ~1000 dishes wins either way). The menu is
   also a bounded per-restaurant payload behind the ETag cache (session
   103); adding an index to fight an unmeasurable delta would be
   overfitting (session-79 no-overfit rule).

Post-fix re-EXPLAINs used the committed migration applied to the already-
inflated DB (chain ran 32 -> 33 migrations on it). The four HTTP responses
(admin overview, favorites list, reviews page 3, full menu) were byte-
identical before/after — this session moved plans, not payload. The reviews
count split ships as an executable contract (fake repo LOUDLY rejects
findAndCount on the audited feed and forbids joins on the count arm);
index existence itself rides the CI schema-drift gate (entity @Index vs
migration chain, REAL_DRIFT_LINES=0 verified before push).

## Slow-statement capture + plan regression floor — November 30, 2026 (session 153)

The session-150 audit fixed three list plans; this session makes those fixes
SELF-GUARDING and gives ops a continuous slow-STATEMENT signal, both inside
the existing alert-scan cycle — no new timer.

- ARM (once per database, needs superuser): `ops/enable-slow-sampling.sh`
  issues `ALTER DATABASE <app> SET log_min_duration_sample = 100` +
  `log_statement_sample_rate = 1.0`. Sampled slow statements then appear in
  the cluster log as `LOG:  duration: N ms  statement:` /
  `execute <unnamed>:` lines (live-proven format on this PG16 Debian
  cluster: `user@db` in the prefix, tab-indented multi-line continuations,
  parameter values quarantined in separate `DETAIL:` records). The API pool
  re-arms only on reconnect — restart after arming.
- REPORT: `node ops/slow-statements.mjs [--json]` reads the cluster log
  tail (default 64 MB, no server privileges — `postgres:adm` 0640 and the
  ops user is in `adm`), filters to the app database + a 24 h window,
  normalizes each statement to a literal-free TEMPLATE (strings, numbers,
  uuids, `$n` params -> `?`; IN lists collapse), aggregates count/avg/max,
  and runs the FLOOR: the four audited predicates are EXPLAINed live.
  Exit 0 ok / 1 alerting / 2 log unreadable. Templates and parameters
  never carry user data into the report; the DSN is never printed.
- FLOOR VERDICTS: `index` (plain plan already avoids Seq Scan over the
  table), `soft-seq` (small-table cost truth — but the AUDITED index,
  matched BY NAME, serves the enable_seqscan=off retry), `flipped` (the
  audited index cannot serve even forced — gone, or the predicate lost
  sargability: ALERT, probe named). Name matching is deliberate: a dropped
  composite otherwise hides behind `Sort -> Index Scan on an UNRELATED
  index` in the forced pass (caught live on the first drill burn).
  This is the sibling of the CI schema-drift gate: drift proves entity vs
  migration DECLARATION; the floor proves the live PLANNER still honors it.
- CONSUME: `ops/alert-scan.sh` (same systemd timer) runs the analyzer
  after the HTTP verdict. An alerting report merges `slow_statements` into
  firingRules and forces exit 1 even on an otherwise-healthy API; an
  unavailable read NEVER changes the exit code (the history side-read
  doctrine: a silent detector is spotted in the stdout JSON
  `slowStatements`, not paged). `ALERT_SCAN_SLOW_STATEMENTS=off` opts out.
- KNOWN LIMITS: only the un-rotated log file is parsed (rotate-keep >= the
  SLOW_SINCE_HOURS window); log timestamps are compared as HOST LOCAL time
  (server and host share the zone here); containerized PG must expose the
  stderr log where the scanner can read it.

Drill (session 153, scratch DB, chain-seeded + 6,010 orders / 3,003 reviews):
sampled legs all captured (incl. parameterized `execute <unnamed>` and the
tab-continuation statement, parameter value proven ABSENT from the report);
alert threshold fired on the 1301 ms template and stayed green at
alert=60000; floor moved seed-scale `soft-seq` -> inflated-scale `index` on
the orders/reviews probes; DROP `IDX_orders_createdAt` -> exit 1 +
`flips=["orders-recent-page"]`, recreate -> green; alert-scan legs:
slow-only fire -> exit 1 with `slow_statements` merged over an HTTP-healthy
verdict, ok leg -> exit 0 + `slowStatements.status=ok`, off leg -> field
absent. Unit contracts live in `ops/slow-statements.test.mjs` (9, CI api
job) and the merge matrix in `alert-scan.spec.ts` (+10).

## Owner portal replay legs under the private arm — December 1, 2026 (session 157)

The session-152 private-replay profile grew the owner portal pair (Phase
19 #2): `GET /api/restaurants/:id/orders` and `GET /api/restaurants/:id/
orders/analytics` joined `privateCacheTargetOf` as the third and fourth
store-free revalidation templates. Decision recorded in ARCHITECTURE.md:
live-bytes ETag revalidation instead of a per-identity store with
event-bus write-through invalidation — the collapse is BYTES (the handler
re-runs, ~4 statements per inbox 304, query-logger-proven), and a stale
304 is structurally impossible on OWNER money surfaces.

Measured run (`PROFILE=smoke`, 1 VU x 15 s, scratch DB on the shipped
TTL=60 default, auth buckets relaxed, `--summary-export`):

| metric | value | reading |
| --- | --- | --- |
| iterations | 57 | 1-VU constant loop |
| private_full (captures) | 228 | EXACTLY 4/iteration — proves all four legs ran |
| private_304 (collapsed replays) | 456 | EXACTLY 2:1 vs captures (REPLAYS_PER_ITERATION=2) |
| http_reqs | 688 | 456 replays + 228 captures (signup/login/mine ride per-VU bootstrap) |
| checks | 2,737 passes / 0 fails | every replay 304 + zero body + tag echo |
| http_req_failed | 0 | — |
| private_capture_ms p95 | 8.96 ms | full-body serialization legs |
| private_replay_ms p95 | 9.72 ms | handler still runs (SQL) — bytes collapse only |
| data_received | 532,458 B | owner list+analytics bodies collapse to 0 B headers-only legs |

Steady-state byte economy: 8 of every 12 ladder responses ship ZERO body
bytes (the 304 ceiling of this profile), and the owner dashboard's 10 s
poll + post-SSE-event refetch — the highest-frequency authenticated reads
in the app — are exactly the traffic shaped like the replay legs.

## Receipt-detail statement budget — December 3, 2026 (session 169)

`GET /orders/:id` was the last un-audited hot read: the ladder in
`findOneForViewer` hydrated through the repo API (`findOne` with
`relations: {items, restaurant}`), and because `Order.items` is eager and
`findOne` implies take:1, every receipt read — including DENIED rungs —
paid the two-statement DISTINCT-ids probe + IN-batch fetch. The fix is a
QueryBuilder join (`loadReceiptRow`): QBs do not ride eager relations, and
both joins ARE load-bearing here (the response embeds items and the
restaurant summary), so the collapse is to ONE joined statement per read.

Measured live on a 36-migration from-empty scratch DB, same rows, the two
dists booted sequentially, window counts from `log_statement='all'`:

| window (arm) | old (repo findOne) | new (QB join) |
| --- | --- | --- |
| owner-bearer 200 receipt (items x1) | 2 | 1 |
| denied contactEmail proof (404) | 2 | 1 |
| unknown uuid (404, pre-guard) | 1 | 1 |
| magic-link `rt` on a DELIVERING order (+ETA +driver reads) | 4 | 3 |
| buy-again-plan (receipt read + 2 menu reads) | 4 | 3 |

Response bodies (receipt, rt+delivery embed, buy-again plan) are
byte-identical across the two dists under sorted-key JSON; every denial
keeps the canonical envelope. `EXPLAIN (ANALYZE, BUFFERS)` of the
captured SQL: old = nested-loop + two PK probes across two round trips;
new = one nested loop, `orders` PK index scan + `restaurants` PK +
`IDX_order_items_orderId`, 6 shared buffers, no new scan class — the
win is the eliminated round trip, not the plan. The `next-statuses` flip
landed in session 170 (Phase 21 #1, same rig): the status-only template
now reads through `repo.findOne({where, loadEagerRelations:false})` —
measured 2 -> 1 statements on every reachable-status leg with
byte-identical `{next:[...]}` bodies; malformed ids still 400 with ZERO
statements, unknown ids keep the canonical 404 at one read.

**Mechanical pin (session 171, Phase 21 #2)** — those budgets now fail
`npm test`, not just a manual A/B:
`src/orders/receipt-statement-budget.http.spec.ts` boots the REAL
DataSource (the committed migration chain self-applies via
`migrationsRun`) plus the real `OrdersController`/pipes/error filter over
live HTTP on an ephemeral port, with a statement counter attached as the
connection's TypeORM logger (`PostgresQueryRunner.query` routes every
executed statement through `logger.logQuery`). Per-request `window()`
slices pin EXACT counts: receipt proof-ok/owner/ADMIN and both 404 denial
rungs = 1 joined statement each (SQL text pinned to carry BOTH
LEFT JOINs — the collapse never sheds data); next-statuses = 1 plain
SELECT that must NOT mention `order_items` (the session-170 opt-out
shape); malformed uuids = 400 at ZERO statements on both routes. A
CONTROL test measures the old eager repo shape (`findOne` with
`relations`) at exactly 2 statements on the same connection — proving the
counter sees driver traffic, so an empty or dead log can never vacuously
pass the pins. Rig honesty: fixtures live in the PUBLIC schema under
per-run unique tags (the migration chain hardcodes `"public".`
qualifiers, so schema isolation is impossible; the host role has no
CREATEDB) and are deleted in afterAll, with a namespace sweep for
crashed-run leftovers. Gating: `DATABASE_URL` unset skips the real-DB
suite on a developer box, but an always-on CI-wiring test FAILS any
`CI=true` run without it, and the api job gained a `postgres:16-alpine`
service container exporting `DATABASE_URL` — CI can never go vacuously
green. The gate was NEGATIVE-TESTED live: injecting the old eager shape
into `loadReceiptRow` turned the four receipt budget pins red (4/10
fail), and the reverted tree reads 10/10 again.

## Write ladder gains the post-checkout READ legs — December 4, 2026 (session 174)

Phase 21 #5: the ladder rode create -> intent -> capture -> receipt only —
the other two reads a real client makes per order (the public
`next-statuses` probe, the bearer `buy-again-plan` revalidation) never
appeared under load, so the session-169/170 statement collapse on exactly
those surfaces had no load-side regression net: a flip back to eager
hydration would have stayed invisible to the scheduled gate.
`ops/load-test-write.js` now drives the full SEVEN-request ladder; the
paths and the response-shape predicates live in ONE source
(`ops/load-test.lib.mjs`: `postCheckoutReadPaths`, `nextStatusesOk`,
`buyAgainPlanOk`) pinned by `ops/load-test.contract.test.mjs` on the CI
api job — ordered triple, no query strings, `confirmed` membership on a
fresh pending order, and for the plan: id echo, `lines + skipped ==
ordered` coverage (never a silent drop), integer cents everywhere and
`priceDriftCents == planned - snapshot`. A `read_ms` trend separates the
read aggregate from `write_ms`.

Per-leg budget proof on the rig (scratch DB, `log_statement='all'` ALTERed
BEFORE boot, 15 sequential single-client GETs per leg between run-unique
MARK windows so the window IS the leg cost):

| read leg | stmts in window | stmt/req |
|---|---:|---:|
| receipt GET (bearer) | 15 | **1.00** |
| next-statuses GET (public) | 15 | **1.00** |
| buy-again-plan GET (bearer) | 45 | **3.00** |

The 1/1/3 the session-169/170 in-process pins promise, measured on the
live driver. Load arm (shipped defaults, TTL 15 + gzip >= 1024, plateau
5 VUs, 2m20s):

| run | legs/iter | Iters | Requests | Logged stmts | stmt/req | stmt/iter |
|---|---:|---:|---:|---:|---:|---:|
| session 121 (historical) | 5 | 506 | 2,536 | 18,021 | 7.11 | 35.61 |
| **session 174 (current)** | 7 | 494 | 3,464 | 16,110 | **4.65** | **32.61** |

Honest reading: requests/iteration grew 40% while stmt/req FELL 7.11 ->
4.65 — and the absolute per-iteration cost dropped (35.6 -> 32.6) despite
the two new legs costing 5 statements each — the session-144/146
eager-count folds and the 169/170 read collapses now dominate what the
ladder writes and reads. The window carried ZERO background snapshot
ticks (2m20s < the 300 s writer interval), so no reconciliation applies.
Run-shape arithmetic closed: 494 x 7 + 1 bootstrap + 5 signups = 3,464
requests exactly; 0 429s (abort contract), 100% checks, 0 failed
requests; the post-run DB cross-check inside the marker-window timestamps
was EXACT: 494 new orders, each with exactly one `succeeded` payment,
0 orphans, 0 error-level lines in the scratch API log. Per-leg latency:
`read_ms` avg 4.32 ms / p95 9.90 ms — the three reads together cost ~1/9
of one write leg (`write_ms` avg 38.1 ms); `browse_ms` avg 2.30 ms held
its cached-arm level. The scheduled gate itself re-ran GREEN over the new
shape: `ops/perf-check.sh` smoke arm 29 iters / 205 requests
(29x7+1+1 — the request-count arithmetic doubles as a legs-per-iteration
pin), p95 20.1 ms, crosscheck 29/29/0. App source untouched — the
statement budgets themselves remain pinned by session 171's in-process
mechanical gate; this section is what rides them under load.

## Guest-shaped read arm — December 7, 2026 (session 181)

Phase 22 #6 closed session 174's honest note: the write ladder's reads all
ride a bearer, while a guest holding the order email reaches the same routes
through the `contactEmail` proof rung (session 76) and the `rt` capability
rung (sessions 135/136) — ladder arms whose statement budgets had never
ridden under load. `ops/load-test-guest.js` is the new arm: `setup()`
creates 4 anonymous orders, pays each once through the rt money ladder
(intent + capture, zero bearer — the one-click pay-from-email flow), and
each iteration then performs EXACTLY the three guest reads — anonymous,
pure-read, zero writes. The capability is minted client-side with the
product's own HMAC algorithm; `ops/load-test.contract.test.mjs` pins the
k6-dialect and Node-dialect mints BYTE-IDENTICAL (plus a source-drift guard
on `receipt-access.ts`'s purpose literal and every crypto input shape), so
an alphabet or ordering drift reds the CI selftest instead of 404-ing every
leg at run time.

Per-leg budget proof on the rig (scratch DB, `log_statement='all'` ALTERed
BEFORE boot, 15 sequential single-client GETs per leg between run-unique
MARK windows — the window IS the leg cost):

| guest leg | stmts in window | stmt/req | bearer counterpart (session 174) |
|---|---:|---:|---|
| receipt GET (`?contactEmail=` proof) | 15 | **1.00** | receipt GET bearer 1.00 — parity |
| receipt GET (`?rt=` capability) | 15 | **1.00** | same 1.00 (rung verify is pure JS) |
| payments list GET (`?rt=`) | 30 | **2.00** | none — new coverage (scalar order + find; folded to **1.00** by session 183 — see the fold section below) |
| bare GET `:id` (404 deny) | 1/req | **1.00** | the row read happens BEFORE the ladder — no-oracle shape costs the same |
| wrong-proof GET (404 deny) | 1/req | **1.00** | identical to the unknown-id rung |

Load arm (shipped defaults, plateau 5 VUs — the WRITE LADDER's executor
verbatim so the columns compare directly — 2m20s):

| run | legs/iter | Iters | Requests | Logged stmts | stmt/req |
|---|---:|---:|---:|---:|---:|
| smoke | 3 | 30 | 104 | — (unbracketed) | — |
| **load (parity window)** | 3 | 516 | 1,562 | **2,175** | **1.39** |

Run-shape arithmetic closed BOTH ways: requests 516 x 3 + 14 setup (2
bootstraps + 4 fixtures x 3 writes) = 1,562 EXACTLY; statements 516 x 4
(the 1/1/2 per-iteration budget) = 2,064 read statements + 111 setup writes
= 2,175; the window carried ZERO background snapshot ticks (writer parked
at 1800 s for the measurement, logged as a rig deviation from the nightly
shape). Checks 3,097/3,097 (100%), 0 failed requests, 0 throttled (abort
contract armed), guest_reads 1,548 = 516 x 3. Post-run DB truth EXACT:
19 orders = 10 seeded + 1 rig + 4 + 4 fixtures, succeeded payments = 9 (all
guest fixtures paid once via rt), 0 orphans, every guest fixture still
`pending` (the arm writes NOTHING in its iterations), 0 error-level API-log
lines. Per-leg latency at plateau 5: `receipt_email_ms` avg 3.72 / p95 5.34
ms, `receipt_rt_ms` avg 3.32 / p95 5.50 ms, `payments_rt_ms` avg 3.53 /
p95 6.45 ms — the rt rung is within measurement noise of the proof rung,
and all three sit an order of magnitude below one write leg.

Honest reading of the parity claim: the guest rungs are STATEMENT-EQUAL to
their bearer counterparts on the shared routes (both receipt rungs ride the
session-169 single-QB `loadReceiptRow`; the HMAC verify and the email
compare are pure JS, adding zero SQL), and the arm's 1.39 stmt/req is
arithmetic off the per-leg budgets, not a new constant to chase — the
read-family parity net the roadmap asked for is the 1/1/2 per-leg column
above. Rig-side harness lessons (all rig, zero product): the MARK filter
must grep the DB-name hex suffix (the `g181<suffix>` tag never matches the
underscored `g181_<suffix>` datasource name — windows came home empty on
the first burn), a rig variable must not be reused for BOTH the boot secret
and a minted token (the k6 arm honestly 404-ed its fixture the first
round), and `node -e` argv starts at 1, not 2.

## Payments-list read fold — December 8, 2026 (session 183, Phase 23 #2)

The only guest leg above 1.00 was `GET /orders/:orderId/payments` — the
ladder paid a scalar order SELECT inside `getOrderForPayment` and then a
separate payments `find`. The fold ports the session-169 doctrine: the new
NON-eager inverse relation `order.payments` lets ONE QueryBuilder join
hydrate the order row AND its attempts newest-first, and the ladder's
decision half was extracted into `assertPaymentOrderAccess` so the pay
rung (still a scalar read — its response embeds no payment list) and the
list rung (the join) consult literally one in-memory core, mechanically
pinned (call-text `count: 2`) by the query-surface-audit gate.

Per-leg re-measurement on the same rig (scratch DB, full 37-migration
chain, `log_statement='all'` ALTERed BEFORE boot, snapshot writer parked,
15 sequential single-client GETs between run-unique MARK windows, guest
order paid through the rt ladder):

| leg | stmts in window | stmt/req | note |
|---|---:|---:|---|
| payments list GET (`?rt=`) | 15 | **1.00** | was 2.00 — the fold; SQL JOINs payments, NEVER order_items |
| payments list GET (bearer) | 15 | **1.00** | new coverage; owner and any-authenticated-on-guest rungs |
| receipt GET (`?contactEmail=`) | 15 | 1.00 | unchanged (regression check) |
| receipt GET (`?rt=`) | 15 | 1.00 | unchanged (regression check) |
| junk-rt list GET (404) | 15 | **1.00** | denial pays the same single joined read |
| unknown-id list GET (404, bearer) | 15 | **1.00** | same shape; 90 GETs total, iterations wrote NOTHING |

Wire parity: the joined response is field-identical to the old `find`
payload (strict key-set pin in the budget suite — no `order`
backreference leaks through the new bidirectional relation), rows stay
newest-first, and malformed-uuid / anonymous-no-rt cost ZERO statements
exactly as before (pipe and guard answer first — session-175 precedence
re-pinned, not re-litigated). The budgets are now mechanically guarded in
jest by `src/payments/payments-list-statement-budget.http.spec.ts`
(real-DataSource counter, CONTROL measuring the old two-read shape at
EXACTLY 2 on the same connection).

Honest scope note: the session-181 LOAD row (516 iters / 2,175 stmts /
1.39 stmt/req) is the PRE-fold aggregate — the new per-iteration read
budget is 1/1/1, so the expected post-fold constant is
(516x3 + 111 setup)/1,562 ~= 1.06; the full parity window was NOT
re-run this session and the 1.39 row stays as the historical measurement.

## Guest arm gains the buy-again plan leg — December 9, 2026 (session 188, Phase 24 #2)

Phase 23 closed the guest ladder budgets at 1/1/1; the fourth read a
guest-shaped client makes per receipt — the server-side buy-again plan the
OrderAgain island consumes (session 149; the rt rung rode it in e2e since
session 186) — had never ridden under guest load. `ops/load-test-guest.js`
now runs it as a FOURTH leg, and because the guest arm mints its four setup
tokens once and rides them ~30x, the plan capability is minted FRESH every
iteration with the session-181 dialect: every plan read doubles as a live
cross-implementation verify against the product signer (516 mints in the
load arm).

Counting design, honoring "no existing verdict pin moves": the leg counts
into its OWN `guest_plan_reads` counter — `guest_reads == 3 x iterations`
keeps its exact meaning (a fold into it would silently re-baseline the
session-182 rule; a new selftest pins exactly that shape-drift). The
analyzer adds `guest_plan_reads == iterations` (+ a count-is-0 class and
the exit-99 threshold-set mention) and extends the closed arithmetic to
`iters*4 + 2 bootstrap + 3*fixtures` (30 iters / 134 reqs at the default 4
fixtures). The write arm's facts key list and rules stayed byte-identical;
the `guestReadPaths` triple stayed a triple — the plan URL is the sibling
helper `guestPlanPath`, route-template-drift-guarded against
orders.controller.ts. Selftests 67 -> 70 (+3 guest cases, green plain and
under `env -i`).

Per-leg budget proof on the same rig (scratch DB, full 38-migration chain,
`log_statement='all'` ALTERed BEFORE boot, snapshot + fold writers parked,
guest fixture paid via the rt ladder, 15 sequential single-client GETs
between run-unique MARK windows — 90 GETs total):

| leg | stmts in window | stmt/req | note |
|---|---:|---:|---|
| receipt GET (`?contactEmail=`) | 15 | 1.00 | unchanged (regression re-pin) |
| receipt GET (`?rt=`) | 15 | 1.00 | unchanged (regression re-pin) |
| payments list GET (`?rt=`) | 15 | 1.00 | session-183 fold held |
| buy-again plan GET (`?rt=`) | 45 | **3.00** | order read + menu IN + option-groups JOIN — the SAME 3-statement handler session 174 measured on the bearer rung; the rt verify is pure JS |
| buy-again plan GET (tampered rt, 404) | 15 | **1.00** | the denial pays the receipt read ONLY — the menu read never runs |
| buy-again plan GET (unknown id, 404) | 15 | **1.00** | canonical-404 cost parity (no-oracle family) |

Honest correction of the roadmap premise: the item proposed "prove the
1.00 stmt/req budget" for the plan leg; the measured budget is **3.00** —
the identical handler session 174 measured at 3.00 via the bearer rung, so
the real contract is rung-STATEMENT-PARITY (the ladder adds zero SQL), and
the per-leg column is now 1/1/1/3 (6 read stmts per guest iteration). The
three original legs came home EXACTLY unchanged.

Live gate proof (smoke profile, `PERF_CHECK_ARM=both` default): write arm
29 iters / 205 reqs / p95 13.63 ms / crosscheck 29/29/0 — session-182
shape byte-familiar; guest arm 30 iters / 134 reqs / guest_reads 90 /
guest_plan_reads 30 / p95 7.37 ms / guest_orders 4/4 / orphans 0 — the
4-leg arithmetic closed exactly, verdict GREEN.

Load-parity arm (plateau 5, same executor verbatim): 516 iters / 2,078
requests (516 x 4 + 14 setup EXACT) / checks 4,129/4,129 (1 + 8x516 — the
closed check arithmetic) / 0 failed / 0 throttled / guest_reads 1,548 =
516 x 3 / guest_plan_reads 516 = 516 x 1 / p95 4.35 ms. Post-run DB truth
EXACT: guest_orders 4/4 with exactly one succeeded payment each, 0 orphans.
Per-leg latency at plateau 5: `plan_rt_ms` avg 3.34 / p95 6.12 ms — the
heaviest guest leg, ~1.5x the ladder legs (three reads), still an order of
magnitude under one write leg. Statement totals were NOT re-logged in the
load arm; the expected aggregate off the per-leg column is
(516 x 6 + ~111 setup)/2,078 ~= 1.64 stmt/req — ARITHMETIC, not a measured
number (the session-183 labeling doctrine).

## Owner inbox poll-loop statement audit — December 21, 2026 (session 214, Phase 28 #5)

The highest-frequency authenticated read in the app: the owner portals' 10 s
board polls against `GET /restaurants/:id/orders` (dashboard list, kitchen
3-lane `Promise.all` burst, and the SSE-triggered refetch that rides the same
route). Session 144 reshaped the route to "1 projection gate + 2 page
statements + ONE GROUP BY" but the number was never re-measured live at page
scale; the audit targets (roadmap) were three: the grouped-count arm
join-free, the eager-items relation batch EXACTLY one IN-statement, and
pagination carrying no extra round trips. Verdict: ALL THREE HOLD, NO-CHANGE,
with numbers — two independent full-rig runs reproduced every window exactly.

Method (session-79/151/200 rig): scratch DB on the shipped 38-migration chain,
`ALTER DATABASE ... SET log_statement='all'` BEFORE boot, RUN-UNIQUE
marker-bracketed windows, warm-up request outside the windows; seed-scale arms,
then +300 orders / +600 items inflated onto the audited restaurant (injective
code tail; lane mix preparing=91, confirmed=91, delivering=75, pending=16 +
completed/cancelled), re-run of every arm.

| Arm (windowed) | stmts | reading |
| --- | --- | --- |
| unfiltered page 1 (dashboard poll) | 4 | constant seed vs inflated |
| kitchen lane page, `status=` + limit=50 | 4 | non-empty lanes, all three |
| concurrent 3-lane burst (real kitchen refresh) | 12 | exactly 3x4, no concurrency tax |
| page=2 / page=4 (pagination legs) | 4 | same shape, OFFSET rides the probe |
| empty lane / page past the end | 3 | TypeORM SKIPS the batch on 0 ids |
| `If-None-Match` replay -> 304, 0 bytes | 4 | handler re-runs — bytes collapse only |

The 304 arm sharpens session 157's "~4 statements per inbox 304" to EXACTLY 4.
Replaying the pre-inflation etag against changed data returned 200 with fresh
bytes — stale-304 structurally impossible on this surface, re-proven.

Statement shapes as logged (post-inflation preparing lane): [1] projection
gate, 4 columns, `LIMIT 1`; [2] DISTINCT-ids probe carrying the eager
`order_items` LEFT JOIN with `ORDER BY createdAt DESC ... LIMIT 50 OFFSET 0`;
[3] the batch — ONE statement, ONE `IN (50 uuids)`, ONE `LEFT JOIN
order_items`; [4] single-table `SELECT status, COUNT(1) ... GROUP BY status`
— zero joins (session-144 pin verified live, not just by fake repo).

EXPLAIN (ANALYZE, BUFFERS) at inflated scale, literals bound into the logged
shapes: probe 287 shared hits, 0.47 ms (`IDX_orders_restaurantId_status` Index
Scan -> items bitmap via `IDX_order_items_orderId` -> HashAggregate dedupe ->
top-50 sort); batch 164 hits, 0.22 ms (`IDX_orders_restaurantId_createdAt`
Index Scan Backward + `id = ANY` filter); group arm 43 hits, 0.11 ms INDEX-ONLY
on `IDX_orders_restaurantId_status`. No seq scans anywhere; all cache-resident.

Steady-state loop cost: one kitchen board refresh = 12 statements -> 72/min
per open board; dashboard poll = 4 per 10 s -> 24/min. Declined optimization:
`loadEagerRelations:false` + a hand-rolled items batch would shed the probe's
O(lane-rows x items) fanout to O(page) but stays at 2 page statements — same
count, sub-millisecond absolute at realistic lane sizes (91 rows), at the cost
of hand-replicating TypeORM's eager hydration (the session-144/146 design chose
find+eager deliberately; session-150 no-overfit rule closes the case).

## Driver inbox poll-loop statement audit — December 21, 2026 (session 215, Phase 29 #2)

Session-214's method applied to `GET /driver/orders` — the 10 s portal poll the
driver page rides (`page=1&limit=50` is its real shape). Session 144 pinned the
3-statement shape by fake repo; this records the LIVE numbers per page size plus
the concurrent case. Two independent full-rig runs (separate scratch DBs on the
38-migration chain, separate driver uuids), 18 marker windows, counts identical
run-to-run. The three roadmap targets: eager-join-free count arm, exactly-one IN
batch, no pagination round trips. Verdict: ALL THREE HOLD, NO-CHANGE with
numbers — and the driver poll is ONE statement CHEAPER than the owner inbox (3
vs 4): the assignment scope comes from the JWT subject, so no restaurant
projection-gate statement exists on this route.

| Arm (windowed) | stmts | reading |
| --- | --- | --- |
| default page (no params, limit=20) | 3 | probe + batch + count |
| portal arm `page=1&limit=50` | 3 | constant seed vs +300-orders |
| status lane `?status=preparing&limit=50` | 3 | `= $2` rides probe AND count |
| page=2 (non-empty) / `limit=1` | 3 | `LIMIT 50 OFFSET 50` inlines into the probe |
| page past the end / status with zero rows | 2 | TypeORM SKIPS the batch on 0 ids |
| concurrent 3-request burst | 3x sum | seed window 7 (=3+2+2 composition), inflated 9 (=3x3) — no concurrency tax |
| `If-None-Match` replay -> 304, 0 bytes | 3 | handler re-runs — bytes collapse only |
| stale etag replay after the data changed | 3 | answered 200 with fresh bytes — stale-304 structurally impossible |

Statement shapes as logged (inflated portal arm): [1] `SELECT DISTINCT` ids
probe — the inner select embeds BOTH the eager `order_items` LEFT JOIN and the
explicit `restaurants` LEFT JOIN, `ORDER BY createdAt DESC, id` + top-N sort,
`LIMIT/OFFSET` inlined (only `$1 = driverId` parameterized); [2] the batch —
ONE statement, ONE `IN (50 uuids)`, embedding both joins (the 50 page rows
hydrate items + restaurant in a single pass); [3] single-table
`SELECT COUNT(1) FROM "orders" "o" WHERE "o"."driverId" = $1 [AND "o"."status" = $2]`
— zero join tokens (session-144's fake-repo pin verified live).

EXPLAIN (ANALYZE, BUFFERS) at inflated scale (302 orders / 604 items for the
driver, literals bound into the logged shapes): unfiltered probe 1,221 shared
hits, 1.47 ms (`IDX_orders_driverId` Index Scan -> per-order items Bitmap via
`IDX_order_items_orderId` -> HashAggregate dedupe -> top-N sort); status-arm
probe 322 hits, 0.57 ms; batch 310 hits, 0.59 ms (same driverId index +
`id = ANY` filter + restaurant PK loops); count arm 9 hits, 0.13 ms — INDEX
ONLY on `IDX_orders_driverId`. No seq scans anywhere; all cache-resident.

Steady-state loop cost: one driver portal poll = 3 statements -> 18/min per
open portal (the page's second 10 s leg, `GET /driver/summary`, is a single
aggregate on its own route). Cheapest of the three portal polls: driver 3 <
owner dashboard 4 < kitchen refresh burst 12 per update.

Honest delta vs session 214's owner numbers: `IDX_orders_driverId` is
single-column, so the probe's fanout spans ALL orders ever assigned to the
driver (1,221 buffer hits at 302 assignments vs the owner lane's 287 at ~91),
and the batch scans the driver segment with an `id = ANY` filter rather than a
PK-only plan. Both stay sub-millisecond at demo scale. Declined optimizations
(recorded with reasons): a composite `(driverId, createdAt)` index would kill
the sort but leaves the statement count at 3; `loadEagerRelations:false` + a
hand-rolled batch — same shape at 302 rows, sub-ms absolute — would
hand-replicate TypeORM eager hydration (session-150 no-overfit rule). If a
driver's assignment history ever reaches the thousands, the composite index is
the zero-code-change lever; measured, not applied.

### Machine floor (session 216, Phase 29 #3)

Both audits above are now machine-enforced: `apps/api/src/orders/inbox-statement-floor.http.spec.ts`
rides the session-171 real-datastatement counter rig (the DataSource logger
sees every wire statement) and pins, on the REAL routes, the exact per-window
floors 4 (owner portal-shape page, gate/probe/batch/GROUP-BY by position), 3
(owner empty page — no IN-batch may exist), 12 (kitchen 3-lane Promise.all
burst, per-class 3/3/3/3 — no concurrency tax), 3 (driver page: probe with
both LEFT JOINs, one IN-batch, join-free COUNT(1)) and 2 (driver empty page).
Because a resurrected eager-joined count is count-INVISIBLE when it swaps 1:1,
every arm also carries a shape pin (`not JOIN` on the group/count arms);
CONTROL 2 measures session 144's resurrection verbatim — `repo.count({where})`
on the eager entity, proving `COUNT(DISTINCT) LEFT JOIN "order_items"` is
visible to the counter — and the live negative control (temporarily joining
`o.items` into the GROUP BY arm) turned this suite red on exactly the shape
pins. Honesty gates match the template suite: CI without `DATABASE_URL` goes
red rather than skipping; fresh-empty-DB CI-shape arm green. The suite runs in
every api-job push via `npm test`.

UPDATE (session 259, Phase 39 #3): the driver arms above were re-pinned from
3/2 to 2/2 when the measured QB single-join shape was ADOPTED — the new pins,
the DISTINCT ban, and the A/B numbers live in the section "Driver feed at
scale + QB single-join A/B" below.

## Sitemap crawl cost audit + snapshot decision — December 26, 2026 (session 237, Phase 34 #4)

Method: session-79/150 query-logger rig — scratch DB (38-migration chain +
seed) with `ALTER DATABASE ... SET log_statement='all'` set as postgres
BEFORE boot, per-request bracketed marker windows, API on :4100, the SAME
CI-clean production build of the web app started per arm with different
`SITEMAP_TTL_SEC` env values on :3100. Full script: scratchpad
`sitemap-smoke.sh`, 47/47 assertions green; two earlier arms (v1/v3) caught
harness classes recorded below.

**Premise corrections (both measured, not assumed).**

1. The pre-session feed did NOT "re-fetch the FULL restaurant list":
   `api.listRestaurants()` sent no `limit`, so the API answered its DEFAULT
   page — above 20 rows the sitemap silently shipped 20 restaurant entries
   no matter how many existed. The increment is a bounded page walk
   (`?limit=50&page=1..40`, id de-dup, `SITEMAP_LIST_TRUNCATED` warn when the
   40-page bound clips) — the inflated corpus proves it: 2000 rows ->
   2002 `<loc>` (2000 + the 2 static), zero duplicates, exactly 40 API hops;
   2051 rows -> clipped at 2000 with ONE warn line.
2. The list route costs TWO statements per request, not three, whenever the
   page comes back SHORT of `limit`: TypeORM 0.3.31 `getManyAndCount` runs a
   **lazyCount** — `items.length < take` proves there is no next page, so the
   COUNT arm never executes (live windows W2 = 2 at seed scale; W4 = 120 =
   40x3 when every page is full). Session 79's "constant 3" figure covers the
   storefront home pair (list + `meta/cuisines`), a different request unit.

**Cost ladder (2000-row corpus, single sitemap.xml request):**

| Arm | stmts | API hops | time | notes |
| --- | --- | --- | --- | --- |
| always-live, cache cold | 120 | 40 | 0.606 s | full walk, 392,318 B body |
| always-live, cache warm (API `HTTP_CACHE_TTL_SEC=15`) | 0 | 40 | 0.195 s | every page served from the session-103 store, byte-identical |
| snapshot hit (`SITEMAP_TTL_SEC=600`) | 0 | 0 | 0.022 s | zero network, byte-identical |

Seed scale: live request = 2 statements (lazyCount, one short page);
snapshot hit = 0/0.

**Decision — snapshot ships, default 600 s, `0` = always-live.** The knob
follows the session-67/80/103 doctrine (resolved once at module load;
garbage/blank -> default; never crash). Rationale, each half measured:
(a) the API-side cache already collapses repeat crawls to zero SQL, but every
request still pays 1 (seed) to 40 (2000-row) internal HTTP round trips +
body re-serialization — the snapshot removes those too (0.022 s vs 0.195 s);
(b) the OUTAGE rung is the real win — an expired snapshot + failing list
serves the last-good restaurant entries (pinned: `SITEMAP_SNAPSHOT_SERVED
entries=6 stale_sec=...`, feed keeps all rows, recovery re-stores), where the
pre-session behavior collapsed discovery to the two static entries; (c) the
snapshot stores PATHS + stamps, so session-234's per-request origin
derivation still runs during an outage (pinned: locs identical across the
kill, runtime-override semantics intact).

Harness traps caught live (recorded per doctrine): (1) `next build` INLINES
`process.env.NEXT_PUBLIC_*` keys that EXISTED at build time (`.env.local`'s
`NEXT_PUBLIC_API_URL`) into the SERVER bundle — runtime overrides then
silently do nothing; unset-at-build keys (session 234's
`NEXT_PUBLIC_SITE_URL`) stay live reads. The smoke therefore runs on the
CI-clean build. (2) `npx next start` / `node_modules/.bin/next` spawn a
next-server CHILD that survives a wrapper-pid kill and keeps the port — a
later arm's assertions were silently served by the earlier boot (session-187
class, confirmed here by a hijacker still listening 20 minutes later); boots
now kill/identify by `ss -ltnp` listener pid. (3) Outage legs must exceed
the TTL before killing the API — a fresh snapshot answers with ZERO fetches,
so the SERVED line can never appear (v4 G2 "failure" was the correct
fresh-hit behavior, re-pinned as `no SERVED line == 0`). (4) Cross-arm
measurements need the API's own 15 s cache flushed (`sleep 16`) after bulk
row changes — a pre-inflation cached page-1 body (6 rows < limit) broke the
inflated walk at page 1.

Suite posture: the e2e web boot pins `SITEMAP_TTL_SEC=0`
(playwright.config.ts env + `e2e/boot-env-contract.test.mjs` third case,
RED control proven — deleting the env line fails exactly that case), so all
existing seo.spec live-pairing legs keep their session-235 semantics. The
`r.id ASC` tiebreaker (API) makes every list walk deterministic — with the
inflated corpus tied at default rating 4.5 the 2000-row walk would otherwise
skip and duplicate rows across pages.

## Driver feed at scale + QB single-join A/B — December 31, 2026 (session 259, Phase 39 #3)

Session 215 audited the driver inbox at the 302-order corpus and declined the
"hand-rolled hydration" alternative ABSTRACTLY. This closes that gap the way
the session-169 doctrine demands: the concrete candidate — ONE QueryBuilder
statement that drives the page through an `innerJoin` onto a bounded id
subquery (inline `LIMIT/OFFSET`) and embeds BOTH relations via
`leftJoinAndSelect`, replacing the eager-relation DISTINCT-ids probe +
IN-batch pair — was BUILT, measured against the current shape on the SAME
inflated corpus (new scratch DB, full 38-migration chain from empty, seed +
300 deterministic md5-derived assignments / 600 items, `ANALYZE` before the
plans), and ADOPTED. Method: the session-171 counter rig in-process (arm A
called the real compiled `findForDriver`, arm B the candidate) for exact
statement counts + SQL texts, `EXPLAIN (ANALYZE, BUFFERS)` with the real page
ids bound for buffers, and a two-boot route-level leg (log_statement marker
windows + full-body capture on :4121 before, :4122 after the rebuild).

| Arm (limit=50) | A (old `find`) stmts | B (single-join) stmts | A root shared hits | B root shared hits |
| --- | --- | --- | --- | --- |
| default page (20) | 3 | 2 | — (see portal) | — |
| portal `page=1` | 3 | 2 | 204 + 18 + 7 = 229 | 23 + 7 = 30 |
| `status=preparing` | 3 | 2 | 20 + 18 + 7 = 45 | 28 + 7 = 35 |
| `page=2` non-empty | 3 | 2 | same shape | same shape |
| empty page | 2 | 2 | (probe + count) | (same fetch answers 0 rows + count) |

Route windows reproduced the in-process counts exactly (old boot 3/3/3/2 =
session 215's audit lineage re-confirmed; new boot 2/2/2/2), and the identity
gate (route total == scratch count, 302) passed on both boots. Execution
times at this corpus are sub-millisecond for both shapes (portal arm:
~1.06 ms A vs ~0.81 ms B summed); the buffer numbers are from a FRESH-ANALYZEd
scratch DB — the planner here seq-scans the few-block tables where session
215's stats-less DB chose indexes, so the honest comparison is
same-DB-same-stats A-vs-B, not this table against 215's.

**Equivalence proof (session-146 doctrine):** the arm envelopes were compared
at BOTH layers and match completely. In-process: `JSON.stringify` of the full
entity envelopes was byte-identical on ALL FIVE arms — same row ids in the
same raw order, same items arrays in raw order, same Date instances, same
constructor classes (`Order`/`OrderItem`), same key sets including the
embedded `restaurant`. Over the wire: the four route bodies captured pre- and
post-adoption on the same DB are BYTE-IDENTICAL (portal 90,995 B, status
90,873 B, page2 90,635 B, empty 45 B). The outer ORDER BY gained an EXPLICIT
`id` tiebreaker — the old probe already sorted `createdAt DESC, id`
internally (session 215's logged shapes), so page stability semantics are
unchanged, not newly won.

**Adopted + machine-pinned:** `findForDriver` now emits the single-join shape
(doc comment carries the numbers). `inbox-statement-floor.http.spec.ts`
driver arms re-pinned: non-empty page EXACTLY 2 with the INNER JOIN + BOTH
relation LEFT JOINs + inline LIMIT present and a DISTINCT BAN (resurrecting
the old pair breaks the count, the DISTINCT ban, and the INNER JOIN presence
simultaneously), empty page EXACTLY 2 on the new shape. The unit fake in
`driver-orders.service.spec.ts` BANS `repo.find` loudly (session-144
doctrine) and pins the subquery carrier: alias/condition/params/limit/offset,
the two explicit embeds, the order pair, and the join-free count. RED
control: reviving the old `find` body turned exactly those three driver tests
red, every owner/kitchen/control arm stayed green, revert re-verified green.
Steady state: the 10 s driver portal poll drops 18 -> 12 statements per
minute per open portal — still the cheapest of the three portal loops.

Still open after this adoption: the composite `(driverId, createdAt)` index
remains the recorded zero-code lever if a driver's lifetime assignment
history reaches the thousands (the page subquery still top-N sorts); the
`findMine` / owner-inbox pair was NOT touched (their responses embed
differently-shaped counts and session 214/144 pins stand).

## Customer history read + window-ordering fix — January 2, 2027 (session 265, Phase 40 #4)

The `findMine` sibling of the session-259 driver-feed item, measured with the
same rig (new scratch DB, full migration chain from empty, seed + 300
deterministic md5-derived orders / 600 items for the demo customer, `ANALYZE`
before the plans) and ending in TWO changes, not one: the ADOPTION of the
single-join shape and the FIX of a latent window bug that the session-259
shape itself carried.

**THE WINDOW BUG (found live, in the shipped driver feed).** The session-259
bounded id subquery `SELECT o2.id FROM orders o2 WHERE <scope> LIMIT n OFFSET m`
had NO internal ORDER BY, so its LIMIT selected rows in PHYSICAL scan order,
not time order. A Postgres UPDATE relocates the new tuple version to the table
tail (MVCC), so any row whose tuple moved can simply VANISH from page 1 once
the driver has more assignments than one page. Live proof on this 300-order
corpus: after ONE UPDATE on `ab0005`, the shipped `findForDriver` page-1 window
(50) omitted `ab0005` while the time-ordered ground-truth window contained it
(1/50 evicted; the old repo-`find` shape never had this - its DISTINCT-ids
probe ordered the window internally, `createdAt DESC, id ASC`). Session 259's
byte-identity proof could not surface it: its inflation INSERTed in
createdAt-desc order, so physical order == time order by construction.
`findForDriver` now carries `ORDER BY o2."createdAt" DESC, o2."id" ASC`
INSIDE the subquery and the outer pair was unified to the same key sequence
(was `id DESC`, contradicting the window's own `id ASC` on ties).

**The A/B (limit-50/20 windows, real compiled services from dist snapshots,
one process per arm over the same ANALYZEd DB):**

| Arm (limit 20 unless noted) | A (old `find` pair) stmts | B (windowed single-join) stmts | A root shared hits | B root shared hits |
| --- | --- | --- | --- | --- |
| default page | 3 | 2 | 139+23+15 = 177 | 103+15 = 118 |
| `status=completed` | 3 | 2 | 22+23+15 = 60 | 109+15 = 124 |
| `range from+to` | 3 | 2 | 135+23+15 = 173 | 101+15 = 116 |
| `page=2&limit=10` | 3 | 2 | 139+23+15 = 177 | 63+15 = 78 |
| empty page | 2 | 2 | 22+15 = 37 | 15+15 = 30 |

Route-level marker windows (log_statement='all', run-unique labels, identity
gate route total == scratch 304 on BOTH boots) reproduced the in-process
counts exactly: HEAD boot 3/3/3/3/3/2, adopted boot 2/2/2/2/2/2. Summed
execution stayed below 0.7 ms on every arm in both shapes (portal arm ~0.52 ms
A vs ~0.36 ms B) - the win here is the removed ROUND TRIP (one fewer
statement per non-empty page) plus the correctness fix, not raw SQL time at
300 rows. Honest caveat: the `status` arm's buffers measured HIGHER on B at
this corpus (60 vs 124) - the eager batch hash-scans the tiny few-page
`order_items` table, while B loops the per-parent index scan; at 15k-item
scale the old probe+batch pair is the session-144 class that grows with the
TABLE, B grows with the PAGE (the page2 arm already flips to 177 vs 78).

**Equivalence proof.** Envelopes compared at both layers. In-process
(JSON.stringify of full entity envelopes, HEAD dist vs adopted dist, same DB):
parent SET + `total` identical on ALL six arms; the parent ORDER diverges only
at the deliberate tie pair (`createdAt DESC, id ASC` now decides what the old
batch left to physical order - the old shape's own probe had already
committed to that rule); per-parent `items` ARRAYS carry the same SETS
(0 mismatches across all arms, keyed by code) - their sequence was never
ordered by either statement (the batch had no items key, the window join
sorts by parent keys only) and quicksort ties reordered it plan-dependently.
Route bodies: same byte LENGTHS on every arm (36600/36432/36320/36599/18203/45
A == B), md5 differing ONLY through those two documented classes; the
tie-free, no-UPDATE arms are byte-identical (empty page md5-identical, head
rerun stable across boots). The adopted history now hydrates through the
SAME join pair the receipt detail has shipped since session 169.

**Adopted + machine-pinned:** `findMine` doc block carries the numbers.
`inbox-statement-floor.http.spec.ts` gains FOUR customer-history arms (real
`GET /orders/my` HTTP + real DataSource): non-empty EXACTLY 2 with
INNER JOIN + window `ORDER BY ... LIMIT` INSIDE the subquery (new regex pin)
+ BOTH relation LEFT JOINs + inline LIMIT + DISTINCT ban + probe/batch
residue ban; date-range EXACTLY 2 with the bound on BOTH halves
(`"o2"."createdAt" >=` window, `"o"."createdAt" >=` count); status EXACTLY 2;
empty EXACTLY 2. The SAME window-ORDER regex was added to both driver arms
(the regression guard for the eviction fix), the customer fixtures ride a
SECOND restaurant so every pre-existing owner/kitchen floor keeps its exact
counts, and the tie pair is pinned through the wire (three save-transaction
twins page by id ASC, the moved row survives the window). Unit fakes:
`orders.service.spec.ts` findMine block rewritten to the windowed shape
(window params carrier + ORDER-before-bound pin + display==window pair + a
dedicated id-ASC tie test + symmetric count decomposition), `repo.find`
asserted NEVER called; `driver-orders.service.spec.ts` fake records the
subquery order pair and pins `['o2.createdAt DESC','o2.id ASC']` + outer
pair unified to ASC. RED controls: reverting `findMine` to `find` breaks the
statement-count, DISTINCT-ban and INNER JOIN pins; dropping the inner ORDER BY
breaks the window regex on six arms.

Steady state: the customer history page costs 2 statements per page instead
of 3 (was already the cheapest of the three list surfaces; the driver poll
stays at 2 but now pages CORRECTLY past one page), and both feeds share one
window contract: ORDER before bound, display mirrors the window.

## Fixture-timing trend into the nightly sentinel — January 2, 2027 (session 266, Phase 40 #5)

The e2e fixture-timing gate (session 106) has merged a run-over-run
`e2e/fixture-timing-history.jsonl` (~20 runs, session 110) but NOTHING
morning-facing ever read it: a creeping leg burned a CI slot and went
silent. `ops/fixture-timing-trend.mjs` is the new reader — the alert-scan's
FIFTH side-read (spawn-probe contract identical to slow-statements/disk-
usage), and `fixture_creep` joins `nightly_stale` as a scan-only rule that
never lives in the API's rule engine.

**Fire model (deliberate, each shape node:test-pinned — 15 arms, ops
selftests CI line 192 -> 207 under `env -i`):**

- Authority is the NEWEST DATED record only: a leg past its ceiling there
  merges `fixture_creep` + exit 1. Older violations ride
  violationRuns/streakRuns and the top-5 table — the page SELF-CLEARS on
  the next clean suite run, it cannot haunt for 20 runs.
- Ceilings are the gate's OWN knobs (`FIXTURE_TIMING_CEILING_MS` 15000 /
  `FIXTURE_TIMING_WAIT_CEILING_MS` 90000, `.limiter-wait` suffix selects
  the class) so writer and reader can never disagree; garbage/zero/negative
  falls back to the defaults (a typo cannot silence a pager).
- Staleness NEVER pages here — local suite cadence has legitimate gaps
  (Sunday rest day, targeted runs), so `ageHours` is a disclosed column.
- PATH SEMANTICS mirror the session-245 nightly read: explicit
  `ALERT_FIXTURE_HISTORY` missing/empty/sentinel-only IS a dead gate
  (pages); the silent repo default `e2e/fixture-timing-history.jsonl`
  absent is `unavailable` and never pages. FETCH-* sentinels (valid, no
  `at`) count as records but can never be the newest; torn lines are
  skipped and counted, never hidden behind.

**Live numbers (this host, real history, 21 runs merged):** status ok,
violationRuns 0, trailing streak 0; top-5 = `seo.noindex.restartApi` 2936ms
(20% of 15000), `restart-api` 2900ms (19%), `eta-complete-order-1` 1297ms
(9%), `eta-complete-order-2` 1248ms (8%), `claim-stranger-register` 936ms
(6%) — every leg comfortably under the ceiling, age 6.3h at probe time.
The full stack was then run live against the dev API three ways: clean
default (fixtureTrend rides ok, NO fixture_creep among the firing rules),
configured history with a 16000ms newest-run leg (`fixture_creep` merged,
stderr FIXTURE CREEP note quotes `slowLeg 16000ms = 107% of 15000ms`), and
configured-ghost (pages with the dead-gate note). Jest side: 11 arms
(`alert-scan.spec.ts` 64 -> 75; the spawn contract maps report JSON to slim
verdicts end-to-end, and the merge block keeps the escalation contract:
never degrades a fire, never double-merges, zero extra HTTP — the
three-request healthy-poll pins stand).

## Query-plan findings and tuning decisions (November 4 baseline, historical)

`EXPLAIN (ANALYZE, BUFFERS)` on the same seed showed:

- Restaurant detail used the UUID primary-key index and executed in 0.056 ms.
- The default list and cuisine source scanned six restaurant rows and sorted in
  memory (27 KiB and 26 KiB respectively); execution stayed below 0.1 ms.
- Substring search used a sequential scan because `LOWER(name) LIKE '%term%'`
  and `LOWER(cuisine) LIKE '%term%'` cannot use the current btree indexes.

No database or pool setting was changed: the measured workload had ample
latency headroom, and tuning against six rows would overfit the seed rather than
improve a demonstrated bottleneck.

Recommended next steps when realistic cardinality or production telemetry is
available:

1. Run this same profile from a separate load generator through the real TLS
   ingress and compare against this baseline.
2. Populate production-shaped restaurant/menu volumes before changing indexes.
   (DONE as of session 79: the list-path audit above ran against an inflated
   9k-restaurant DB, and its index decisions reference these numbers.)
3. Implement the existing `pg_trgm` fuzzy-search roadmap item, then add a
   GIN/GiST plan assertion for the substring path.
   (DONE: session 69 shipped `/api/search` + the GIN indexes; session 79 made
   the storefront `search=` filter bitmap-scan on them, with plans above.)
4. Replace the cuisines endpoint's full-row fetch plus in-process de-duplication
   with a database `SELECT DISTINCT cuisine` query if restaurant cardinality
   makes that allocation visible.
   (DONE: session 79 — see the audit above.)
5. Add authenticated read and write scenarios only with isolated test accounts
   and a disposable database; do not mix destructive traffic into this public
   browse baseline.
   (DONE: session 82 — `ops/load-test-auth.js`, signup → browse → order → MOCK
   pay on an isolated instance + scratch DB, baseline above.)
6. Re-run the public browse k6 profile now that the three read routes are
   ETag-cached (session 103) — expect statements-per-request to collapse and
   p95 to move; record it as a NEW baseline (never restated against the
   November 4 numbers), optionally with an `If-None-Match` replay profile to
   measure the 304 path directly.
   (DONE: session 104 — re-baseline above; p95 5.07 → 2.52 ms at TTL=15,
   stmt/req 2.000 → 0.262, and the shipped `ops/load-test-conditional.js`
   replay profile measures the 304 path head-on at 0.003 stmt/req.)
7. Cover the FLEET RATIOS between the all-capture browse and the
   all-revalidation arms — real traffic interleaves misses,
   revalidations and unconditional hits on one store.
   (DONE: session 128 — shipped `ops/load-test-mixed.js` cycles
   capture : revalidate : recycle 1:1:1 on unique `/search?q=` keys;
   measured stmt/req 0.667 = miss fraction x statements-per-miss to
   the last statement.)
