# ROADMAP — evergreen backlog

> Rules: work top-down, one item per session, mark done by checking `- [x]`.
> 🔒 = depends on earlier items. When every box is checked, expand a new phase
> from the Evergreen loops in docs/WORKFLOW.md. **The backlog never empties.**

## Phase 0 — Foundation (day 1) ✅ done in initial commits

## Phase 1 — Core ordering, hardened ✅ complete 2026-10-21
- [x] API: replace `synchronize: true` with TypeORM migrations (baseline migration from current schema)
- [x] API: owner role on restaurants (`ownerId`), restaurants CRUD for owners (create/update own restaurant)
- [x] API: menu item CRUD for owners (add/edit/available toggle) + validation tests
- [x] API: auth refresh tokens + `PATCH /users/me` profile update (jest coverage for all auth paths)
- [x] API: orders — filter by status, pagination on `/orders/my`, order cancellation by customer
- [x] API: error-format middleware (consistent `{ error: { code, message, details } }`) + tests
- [x] Web: login & register pages wired to auth API, token stored, header shows user
- [x] Web: order-history page (`/orders/my`) with status badges, pulls live
- [x] Web: checkout — show real delivery fee + min-order warning from restaurant before submit
- [x] Web: cart persistence across restaurant switches (confirm-modal UX)

## Phase 2 — Restaurant portal ✅ complete 2026-10-22
- [x] Portal: owner dashboard route (`/dashboard`) — orders inbox by status
- [x] Portal: owner can accept (pending→confirmed), start, deliver, complete, cancel
- [x] Portal: menu management UI (CRUD against owner endpoints)
- [x] Portal: live order updates via polling every 10s (NEW badges, pause/resume, visibility catch-up)
- [x] Portal: live order updates via SSE (server push replacing the 10s poll)
- [x] API: `/restaurants/:id/orders` scoped to owner with JWT role guard

## Phase 3 — Customer experience
- [x] Dish search within restaurant page + category anchors
- [x] Favorites (heart on dishes, `/users/me/favorites` API)
- [x] Order tracking timeline UI (status steps with timestamps on order entity)
- [x] Reviews: customers rate completed orders; restaurant rating recomputed server-side
- [x] Promo codes & discount engine (server-side validation, order integration)
- [x] Delivery addresses book (multiple saved addresses, pick at checkout)

## Phase 4 — Ops & quality ✅ complete 2026-10-28

- [x] GitHub Actions CI: build + test both apps per push
- [x] GitHub Actions CD workflow stub (build images, push to registry)
- [x] API: structured logging (pino) + request-id middleware
- [x] API: rate limiting on auth + order endpoints
- [x] Swagger/OpenAPI docs auto-generated at `/api/docs`
- [x] Swagger response schemas: typed `@ApiOkResponse`/`@ApiError` models for all 41 operations (2026-10-24, both sides done)
- [x] E2E smoke suite (Playwright: browse → cart → checkout → order page) (2026-10-26, `e2e/`, 4 tests, green x2 cold)
- [x] CI: run the e2e suite in GitHub Actions (registry-rewrite e2e lockfile first, then Playwright job with browser download + services) (2026-10-26, `e2e` job; local cold-path 4/4 green)
- [x] Auth: login bad credentials should answer 401 UNAUTHORIZED (today `AuthService.login` throws 409 CONFLICT and its jest tests pin it — change code+tests+docs in one go; web client is status-agnostic except reviews' 409) (2026-10-26, session 31)
- [x] DB indexes migration (slug, restaurantId, status, createdAt) + EXPLAIN check (2026-10-26, session 32; slug already covered by its UNIQUE index)
- [x] Backups: pg_dump scheduled script + restore doc (2026-10-26, session 33; `ops/backup-db.sh` + `ops/restore-db.sh` + `ops/systemd/` timer + `docs/BACKUP.md`, full restore drill green)
- [x] API: reject malformed uuid route params with 400 via `UuidParam` (ParseUUIDPipe) on all 22 uuid params; service-layer guards kept for direct calls (2026-10-27, session 34; 42-case HTTP spec + live smoke, menu 500→400)
- [x] API: repair the sanitizer-corrupted fallback `DATABASE_URL` defaults — `src/database/data-source.ts` + `src/app.module.ts` carry a committed literal `***` as the dev password (discovered 2026-10-28 session 40 via codepoint readback; display had always shown it masked, so it survived review). Dead code in practice (`.env`/compose/CI always provide the URL) but a loud trap when unset. Fix WITHOUT typing the secret into a tool call: a python step that reads the real value from the untracked `.env` at write time and rewrites the two fallbacks; verify by booting the API with DATABASE_URL temporarily unset. (2026-10-28, session 41; rewrote both fallbacks from `.env` via python, sha256-verified vs the real URL, fallback boot green with DATABASE_URL unset + no `.env` in cwd; regression guard spec `committed-credentials.spec.ts` fails CI on any masked credential literal in `src/`)

## Phase 5 — Scale-out ideas (seed list, expand freely)
- [x] Realtime order feed with WebSocket gateway (Socket.IO) (2026-10-27, session 36; `RealtimeGateway` on /orders namespace, JWT handshake auth, restaurant+user rooms off the shared SSE bus; 9-case socket integration spec + live smoke. Follow-up below: web-side consumer)
- [x] Web: dashboard/order-tracking consume the WS feed (SSE stays the fallback) (2026-10-27, session 37; `useOrderFeed` hook + transport ladder WS→SSE→poll, tracking page got its first live path; stale-debounce-closure bug found+fixed; 3 new e2e specs incl. WS-sabotage SSE-fallback test, suite 7/7 green x2)
- [ ] Payment abstraction (mock gateway → Stripe/Xendit adapters behind one interface)
  - [x] API core: `PaymentGateway` interface + `MockPaymentGateway` behind DI (PAYMENT_PROVIDER, boot fail-fast) + `payments` entity/migration + `POST /payments`, `POST /payments/:id/capture`, `GET /orders/:orderId/payments` + `payments` rate bucket + 46 new specs; live smokes incl. fail-mode and cancelled-order branches (2026-10-27, session 38)
  - [ ] 🔒 Stripe adapter implementing `PaymentGateway` (+ webhook verification endpoint, clientSecret-driven confirm) — needs API keys; keep mock as CI/dev default
  - [ ] 🔒 Xendit adapter (same interface + registry entry) — needs API keys
  - [x] Refund flow: `refunded` status + gateway `refundIntent` + ADMIN route + partial amounts — API: `PaymentRefundGateway` optional add-on + `supportsRefunds()` probe (mock implements it, independent `MOCK_REFUND_GATEWAY_MODE=fail` knob) + `refundedCents`/`refundedAt` + `refunded` status (migration w/ CHECK) + `POST /payments/:id/refund` ADMIN route w/ CAS on `refundedCents` (partial accumulates, full → terminal; capture refuses refunded rows; repay-after-refund opens a NEW attempt) + 36 new tests (524→560) + live smoke 28/28 incl. declined-refund branch (2026-10-28, session 39)
    - [x] Refund audit trail: per-refund rows (provider refund refs + amounts + acting admin) instead of a single accumulated `refundedCents` — `payment_refunds` append-only ledger (migration + CHECK + composite index; `refundedAfterCents` running balance; acting admin id FK SET NULL + JWT email snapshot) written in the SAME transaction as the CAS balance update + `GET /payments/:id/refunds` ADMIN route + mock refs made collision-free (`mock_re_<pid>_<remaining>_<cents>` — equal partials now get distinct provider ids) + 13 new specs (560→573) + live smoke 35/35 incl. equal-partial and DB constraint probes (2026-10-28, session 40)
  - [x] Order-machine gate: owner confirm requires a succeeded payment (API flag + spec/live-smoke 2026-10-28 session 42; enable-by-default decision shipped 2026-10-29 session 44 — see sub-items)
    - [x] API: `ORDER_CONFIRM_REQUIRES_PAYMENT` flag (default off, fail-open) gating EVERY path into `confirmed` (owner portal `setStatusForRestaurant` + ADMIN `updateStatus`) on a `succeeded` payments row → 402 `PAYMENT_REQUIRED`; existence probe on the `payments` repo (no cross-module service coupling, no status write from the payment side); 22 new specs (576→598) + live smoke 12/12 with flag ON (gated confirm, pay+capture→confirm, admin-backdoor gated, cancel/flow untouched) + flag-OFF regression 200 unpaid (2026-10-28, session 42)
    - [x] Enable-by-default decision: `ORDER_CONFIRM_REQUIRES_PAYMENT` flipped to default-ON — unset/garbage keeps the gate on, only the explicit opt-out `0/false/no/off` takes it out (inverted failure mode: a typo'd opt-out must not silently disable a money-integrity gate); live-feed e2e fixture now pays (intent→capture) before the owner confirm so the suite exercises the shipped default (CI included); gate spec re-pinned (598→604) + live smoke 19/19 default-on & 6/6 opt-out + full e2e 9/9 green x2 on fresh seed (2026-10-29, session 44)
  - [x] Web: pay button on `/checkout` + `/orders/[id]` (consume intent/capture endpoints; receipt shows payment status) (2026-10-29, session 43; `PaymentPanel` + `PayButton` on the receipt page — intent→capture ladder, paid state server-derived via `GET /orders/:id/payments`, `?pay=1` checkout handoff for signed-in, sign-in hint for guests; e2e `pay-order.spec.ts` 2 tests, suite 9/9 green x2)
- [x] Notifications: email confirmations (nodemailer) then push (web-push) (2026-10-31, session 49; API delivery + browser opt-in complete)
  - [x] Email: `MailService` (nodemailer, SMTP_HOST-gated) + `OrderNotificationsService` (order-placed + status-step emails for authenticated users; guest orders silently skip — no contactEmail on Order entity yet) + 20 specs (2026-10-29, session 45)
  - [x] Push API foundation: `PushService` (VAPID-gated web-push adapter), multi-device `push_subscriptions` table, JWT-scoped subscribe/unsubscribe routes, stale-endpoint cleanup, and order-created/status fan-out from the shared event bus (2026-10-31, session 48)
  - [x] Web: service worker + signed-in notification opt-in/out control (permission only after user gesture) (2026-10-31, session 49; logout detaches the browser endpoint)
- [x] Multi-city rollout config (cities as entities, restaurant scoping by city) (2026-10-31, session 50; city registry + migration/backfill + public API + owner writes + slug/name filtering)
- [x] i18n: English + Indonesian locale on storefront (next-intl) (2026-10-31, session 51; cookie-persisted EN/ID switch, localized home + restaurant/menu surfaces, metadata/header/footer, Playwright persistence coverage)
- [x] Dark mode (2026-11-02, session 52; server-rendered cookie preference, accessible localized toggle, full storefront palette + Playwright persistence coverage)
- [x] Admin panel (users, restaurants, orders oversight) (2026-11-02, session 53; ADMIN-only read-only overview API + web tables, safe-user mapping, aggregate/status counts, seeded admin fixture, 14-test E2E suite)
- [x] Analytics dashboard for owners (revenue, peak hours — SQL aggregates) (2026-11-02, session 54; OWNER/ADMIN-scoped completed-order aggregates, 24 UTC demand buckets, `/dashboard/analytics`, 15-test E2E suite)
- [x] Image upload for menu items (S3-compatible, presigned PUT) (2026-11-03, session 55; owner-scoped 5-minute presigns, 5 MiB MIME validation, direct browser PUT + menu PATCH, 15-test E2E suite)
- [x] Kitchen display system view (tablet-friendly prep board) (2026-11-03, session 56; live three-lane owner board, oldest-first cards, touch status actions, 15-test E2E suite)
- [x] Driver/courier role + assignment flow (2026-11-04, session 58; API foundation + live driver portal complete)
  - [x] API foundation: DRIVER role + nullable indexed order assignment (FK SET NULL), owner/admin assign/unassign endpoint, exact-driver inbox/status routes, migration/OpenAPI/seed/tests (2026-11-03, session 57)
  - [x] Web: driver portal + live assignment/status feed (2026-11-04, session 58; `/driver`, exact-role nav/access states, WS driver rooms with previous+next assignment wake-ups, polling fallback, 16-test E2E suite)
- [x] Scheduled cron: auto-cancel stale pending orders (2026-10-27, session 35; shared `stale-order-sweep` + ADMIN HTTP route + `ops/cancel-stale.sh` systemd/cron runner, STALE_ORDER_MINUTES/BATCH env, DRY_RUN; 469 tests green + live smoke)
- [x] PWA: installable storefront + offline cart (2026-11-04, session 59; manifest/icons + shared push/cache worker, offline app shell and editable persisted cart, 17-test E2E suite)
- [x] A/B-friendly feature flags table + helper (2026-11-04, session 60; DB-backed boolean flags with deterministic percentage cohorts)
- [x] Load testing script (k6) + tuning report in docs/ (2026-11-04, session 61; read-only public browse profile, 25-VU baseline: 15,027 requests, 0 failures, p95 4.06 ms)
- [x] SEO: metadata per restaurant page, sitemap.xml, robots.txt (2026-11-05, session 62; canonical/OG/Twitter metadata, dynamic restaurant sitemap, private-route crawl exclusions, 18-test E2E suite)
- [x] GDPR-ish data export & account deletion endpoints (2026-11-05, session 63; allowlisted full-account export + transactional password-confirmed deletion, retained-history anonymization, operational guards, Swagger/tests/live smoke)
- [x] Audit log table for status changes (2026-11-06, session 64; append-only `order_status_audits` with from/to/source + actor userId/role/email snapshot, wired into owner/driver/admin/customer/both stale-sweep paths, CHECK-constrained + indexed migration, live smoke: 7 rows across all 5 sources, rejected edges silent)
- [x] Menu item options/variants (size, spice level, extras) — cart line options (complete 2026-11-06, session 66)
  - [x] API: option groups/choices entities + migration, owner CRUD routes under `/menu/items/:id/options`, public menu read embeds `optionGroups`, order lines accept `optionChoiceIds` with server-side validation + integer-cents delta folding + jsonb receipt snapshot (2026-11-06, session 65; 68 suites/782 tests, live smoke 40/40 incl. cascade, snapshot immutability, 403/404/400 branches)
  - [x] Web: cart line option picker (render groups from menu read, enforce min/max in UI, send `optionChoiceIds`, show receipt on order history) (2026-11-06, session 66; `GET /restaurants/:id` embeds the same `optionGroups` as the menu route, cart lines keyed by dish+selection with lineKey, radio/multi chips with cap enforcement + live unit-price, grouped receipt rows on cart/checkout/receipt/history; 68 suites/785 tests, live smoke 22/22, e2e 20/20 green x2 incl. new `menu-options.spec.ts`)
- [x] Coupons expiry + usage caps (2026-11-06, session 67; redemption window + ledger-backed caps — `startsAt`/`expiresAt` + `maxTotalUsages`/`maxPerUser` on the code, append-only `promo_usages` table (unique per order, cents snapshot, guest/erasure-safe userId), enforced in `evaluate()` for BOTH preview and order create (4 new reasons incl. expired/total/per-user cap; guests skip per-user only), `POST /promos/validate` now reads the optional bearer identity, ADMIN CRUD + ledger read at `/admin/promos*`, seed demo codes for every gate + honest ledger for seeded promo orders, migration 19th; 69 suites/823 tests, live smoke 54/54, e2e 20/20 green x2)
- [x] Restaurant open hours (day-of-week schedule entity) + auto isOpen (2026-11-07, session 68; `restaurant_hours` weekly windows w/ midnight wrap + IANA `timeZone`, batched `hours`/`isOpenNow` embed on storefront reads, owner PUT-semantics `PATCH /restaurants/:id/hours`, legacy manual `isOpen` stays the no-schedule fallback; 71 suites/851 tests, 47/47 live smoke, e2e 22/22)
- [x] Search: fuzzy name/description match with pg_trgm (2026-11-07, session 69; public `GET /api/search` — trigram `%` + word-containment `<%` + escaped-ILIKE over restaurant name/description/cuisine and AVAILABLE dish name/description, server-relevance-ranked, 4 GIN `gin_trgm_ops` indexes + trusted-extension migration, hits embed the shared `hours`/`isOpenNow`; +6 missing menu-options ops registered into the OpenAPI contract; 73 suites/870 tests, live smoke 41/41 incl. typo-vs-substring contrast and EXPLAIN index proofs)
- [x] Map view of restaurants (Leaflet) (2026-11-09, session 70; `restaurants.latitude/longitude` migration with range CHECKs + must-travel-together partner guard on owner create/update (both-null clears) + seed pins (Bowl House deliberately off-map) + public storefront `/map` — client-only Leaflet chunk, `CircleMarker` pins colored by server-derived `isOpenNow`, popups + accessible pinned-list mirror, EN/ID, header nav + sitemap entry; 74 suites/883 tests, live smoke 39/39, e2e 24/24 green ×2)
- [x] Unit-of-work: wrap order create in a transaction + stock guard (2026-11-09, session 71; single `manager.transaction` now owns stock decrement → order+items → promo ledger (a rejected/failed order writes NOTHING); `menu_items.stock` nullable int + CHECK migration (NULL = unlimited, every seeded row stays NULL); guard = conditional `UPDATE ... WHERE stock >= requested RETURNING stock` with duplicate-line aggregation, sorted lock order, 409 `INSUFFICIENT_STOCK`; `recordUsage` locks the promo row FOR UPDATE + re-checks caps inside the tx — the session-67 "last redemption" race is CLOSED (live-proven: 2 true-concurrent cap-1 orders → one 201 + one 400, exactly one ledger row); owner DTO three-way stock patch (number/null-clear/absent); `em.query` UPDATE-RETURNING `[rows,rowCount]` tuple trap caught+fixed+mocked; 75 suites/900 tests, live smoke 49/49, e2e 24/24)
  - [x] Restock repair pass — cancelled orders whose snapshot is non-NULL but `stockRestockedAt` stayed NULL (crash window between the status commit and the restock commit) must get their units back; today only the marker makes such rows identifiable (session 72 DEVLOG "Left for next sessions") (2026-11-10, session 73; shared DI-free `runRestockRepair` selects exactly cancelled + non-empty-array snapshot + marker NULL + older than `RESTOCK_REPAIR_GRACE_MINUTES` (default 10, so a healthy in-flight cancel is never raced), oldest-first bounded batch (500, `capped` flag), and hands each orphan to the SAME marker-CAS primitive — repairs idempotent, TRUE-concurrent double-repair live-proven to move units exactly once; junk-entry snapshots honestly resurface until operator-fixed; ADMIN `POST /orders/ops/restock-repair` + `restock-repair` cron script + `ops/restock-repair.sh` + systemd timer examples, dryRun script-only (HTTP strips it, pinned); no migration; 79 suites/948 tests, live smoke 58/58, e2e 24/24; also repaired a session-35-era `***`-masked test secret committed in `cancel-stale.admin.spec.ts`)
  - [x] Stock restock on cancel — owner/admin/customer cancels and the stale-sweep must return reserved units (ledger is decrement-only today) (2026-11-09, session 72; `orders.stockDecrements` jsonb snapshot frozen inside the create transaction — restock returns exactly what was ACTUALLY taken, NULL = nothing, so late stock-on can't be inflated — + `stockRestockedAt` CAS marker flipping inside one shared DI-free transaction per dish (`stock + units WHERE stock IS NOT NULL`, sorted-id lock order); wired into ALL four cancel paths incl. the standalone `cancel-stale` cron script; CHECK-constrained migration 24th; 76 suites/916 tests, live smoke 63/63 with TRUE-concurrent double-cancel proving exactly-once, e2e 24/24)
  - [x] Web: storefront "only N left" badge + dashboard stock editor (API + DTOs are ready) (2026-11-11, session 74; StockBadge pill (<=5 amber "Only N left" / 0 red "Sold out" + disabled Add) on MenuBrowser, favorites mirror `FavoriteDish.stock`, dashboard inline stock line + MenuItemForm "Limit sellable units" tracker mirroring three-way PATCH (number sets, uncheck clears to null, omitted untouched), EN/ID; 79 suites/949 tests, live smoke 16/16 incl. sold-out 409 writes-nothing, e2e 26/26)
- [x] CI matrix: postgres 15/16 compatibility (2026-11-11, session 75; db-bootstrap now a 15/16 service-container matrix — full chain proven green locally on PG15.19 incl. a 9/9 API runtime probe — and the schema-drift gate was found vacuously green (timestamp-prefixed filename vs '^DriftCheck' anchor + permanent 31-statement introspection-noise diff, byte-identical on both majors) and rewritten to filter the three known noise classes and fail on anything else, live-proven with an injected-drift negative test)

## Phase 6 — Hardening & polish ✅ complete 2026-11-12 (opened 2026-10-28, Phase 4 closed; from the Ops/UX evergreen loops)
- [x] API: boot-time config validation (env.schema via class-validator; fail fast on missing JWT_SECRET/DATABASE_URL instead of silent dev fallbacks) (2026-10-29, session 46)
- [x] API: supertest-based integration specs for the payments + refunds routes (today covered by service-unit specs + live smoke only) (2026-10-30, session 47; 19-case HTTP spec for RestaurantOrdersController incl. the 402 payment-gate envelope)
- [x] API: `GET /orders/:id` ownership fix — guests must prove contact-email match, not just know the uuid (id enumeration risk) (2026-11-11, session 76; `orders.contactEmail` proof column + shared trim/lowercase normalizer; `findOneForViewer` ladder ADMIN-bearer → owner-bearer → exact proof presenter, every denial the SAME 404 as an unknown id (no existence oracle); route moved to OptionalJwtAuthGuard + `?contactEmail=`; checkout collects the email (account-prefilled when signed in), redirect/history/dashboard/admin links carry the proof; new OrderVerify island auto-unlocks bare links via the bearer rung or a typed email; GDPR export/erasure parity; seeded proof emails; 80 suites/960 tests, live smoke 30/30 on a 25-migration from-empty DB, e2e 28/28 green ×2 incl. 2 new order-access specs)
- [x] Web: storefront empty/loading/error states audit (no-results search, dead restaurant links, offline API banner) (2026-11-11, session 77; dead-link/offline split — `isApiDown` + localized `ApiOffline` card + metadata no longer noindexes transient outages; home no-results names its filters with a clear-filters CTA EN/ID; favorites shows its load failure + retry instead of lying "Nothing saved"; audit verdict: ZERO route-level loading boundaries — proven to soft-404 `notFound()` statuses and duplicate boundary DOM; live SSR curl smoke 14/14 incl. kill-the-API branches, e2e 31/31 green ×2 with 3 new `empty-states.spec.ts` tests)
- [x] Web: accessibility pass on checkout + dashboard (labels, focus order, aria-live on order status) (2026-11-11, session 78; checkout's 5 orphan labels wired htmlFor+ids (+aria-describedby email hint, role=alert submit error); dashboard status strip made into REAL ARIA tabs (roving tabindex, Arrow/Home/End auto-activate, aria-controls→tabpanel); silent push-sync diff + owner actions mirrored into a polite sr-only live region ("FO-X is a new order…/moved from pending to confirmed"), tracking island announces orderStatus transitions incl. the final one (region stays mounted when the transport UI retires); dish dialog Tab-trap + opener focus restore (captured during render — mount effects see autoFocus's target, not the button); inbox cards/menu rows role=group named, Details links per-order labels; e2e 36/36 green ×2 with 5 new portal-a11y specs incl. getByLabel-every-field and a 429-tolerant payOrder helper)
- [x] Perf: N+1 sweep on `/restaurants` list (menuItemCount subqueries) + verify with query logger + EXPLAIN (2026-11-12, session 79; query-logger verdict: NO N+1 — constant 3 statements at any limit, hint was stale; what the logger caught instead: `search=` rewritten from un-indexable `LOWER() LIKE` to escaped-metacharacter `ILIKE` bitmap-scanning the session-69 GIN trgm indexes + new cuisine partner-index migration (26th), `city=` leftJoin→EXISTS semi-join (4th DISTINCT-ids statement eliminated), `meta/cuisines` full-table entity load → single `SELECT DISTINCT cuisine`; selective search 10 vs 374 buffers; sort-index overfitting deliberately avoided; +5 perf-contract specs (80 suites/965 tests), full migration chain green from empty, e2e 36/36, findings in docs/PERFORMANCE.md)

## Phase 7 — Metrics, mobile & remaining polish ✅ complete 2026-11-13 (opened 2026-11-12, Phase 6 closed; from the Ops / UX / Test evergreen loops)

- [x] Ops: lightweight request-metrics middleware (per-route count + duration histogram + status class, folded into the existing pino structured log) + ADMIN `GET /admin/metrics` snapshot route + specs — the alerts loop needs data before it can fire. (2026-11-12, session 80; DI-free registry keyed on the MATCHED route template — live-proven uuid collapse (2 ids → 1 `GET /api/restaurants/:id` row), unmatched-path normalization + 250-key overflow cap; cumulative 5ms–10s+Inf histogram with nearest-bound p50/p95/p99 estimates; `finish`-listener ordering decorates the pino ACCESS line with `{bucket, status_class}` — one stream, no second log; periodic `event:"request_metrics"` fold via `METRICS_LOG_INTERVAL_SEC` (default 60, `0` off, garbage→default never crash-boot); ADMIN `GET /admin/metrics` typed swagger contract; `/api/health` invisible to both; +2 suites/+29 tests (82/994), live smoke 28/28 on a 26-migration from-empty DB incl. fold-line grep, e2e 36/36)
- [x] UX: accessibility pass #2 — the forms session 78 listed as leftovers (login, register, saved-addresses, order-history filters, receipt OrderVerify + rating card): real label associations, inline `role=alert` errors, focus order + restore; e2e `getByLabel` specs mirroring the portal-a11y pattern. (2026-11-12, session 81; register: aggregated error list → inline per-field role=alert + aria-invalid/describedby + focus-first-invalid + `noValidate`; addresses: the four orphan labels → real htmlFor/id + focus into the opened form; order-history chips: bare role=tab → full APG tabs (roving tabindex, Arrow/Home/End, aria-controls tabpanel) + alert/status banners; rate card: nameless sr-only star radios → "N star(s)" names + labelled comment box + alert errors; OrderVerify hint → input description; e2e `zz-forms-a11y` 6 tests, full suite 42/42 green on fresh seed — the first run's 5 failures were all spec-side harness lessons, now pinned as comments: Next ships an always-present empty `role=alert` route-announcer div, "(optional)" spans are part of accessible names, and `check()` on clipped sr-only inputs needs the wrapping label instead)
- [x] Perf: k6 authenticated scenario (signup → browse → cart → order → pay MOCK) against isolated test accounts + a disposable database, reported as a NEW baseline in docs/PERFORMANCE.md (rec 5) — never mixed into the public browse baseline. (2026-11-12, session 82; `ops/load-test-auth.js` — 7-request iterations (auth detail browse, order 201, payment intent 201, capture 200 succeeded, receipt via bearer rung, history) with 1 signup per VU and a pure cents-exact cart planner pinned by the ops contract test; ran on a 26-migration scratch DB with boot-time relaxed rate buckets; smoke 29 iters + load 992 iters / 5,963 req / 42.4 req/s / ~7.05 order-creates/s, 0 failed requests, 8,170/8,170 checks, p95 13.7 ms; post-run DB cross-check EXACT: 992 orders all pending each with exactly one succeeded payment, 10 signup users; 82 jest suites/994 tests unchanged — no API source touched)
- [x] UX: mobile polish pass on storefront cart/checkout (tap-target sizes, sticky submit bar, no horizontal scroll at 360px) + Playwright viewport coverage. (2026-11-12, session 83; cart rows stacked (the 360px flex row left ~56px for a dish name), steppers 32→44px, `useIsCompactViewport` matchMedia hook renders the sticky cart/submit bars ONLY under 640px — CSS-hidden duplicates would poison the desktop suite's strict text locators; checkout inputs text-sm→text-base (iOS focus zoom) + autofill/inputMode attrs; sticky submit re-targets the one form via `form=`; the shared header was the real horizontal-overflow culprit on every phone page → flex-wrap; e2e `mobile-cart-checkout` 3 tests at 360×800 — pinning, tap boxes, no-zoom, guest order placed through the sticky CTA; suite 45/45 green ×2 on fresh seed)
- [x] Test: error-budget dashboard stub — traffic & error-budget cards wired to `GET /api/admin/metrics` (scope corrected from the owner analytics page: the route is ADMIN-only global telemetry) — `TrafficPanel` on `/admin`: requests / latency-p95 / 5xx / error-budget (99.5% availability SLO, 4xx-exempt) cards + top-15 route table + "Cumulative since API boot" honesty (no implied time window); metrics-only failure degrades just that section, never blanks the tables; e2e `admin-traffic` cross-checks the DOM against the payload the page itself received via waitForResponse (shape-based — boot-cumulative counts make absolutes impossible); curl smoke proved the :id row tallies 4xx, health probes + raw uuids never appear, 401 unauthenticated (2026-11-13, session 85; e2e 45→47 green ×2, API untouched)
- [x] Test: fuzz the public search/list query params (property-based over `search`/`city`/`cuisine`/`sort`/`page`/`limit`) asserting constant statement shape + 4xx-or-2xx only, no 5xx — a hostile-input regression gate for session 79's contract. (2026-11-13, session 84; seeded xorshift harness + 3 hostile corpora, unit sweeps (1800 cases) asserting presence-only predicate sets + illegal-codepoint-free bound params, HTTP sweeps over both real controllers behind the real pipe+filter (2xx/4xx only), and the two fixes it proved: delete-only `query-sanitizer` (NUL/lone-surrogate → driver 22021 → 500 class, gated in the search DTO Transform + service edge + the DTO-less restaurants list service) and `clampToIntRange` (2.5/NaN/Infinity/1e23 → bigint 22P02/overflow class, page capped 1..100k, limit 1..50); suite 86/1064 (+4/+70), live smoke 29/29 on real driver incl. driver-level reproduction of both error codes and 75-case wire sweep, 0 API-log errors)

## Phase 8 — Alerts, persistence & remaining surfaces (opened 2026-11-13, Phase 7 closed; from the Ops / Test / UX / Perf evergreen loops)

- [x] Ops: alert RULE on top of the metrics data + viewer — evaluate the snapshot against thresholds (5xx rate vs the 99.5% SLO, p95 bound creep, route-key overflow) into a named `ops/alerts` evaluator + ADMIN `GET /admin/alerts` current state + a `request_metrics`-fold line carrying the verdict; systemd/cron runner like the stale-sweep precedents. (2026-11-13, session 86; DI-free `src/ops/alerts.ts` — error_budget (strictly >0.5% over a min-50 sample floor), p95_latency (histogram estimate vs 1000ms), route_key_overflow (warning); env knobs read once at boot, garbage→default never crash, 0 legal to prove the chain; ONE engine for the ADMIN pull route (typed swagger contract + round-trip pin, OpenAPI 73→74), the compact fold verdict, and `ops/alert-scan.sh`/systemd timer with exit codes 0 healthy · 1 alerting · 2 scan-broken so a dead smoke detector never pages like a fire; 88 suites/1097 tests (+2/+33), live smoke 41/41 on a 26-migration from-empty DB across 3 boots incl. a GENUINE 500 (DROP DATABASE WITH (FORCE) under the live pool) flipping the budget rule + fold + scan exit 1 on a recovered DB, and a 260-path flood firing overflow alone)
- [x] Test: sanitizer sweep for the remaining public free-text params (session 84 leftover) — audit every route reading raw query strings (dish-search `q` on restaurant reads and any future additions) for the delete-only sanitizer gap; regression spec pinning "no controller takes an unsanitized public string to the driver". (2026-11-13, session 87; audit verdict: NO raw text param escaped — dish search lives at the guarded `/api/search`, the only remaining free-text query param (`?contactEmail=`) is compared in JS memory and never bound into SQL — but the sweep caught the numeric sibling of the 500 class: `reviews` (PUBLIC), `orders` lists ×3 and `promos usages` bound unbounded `Number(page)` math into OFFSET (live-PROVEN 500s on `?page=1e30`, pre-fix dist) — now closed-range clamped via shared `MAX_PUBLIC_PAGE`/`blankToUndefined` + `query-surface-audit.spec.ts` static gate (TS-AST discovery of every @Query site, registry + mechanical source evidence, DTO decorator completeness — a new unregistered site fails CI); 89 suites/1117 tests (+1/+20), live smoke 18/18 on a 26-migration from-empty DB, 0 driver errors in the API log)
- [x] Test: e2e coverage for GDPR export & account deletion (session 63 shipped API+smoke only) — **web surface + e2e shipped session 88**: new `/account` page (browser blob download of the allowlisted JSON, password + exact-`DELETE` double-confirmed deletion forcing sign-out, guest sign-in card, robots-disallowed); `zz-gdpr-account` 3 tests prove the real download content (leak sweep over every payload key), both rejection guards keep the account alive, the live refresh token cascade-dies, re-login 401s, and the anonymized order still renders for the owner — fresh-seed-safe (throwaway customer + own order, no absolute counts). Web build green, API jest delta 0 (89/1117), e2e 47→50 green ×2 (2026-11-13, session 88).
- [x] Ops: metrics durability — the registry is cumulative-since-boot by design, so every restart silently zeroes the error budget; persist periodic snapshots (jsonb row or file) and have `/admin/metrics` expose `sinceBoot` + windowed deltas as additive fields. (2026-11-14, session 89; `metrics_snapshots` table (jsonb payload + capturedAt + bootStartedAt, 27th migration, indexed prune+lookup) — `MetricsPersistenceService` writes full snapshots every `METRICS_SNAPSHOT_INTERVAL_SEC` (default 300, 0 off, garbage→default) and prunes past `METRICS_SNAPSHOT_RETENTION_SEC` (default 24h, 0=garbage); `GET /admin/metrics` gains additive `durability` (enabled/stored/lastCapturedAt/bootAligned/error) + `window` (EXACT subtraction of the newest SAME-BOOT row from live totals: requests, byStatus, fiveXxRatePct, avg, delta-histogram percentiles with honest nulls, top-10 route deltas); cross-boot rows are REFUSED as a baseline (restart → window null until the new boot's first row — no false error budget); store errors degrade the extras, route always 200s with the live snapshot; two live-driver bugs caught+fixed by the smoke: order-only `findOne` is rejected by this TypeORM (→ find+take:1) and the aliased DELETE clause produced 42P01 (→ raw quoted column); +2 suites/+25 tests (91/1142), live smoke 30/30 on a 27-migration from-empty DB incl. restart durability + retention prune + disabled path)
- [x] Perf: admin panel bundle trim — the `/admin` route now ships tables + charts-adjacent DOM to every admin visit; measure First Load JS for the route, code-split TrafficPanel behind the metrics fetch, and record the delta in docs/PERFORMANCE.md. (2026-11-14, session 90; `next/dynamic` + `ssr: false` on TrafficPanel — the existing `metrics != null` render gate makes the chunk fetch STRICTLY behind the metrics round-trip, so outage/401 visits download zero panel bytes; exact manifest-gz A/B: first-load 113,561 → 113,295 B (−266 gz / −2,194 raw, the table's rounding hid it), deferred chunk 5,818 raw / 1,962 gz; honest verdict recorded: SMALL trim, pure-DOM panel with no chart library, no further split warranted — the remaining 16 kB IS the tables; served-HTML probe proves the async hash absent from first payload; admin-traffic 2/2 + full e2e 50/50 green, API delta 0)
- [x] UX: kitchen display + driver portal empty/loading states pass (session 77 audited the storefront only) — first-order board, no-assignment driver inbox, offline banner parity, localized where the storefront is. (2026-11-14, session 91; the audit found two real liars — a failed driver-inbox load rendered the "No deliveries assigned" empty card over missing data, and a failed restaurant-LIST load in kitchen fell through to three "No orders in this lane" cards — both fixed by a `loadFailed{down}` area owner so empty states only render after a successful load; `authedCall` errors carry `down` (client twin of `isApiDown`); new localized `PortalOffline`/`PortalLoadFailed` cards (shared `api-offline` testid parity with the storefront); only a LOADED lane may claim quiet; all-quiet board = one ALL CLEAR banner; failing Refresh keeps the last good data + amber strip on both surfaces; `PortalStates` EN/ID namespace (state furniture only — chrome tracked as a new item below); 13 e2e testids new; 7 new `portal-states` specs (read-only route-interception, seed-safe), full suite 50→57 green ×2 consecutive)
- [x] UX: portal chrome localization — dashboard, kitchen, driver and admin page titles, gate cards, action labels and transport pills are still English-only (session 91 localized the state furniture of kitchen/driver; the chrome of all four surfaces is next). (2026-11-14, session 92; new `Portal` namespace 142 keys × EN/ID covering all four surfaces + the shared PortalTabs nav + StatusBadge; EN values byte-pinned against the untouched 57-test EN suite — dashboard announcements/action errors key-based via labelKey, kitchen/driver run a second `tc` translator beside `PortalStates`, admin detail templates interpolate numbers as strings; 4 new `portal-chrome-id` e2e tests incl. an intercepted synthetic driver card (read-only, seed-safe); the ID==EN value audit caught the one missed translation; ARCHITECTURE rule added; full e2e 57→61 green ×2, API delta 0)
- [x] UX: localization leftovers — portal document `<title>`s (client pages export no metadata), `TrafficPanel` internals + the module-scope spinner aria, `/dashboard/menu` + `/dashboard/analytics` chrome, and the still-English `/orders/my` history chrome (session 92 scoped these out of the portal chrome item on purpose). (2026-11-14, session 93; 132 new Portal keys × EN/ID across all five surfaces incl. the whole MenuItemForm dialog, six zero-DOM title-owning server layouts, shared-key reuse + `String(n)` ICU doctrine; 5 new e2e tests 61→66 green ×2 fresh-seed with every EN pin byte-identical; API delta 0; also A/B-quantified and harness-hardened a PRE-EXISTING login-redirect-vs-nav-click race in admin.spec — product fix filed below)
- [x] UX: storefront i18n sweep #2 — checkout labels/hints, cart-page chrome and the receipt surface still carry English literals outside the badge/tab reuse sessions 74–92 delivered (from the Evergreen UX loop; session 92's storefront-leftover note). (2026-11-14, session 94; 153 new keys × EN/ID — `Cart`/`Checkout`/`Order` namespaces + shared `Common` words + the offline shell page: cart page, cart-switch dialog, the whole checkout form incl. promo ladder and both submit buttons, SSR receipt (status pills, timeline, live-feed announcement, payment panel/button every state, OrderVerify, rate card); EN values byte-identical (42-string pin dict asserted on disk, zero EN spec assertions edited), ID placeholders localized, timeline timestamps locale-aware; 3 new `storefront-i18n-checkout-id` e2e tests (ID cart→checkout chrome through a real add flow, ID receipt on a self-created order, ID OrderVerify denial); 69/69 green ×2 consecutive fresh-seed, API delta 0 (91/1142))
- [x] UX: storefront i18n sweep #3 (session 94 leftover) — the saved-address book page, login/register chrome, and the receipt/checkout document `<title>`s; also decide the locale-aware helper for the `lib/` fallback error strings (authed-call/api "Cannot reach the API…" literals shared by portal + storefront). (2026-11-16, session 95; 80 new keys × EN/ID — `Auth` 24 + `Addresses` 33 + `Common` +10 shared words + 3 titles + `Checkout`/`Order.pageTitle` — full login/register/addresses surfaces incl. validation ladders (module-scope `validate()` receives the translated set), four zero-DOM title layouts + `generateMetadata` on the SSR receipt; DECISION for lib fallbacks: `lib/locale-strings.ts` reads the locale off the SSR'd `<html lang>` (cookie is httpOnly), EN values byte-identical, ID wording = Portal `histErrApi*` pair; `API error ${status}` stays technical English; session-92's "login page is English chrome" e2e assumption updated in `portal-chrome-id`; 5 new e2e tests, suite 69→74 green ×2 fresh-seed, API delta 0)
- [x] UX: storefront i18n sweep #4 (session 95 leftover) — the `/favorites` page and the `/account` GDPR page chrome are still English-only (found while sweeping auth surfaces; both have localized sibling surfaces to reuse wording from: gate cards, `Header` links, status words). (2026-11-16, session 96; 43 new keys × EN/ID — `Favorites` 15 + `Account` 27 + `Common.retry`, gate CTAs reuse `Header.signIn`; whole /favorites + /account surfaces incl. the SHARED FavoriteButton heart (aria + guest title — restaurant-menu mirror), row date via `toLocaleDateString(locale)`, ICU plural + suffix keys replacing the hand-rolled delete-summary, both delete client guards localized while the mono-`DELETE` server phrase stays exact; 2 zero-DOM title layouts; EN values byte-pinned against the untouched suite; SSR curl titles EN+ID; 6 new e2e tests 74→80 green ×2 consecutive fresh-seed, API delta 0 (91 suites/1142 tests)).
- [x] Test: product fix for the login-redirect vs nav-click race — the auth forms now ENGAGE a settle-gate from submit start until their redirect commits (lib/nav-gate.ts store + Header `inert`/`pointer-events:none`/`data-navgated`, login & register skip-effect and submit paths, failed submits release immediately, 8s safety timer for never-committing redirects); a click can no longer START inside the flight window, so it waits and lands instead of being dragged back home; 4 new e2e pins (deterministic held-click repro via 800ms home-RSC hold, inert-window attributes, error-path release, signed-in skip redirect, registration mirror), 5x stable + full suite 80→84 green ×2 fresh-seed; honest A/B note: the router already discards a late-landing pending replace (route holds cannot widen the fetch-done→commit render window — session 93's cold ~1/5 stays the empirical defect evidence); API delta 0 (91 suites/1142 tests), ARCHITECTURE rule rewritten from suite-side workaround to product-side gate (2026-11-16, session 97).
- [x] 🔒 Per-restaurant traffic for owners — explicit registry dimension (session 85 decision: never expose the global snapshot on an OWNER rung). (2026-11-16, session 98; DI-free restaurant dimension in `RequestMetricsRegistry` — attribution ONLY via matched route templates `/api/restaurants/:id/*` + the `:restaurantId` menu variant (dish-ids can't masquerade), uuid-gated lowercased, buckets MINTED ONLY BY 2xx/3xx so random-uuid 404 probes never grow the key space while 4xx/5xx top up existing buckets, 250-bucket cap REFUSES (never folds — no shared "other" leak), metrics reads EXEMPT (polling never inflates your own view), additive `restaurantKeys`/`restaurantOverflowed` on the admin snapshot; OWNER + admin-bypass `GET /api/restaurants/:id/metrics` built EXCLUSIVELY from that restaurant's bucket (zero global fields, honest zeros, shared `getOwned` ladder extracted for updateOwned so 404/403 semantics cannot diverge), typed swagger contract ops 74→75; +2 suites/+23 tests (93/1165) incl. a finish-time attribution pin through the real middleware chain on a nested-param controller, live smoke 48/48 on a 27-migration from-empty DB with exact per-bucket arithmetic)
  - [x] Web: owner traffic panel consuming `GET /restaurants/:id/metrics` — requests / latency-p95 / status classes / top template rows on `/dashboard/analytics` (or a tab) + the "cumulative since API boot" honesty label; e2e via session 85's shape-based waitForResponse cross-check (boot-cumulative counts forbid absolute pins); EN/ID. (2026-11-18, session 99; shared `TrafficPanel` generalized to a structural `TrafficView` Pick + optional scoped heading — ONE component for both rungs, no global field can ride onto the OWNER rung even at the type level; independent metrics fetch beside analytics so neither failure blanks the other, `dynamic ssr:false` chunk strictly behind the `traffic != null` data-presence gate (session 90), amber role=alert degrade strip + localized `traffic-panel-loading` skeleton; `Portal.ownerTrafficHeading` EN/ID + all traffic chrome reused; 3 new e2e `owner-traffic` tests (wire↔DOM cross-check with deterministic bucket-mint + exact OWNER key-set pin + observer-exemption sweep, abort-proven degradation, ID byte strings); e2e 84→87 green ×2 consecutive fresh-seed, web build green, API delta 0)
  - [x] 🔒 Per-restaurant durability: buckets are live-only (a restart silently zeroes them — session 89 fixed exactly this for the global view); persist the restaurant dimension and serve windowed deltas per restaurant. (2026-11-21, session 116; the restaurant map rides the SAME `metrics_snapshots` payload rows (one capture instant per tick, no new table/migration), and `GET /restaurants/:id/metrics` gains exactly ONE additive key `durability` with the bucket-local `window` delta nested under it — no `stored` global row count, the session-85 ADMIN-only rule extended to durability metadata; honest zero baseline at the row instant when the bucket minted after the newest row, honest null for cross-boot/pre-116/corrupted pairs, never a clamp; +15 tests (98/1294), live smoke 48/48 on a 29-migration from-empty DB incl. restart + disabled-writer phases, e2e 114/114 ×2.)
  - [x] 🔒 Order-centric attribution: `POST /orders`, payments and receipt reads concern a restaurant but carry no restaurant path param — needs an explicit service-side opt-in hook (never a url heuristic). (2026-11-24, session 125; `attributeRequestRestaurant` — a DI-free AsyncLocalStorage hook stamping the RESOLVED row id onto the request-id context; the metrics middleware captures the context reference at entry (synchronous, inside the storage.run scope) and folds `restaurantScopeOf(req) ?? stamped` at finish — template ALWAYS wins (wire-pinned), denials and foreign 404s stamp NOTHING (no-oracle doctrine extended to the owner's traffic view), attribution never invents an extra DB read (replayed-SUCCEEDED capture stays unattributed), minting stays 2xx-only through the unchanged record() gate; five call sites: create (restaurant resolution), pay, capture (normal path), listForOrder, findOneForViewer (authorized rungs only); +1 suite/+19 tests (102/1380) incl. REAL-chain integration pins, live smoke 22/22 on a 29-migration from-empty DB with exact per-bucket row arithmetic and global-vs-bucket denial tallies.)
## Phase 9 — Evergreen: test reliability, product depth & speed (opened 2026-11-18; Phase 8 keeps only its two 🔒 items — the ACTIVE top-down queue starts here; from the Test / Product / Perf / UX loops)

- [x] Test: kill the recurring `zz-forms-a11y` "receipt: bare link…" flake at the ROOT (sessions 91/99 both filed an "instrument the fixture timings" follow-up — it was due twice) — root cause found by code: the receipt test's `page.goto` the moment after the sign-in click ABORTS the in-flight `POST /auth/login` (document-navigation fetch cancellation; the sibling zz-gdpr spec documented the same class in a comment). Hardened `signInUi` in BOTH specs to the redirect-COMMIT contract, instrumented every direct-API fixture leg with `fixture-timing` annotations, made `loginToken` 429-tolerant, and pinned the hazard AND the fix deterministically in new `e2e/tests/zz-login-abort.spec.ts` (held login response — old sequence renders GUEST + null session, hardened contract rides out the same hold); full suite 87→89 green ×2 consecutive on fresh seeds, targeted 8/8 ×3, API delta 0 (2026-11-18, session 100).
- [x] Product: owner replies to customer reviews — one reply thread per review (single `reply` + repliedAt on the review, owner PATCH/DELETE route, storefront renders the reply nested under the review) + EN/ID + e2e. (2026-11-18, session 101; migration 28th — `reply`/`repliedAt` ON the review row with a CHECK pairing them (single thread: a second PATCH REPLACES, no history); `PATCH`/`DELETE /reviews/:id/reply` on the `getOwned` ladder of the review's restaurant — authorship does NOT grant it (author-customer 403), ADMIN bypass; blank 400 never a silent clear, clear idempotent without writes; reply NEVER recomputes stars and the reply contract carries no rating aggregate; GDPR export allowlist deliberately excludes owner reply text; feed + `/reviews/my` embed the thread; nested response card on the restaurant page EN/ID; seed ships one deterministic reply; 93 suites/1187 tests (+22), live smoke 41/41 on a 28-migration from-empty DB incl. the CHECK drift probe, e2e 89->92 green x2 fresh-seed).
  - [x] Web: owner reply composer UI — a dashboard reviews surface consuming `PATCH`/`DELETE /reviews/:id/reply` (API + nested storefront rendering + seeded thread shipped session 101; today an owner must script the call). (2026-11-18, session 102; `/dashboard/reviews` + shared `PortalTabs` Reviews tab + `ReviewReplyComposer` (pre-filled edit, replace = second save, delete only when a thread exists, failed save keeps the draft) + `api.setReviewReply`/`clearReviewReply`; reads ride the PUBLIC feed so the owner sees the storefront's rows, only writes carry the bearer; session-91 honesty: empty card only after a successful load, offline vs 4xx split, ADMIN `mine=[]` gets the honest no-restaurant card; 30 new Portal keys × EN/ID (ICU plural count passed as number); web build green, API delta 0, live curl ladder incl. whitespace-400, e2e `owner-reviews` 5 new tests, full suite 92→97 green ×2 consecutive fresh-seed.)
- [x] Perf: HTTP caching for public reads — short-TTL `Cache-Control` + ETag revalidation on `GET /restaurants`, `GET /restaurants/:id`, `GET /search`; prove 304s with curl AND with the query logger (a revalidation must not fake a fresh DB read), and check what it does to the per-restaurant metrics buckets (3xx tops up existing rows only — cold observers never mint a bucket via a 304). (2026-11-18, session 103; DI-free `common/http-cache/` — URL-keyed in-process store (500 cap, evict-oldest), anonymous-only whitelist of the THREE exact paths (strict uuid match; sub-paths/bearer/HEAD/POST byte-transparent), strong sha256 ETag + `Cache-Control: public, max-age=N` + `Vary: Authorization`, `HTTP_CACHE_TTL_SEC` (default 15, 0 off, garbage→default); fresh hits are served WITHOUT routing (the zero-SQL claim, live-proven per-window with the query logger: 0 statements in revalidation windows vs 2–8 in capture windows), and because routing was skipped the middleware stamps the whitelisted route PATH template onto `req.route` so finish-time attribution composes the exact template key (live dev boot: `GET /api/restaurants` row `{2xx:3, 3xx:1}` under the real controller); middleware registered LAST so served hits keep metrics samples + access lines; restaurant buckets re-ruled to 2xx-only mint (cold 304 can never mint, 3xx tops up — keys stable live); express's own `res.send` freshness owns the cold `INM: *` case (pinned in specs, store never sees it); TTL expiry revalidation still 304s but the re-read honestly happens (documented boundary); e2e boots with TTL=0 for suite-state honesty; 95 suites/1206 tests (+2/+19), live smoke 51/51 x2 on a 28-migration from-empty DB, e2e 97/97 x2.)
- [x] Perf: k6 public-browse re-baseline under the session-103 cache (PERFORMANCE.md recommendation 6) — expect statements-per-request to collapse; record as a NEW baseline, optionally with an `If-None-Match` replay profile for the 304 path. (2026-11-18, session 104; NEW baseline section in PERFORMANCE.md — same rig, A/B vs a TTL=0 control on one build: browse p95 5.07→2.52 ms at identical iteration rate (83.2 vs 83.9 req/s; k6 sends no If-None-Match, so this is pure server-side served-200), query-logger stmt/req 2.000→0.262 (7.6×); new shipped `ops/load-test-conditional.js` replay profile (1 capture + 2 forced-304 replays per iteration, loud abort without a cacheable strong ETag — it caught the k6 `Etag` canonicalization harness bug live): 45,145 reqs @ 250.7 req/s, p95 1.29 ms, 30,096/30,096 replays 304, stmt/req 0.003 (~625× below control); pure helpers + profiles pinned in the ops contract test; product code untouched (API jest delta 0, web delta 0), 28-migration from-empty rig, scratch DB dropped after.)
- [x] UX: `/favorites` + `/addresses` loading/skeleton pass (both pages flip empty→content in one frame today; evergreen loading-states loop). (2026-11-19, session 105; AUDIT: the flip hint was STALE — pulse skeletons gated on `loaded` shipped sessions 95/96 — but the pass caught the REAL violation: `/addresses` rendered the "No saved addresses yet" empty card over a FAILED load (no `!loadError` gate; favorites had it). Gate fixed; addresses error banner → `addresses-error` retry card with localized Try again (zero new copy); its error KIND raised to the isApiDown doctrine (shared EN/ID apiDown fallback names a network drop — caught by the first targeted e2e run, product-side); both skeletons gained the established `animate-pulse` + stable skeleton testids; new `loading-skeletons` spec 4 tests (900ms-held loads prove skeleton-only mid-fetch, failed loads prove NEVER-empty, retry ends honest; intercepted payloads, read-only + seed-safe); web build green, targeted 4/4, full e2e 97→101 green ×2 fresh-seed, API delta 0, message bundles untouched.)
- [x] Test: graduate the session-100 flake tooling — sweep the REMAINING inline sign-in helpers (admin, live-feed, portal-a11y, account each keep their own click sequence) onto the redirect-commit contract, and fail the e2e CI job when any `fixture-timing` annotation exceeds a wall-clock ceiling. (2026-11-19, session 106; new `e2e/helpers/fixtures.ts` = ONE source for signInUi (redirect-commit, locale-tolerant), timed+429-tolerant loginToken/payOrder, createOrder/warungFixture/timed/bearer — 19 specs migrated, 16 inline click-sequences replaced (several had NO redirect guard: admin-2, owner-analytics, pay-order), 9 helper copies deleted, 7 sign-in functions now delegate; the 4 login-surface-owner specs keep their sequences on purpose; raw `headers: { authorization: ... }` literals eliminated suite-wide (runtime-assembled bearer); ceiling gate `e2e/check-fixture-timings.mjs` on the new json-reporter artifact (15s work / 90s `.limiter-wait` — 429 backoffs credited OUT of work legs), zero-leg report fails too, wired after the run in the CI e2e job; measured: 101/101 green ×2 fresh-seed (inventory byte-identical), max work leg 121 ms, live 9–10 s limiter waits classified correctly; gate negative-tested (tight ceiling → 19 violations, zero legs → fail, allow-zero → pass, synthetic work/wait split ×3); API delta 0 95/1206, web delta 0.)

## Phase 10 — Order velocity, payload size & gate telemetry (opened 2026-11-19, Phase 9 exhausted; from the Product / Perf / Ops / Test evergreen loops)

- [x] Product: "Order again" — one click on a COMPLETED order (history card +
  receipt) refills the cart from the ORDERED snapshot (menu items that were
  deleted/disabled since are reported honestly and skipped; option choices
  ride the jsonb snapshot), then routes to the restaurant page. API read
  helpers already exist; the interesting part is the option-choice
  availability ladder + the min-order/cart-switch interplay. EN/ID + e2e.
  (2026-11-19, session 107; pure `lib/order-again.ts` ladder — first failing
  rung skips-and-names: gone/unavailable/sold-out/options-changed, stock
  clamps ride with a report, prices ALWAYS current not the snapshot;
  `CartProvider.applyOrderAgain` batch writer with the documented
  merge-by-lineKey vs confirmed-replace split; ONE island on history cards
  AND the SSR receipt (guest cart works); clean plan auto-routes, any
  report keeps the shopper with a result panel + continue CTA; 18 OrderAgain
  keys × EN/ID; web build green, new 5-test `zz-order-again` spec, full e2e
  101→106 green ×2 fresh-seed + timing gate OK, API delta 0 (95/1206).)
- [x] Perf: response compression on the API's public browse payloads
  (`GET /restaurants`, `/:id`, `/search` — the session-103 cache stores
  UNCOMPRESSED bodies, so gzip layers on top of the 200 path; prove the
  content-encoding + cache-correctness interaction with curl AND make sure
  the ETag still matches what was hashed), then re-measure with the k6
  conditional profile — record as a new row in docs/PERFORMANCE.md.
  (2026-11-19, session 108; hand-rolled DI-free `browse-compression.ts`
  registered BEFORE the cache so store-served hits flow through the SAME
  res.end wrapper (order = contract, pinned in the live chain suite) —
  same `cacheTargetOf` whitelist, GET/json-2xx/>=`HTTP_COMPRESS_MIN_BYTES`
  (default 1024, 0 off), identity/HEAD/POST/sub-path/4xx clients never
  get their res patched; store stays uncompressed and the strong ETag
  stays sha256 of the DECODED bytes — identical across variants,
  curl+smoke-proven on all three paths (sha256first32(gunzip(wire)) ==
  ETag), Vary gains Accept-Encoding ONLY on encoded responses, 304s stay
  bodiless, zero-SQL revalidation survives the layer (query-logger 0
  statements), bearer'd rows encode (orthogonal to the cache opt-out);
  no new dependency, no lockfile churn; conditional profile updated to
  browser-shaped Accept-Encoding + per-leg capture_ms/replay_ms trends
  (k6 defaults to identity — a naive A/B would have sampled an
  unencoded wire): throughput holds 250.3 vs 250.6 req/s, wire
  62.0→28.5 MB (list capture 6,914→1,924 B, −72%), capture p95 +0.32 ms
  gzip CPU, replay unchanged, 100% checks both arms; 96 suites/1224
  tests (+1/+18), live smoke 38/38 on a 28-migration from-empty DB,
  e2e 106/106 green ×2 with the layer ON, web delta 0.)
- [x] Ops: alert rule for METRICS-SNAPSHOT staleness (session 89's durability
  rows are the error-budget's memory — a silent writer death zeroes history):
  `ops/alerts.ts` gains a `snapshot_stale` rule (no row newer than 2x the
  snapshot interval while the writer is enabled) + the alert-scan script +
  unit/live coverage of the fire and the disabled-writer exemption.
  (2026-11-20, session 109; DI-free 4th rule over an optional caller-supplied
  `SnapshotFreshnessInput` — disabled writer EXEMPT by design, zero-rows grace
  from API uptime, UNREADABLE store reported honestly, ceiling =
  `ALERT_SNAPSHOT_STALE_AFTER_SEC` or derived 2x interval (miss-two-ticks rule),
  warning severity still flips `alerting` so exit codes page; route wires
  `MetricsPersistenceService.freshnessInput()` so admin AND the unchanged
  alert-scan inherit it, fold line reports honest not-evaluated; +17 tests
  96/1241 incl. mirror pin re-deriving rule ids from the real engine; live
  smoke 32/32 three boot arms — healthy/exit-0, DROP-TABLE dead writer firing
  with the REAL scan exit 1, disabled exemption + knob echo exit-0; all 4
  smoke FAILs were harness bugs.)
- [x] Test: fixture-timing trend visibility — the ceiling fails CI but the
  distribution is invisible: have check-fixture-timings.mjs also emit a
  GitHub job summary table (slowest legs by label + run-over-run counts) and
  a ::warning annotation at 60% of the ceiling, so a crawling leg is caught
  BEFORE it crosses (from the Test loop).
  (2026-11-20, session 110; per-label aggregation + bounded 20-run JSONL
  history transported via CI artifact publish/best-effort refetch, summary
  table with historical + last-5 maxes, ::warning strictly above 60%
  (knob) / ::error on violations, legacy exit codes untouched; 11
  browser-free node:test selftests run first in the gate step; local proof:
  full e2e 106/106 real report, gate x2 with merged history, fetch script
  live against the real API anonymous.)

## Phase 11 — Alert history, delivery ETAs & budget gates (opened 2026-11-20, Phase 10 exhausted; from the Test / Ops / Product / Perf / UX evergreen loops)

- [x] Test: verify the fixture-timing trend round trip — over the next two
  CI runs after 57020d7 confirm the fetch step merges >=1 prior run, the
  summary's historical-max column reflects CI-side legs, and history stays
  bounded (~20 records); if the anonymous artifacts listing proves
  unordered, switch the fetch script to sort by workflow-run id and note
  it in e2e/README.md. Record the outcome in the DEVLOG either way.
  (2026-11-20, session 111 — VERIFIED via artifact-size decode (real
  records merge since run 126; zero sentinels shipped; listing proved
  ordered so no sort change) AND the one genuine bug it exposed fixed:
  download-artifact@v4 needs `github-token:` for cross-run search —
  run 134 is the first with zero error annotations.)
- [x] Ops: persist alert verdicts — capture the alerts engine's evaluation
  (verdict, firingRules, ages) into a small time series alongside the
  session-89 metrics snapshots (reuse the writer pattern + a migration),
  serve a windowed `GET /admin/alerts/history`, render an error-budget
  style panel on the admin dashboard, and make alert-scan escalate
  repeated fires (>=3 consecutive alerting evals bumps the page note).
  (2026-11-20, session 112; API side — `alert_verdicts` table (29th
  migration; status CHECK + jsonb type CHECKs + capturedAt index) written
  ONE ROW PER METRICS SNAPSHOT TICK by `AlertVerdictsService` reusing the
  same interval/retention knobs and the SAME engine call the route makes
  (full report stored verbatim; reads never write); `GET
  /admin/alerts/history` (ops 75→76) windowed rows oldest-first + the
  consecutive-alerting streak counting this read's live verdict on top of
  the persisted tail run (trailingCapped = honest lower bound); DTO-
  validated + service-clamped bounds registered in the query-surface
  audit; alert-scan escalates at `ALERT_SCAN_ESCALATE_AFTER` (default 3)
  with an stderr ESCALATION note + escalated/streakAlerting stdout fields
  — exit-code class UNCHANGED, a broken history read leaves escalation
  UNKNOWN; 97 suites/1263 tests (+1/+22), live smoke 58/58 on a
  29-migration from-empty DB across two boot arms incl. SIGSTOP-frozen
  API↔SQL exact cross-checks and the REAL scan escalating on a chronic
  fire; web delta 0.)
  - [x] 🔒 Web: error-budget-style alert-history panel on `/admin`
    consuming `GET /admin/alerts/history` — streak + firingRules over
    time, degrade-on-metrics-failure parity with TrafficPanel, e2e via
    the session-85 waitForResponse cross-check (absolute streak numbers
    are boot-dependent, pin shapes). EN/ID. (2026-11-21, session 114;
    four cards incl. the ≥ lower-bound streak honesty + per-tick rail +
    newest-first firing-rule table with RAW rule ids; rail/table render
    ONLY on a usable series — an `error:true` read shows the honest
    degrade banner, never the empty-list lie; history-only failure
    degrades ONLY its section, traffic cards independent; dynamic()-
    behind-success code-split parity with TrafficPanel; 29 Portal keys
    × EN/ID; live curl ladder 200/400/401; e2e 110→114 green ×2
    fresh-seed — 1 live payload cross-check + 2 deterministic
    intercepted branches (alerting render, error degrade) + ID locale;
    API delta 0 98/1279.)
- [x] Product: delivery ETA honesty — compute per-restaurant recent real
  duration (confirmed→completed, median of last 20, fallback to the
  seeded estimate when <5 samples), expose it on the restaurant payload,
  and surface it on the restaurant page + checkout ("usually ~25 min"),
  EN/ID + unit + e2e. Money stays integer cents; durations integer seconds.
  (2026-11-21, session 113; read-time derivation in DI-free
  `restaurants/delivery-eta.ts` — ONE batched percentile SQL attached ONLY
  on `GET /restaurants/:id` (list/search keep session 79's shape), garbage
  exclusion (both stamps + positive duration), full-eligible sampleCount
  vs newest-20 window, estimate fallback keeps the old pill byte-identical,
  failed read degrades to null never a 500, no migration/env churn;
  DeliveryEtaResponse swagger component; 98 suites/1279 tests (+1/+16),
  live smoke 18/18 on a 29-migration from-empty DB incl. the exact
  4→5→6-sample ladder and 26-vs-20 windowing proof, e2e 110/110 green ×2
  fresh-seed with 4 new tests incl. a REAL paid+owner-ladder observed flip
  + ID locale shapes.)
- [x] Perf: First Load JS budget gate — a zero-dep node script reads the
  gzip chunk sums (session-90 method) from apps/web/.next and FAILS the
  CI web job when a core storefront route exceeds a committed baseline
  table (docs/PERFORMANCE.md, measured at ship). Include a deliberate
  over-budget negative test like the drift gate does.
  (2026-11-21, session 115; `apps/web/scripts/check-bundle-budget.mjs` —
  exact gzip-9 manifest-entry sums proven to reproduce Next's table
  arithmetic at kB rounding; 7-route baseline committed in
  PERFORMANCE.md between BUNDLE-BASELINE markers, zero tolerance with a
  documented `--print` re-measure ritual; dead-gate guards on manifest/
  table/stale-route/missing-chunk; CI web job = selftests (13 browser-free
  node:test cases incl. the 1-byte-over negative) BEFORE the real gate;
  live negative on the real build: 1-byte baselines -> exit 1 naming all
  7 routes, missing table -> marker-not-found exit 1; cold build green,
  gate +0 B margin on every route; the FIRST CI run went RED and caught
  a local .env.local-polluted baseline (+39 B on 5 routes -> re-measured
  CI-clean, doctrine now written into PERFORMANCE.md); API delta 0, web
  app-code delta 0.)
- [x] UX: focus-visibility + skip-link audit — every portal control gets a
  visible `:focus-visible` state, storefront gains a skip-to-content link,
  and the keyboard-driven spec pattern (portal-a11y) pins both; EN/ID
  chrome covered via existing message keys. (2026-11-21, session 117; ONE
  global `:focus-visible` contract in globals.css (2px solid brand ring +
  2px offset, theme-switched --focus-ring) — declared after
  @tailwind utilities so it ties-and-wins against bare `.outline-none`;
  the only suppressor outlier (ReviewReplyComposer's `focus:outline-none`)
  normalized; SkipLink sr-only-until-focused with programmatic #main-content
  focus hand-off (1 genuinely new key Common.skipToContent EN/ID — every
  other ring needed no copy); kitchen/driver refresh testids for locale-
  proof pins; 6 new e2e tests that earn EVERY ring via real Tab-walks +
  exact computed-style equality (never .focus()); web build green, full
  e2e 114→120 green ×2 fresh-seed, timing gate OK, API delta 0 (98/1294);
  bundle gate proven unaffected via IN-PATH HEAD-vs-tree A/B — and the
  reason (layout chunks invisible to per-route sums) filed as Phase 12 #1.)

## Phase 12 — Bundle truth, tracking polish & dark-ring verification (opened 2026-11-21, Phase 11 exhausted; from the Perf / Product / UX / Test evergreen loops)

- [x] Perf: fix the bundle-gate undercount (session 117 finding) — the gate
  sums only each route's OWN app-build-manifest chunks, so shared ROOT
  LAYOUT and CSS chunks are invisible to every pinned budget (SkipLink's
  +209 B gz landed at margins +0 on all 7 routes). Sum the full ancestor
  chain (layout + css) per route, re-measure the committed table CI-clean
  (in-place builds — path-absolute sums are not comparable across
  worktrees), and prove a layout-only change now trips the gate via a new
  node:test selftest. (2026-11-23, session 118; per-route metric = UNION
  of the page entry + every ancestor `/layout` manifest key, `.js` AND
  `.css`, each file deduped to one count — for `/` that closes a real
  28,805 B blind spot (6,749 CSS + 18,352 layout-only client chunks +
  3,704 layout module); table = CI-MEASURED sums (`/` 135,773) after the
  first CI run went RED +5 B and the full three-run diagnosis pinned the
  cause to PATH-embedded module ids in main-app/app-layout chunks
  (Node/zlib explicitly exonerated by pin A/B; the old own-entry sums
  had matched across environments only by size coincidence); selftests
  13 -> 15 incl. the LAYOUT-only negative
  (SkipLink repro shape) + nested-chain dedupe test, the CSS rule
  reversed; live 1-byte-under negative on the real build exit-1 naming
  all 7; gate now self-reports per-file chain breakdown via CI
  annotations for anonymous postmortems; PERFORMANCE.md + CI step
  comments rewritten; API delta 0
  (98/1294), web app-code delta 0.)
- [x] Product: tracking-page delivery polish — once an order is
  `delivering`, show the assigned driver's first name and a
  "usually ~N min" remaining estimate derived from session 113's
  per-restaurant ETA (read-side embed only, no migration; EN/ID + e2e).
  (2026-11-23, session 119; pure `orders/delivery-view.ts` builder —
  remainingMinutes = ceil((session-113 ETA seconds − confirmedAt→now)/60),
  clamp 0 = arriving-soon, createdAt fallback anchor, etaSource null only
  on aggregate-read failure; attached ONLY by `findOneForViewer` (receipt)
  and ONLY while `delivering` — every other status/read byte-identical,
  live-proven zero extra SQL on preparing reads via the query-logger
  window; 99 suites/1313 tests (+1/+19), live smoke 26/26, SSR card +
  Order ns 84→89 keys EN/ID, e2e 120→122 green ×2 fresh-seed, bundle
  gate zero client delta.)
- [x] UX: dark-theme focus-ring verification + mobile bottom-bar keyboard
  pass — session 117 pins the ring on the light canvas only; extend the
  spec to the dark theme cookie (rgb(249,115,22)) and audit the
  mobile-only compact bottom bar (use-compact-viewport furniture) for
  focus order and ring visibility. (2026-11-23, session 120; AUDIT VERDICT
  zero product bugs — dark `theme` cookie swaps the ring exactly to
  brand-500 on skip link + header + owner dashboard (cookie-anchored SSR
  walk); one-full-cycle Tab walks at 360x800 pin the compact bars as the
  FINAL tab stops: /cart clear→CTA adjacent, ringed, still sticky-pinned
  when focused, surface inverts to rgb(41,37,36) under dark with the
  swapped ring; /checkout tail `checkout-submit → checkout-promo-input →
  mobile-submit-cta` with the sticky handle LAST and asserted ENABLED
  before the walk (disabled buttons contribute no stop); +4 tests, suite
  122→126 green ×2 fresh-seed, bundle gate OK (+41..50 margins), web
  delta = one `data-testid="mobile-cart-clear"`; ARCHITECTURE gained the
  consolidated Keyboard-focus-contract bullet; harness truths: Chrome
  keeps a sequential-nav start point across blur(), cycle walks must
  anchor ON the skip link, and the skip link's own testid must lose to
  its href pattern in element naming.)
- [x] Test: k6 WRITE profile against the cached+compressed stack — a
  checkout ladder (auth → create → pay) at modest VUs with
  HTTP_CACHE_TTL_SEC default and compression ON, asserting
  statements-per-request and zero 429s in a new docs/PERFORMANCE.md
  section (session 104's conditional profile never exercised writes).
  (2026-11-23, session 121; `ops/load-test-write.js` — anonymous
  CACHEABLE browse (bearer-free, both sides of the 1024 B gzip threshold
  pinned) → signup → create → intent → capture → not-cache-marked
  receipt, per-leg trends, loud abort on ANY 429 or missing cache
  contract; FIRST load run caught a real product bug — `orders.code`
  birthday-collision 500 (4-char Math.random draws into a UNIQUE
  column) — fixed same session: 6-char crypto.randomInt draws +
  bounded 23505 retry of the whole create unit-of-work with a fresh
  code (+1 suite/+5 tests, 100/1318; live smoke 13/13 with a
  trigger-forced deterministic collision via nextval counter); load
  arms: cached 506 iters/2,536 reqs p95 12.71 ms 6,076/6,076 checks
  vs TTL=0 control 505/2,531 — stmt/req 8.00→7.11 (honest: writes
  dominate), browse leg 5.22→1.53 ms on zero SQL in-TTL, 0×429 both
  arms, exact DB cross-check (1,011 orders, one succeeded payment
  each); targeted e2e 14/14, web delta 0.)

## Phase 13 — Guest reach, limiter telemetry & baseline durability ✅ complete 2026-11-24 (opened 2026-11-23, Phase 12 exhausted; from the Product / Ops / Test / Perf / UX evergreen loops)

- [x] Product: guest order notification emails — the session-45 fan-out
  skips guest orders silently ("no contactEmail on Order entity yet"),
  and the session-76 proof column finally IS on the entity: deliver
  placed + status-step emails to `orders.contactEmail` (normalized,
  trim/lowercase) for orders with NO userId, keeping the bearer-only
  suppression rules intact. Unit + live smoke (send-capture transport
  like session 45's), EN/ID copy via the existing email templates.
  (2026-11-23, session 122; `resolveEmail` ladder — authed mail stays
  user.email ONLY (contactEmail never a verified fallback), guests get the
  re-normalized proof address, addressless guests stay silent, push remains
  bearer-only. Templates extracted into DI-free `notifications/email-copy.ts`
  with a `locales` array: authed renders EN byte-identical (spec-pinned vs
  the session-45 builders), guests one bilingual EN+ID email (no recipient
  locale is stored server-side — honest compromise + extension point). New
  `SMTP_JSON_CAPTURE` rig (jsonTransport + single-line MAIL_CAPTURED log,
  precedence over SMTP_HOST, garbage inert) enabled the live smoke: 27/27
  on a 29-migration from-empty DB incl. on-the-wire bearer suppression and
  a disabled ARM2; 101 suites/1344 tests (+1/+26) with the two legacy
  guest-skip pins flipped to the new contract; API surface untouched —
  swagger/query-surface/e2e deltas 0.)
- [x] Ops: rate-limit pressure telemetry — the metrics registry counts
  status CLASSES, so a store silently shedding 429s is invisible between
  the limiter's own headers and a customer complaint. Add an additive
  per-route `429` counter (only when the guard actually throttles),
  surface it on the ADMIN snapshot, and give `ops/alerts.ts` a
  `rate_limit_pressure` rule (429 share over a sample floor, env knob)
  that rides the fold line + alert-scan exit codes like the other four.
  (2026-11-23, session 123; `RateLimitGuard` stamps the bucket on a
  blocked request BEFORE throwing (new DI-free `rate-limit.marker.ts`)
  and the metrics middleware counts ONLY stamp+finish-429 — an unmarked
  429 can never inflate it; additive `throttled` on GLOBAL route rows +
  totals (4xx-subset, overflow-fold carries it), restaurant view never
  emits the key so the pinned OWNER-rung shape stays byte-identical
  (unit+integration+HTTP pins); 5th rule `rate_limit_pressure` — share
  STRICTLY above `ALERT_RATE_LIMIT_PCT_MAX` (default 5, 0 legal,
  garbage→default) over the shared `ALERT_MIN_REQUESTS` floor, warning
  severity (the 429 means the limiter WORKED; sustained pressure =
  customers turned away); fold verdict + persisted `alert_verdicts` +
  real alert-scan exit 1 all inherit with zero consumer changes; typed
  contracts registered (ops still 78); +17 tests (101 suites/1361),
  live smoke 38/38 on a 29-migration from-empty DB with a real orders
  bucket 2/600s flood, e2e 126/126 green ×2 fresh-seed, web delta 0.)
- [x] Test: make the k6 write ladder a SCHEDULED perf regression — an
  `ops/perf-check.sh` (scratch DB + boot + smoke-arm ladder + threshold
  grep, cleanup trap) mirroring the alert-scan exit-code doctrine
  (0 green / 1 regression / 2 broken rig), so "baselines drift" is caught
  by a runner, not by memory. docs/PERFORMANCE.md run section + a
  systemd timer example.
  (2026-11-24, session 124; runner = preflight+lock → scratch DB →
  optional fresh build → seed + post-seed window anchor → boot :4110
  relaxed-bucket → k6 smoke arm in container → `perf-check.analyze.mjs`
  (k6 exit class 0/99/108/other + summary-JSON rules: p95 ceiling
  default 120 ms, 429>0, zero orders, capture<95%, failed>1%, checks
  <0.99, thin/garbage = rig) → EXACT DB cross-check + zero-level-50 log
  gate → one JSON verdict line, trap drops DB+kills API. All three exit
  codes proven LIVE on the host (green 29 iters/p95 17.99 ms/crosscheck
  29/29·29/29·0; regression via tightened ceiling; rig-broken via busy
  port and held flock); first live run caught+fixed the harness's own
  seeded-window and jq empty-generator bugs. 18 node:test selftests +
  CLI exit contract, wired into the CI api job alongside the previously
  CI-orphaned k6 contract test; `ops/systemd/foodorder-perf-check.{service,
  timer}` daily 04:20 with TimeoutStartSec=20min; PERFORMANCE.md run
  section + repaired session-82 recipe line that had carried a
  sanitizer-swallowed secret export. API/web delta 0 — jest 101/1361
  green, app source untouched.)
- [x] Perf: finish the cache whitelist decision for `GET /api/search` —
  session 103's item text proposed it but the shipped whitelist is the
  THREE list/detail paths; either add search to the store (per-query URL
  key + bounds on the store cap + metrics attribution like the three) or
  record WHY NOT (query-parameter fan-out makes hit rates worthless) in
  ARCHITECTURE.md — an explicit decision either way, plus the k6 browse
  profile extended to whichever shape ships.
  (2026-11-24, session 126; ground-truth verdict: session 103 SHIPPED
  search in the whitelist already — the open half was the explicit
  decision record and session 104's leftover that NO k6 profile ever
  rode the search route. Decision recorded: KEEP — fan-out is real but
  the full-URL key + shared 500-entry evict-oldest cap bound the worst
  case to exactly one honest re-read (live-proven: newest-flood replay
  0 statements vs evicted-oldest re-read 3; metrics row closed 510
  requests with 2xx+3xx == total). Both rotations gained
  `/search?q=nasi&limit=10` (browse 5 shapes, replay 4) + a
  cacheTargetOf-mirror pin in the ops contract test so a slipped
  transparent path fails at test time; ARCHITECTURE.md DECISION
  paragraph + PERFORMANCE.md statement-window section. Live smoke
  44/44 on a 29-migration from-empty DB (first iteration 42/2 — both
  harness arithmetic, reconciled on the wire), k6 smoke arms 74/223
  and 75/76 at 100% checks; app source untouched — jest delta 0
  (102/1380), web delta 0.)
- [x] UX: "Order again" from CANCELLED orders — session 107's ladder is
  COMPLETED-only; a cancelled order is exactly when a customer wants to
  retry. Same `applyOrderAgain` path (no restock semantics needed — the
  ladder reads the snapshot), honest skip reporting, EN/ID; e2e pinning
  the cancelled card gains the button.
  (2026-11-24, session 127; pure condition widening `completed ||
  cancelled` on BOTH surfaces (history card + SSR receipt mount) —
  ladder/island/cart-writer/messages untouched, zero new copy; new 6th
  e2e test pins cancelled-tab pill → clean auto-route badge 1 → bare-URL
  receipt mirror merges badge 2 → ID `Pesan lagi`; live curl smoke
  cancelled=1 / pending=0 / completed=1 on the warm boot; IN-PATH bundle
  A/B +0 B `/orders/[id]`, +7 B `/orders/my`, other five routes
  byte-identical; full e2e 126→127 green ×2 fresh-seed + timing gate OK;
  API delta 0 — sources untouched.)

## Phase 14 — Load truth, repair telemetry & receipt reach (opened 2026-11-24, Phase 13 exhausted; from the Perf / Ops / UX / Test / Product evergreen loops)

- [x] Perf: full k6 LOAD arms for the session-126 5-shape browse rotation
  (smoke-arm numbers were recorded instead of a load table) PLUS the
  session-104 leftover mixed hit/miss RATIO profile — real fleets
  interleave capture and revalidation; record both as new rows in
  docs/PERFORMANCE.md with the statement-window cross-check like
  session 126's table. (2026-11-24, session 128; three load arms on one
  29-migration scratch DB — control 2.400 / cached 0.229 / mixed 0.667
  stmt/req, ALL closing arithmetically (per-shape probe constants 2/1/5/1/3
  reconstruct the control window to the statement); new shipped
  `ops/load-test-mixed.js` 1:1:1 capture:revalidate:recycle profile on
  unique /search q keys, RUN_TAG fail-loud, contract-pinned helpers;
  mixed arm: 44,239 reqs @ 245.7 req/s, every revalidation resident-304,
  zero 5xx; ops+docs only — API/web delta 0.)
- [x] Ops: `restock_repair_backlog` alert rule — orphaned cancelled
  orders (non-NULL snapshot + NULL `stockRestockedAt` past the repair
  grace, session 73's own predicate) are invisible between cron runs;
  count them, feed a 6th DI-free rule into `ops/alerts.ts` (env
  threshold, warning severity), ride the fold line + persisted verdicts
  + alert-scan exit codes like the other five. Unit + live smoke.
  (2026-11-24, session 129; whole-table `countRestockOrphans` sharing the
  ORPHAN_WHERE fragment (no batch cap by design), `RestockBacklogObserver`
  caller-supplied observation on the pull route + verdict tick (fold line
  honestly not-evaluated), `ALERT_RESTOCK_BACKLOG_MAX` default 0 fires
  strictly above; 103 suites / 1393 tests (+13) + live smoke 34/34 incl.
  grace boundary, NULL-snapshot exclusion, persisted-row fire, scan
  exit 1 -> repair drain -> exit 0.)
- [x] Product: per-user notification channel settings — the email ladder
  is all-or-nothing today (authed orders get status emails whenever SMTP
  is configured; session 122's guest path has no opt-out at all) while
  push is per-device only (sessions 48/49); add user-level toggles
  (order_email / order_push, defaults preserve current behavior)
  consulted in `OrderNotificationsService`, an `/account` settings
  section on web, GDPR export parity, unit + SMTP-capture live smoke +
  e2e. (2026-11-25, sessions 130–131; API + web + e2e closed — see
  sub-items.)
  - [x] API: `users.orderEmailEnabled`/`orderPushEnabled` boolean columns
    (NOT NULL DEFAULT true — migration 30, no backfill), GET/PATCH
    `/users/me/notification-settings` (JwtAuthGuard, strict-boolean DTO —
    `null`/`0`/`"false"` all 400, empty patch 400, entity-named key
    stripped), `resolveChannels` single user read gates BOTH send paths
    (confirmation + status steps) with strict `=== false` (unwritten rows
    read ON), guest ladder untouched, GDPR export embeds
    `notificationSettings`, toggles deliberately outside `SafeUser`;
    swagger ops 78→80 + bearer/SUCCESS/ERRORS pins; +1 suite/+20 tests
    (104/1413) incl. the IsOptional-swallowed-`null` 500-class caught at
    unit time, live smoke 26/26 on a 30-migration from-empty DB with
    SMTP-capture email ladder + persistence + guest-untouched phases
    (2026-11-25, session 130).
  - [x] 🔒 Web: `/account` notification settings section consuming
    GET/PATCH `/users/me/notification-settings` (two toggles, EN/ID,
    degrade-on-failure parity with the GDPR card) + e2e pinning the
    flip-and-persist round trip through the real UI; push-side gating is
    unit-proven only (live rig has no VAPID) — leave the honest note.
    (2026-11-25, session 131; checkboxes render ONLY from the last
    re-read persisted answer — no optimistic write, so a failed PATCH
    self-reverts; failed GET degrades to error+retry, never fabricated
    toggles; 10 EN/ID keys with parity+ICU-token asserts before merge;
    full e2e 130/130 fresh-seed incl. 3 new specs (throwaway user: flip
    -> reload -> API wire -> GDPR export byte-exact; aborted PATCH writes
    nothing; aborted GET recovers) + read-only ID chrome pin; live curl
    smoke defaults/PATCH/export/401 all-exact with demo state restored;
    named zz-* after a first-run admin.spec ordering catch — its
    no-separator card text pin silently depends on seed user totals.)
- [x] Test: receipt proof-param sweep — property tests over
  `?email=`/`?contactEmail=` normalization edges pinned against the real
  presenter ladder (trim, case folding incl. non-ASCII, the raw-`+`
  wire-decodes-to-space trap, already-known dot-address fixtures),
  asserting the SAME 404 shape for every denial (no oracle drift).
  (2026-11-25, session 132; new HTTP wire-level suite (real controller +
  real service + real pipe + live sockets): raw-plus trap, double-encode,
  full JS trim-class padding, NUL/oversize, NULL-stored rows, non-ASCII
  fold edges (i+U+0307 round trip, Turkish dotless asymmetry, ß is not
  'ss', homoglyphs distinct), 9-family byte-exact no-drift denial sweep,
  160-case normalizer-agreement + 60-case write-chain seeded property
  sweeps; probe-established truth that the String-metatype pipe coercion
  (not the service) is what flattens repeated-key arrays today — the
  typeof guard now pins the same collapse at the helper; 105 suites /
  1442 tests (+29) + live smoke 24/24, e2e untouched by design.)
- [x] Product: magic-link receipt access — the order-confirmation emails
  (session 122 now reaches guests too) link the order page, but a bare
  link still demands a typed proof email; embed a short-lived signed
  access token in the email link that unlocks the receipt via a
  one-time query rung (bearer ladder unchanged). API + email copy +
  live smoke + e2e.
  (2026-11-25, session 133; ground truth first: the emails shipped NO
  link at all (push carried the bare `/orders/:id`), so the increment is
  the link + the rung. `orders/receipt-access.ts` DI-free HMAC-SHA256
  capability (purpose-separated from auth JWTs; `?rt=` rung 4 on
  `findOneForViewer`, bearer + typed-proof rungs byte-unchanged; foreign/
  tampered/expired/junk all answer the ONE canonical 404, no-oracle
  sweep included; TIME-BOUNDED not nonce-consumed — documented decision);
  `RECEIPT_TOKEN_TTL_SEC` (72h default, strict Number parse, 30d clamp) +
  `WEB_PUBLIC_URL` envs; both order emails gained the localized
  View-your-order line (absent URL renders zero extra bytes — session-45
  pins survive; fail-open builder, guest bilingual gets EN+ID lines,
  authed stays EN-only); web receipt page + `api.getOrder` ride `rt`
  (URLSearchParams wire, percent-safety pinned); query-surface registry +
  swagger @ApiQuery updated; +2 suites/+37 tests (107/1479) incl. the
  stub-config inert-rung class caught at test time, live smoke 29/29 on a
  30-migration from-empty DB driving the REAL captured-email tokens
  through the ladder (expiry via a ttl=1 mint, status-email fresh-token
  unlock, ADMIN rung untouched), e2e `zz-magic-link` 4 new tests, full
  suite 130→134 green ×2 fresh-seed + timing gate OK.)

## Phase 15 — Mail truth, magic-link hardening & cache visibility (opened 2026-11-25, Phase 14 exhausted; from the Ops / Test / UX / Perf / Product evergreen loops)

- [x] Ops: mail delivery telemetry — `MailService.send` failures today vanish
  into a log line and a `best-effort` comment, so a dead SMTP relay is
  invisible between a support ticket and the log tail. Count per-channel
  attempts + failures in the metrics registry (additive `mail` totals on
  the ADMIN snapshot, like session 123's `throttled` shape), add an
  `email_delivery_failure` alert rule (failure share over a floor, env
  knob) riding the fold line + alert-scan exit codes, and extend the
  `SMTP_JSON_CAPTURE` rig so a live smoke can force the failing-transport
  arm. Unit + live smoke. (2026-11-25, session 134; registry mail
  dimension — confirmation/status/general attempts+failures GLOBAL-only
  like `throttled` (restaurant key-set pins untouched), MailService
  channel arg + `MAIL_FAILED {json}` structured rejection marker,
  disabled transport counts NOTHING; ALERT_EMAIL_MIN_ATTEMPTS=5 floor +
  ALERT_EMAIL_FAILURE_PCT_MAX=50 ceiling (0 legal), rule 7 SEVENTH
  ERROR-severity and fully SNAPSHOT-DERIVED so the fold line + the real
  alert-scan ride it with ZERO extra wiring; `SMTP_JSON_CAPTURE=fail`
  failing-transport rig arm; 107 suites/1504 tests (+25), live smoke
  32/32 on a 30-migration from-empty DB across THREE boots — fail arm
  fires the rule ALONE with exact per-channel arithmetic + scan exit 1,
  success arm quiet at observed 0 + scan exit 0, disabled arm all-zeros
  "not evaluable".)
- [x] Test: magic-link token-structure fuzz sweep — session 132's proof-param
  doctrine applied to `?rt=`: property sweep (seeded rng + the existing
  fuzz harness) over structural mutations of a real token (charset, bit
  flips, truncations, segment swaps, expiry tampering) asserting constant
  outcomes — the valid token ALWAYS unlocks, EVERY mutation answers the
  byte-identical canonical 404, and nothing 5xxes through the real pipe
  + filter (extending receipt-magic-link.http.spec.ts).
  (2026-11-25, session 135; six seeded families × 40 mutations over the
  REAL HTTP ladder, verdicts pinned to AGREEMENT with the pure verifier
  oracle — probe-established truth is that Node's lenient base64url
  decoding admits EQUIVALENT ENCODINGS of the same digest (trailing `=`,
  skipped non-alphabet injections in the SIG segment, an exactly-4
  last-char malleability group over the 2 unused bits) which live 200,
  while payload-side never does (HMAC over the raw string) and the
  raw-vs-encoded `+` mirror splits both ways — the blanket "every
  mutation 404s" claim is honestly FALSE and the spec now says so;
  structurally-dead families (bitflip/truncation/segment-swap/
  unresigned-expiry) pin ZERO unlocks; every denial byte-identical
  canonical 404, zero 5xx; deterministic pins for dot-boundary shapes,
  the wire-invisible 4096 guard (4096/4097 indistinguishable) and
  clock-bound expiry; 107 suites/1516 tests (+12, spec-only) + live
  smoke 21/21 on a 30-migration from-empty DB driving the REAL
  captured-email token through the full app incl. equivalence arms;
  web/e2e delta 0 — evidence-only increment.)
- [x] Product: one-click pay from the magic link — session 133 made guests
  VIEW the receipt from their email, but payment stays bearer-only by
  design (session 43's sign-in hint): an unauthenticated email recipient
  still cannot pay. Decide explicitly: either extend `POST /payments` +
  capture reads to ride the `rt` rung (the token is the customer's own
  checkout capability — the ladder question is whether a VIEW capability
  may transact), or record the refusal in ARCHITECTURE with the reason
  (capability tiers: read vs write). Whichever ships: specs + live smoke
  + e2e + EN/ID copy for any new panel state.
  (2026-11-26, session 136; DECISION = SHIP with a tier: rt pays GUEST
  orders only (strictly narrower than the session-38 "any signed-in user
  may pay a guest order" rung), owned orders keep rt at VIEW — mailbox
  access never becomes money access on an account (ARCHITECTURE decision
  paragraph). `PaymentAccessGuard` (bearer attempt never downgraded;
  presence-only admission; anonymous-without-rt keeps the byte-identical
  401), service ladder verifies the HMAC against the LOADED row in memory
  (never a SQL predicate), rt rows carry no payer id, capture settles only
  rt-created rows, every denial the canonical 404 (session-135 baseline
  preserved); swagger ops move to the optional-bearer list; +2 suites/+36
  tests (109/1552) incl. a wire suite proving the money POSTs carry no
  Authorization header, live smoke 37/37 driving REAL captured-email
  tokens with the confirm-gate flip pinned both ways (402 unpaid → 200
  after magic-link payment); web panel pays guest orders off the same
  token (tier denial collapses honestly to the sign-in hint), one new
  `Order.rtPayNote` EN/ID key; e2e 134→137 green ×2 fresh-seed + timing
  gate OK; bundle: +42 B uniform shared-chunk class +195 B page-local,
  all seven rows re-adopted IN-PATH A/B.)
- [x] UX: receipt offline resilience — the PWA worker (session 59) caches
  the app shell but a placed-order receipt vanishes when the network
  drops mid-view. Cache the LAST successfully fetched order row per id in
  localStorage (rendered with an honest "cached" banner reusing the
  PortalLoadFailed furniture doctrine), EN/ID + e2e with network-offline
  emulation. (2026-11-26, session 137; success views persist per-id in
  `lib/order-cache` (cap 10, shape+id guards), the page's whole success view
  extracted verbatim into client-capable `ReceiptBody` (ONE source; SSR HTML
  unchanged) with `persist`/`offline` props — the cached restore gates the
  live-API islands OFF, `CachedReceiptFallback` renders banner+savedAt clock
  or the shared `api-offline` card (never the not-found lie; 4xx keeps the
  byte-identical denial card — no-oracle not widened), /account deletion
  clears device copies; 3 Order keys EN/ID; API delta 0 (109/1552); curl
  smoke 5/5 live + 4/4 down + 4/4 4xx on a REAL API kill; persistent-profile
  browser proof 9/9; e2e `zz-receipt-offline` (mid-suite API kill/restart,
  28 assertions incl. ID locale), suite 137->138 green x2 consecutive
  fresh-seed; bundle /orders/[id] +2905 in-path A/B, row re-adopted.)
- [x] Perf: HTTP-cache hit-rate visibility — the session-103 store serves
  200s/304s invisibly: k6 can measure it but the ADMIN dashboard cannot.
  Additive `cache` totals (hits/stores/evictions, 304 revalidations) on
  the global metrics snapshot + a small card row on `/admin` traffic panel
  (never on the OWNER rung — session-85 rule), specs + curl smoke.
  (2026-11-26, session 138; CLOSED-set four counters on the GLOBAL totals
  — third application of the throttled/mail shape rule, restaurant view
  never carries the key; ONE producer per class: middleware branches own
  hits/stores/revalidations via optional `onCacheEvent`, the store's
  `onEvict` owns evictions, `HttpCacheService` wires both — fold line
  inherits with zero extra wiring; `recordCache` no-ops a stray key (no
  NaN-pollution of the pinned shape); disabled TTL=0 counts NOTHING;
  swagger `MetricsCacheTotalsResponse` ADMIN-only; web strip PRESENCE-GATED
  on `totals.cache` (6 Portal keys EN/ID, type-only api.ts additions);
  +12 tests (109/1564) incl. exact ladder + ttl=1 stale arm + cap=1
  eviction ladder; live smoke 15/15 on a 30-migration from-empty DB with
  hand-computed flood arithmetic (502 stores/2 evictions, re-miss 503/3),
  fold grep, second ttl=0 boot zeros, owner key-absence, zero 5xx; e2e
  139/139 green x2 fresh-seed + timing gate OK; bundle uniform +9 B
  in-path A/B, all seven rows pre-funded (CI confirms).)

## Phase 16 — Cache truth, offline depth & write-side sweeps (opened 2026-11-26, Phase 15 exhausted; from the Ops / Perf / UX / Product / Test evergreen loops)

- [x] Ops: cache-saturation ALERT rule — session 138 made hits/stores/
  evictions/revalidations visible but nothing PAGES on them: a store pinned
  at the 500-entry cap (evictions climbing every request) silently degrades
  the zero-SQL promise. Add rule 8 `cache_saturation` to the
  snapshot-derived engine (evictions vs an env floor, warning severity like
  `route_key_overflow`; 0 legal, garbage→default, never crash-boot) riding
  the fold line + `ops/alert-scan.sh` exit codes with ZERO extra wiring,
  `GET /admin/alerts` round-trip pin, unit matrix + live smoke firing the
  rule ALONE (session-123 arms recipe).
  (2026-11-26, session 139; rule 8 reads `totals.cache.evictions` STRICTLY
  above `ALERT_CACHE_EVICTIONS_MAX` (default = MAX_HTTP_CACHE_ENTRIES 500 —
  evictions are pure overflow, a store that fits NEVER evicts);
  snapshot-derived like session 134 so pull + fold + scan inherit with zero
  consumer changes; absent tallies honestly not-evaluated. Live smoke caught
  the one real wiring gap (service config.get() map missing the knob line —
  inert knob under green units) and a NEW drift guard pins all nine ALERT_*
  mappings by sentinel probe; 8 matrix tests + scan ride test
  (109 suites/1574, +10); live smoke 24/24 on a 30-migration from-empty DB
  — tightened-0 arm fires ALONE on exact 503-stores/3-evictions flood
  arithmetic with fold line + scan exit 1, default-500 arm stays quiet on
  the SAME flood, garbage-knob arm falls back without crash; web/e2e delta
  0, swagger ops 78 unchanged.)
- [x] Perf: honest cache hit-RATE — session 138 left the denominator
  uncounted (a derived rate needs an `eligible` counter: whitelisted
  anonymous GETs that ran the handler = the misses the store could have
  served). Add the 5th counter at the capture branch, mirror it in the
  web type + a derived `x of y served from cache` line in the strip, and
  re-pin the exact-arithmetic ladders (unit + integration + live).
  (2026-11-26, session 140; fifth CLOSED counter `eligible` recorded ONCE
  at the middleware capture-branch entry (whatever the handler finally
  answered — 200 capture, stale 304, 4xx passthrough); bearer/POST/HEAD/
  sub-path/ttl=0 count NOTHING, so `stores <= eligible` holds by
  construction and the honest served-from-cache rate is hits/(hits+
  eligible) with fresh-store 304s deliberately outside the ratio (they
  deliver no body). Snapshot + fold line + alert rule 8 inherit the key
  with zero consumer changes; swagger ADMIN model gains `eligible`; web
  `lib/api.ts` gains OPTIONAL `eligible?` (honest absence on a pre-140
  wire) + TrafficPanel a presence-gated `traffic-cache-rate` line "x of y
  served from cache" + 1 Portal EN/ID key. No route/DTO/migration change
  (ops stays 78). 109 suites/1575 tests (+1, every exact ladder RE-PINNED
  not loosened + a new 4xx-passthrough test), live smoke 27/27 on a
  30-migration from-empty DB across TWO boots (boot-1 exact-object jq pin
  per request; boot-2 ttl=2 stale arm eligible 2 + fold-line grep), e2e
  139/139 green ×2 fresh-seed incl. the 5-key wire pin + OWNER-rung
  strip-absent test + timing gate OK; bundle: local A/B measured −2 B but
  the CI gate read uniform +4 (session-132 class) — five rows re-adopted
  to the run's exact numbers, /orders pair absorbed it in headroom.)
- [x] UX: FULLY-offline receipt restore — session 137 covers the API being
  down while the web server answers; the deeper case (browser cannot reach
  the web server at all) today loses the receipt even when the device
  holds a copy: teach the offline app-shell path to surface the
  `lib/order-cache` banner + saved copy for `/orders/<id>` URLs. Playwright
  `context.setOffline(true)` proof, EN/ID, no new server round-trips.
  (2026-11-27, session 141; `OfflineRestoreIsland` on the `/offline` shell
  reads the REAL location (SW serves the shell with the receipt URL in the
  address bar) and restores through the SAME `CachedReceiptFallback` (two new
  OPTIONAL props — server-branch defaults byte-identical) with document-reload
  retry; `sw.js` CACHE v2 + install-time pre-cache of every `/_next/static`
  chunk the shell documents reference (the shell HYDRATES offline);
  restore-miss keeps the generic card (new `offline-shell-card` testid),
  catalog-at-cache-time locale caveat pinned by an online slot re-warm in the
  ID leg; zero message keys, API untouched; e2e 140/140 green x2 fresh-seed
  incl. the new `zz-offline-shell-receipt` spec; bundle `/orders/[id]` row
  adopted to local 163410 then re-adopted to the CI gate's exact 163454.)
- [x] Product: magic-link capability in the PUSH payload url — session 133
  put the `?rt=` token in receipt EMAILS; pushes still land on the bare
  receipt URL and rely on the session surviving the app switch. Attach the
  same minted token to the order-status push payloads (guests have no push
  subscriptions — signed-in only), pin expiry/tier behavior against the
  session-136 money ladder, live smoke on the captured token.
  (2026-11-27, session 142; ONE mint per notification event now feeds both
  channels — push url `/orders/:id?rt=<token>` byte-identical to the email
  link's, fail-open no-secret arm keeps the bare legacy payload, guests +
  `orderPushEnabled=false` never see a token leave the process; new
  `PUSH_JSON_CAPTURE` rig (SMTP twin, zero network, `PUSH_CAPTURED {json}`
  lines, config route stays honest); +6 tests 109/1581 — same-mint,
  order-binding, TTL-1 alive/dead via injected now, 3 rig cases; live
  smoke 35/35 on a 30-migration from-empty DB driving the REAL captured
  push tokens through the live ladder: bearer-less unlock 200, tampered/
  foreign/expired-live-mint all the byte-identical canonical 404,
  `POST /payments?rt=` on the OWNED order stays 404 (session-136 money
  tier untouched), zero-write deltas, zero level-50 log lines; web delta
  0 by construction — the page already rides `?rt=` and the SW keeps
  query strings.)
- [x] Test: write-side property sweep — session 135's constant-outcome
  doctrine applied to `POST /orders`: seeded-mutation sweep over real
  bodies (option-choice sets, promo codes, qty/stock edges, address shape)
  through the real pipe + filter asserting ONLY canonical outcomes
  (201/400/401/403/409 + the exact error-code set), zero 5xx, and
  write-nothing on every denial (row-count deltas vs the seeded baseline).
  (2026-11-27, session 143; `order-create-sweep.http.spec.ts` — real
  controller/service/pipe/filter over live HTTP with a transaction-faithful
  fake (buffered save + stock journal rolled back on throw) so "denial
  wrote nothing" is executable. Canonical set is {201,400,404,409,413}, not
  401/403: the route is guest-allowed with OptionalJwtAuthGuard (junk
  bearer → guest 201) and has no role gate — noted honestly. 18 tests
  including a 240-case deterministic mutation sweep (seed 0x09D5) over
  option sets, promo codes, qty/stock edges, address shapes, raw transport
  bodies (empty/null/non-JSON/prototype/duplicate-key/malformed/oversize),
  driving a real MenuOptionService. TWO live-500-class bugs caught by the real DB
  that the unit mocks passed: (1) a GONE dish answers the canonical 404
  `MenuService.findByIds` count-guard BEFORE the pricing loop (the harness
  initially conflated it with the 400 not-available — corrected faithful);
  (2) a NON-uuid `menuItemId` reached `In([...])` on the uuid PK → pg
  22P02 500 — fixed by an `@IsUUID` pipe rung (400, message pinned). Also
  `ErrorFormatFilter` now maps transport 4xx (raw-body PayloadTooLarge 413)
  to the canonical envelope at the transport status instead of sanitizing
  to a misleading 500. +19 tests 109→110 suites/1581→1600; live smoke
  84/84 on a 30-migration from-empty DB: 3 201s vs 17 denials each
  byte-asserted zero-write on orders/order_items/promo_usages deltas,
  over-stock 409 keeps stock, exact-stock drains to 0, promo ledger +1,
  restaurant-404 envelope byte-identical, malformed JSON→400, oversize→
  413, non-uuid dish→400, zero level-50 log lines.)
- [x] Perf: query-logger + EXPLAIN audit of the ORDER reads — session-79's
  method never ran on `GET /orders/my` (status filter + pagination +
  items-load) or the owner inbox list: prove constant statement shape,
  index-served status/createdAt paths, no N+1 on order items; findings in
  docs/PERFORMANCE.md + contract specs, fix what the logger catches.
  (2026-11-27, session 144; audit verdict: `/orders/my` + driver inbox are
  CONSTANT 3 statements (volume-doubling proves it) with backward
  `IDX_orders_userId_createdAt`/`IDX_orders_restaurantId_createdAt` page
  scans — no N+1, session-32 indexes suffice, composite (userId, status,
  createdAt) deliberately NOT added. The owner inbox answered 14/request: the gate ran
  the full restaurant DETAIL read (6) because `getOwnedRestaurant` called
  the public findOne, and SIX per-status repo counts each emitted
  `COUNT(DISTINCT) LEFT JOIN order_items` (eager `Order.items` rides plain
  counts — 287 buffers + a full order_items seq scan EACH). Fixes, all
  response bytes proven IDENTICAL old-dist vs new-dist on the same
  inflated DB: new `RestaurantsService.findOrderScope` one-projection read
  for the gate + create pricing (create 16→12); `findForRestaurant` 14→4
  via one index-only `GROUP BY status` (8 buffers, 0 heap fetches) serving
  BOTH zero-filled counts AND total; `findMine`/`findForDriver` split
  findAndCount into find + join-free `COUNT(1)` QB (count 8,073→188
  buffers measured). Perf contracts executable: fake repos LOUDLY reject
  findAndCount/count on the audited methods; findOrderScope pinned to one
  projection read, zero embeds. 110 suites/1602 tests (+2), live A/B smoke
  byte-identical envelopes + e01 empty-page shape 2, findings + EXPLAIN
  tables in docs/PERFORMANCE.md, e2e delta 0 expected (API-only, contract
  byte-pinned).)

## Phase 17 — Status-write truth, eager audit & owner digests ✅ complete 2026-11-30 (opened 2026-11-27, Phase 16 exhausted; from the Test / Perf / Product / UX evergreen loops)

- [x] Test: write-side constant-outcome sweep on the STATUS transitions —
  session 143's template (`order-create-sweep.http.spec.ts`) applied to
  the four PATCH status routes (owner portal, admin, customer cancel,
  driver): canonical outcome set {200, 400, 402, 404, 409} with the
  payment-confirm gate ON, zero-write deltas + `order_status_audits`
  invariants on every denial, illegal-flow edges never half-writing
  timestamps. (2026-11-27, session 145; `status-write-sweep.http.spec.ts`
  35 tests — per-route canonical sets pinned {200/201,400,401,402,403,404}
  family-wide, 409 proven ABSENT on every status route; tx-faithful fake
  runs the REAL restock CAS SQL; rung precedence (guard > parser > pipe >
  role > restaurant gate > order scope > flow > payment gate) proven with
  call-count evidence; audit-chain REPLAY end-invariant on a seeded 320-
  case sweep; sweep sensitivity proven by a reverted save-before-gate
  injection; 111 suites/1637 tests.)
- [x] Perf: eager-relation inventory — session 144 proved `Order.items`
  `eager: true` rides a `LEFT JOIN order_items` into EVERY plain repo
  find/count (counts now route through QueryBuilders). Inventory the
  remaining sites (receipt `findOneForViewer`, admin lists, restock
  paths), decide per site: keep (response embeds items anyway) or flip to
  explicit relations, byte-pinned A/B for every swap; record the verdict
  in docs/PERFORMANCE.md. (2026-11-28, session 146; probe-pinned the opt-
  out shapes — count->COUNT(1), findOne 2->1 stmt, NESTED eager on review
  relation reads, save() cascade-diff 8->5 stmts — then flipped admin
  overview (7 eager counts -> ONE join-free GROUP BY QB), payments
  intent+capture, all reviews reads, status-notice email read, stale
  sweep (also kills per-save cascade diffs), GDPR guard counts; receipt/
  history/inbox/mutation reads KEPT (responses embed items); LIVE OLD/
  NEW A/B on 3,010-order scratch DBs: zero order_items lines in every
  flipped window, 9/9 response bodies byte-identical; contracts pinned in
  6 specs; 111 suites/1642 tests.)
- [x] Product: owner daily digest email — yesterday's orders, revenue
  (cents), and top dishes per owned restaurant through the existing
  `MailService` + an `ops/` cron runner (stale-sweep pattern);
  `SMTP_JSON_CAPTURE=1` live smoke (sessions 122/134 rig) asserting
  EXACT one-mail-per-owner-per-day, zero-mail-for-no-orders, and the
  fail-arm tally. (2026-11-28, session 147; shared core
  `notifications/owner-digest.ts` + standalone runner
  `src/scripts/owner-digest.ts` + `ops/owner-digest.sh` + systemd timer;
  exactly-once via `owner_digest_logs` UNIQUE (ownerId, digestDate)
  claim ledger (sentAt stamp, fail-then-release retry, stale-claim
  take-over); MailService.send now resolves 'sent'|'failed'|'disabled';
  opt-out + zero-orders owners write NOTHING; live smoke 51/51 on a
  scratch DB incl. psql-derived per-section revenue/dish cross-checks;
  112 suites/1670 tests.)
- [x] UX: order-history date-range filter — `from`/`to` query params on
  `GET /orders/my` (query-surface-audit REGISTRY entry mandatory per the
  session-87 rule; closed-range validation, clamped bounds) + web
  quick-pick chips EN/ID + e2e; history stays index-served (same
  (userId, createdAt) scan the audit measured). (2026-11-28, session 148;
  `ListMyOrdersRangeDto` SUBCLASS so the owner/driver inboxes strip the
  params on the wire AND in the docs; DI-free `list-date-range.ts` owns
  the closed rule (inverted 400 BEFORE any query, blank = unset) and ONE
  closed-operator dialect (between/moreThanOrEqual/lessThanOrEqual)
  consumed by BOTH the paged find and the join-free COUNT — total can
  never out-describe the page; DEFAULT plan proven on
  IDX_orders_userId_createdAt; registry + subclass DTO-completeness +
  three must-evidence regexes; web: 4 aria-pressed quick-pick chips
  outside the tabs widget, per-request `from`, honest
  "No orders in this period" + show-all escape, 7 Portal keys EN/ID;
  113 suites/1688 tests (+1/+18), live smoke 25/25 on a 31-migration
  from-empty DB with psql-derived exact arithmetic, e2e 140→144 green x2
  fresh-seed + timing gate OK; bundle: uniform +17 catalog class + 283
  page-local, all seven rows pre-funded.)
- [x] Product: "buy again" — history + receipt action that revalidates the
  saved cart lines server-side against the CURRENT menu (gone dishes,
  price deltas, option choices still legal, stock) and folds into the
  web cart; API helper + toast copy EN/ID + e2e. (2026-11-28, session 149;
  `GET /orders/:id/buy-again-plan` — receipt ladder as the gate
  (findOneForViewer FIRST: bearer/email-proof/rt; denied bodies live-proven
  byte-identical with unknown-id 404s, zero menu reads before the gate);
  DI-free core `orders/buy-again.ts` mirrors the session-107 client rungs
  rung-for-rung (moved dish = gone, merge-by-lineKey, 50-cap clamp) PLUS
  the drift rung: per-line snapshot-vs-current unit prices and plan-level
  totals, integer cents; non-throwing `MenuService.findExistingByIds`;
  contracts: +1 swagger op (SUCCESS pin 81), REGISTRY entry with ladder-
  delegation must-evidence + inherited SQL forbids, uuid sweep; web
  button SERVER-FIRST with the client ladder as fallback (never a dead
  button; fallback honestly reports no drift), drift reports in a new
  panel section and BLOCKS the auto-route while lines still ride at
  today's prices, 3 OrderAgain keys EN/ID; 114 suites/1716 tests (+1/+28),
  live smoke 45/45 on a 31-migration from-empty DB with psql-derived
  exact arithmetic incl. zero-write deltas, e2e 144→148 green x2
  fresh-seed + timing gate OK; bundle: uniform +47 catalog/chain class
  + 330 page-local on the order routes, all seven rows pre-funded.)
- [x] Test: query-logger audit of the REMAINING list surfaces — admin
  orders list, favorites, reviews feed, owner menu list (session-79/144
  method: bracketed windows on an inflated scratch DB, constant-shape
  proofs, EXPLAIN for index paths, contract specs for whatever the
  logger catches). (2026-11-30, session 150; rig inflated 4,010 orders
  + 8,020 order_items + 4,003 reviews + 1.5M favorites + 155,827 menu
  rows, log_statement='all' before boot, marker-bracketed windows
  matched constant 13/1/4/2 across three scales pre AND post fix; three
  indexless sorts caught + fixed (IDX_orders_createdAt 4.48->0.18ms,
  IDX_user_favorites_userId_createdAt 20.7->9.7ms, reviews single-col ->
  (restaurantId,createdAt) composite page arm 4.2->0.19ms) + the
  findAndCount count arm caught riding both relation joins despite
  loadEagerRelations:false -> split into join-free COUNT(1) QB
  (5.1->1.27ms, live log proves zero JOIN tokens); menu = measured
  NO-CHANGE (planner refused the candidate composite at 0.65%
  selectivity); all four HTTP bodies byte-identical pre/post; drift
  gate REAL_DRIFT_LINES=0; 114 suites/1718 tests (+2 count-arm
  contracts with loud findAndCount rejection).)

## Phase 18 — Driver economics, private-read caching & upgrade truth ✅ complete 2026-11-30 (opened 2026-11-30, Phase 17 exhausted; from the Product / Perf / Ops / UX / Test evergreen loops)

- [x] Product: driver daily summary — delivered-job count, revenue in
  integer cents, and average accept-to-complete lead time for TODAY's
  assignments via `GET /driver/summary` (scoped strictly to the JWT
  subject, mirror the owner-digest money rules), web driver-portal card
  EN/ID + e2e. (2026-11-30, session 151; "accept-to-complete" pinned as
  deliveringAt→completedAt — the driver's own two edges, no assignment
  stamp exists on the order; one join-free aggregate (1 stmt live); seed
  gained FO-SEED4 as the demo driver's delivered job so the card is
  non-empty on a fresh seed; 114 suites/1724 tests, live smoke 26/26,
  e2e 151/151 green.)
- [x] Perf: authenticated private-read caching audit — /users/me/favorites
  and /reviews/my answer identical bytes between writes but ship
  uncacheable today; decide `private + ETag` per route (cacheTargetOf
  extension rules from sessions 103/125), measure the 304 collapse with
  an authed k6 replay leg, and pin the invalidation contract so a write
  can never serve a stale heart list. (2026-11-30, session 152; decided
  STORE-FREE revalidation — strong ETag over live bytes +
  `private, no-cache`, invalidation-true-by-construction (no version
  table, no per-identity store); third `revalidations` arm, `eligible`
  denominator kept pure; 10 specs, live smoke 31/31 incl. write-leg +
  cross-identity + query-logger handler proof; k6
  `load-test-private-replay.js` 268x304/134x200 exact 2:1, contract
  drift-pinned against the whitelist source.)
- [x] Ops: slow-statement capture — sample long statements
  (`log_min_duration_sample`) into an `ops/` report the alert-scan can
  consume; first-class the three session-150 plans as the regression
  floor (if any captured statement flips back to a Seq Scan over an
  indexed predicate, the report names it). (2026-11-30, session 153;
  `ops/slow-statements.mjs` — tail-reads the cluster log, literal-free
  template aggregation + LIVE EXPLAIN floor over the four audited
  predicates with index/soft-seq/FLIPPED verdicts, the audited index
  matched BY NAME so a dropped composite can't hide behind an unrelated
  index + Sort; `ops/enable-slow-sampling.sh` per-DB arm; alert-scan
  merges `slow_statements` and can force exit 1 over an HTTP-healthy
  verdict, unavailable never pages (history doctrine); +10 jest
  1734→1744, +9 node --test ops fixtures pinned to live-captured log
  shapes, live drill: 1301ms template fired, seed-scale soft-seq →
  6,010-order index, DROP IDX_orders_createdAt → named flip + exit 1 →
  restore green, alert-scan 3 legs green on the live API.)
- [x] Test: upgrade-path migration rehearsal — boot the API on a DB
  stamped at an OLD release (session-135 era baseline) and run the full
  chain forward against a seeded copy, proving every transform migration
  (session-147/149/150 included) applies to REAL data, not just empty
  schemas; record the drill in docs/BACKUP.md next to the restore drill.
  (2026-11-30, session 154; `ops/upgrade-drill.sh` + `npm run
  stage-migrations`: DB_A stamped+seeded by the BASE_REF release's own
  code (worktree), inflated to 510 orders / 63 reviews / 130 favorites,
  #31 applied ALONE, real digest rows written against the constraint
  shape, then #32 transform + #33 swap staged (23505 both shapes,
  ON CONFLICT arbiter resolves, rows+checksum survive, pg_constraint vs
  pg_index backing pinned); DB_B gets the whole tail inside ONE boot;
  CROWN: pg_dump -s of both diffs EMPTY vs a from-empty HEAD install;
  live API legs cross-checked vs psql (510/27/42/204), zero level-50;
  51/51 exit 0 after two harness burns fixed; jest 114/1744 delta 0.)
- [x] UX: favorites list polish — group the (unpaginated) list by
  restaurant with per-section headers, honest empty state, and an
  out-of-stock badge reusing the storefront pill; EN/ID + e2e state
  pins (no API change; the session-150 composite already serves the
  sort). (2026-11-30, session 155; `app/favorites/page.tsx` reshaped: a
  `groupByRestaurant` fold buckets the API's newest-first rows in
  encounter order (section = a restaurant's newest heart first, no extra
  sort, no API change), each section is a `<section data-testid=
  favorites-restaurant-group>` under an h2 linked restaurant name + a
  reused `Menu.dishCount` badge (zero new catalog keys — deliberate, so
  no shared-chain byte class), row titles drop to h3 and carry the
  storefront `StockBadge` pill (session 74) fed by the favorites read's
  own `stock`; honest empty card gets a `favorites-empty` testid;
  sold-out twin keeps its `add-sold-out` disabled control. `e2e/
  favorites-groups.spec.ts` 3 tests on fully intercepted payloads
  (read-only/seed-safe): EN groups + counts + pills + disabled Add, EN
  honest empty, ID localized chrome (Habis / Tinggal N lagi / N
  hidangan); full e2e 154/154 green on a fresh re-seed, API build + jest
  114 suites/1744 tests delta 0; CI bundle gate went red first-run
  (page-local import edge rides the shared chain: uniform +10 B
  in-path A/B), table re-adopted to the failing run's numbers,
  sanitizer scan clean.)

## Phase 19 — Owner money truth, disk floors & tracking depth (opened 2026-11-30, Phase 18 exhausted; from the Product / Perf / Ops / UX / Test evergreen loops)

- [x] Product: owner payout ledger — a `restaurant_payouts` append-only
  table (period start/end, gross Cents, commission Cents, net Cents,
  snapshot of the completed-order ids in the window) written by a manual
  ADMIN close-period route + `GET /restaurants/:id/payouts` OWNER/ADMIN
  read; money stays integer cents, commission is a restaurant-level
  `commissionBps` (integer basis points, migration with a 0..3000 CHECK)
  defaulting 0 so seeded/legacy rows are net==gross; ledger read reuses
  the join-free count idiom (session 144). No payout rail — internal
  accounting only. jest + live smoke (close → ledger rows → net math →
  re-close refuses double-count) + one e2e owner card.
  ✅ 2026-12-01 session 156: append-only ledger + ADMIN close (overlap-refuse under row lock, frozen cents triangle, DB CHECKs) + OWNER/admin read + ADMIN commission rate (select:false, never public) + analytics card + e2e; live smoke 46/46, full jest 1780 green, drift gate zero.
- [x] Perf: owner analytics cache-target extension — `/restaurants/:id/
  analytics` and the owner order-inbox list currently bypass the response
  cache; decide `private` + ETag per route against the session-103/125
  cacheTargetOf rules (write-through invalidation on the shared event
  bus so a new order can never serve a stale inbox), measure the 304
  collapse with an authed k6 replay leg, pin the invalidation contract.
  ✅ 2026-12-01 session 157: store-free revalidation arm (session-152
  pattern) extended with the owner pair — real templates are
  `/api/restaurants/:id/orders` + `/api/restaurants/:id/orders/analytics`
  (analytics nests under the inbox prefix); event-bus write-through
  INVALIDATION REJECTED as a decision record (live-bytes hashing is
  stale-304-free by construction; the collapse is bytes, never SQL —
  query-logger-proven); uuid-gated, SSE sibling `/orders/stream`
  strictly excluded; +8 specs (116/1788), live smoke 39/39 incl. real
  order-create + complete-ladder invalidation, k6 owner legs measured
  228 captures : 456 304s / 2,737 checks / 0 fails (PERFORMANCE.md).
- [x] Ops: log-retention & disk-floor alert — the PG16 cluster log and
  the slow-statements capture grow unbounded today; add a size-based
  rotation policy doc + a `disk_usage` alert rule to alert-scan (exit 1
  over a floor, unavailable never pages) with a live drill that fills a
  scratch mount past the threshold.
  ✅ 2026-12-01 session 158: premise corrected (Debian rotation EXISTS but
  is time-based — one week measured 141 MB raw); size-based policy =
  docs/LOGGING.md + ops/logrotate/foodorder-postgresql; probe
  ops/disk-usage.mjs (strict pct-ceiling + free-floor arms, 0/1/2, honest
  gap rows); alert-scan merges `disk_usage` behind the session-153
  side-read contract verbatim (unavailable never pages — live-proven);
  jest 116/1798 (+10), clean-env ops node:test 39/39, live drill 28/28 on
  a 34-migration scratch DB with a 20M tmpfs mount.
- [x] UX: order tracking map — the tracking page shows a status timeline
  but no delivery context; add a compact read-only Leaflet map (reuse
  the session-70 client-only chunk pattern, no clustering needed for one
  pin) plotting the restaurant and the drop-off address with the driver
  status badge, EN/ID chrome + a states-audit empty branch (no coords →
  honest note, never the offline card). No driver GPS today — static
  endpoints only.
  ✅ 2026-12-01 session 159: SCOPED-DOWN honestly — the model has NO
  drop-off coordinates anywhere (address book + order store free-text
  snapshots; no geocoder), so the card plots the restaurant pin (rides
  the receipt wire, ZERO extra API reads) + the drop-off as a TEXT line;
  a second pin would be fabricated geography. Status badge = existing
  short timeline words (no new status keys). New OrderRouteMap client-
  only pair (session-70 pattern, async chunk off First Load), empty
  branch for off-map restaurants (seeded Bowl House proves it live),
  offline restore skips the card; 5 catalog keys x2 locales (EN/ID
  e2e-proven), bundle table pre-funded +36 uniform (CI-BYTE-EXACT) / receipt re-adopted 165,312 after the +7 fix key;
  e2e tracking-map 3/3 green, full suite green x2 on fresh seed.
  - [x] Follow-up: drop-off PIN once the data model earns one — optional
    `latitude`/`longitude` on `delivery_addresses` (class-validator DTO
    bounds mirroring the restaurant CHECKs) + a coordinate snapshot
    copied onto the order at create + map the new field on checkout;
    the receipt card then plots both pins (fitBounds degenerate case =
    session-70 single-pin idiom).
    ✅ 2026-12-02 session 160: full loop shipped — migration 35 adds the
    nullable pairs on `delivery_addresses` + `orders.dropoff*` with the
    restaurant CHECK domains mirrored; the session-70 partner guard moved
    to `common/map-coordinates.ts` and now serves BOTH services;
    create/update DTOs carry the decorated bounds; the order snapshots the
    pair inside the unit of work (immutability live-proven: moving the
    book pin after create left the receipt snapshot untouched); the book
    form collects the pair (client mirror of the bounds, explicit
    both-null clears) and the receipt plots kitchen + drop-off with the
    session-70 degenerate-box rule. jest 116/1808 (+10), live smoke
    36/36 on a 35-migration scratch DB, drift gate zero, FULL e2e 161/161
    green x2 (+2 specs), bundle table prefunded +9 uniform / +62 receipt.
- [x] Test: flake-net — wire a bounded re-run policy for the three
  seed-absolute specs (admin/owner-analytics/zz-driver-portal) into the
  e2e job so a state-consuming failure re-seeds and retries ONCE, and
  add a CI annotation that names the re-seed (distinguishes a genuine
  regression from the suite-contract once-per-seed mutation the DEVLOG
  records); prove both arms locally (green pass + an injected stale-state
  that forces the re-seed-retry path).
  ✅ 2026-12-02 session 161: `e2e/flake-net.mjs` (pure decision table +
  injected runner) owns the CI e2e suite step; re-seeds + retries ONLY
  failures inside the guarded three, exactly ONE cycle; retry GREEN =>
  ::warning naming it a suite-contract rescue, retry RED => ::error
  GENUINE REGRESSION, anything outside the set fails fast. Dead-net
  completeness guard + 14 zero-browser selftests (CI runs them first).
  The retry report lands in results-attempt2.json and the canonical
  results.json is byte-preserved across the retry (the html reporter
  wipes the folder — caught live). Selftests 14/14, full arms A/B/C/D
  proven on the dev host; see DEVLOG.

## Phase 20 — Write-surface truth, integrity & remaining surfaces ✅ complete 2026-12-03 (opened 2026-12-02, Phase 19 exhausted; from the Test / Ops / Product / UX / Perf evergreen loops)

- [x] Test: write-side illegal-codepoint sweep — the session-84/87 contract
  ("public surface answers 2xx/4xx only, illegal codepoints never reach the
  driver") was gated on QUERY parameters only; request BODIES still carry
  raw strings to INSERT/UPDATE. Ground-truth first (reproduce live on HEAD
  dist before fixing): NUL in `POST /orders` `note`/`customerName` →
  driver `22021` → 500; lone surrogate → silent U+FFFD corruption. Fix as
  ONE choke point: a body-scoped pipe sharing the session-84 regex,
  registered BEFORE ValidationPipe in a single factory main.ts and every
  HTTP harness already share (spec==prod by construction); strip-before-
  validate so an entirely-junk required field becomes the ordinary blank
  400. Query side stays per-site (pinned oracles observe raw query values).
  Regression unit + HTTP sweep over the fuzz corpora; live smoke with the
  before/after driver repro + a register/login consistency leg (passwords
  strip identically both requests — collision class documented).
  ✅ 2026-12-02 session 162: `common/body-codepoints.ts` pipe + ONE shared
  regex, `registerGlobalPipes` factory now used by main.ts + all 18 HTTP
  harnesses; pre-fix 3x 500 reproduced live + node-pg temp probe pinned
  the U+FFFD mechanism; post-fix live smoke 16/16 on a 35-migration
  scratch DB (strip-exact rows, blank-400 collapse, zero driver errors,
  reply/address/register legs); jest 118/1828 (+2/+20), drift zero,
  `normalizeOrderNote` ships junk-only notes as NULL. ARCHITECTURE
  write-surface contract recorded.

## Evergreen seeds for the remainder of this phase (expand/replace freely)
- [x] Ops: nightly integrity audit — a cross-table invariant scanner
  (order without items, order_items pointing at foreign restaurants'
  dishes, promo_usages without its order, terminal status without its
  timestamp, payments without an order, reviews off non-completed orders,
  restock marker vs status) as `ops/integrity-audit.sh` + an ADMIN read
  route, following the stale-sweep/restock-repair runner precedents;
  exit codes like alert-scan (0 clean · 1 findings · 2 scan broken).
  ✅ 2026-12-02 session 163: `src/ops/integrity.ts` 10-invariant registry
  (the seven + restock marker split + the two money-ladder recomputes),
  one shared scanner behind `GET /admin/integrity` AND the cron
  (`ops/integrity-audit.sh` + systemd example, nightly 03:30);
  live smoke 38/38 on a fresh scratch DB incl. the exit ladder and
  route==script identity; jest 119/1844 (+1/+16).
- [x] Ops: fold the integrity audit into the ALERT engine — an ELEVENTH
  rule `integrity_findings` (totalViolations + a broken-probe veto of its
  own class) riding the session-134 registry-derived + session-109
  DB-backed observer patterns, so a nightly fire also lands on
  GET /admin/alerts and the verdict series instead of only the cron exit
  code (session 163 close-out note).
  ✅ 2026-12-02 session 164: NINTH engine rule (eleventh counting the two
  alert-scan side-read classes) — caller-supplied `IntegrityFindingsInput`
  (rules 4/6 doctrine) from the never-throwing `IntegrityFindingsObserver`
  running the SHARED `runIntegrityAudit`; violations STRICTLY above
  `ALERT_INTEGRITY_MAX` (default 0) fire ERROR, the broken-probe veto
  fires WARNING at zero readable violations and no ceiling silences it;
  rides the ADMIN route, every `alert_verdicts` row, the streak and the
  alert-scan exit-1 class with ZERO script changes (proven live). Fold
  line stays honest not-evaluated. jest 120/1857 (+1/+13; the session-139
  sentinel probe caught the inert-knob mapping class pre-push), live
  smoke 33/33 on a 35-migration scratch DB incl. alert-scan exit 1 and
  the DROP-TABLE veto arm.
- [x] Product: order cancellation reason — the four cancel paths today
  record actor/source in the audit but never WHY; add an optional reason
  code enum + free text on the cancel DTOs, store it on the order, show it
  on the admin order row; integer-safe, no money change.
  ✅ 2026-12-03 session 165: `OrderCancelReason` (8 codes) + nullable
  `cancelReasonCode`/`cancelReasonText` on the order (36th migration, CHECK
  domain); optional `CancelReasonDto` body on ALL THREE human cancel routes
  (customer POST cancel, owner + admin status PATCHes — status stays the
  query param, smuggled keys still whitelist-stripped); the stale sweep
  stamps `stale_timeout` inside the shared DI-free sweep (route == cron by
  construction); reason on a NON-cancel target 400s pre-write; blank text
  trims to NULL; erasure scrubs the text and keeps the code; admin overview
  rows + the /admin table render the raw code (data, like the role column —
  zero message-catalog churn); seed gives FO-SEED6 `out_of_stock`.
  jest 122/1876 (+2/+19), live smoke 41/41 on a 36-migration from-empty DB
  incl. the CHECK probe + integrity-recompute-clean over the whole flow,
  e2e 162/162 green ×2 fresh-seed, drift zero, bundle A/B byte-identical.
  - [x] Web: cancel-reason composer on the OWNER dashboard cancel button +
    the customer receipt cancel (the API accepts the body TODAY; both
    surfaces still send bare cancels) — pick list of the 8 codes + optional
    text, EN/ID, e2e pin.
    ✅ 2026-12-03 session 166: ONE shared `CancelReasonDialog` (full 8-code
    list + optional note, "no reason recorded" default = byte-identical
    BARE cancel) now gates both the customer history card (the old
    `window.confirm` is gone) and the owner dashboard card (`act()`
    intercepts the cancel target; forward actions unchanged); 15 keys x
    EN/ID; e2e 162->166 green x2 fresh-seed (round trip + dismiss-writes-
    nothing + owner rung + ID bare-default), 6-arm live curl ladder,
    bundle A/B uniform +134 pre-funded whole.
- [x] Test: stabilize the tail receipt/rt/offline family — CI run 234 (and
  one local CI-shape arm) saw a sliding-window flake class there
  (members move run to run: offline-shell/pay-magic/receipt-offline/eta/
  tracking vs magic-link/pay-magic), while the same trees read 162-166
  green in other arms. Prime suspect: the default 30/min/IP `orders`
  limiter under the suite's tail create-order cluster; suspects two: a
  surviving Playwright-booted API on :4000 serving a later arm with its
  boot-time secret. Options: raise RATE_LIMIT_ORDERS_MAX in the e2e
  webServer contract (rate-limit behavior stays in API specs, session-136
  doctrine), and/or add the receipt family to the flake-net guard set with
  the re-seed retry; pick ONE and prove it over the next few runs.
  ✅ 2026-12-03 session 167: picked the bucket raise (guard-set retry
  CANNOT fix this class — buckets are in-memory, a re-seed lands inside
  the same sliding window; survivor ruled out for fresh CI containers)
  and found the flake had TWO leak paths: the config webServer AND the
  zz-receipt-offline mid-suite re-spawn block (silently drifted —
  explains eta/tracking-polish staying in run-234's set); both carry
  RATE_LIMIT_ORDERS_MAX=100, a new CI-wired `boot-env-contract.test.mjs`
  pins the blocks equal (negative-control proven). Tightened-bucket arm
  reproduced the exact 429 signature (5 failed, run-234 membership),
  density measured 25/30 in one sliding minute, CI-shape full suite
  165/165 green x2 fresh-seed + timing gate OK, restart env verified live
  via /proc, jest 122/1876 delta-0. Confirmation window: next CI runs
  235+ expected green.
- [x] UX: a11y pass #3 on the remaining portal surfaces (driver status
  ladder keyboard flow, kitchen board touch targets under the session-83
  44px contract, menu dialog label wiring) mirroring portal-a11y pins.
  ✅ 2026-12-03 session 168: driver ladder is keyboard-driven — Enter
  advances preparing->delivering->completed with focus CARRIED across each
  rung repaint (caught+fixed the `disabled` focus-killer class: busy buttons
  are now `aria-disabled` + the advance guard), a polite
  `driver-live-region` mirrors own-action AND feed-driven moves reusing the
  dashboard's `announceMoved`/`word*` keys; cards are labelled groups,
  actions named `{label} for order {code}` (one new `actionAria` key x2);
  kitchen pill/refresh/switcher + PortalTabs + driver chrome all >= 44px;
  dish-dialog hints wired as accessible descriptions both modes (units,
  image URL, image file; no dangling ref in edit). e2e 165->168 green x2
  fresh-seed, in-path A/B uniform +25 pre-funded whole, jest delta-0.
- [x] Perf: statement-budget audit of `GET /orders/:id` (receipt detail)
  — rides eager relations today; apply the session-144/146
  `loadEagerRelations:false` / QB idiom wherever the response template
  embeds no items, verify with the query-logger recipe + EXPLAIN.
  ✅ 2026-12-03 session 169: audit FOUND the response embeds items (receipt
  line rows), so the joins are load-bearing — what the eager repo `findOne`
  forced was the DISTINCT-ids + IN-batch PAIR (2 statements per read, denied
  rungs included, one extra round trip); `loadReceiptRow` QB join collapses
  the whole ladder read to EXACTLY 1 statement (QBs do not ride eager
  relations). Live A/B on one 36-migration scratch DB, both dists:
  owner 200 2->1, denied proof 2->1, rt/delivery 4->3, buy-again 4->3,
  bodies byte-identical (jq -S), EXPLAIN: PK + IDX_order_items_orderId
  nested loop, no new scan class. Malformed id now 404s with ZERO reads
  (uuid guard before the QB), pinned. jest delta-0 (122/1876) with the
  chain shape pinned in 2 HTTP harnesses + ownership/buy-again specs;
  full e2e 168/168 green x2 fresh-seed; drift N/A (no entity/migration).
  Follow-up found: `next-statuses` still rides eager for a status-only
  template -> Phase 21 #1.

## Phase 21 — Receipt-path speed, mechanical pins & customer depth ✅ complete 2026-12-05 (opened 2026-12-03, Phase 20 exhausted; from the Perf / Test / Product / UX / Ops evergreen loops)

- [x] Perf: flip `GET /orders/:id/next-statuses` off the eager hydration —
  session 169's audit found `nextStatuses(id)` still loads the FULL order
  (items + restaurant, via `this.findOne`) to read ONE column (`status`).
  Apply the standing `loadEagerRelations:false` rule (or a status-only
  projection); verify with the query-logger recipe: the route must drop
  2->1 statements and the response stay `{next:[...]}` byte-identical.
  (2026-12-04, session 170; opt-out repo findOne + isUuid guard, 4 in-process
  pins, live OLD-vs-NEW A/B on a 36-migration scratch DB: 2->1 on all four
  status legs, 0 statements on malformed, byte-identical bodies; jest
  122/1880 +4)
- [x] Test: make the session-169 statement budgets MECHANICAL — the receipt
  QB-single-join and next-statuses flips were proven by a manual live A/B;
  add an in-process statement-count harness (query counter around the real
  DataSource) so `GET /orders/:id` regressing back to a 2-statement repo
  read fails jest, not just the scratch smoke.
  (2026-12-04, session 171; `receipt-statement-budget.http.spec.ts` —
  real DataSource (self-applied migration chain via `migrationsRun`) +
  real controller/pipes/filter over live HTTP, statement counter attached
  as the TypeORM logger with per-request `window()` slices: 1 joined
  statement on all four receipt rungs incl. both 404 denials (SQL pinned
  to carry BOTH LEFT JOINs), 1 join-free SELECT on next-statuses, ZERO
  statements on both malformed-uuid 400s; a CONTROL test measures the old
  eager `findOne+relations` shape at EXACTLY 2 on the same connection so
  a dead counter can never pass vacuously; api CI job gained a
  postgres:16-alpine service + DATABASE_URL export, and an always-on
  wiring test FAILS any CI=true run missing it; negative-tested live —
  injecting the eager regression reddened exactly the 4 receipt pins;
  123 suites/1890 tests (+1/+10), no app-source change)
- [x] Product: cancel reason on the CUSTOMER side — session 165 shipped the
  code+text on the order and rendered it in admin surfaces only; the
  receipt/tracking card for a CANCELLED order still says just "cancelled".
  Show the localized reason (reuse the pick-list codes, EN/ID) on receipt
  + history cards + the confirmation email, no new API surface.
  (2026-12-04, session 172; ONE shared code->key map feeds receipt hero +
  history card + the cancelled-status email (EN glued Reason/Note lines,
  bilingual guests get both blocks, bare cancel byte-legacy everywhere,
  unknown tokens fall back raw); zero new API reads — the entity spread
  already carried the columns; jest +9 (123/1899), live smoke 23/23 with
  SMTP_JSON_CAPTURE mail legs, full e2e 168/168 green x2 fresh-seed,
  bundle A/B uniform +87 pre-funded whole)
- [x] UX: loading/empty-state pass on the tracking page's delivery embed —
  the session-119 countdown appears the moment an order flips to
  `delivering`; audit the flip frame (skeleton vs silent pop-in), the
  eta-null (estimate-less restaurant) and driver-unassigned shapes, and
  pin the honest states e2e-style like session 105's skeleton spec.
  (2026-12-04, session 173; flip frame = ATOMIC RSC swap + polite-region
  announce, no skeleton wanted — pinned LIVE for the first time; the audit
  gap was countdown staleness under wsUp — a 60s ETA tick in OrderLiveFeed
  (`data-eta-tick-sec` observable arm) now keeps the signed-in delivering
  page revalidating; driver-less and the full degraded copy ladder pinned
  e2e (live ladder + session-141 offline restore); full e2e 172/172 x2,
  bundle +59 B page-local adopted)
- [x] Ops: k6 receipt-ladder leg on the write ladder — the profile drives
  create/pay/status but never the POST-checkout reads the real client
  makes every order (receipt GET, next-statuses, buy-again); add the read
  legs to `ops/load-test-write.js` and record the new stmt/req baseline
  (the session-169 collapse means receipt reads should now ride at ~1
  statement/req under load).
  ✅ 2026-12-04 session 174: ladder is now 7 requests/iter (receipt +
  next-statuses + buy-again legs, paths/predicates ONE lib source pinned
  by the ops contract test incl. integer-cents + coverage + drift-identity
  negatives); query-logger proves the per-leg budgets EXACT on the live
  rig (1.00/1.00/3.00 stmt/req over 15-GET windows) and the load arm
  lands 16,110 stmts / 3,464 reqs = 4.65 stmt/req vs 7.11 on the old
  5-leg arm — reads added while per-iter cost FELL (35.6 -> 32.6).
  Cross-check exact 494/494/0, zero 429s, zero 5xx; perf-check.sh smoke
  re-ran GREEN over the new shape (29 iters = 205 reqs exactly);
  PERFORMANCE.md gained the new section + Run-it update; app source
  untouched (ops/docs only).
- [x] Test: error-envelope completeness sweep for the GET surfaces — every
  404/400/429 the receipt family answers must be byte-canonical (session
  169 proved it for the ladder; extend the CANONICAL_404/400 pin matrix
  to `/:id/payments`, `/next-statuses`, malformed-uuid + junk-token
  crosses per route) as a property sweep like session 132's.
  (2026-12-05, session 175; ONE shared live-socket harness over the full
  family — receipt / buy-again / next-statuses / payment-list + the money
  POSTs — with real guards, real UuidParam pipes and the real filter:
  malformed 10-shape x 4-route matrix (the ONE 400 everywhere an admitted
  caller can see shape; the anonymous payment-list rung answers the ONE 401
  for EVERY id — guard-before-pipe means no shape oracle exists pre-auth;
  a garbage bearer's 401 beats the pipe there, degrades to the pipe's 400
  on the optional-guard routes), shape-valid unknowns (upper/nil/v1/
  variant-c) -> the ONE 404 family, case-cross pins (upper path rides the
  ROW via uuid equality yet the rt rung denies — capability binds the
  exact id string), seeded 80-shape isUuid agreement + 60-mutation
  verifier agreement (deterministic equivalent-encoding arms unlock;
  denials byte-canonical; zero 5xx), router-404 path-echo boundary, and a
  drained-bucket 429 block (exact envelope + headers, throttle beats
  guard AND pipe, GET surfaces never throttle, reads never refill);
  corpus self-check arm after the first run caught two silent no-op
  mutations; jest 124 suites/1960 tests (+1/+61), live smoke 52/52 on a
  36-migration from-empty DB incl. the REAL Postgres case-fold proof;
  no app source touched — web/e2e/swagger deltas 0.)

## Phase 22 — Portal-rung parity, budget truth & order notes (opened 2026-12-05, Phase 21 exhausted; from the Test / Perf / Ops / Product / UX evergreen loops)

- [x] Test: portal-rung envelope parity — extend the session-175
  canonical-envelope doctrine to `GET /restaurants/:id/metrics` and
  `GET /restaurants/:id/payouts`: malformed-uuid x non-owner x OWNER-vs-
  ADMIN crosses, the same 400/403/404 byte-identity per class, and a
  mechanical pin that an OWNER-rung payload NEVER carries a global field
  (session-85's rule proven structurally, not by convention).
  ✅ 2026-12-05 session 176: one shared live-socket sweep with the REAL
  RestaurantsService/PayoutsService ladders — the NEW class: a wrong-role
  token 403s BEFORE the shape pipe (CUSTOMER/DRIVER see one 403 byte-
  string for every id, malformed or not); anonymous 401 and junk-bearer
  401 id-agnostic; admitted OWNER/ADMIN see the ONE 400, unknowns the ONE
  404 (admin bypass mints no oracle), foreign owner the ONE 403 distinct
  from the role 403; case flips ride the ROW (real Postgres uuid fold,
  live-proven) while the metrics echo canonicalizes; session-85 pins
  mechanical: exact key sets, no throttled/stored, zero foreign identity
  bytes in the serialized owner payloads, global strictly larger; 60-
  shape seeded sweep agrees with isUuid (self-check arm first), zero 5xx;
  jest 125/2000 (+1/+40), live smoke 32/32 on a 36-migration from-empty
  DB incl. the real payout ladder (close 201 gross == psql SUM, scoped
  rows, honest-empty arm).
- [x] Perf: bundle-budget portal coverage — the gate monitors the seven
  storefront routes while `/dashboard`, `/dashboard/analytics`, `/kitchen`,
  `/driver` and `/admin` ship chunks to no watchdog; measure their full
  ancestor chains CI-clean, adopt a table extension, wire the gate, and
  record the baselines in docs/PERFORMANCE.md (session-118 doctrine; the
  layout-chunk blind spot is already fixed there).
  ✅ 2026-12-05 session 177: five new table rows (`/dashboard`,
  `/dashboard/analytics`, `/dashboard/kitchen` — the roadmap's `/kitchen`
  shorthand is not a route — `/driver`, `/admin`), adopted from a
  deliberate-budget-1 CI probe (run 47491904386: web job RED on exactly
  the 5 portal rows = live gate-enforcement proof + all five
  `bundle-budget` annotations read anonymously with the portal rows led
  first; node 22.23.5 pin confirmed); gate needs no wiring change — it
  budgets whatever the table lists; local CI-clean cold build cross-check
  deltas +3..+8 B (kitchen −2), storefront rows measured 13 B UNDER their
  budgets in the same run (lineage stable, headroom kept).
- [x] Ops: persisted p95 trends — the p95 alert rule sees only the live
  histogram, so a restart silently zeroes the memory between snapshots:
  fold per-route p95 estimates into the `metrics_snapshots` payload,
  expose windowed per-route deltas on `GET /admin/metrics`, and give
  alert-scan a trend line (two consecutive snapshot deltas above the
  ceiling escalates the note, like session 112's streak). Unit + live
  smoke; no new table.
  (2026-12-05, session 178; window engine now estimates p95Ms per ROUTE
  delta histogram (rides the admin AND owner `window` blocks; the persisted
  payload already carried the cumulative per-route p95 + histograms, so the
  fold is read-side with zero write/schema change), `GET /admin/metrics/trend`
  serves oldest-first same-boot window pairs with chronic = trailing TWO
  consecutive windows strictly above the server-resolved ALERT_P95_MS_MAX,
  and alert-scan's third side-read merges `p95_trend`, escalates ok->alerting
  and bumps a "P95 TREND" page note (unavailable never pages;
  ALERT_SCAN_P95_TREND=off opts out; engine rule untouched, fold line and all
  existing verdict pins byte-identical); jest 125/2024 (+24), live smoke
  48/48 on a 36-migration from-empty DB incl. crafted chronic chain, garbage
  row, boot-boundary split and both scan arms)
- [x] Product: order notes at checkout — a customer instruction field
  (trim, length-capped, sanitized through the existing read-side set) on
  the order entity + migration + receipt display + kitchen-board card +
  driver handoff card + GDPR export allowlist, EN/ID; DTO decorator +
  unit + live smoke + e2e (money stays integer cents; notes never enter
  the pricing path).
  ✅ 2026-12-07 session 179: the FIELD body had shipped across sessions
  162+ (entity `note`, checkout textarea, receipt/kitchen/driver cards,
  GDPR export+erasure, EN/ID, trim+codepoint rung) — the item's MISSING
  clause was the length cap: only the transport 413 bounded a `text`
  column. Closed end to end: shared `ORDER_NOTE_MAX_LENGTH = 500` —
  `@MaxLength` on CreateOrderDto (pre-trim wire semantics + live-doc
  maxLength), entity `varchar(500)` via hand-written CapOrderNote
  transform migration (generator DROP+ADD version discarded), checkout
  textarea `maxLength={500}`. jest 126/2031 (+1 suite/+7: new DTO spec
  matrix + sweep boundary with the zero-write gate), live smoke 18/18 on
  a 37-migration from-empty DB (500→201 byte-identical + receipt echo;
  501→400 names the message, zero writes; padded→400; 500-wire trims to
  498 stored; raw-DB over-cap INSERT dies 22001 while at-cap lands; GDPR
  export includes the note; docs-json maxLength=500), full e2e 174
  passed (2 new zz pins: attribute + real-typing clamp; 500-char
  checkout→receipt round trip), drift gate zero-real, /checkout
  pre-funded +6 page-local.
- [x] UX: mobile bottom-bar keyboard pass on the checkout address +
  promo rungs — session-120's full-cycle Tab walks at 360x800 extended to
  the saved-address picker and the promo ladder (ring visible on every
  stop, sticky handle last, disabled CTA skipped while inert), EN/ID.
  ✅ 2026-12-07 session 180: zero product changes — the proof landed in
  `focus-skip-a11y.spec.ts` (2 new signed-in legs, EN + ID): the seeded
  Home/Office book pins the radio-group truth (ONE tab stop riding the
  CHECKED radio, ArrowDown moves focus+selection+prefill, edge-wraps, and
  the stop follows — proven by distinct address testids across walks);
  the empty-promo tail re-pins the disabled-Apply-skipped shape, typing
  one inserts exactly one button stop before the LAST sticky handle,
  Enter-in-input is the preview fold ($46.00 to $41.00 via the cap-free
  WARUNGHEMAT) never a submit, and every rung rings under both locales
  with byte-identical stop shapes; full e2e 176 passed x2 on fresh seed.
- [x] Test: guest-shaped k6 read arm — the write ladder models the
  signed-in client only (session 174's honest note); add a contactEmail/rt
  rung arm over the receipt + payment-list reads, record guest parity
  stmt/req in docs/PERFORMANCE.md, and pin the paths in the ops contract
  test like the 7-request family.
  ✅ 2026-12-07 session 181: `ops/load-test-guest.js` — setup creates 4
  anonymous orders and pays each once via the rt ladder (intent+capture,
  zero bearer), the iteration is PURE READ over the three guest legs
  (receipt-by-contactEmail, receipt-by-rt, payments-list-by-rt); rt minted
  client-side with the product's HMAC algorithm, the k6/Node dialect mints
  pinned BYTE-IDENTICAL plus source-drift guards on receipt-access.ts;
  paths ONE source in the lib, ~45 new contract-test pins (CI selftest
  line, 55/55 x2 incl. env -i CI shape); live rig: 15-GET MARK windows
  1.00/1.00/2.00 stmt/req (bearer receipt parity is EXACT; the 2-stmt
  payments list booked as Phase 23 #2) and deny rungs 1.00; load arm
  516 iters / 1,562 reqs exact arithmetic / 2,175 stmts / 1.39 stmt/req /
  3,097-of-3,097 checks / 0 throttled / DB truth exact (9 paid guest
  fixtures, 0 writes in iterations); jest 126/2031 unchanged, zero product
  diff; Phase 23 opened with the guest-arm gate fold as its first item.

## Phase 23 — Guest-arm gate, read folds & portal focus completion (opened 2026-12-07, Phase 22 exhausted; from the Ops / Perf / UX / Test / Product evergreen loops)

- [x] Ops: fold the GUEST read arm into the scheduled gate — perf-check.sh
  runs the write ladder only; add `ops/load-test-guest.js` as a second
  arm-aware scenario (analyzer rules for the guest summary shape:
  guest_reads>0 counter, p95 ceiling, fixture-count request arithmetic;
  DB truth: exactly GUEST_FIXTURES paid guest orders per run, orphans 0),
  keeping every existing write-ladder verdict pin byte-identical.
  ✅ 2026-12-07 session 182: `PERF_CHECK_ARM=write|guest|both` (default
  both) — the guest arm rides the same scratch instance AFTER the write
  cross-check; analyzer gains `--arm guest --guest-fixtures` (guest_reads
  == 3 x iters, http_reqs == iters*3+2+3*fixtures EXACT, shared p95/429/
  108 rules, write facts key-list pinned unchanged); guest DB truth via
  the bearer-ladder-impossible `userId IS NULL` window predicate;
  `PERF_CHECK_GUEST_FIXTURES` knob (1..12, garbage = pre-side-effect rig
  fail) threaded k6-env -> analyzer -> DB truth; worst-class verdict
  merge + both-arms `.reasons` (two live-caused harness fixes: sudo
  strips -e NAME env pass-through -> 0600 --env-file; last-analyzer-
  wins reasons -> merged); selftests 55 -> 67 green x2 incl. env -i;
  live gate green (28 iters write / 30 / 104 reqs guest exact) + red
  arm + write-only byte-identical + guest-only 6/6 knob arms all
  measured on the real rig; jest 126/2031 unchanged.
- [x] Perf: payments-list read fold — the guest rt leg costs 2 statements
  (session 181 measured: scalar order read in getOrderForPayment + the
  payments find); fold the access ladder + list into ONE round-trip the way
  session 169 folded the receipt detail, pin the budget in the
  statement-counter rig suite, and re-measure the leg in the guest arm
  (2.00 -> expected 1.00, docs table updated honestly).
  ✅ 2026-12-08 session 183: non-eager `order.payments` inverse relation +
  `loadOrderWithPayments` single QB join (never rides eager items); ladder
  decision extracted to ONE core `assertPaymentOrderAccess` consulted by
  both loaders (audit gate re-pinned with a count:2 call-site proof);
  strict wire parity (key-set + DESC pins); new real-DataSource budget
  rig: every rung EXACTLY 1 stmt, 400/401 ZERO, CONTROL old-shape 2; live
  MARK windows: rt leg 1.00 (was 2.00), bearer 1.00, deny rungs 1.00;
  jest 126/2031 -> 127/2039; ops selftests 67/67; drift gate zero-real.
- [x] UX: finish the busy-disabled -> aria-disabled conversion (the
  session-168 focus-killer pattern) on the surfaces still using native
  disabled while busy: dashboard inbox actions, dashboard menu rows, the
  OrderVerify confirm button and the MenuItemForm save button — each with a
  toBeFocused pin across the repaint, EN/ID.
  ✅ 2026-12-08 session 184: all five surfaces converted with the 168
  idiom (aria-disabled + aria-busy mid-flight anchor + handler guards);
  the cancel composer came along (same action flow) and its pins caught a
  SECOND live focus killer — the initial-focus effect keyed on [onDismiss]
  yanked the pick list back on EVERY parent re-render (split now).
  `e2e/helpers/fixtures.ts` gained the `holdRoute` harness; 4 new tests
  (portal-a11y +3, zz-forms +1), every leg proven RED against the old tree
  first, all 400/404-released so zero state moves; full e2e 176 -> 180
  green x2 consecutive fresh-seed + timing gate OK; jest 127/2039 delta 0;
  bundle: uniform +15 shared-CSS class + page-local on three rows, all 12
  re-adopted (CI-clean IN-PATH A/B), local gate green +4..+18.
- [x] Test: receipt-family envelope sweep part 2 — session-175's
  canonical-envelope doctrine covered GET /orders/:id; extend the live-socket
  class sweep to GET /orders/:id/buy-again-plan (bearer x proof x rt crosses,
  the SAME 404 family, no oracle widening through the plan body) and to the
  PUBLIC next-statuses route (anonymous malformed-uuid vs unknown vs junk —
  the pipe/guard ordering truth pinned for a no-auth route).
  — CLOSED 2026-12-09 session 185 (crash-stash recovery, verified): R2 60-
  combo ladder cross per fixture agrees with the pure OR-ladder oracle,
  denials = byte-identical C_404 + ZERO menu reads, 200s byte-identical
  across rungs; R3 credentials-inert sweep pinned against R4's guard-before-
  pipe precedence. jest 127/2039 -> 2050, spec-only, drift N/A.
- [x] Product: order-again on the guest receipt — the buy-again-plan API
  already answers on the contactEmail/rt rungs (session 149 ladder) but the
  affordance ships only on the signed-in history page; wire it into the
  verified bare-URL receipt page (cart fold with the plan's line/option
  selections, integer cents preserved), EN/ID, one e2e leg per rung, and the
  /orders/[id] bundle row pre-funded page-local.
  ✅ 2026-12-09 session 186 (premise ground-truthed: the affordance HAS
  shipped on the receipt since 107/127 and the bearer/proof rungs were
  already pinned by zz-order-again — the REAL gap was the rt capability
  never reaching getBuyAgainPlan, so a magic-link guest on an email-less
  order fell to the client ladder and lost the server drift/clamp reports).
  OrderAgainButton gained the optional receiptToken prop (threaded into the
  plan call; client method untouched — the option existed since 149),
  ReceiptBody forwards the page's ?rt=. Two new e2e legs (EN drift +
  option-fold at current cents, ID chrome), each proven RED against the
  pre-fix tree first; wire pins: plan request carries rt= and never a
  fabricated contactEmail=. e2e 180 -> 182 green x2 fresh-seed, timing gate
  OK; jest 127/2050 delta 0 (API untouched); bundle CI-clean IN-PATH A/B:
  ten rows byte-identical, /orders/[id] +21 and /orders/my +20 page-local,
  both adopted (165906 / 146400), local gate +44..+58 on all 12; drift N/A.

## Phase 24 — Receipt claim depth, guest-arm buy-again leg & busy-disabled wrap (opened 2026-12-09, Phase 23 exhausted; from the Product / Test / UX / Perf / Ops evergreen loops)

- [x] Product: claim-a-receipt upgrade — a magic-link guest who opens
  `/orders/[id]?rt=` (or verifies by email) gets a "save this order" rung:
  register with that same email and the new account adopts the order
  (history + favorites parity with the bearer ladder). Scope: ONE new
  authenticated-after-creation endpoint or a guarded userId backfill in the
  register flow, receipt-ladder proof REQUIRED (rt or exact contactEmail —
  the canonical 404 family applies), status-audit entry, EN/ID copy, e2e
  happy + denial legs, migration only if the backfill needs a helper column.
  ✅ 2026-12-09 session 187 (register-flow backfill chosen: ONE
  transaction = account row + DI-free `orders/receipt-claim.ts` CAS
  adoption (`userId NULL -> id`, normalized proof, LIMIT-200 cap, new
  partial guest-email index) + one `claim` audit row per order (from==to);
  register response stays constant -> no email-existence oracle; web
  client-gated claim card + /register ?email= prefill, EN/ID. jest
  127/2050 -> 128/2059 (+1/+9, THE FIX WAS FORCED BY THE LIVE SMOKE CATCHING
  A PARAM-SLOT BUG THE UNIT SPECS HAD PINNED — order uuid in the USER-FK
  slot -> register 500); live smoke 28/28 on a fresh 38-migration DB
  (adopt/skip/CAS/audit-exactly-2/bearer+proof parity/409-inert/CHECK-live);
  e2e 182 -> 184 green x2 fresh-seed (both legs RED-proven against the
  stashed tree first), timing gate OK; drift clean (entity-declared partial
  index + CHECK); bundle: only `/orders/[id]` +120, adopted 166026.)
- [x] Test: fold the buy-again plan into the k6 GUEST read arm as a fourth
  leg (browse -> receipt -> next-statuses -> payments exist today, budgets
  1/1/1 since session 183): mint the rt capability per iteration via the
  session-181 dialect (references/k6-guest-arm.md — byte-identity idiom,
  MARK-window traps), add the analyzer rule (guest_plan_reads>0, exact
  request arithmetic) without touching any existing verdict pin, and prove
  the 1.00 stmt/req budget in a live MARK window.
  ✅ 2026-12-09 session 188 (fourth leg rides its OWN `guest_plan_reads`
  counter + `plan_rt_ms` trend so the session-182 3x pin keeps its exact
  meaning; analyzer arithmetic `iters*4 + 2 + 3*fixtures` closed LIVE
  (30/134 smoke, 516/2,078 load, checks 4,129/4,129); honest premise
  correction: the plan leg measured **3.00** stmt/req in the 90-GET MARK
  rig — the SAME 3-statement handler session 174 measured on the bearer
  rung (rung parity is the real contract), denial rungs 1.00; the three
  ladder legs re-pinned exactly 1/1/1; selftests 67 -> 70; gate GREEN
  both arms, DB truth exact 4/4 + orphans 0, API/web source untouched.)
- [x] UX: finish the busy-disabled -> aria-disabled conversion APP-WIDE —
  the two sites still on native `disabled` while busy from session 184's
  inventory: the `/orders/my` per-card buttons (`disabled={busyId===order.id}`)
  and the addresses row buttons. Same recipe (aria-disabled + aria-busy
  anchor + handler guard), toBeFocused pins across the repaint EN/ID, watch
  the session-184 mount-choreography effect-split class; IN-PATH A/B with
  the uniform-class pre-fund (session 184 caught +15 on ALL twelve rows from
  new `aria-disabled:` tailwind combos — measure before adopting).
  ✅ 2026-12-10 session 189 (both sites converted — /orders/my card cancel and
  the addresses make-default/delete rungs now ride aria-disabled + aria-busy +
  in-handler `act()` guard, reusing ONLY already-compiled Tailwind combos (zero
  new CSS rules, zero message keys); new e2e zz-portal-busy-focus, 4 tests,
  RED-proven against the stashed tree via a scratch probe that fails on the
  CLASS reason (native-disabled button cannot hold focus mid-flight), then
  4/4 GREEN EN+ID both pages; full suite green x2 consecutive fresh-seed runs;
  IN-PATH A/B measured the session-184 uniform +15 recurring on all twelve
  rows DESPITE the zero-new-combos design (shared-chain module-id wobble —
  the A/B protocol earning its keep again) plus +15 page-local on /orders/my;
  all twelve rows adopted +15/+30, margins intact)
- [x] UX: close the busy-disabled class TRULY app-wide — session 189's
  repo-wide grep found more busy-driven native `disabled` sites than the
  session-184 inventory named. Sub-items split the work by shape; the
  dashboard/reviews feed refresh (`feedLoading`) is a pure site too.
  CAVEAT per site before converting: several MIX validity-driven and
  busy-driven conditions in one `disabled` expression (checkout promo Apply,
  cart, OrderAgain); the validity half must STAY native where a tab-order
  contract is pinned (session 180's "empty promo input -> disabled -> NO
  stop" e2e pins) — the honest shape there is condition-splitting, not a
  blanket swap.
  - [x] Pure-busy AUTH-FORM rung: login submit, register submit, the
    addresses edit-row + new-form Save buttons. 2026-12-10 session 190 —
    these pages had NO in-handler guard (the native attribute WAS the
    double-submit blocker), so guards landed first; register's guard sits
    BEFORE validate (a mid-flight re-validation's focus-first-invalid
    choreography is a focus-stealer of the session-184 class, pinned by an
    e2e leg that blanks a field mid-flight). zz-auth-busy-focus 4 tests
    (request-count no-op pins included), RED proven via an old-tree-locator
    probe (native `disabled` + focus drop, live); full e2e 188 -> 192 green
    x2 fresh-seed, timing gate OK; bundle A/B UNIFORM ZERO on all twelve
    rows — honest NO-ADOPT.
  - [x] Remaining PURE busy rungs: PayButton (`stage !== 'idle'`),
    ThemeSwitcher (`pending`), dashboard/reviews refresh (`feedLoading`),
    the account notify-toggle/delete rungs (`notifyBusy`/`deleting`),
    ReviewReplyComposer's clear-thread button.
    2026-12-10 session 191 — all converted on the session-168/184/189/190
    recipe (aria-disabled mirrors an in-handler guard — PayButton, loadMore
    and onDelete had none; ThemeSwitcher gained its first — aria-busy is the
    mid-flight anchor, testids added, ONLY already-compiled
    `aria-disabled:cursor-wait`/`opacity-50` combos, zero message keys).
    Honest premise correction: the reviews page's `feedLoading` drives the
    LOAD-MORE button, not the refresh (neither refresh button ever carried a
    native `disabled` — live-checked). zz-misc-busy-focus 7 tests (pay/
    theme/load-more/notify/delete + reply-clear EN/ID; every held leg
    releases a 400 — zero writes; theme's pending window widened by a 600ms
    delayed-continue on the server-action POST so the flip completes for
    REAL); 6/6 probe legs RED-proven on the stashed tree via old-tree
    locators (native disabled present + focus `inactive`; the bare
    'Delete reply' locator itself vanished mid-flight on the label swap —
    session-184 text-anchor ban re-proven); Playwright treats aria-disabled
    FORM CONTROLS as not-enabled, the re-click rung rides force:true
    (real browsers never block the click — the guard is the refusal);
    full e2e 192 -> 199 green x2 fresh-seed, timing gate OK; bundle A/B
    UNIFORM +37 on all twelve rows (the ThemeSwitcher edit rides the
    root-layout Header chain) + 31 page-local on /orders/[id] — all
    twelve rows adopted prior + delta, margins +4..+18 intact.
  - [x] Mixed validity+busy sites, condition-SPLIT shape (busy half to
    aria, validity half stays native where pinned): checkout promo Apply +
    submit, RateOrderCard, OrderAgainButton, LocaleSwitcher
    (`pending || locale === value`), account export
    (`status !== 'signedIn' || exporting`), composer submit,
    PushNotificationButton (`busy || unsupported || unavailable || blocked`
    — the header bell, found by session 191's sweep; the state-eligibility
    half is a genuine validity rung).
    MenuItemForm's remaining field-level `disabled={busy}` locks are NOT
    activated-button focus-stealers — rule on them deliberately, never on
    sight.
    2026-12-10 session 192 — all seven sites split on the recipe: in-handler
    guards first (five sites gained their FIRST guard — the native attribute
    had been the double-activation blocker), validity halves stay native
    where a tab-order contract is pinned (promo Apply keeps its empty-input
    native rung and NO testid — session-180's walk names that stop `button`),
    busy halves ride aria-disabled + aria-busy on testid anchors.
    LocaleSwitcher ships the documented deviation: its validity half
    (`locale === value`) flips UNDER the user's own focus at completion, so
    the whole expression rides aria — an old-tree probe proved the native
    form is the session-184 killer AT COMPLETION time (focus `inactive`).
    Header-level edits (LocaleSwitcher + bell) rode the session-191 uniform
    class again: IN-PATH A/B UNIFORM +34 on all twelve rows + page-local
    checkout +52 / orders/[id] +49 / orders/my +35 — adopted prior + delta.
    zz-mixed-busy-focus 10 tests (every held leg releases a 400 — zero
    writes, request-count + wire re-read pins); the rate-feed pin rides
    DELTAS after the first full run exposed zz-forms-a11y's real review
    upstream (harness premise, not a regression — recorded in DEVLOG).
    Full e2e 199 -> 209 green x2 fresh-seed, timing gate OK x2.
  CLOSED (sessions 190+191+192): the post-slice repo-wide grep proves every
  remaining native `disabled` expression is validity-driven BY DESIGN —
  AddToCartButton availability/sold-out rungs, dashboard pagination
  (`page <= 1` / `page >= totalPages`), `!selectedId`, and MenuItemForm's
  field-level input locks (the deliberate non-site: form locks, not
  activated-button focus-stealers).
- [x] Perf: `/orders/[id]` is the heaviest budgeted route (166039 B adopted
  — 166190 after session 192) — audit its first-load chunk list via the
  `bundle-chain` per-file listing and code-split the islands that don't need
  to hydrate at first paint (candidates: RateOrderCard, CancelReasonShown —
  OrderRouteMapView is already dynamic); every split must keep the SSR HTML
  DOM pins green (the receipt DOM every spec walks is server-rendered
  regardless) and earn a real row reduction in the in-path A/B, honest
  verdict otherwise.
  ✅ 2026-12-10 session 193 (chunk audit: RateOrderCard rode 5546 (8576 gz)
  and CancelReasonShown 5719 (5081 gz) in the route's initial chain.
  RateOrderCard now `next/dynamic` at the App-Router default `ssr: true` —
  SSR HTML unchanged, code verified OUT of the initial chain (lazy chunk
  1728 B gz fetched ONLY by the existing `{!offline && completed}` gate —
  session-90 render-gate doctrine). CancelReasonShown tried lazy, REVERTED
  on measurement: 320 B gz lazy chunk but only ~111 B of genuine relief,
  while the offline restore renders it CLIENT-side through a dead network —
  honest verdict, static stays. OrderAgainButton untouched (the offline-
  restore island). IN-PATH A/B (CI-clean arms): UNIFORM +19 B all twelve
  rows (webpack runtime chunk-map gains the lazy entry — the rides-
  everywhere class) + page-local −1024 on `/orders/[id]` (net −1005);
  table adopted prior + delta, `/orders/[id]` RATCHETS DOWN 166190 ->
  165185 locking the win as the new ceiling. Full e2e green x2 fresh-seed
  incl. the API-kill offline-restore ladder and every rate/cancel-reason
  pin; API delta 0, budget gate OK (+4..+18 margins).)
- [x] Ops: payment gateway seam — extract the mock gateway's intent/capture/
  refund behavior behind ONE `PaymentGateway` interface selected by config
  (behavior-preserving: response envelopes, payment rows and the k6 write
  ladder must measure byte-identical; no external SDK), pinning the seam
  with unit specs + the existing http harnesses so a real adapter (Stripe/
  Xendit) lands as a new implementation, not a surgery. Closes the Phase 5
  seed item's first, verifiable slice.
  ✅ 2026-12-11 session 194 (premise ground-truth: the interface + DI
  selection shipped with Phase 5 core, but the registry was a hardcoded
  `[mock]` array and NOTHING booted the real wiring — the "lands not as a
  surgery" claim had no executable proof. The seam is now REGISTRY-shaped:
  `GATEWAY_ADAPTER_CLASSES` is the one registration line,
  `paymentGatewayProviders(adapters)` (pure) assembles the
  `PAYMENT_GATEWAY_ADAPTERS` multi-token + the selection factory that names
  NO adapter; a new spec boots the real provider graph with a SECOND adapter
  (config-selected, registry-added, zero src/ references) and runs the FULL
  money ladder + every failure arm on it. Behavior delta: NONE — service,
  controllers, entities untouched. jest 128/2059 -> 129/2070 (+1 suite/+11);
  live smoke 34/34 on a fresh 38-migration DB incl. the three boot-config
  arms (default mock, ` MOCK ` tolerant, unknown -> fail-fast at boot naming
  the registry); k6 write ladder GREEN 29/205 baseline shape + guest arm
  GREEN — envelope/rows/counters unchanged; drift N/A, web untouched.)

## Phase 25 — Claim depth for signed-in viewers, seam boot guards, hydration audit & form-lock verdict (opened 2026-12-11, Phase 24 exhausted; from the Product / Ops / Perf / UX evergreen loops)

- [x] Product: receipt claim for ALREADY-signed-in viewers — session 187
  landed the register-flow adoption and HID the claim card for signed-in
  viewers, and its close note named this follow-up: a logged-in customer
  whose ACCOUNT email matches the stored `contactEmail` of an unowned guest
  order can adopt it (`POST /orders/:id/claim`, authenticated). Reuse the
  DI-free `orders/receipt-claim.ts` core verbatim (same CAS, same normalized
  proof, one `claim` audit row); authority = the bearer's own email is the
  proof (no new oracle: the caller can already unlock exactly those receipts
  via `?contactEmail=` of their own address), already-owned/unknown/denied
  all answer the canonical 404 family with a CONSTANT response shape,
  favorites parity with the register rung. Cap per call, no migration
  expected (the partial guest-email index exists). Web: the claim card
  reappears for the signed-in email-match case (it hides today by design —
  re-gate on the new rung, keep the mount-once no-focus-steal doctrine);
  EN/ID copy via new keys (grep-first for label collisions, session-159
  rule); e2e happy (adopt -> history + receipt re-read) + denial legs
  (foreign email, already owned, anonymous); swagger registration family
  check if a new op lands (the 4 pin-lists + counts).
  ✅ 2026-12-11 session 195 (ANCHOR-DECIDES shape: `orders.service.claim`
  runs the core VERBATIM in ONE transaction — the bearer's normalized
  account email (immutable; the profile DTO allowlist proves it) adopts the
  anchor plus every same-proof orphan (register-parity, LIMIT-200 cap,
  `claim` audit per moved row, `userId IS NULL` CAS) — and throws INSIDE
  the tx when the `:id` is not among the moved rows, so every denial
  (unknown / already-owned by ANYONE / mismatch) rolls back to a
  byte-identical canonical 404 with ZERO writes; success is the constant
  `{claimed:n}`, 200. Premise ground-truth: "favorites parity" is vacuous
  at both rungs by construction — `user_favorites` joins dishes, never
  orders, and guests cannot favorite — session 187 shipped none, recorded
  here so no one hunts for a missing half. Web: signed-in claim card
  (button + in-handler busy guard riding aria-disabled/aria-busy,
  role=alert denial arm, `router.refresh()` re-read; SSR DOM unmoved),
  EN/ID grep-first clean (zero label collisions), 4 keys x2 locales;
  `POST /orders/:id/claim` registered in all 4 swagger pin-lists +
  ClaimOrderResponse pins + the uuid-pipe sweep. jest 129/2070 ->
  130/2080 (+1 suite/+10 tests, tx-faithful HTTP spec incl. the
  anchor-rollback leg); live smoke 33/33 on a fresh 38-migration DB
  (bulk sweep claimed=2, audit FK joins the claimer, denial family
  byte-identical, mixed-case fold, zero api-log ERRORs); e2e 212/212
  green x2 consecutive fresh-seed; drift N/A (no entity/migration) but the
  gate RAN anyway: zero real drift + clean dist boot proving the
  service<->core import cycle; bundle A/B: UNIFORM +13 all twelve + +219
  page-local `/orders/[id]`, all adopted, margins +4..+18 intact.)
- [x] Test: the CI E2E red pair — `zz-restaurant-eta` + `zz-tracking-polish`
  failed identically on three consecutive master pushes (the 12-11 plan
  commit, session 194's sha, and session 195's first sha; flake-net: outside
  the seed-absolute guard set, genuine-failure class, no re-seed retry),
  while both specs are green in every local full-suite arm x2 — and BOTH
  passed run 48721924381 outright. Runner-dependent flake, not gone: they
  went RED again on run 48727937469 (sha 228bb47, an API-only sha that
  touches no e2e spec — the flake-net annotations name exactly the pair).
  Root-cause the runner-specific window (boot-order timing? the specs ride
  live ETA/tracking polls whose seeds land differently on CI), or re-shape
  their assertions to window-free contracts. Do not "fix" by adding them to
  the guard set unless the failure proves seed-state-derived.
  ⏳ 2026-12-11 session 198 (partial, STAYS OPEN until text or a long green
  streak closes it): full anonymous ledger — pair RED on runs 276/277/278/
  279/282 with greens 280/281/283/284; before that runs 263-275 were ALL
  green: a coin-flip window no sha opens or closes, and no error text was
  reachable (artifact 401, job log 403, annotations name files only). Two
  moves: (1) flake-net now annotates EVERY red verdict with per-test
  failure excerpts (`e2e failure :: file :: title :: collapsed first error
  line`, cap 8 + cap-notice, root doc.errors for crash arms) — the next red
  run self-describes over the anonymous check-runs API; selftests 14 -> 20.
  (2) zz-tracking-polish test 1's strict DOM==pre-render-API equality was a
  race BY CONSTRUCTION (remainingMinutes is pure wall-clock; the file's own
  docstring promised a <=1-min jitter the code never allowed) — reworked to
  a window-free BRACKET (post-render read <= pre-render read, rendered
  minute inside [after, before], soon-copy zero leg). zz-restaurant-eta
  untouched: its asserts are data-derived, indicted only by history — its
  excerpt will name the class when the flake next lands. Full e2e 212/212
  green x2 fresh-seed via the LIVE modified runner, timing gate OK, pair
  standalone x3 fresh-seed 6/6.)
  ✅ SAME-SESSION CLOSE via run 48781067712 — the new channel fired on
  push 285 (E2E red again, other four jobs green) and the excerpts named
  the mechanism outright: CI's fast status-ladders write sub-second
  confirmed->completed pairs; `EXTRACT(...)::int` rounds them to ZERO-
  second ETA samples; >=4 zeros median the 20-row window to 0; the
  `median<=0 -> estimate` guard answers estimate WITH samples>=5 (11!) —
  breaking the module's OWN documented "garbage excluded from count AND
  median" rule. Runner speed silently decided eligibility; the slow dev
  host never produced the poison rows. Fixed at the root (SQL eligibility
  floor `completedAt >= confirmedAt + interval '1 second'` + ARCHITECTURE
  + SQL pin) and at the producer (zz-restaurant-eta ladders paced +1.1s,
  so the observed-flip keeps real teeth everywhere). jest 130/2085
  delta-0; live smoke 12/12 incl. the exact 0.999/1.000s boundary,
  inverted-pair guard, receipt observed|5|55, window count 23/median 90;
  pair standalone x3 green; full suite 212/212 x2 more arms fresh-seed
  (total 4) + timing gate OK; CI run 48785569463 all five jobs GREEN —
  the fixed pair rode the reddening runner class clean. Tripwire stays:
  any future red self-reports per-assert via the annotations.)
- [x] Ops: seam registry boot guards — Phase 24 #6 left two named follow-ups:
  duplicate adapter ids SHADOW silently today (first match wins, session-194
  close note) — make `paymentGatewayProviders`/`selectPaymentGateway` fail
  the boot on an id collision with a message naming both classes; and log
  the SELECTED provider id at boot (one greppable structured line, so ops
  can prove which adapter a deployment serves without a charge attempt).
  Pin both with unit specs (collision -> throws; clean registry -> boot line
  carries the id; unknown-id fail-fast message shape unchanged) + a live
  boot arm. Pure wiring + one logger call: envelope/rows/k6 counters must
  stay byte-identical (perf-check write arm as the gate, session-194
  precedent). (2026-12-11 14:24, session 196; `assertUniqueAdapterIds`
  enforced at BOTH the registry-assembly factory (config-independent) and
  the `selectPaymentGateway` head (Duplicate beats Unknown, direct callers
  covered); one `payment_gateway_selected` line per clean boot carrying
  provider + adapters, nothing on a failed boot; seam spec 11 -> 16 tests;
  jest 130/2080 -> 130/2085, live smoke 25/25 across THREE boot arms
  (default / unknown-fail-fast / ' MOCK ' normalization) on a fresh
  38-migration DB, k6 write arm 29/205 EXACT baseline shape, web untouched)
- [x] Perf: `/orders/[id]` deferred-hydration audit — session 193 shipped
  the RateOrderCard split and named the remaining first-hydration-heavy
  static importers in ReceiptBody: PaymentPanel and OrderLiveFeed. Unlike
  the rating card these render on ORDINARY receipts, so a split is a
  DEFERRED-HYDRATION trade, not a first-paint removal: audit their hydration
  cost (chunk sizes via the bundle-chain listing, the session-141
  offline-restore network-trust rule, the pay CTA being the route's core
  ACTION — starving it under a dead/slow chunk fetch is a UX regression the
  ratchet must not buy), then ship the honest verdict: split only what
  measurably wins the IN-PATH A/B AND keeps every receipt/offline/pay spec
  green; a documented NO-SPLIT verdict closes the item.
  (2026-12-11 16:32, session 197; SPLIT: OrderLiveFeed now `next/dynamic`
  (ssr:true default, the existing `!offline` gate is the code-split gate) —
  first-load sheds −14,658 B on the route (socket.io chunk 9829 + wrapper
  2132 leave the chain; the receipt was the only budgeted storefront route
  carrying them); REJECTED: PaymentPanel lazy measured only −1,704 marginal
  (+20 uniform) against starving the pay CTA — action-core rule added to
  ARCHITECTURE next to the network-trust rule. Budgets adopted per measured
  A/B delta (uniform +43, portal rows NEGATIVE −391/−352/−258, orders/my
  −43), `/orders/[id]` RATCHETED DOWN 165417 -> 150759, all twelve local
  margins +4..+18; e2e 212/212 green x2 fresh-seed + live SSR probe: pill
  server-rendered, lazy chunks preload-only, offline shell zero lazy refs)
- [x] UX: the MenuItemForm field-lock verdict — session 184/192 repeatedly
  ruled MenuItemForm's remaining `disabled={busy}` INPUT locks the deliberate
  NON-SITE of the busy-disabled sweep ("form locks, not activated-button
  focus-stealers"), but the rule was never WRITTEN DOWN as a decision with
  its reasoning. Land the verdict properly: one pass over the form's
  busy-window behavior (does a mid-save field lock ever drop focus — the
  session-168 signature — since inputs unlike buttons DO lose their value
  editing when locked?), extend references/busy-disabled-sweep.md (skill) +
  the ARCHITECTURE rule with the explicit KEEP-or-CONVERT decision and its
  proof, converting only what measurement indicts.
  (2026-12-12, session 199; VERDICT = KEEP the native field locks + convert
  ONLY the focus consequence. Old-tree probe indicted the dialog's own
  keyboard flow: `autoFocus` name field + Enter = implicit submit, the busy
  repaint natively disables the FOCUSED field, mid-flight `activeElement`
  BODY (submit `focused:false`), still body after the 400 release — the
  session-168 signature on an INPUT. The freeze itself was EXONERATED by
  the same probe (draft survives, typing refused, trap drops locked
  fields): the payload is snapshotted at submit, so an aria-disabled field
  would invite mid-flight edits the request can never carry, discarded at
  success — native `disabled` is the honest UI. Fix shape = hand-off, not
  unlock: `submit()` focuses the aria-disabled save rung BEFORE the lock
  repaint; two idle `aria-busy="false"` footer residuals retired to the
  app-wide absent-when-idle form. 3 new portal-a11y legs (KEEP pinned as
  mid-flight `toBeDisabled`; RED-first proven on the anchor + idle-absence
  legs; live-200 opener-return passes the old tree too — honest regression
  guard, never an indictment); full e2e 212→215 green x2 consecutive
  fresh-seed + timing gate OK; web build x3 arms; bundle IN-PATH A/B
  byte-identical ALL TWELVE rows (single importer on unbudgeted
  /dashboard/menu, zero shared-chain entries — table-safe by construction,
  measured); API delta 0; ARCHITECTURE gained the Busy-window control-states
  bullet; Phase 25 CLOSED, Phase 26 opened.)

## Phase 26 — Cancel-reason truth, backlog warning, budget slice 2 & portal hydration (opened 2026-12-12, Phase 25 exhausted; from the Product / Ops / Perf / UX evergreen loops)

- [x] Product: cancel-reason rollup — `cancelReasonCode`/`cancelReasonText`
  ship PER ORDER (session 165 API + phase-21 customer-side display) but
  nobody can SEE patterns: aggregate cancelled orders by code over a window
  (OWNER rung scoped to the restaurant, ADMIN global), a compact card row
  on `/dashboard/analytics` + the `/admin` overview, ONE batched SQL
  aggregate (no N+1 — the eager-relation opt-out rule), typed swagger model
  + query-surface registry, honest empty (no cancels in window), EN/ID,
  unit + live smoke + e2e. (complete 2026-12-12, sessions 200 API + 201 web)
  - [x] API both rungs: shared DI-free `rollupCancelReasons` (ONE
    join-free GROUP BY over `cancelledAt >= now() - make_interval`,
    NULL-code honest bucket, count DESC then code ASC NULL-last-ties),
    `GET /restaurants/:id/orders/cancel-reasons` (OWNER, admin bypass,
    shared ownership gate) + `GET /admin/cancel-reasons` (ADMIN),
    `CancelReasonWindowDto` closed range 1..365 default 30, typed
    `CancelReasonRollupResponse` registered in all four swagger lists +
    component pins, both sites in the query-surface registry, uuid-sweep
    entry; 132 suites / 2110 tests (+25), live smoke 44/44 on a fresh
    38-migration scratch DB incl. the query-logger ONE-statement +
    no-order_items proof (2026-12-12, session 200)
  - [x] Web: compact card row on `/dashboard/analytics` + the `/admin`
        overview, EN/ID, e2e legs (bundle pre-fund A/B required —
        message keys are never page-local) — shared static
        `CancelRollupCard` (success-only renderer; loud per-page degrade
        card), reusing the `CancelReason` vocabulary for code labels + 6
        new Portal keys, honest empty from a successful zero-row read;
        bundle IN-PATH A/B: UNIFORM +62 x12 rows + page-local +1,117
        analytics/+1,119 admin adopted; e2e 215->216 green x2 fresh-seed
        (admin payload cross-check, owner honest-empty + Seoul Street
        bucket + restore leg, ID localized pins); API untouched
        (2026-12-12, session 201)
- [x] Ops: `pending_backlog` alert rule — the stale-sweep cancels silently
  at `STALE_ORDER_MINUTES`, so an intake jam first surfaces as cancelled-
  order complaints: count `pending` orders older than an env floor set
  BELOW the sweep horizon (early warning while rescue is still possible),
  rule 9 in `ops/alerts.ts` over a caller-supplied DB observation
  (session 129's shape; the session-164 seven-site inventory for new
  knobs), riding fold + persisted verdicts + alert-scan exit codes; unit
  matrix + live smoke firing the rule ALONE (session-123 arms recipe).
  (2026-12-12, session 202; landed as the TENTH rule — integrity_findings
  took slot 9 in session 164. `countStalePending` = the sweep-twin predicate
  (whole-table, no batch cap); knobs `ALERT_PENDING_AGE_MINUTES` (20,
  positive-int policy, BELOW the 45min horizon by design) +
  `ALERT_PENDING_BACKLOG_MAX` (3, STRICTLY-above, tightened-0 legal);
  `PendingBacklogObserver` rides pull route + verdict tick + history
  live-verdict (fold line honest not-evaluated), scan exit codes inherited
  with zero script changes; jest 132/2110 -> 133/2125 (+1 suite/+15, the
  one full-run red a proven-green contention timeout); live smoke 29/29
  on a fresh 38-migration scratch DB incl. the strict-boundary at-ceiling
  arm, ALONE-firing pin, both exclusion gates, the persisted-row fire and
  the REAL alert-scan 1 -> drain -> 0 round trip; API-only — web renders
  rule ids raw, zero bundle obligation.)
- [x] Perf: bundle-budget coverage slice 2 — session 177 budgeted the five
  portal surfaces, but `/dashboard/menu`, `/dashboard/reviews`, `/account`,
  `/addresses`, `/favorites`, `/login` and `/register` still ship chunks to
  no watchdog. Repeat the probe-and-adopt recipe: deliberate-budget-1 CI
  probe as the live enforcement proof, read the `bundle-budget <route>
  measured=` check-run annotations anonymously (rows you need measured
  FIRST — the annotation list caps near ~10), adopt exact CI numbers.
  (2026-12-12, session 203; landed as TWO probe cycles — run 48971926691
  measured the five dashboard/account rows, run 48973600219 measured
  `/login`+`/register` AND re-confirmed the five adoptions at +0..+2.
  Band-top adoption vs a CI-clean local build: menu 143,882 / reviews
  141,769 / account 140,428 / addresses 140,473 / favorites 139,703 /
  login 138,884 / register 139,570. Both red runs failed EXACTLY the
  probe rows = enforcement proof; final local gate 19/19 within budget,
  selftests green, zero app source touched. Bonus: the api job now mirrors
  a red jest run's first failing blocks + FAIL lines + tallies into
  anonymous check-run annotations — the channel that named the
  pre-existing 3-run CI red as receipt-statement-budget.http.spec,
  attribution carried to the next session.)
- [x] UX: portal socket-stack hydration verdict — session 197's named
  leftover: the three portal pages still import the engine.io/socket.io
  chunks (`9829` + `2132`) statically because each portal's live feed IS its
  core function (the action-core rule predicts KEEP), but the decision was
  never measured per page. One A/B arm per portal (lazy island split),
  chunk deltas + a feed-less initial-paint check against the network-trust
  rule, then land the KEEP-or-CONVERT verdict with the numbers next to the
  ARCHITECTURE receipt-body chunk-policy bullet.
  (2026-12-18, session 204; verdict CONVERT x3 — the premise failed
  measurement: the feed hook is pure wake-up, every action and data fetch
  rides the static page chunk. Single-portal arms -12,199/-12,232/-12,201
  at uniform +19; shipped combined shape -11,767/-11,811/-11,895 at
  uniform +16 (one shared lazy group); all 19 budget rows re-adopted.
  Feed-less paint is now an executable pin (`zz-portal-feed-split.spec.ts`,
  context.route chunk abort — page.route is SW-blind) doubling as the
  silent-revert ratchet; full e2e 216->219 green x2 fresh-seed + timing
  gate x2; API untouched.)

## Phase 27 — Card window picker, knob-pair sanity, island-boundary parity & feed-flip depth ✅ complete 2026-12-18 (opened 2026-12-18, Phase 26 exhausted; from the Product / Ops / UX / Test-coverage evergreen loops)

- [x] Product: cancel-reason card window picker — session 201 shipped the
  `days` query closed-range wired client-side but UI-unused (both pages take
  the server default 30). A 7/30/90 segmented control on the shared
  CancelRollupCard (both rungs), EN/ID keys, payload cross-check per the
  session-85 recipe; page-local bundle A/B (no new shared classes — pure
  component state, no new messages-catalog churn beyond the picker labels).
  (2026-12-18, session 205; shipped on both rungs — card stays stateless and
  the pressed segment rides the SERVER-echoed windowDays (card unmounts
  mid-refetch, so no optimistic highlight is representable); admin's rollup
  read left the four-way Promise.all into a window-keyed effect, so a picker
  click refetches ONLY the rollup; A/B purely page-local: analytics +253,
  admin +266, the other SEVENTEEN rows d=0 (first A/B leg ever with a zero
  uniform component — the two-key catalog delta fell below the gzip-9 floor);
  budgets adopted prior + exact delta; e2e adds owner+admin picker legs with
  wire/echo/pressed cross-checks, an active-segment no-op probe, and the ID
  label pins; full suite 219/219 x2 fresh seeds, budget gate 19/19, curl
  smoke days=7/90/0/999 on the live API; API untouched.)
- [x] Ops: boot-time sanity WARN for the pending-backlog knob pair —
  session 202's named leftover: an operator lowering STALE_ORDER_MINUTES
  below ALERT_PENDING_AGE_MINUTES silently inverts the early warning into a
  post-mortem (the sweep cancels before the rule can page). One loud startup
  WARN line + boot spec; ARCHITECTURE knob bullet gains the invariant.
  (2026-12-18, session 206; `pendingBacklogKnobPairWarning` compares the two
  RESOLVED values through each consumer's own per-call parser (garbage folds
  before the compare, equality counts as inverted), the eager
  `PendingBacklogObserver` boot hook logs EXACTLY ONE pino level-40 line with
  the `pending_backlog_knob_pair_inverted` event naming both numbers — zero
  on a healthy pair; +9 tests (133/2125 → 133/2134), live smoke 12/12 on a
  fresh 38-migration from-empty DB across FIVE boot arms incl. single-knob
  breaks, the equality boundary and both garbage-fold arms; API-only, no
  entity/migration, web delta 0.)
- [x] UX: island-boundary parity for the receipt — session 204 left the
  session-197 OrderLiveFeed island unguarded: a ChunkLoadError there still
  falls to the App Router default screen (narrower window than the portals
  — the offline arm gates it OFF — but the same class). Wrap the live-receipt
  arm in LazyFeedBoundary, add the chunk-abort paint leg to the receipt
  family, ARCHITECTURE note the unified rule.
  (2026-12-18, session 207; BOTH receipt lazy islands wrapped — the named
  feed arm plus RateOrderCard for full-family parity; the session-204 rig
  graduated to e2e/helpers/feed-chunks.ts (one source, shared with the
  portal spec); zz-receipt-island-boundary.spec.ts adds a per-entry laziness
  ratchet + signed-in and guest chunk-abort paint legs — RED-first proven on
  the HEAD build (both paint legs fail exactly at the post-reject window),
  GREEN after the wrap; the degraded receipt = the pill-less offline shape,
  designed; rate-card runtime leg skipped honestly (a completed fixture
  would poison the ETA median, session-198 class); A/B +554 /orders/[id],
  +86 /orders/my, portal rows −40/−31/−9, 14 rows d=0; 19/19 budget gate;
  ARCHITECTURE records the unified rule + names the remaining unguarded
  lazy arms -> filed below.)
- [x] UX: extend the island-boundary rule to the remaining lazy arms —
  session 207's audit: the TrafficPanels behind `metrics != null` on /admin
  + /dashboard/analytics and the `ssr:false` map islands (OrderRouteMapView
  inside ReceiptBody + the restaurant page, RestaurantMapView) still lack
  the LazyFeedBoundary wrap; same blank-route class through a narrower
  (data-gated) window. Wrap all five render sites, chunk-abort legs for the
  map on a delivering receipt + one traffic-panel arm, budget A/B.
  (2026-12-18, session 208; all five arms wrapped — the Leaflet pair at
  their choke-point View components (every present AND future consumer page
  guarded by construction), the three panels at their render sites, one
  boundary per arm; the pending guest receipt renders the same map mount the
  delivering one does (the card gates on !offline + real coordinates, not
  status), so the abort legs carry zero ETA risk; zz-lazy-arm-boundary.spec
  adds the three-family ratchet + receipt/map/admin paint legs with the
  cross-live scope-discipline pair — RED-first on HEAD proved the unguarded
  cross-kill (blocking ONE panel blanked the whole /admin, sibling panel
  included); A/B SHARED-REGROUP in the favourable direction: five rows shed
  −86..−423, the three wrapping pages +117..+124, eleven d=0; 19/19 budget
  gate margins +0..+15; full suite 227/227 x2 fresh seeds; API untouched.)
- [x] Test coverage: feed-degradation arms for kitchen + driver — the
  session-37 sabotage recipe (WebSocket constructor killed) exists only for
  the dashboard; kitchen/driver pin steady-state 'ws' alone. Add one pill
  flip leg per portal (ws -> poll on sabotage, poll -> ws on island
  re-arm) mirroring live-feed's dashboard arm, zero new fixtures.
  (2026-12-18, session 209; `e2e/tests/zz-feed-degradation.spec.ts` ships
  both flip legs on ONE shared body — flag-gated PROXY sabotage (engine.io
  6.6.7 captures the WS constructor at lazy-chunk MODULE scope, so the plain
  live-feed replacement could never support a re-arm; the Proxy the module
  keeps delegates per construction once the flag flips) + the
  `__feedWsAttempts >= 2` witness that separates sabotage-poll from
  idle-poll + repair -> 'paused' -> 'ws' through the island's own Live
  gate; the dependency's BaseWS try/catch turns every blocked construct
  into 'connect_error' -> the hook's backoff (source-verified), so only the
  socket is poisoned, never the island. Zero new fixtures: both legs are
  read-only (two UI logins, no orders/users); suite 227->229 green x2
  fresh seeds (6.5 m each; fixture-timing gate on the canonical json run)
  and 2/2 on the exact shipped bytes. e2e-only: web bundle delta ZERO, no
  A/B or table edit; API untouched.)

## Phase 28 — Static guard-gate, analytics runtime leg, ladder symmetry, kitchen lane aging & inbox statement truth (opened 2026-12-18, Phase 27 exhausted; from the Ops / Test / Product / Perf evergreen loops)

- [x] Ops: static CI gate for unguarded `dynamic()` sites — session 208's
  named leftover: the island-boundary rule is currently pinned behaviorally
  + by convention only. Add an ops script + `node --test` case (the
  boot-env-contract.test.mjs precedent, wired on the CI ops-selftests line)
  that fails on ANY `= dynamic(` declaration whose render site lacks a
  `LazyFeedBoundary` wrap (page-declared dynamics checked in-file;
  component-internal dynamics checked at the component), with a proven
  NEGATIVE control (one deliberately unwrapped declaration turns it red)
  and the dead-gate shape (zero dynamic sites found also fails).
  (2026-12-19, session 210; `ops/dynamic-guard.mjs` walks apps/web .ts/.tsx
  with comment/string blanking so docstring tag-mentions can't forge a
  render site; every in-file `<NAME>` usage of a `= dynamic(` declaration
  must sit inside a stack-paired `<LazyFeedBoundary>` region, a
  declared-but-never-rendered name is a violation (cross-file escape),
  zero declarations is a DEAD-GATE fail; alert-scan exit doctrine 0/1/2;
  live real-tree negative control + 11 node:test cases incl. the exact
  ten-arm inventory ratchet; CI line extended.)
- [x] E2E: runtime chunk-abort leg for the owner analytics TrafficPanel —
  session 208's leftover: `/dashboard/analytics` has the ratchet and a
  shared-component proof but no own runtime abort leg; rides the
  feed-chunks.ts context-abort rig + the admin leg's static-card anchor
  pattern, read-only, zero new fixtures.
  (2026-12-19, session 211; sixth leg of `zz-lazy-arm-boundary.spec.ts` —
  owner login + `blockChunks(lazyTrafficChunks())` context abort, pins the
  summary cards + payouts + cancel-rollup static core painted while
  traffic-cards/skeleton/error-card are ALL absent (the load-error==0
  witness proves the fetch SUCCEEDED and the chunk died — the distinct
  display rung), stable after settle; targeted 6/6 + full suite 230/230 x2
  fresh seeds.)
- [x] Test: dashboard climb-back re-arm leg — the session-37 SSE arm proves
  the FALL landing but not ladder recovery; mirror the session-209
  flag-gated-Proxy recipe for the dashboard (sabotage -> 'sse', repair +
  Live-toggle re-arm -> 'ws'), honoring the dashboard's own toggle
  semantics (`shouldOpenSse` closes EventSource when paused).
  (2026-12-19, session 212; third arm of `zz-feed-degradation.spec.ts` —
  `runFlipLeg` generalized with a degraded-rung option (`sse` pinned on the
  session-37 15s window; kitchen/driver legs unchanged on `poll`), owner UI
  login, `dashboard-live-region` REST anchor, `__feedWsAttempts`>=2
  anti-vacuity witness, repair -> `paused` (the honest dashboard semantics —
  an `sse`-sticking pill would pin a broken gate), resume -> `ws` sticks;
  targeted 3/3 + FULL suite 231/231 x2 fresh seeds.)
- [x] Product: kitchen lane aging badge — the board shows WHAT is in each
  lane but not HOW LONG it has been there; the owner can currently only
  infer urgency from lane counts. Add a minutes-in-lane badge per card
  (the status stamps ALREADY ride the wire — session 209 curl-verified
  `confirmedAt`/`preparingAt`/`deliveringAt` in the un-narrowed
  `GET /restaurants/:id/orders` rows, so the API delta is ZERO and the web
  row type just widens). Pin the clock source honestly (stamp-vs-`updatedAt`
  choice + a backdated psql fixture leg — remember the wire-time-domain
  naive-local-wall-clock trap); grep e2e-pinned strings BEFORE naming the
  badge copy (session-159 class), EN/ID keys, page-local bundle A/B.
  (2026-12-19, session 213; per-card pill on the kitchen board — clock is the
  lane's own write-once stamp with a NULL-stamp fallback to createdAt, bands
  ok/slow/late at 30/90 min ride `data-age-level` (never localized copy),
  badge clock synced on every fetch + a 30s tick so a WS-quiet board keeps
  counting; EN/ID Portal keys; e2e `zz-kitchen-lane-age` 2 legs pin
  stamp-vs-`updatedAt` (backdated stamp + second-fresh `updatedAt` via psql,
  test-owned row, restored in finally), the optimistic 0m relight proving
  stamp-vs-`createdAt`, both bands, the fallback, and the ID copy; in-path
  A/B kitchen-only +265 B (18 other rows byte-identical), budget adopted.)
- [x] Perf: statement truth for the inbox/kitchen poll loop — audit
  statements/request of `GET /restaurants/:id/orders` (the 10s-interval
  loop every portal rides) with the query-logger window recipe
  (sessions-79/151: `ALTER DATABASE` as the OS postgres user, BEFORE boot,
  RUN-UNIQUE markers); the eager `items` ride IS load-bearing here (lane
  cards render line rows — session-169 precedent), so the audit targets:
  the grouped-count arm avoids eager, the relation batch is EXACTLY one
  IN-statement, and pagination carries no extra round trips. A NO-CHANGE
  verdict with the numbers is an acceptable outcome (session-150
  doctrine); any fix follows the session-144/146/169 idioms with unit-pin
  + live-smoke proof, never on sight.
  (2026-12-21, session 214; ALL THREE TARGETS HOLD — NO-CHANGE verdict with
  numbers in PERFORMANCE.md: 4 statements per full request (projection gate +
  DISTINCT-ids probe + ONE IN-batch + join-free GROUP BY), flat seed-scale vs
  +300-orders inflated, 3 on empty pages (batch skipped on 0 ids), 12 for the
  concurrent 3-lane kitchen burst, and the 304 replay pays EXACTLY 4 (bytes
  collapse only, session-157 sharpened); EXPLAIN all index-served <0.5 ms;
  two independent rig runs reproduced every window.)

## Phase 29 — Receipt-budget intermittent, driver-inbox statement truth, floor entries & kitchen new-order cue (opened 2026-12-21, Phase 28 exhausted; from the Test / Perf / Ops / Product evergreen loops)

- [x] Test: close the OPEN `receipt-statement-budget.http.spec.ts`
  intermittent — sessions 203/213/214 record it (CI red with EVERY real-DB
  test failing while the CI-wiring test passes; reproduced TWICE on
  byte-identical `apps/api` code). Session 214 harvested the first jest-detail
  names (both budget pins) and established the old extractor could not publish
  a hook-throw error text — the grep was WIDENED (thrown:/Error:/FATAL/Caused
  by) in the same push, so the NEXT red carries the verbatim mechanism.
  Evidence-first close: read the widened annotations, then build the local arm
  that reproduces the named error (214's green arms already ruled out plain
  fresh-DB migration races at 2 workers; runner shape is 4-core — worker-count
  or memory pressure stays a suspect). Land the fix in the spec's boot leg; no
  blind retries.
  (2026-12-21, session 214 same session; CLOSED with named evidence — run
  50724431229's widened annotations published the error: QueryFailedError
  duplicate key pg_type_typname_nsp_index — a concurrent-CREATE-TYPE race in
  the suite's beforeAll migration self-bootstrap on the empty api-job service
  DB (why the loss lands on THIS suite repeatedly while the other first-wave
  bootstrappers survive is not fully explained; the fix removes the window for
  everyone). Structural fix: ci.yml api job pre-runs
  `npm run migration:run` on one connection before `npm test`, so no suite
  ever bootstraps concurrently; fresh-DB chain coverage stays with the two
  db-bootstrap jobs. Spec docstring + ci.yml comments record the cause;
  verification gate = the fix push's api job must go GREEN.)
- [x] Perf: statement truth for the DRIVER inbox poll — repeat the
  session-214 method on `GET /driver/orders` (the 10s loop every driver
  portal rides; `orders/driver-orders.controller.ts`), same three targets
  (eager-join-free count arm, exactly-one IN batch, no pagination round
  trips). Session 144 pinned the count shape by fake repo; this records the
  LIVE numbers per page-size + the concurrent-arms case; NO-CHANGE with
  numbers is an acceptable outcome.
  (2026-12-21, session 215; ALL THREE HOLD live — shape is 3 statements, one
  CHEAPER than the owner's 4 (no projection-gate: JWT subject is the scope):
  probe (DISTINCT ids, both LEFT JOINs, inline LIMIT/OFFSET) + ONE IN(50)
  batch + join-free COUNT(1) (INDEX ONLY, 0.13 ms); 2 on empty pages (batch
  skipped); bursts sum exactly (7=3+2+2 seed, 9=3x3 inflated, no concurrency
  tax); 304 pays full 3; stale-etag replay answers 200 fresh bytes. Two
  independent runs reproduced all 18 windows identically; EXPLAIN at
  302-orders scale: no seq scans, all cache-resident; composite
  (driverId, createdAt) index recorded as the future lever, declined now per
  session-150 no-overfit rule. Docs-only (`git diff apps/api`/`apps/web` = 0).)
- [x] Ops: floor the audited statement counts — add a machine check so a
  future edit cannot silently regress the inbox trio measured in session 214
  (4/3/12): extend `ops/perf-check.sh`'s scratch rig with a query-logger
  bracket leg over `GET /restaurants/:id/orders` (the session-214 harness
  already builds the exact windows — port them into the scheduled gate) OR a
  jest HTTP spec riding the statement-count rig (session-171
  datastatement-jest-rig template). Whichever shape lands, it must FAIL red
  on a deliberately resurrected eager-join count (negative control) and
  selftest under `node --test` on the CI ops-selftests line.
  (2026-12-21, session 216; the JEST-SPEC shape landed —
  `apps/api/src/orders/inbox-statement-floor.http.spec.ts` rides the
  session-171 counter rig over the REAL routes and pins floors 4 (owner
  portal + default page), 3 (owner empty, batch must not exist), 12 (kitchen
  3-lane burst, per-class 3/3/3/3), 3 (driver page) and 2 (driver empty);
  every window carries count AND shape pins — the `not JOIN` rule on the
  group/count arms is load-bearing because a 1:1 eager-join swap is
  count-invisible. In-spec CONTROL 2 measures the resurrection verbatim
  (`repo.count({where})` on the eager entity emits COUNT(DISTINCT) + LEFT
  JOIN "order_items") proving the counter sees the join token; CONTROL 1
  pins counter liveness (eager findOne = 2). LIVE negative control: joining
  `o.items` into the GROUP BY arm turned the suite RED on exactly the owner
  page + burst pins while the response data stayed byte-identical — the
  silent class named. CI enforcement rides the api job's `npm test` on
  EVERY push (chosen over the perf-check scheduled leg; ops-selftests N/A
  to the jest shape); the session-171 honesty trio proven locally:
  fresh-empty-DB self-bootstrap 8/8, CI=true-no-URL RED, no-URL-no-CI
  skipped. +1 suite / +8 tests (133->134, 2134->2142).)
- [x] Product: kitchen new-order cue — a fresh order landing while the board
  is open currently changes lane counts with no attention signal (WS/SSE
  silently re-renders cards; push fan-out only reaches opted-in devices, and
  the board has no cue at all for the owner staring at it). Add a transient
  in-page alert row on the `order.created` event for the watched restaurant:
  testid-pinned (never localized copy as the anchor — session-159 collision
  grep FIRST, including the ID locale), EN/ID Portal keys via surgical
  message inserts, honors the busy-order guard (same `pollIsStaleVsAction`
  window the silent refetch skips), auto-dismisses (matchMedia gate if it
  needs viewport furniture — session-83 rule), page-local bundle A/B pre-fund.
  (2026-12-21, session 217; the cue SHIPPED: `order.created` pushed over the
  WS feed lands a transient sky-row on the open board (testid +
  data-order-code + data-dismiss-ms anchors, zero localized-copy pins;
  second created RE-ARMS the single row). Event NAME is the created-vs-updated
  oracle — the hook now forwards it (status=pending is NOT one: a driver
  assignment on a pending order emits order.updated with pending, verified in
  the API guard). Busy/hidden deferral mirrors the missedSyncRef window
  exactly, flushed via the action-settle effect + visibilitychange; cue dies
  on restaurant switch. EN/ID keys via surgical one-line inserts ("Just in:
  {code}" / "Baru masuk: {code}", collision grep clean in both locales).
  Bundle: IN-PATH cold A/B measured uniform +2 (1-key catalog leg) + 239
  page-local on kitchen — all 19 rows adopted prior+delta, local gate green
  +2..+15. e2e: 2 new specs (created/dismiss/updated-negative/busy-hold/
  re-arm legs + ID copy leg), full suite 235 green x2 fresh seeds. The
  polling-fallback arm is honestly out of contract: no event stream exists
  there (recorded in DEVLOG).)

## Phase 30 — Cue follow-through, degradation pin, driver mirror & docs-hygiene gate (opened 2026-12-21, Phase 29 exhausted; from the Product / Test / Ops / UX evergreen loops)

- [x] Product: make the kitchen cue ACTIONABLE — the session-217 row is
  informational; a click (and a keyboard-visible affordance) should deep-link
  the owner to the inbox view that owns acceptance (the dashboard's pending
  slice — ground-truth whether `/dashboard` opens on pending by default or
  needs a filter param FIRST, same premise-staleness rule as session 103).
  Testid-pinned legs on the existing spec file, page-local bundle A/B,
  focus-visible contract rides session-117 globals.css rule (no bare
  focus:outline-none).
  (2026-12-21, session 218; premise grounded: `/dashboard` opens on 'all' +
  the FIRST owned restaurant and read no params — so the cue Link carries
  `?status=pending&restaurant=<id>` and the dashboard adopts both once on
  mount (register-page URLSearchParams idiom; selection-safe membership
  check falls garbage back). Row = ONE tab stop wearing the global
  :focus-visible ring; one `Portal.kitchenCueOpen` key x2 locales. Page-local
  IN-PATH A/B: dashboard +72, kitchen +80, 17 rows d=0; full suite 237 passed
  TWICE on fresh seeds, all four cue legs green first try.)
- [x] Test: pin the cue's DEGRADATION contract — in the zz-feed-degradation
  family (or the new cue spec) sabotage the WS and prove the board still
  refreshes via the poll rung while NO cue row ever appears (the push-only
  clause recorded in ARCHITECTURE). Rides the existing chunk-abort/route
  harness (references/portal-feed-islands.md); the pin protects the next
  session from "fixing" the gap by cueing on diffs.
  (2026-12-22, session 219; fourth leg in zz-feed-degradation reuses
  sabotageContext + the session-209 `__feedWsAttempts`>=2 island witness,
  creates/pays/accepts ONE order and cancels it in finally. Never-appears
  oracle = MutationObserver cue-INSERT counter + instantaneous count()
  snapshots (a polling toHaveCount(0) RETRIES over a transient cue — the
  first RED-control run went green exactly that way; the lesson is pinned
  in the leg's header). RED control live: a cue-on-poll-diff probe in
  fetchBoard's silent arm made the leg fail on the instant count; probe
  reverted. Full suite 238 passed TWICE on fresh seeds.)
- [x] Product: driver-portal new-assignment cue — mirror session 217 on
  `/driver`: a transient row when the DRIVER room receives an event that
  ASSIGNS work (payload status alone cannot split assignment-wake from any
  other update — same event-KIND oracle now exists on onEvent; check whether
  the driver needs more than kind, e.g. driverIds on the payload, and record
  the honest answer). Collision grep first, EN/ID PortalStates keys, page-
  local A/B, auto-dismiss reuses the kitchen window constant's SHAPE (per-
  surface value allowed).
  (2026-12-22, session 220; honest answer RECORDED: kind is useless here
  (created never fans to a driver room) and driverIds-in-payload would not
  tell me which side of a swap I am (one identical order.updated goes to
  BOTH rooms) — the discriminator is SNAPSHOT MEMBERSHIP: an event
  whose orderId is absent from the loaded inbox page is exactly "work
  arrived". Zero API changes. Page-local IN-PATH A/B: /driver +234, 18
  rows d=0, re-adopted 142835 -> 143069; full suite 240 passed TWICE on
  fresh seeds (RED control live: gate removed — veto line went red).
- [x] Ops: machine-gate the ROADMAP/DEVLOG DOC INTEGRITY class — session 216
  shipped a checkbox header SWALLOWED into "PLACEHOLDER a machine check"
  (the patch tool's fuzzy anchor consuming an adjacent line — DEVLOG-prepend
  pitfall generalized). Add an ops selftest (node --test on the existing
  ops-selftests CI line): every Phase item line matches the checkbox regex,
  no line starts with a stray non-markdown token ("PLACEHOLDER", orphan
  continuation before any list opener), and DEVLOG `## ` entries are
  session-number monotonic. Cheap, loud, prevents the twice-observed silent
  class.
  (2026-12-22, session 221; shipped as `ops/doc-integrity.mjs` (R1-R3 + stray token +
  D1-D3 + dead-gate, exit ladder 0/1/2 like alert-scan) with 16 selftest arms
  on the ops-selftests CI line. FIRST RUN SAID PROOF before any repair: 13
  live findings - 8 wrapped column-0 section-title lines across 5 `## Phase`
  headings (folded to single lines; 2 more `&`-prefixed wrap lines fixed with
  the same pass; the gate now also rejects ANY content line directly under a
  heading) and, via the gap rule, a THIRD instance of the class nobody had
  noticed: commit 384b7b9's session-35 prepend had swallowed the `## Session
  34` DEVLOG header, orphaning its body under the separator since November.
  Header restored byte-from-history via python; entries 222 -> 223, ledger
  gapless 1..220, issues 0.)


## Phase 31 — Cue degradation parity, gate growth, focus truth & floor extension (opened 2026-12-22, Phase 30 exhausted; from the Test / Ops / UX / Product evergreen loops)

- [x] Test: the `/driver` cue's DEGRADATION pin — session 220 named it
  backlog-material: the cue is push-only BY CONSTRUCTION on this surface
  (`feedEvent` is the only showCue call site) and only that structural fact
  guards it from a future session "fixing the gap" by cueing on poll diffs.
  A sabotage leg mirroring zz-feed-degradation's fourth test: WS constructor
  sabotaged, prove the driver inbox STILL refreshes on the poll rung AND no
  cue row is ever INSERTED (MutationObserver cue-INSERT counter +
  instantaneous count() snapshots per session-219's oracle — never a polling
  negative). Read references/portal-feed-islands.md first; e2e-only
  expected, so no bundle obligation. (2026-12-22, session 222; fifth leg in
  `zz-feed-degradation.spec.ts` rides the shared `sabotageContext` + the
  cue-observer rig graduated to ONE source in `helpers/fixtures.ts`
  (armCueObserver/cueInserts, now imported by all three cue call sites); no
  payment fixture — a bare owner assignment on a pending order already
  materializes its `driver-order-<code>` card on the 10s tick. RED control
  live: a poll-diff cue probe on the built tree fails the leg at exactly the
  post-materialization count veto (Expected 0, Received 1), reverted +
  rebuilt before the full-suite arms; suite 240 -> 241.)
- [x] Ops: grow the doc-integrity gate (session 221) — two more classes,
  MEASURE BEFORE ENFORCING like session 177's probe discipline:
  (a) ROADMAP phase-header contiguity (numbers strictly ascending and dense,
  so a swallowed `## Phase` heading goes loud — ground-truth today's file
  first); (b) DEVLOG entry headers should also be date+time NON-INCREASING
  (the session-number rule is today's proxy — check whether any historical
  entry violates wall-clock order BEFORE turning it on; a violation becomes
  a documented exception or a repair).
  (2026-12-22, session 223; shipped as R4 + D4 in `ops/doc-integrity.mjs`.
  Ground truths, live before enforcing: R4 = 32 `## Phase` headers, dense
  0..31, zero violations — and the rule ANCHORS at Phase 0 because a
  swallowed FIRST heading leaves a silently dense 1..31 run (its own fixture
  arm). D4 probe over the whole 225-header ledger found exactly ONE
  violation: the Session 93 header stamped 20:52 by a commit authored
  19:47:32 (a55ba18) — an impossible self-contradiction — REPAIRED to the
  git author-time (session-34 restore precedent), not excepted. Real-file
  red-first: all four corruption shapes (middle swallow, first swallow,
  duplicate number, late stamp) fire exactly the new verdicts at the right
  lines. Selftests 16 -> 21 arms green incl. the clean-env CI-shape repro;
  no product-surface changes, R4/D4 ride the existing ops-selftests CI line.)
- [x] UX: the cue family's focus/tab-order stability contract is pinned only
  for the busy-deferral case (sessions 217/220) — pin the FOCUS case: with
  keyboard focus parked mid-page (e.g. the kitchen lane filter tabs), a cue
  INSERT then auto-dismiss must never move focus or shift the Tab cycle when
  it completes (the row is header-zone furniture above the walk). Premise
  check FIRST (session-103 rule): read the two cue render sites and the
  existing legs; if an insert provably cannot affect activeElement (no
  autofocus anywhere in the row), the honest deliverable is a single
  regression leg + an ARCHITECTURE note, not a fix.
  (2026-12-23, session 224; premise check came out CLEAN — zero `.focus()`
  call sites in either cue render, so NO product fix — the deliverable is
  the pin. Fifth leg in `zz-kitchen-new-order-cue.spec.ts`: park focus on
  the OWN paid+confirmed card button (kitchen ships no lane filter tabs —
  corrected against the real markup; cards are the mid-page walkable),
  baseline the REAL-Tab cycle via skip-link anchor + wrap sentinel (the
  anchor order's own cue drained BEFORE baselining), then veto: activeElement
  unchanged at INSERT and after removal, cue row DOM-count 0, re-walked
  cycle EQUAL baseline. RED control live: a mount-choreography focus()
  probe on the cue link failed the leg at exactly the insert witness
  (Received: kitchen-cue-open), reverted before the green arms. Full e2e
  suite green x2 on fresh seeds; zero app-source diff so bundle table,
  jest, drift all N/A; ARCHITECTURE records the durable rule.)
- [x] Product: per-assignment detail surface for drivers (the precondition
  session 220 named before the `/driver` cue can go actionable): today the
  cue row is informational because the inbox IS the page — a deep link needs
  a target. Smallest honest slice: a `/driver/[orderId]` read view (pickup +
  dropoff + items + contact rung through the existing receipt-proof ladder)
  reachable from the assignment card, THEN the cue row becomes a link
  mirroring session 218. Ground the proof ladder before building
  (references/receipt-envelope-truths.md); expect API read + web + e2e +
  page-local bundle A/B. (2026-12-23, session 225; shipped — the proof rung
  is the ASSIGNMENT, not the receipt ladder: `GET /driver/orders/:id` scopes
  via the JWT subject (unknown/foreign/unassigned = byte-identical canonical
  404), ONE statement via the session-169 QB pair embedding items +
  restaurant; the web page keeps the session-91 state contract, reuses the
  receipt `Common` money keys and renders maps anchors only on real
  coordinate pairs; cue row + card code both link in (session-218 mirror,
  outer cue anchors untouched); +10 jest (134/2152), live smoke 30/30 incl.
  the 1-statement window and the 404-byte-identity cmp, e2e 242->245 green
  x2 fresh-seed, both RED controls live, bundle rows re-adopted (+42..+50
  uniform class, /driver +141 page-local) and the new route ships as the
  session-177 budget-1 probe awaiting its CI-leg adopt.)

## Phase 32 — Freshness, route truth & second-courier evidence (opened 2026-12-23, Phase 31 exhausted; from the Product / Test / Perf / Ops evergreen loops)

- [x] Product: the detail surface rides NO live feed — a status move (or an
  unassign) while the courier parks on `/driver/[orderId]` is silently stale.
  The transient-cue machinery (sessions 217/220) already owns the push
  plumbing: wire the detail page onto the driver room so an event for the
  ORDER UNDER VIEW refreshes it (and a lost assignment drops to the
  not-found card — the API ladder already answers 404). Keep the read
  point-in-time honest: re-fetch, never optimistic-patch. Read
  references/transient-cue.md first; e2e leg via the sabotage-healthy pair;
  bundle page-local A/B expected.
  (2026-12-23, session 226; REFETCH-ONLY wire-up: the detail page rides
  the same lazy driver-room island as the inbox — viewed-order events wake
  a debounced silent re-read, onReady catch-up syncs, the 10s poll rung
  carries the feed-down case, a mid-view unassign re-read drops to the
  canonical-404 card; announce + sync-issue copy ALL ride existing catalog
  keys; +19 uniform / +1940 page-local adopted via IN-PATH A/B; 3 new e2e
  legs incl. request-counter foreign-event negative and the sabotage/healthy
  pair; the WS-sabotage rig graduated to ONE source in helpers/fixtures.ts.)
- [x] Test: the second-driver foreign-404 leg is jest- and live-smoke-pinned
  only. Register a throwaway second courier in a zz-sorted spec, assign one
  order to EACH, and pin from the UI: driver A opening B's id renders the
  SAME not-found card as an unknown uuid (the no-oracle doctrine end to end
  through the real guard chain), plus the cue never fires for the other
  courier's assignment (snapshot-membership oracle, session-220).
  Registration-count pins: follow session-131's zz-sort rule.
  (2026-12-23, session 227; `zz-driver-foreign-404.spec.ts` — the throwaway
  courier is registered through the PUBLIC ladder and role-flipped with the
  session-213 spec-side psql rig (no promotion route exists by design; the
  row is deleted in finally, pre-clean makes the email idempotent); UI card
  text byte-equal foreign-vs-unknown with the own-assignment render as the
  non-vacuity control; wire pair byte-equal through the live guards; the cue
  leg arms the observer on A's committed snapshot and pins foreign-arrival
  ZERO inserts with the B-holds witness, the A-own-arrival rig-fires control,
  a legitimate swap-IN cue, and a frozen delta across the known-order
  unassign. RED controls: scope-line drop failed exactly the foreign-404
  assertion; shared-driver-room sabotage failed exactly the cue-zero leg.
  Full suite 248 to 250 green x2 on fresh seeds.)
- [x] Perf: the driver detail page ships the whole receipt-money furniture
  on first paint even though most visits are address-glances on the way to
  the door. Measure (IN-PATH A/B) whether the items+money section earns its
  bytes or should ride behind a disclosure; if the split wins, mirror the
  session-90 code-split gate proof (served-HTML chunk-absence probe) and
  mind the session-193 lazy-chunk uniform class before adopting budgets.
  (2026-12-24, session 228; MEASURED NO-GO — the fully implemented split
  candidate A/B'd +18 uniform x 19 rows against -185 on the detail row
  (net +157 table-wide) and the extracted chunk costs 683 B gz against the
  ~203 B it vacates, so expands LOSE too. Furniture stays inline; numbers
  in PERFORMANCE.md; zero app diff shipped.)
- [x] Ops: `/driver/[orderId]` is a NEW crawlable-shaped route living under
  the robots-disallowed `/driver` prefix — verify by served header (curl the
  live web app), not by file reading, and fold the check into the e2e
  zz-sort SEO leg that already walks robots/sitemap invariants; extend the
  check so a future public route under a disallowed prefix cannot hide
  (assert the exact prefix list the robots.ts ships).
  (2026-12-24, session 229; SERVED-truth leg in seo.spec.ts: exact 10-prefix
  Disallow set + private-shape coverage incl. `/driver/<uuid>` + public
  negative controls + no sitemap `<loc>` under any disallowed prefix; RED
  controls fired each layer separately on rebuilt sabotage, both reverted;
  251 legs green x2 fresh-seed; zero app diff — the tick exhausts Phase 32,
  Phase 33 opened from the evergreen loops.)

## Phase 33 — Crawl-surface hardening & driver-surface product follow-through (opened 2026-12-24, Phase 32 exhausted; from the Ops / Product / UX / Test evergreen loops)

- [x] Ops: robots.txt is only ADVISORY — the live `/driver` response was
  curl-verified this session to carry no `X-Robots-Tag` header and
  `next.config.mjs` ships no `headers()`. A crawler ignoring robots.txt can
  still index authenticated surfaces. Add a `headers()` rule emitting
  `X-Robots-Tag: noindex, nofollow` for the private route groups
  (`/account`, `/admin`, `/checkout`, `/dashboard`, `/driver`, `/favorites`,
  `/login`, `/orders`, `/register` — mirror the session-229 pinned list,
  single source or a drift comment), verify by served header via curl on the
  live app (not by config reading — session-229 doctrine), and fold one
  header pin into the SEO leg. Headers are config-level: no page-JS delta,
  but the budget-table N/A must be argued in DEVLOG, not assumed.
  (2026-12-24, session 230; `headers()` answers the header on all 10
  private groups — robots.ts AND next.config.mjs both spread/map a new
  `lib/private-routes.mjs` single source, so the lists cannot drift; served
  curl 14/14 private paths incl. `/driver/<uuid>` + 4 clean public controls;
  SEO leg gained layer 4 — probes ride the SERVED disallow set + a creep
  veto; live RED control failed EXACTLY the `/driver` header assert on
  config sabotage; IN-PATH A/B manifest byte-equal = budget N/A measured,
  not assumed; 251 legs green x2 fresh-seed, API diff 0 lines.)
- [x] Product: the driver detail (session 225) renders only EXTERNAL Google
  Maps deep links for pickup/dropoff (`mapsHref`) although the page holds
  BOTH coordinate pairs and `OrderRouteMap` — in-app since session 159 and
  already proven on the receipt body — takes exactly that shape. Adopt the
  in-app route map (two pins, bounds-fit) on `/driver/[orderId]`, keep the
  external link as an "Open in Maps" CTA, mind the session-193 lazy-chunk
  uniform class: the map machinery must ride a `dynamic()` split or the
  page-local A/B will show it (session-228's split math is the worked
  example — a split that LOSES must not ship). e2e: extend the zz-driver
  detail family; bundle: IN-PATH A/B, pre-fund the uniform delta.
  (2026-12-24, session 231; the receipt's `OrderRouteMapView` mounts on the
  driver detail behind the same real-coordinate gate — no pickup pin renders
  NO card; the two external links stay as CTAs. Zero new message keys/lazy
  entries/Tailwind combos, so the IN-PATH A/B read 18 rows d=0 with
  `/driver/[orderId]` +860 page-local and the `/orders/[id]` +569
  shared-regroup leg adopted. New zz-driver-detail legs: one-pin fixture
  render, saved-address two-pin + CTA hrefs, off-map silence, and the
  chunk-block absorb leg riding the choke-point boundary.)
- [x] UX: the detail surface has never been keyboard-walked —
  focus-skip-a11y pins the driver INBOX ring only, and the detail page's
  actual focusables (back link, status, maps CTAs) shifted across sessions
  225–226. Add one signed-in driver tab-cycle leg to the existing spec
  (full-cycle walk per session-120: anchor via the skip link, filter the
  phantom body stop), asserting the detail card's CTAs are reachable in DOM
  order with the :focus-visible ring contract. Pure e2e; zero app diff
  unless a real focus bug surfaces (then it's a fix increment).
  (2026-12-25, session 232; the session-231 route card IS tab focus —
  the walk pins back -> pickup-maps -> call -> leaflet-container -> zoom-in ->
  zoom-out -> attribution x2 as the document TAIL (paths are not stops in
  Leaflet 1.9), every stop ringed, with the container's honest 1px-offset
  deviation documented (leaflet.css visual-tweaks tie-and-win over the
  global rule); read-only FO-SEED3 fixture; e2e 253->254 green x2 fresh-
  seed + timing gate OK; app diff 0.)
- [x] Test: `robots.txt`/`sitemap.xml` are UNPINNED for the
  `Host:`/`Sitemap:` lines' host derivation — the session-229 leg pins
  Disallow shapes, and the old leg pins `Sitemap: <SITE_ORIGIN>/sitemap.xml`
  only. Decide whether `Host: http://localhost:3000` (from `siteUrl()`) is a
  supported contract or test-environment leakage, pin the outcome, and if
  the answer is env-dependent, assert it against both origins the CI
  provides. Small, self-contained, e2e-only.
  (2026-12-25, session 233; DECISION: the fallback origin is the supported
  contract, not leakage — same literal .env.example ships and every
  pre-existing pin rides it; CI sets NEXT_PUBLIC_SITE_URL nowhere, pinned
  mechanically by a new 4-case file-read selftest on the ops-selftests
  line. New e2e leg pins one origin-clean Host:/Sitemap: line + the
  cross-surface invariant (every sitemap <loc> and the restaurant
  canonical/og:url share the Host origin). Three-arm live probes caught the
  bake asymmetry — robots.txt is build-static, sitemap.xml request-derived
  (runtime-only override SPLIT them; live RED control failed exactly the
  cross-surface assert) — closing it is Phase 34 #1. Full e2e 254->255
  green x2 fresh-seed + timing gate; app diff 0.)

## Phase 34 — Crawl-surface consistency, sitemap freshness, keyboard parity & crawl fetch cost (opened 2026-12-25, Phase 33 exhausted; from the Ops / Product / UX / Perf evergreen loops)

- [x] Ops: close the crawl-surface origin BAKE asymmetry the session-233
  probes caught — `app/robots.ts` is a PRERENDERED static metadata route
  (`○ /robots.txt`; its `Host:`/`Sitemap:` lines bake the BUILD-time
  NEXT_PUBLIC_SITE_URL) while `sitemap.xml` is force-dynamic and page
  canonical/og:url derive per request, so a runtime-only env override
  serves split-brained surfaces (the dev host proved it; the seo leg now
  fails exactly there). Flip robots.ts to request-time derivation
  (`export const dynamic = 'force-dynamic'` — the sitemap's own
  precedent) so `siteUrl()` is the single derivation MOMENT across every
  absolute crawl URL; live-prove a runtime-only override moves robots.txt
  AND sitemap.xml together; update the session-233 leg doc block in the
  same breath (the literal pin stays green on CI either way — the env key
  is set nowhere); argue the budget N/A by measurement, not assumption
  (metadata routes ship no page-manifest entry — grep it; then IN-PATH A/B
  anyway per the session-184 class).
- [x] Product: `sitemap.xml` ships NO `<lastmod>` anywhere (session-233
  probe dump: `<loc>`/`<changefreq>`/`<priority>` only) — crawlers weigh
  lastmod above changefreq hints. `MetadataRoute.Sitemap` supports it
  natively and the restaurant list payload ALREADY carries `updatedAt`
  (curl-verified session 233): give each restaurant entry its own row
  timestamp; decide honestly what home/map get (max-of-rows vs nothing —
  a fabricated constant lastmod is worse than none). Pin the SERVED XML:
  ISO date shape, per-entry pairing against the API payload (NEVER
  literals — `updatedAt` drifts with any mutation), vacuity veto. e2e +
  maybe one message-free app diff; watch the seed-absolute contract.
  (2026-12-25, session 235; per-restaurant `lastModified: updatedAt` —
  the installed-Next key is `lastModified` not `lastMod`, and string
  values serialize VERBATIM so the wire ISO is byte-identical to the API
  payload (live-proven, incl. a psql-bump drift-follow); STATIC entries
  ship NO lastmod by decision (deploy-moved content, none beats wrong);
  `Restaurant` web type gains the field (type-only, zero bytes); new
  seo.spec leg: ISO shape + vacuity veto (count == rows) + byte-exact
  payload pairing + static-entry decision pins, zero literals; full e2e
  255->256 green x2 fresh-seed + timing gate OK; bundle margins +45..+55
  unchanged; API diff 0.)
- [x] UX: keyboard-walk parity for the remaining customer surfaces —
  `focus-skip-a11y` walks dashboard, kitchen, driver inbox + detail,
  admin, skip link, mobile cart/checkout (sessions 120/232) but
  `/favorites`, `/addresses` and the RECEIPT page (OrderVerify island +
  rating card, sessions 76/81) have NO full-cycle tab legs. Add them per
  the established doctrine (anchor on the skip link, filter the phantom
  body stop, exact computed-ring equality, real Tab presses only); pure
  e2e with zero app diff UNLESS a real focus bug surfaces — then it is a
  fix increment and NEW UI COPY must respect the session-159
  spec-pinned-label rule.
  (2026-12-25, session 236; FOUR legs, 256->260, ZERO app diff — no
  focus bug surfaced, every new stop wore the global ring on first
  measurement. Page-scoped walker branches only (favorites-groups
  heart/add/link, address-row `addr<r>:<b>`, rating-radio — inert on the
  twelve older legs, which passed byte-identically). Favorites rides an
  INTERCEPTED payload (seed-millisecond group order is otherwise
  timing-dependent); addresses walk the live seeded book without ever
  activating a mutation button; the island leg pins both proof rungs
  (wrong email keeps the ladder, no focus drop; right email GETs to the
  receipt, lazy route-card mount gated before walking); the rating
  WIRE TRUTH pinned live: an UNCHECKED star group still contributes
  exactly ONE stop — Chromium starts the group on the FIRST radio — and
  the native-disabled `!draft` Submit widens the ladder by exactly one
  stop once an arrow picks a star. Full e2e 260/260 green x2 fresh-seed
  + timing gate OK; bundle margins +45..+55 unchanged (zero app bytes);
  dynamic-guard 11/11/0.)
- [x] Perf: per-crawl cost of `sitemap.xml` — every request re-fetches the
  FULL restaurant list through the API (force-dynamic, no cache layer:
  crawlers and monitors hammer it), and the API-down catch() degrades to
  the two static entries. Measure with the session-79 query-logger rig at
  seed scale AND an inflated corpus (session-153 injective-code idiom),
  then decide: a bounded in-process snapshot (`SITEMAP_TTL_SEC`,
  garbage→default, `0` = always live — the session-67/80 knob doctrine)
  serving the last good list during an outage, vs status-quo plus a
  docs/PERFORMANCE.md record. Whichever way, pin the API-down branch
  behavior with the flip (e2e or live smoke), and sweep the new knob into
  every registration site per the alert-rule-seven-sites precedent if it
  reaches config validation.
  (2026-12-26, session 237; DECISION: snapshot SHIPS — both premise halves
  corrected by measurement: the old feed never fetched the FULL list (one
  default-page call, silent truncation at the API's limit-20) and the list
  route costs TWO statements on a short page (TypeORM 0.3.31 lazyCount
  skips COUNT — new wire truth, recorded). The fetch became a bounded
  page walk (50/page × 40 pages, id de-dup, loud `SITEMAP_LIST_TRUNCATED`)
  behind `SITEMAP_TTL_SEC` (default 600, garbage/blank→default, `0`
  always-live; resolved once at module load per the knob doctrine; NOT an
  API-config key — env.validation untouched; docker-compose web gains the
  runtime passthrough). Outage = last-good snapshot (paths + stamps, so
  origin re-derivation survives the kill — session-234 contract intact);
  TTL=0/no-snapshot keeps the static-only shape but LOUD. API-side
  enabler: every list sort branch ties on `r.id ASC` (5-branch spec pin +
  real getSql() clause pin). Suite stays live-semantics via web boot
  `SITEMAP_TTL_SEC=0` (playwright env + boot-env-contract third case,
  RED control proven). Ladder @2000 rows: cold walk 120 stmts/40 hops/
  0.606 s; warm 0/40/0.195 s; snapshot 0/0/0.022 s. 47/47 live smoke incl.
  the re-store, SERVED rung, recovery, bound+warn and byte-identity arms;
  full e2e 260 ×2, jest 134/2158 (+6), budget rows byte-identical (IN-PATH
  A/B CI-clean), drift N/A (no entity/migration). Harness truths caught:
  build-time NEXT_PUBLIC inlining kills runtime overrides (smoke runs on
  the CI-clean build), the next-server CHILD survives wrapper kills
  (listener-pid kills + boot identity veto), outage legs must exceed the
  TTL first, cross-arm legs need a 16 s API-cache flush.)

## Phase 35 — Scale-shape follow-ups from the sitemap audit (opened 2026-12-26, Phase 34 exhausted; from the Perf / Test / Ops evergreen loops)

- [x] Perf: the storefront MAP page fetches pins via
  `api.listRestaurants({ limit: MAP_LIMIT })` with `MAP_LIMIT = 50` —
  exactly the API's hard clamp, so ONE page (max 50 pins) is the shipped
  ceiling: above 50 restaurants the map silently under-reports while
  `total` says otherwise. Measure the fetch cost at seed scale AND an
  inflated corpus with the session-237 rig, then decide: a bounded page
  walk (the sitemap's shape, now stable thanks to the `r.id` tiebreaker),
  an explicit server-side "all public pins" endpoint, or keep the bound but
  make it VISIBLE (honest "N of M pins" UI count). The session-70 map ships
  deliberate OFF-map rows (Bowl House) — any walk must keep the e2e
  pin-list contract green. (2026-12-26, session 239; measured first: the
  walk costs 41 hops / 122 statements at a 2006-row corpus vs the list
  clamp shipping 50 of 2006. DECIDED the dedicated endpoint:
  `GET /restaurants/pins` — one hop, constant 3 statements at any scale
  (FILTER aggregate + capped slim SELECT LIMIT 2000 + batched hours),
  half pairs count UNMAPPED, order = rating DESC/id ASC; map page +
  e2e contract unchanged; `map-pins.http.spec.ts` + 4 service units.)
- [x] Test: pagination-stability live-driver spec — seed fixture rows TIED on
  each sortable column (equal ratings, equal fees, same `createdAt` ms),
  assert page1 ∩ page2 = ∅ and page1 ∪ page2 = prefix of a full unpaginated
  read for all three sorts, and pin the lazyCount statement shape (short
  page: exactly ONE row-select + hours batch, NO count arm; full page: the
  count arm EXISTS) with the session-171 counter rig — today both facts
  live only in a scratchpad smoke and a DEVLOG line. (2026-12-26, session
  238; `pagination-stability.http.spec.ts` — 7 rows tied on ALL three keys
  over the real driver, `search=` tag isolation; disjoint pages == canonical
  full read + `r.id ASC` tiebreaker in the SELECT text for all three sorts;
  all three lazyCount arms exact-count pinned (3/2/2 statements); RED
  control = dropping the tiebreaker fails EXACTLY the stability arms; CI
  harness arms RED-when-starved verified; 135 suites/2165 tests.)
- [x] Ops: `docs/ARCHITECTURE.md` deploy-environment contract section —
  the session-237 probe caught the class head-on: `next build` INLINES
  `NEXT_PUBLIC_*` keys that exist at BUILD time into BOTH bundles (runtime
  overrides are dead), keys absent at build stay live server-side reads, and
  plain server-only knobs (`SITEMAP_TTL_SEC`) never reach the client. Write
  the bake-time-vs-runtime table down (which key, which moment, which
  surfaces move), incl. the session-233/234 origin findings and the CI
  no-`.env.local` shape — today this knowledge is scattered across DEVLOGs.
  (2026-12-26, session 240; new `## Deploy environment contract` section —
  key x moment x surface table, Dockerfile BUILD-ARG-vs-runtime split, CI/
  dev-host/e2e shapes, the retarget-needs-CI-clean-build doctrine; every
  mechanism row RE-PROVEN live on this tree (Next 15.5.28) by a marker-value
  build: baked literals in the shared client chunk + both metadata-route
  files, ZERO `process.env.NEXT_PUBLIC_*` reads left in `.next/static` or
  `.next/server`, `SITEMAP_TTL_SEC` 0 client / 1 server hit, and the prior
  CI-clean build's artifacts showed the live-read shape on both sides.)
- [x] Perf: k6 crawl-cost regression arm — fold a `sitemap.xml` (+
  `robots.txt`) leg into the guest read profile (`ops/load-test-guest.js`,
  session 182) with its own Trend + a statement-count threshold, so the
  snapshot's amortization is GATED not remembered; read
  references/k6-guest-arm.md first per the skill. (2026-12-28, session 241;
  legs 5+6 ride a scratch `next start` the rig builds into the IGNORED
  `apps/web/.next-perf` distDir sibling (new `NEXT_DIST_DIR` hook in
  next.config.mjs; appDir-relative by necessity — Next 15.5 concatenates
  ABSOLUTE distDirs under the app dir and a `../` escape breaks type
  resolution, both live-caught; `next build` rewrites next-env.d.ts/
  tsconfig.json under a custom distDir → the rig restores them when they
  were clean) and passes via `WEB_URL` — own `crawl_reads` counter (2×iters,
  folded) + `sitemap_ms`/`robots_ms` trends; the gate is pure access-line
  arithmetic (zero SQL-log tampering): pino logs the full req.url, ONLY the
  page walk sends `limit=50&page=`, so walk fetches in the window must be
  >=pages (liveness floor), a whole number of walks, <= (floor(window/ttl)
  +1+2)×pages (amortization ceiling; pages live from `count(restaurants)`),
  and agree with the web log's SITEMAP_SNAPSHOT_STORED count; a TTL=0
  live-control restart + K direct sitemap fetches (== K×pages fetches, 0
  stores) kills the vacuously-green class; first live GREEN: 30 iters/194
  reqs exact, ~30 sitemap legs cost ONE walk; tighten-to-prove
  `PERF_CHECK_WALK_FETCH_MAX=0` → red naming the regression alone;
  `PERF_CHECK_WEB=0` → pre-241 134-req shape byte-identical green; busy
  web port → exit 2 before side effects; +17 analyzer selftests (51 total)
  + source-drift trio (PAGE_LIMIT/fetch-template/rig-grep) + body-contract
  matrices in the ops contract test; live-caught rig bugs fixed in-session:
  Next 15.5 CONCATENATES an absolute distDir under appDir (path.join) and a
  `../`-escaped one breaks metadata type resolution — the build now lives
  in the IGNORED `apps/web/.next-perf` sibling (dev-server hygiene: plain
  `.next` never sees scratch-baked origins) —
  and `next build` rewrites next-env.d.ts/tsconfig.json under a custom
  distDir — the rig now restores them when they were clean.)

## Phase 36 — Web-log sentinels, snapshot unit truth & history persistence (opened 2026-12-28, Phase 35 exhausted by session 241; from the Ops / Test / Perf evergreen loops — the only Phase 5 leftovers are the two 🔒 payment adapters, blocked on real API keys by design)

- [x] Ops: the web process's crawl SENTINELS log to stdout where nobody
  reads them — `SITEMAP_LIST_TRUNCATED` (feed clipped at MAX_PAGES x
  PAGE_LIMIT = silent SEO loss above 2000 restaurants) and a
  `SITEMAP_SNAPSHOT_SERVED` storm (the API is down and the snapshot is
  masking it) are each exactly the class an operator must learn about the
  same day. Ship `ops/web-log-scan.sh` (alert-scan exit-code doctrine
  0/1/2): read a bounded tail of the web log from a path OR `docker logs`
  (compose shape), count each marker in the window (`WEB_LOG_SINCE_MIN`,
  default 1440), thresholds env-knobbed (truncated = CRITICAL by default —
  one line means the ceiling hit; served storm = warning above N), systemd
  timer + unit table like the other ops runners. The log lines themselves
  may gain the machine-shape prefix per session 181's MARK-window lessons.
  (2026-12-28, session 242; `ops/web-log-scan.mjs` pure analyzer + thin
  `.sh` wrapper: bounded-tail FILE source (`next start` writes bare lines —
  the tail IS the window, `windowEnforced:false` says so) OR `docker logs -t
  --since` window; 4 sentinel counts with entries/total/stale_sec detail;
  CRITICAL `sitemap_list_truncated` fires at >=1 (floor 1), WARNING
  `sitemap_snapshot_served_storm` strictly above N (default 5); dead/empty
  source exits 2 never green; hourly systemd timer; 22-case selftest incl.
  the marker source-drift guard against `app/sitemap.ts`; ops selftests
  104->126; LIVE smoke 29/29 incl. the real TRUNCATED line at 2006 rows
  and storm/truncated knobs flipping the verdict.)
- [x] Test: the SITEMAP_TTL_SEC snapshot logic (store / in-TTL hit /
  expiry re-fetch / outage last-good serve / TTL=0 bypass / garbage->
  default) lives inline in `app/sitemap.ts` and is exercised ONLY by the
  nightly k6 gate end-to-end — the e2e boots with TTL=0 on purpose, so no
  PR-time unit rung exists. Extract a DI-free `lib/sitemap-snapshot.ts`
  (behavior byte-identical; the module keeps its own state through it) and
  pin the full matrix with node:test (the site-origin.test.mjs home),
  incl. the outage arm never storing a partial walk (session 237 rule).
  (2026-12-28, session 243; `lib/sitemap-snapshot.ts` — verbatim extraction
  with an OPTIONAL-deps factory (`createSitemapSnapshot`) whose defaults
  bind lazily to the same globals the inline code used; `app/sitemap.ts` is
  now a thin caller keeping only the feed shape + lastmod contract;
  `API_URL` moved verbatim to `lib/api-url.ts` because node's strip-only
  mode cannot load `lib/api.ts` (parameter-property class) — single-source
  fallback pinned by a drift guard; `e2e/sitemap-snapshot.test.mjs` 20
  cases incl. the exact TTL boundary (age==ttl misses), partial-walk-
  overwrite refusal, stale_sec growth, MAX_PAGES arm byte pins, ALL FOUR
  emitted lines round-tripped through the REAL `parseWebLog`, and the
  production singleton booted 3x via env+cache-buster imports (7/0/garbage);
  ops selftests 153->173 green under the CI clean-env shape; scanner + k6
  source-drift guards re-pointed at the new home + wiring asserts; LIVE
  smoke 22/22 on real next start + compiled API (STORED byte-exact, silent
  in-TTL hit byte-identical XML, expiry re-walk, kill-the-API SERVED last-
  good with 8/8 urls, recovery re-store, dev DB row deltas 0/0).)
- [x] Perf: seed scale = ONE page, so the amortization gate's pages arm
  has only ever run live at pages=1. Execute a one-off inflated arm the
  session-181/237 way: scratch DB + psql-inserted extra restaurants to 51
  rows (2 pages), run the guest gate with WEB_URL, pin the EXACT
  predictions (amortized window = 2 walk fetches / 1 store; live control =
  2K fetches / 0 stores), record in docs/PERFORMANCE.md — no CI change,
  the selftests keep the scaled arm honest from now on.
  (2026-12-28, session 244; `PERF_CHECK_INFLATE_RESTAURANTS=45` rig knob
  (default 0, nightly byte-identical) landed 6 seed + 45 rating-1.0
  synthetic = 51 restaurants = 2 walk pages, INSERTed post-seed pre-boot;
  live green EXACT — window 2 walk fetches / 1 STORED / pages 2 / ceiling
  6=(1+2)×2 double-scaling, control 8/8 fetches (=K×2)/0 stores, log-wide
  page= lines 10 = 2 arm + 8 control, STORED entries=51; guest shape
  unchanged 30 iters/194 reqs; ops selftests 173/173 green under CI
  clean-env; recorded in docs/PERFORMANCE.md "Scaled one-off arm".)
- [x] Ops: the nightly verdict is ephemeral — the run JSON lands in a
  TMPDIR dir pruned in 24 h, so "was the gate green last week?" is
  archaeology (session 110 solved the same class for fixture timings via
  bounded history). Append one JSONL line per run to a stable path
  (last ~20 records, prune inline), include the LAST verdict + age in
  `ops/alert-scan.sh`'s output (a dead nightly must never look like a
  quiet gate — session 109's smoke-detector rule), + a systemd-path note
  for the timer env.
  (2026-12-28, session 245; `PERF_CHECK_HISTORY` writer — finish() derives
  the compact record FROM the full verdict JSON via jq -c, appends on EVERY
  exit incl. pre-flight rig-broken, tail-19+mv inline prune to 20,
  best-effort never moves the exit code; alert-scan FOURTH side-read
  `nightlyVerdict` — newest VALID record back-scan, STRICT `nightly_stale`
  merge above ALERT_NIGHTLY_STALE_HOURS (default 30) + NIGHTLY STALE stderr
  note, configured-path-empty pages / silent-default absent rides
  unavailable and never pages, zero HTTP so the healthy-poll shape stands;
  both example systemd units pin the same absolute path (StateDirectory +
  Environment pair); live proof — green arm exact record, 24->20 prune with
  rig-broken tail, default-path write, and all six scan arms on the real
  dev API; jest 136/2186 (+14), ops selftests 173 unchanged,
  PERFORMANCE.md section shipped.)
- [x] Test: bidirectional public-route coverage — seo.spec pins served
  shapes (disallow set, loc origins, no-leak invariant) but nothing
  enumerates: EVERY genuinely-public page must appear in the sitemap, and
  no private/no-index route may. Drive the list from the app router
  directory (dynamic-guard style static scan) + the runtime route list
  from the e2e webServer, fail on a new public page without a feed entry
  (and on the reverse), keeping session 229's cross-surface invariant as
  the served-truth half.
  (2026-12-29, session 246; seo.spec fifth leg — static app-router scan
  + runtime route-table parity against the webServer's own build manifest
  + four-bucket ratchet (feed static / feed dynamic / crawlable shell /
  served-robots private, double-claim + stale-entry vetoes). Forward:
  feed statics advertised + restaurant <loc> set-EQUAL the live rows
  against the feed's own 2000-walk cap; reverse: no served loc matches
  any non-public shape. DECISION recorded (no product change): /cart +
  /offline are crawlable SHELLS — never advertised, never disallowed.
  Proven with FOUR live sabotage arms (unclassified ghost page, shell
  advertised in the feed, feed entry dropped, phantom manifest route);
  the first arm also caught expect-without-matcher as a silent no-op.
  Full e2e 260->261 green x2 fresh-seed + timing gate OK; API/web delta 0.)

## Phase 37 — Structured data, nightly trend & late-surface parity (opened 2026-12-29, Phase 36 exhausted by session 246; from the Product / Ops / Test / UX / Perf evergreen loops)

- [x] Product: JSON-LD structured data on restaurant pages — no
  schema.org markup exists anywhere; `generateMetadata` ships
  OG/Twitter only. Embed server-side `LocalBusiness` + a
  `servesMenu` list of AVAILABLE dishes (prices from the same payload —
  integer cents formatted, never recomputed) on
  `GET /restaurants/[id]`'s SSR HTML; dead/outage branches ship NO
  markup. e2e shape pins (parse the script tag, assert field presence
  against the live API payload); SSR-only so the bundle table cannot
  move — prove with IN-PATH A/B anyway. EN/ID irrelevant for JSON-LD —
  record that decision.
  (2026-12-29, session 247; server-only `lib/json-ld.ts` (standalone
  exports, client-chunk discipline) + ONE script tag on the detail
  success path; two new seo.spec legs — payload-mirrored shape + locale
  byte-identity, then dead-404 zero-markup + live sell-out set-drop +
  hostile-rename escape proof (suite 261->263, green x2, timing gate OK);
  both product guards proven live by RED sabotage arms; outage no-markup
  proven on the wire via live API-kill curl; bundle IN-PATH A/B
  byte-identical on all 20 rows; ARCHITECTURE rule shipped.)
- [x] Ops: nightly-trend view over session 245's
  `perf-check-history.jsonl` — the 20-record file exists but nothing
  reads it back: emit a verdict-streak + per-profile p95
  min/median/max table (the fixture-timing-summary shape) from the
  newest run INSIDE `ops/perf-check.sh`'s finish and a standalone
  `ops/perf-check-trend.mjs` reader, with node:test arms over
  synthetic histories (torn lines, future stamps, all-red streaks,
  single record). PERFORMANCE.md gains the trend section.
  (2026-12-29, session 248; records gained p95Write/p95Guest from the
  same verdict JSON, finish() prints the table on stderr best-effort
  (exit NEVER moves — sabotage-proven live: read-only dir -> both
  WARNINGs, rc stays 2); reader never gates, validity byte-compatible
  with the 245 sentinel, dash-never-0 + (n=...) sample disclosure,
  trailing-only streak, future-stamp clamp; 13 node:test arms, ops
  selftests 173->186 under env -i; live full green write arm recorded
  real p95 12.88758 and table median 15.1 over the 2-sample window;
  PERFORMANCE.md trend section shipped.)
- [x] Test: served pin for the DEAD-restaurant noindex —
  `generateMetadata`'s catch branch ships `robots: { index: false,
  follow: false }` but nothing asserts it reaches the wire: e2e (or
  curl-smoke) leg proving a dead uuid's HTML carries the meta-robots
  tag + NOT FOUND status + zero `application/ld+json`-adjacent crawl
  bait, while an API-DOWN detail page (session 77 rule) keeps
  noindex ABSENT — the transient-outage split pinned from the served
  side at last.
  (2026-12-29, session 249; served-HTML leg in seo.spec - dead uuid =
  hard 404 + one noindex meta tag (SSR AND every hydrated tag) + zero
  ld+json anywhere; REAL mid-suite API kill = 200 + ZERO robots markup
  anywhere + api-offline card + honest title. Live discovery: the
  built-in not-found page OWNS the SSR head (plain noindex, root title)
  and the catch-branch robots rides only the payload until hydration
  applies it as a second tag - the contract is pinned semantically.
  Outage veto proven by a RED sabotage arm on the exact failure
  message; the leg's re-spawn joined boot-env-contract as the THIRD
  site, all three proven equal; suite 263->264 green x2 fresh-seed +
  timing gate OK; ARCHITECTURE head-ownership bullet shipped.)
- [x] UX: late-surface empty/loading/error parity — session 91's
  honesty audit predates the surfaces that shipped after it:
  `/driver/[orderId]` (session 225), `/dashboard/reviews` (session
  102) and the OrderAgain result panel (session 107) each need the
  PortalLoadFailed/PortalOffline + never-claim-empty-over-failure
  contract, EN/ID, with targeted e2e pins mirroring portal-states.
  (2026-12-29, session 250; audit verdict: the driver detail page
  already SHIPPED the split (session 226) but nothing pinned it; the
  reviews page had TWO real lies — the auth→list window painted a
  bare header (skeleton `reviews-loading` now, plus a
  `reviews-feed-loading` testid on the feed arm) and a failed LOAD
  MORE flipped `feedFailure` and HID the successfully loaded rows
  behind a page-level card (now an amber `rv-more-failed` strip
  keeps last-good pages on screen, the button IS the retry);
  OrderAgain's dead-ladder arm moved onto the shared furniture via a
  `compact` prop on PortalOffline/PortalLoadFailed (same
  api-offline/portal-load-failed testids, roles and PortalStates
  EN/ID copy at card-in-card sizing; zero new message keys). New
  `late-surface-states` spec 7 tests (all four behavior legs
  RED-first on the stashed tree); bundle: IN-PATH A/B 6 rows moved
  (+114/+185/+126 page-local, −390/−392 shared-regroup on the two
  detail/receipt rows that inlined the module, +243 /orders/my),
  adopted prior-CI + exact delta.)
- [x] Perf: the walk-ceiling scale arm — session 244 proved pages=2;
  inflate a scratch corpus ABOVE `MAX_PAGES x PAGE_LIMIT` (50 x 40 =
  2000) in one-off arms (a second `PERF_CHECK_INFLATE_RESTAURANTS`
  draw + raised knobs), prove `SITEMAP_LIST_TRUNCATED` fires live on
  the real web stdout tail AND the `ops/web-log-scan.sh` CRITICAL
  verdict reads it, record the amortization arithmetic at the ceiling
  in docs/PERFORMANCE.md.
  (2026-12-30, session 251; 2010-row guest arm went GREEN with the
  sentinel fired once (`entries=2000 of total=2010 at MAX_PAGES=40`)
  on the real next-start tail + shipped scanner exit 1 CRITICAL over
  the same file; the rig gained a permanent above-ceiling drill block
  (warn==store + fired-set pins, inert below the ceiling) and the
  ceiling mirrors are contract-test pinned. LIVE-CAUGHT rig bug: the
  pages budget must CLIP at MAX_PAGES - run 1 REDed liveness/stores/
  control on `ceil=41` vs the true 40-fetch walk, fixed + pinned.)

## Phase 38 — Feed-budget truth, refund visibility & mobile parity (opened 2026-12-30, Phase 37 exhausted by session 251; from the Test / Perf / Ops / Product / UX evergreen loops)

- [x] Test: pin the ceiling arithmetic as a unit twin — the session-251
  ceiling drill runs live but only through a full k6 guest arm;
  `ops/perf-check.analyze.test.mjs` carries 2-page/3-page arms, never the
  CLIPPED shape: add `--crawl-pages 40` arms (40 fetches / 1 store /
  ceiling `(w+3)x40` / control 160) AND a pages-mismatch red arm (fetches
  40 vs crawl-pages 41 — the exact run-1 bug class) so the clip fix is
  fixture-guarded, not just live-guarded.
  (2026-12-30, session 252; six ceiling arms on the run-2 shape (29 iters /
  188 reqs / 33 s / ttl 600): clipped 40-page walk GREEN with ceiling 120 +
  windows 3 pinned, ceiling rule LIVE at 160-vs-120 single-reason red,
  40-vs-41 mismatch red carries EXACTLY the run-1 analyzer pair (vacuous
  liveness + fractional-store disagreement), TTL=0 control 160=4x40 GREEN
  stores-inert, 160-vs-41 whole-walk red as the shell 160!=164 twin, plus a
  CLI `--crawl-pages 40` round trip; all four rules sabotage-proven red;
  ops selftests 186 -> 192 under env -i, 12-file CI line unchanged)
- [x] Perf: the statement-budget side of the ceiling walk — the drill
  counts FETCHES; session 79/150's query-logger windowing never saw a
  clipped walk. One-off arm on the 2010-row corpus (reuse
  `PERF_CHECK_INFLATE_RESTAURANTS` + the log_statement='all' rig): exact
  statements for one full clipped walk (expect 2-3 per hop -> 80-120),
  EXPLAIN proof the rating-DESC/id-ASC sort stays index-served at 2010
  rows, and the per-hop buffer count vs the 51-row shape — record in
  docs/PERFORMANCE.md next to the session-251 table.
  (2026-12-30, session 253; per-hop marker windows: EXACTLY 3 statements on
  all 40 hops -> constant 120 for any corpus >= 2000 (lazyCount's 2-stmt
  arm structurally cannot fire on a clipped walk); EXPLAIN arms 80 buffer
  pins/~3 ms per hop, 3200 pins per walk, heap-resident; the "index-served"
  premise is FALSE BY CONSTRUCTION and proven so — enable_seqscan=off
  STILL plans heap scan + sort (no rating btree exists; session-79
  decision quantified at ceiling + JIT-trap record); 2000 distinct ids
  across 40 pages = tiebreaker holds at the ceiling; six rig-side harness
  traps caught, zero product bugs)
- [x] Ops: crawl-coverage visible in the ADMIN panel before the nightly
  scans — above 2000 restaurants the sitemap goes blind to the tail and
  today the only signal is a web-log CRITICAL (next scan + tail bound).
  Surface `sitemap coverage = min(total, MAX_PAGES x PAGE_LIMIT) / total`
  on the admin overview (API-side constant mirror + DTO field, pinned by
  the same drift discipline as the ops mirrors; web card EN/ID; spec +
  live smoke).
  (2026-12-30, session 254; API mirror + derived ceiling pinned by the same
  ops-contract grep discipline (sabotage-proven red), zero-statement embed in
  overview(), live smoke 15/15 on a 2006-row corpus incl. clip + de-inflate
  arms, /admin card EN/ID with A/B +149 page-local adopted 142869->143017,
  e2e 271/271 green x2)

- [x] Product: customer-side refund ledger on the receipt — the
  append-only `payment_refunds` rows (session 40) are ADMIN-only; the
  web receipt shows just the accumulated `refundedCents`. Extend the
  GET /payments/:id/refunds viewer ladder with the receipt rungs (owner
  bearer, contactEmail/rt proof — read the receipt-envelope truths FIRST)
  and list per-refund amounts + dates under the existing refund note
  (EN/ID; bundle A/B; e2e pins — an empty ledger must render NOTHING,
  never an empty-state lie).
  (2026-12-30, session 255; RefundLedgerAccessGuard admits the typed-email
  presentation, the service ladder decides in memory (ADMIN short-circuit
  pays NO order read; rt keeps the money-family GUEST tier — owned mailbox
  never becomes money state), full no-oracle 404 sweep live-smoke 35/35 on
  a scratch DB, jest 2192 -> 2208, web ledger under both refund notes with
  a psql-proved empty-trail renders NOTHING, e2e 273/273 green x2, bundle
  A/B uniform +58/all rows adopted prior-CI + delta)
- [x] UX: driver portal mobile parity — session 83's 360x800 audit
  covered the storefront; the driver live board (session 58) and its
  status ladder never got viewport coverage. Tap-target sizes, sticky
  actions vs the feed, no horizontal scroll, wake-up cues reachable one-
  handed; e2e `mobile-driver` spec mirroring the mobile-cart-checkout
  pins.
  (2026-12-31, session 256; compact-only sticky job footer via the
  session-83 matchMedia gate (mirrors the FIRST actionable job's rung,
  same advance() handler + session-168 busy discipline, zero new message
  keys/CSS utilities), cue row relocated to the thumb zone on phones
  (desktop header-zone markup byte-identical) with the cue LINK grown to
  a 44px handle, gate CTA + code deep link padded to 44px; e2e
  zz-driver-mobile-parity 4 tests (gate/board/live-cue-CTA/desktop-
  absence) green x2 in the full suite, bundle IN-PATH A/B purely
  page-local `/driver` +374 (19 rows d=0) adopted 143414->143788)

## Phase 39 — Thumb-zone follow-through, feed statement truth & crawl alerting (opened 2026-12-31, Phase 38 exhausted by session 256; from the UX / Test / Perf / Ops / Product evergreen loops)

- [x] UX: kitchen cue thumb-zone parity — session 256 relocated the
  DRIVER cue into the compact sticky footer, but the kitchen board's cue
  (session 217) still renders in the header zone on phones: a prep cue
  pushed while the tablet-phone courier scrolls lands above the fold.
  Mirror the session-256 renderCue split onto `/dashboard/kitchen`
  (desktop header-zone markup byte-identical, compact renders the same
  node above the board or in a compact footer), cue link to 44px,
  e2e at 360x800 reusing the zz-driver-mobile-parity pin shapes; sweep
  the shared busy/cue specs (session-250 rule) before pushing.
  (2026-12-31, session 257; renderCue split mirrored - desktop header row in the old slot,
  compact cue rides the new sticky footer above the most-urgent-ticket CTA (LANES order x
  oldestFirst, zero new message keys, gate CTAs + cue link to 44px); the audit EXPOSED A REAL
  DEFECT - the five owner PortalTabs pills overflowed 360px by 80 (whole-document side-scroll;
  never caught before because /driver renders no tabs) - fixed with flex-wrap on the shared
  component; zz-kitchen-mobile-parity 4 tests, own-job live leg on seed-quiet Seoul Street
  (cue-in-footer in viewport + no ghost CTA, confirmed->preparing move, cancel cleanup); full
  suite 277 -> 281 green x2 on the config boot env (a hand-booted :3000 WITHOUT SITEMAP_TTL_SEC=0
  forged the 3 seo.spec sitemap reds on the 2nd pass - harness class, zero product bugs);
  A/B kitchen +416 page-local adopted 144634 -> 145050, 15 rows byte-identical)
- [x] Test: `/driver/[orderId]` job card at 360x800 — session 256 audited
  the board; the detail surface (session 225) never got viewport
  coverage. Audit + fix (tap targets, pickup/drop-off stack, sticky
  ladder vs the live feed strip, no horizontal scroll), e2e spec
  mirroring the mobile-parity pins; the detail spec's own state contract
  (self-created order, cancel/unassign cleanup) carries over.
  (2026-12-31, session 258; compact-only sticky footer mirrors the VIEWED job's
  ladder rung - NONE at confirmed/terminal, the feed-driven re-read grows it, a
  real preparing->delivering move flips the SAME handle to Mark delivered; the
  action-error strip lives inside the footer above the CTA, the syncIssue strip
  stays the feed channel's voice; silent re-reads defer while a PATCH is in
  flight and flush on release (board discipline); the audit EXPOSED A REAL
  DEFECT - both gate-card CTAs measured 40px (session-256 never reached this
  surface) - both to inline-flex min-h-11; zz-driver-detail-mobile 3 tests,
  RED-first proven on HEAD (40px + absent-footer failure messages), own order
  + unassign cleanup, FO-SEED3 read-only; full suite 281 -> 284 green x2 with
  the timing gate; A/B +627 page-local adopted 142970 -> 143597, 19 rows
  byte-identical; left open: shared OrderRouteMapView Leaflet zoom tap targets
  at 360 (uniform class across receipt + detail - next increment) and the
  board's non-driver CTA (same 40px class))
- [x] Perf: statement-shape pin for the driver feed at scale —
  `findForDriver` is a repo `find` on the eager-items Order entity, so
  every page-1 poll costs the session-146 DISTINCT-ids + IN-batch pair;
  the board embeds items, so the QB single-join alternative (session-146
  probe) is the candidate. Query-logger windows on an inflated
  assignments corpus: current shape exact-counted, QB arm A/B-ed
  (statement count + buffers), adopt-or-decide recorded in
  docs/PERFORMANCE.md with the response-shape equivalence proof the
  session-146 doctrine requires.
  (2026-12-31, session 259; the candidate was BUILT and A/B-ED on a fresh
  302-order scratch corpus, not argued: in-process counter windows A 3/3/3/3/2
  vs B 2/2/2/2/2 across default/portal/status/page2/empty arms with the full
  entity envelopes BYTE-IDENTICAL on every arm; EXPLAIN (ANALYZE, BUFFERS)
  with real page ids bound 229->30 root hits portal / 45->35 status,
  sub-ms both, ANALYZE-honesty note recorded; route-level two-boot legs on
  the same DB: HEAD 3/3/3/2 -> adopted 2/2/2/2 marker windows, identity gate
  302==302, all four HTTP bodies BYTE-IDENTICAL pre/post (portal 90,995 B);
  ADOPTED: findForDriver now ONE innerJoin-bounded-page QB + the join-free
  count, floor spec driver arms re-pinned 3/2->2/2 with a DISTINCT ban and
  probe/batch residue bans, unit fake LOUDLY BANS repo find + pins the
  subquery carrier/both embeds/order pair (RED control: exactly the 3 driver
  tests red on resurrection, revert green); full jest 137/2208 +0/+0,
  driver e2e subset 23/23 on fresh seed, doc-integrity 0 issues;
  PERFORMANCE.md new section + ARCHITECTURE ORDER-reads block updated;
  findMine deliberately untouched pending its own A/B)
- [x] Ops: crawl-coverage as a real ALERT rule — session 254 made the
  50x40 sitemap ceiling VISIBLE on /admin, but firing is still only the
  web-log CRITICAL at the next scan. Add a crawl_coverage rule to the
  alert engine (rule fires when totalRestaurants exceeds the mirrored
  ceiling; admin overview embeds the input for ALL THREE consumers per
  the session-202 DB-observation doctrine) — the full seven-site wiring
  (ops/alerts.ts, request-metrics config map, admin-alerts response enum,
  controller description, env.validation, spec fixtures incl. the
  fold-line literal) + a fires-ALONE live smoke.
  (2027-01-01, session 260; rule ELEVENTH with the ceiling DEFAULT being
  the DERIVED SITEMAP_WALK_CEILING — the SITEMAP_LIST_TRUNCATED condition
  itself, ALERT_CRAWL_COVERAGE_MAX rows/floor-0 knob (0 = chain-proof,
  tighten = early warning), warning severity like cache_saturation;
  CrawlCoverageObserver owns the ONE unfiltered restaurant count — the
  same predicate the overview embeds, panel/verdict/series cannot drift;
  seven sites + all spec literals re-anchored (length pins 10->11, the
  ELEVEN-ladder, sentinel probe 20, fold-line 2000, ALERTS_FIXTURE, both
  verdicts call-pins, swagger fake); full jest 138/2219 (default-worker
  run V8-OOM'd on the 2 GB host — harness class, maxWorkers=2 re-run
  clean); live smoke 26/26: default arm ok + fold-line not-evaluated,
  ALERT_CRAWL_COVERAGE_MAX=5 fired ALONE through pull + persisted tick +
  history streak + alert-scan exit 1 flat stdout, drain arm exit 0 again;
  load-test contract + doc-integrity green, sanitizer scan zero masks)
- [x] Product: mobile parity pass #3 — order history + receipt at
  360x800. Session 83 covered cart/checkout, session 256 the driver
  board; `/orders/my` (filter tab strip, card density, the proof-email
  gate forms) and `/orders/[id]` (tracking timeline, payment panel,
  refund ledger, rating card) never got the viewport. Tap targets,
  sticky affordances where they earn their bytes (session-83 matchMedia
  rule), no horizontal scroll, e2e spec mirroring the established pins;
  bundle A/B with the adoption protocol.
  (2027-01-01, session 261; live 360x800 audit BEFORE/AFTER: zero
  horizontal-scroll defects (tabs + cards already wrap) but fourteen
  sub-44 controls — gate/empty CTAs 40, tabs 34 (All was 43 WIDE at
  px-3.5 -> px-4 fixes the other axis), range chips 24, card
  Cancel/Details 28-30, pagination 34, composer select 37 + buttons
  40-42 (dashboard inherits), pay CTA 40, star labels glyph-wide ->
  cart-stepper `h-11 w-11` verbatim, rate-submit 36, proof input/Unlock
  36-38, claim CTAs 36, order-again pill/block 30/40, both footer links
  — all widened with the session-256/258 COMPILED tokens (zero new
  utilities: CSS chunk byte-identical between A/B arms; zero message
  keys; STICKY-FOOTER VERDICT NO-GO with measurement: the receipt's pay
  CTA already lives inside the first 800px column, history has no
  page-level action to mirror); zz-orders-mobile 3 tests, read-only
  (composer opened-and-ESCAPED, stars never picked, pay never clicked),
  handle derivation per the session-180 lesson — first draft's page-1
  seed pins died exactly the suite-eviction way, the DOM/API-derived
  rework is green on a DIRTY db standalone AND full suite 284 -> 287
  green x2 with the timing gate; A/B /orders/[id] +71 + /orders/my +38
  + /dashboard +5 (shared composer) + UNIFORM +1 seventeen rows, all
  twenty re-adopted prior-CI + delta, local margins +42..+55 in band;
  left open by NAME: header Sign in/Register 36/38 (uniform class),
  OrderRouteMapView zoom 30 (258 carry-over), inbox PortalTabs 44-floor
  unmeasured)

## Phase 40 — Global chrome thumb zone, history statement truth & pass #4 surfaces (opened 2027-01-01, Phase 39 exhausted by session 261; from the UX / Perf / Ops / Test evergreen loops)

- [x] UX: shared Header thumb-zone pass at 360x800 — sessions 261 (and
  256's audit by implication) named the survivors: the header's Sign
  in / Register links measure 36/38 and the nav chrome was never
  floor-measured at phone width. It lives in the ROOT LAYOUT chain, so
  this is the uniform-class increment the last three passes deferred:
  decide the unconditional `inline-flex min-h-11 items-center` shape
  (session-256 doctrine), IN-PATH A/B PRE-FUNDS ALL twenty budget rows
  with the measured uniform delta (session-184/132 class), extend
  zz-orders-mobile's desktop `mobile-*`-absence guard to the header and
  pin the widened handles in one mobile spec.
  (2027-01-01, session 262; live 360x800 BEFORE audit found EVERY header
  handle sub-44 — brand 28h, text links 20h (Map also 27 WIDE -> px-3, the
  session-261 All-tab both-axes lesson), Sign in 36 / Register 38, cart 36,
  sign out 36, theme 32x32, bell 36x36, EN/ID 24x27-31 — AFTER audit is
  44x44 BOTH axes for guest + all four roles, hScrollDelta=0 everywhere;
  unconditional navLink/navLinkWide idioms + h-11 w-11 icon boxes (locale
  fixed box: min-w-11 NOT compiled, two-letter labels cannot reach 44 with
  padding alone), zero new Tailwind utilities (compiled-order proof
  .hidden > .inline-flex keeps the addresses/account legs honest), zero new
  message keys; IN-PATH A/B measured a PURE UNIFORM +26 B on ALL twenty
  rows -> all adopted prior+26, local gate margins +46..+55; zz-orders-mobile
  +2 tests (360 guest+signed-in header leg, desktop header no-mobile-*
  guard incl. the lg/xl visibility contract), standalone green on the dirty
  db AND full suite 287->289 green x2 with the timing gate; desktop legacy
  recorded: >=lg the two responsive links stay display:inline 20px —
  lg:inline-flex is not compiled, a desktop nav floor is its own item)
- [x] UX: OrderRouteMapView Leaflet zoom controls at 44 — the 30x30
  +/- buttons inside the shared map card (receipt + driver detail) are
  now named by TWO audits (sessions 258, 261). Leaflet ships its own
  control CSS: restyle via the app's globals (or `zoomControl: false` +
  custom 44px buttons) — whichever route, the edit is a UNIFORM class
  across both budgeted surfaces (pre-fund the A/B delta whole), sweep
  the leaflet-tab-focus truths + tracking-map pins before pushing.
  (2027-01-01, session 263; globals-restyle route — ONE rule
  `.leaflet-container .leaflet-bar.leaflet-control-zoom a` at 44x44,
  zero DOM change so the session-232 walk tail, the anchor semantics and
  the ring offsets survive by construction; the (0,3,1) specificity is
  EARNED LIVE — a same-(0,2,1) rule built and shipped yet still measured
  30x30 at 360x800, the session-232 lazy-chunk tie truth re-confirmed
  before the re-selectored rule answered 44x44 BOTH anchors on ALL
  THREE map surfaces with hScrollDelta=0. IN-PATH A/B on cold builds:
  PURE UNIFORM +37 B on ALL twenty rows -> all adopted prior+37, local
  gate margins +42..+55; targeted leaflet/map sweep 43/43 with two NEW
  zoom legs (zz-orders-mobile receipts, zz-driver-detail-mobile own-job;
  test count stays 289) and FULL suite 289 green x2 with the timing
  gate; the /map storefront zoom rides the same floor by construction)
- [x] Test: owner inbox + kitchen board 360x800 audit pass #4 — session
  257 wrapped PortalTabs and moved the kitchen cue, but the owner
  dashboard's PortalTabs pills, inbox card CTAs and kitchen lane
  buttons were never floor-MEASURED at 360. Same derived-state pin
  shapes (session-261 contract: no page-1/seed-position assumptions —
  the suite grows both lists), same busy/cue spec sweep (session-250
  rule), A/B with adoption.
  (2027-01-01, session 264; BEFORE audit 56 sub-44 rows on /dashboard
  (gates 40, pill 28, Refresh 38, select 37, seven tabs 34, card handles
  28-30, pagination 34), PortalTabs + kitchen CLEAN by measurement — the
  kitchen half closed as a pin pass (every lane card swept, not just the
  first); eleven verbatim-token class fixes, zero new utilities/keys,
  AFTER audit zero sub-44 + hScrollDelta=0 x6 legs; IN-PATH A/B the rare
  ZERO delta on ALL twenty rows (no adoption needed); zz-dashboard-mobile
  +2 tests, suite 289->291 green x2 on fresh seed with the timing gate)
- [x] Perf: statement-shape pin for the CUSTOMER history list — session
  259 adopted the QB single-join for `findForDriver`; `GET /orders/my`
  (`findMine`-class repo read on the eager-items Order entity, page 1
  costs the session-146 DISTINCT-ids + IN-batch pair + the
  eager-relation findAndCount COUNT arm) is the untouched sibling.
  Same rig (references/driver-feed-ab-rig.md): inflated corpus,
  in-process counter windows A/B, EXPLAIN (ANALYZE, BUFFERS) with real
  page ids, adopt-or-decide recorded in docs/PERFORMANCE.md.
  (2027-01-02, session 265; ADOPTED — 3 -> 2 statements per non-empty
  page, 177 -> 118 root shared hits default arm, totals + row sets
  identical — and the rig LIVE-CAUGHT the session-259 window bug:
  ORDER-less bounded LIMIT pages physical order, UPDATEd rows get
  evicted from page 1; both feeds now order the window before the
  bound with the pair machine-pinned on six HTTP arms; 138/2224 jest +
  live eviction probe green. Gates + push ran in the 15:38 recovery of
  the crashed 12:38 run — docs/DEVLOG.md)
- [x] Ops: fixture-timing trend into the nightly history sentinel — the
  gate merges 20 prior runs LOCALLY (fixture-timing-history.jsonl) but
  the nightly sentinel (references/nightly-history-sentinel.md) does
  not read it: a creeping fixture leg (session-228 shape) only burns a
  CI slot, never a morning signal. Emit the trend top-5 through the
  sentinel's existing ops-selftests count and fail loudly past the
  ceiling.
  (2027-01-02, session 266; shipped ops/fixture-timing-trend.mjs as
  alert-scan's FIFTH side-read — newest-DATED-record fire merges
  fixture_creep + exit 1 + stderr note, SELF-CLEARING on the next clean
  run; top-5 by % of the gate's OWN ceilings rides every scan's stdout
  JSON; staleness disclosed never gates; configured-vs-default absence
  = the 245 doctrine. 15 node:test arms +file in the ops-selftests CI
  line (192 -> 207 under env -i), 11 jest arms (alert-scan.spec 64 ->
  75, full suite 138/2235), live: real history ok at 20% worst leg +
  three live full scans (clean / violation-merge quoting 16000ms=107% /
  dead-configured page). docs/PERFORMANCE.md section)


## Phase 41 — Nightly timer truth, five-side-read smoke, mobile pass #5 and restart-leg cost (opened 2027-01-02, Phase 40 exhausted by session 266; from the Ops / Test / UX / Perf evergreen loops)

- [ ] Ops: install the nightly pair on the dev box (or consciously
  reject) — session 266's live scan caught the sentinel PAGING daily:
  the 245 perf-check history is 81.5h old because the example systemd
  units were never installed HERE, so every alert-scan fires
  nightly_stale on the dev box. Either copy + enable both unit files
  (StateDirectory + the paired PERF_CHECK_HISTORY /
  ALERT_NIGHTLY_HISTORY absolute paths), run one seeded perf-check to
  prove the fire CLEARS, and record the timer's first real verdict; or
  write the rejection decision into docs/PERFORMANCE.md so the morning
  noise is intentional, not an accident.
- [ ] Test: five-side-read live smoke — the alert-scan live arms pinned
  three side-reads (245's fires-ALONE pattern), but the stdout JSON now
  carries FIVE (slow/disk/trend/nightly/fixtureTrend). Boot the API on a
  scratch DB, run the scan once, and machine-assert: every side-read
  field PRESENT + parsable, the rule-merge arithmetic (known dev state:
  snapshot_stale + pending_backlog baselines), the zero-extra-HTTP shape
  for the two file/spawn reads, and — via a crafted
  ALERT_FIXTURE_HISTORY — that fixture_creep escalates the exit class
  END-TO-END through the compiled script (today proved it live by hand;
  make it executable).
- [ ] UX: cart + checkout 360x800 audit pass #5 — sessions 261-264
  swept header chrome, map zoom and the owner surfaces; the cart drawer
  and checkout form fields/buttons remain UNMEASURED at phone width.
  Same contract: derived-state pins (session-261 rule, no page-1/seed
  assumptions), IN-PATH A/B with uniform-delta pre-fund on ALL twenty
  budget rows (session-184/262 class — a shared-component edit is never
  table-safe), no recycled spec-pinned label strings (session-159), and
  the zz-mobile leg addition + full-suite x2 on fresh seed.
- [ ] Perf: price the two restart legs — fixture-timing trend #1 is
  `seo.noindex.restartApi` 2936ms + `restart-api` 2900ms (20% of
  ceiling each, 18-21 runs seen): every restart is a full API boot
  inside the suite. Decide with numbers (time the boot phases, can the
  SIGSTOP/SIGCONT or in-process reconfigure idiom replace one or both
  without weakening the outage proof) and record it in
  docs/PERFORMANCE.md; adopt the cheaper shape ONLY where the
  sabotage semantics survive, and keep the timing-gate label inventory
  honest either way.


## Completed

- 2026-10-17 — Phase 0: monorepo scaffold, NestJS API (auth, restaurants, menu, orders, status machine, health), Next.js storefront (browse, detail, cart, checkout, order page), docker compose + Dockerfiles, seed data, jest unit tests, CI-ready scripts.
