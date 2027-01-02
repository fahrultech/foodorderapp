# ARCHITECTURE

## System

```
Browser ──▶ Next.js web (SSR for browse pages, client for cart/checkout)
               │  REST JSON  (NEXT_PUBLIC_API_URL)
               ▼
          NestJS API ──▶ PostgreSQL (TypeORM, migrations-owned schema)
               ▲
   docker compose: db (postgres:16-alpine) + api + web
```

## Decisions

- **Monorepo `apps/`** — one repo, two deployables; shared git history for the
  daily-progress cadence (see docs/WORKFLOW.md).
- **Money as integer cents** — every price/fee/total is `int` cents; formatting
  only at the UI edge. Avoids float drift in totals.
- **Server-side pricing** — order totals are computed from DB menu prices at
  checkout, never trusted from the client. Cart contents only send `menuItemId`s
  plus, for dishes with option groups, the selected `optionChoiceIds`. Those ids
  are the ONLY client-supplied input the option path consults: `MenuOptionService.resolveSelections`
  re-checks every one against the dish's own groups (existence, correct parent
  dish, no duplicates, per-group `minChoices`/`maxChoices`) and folds the DB
  `priceDeltaCents` values into `unitPriceCents` itself. A client-sent price,
  delta or `extraCents` field simply does not exist as far as the DTO is
  concerned, and any rejected selection 400s the whole order before a row is written.
- **Order create is ONE unit of work** — every mutation a new order owns
  (stock decrements, the order+items rows, the promo ledger row) runs inside a
  single `orders.manager.transaction`; a rejected or failing order leaves NO
  row anywhere. `menu_items.stock` (NULL = unlimited — the seeded default) is
  guarded by the decrement UPDATE itself (`stock >= requested` in the WHERE,
  zero-row = 409 `INSUFFICIENT_STOCK`), never by a read-then-write. Promo
  caps re-check under `SELECT ... FOR UPDATE` on the same transaction, which
  serializes simultaneous "last redemption" orders. Every path into
  `cancelled` returns the order's reserved units exactly once: creation
  freezes a `orders.stockDecrements` jsonb snapshot (only what was ACTUALLY
  decremented — an order with a NULL snapshot returns nothing, so an owner
  switching stock on later cannot be inflated), and the cancel flips the
  `stockRestockedAt`
  CAS marker inside one transaction before adding `stock + units` per dish
  (skips dishes cleared to unlimited; concurrent cancels cannot
  double-return). The narrow crash window BETWEEN the two commits (status
  saved, restock never landed) is drained by the ADMIN
  `POST /orders/ops/restock-repair` pass and the `restock-repair` cron
  (`ops/restock-repair.sh` + systemd timer): it selects exactly
  cancelled + non-empty array snapshot + marker NULL orders older than
  `RESTOCK_REPAIR_GRACE_MINUTES` (default 10 — a healthy in-flight cancel is
  never raced) and hands each to the SAME primitive, so repairs are
  idempotent and can never double-return. A snapshot with no usable entry is
  honestly re-surfaced in every report — never silently marked — until an
  operator repairs the ledger.
- **Storefront menu reads embed option groups** — `GET /restaurants/:id` attaches
  the same sorted `optionGroups` (choices included, `[]` when a dish has none) to
  its nested `menuItems` as `GET /restaurants/:id/menu`, through the single shared
  `MenuService.attachOptionGroups` pass (one IN-query, no N+1). The web cart picker
  renders directly from the storefront payload — there is no second fetch per dish.
- **Open/closed is DERIVED from the weekly schedule** — `restaurant_hours`
  rows (one per weekday window `[opensAt, closesAt)`, `closesAt <= opensAt`
  wraps past midnight) drive `isOpenNow` on every storefront read (list /
  detail / mine) through one batched IN-query pass in
  `RestaurantsService.attachHours`; a restaurant WITHOUT rows falls back to
  the legacy manual `isOpen` column, where `isOpenNow` simply equals it.
  Windows are interpreted in `restaurants.timeZone` (IANA, null =
  server-local). Owners (admins bypass) replace the whole week via
  PUT-semantics `PATCH /restaurants/:id/hours` — `days: []` clears the
  schedule and hands the signal back to the manual toggle. The web UI never
  recomputes the open/closed signal client-side; it renders the server's
  `isOpenNow` (session 68).
- **Delivery duration is DERIVED at read time, never stored** —
  `deliveryEta` on `GET /restaurants/:id` answers `observed` = median of the
  newest ≤20 eligible completed orders' `confirmedAt→completedAt` durations
  (INTEGER seconds; a sample requires both stamps and a duration of at
  LEAST ONE SECOND — sub-1s completions round to 0 via `EXTRACT(...)::int`
  and would poison the median, so they are excluded from count AND median
  like inverted/clock-skew rows; session 198, CI run 48781067712), and
  falls back to
  `estimate` (`avgPrepMinutes`, never overwritten) below the 5-sample floor.
  `sampleCount` is the FULL eligible count, not the 20-row window. ONE
  batched aggregate query attaches it (`RestaurantsService.attachEta`); the
  DETAIL read only — list/search rows never carry it (keeps session 79's
  3-statement list contract) and a failed aggregate read attaches `null`,
  never a 500. The storefront renders the curated estimate byte-identically
  for `estimate`/`null`; only `observed` gets the "usually ~N min" pill.
  Backdating the stamps re-derives the answer on the next request — zero
  writes, zero repair tooling (session 113).
- **The receipt `delivery` embed is read-side and `delivering`-only**
  (session 119, `orders/delivery-view.ts`): `GET /orders/:id` attaches
  `delivery` = {driverFirstName, etaSource, sampleCount, remainingMinutes}
  ONLY while the order's status is `delivering`, by ONE caller in
  `OrdersService.findOneForViewer` (all three rungs share the single
  attach point; denied viewers 404 before any embed read runs).
  `remainingMinutes` = ceil((session-113 ETA seconds − confirmedAt→now
  elapsed)/60), clamped at 0 (= arriving soon), anchored on `createdAt`
  when `confirmedAt` is unusable and null when no honest basis exists;
  `etaSource` is null ONLY when the aggregate read failed — sub-read
  failures degrade inside the view, the receipt never 500s (session-89
  doctrine). Every other status and every other read/echo ships byte-
  identical with ZERO extra SQL (live-proven by query-logger windows);
  the SSR card gates on the same wire truth, so a status flip surfaces
  via the live feed's router.refresh with zero client-chunk growth.
  Only the driver's FIRST name token ever leaves the API on this surface.
  Freshness (Phase 21 UX audit, session 173): the minute number is true
  ONLY AT READ TIME, and while the WS is up a `delivering` order emits no
  further event until it COMPLETES — so `OrderLiveFeed` revalidates a
  signed-in, visible, delivering page on a slow `ETA_REFRESH_INTERVAL_MS`
  tick (60s = the value's one-minute granularity) regardless of transport,
  the armed state being observable as `data-eta-tick-sec` on the feed pill.
  The flip frame itself is an ATOMIC RSC swap (no client fetch, so no
  skeleton window exists; the polite live region announces the move), and
  guests stay a point-in-time snapshot + reloadHint by design.
- **The receipt route map plots coordinate truth only** (session 159, two-pin
  pass session 160, `components/OrderRouteMap(.View).tsx`): the tracking
  page's compact read-only Leaflet card reads the restaurant's nullable
  `latitude`/`longitude` straight off the receipt wire (entity passthrough —
  ZERO extra API reads) and mounts ONLY when both are numbers (session-70
  `ssr:false` split, async chunk invisible to First Load). Session 160
  completed the pair: `delivery_addresses` can carry an optional WGS84 pin
  and `orders.dropoffLatitude`/`dropoffLongitude` snapshot it from the saved
  row AT CREATE TIME (server-side copy of the `deliveryAddressId` resolution
  — the immutable-snapshot rule, so later book edits never rewrite past
  receipts). A receipt plots a second pin ONLY when that snapshot is a real
  pair; guest free-text orders and coordinate-less saved rows keep the single
  kitchen pin + the drop-off TEXT line — never fabricated geography (same
  doctrine excludes driver GPS: static endpoints only). An off-map
  restaurant (null/null pin columns, e.g. seeded Bowl House) renders the
  honest-note empty branch — a data gap is never dressed as the
  offline-restore card, and the whole card is skipped on the `offline`
  restore render (tiles need network; Phase 15 static-receipt contract).
- **Map pins are a coordinate PAIR** — `restaurants.latitude/longitude`
  (WGS84 decimal degrees, nullable, DB CHECKs `-90..90` / `-180..180` mirror
  the DTO bounds; `delivery_addresses.latitude/longitude` and the
  `orders.dropoff*` snapshot reuse the SAME bounds and rule, session 160).
  The partner rule lives in `common/map-coordinates.ts`
  (`resolveCoordinatePair`, shared by RestaurantsService and
  AddressesService since session 160): latitude+longitude must arrive
  together — a half pair (or one explicit
  `null`) is a 400 on both owner create and update; on update BOTH `null`
  clears the pin. The storefront `/map` (Leaflet, client-only chunk because
  Leaflet touches `window` at import) renders a `CircleMarker` per restaurant
  with a valid pair; missing/invalid coordinates are an off-map note, never
  a pin — and the web render re-validates the range even though the API
  guarantees it (session 70).
- **The map reads `GET /restaurants/pins`, not the list route** (Phase 35
  #1, session 239): one bounded hop returns every valid-pair restaurant as
  a slim nine-column row in the list's stable rating-DESC / id-ASC order
  behind the `MAP_PINS_CAP` (2000) bound, plus an honest `total`/`unmapped`
  pair from a single FILTER aggregate (constant 2-3 statements at any
  corpus size). The old `/map` shape — `GET /restaurants?limit=50` — capped
  pins at the list clamp while shipping 21 columns to render nine; a
  sitemap-style page walk was rejected because a force-dynamic live page
  cannot amortize N/50 hops the way a build-time snapshot can. The
  valid-pair SQL predicate mirrors `common/map-coordinates.ts` bounds so
  half pairs count as UNMAPPED, and the route deliberately stays outside the
  session-103 cache targets (like `/restaurants/meta/cuisines`); the
  storefront keeps its own range re-validation render guard.
- **Cart lines are keyed by dish + selection** — `CartLine.lineKey` is
  `menuItemId` alone for option-less lines and `menuItemId|<sorted choice ids>`
  otherwise, so the same dish at two sizes is two independent lines. Every cart
  mutation (qty, merge-on-add, React keys) keys on `lineKey`, never `menuItemId`;
  persisted pre-options carts normalize to the new shape at hydration without
  losing lines. Displayed line price is `basePriceCents + Σ deltas`, always
  re-derived — a tampered stored `priceCents` never reaches the subtotal.
- **One-restaurant carts** — a cart holds dishes from a single restaurant
  (matches delivery/logic reality). Adding a dish from a *different*
  restaurant never wipes the cart silently: the CartProvider raises a
  `switchRequest` and a confirmation modal ("Start a new cart?") shows the
  current cart (count, restaurant, subtotal) vs the one-item new cart —
  Keep discards the add, Replace swaps. Escape/backdrop close = Keep.
- **"Order again" replays the frozen snapshot through a pure ladder**
  (session 107; session 127 widened the surface gate to
  COMPLETED **and CANCELLED** orders — the ladder reads only the frozen
  rows, never order state, so a retry costs no restock or payment
  semantics) — one click (history card `app/orders/my`
  or the receipt island) rebuilds cart lines from `order_items` (name,
  quantity, `menuItemId`, `optionSelections`) against the CURRENT
  `GET /restaurants/:id` menu. The resolver is DI/React-free
  (`lib/order-again.ts`) so it is unit-testable and shared: per ordered row
  the first failing rung SKIPS-and-NAMES it (id null post hard-delete or not
  on menu → 'gone'; `isAvailable:false` → 'unavailable'; `stock===0` →
  'sold-out'; a frozen `choiceId` no longer in the same group, or the rebuilt
  selection violating current min/max → 'options-changed'), else the line
  rides at TODAY's price and any tracked-stock shortfall is CLAMPED and
  reported. Prices are never taken from the snapshot (server re-prices at
  order time anyway). `CartProvider.applyOrderAgain(drafts, 'merge'|'replace')`
  is the only writer: 'merge' onto matching `lineKey`s for the same/empty
  cart, 'replace' only after the inline foreign-cart confirmation. A fully
  clean plan routes to the restaurant; any skip/clamp/below-minimum keeps the
  shopper on the page with a result panel + explicit "Go to ..." CTA. Never a
  silent swap. **SESSION-149 SERVER RUNG:** the button's PRIMARY source is
  now `GET /orders/:id/buy-again-plan` — the identical ladder executed
  server-side (`orders/buy-again.ts` pure core over the receipt-ladder-
  gated order + `MenuService.findExistingByIds`), additionally REPORTING
  per-line price drift (snapshot vs current unit prices, integer cents)
  which the client ladder cannot see; a drifted plan is not clean, so the
  shopper keeps the panel instead of auto-routing, but the line still RIDES
  at today's price (drift reports, never blocks). The client ladder remains
  the offline/legacy fallback — rung-for-rung identical on WHICH lines ride;
  both shapes map onto the same panel. Any future rung change must be
  applied to BOTH cores.
- **In-page menu search is client-side** — the restaurant page already ships
  the full menu in `GET /restaurants/:id`; `MenuBrowser` filters it in memory
  (name/description/category, case-insensitive) instead of adding a per-keystroke
  API. Category anchor ids are positional (`cat-<i>`) and stable while filtering.
- **Cross-restaurant search is SERVER-side pg_trgm** (session 69) — public
  `GET /api/search?q=` matches a restaurant name/description/cuisine or an
  AVAILABLE dish name/description via trigram similarity (`col % q`, threshold
  0.3) OR word containment (`q <% col`, threshold 0.6 — query on the LEFT;
  `%<` was renamed in PG13) OR escaped-ILIKE substring, all served by GIN
  `gin_trgm_ops` indexes. Ranking is the server's `GREATEST(similarity,
  word_similarity…)` — clients render the returned order and NEVER rescore;
  restaurant hits embed the shared `hours`/`isOpenNow` derivation, dish hits
  carry a nested restaurant brief and integer-cents `priceCents`.
- **The storefront list path is CONSTANT-STATEMENT by contract** (session 79,
  query-logger-proven): `GET /restaurants` emits at most 3 statements per
  request regardless of `limit` (list + count + ONE batched-IN hours pass;
  an empty page skips the hours pass — nothing to batch) and
  `GET /restaurants/meta/cuisines` is a single `SELECT DISTINCT cuisine` —
  never a full-row entity load with in-process de-dup. The `search=` filter is
  `col ILIKE` with LIKE metacharacters escaped (identical case-insensitive
  substring semantics, pg_trgm-indexable); the `city=` filter is a single
  WHERE with an EXISTS semi-join — a `leftJoin` here would flip TypeORM into
  its DISTINCT-ids strategy and re-add a 4th statement.
- **ORDER reads follow the same contract, and count through QueryBuilders**
  (session 144, query-logger + EXPLAIN-proven): `Order.items` is
  `eager: true`, so EVERY plain Repository find/count on orders rides a
  `LEFT JOIN order_items` into its SQL (a repo `count({where})` emits
  `COUNT(DISTINCT id) LEFT JOIN order_items` — 287 buffers incl. a full
  order_items seq scan at 8k rows). Totals and grouped counts therefore use
  `createQueryBuilder` (join-free; the audited inbox tabs are ONE index-only
  `GROUP BY status` answering both `counts` and `total`). The restaurant
  ownership gate and create-path pricing read use
  `RestaurantsService.findOrderScope` — a one-statement column projection —
  NEVER the public `findOne` detail read (menu + option groups + hours +
  ETA hydration). Fake repos in the orders specs LOUDLY reject
  `findAndCount`/`count` on the audited methods; adding a new order read that
  needs them means extending the contract deliberately, not silently.
  The receipt DETAIL read is the documented exception (session 169,
  query-logger + EXPLAIN-proven): its response DOES embed items and the
  restaurant summary, but hydrates through a QueryBuilder join
  (`OrdersService.loadReceiptRow`, items + restaurant LEFT JOINs) rather
  than the eager `repo.findOne` — a QB never rides the eager relation, so
  the ladder read costs ONE statement instead of the DISTINCT-ids probe +
  IN-batch fetch pair (denied rungs and the malformed-id 404 — which now
  reads nothing — included). The driver INBOX list read adopted the same
  ladder (session 259, measured A/B in docs/PERFORMANCE.md): ONE statement
  INNER JOINs a bounded id subquery — the sole predicate carrier for
  scope/status, inline LIMIT/OFFSET — and embeds items + restaurant via the
  explicit LEFT JOIN pair, with the join-free COUNT(1) beside it (2
  statements per page). WINDOW CONTRACT (session 265, live-proven eviction
  bug): that id subquery MUST carry its own `ORDER BY createdAt DESC,
  id ASC` BEFORE the inline LIMIT — an ORDER-less bounded LIMIT pages
  PHYSICAL scan order, and an UPDATEed (MVCC-relocated) row silently
  vanishes from page 1; the outer ORDER BY mirrors the window pair so
  display order == window order. The customer history read (`findMine`)
  passed its own measured A/B two days later (session 265: 3 -> 2
  statements per non-empty page, 177 -> 118 root shared hits on the portal
  arm, totals + row sets identical, only the previously-undefined tie and
  item-sequence classes moved — docs/PERFORMANCE.md) and now rides the SAME
  windowed single-join shape, with the date-range bounds decomposed
  symmetrically into window and count (session-116 dialect). Resurrecting
  repo `find` on either feed is the banned regression class: the unit fakes
  pin the window carrier (including its ORDER pair) and
  `inbox-statement-floor.http.spec.ts` bans DISTINCT and requires
  `INNER JOIN (SELECT ... ORDER BY ... LIMIT` on both surfaces. `next-statuses`, whose template is
  status-only, opts the eager relations OUT entirely (session 170):
  `repo.findOne({where, loadEagerRelations:false})` — ONE plain SELECT,
  measured live, never the eager pair or the receipt QB join. Both budgets
  are mechanically pinned (session 171) by
  `src/orders/receipt-statement-budget.http.spec.ts` — a real-DataSource
  statement counter that runs in jest against a live Postgres (api CI job
  service container), with a CONTROL measurement of the eager shape so
  the counter itself cannot die silently. The payments LIST rung folds the
  same way (session 183): `PaymentsService.loadOrderWithPayments` is ONE
  QB join over the NON-eager, NON-cascading inverse relation
  `order.payments` (never an eager ride — money rows stay owned by
  PaymentsService), and `assertPaymentOrderAccess` is the ONE in-memory
  ladder core both the pay and list loaders must consult (the query-
  surface-audit gate counts the call sites — 2, never 1). Budget pinned by
  `src/payments/payments-list-statement-budget.http.spec.ts`: every rung
  (accept and deny) exactly ONE statement, malformed-uuid/anonymous-no-rt
  ZERO, CONTROL reading the pre-fold pair at EXACTLY 2.
- **Public browse routes publish server-derived SEO metadata** — each
  `/restaurants/:id` response uses the canonical restaurant row for its title,
  description, canonical URL, Open Graph card, and Twitter card. Missing
  restaurants are marked `noindex`. `app/sitemap.ts` lists the homepage and every
  live restaurant through a bounded page walk (50/page, 40-page cap —
  session 237) cached in-process per `SITEMAP_TTL_SEC` (default 600,
  garbage/blank to default, `0` always-live, e2e boots with `0`); an API
  outage serves the last-good snapshot — or the static entries alone when no
  snapshot exists — so restaurant discovery survives without ever baking URLs
  into the cache (paths are stored; the origin re-derives per request).
  `app/robots.ts` points crawlers at that sitemap and excludes
  authenticated/customer workflow routes. The crawl surface is a
  three-way classification (session 246): ADVERTISED pages (home, map,
  restaurant details — every live row appears in the feed set-equal),
  crawlable SHELLS (`/cart`, `/offline`: public URLs whose content is
  visitor state or the PWA fallback — never advertised, never disallowed),
  and the private group covered by the served `Disallow:` prefixes. The
  classification is pinned bidirectionally against the app-router static
  scan and the build's route manifest — a new page.tsx fails CI until
  consciously placed in a bucket. `NEXT_PUBLIC_SITE_URL` is the one
  deployment origin used for every absolute URL (localhost is the dev fallback).
- **The restaurant detail SSR HTML embeds exactly one schema.org
  `LocalBusiness`/`Restaurant` JSON-LD node** (session 247). `lib/json-ld.ts`
  is a server-only standalone module (client-chunk discipline, session 239),
  so nothing there ships to the browser bundle. Every field mirrors the same
  `GET /restaurants/:id` payload the page renders — prices are integer cents
  FORMATTED into string Offers, never new arithmetic; `servesMenu` lists only
  AVAILABLE dishes in a builder-deterministic (category, name, id) order; the
  aggregateRating is claimed only when reviews back it; stock quantity and
  opening hours are deliberately NOT claimed. The dead and outage branches
  ship NO markup because they return before it is built. Fields derive from
  raw DB rows rather than the message catalog, so the script bytes are
  locale-invariant, and serialization escapes `<` as its JSON unicode form
  so owner-controlled text can never break out of the script tag (pinned
  live in `e2e/tests/seo.spec.ts`).
- **Storefront localization uses `next-intl` without locale-prefixed routes** —
  English (`en`) is the safe default and Indonesian (`id`) is selected from the
  shared header. A server action validates the requested locale and stores it in
  an HTTP-only, same-site cookie; `i18n/request.ts` rejects unknown cookie values
  back to English. This preserves every existing URL, cart link, callback, and
  SEO route while localizing metadata, shared header/footer, restaurant browse
  cards, restaurant detail/reviews, menu search states, add-to-cart labels,
  the whole order funnel (cart page, cart-switch dialog, checkout, receipt +
  timeline/live-feed/payment/verify/rate islands, offline shell — session 94),
  the auth + saved-address surfaces (login, register, addresses book and the
  checkout/receipt document titles — session 95), the favorites page + the
  shared FavoriteButton heart labels and the GDPR account surface with their
  own document titles (session 96),
  and the four portal surfaces + their title-owning layouts (sessions 92–93).
  Every message ships in EN and ID with byte-parity; EN values are
  byte-pinned against the existing e2e suite (reuse-over-duplication via
  `Common`/`Header`/`Portal` shared keys; ICU counts that replaced raw
  interpolations pass `String(n)`).
  Non-React `lib/` modules that must render a last-resort error themselves
  (e.g. `authedCall`'s "Cannot reach the API") read it from
  `lib/locale-strings.ts`, whose locale source is the SSR'd `<html lang>` —
  one truth, no second locale state, no cookie readable only client-side.
  The root `NextIntlClientProvider` gives client islands the same request locale
  as server components, and `<html lang>` follows the active choice.
- **Dark mode is server-selected and cookie-persisted** — the shared header
  submits a validated `light|dark` server action, storing the preference in an
  HTTP-only, same-site cookie. Root layout renders `data-theme` and `color-scheme`
  on the first response, so reloads and navigation do not flash the wrong theme.
  A global compatibility layer remaps the storefront's existing stone/pastel
  Tailwind utilities under the dark root, keeping cards, forms, status notices,
  and portal pages readable without client-side theme hydration.
- **The storefront is an installable PWA with a deliberately small offline
  boundary** — `app/manifest.ts` publishes standalone metadata plus 192/512 and
  maskable icons, while `PwaRegistration` registers `/sw.js` for every visitor
  (notification opt-in still requires its explicit user gesture). The existing
  push worker also owns versioned storefront caching: `/`, `/cart`, `/offline`,
  the manifest/icons, and visited Next static assets. Since session 141 the
  install handler also parses each cached shell document and pre-caches every
  `/_next/static` asset it references, so the shell HYDRATES (not just paints)
  with zero network. Network-first navigation
  keeps those app-shell pages fresh when online; cached copies serve them when
  offline, while other failed navigations receive the neutral offline page and
  API requests are never cached. Cart rows remain device-local in the existing
  `CartProvider` storage, so a previously visited cart can be reviewed and edited
  offline; the cart surfaces connectivity state and states that checkout needs a
  connection. This avoids caching authenticated order/admin HTML or API truth.
- **Dead links and a dead API are different news** — storefront SSR never
  conflates "resource gone" with "API unreachable" (`isApiDown` in
  `lib/api.ts`: a non-`ApiError` network throw or any 5xx is the latter, the
  API's own 4xx is the former). `/restaurants/[id]` answers a HARD HTTP 404
  only when the API said 4xx (unknown id and malformed-uuid 400 both count
  as dead, by design); anything else renders the localized `ApiOffline` card
  at 200 with a "temporarily unavailable" title and deliberately NO noindex
  — the page revives with the API. Corollary the code must respect: no
  `loading.tsx` may sit ABOVE a segment that can call `notFound()`, because
  a Suspense boundary from any parent level flushes the shell with 200
  before the page settles, downgrading sitemap-visible dead restaurant links
  to soft-404s (and the hidden boundary template duplicates resolved
  content in the DOM, which breaks strict-mode locators). Both halves proven
  live against `next start` during the states audit (session 77): no
  boundaries -> unknown/malformed uuid = 404; API stopped -> offline card.
- **The built-in not-found page OWNS the head of a `notFound()` answer**
  (session 249, live-pinned by `e2e/tests/seo.spec.ts`'s served noindex
  leg): the SSR HTML a no-JS crawler receives carries exactly ONE
  meta-robots with plain `noindex` and the ROOT title — a page-level
  `generateMetadata` robots object never reaches that head (it survives
  only as an escaped RSC-payload echo which hydration then applies as an
  ADDITIONAL `noindex, nofollow` tag). Net effect: every robots tag in
  every crawler view of a dead restaurant noindexes, so the split's
  e2e contract is semantic (>=1 tag, each contains noindex) — do NOT
  "fix" the catch-branch robots believing it drives the crawler head,
  and do NOT pin Next's internal tag count. The outage counterpart IS
  page-metadata-owned (no error boundary fires): the API-DOWN detail
  page's served HTML carries ZERO robots markup anywhere, head and
  payload — pinned through a REAL mid-suite API kill (the leg's
  re-spawn is one of the three boot sites `e2e/boot-env-contract.test.mjs`
  keeps equal).
- **The portal surfaces hold the same line as the storefront** (session 91):
  a FAILED load may never render an empty state over missing data.
  `authedCall` errors carry `down` (the client twin of `isApiDown`), and
  `/driver` + `/dashboard/kitchen` own their list/board area with the
  localized `PortalOffline` card (same `api-offline` testid as the
  storefront) on down/5xx, `PortalLoadFailed` on other errors, skeletons
  while loading, and their empty cards ONLY after a successful load. The
  kitchen additionally shows one all-clear banner when every loaded lane
  totals zero; a Refresh that fails with data on screen keeps the last
  good board with the amber strip instead of blanking. Session 250
  extended the rule to the LATE surfaces and pinned it in
  `e2e/tests/late-surface-states.spec.ts`: `/driver/[orderId]`,
  `/dashboard/reviews` and the OrderAgain island. Two durable shapes
  came out of it: an APPEND failure (reviews Load more) is a strip over
  last-good rows, never a page-level card that hides them; and islands
  mounted INSIDE another card render the same cards through the
  `compact` prop of `PortalOffline`/`PortalLoadFailed` — same testids,
  roles and PortalStates copy, card-in-card sizing.
- **Portal chrome speaks the message files** (sessions 92+93): every user-visible
  label on `/dashboard` (incl. `/dashboard/menu` + its `MenuItemForm` dialog and
  `/dashboard/analytics`), `/driver`, `/admin` (incl. the deferred `TrafficPanel`
  and its code-split skeleton aria), the customer `/orders/my` history chrome,
  the shared `PortalTabs` nav and the `StatusBadge` pill lives in the `Portal`
  message namespace (EN/ID), never as a literal. The EN values are pinned
  BYTE-IDENTICAL to the pre-session-92 literals because the e2e suite asserts
  them; changing one means changing the specs. Files that already bound `t` to
  another namespace (kitchen/driver use `PortalStates`; menu/analytics borrow
  `ts = useTranslations('PortalStates')` only for the shared no-restaurant h2)
  take a SECOND translator (`tc = useTranslations('Portal')`) — never route
  Portal keys through the wrong instance. When adding translations to an
  existing dict, audit for values left identical to EN on purpose (loanwords)
  versus by accident. Numeric ICU params that were RAW `${n}` interpolations
  pre-session must be passed as `String(n)` — Intl would otherwise reformat
  them (grouping, decimal comma) and break byte-pinned assertions.
- **Portal document `<title>`s are owned by pass-through route layouts**
  (session 93): the portal pages are client components and cannot export
  metadata, so each portal route carries a server `layout.tsx` whose only jobs
  are `generateMetadata` (localized `Portal.title*` value) and rendering
  `children` with zero DOM. Adding such a layout must never add a
  `loading.tsx` boundary (the session-77 soft-404/DOM-duplication rule holds).
- **Auth redirects are settle-gated by the PRODUCT** (session 97, superseding
  the session-93 suite-side workaround): a role-gated header link clicked
  during the post-login `router.replace(next)` flight used to commit first
  and then get dragged back to home by the later-landing redirect
  (A/B-quantified 1/5 cold). Auth forms now ENGAGE `lib/nav-gate.ts` from
  the first moment of submit until their redirect commits; while gated the
  shared `<nav>` carries `inert` + `pointer-events: none`, so no click can
  begin inside the flight window — a held click waits (Playwright's
  "receives events" check included) and lands cleanly afterwards.
  `data-navgated` is the e2e pin; failed sign-ins release immediately, the
  normal release is the form's unmount (== redirect committed), and a
  safety timer covers the pathological never-commits case
  (`?next=/login`). The older suite-side `not.toHaveURL(/\/login/)` guards
  remain harmless belt-and-braces; `e2e/tests/login-redirect-race.spec.ts`
  pins the new invariant. The ADJACENT class the gate cannot reach
  (session 100, the root cause of the recurring `zz-forms-a11y` receipt
  flake): a script-driven `page.goto` issued the moment after a Sign-in
  click ABORTS the in-flight `POST /auth/login` (Chromium cancels pending
  fetches on document navigation) — the target renders GUEST because
  `login()` never resolved, not because it was slow. `inert` blocks
  clicks, not navigations, so this is suite doctrine: every e2e sign-in
  helper must await the redirect COMMIT (`not.toHaveURL(/\/login/)`).
  Session 106 made that ONE contract instead of N local copies: all suite
  sign-ins flow through `e2e/helpers/fixtures.ts::signInUi` (locale-tolerant,
  optional `goto`), its direct-API fixture legs stamp `fixture-timing`
  annotations, and `e2e/check-fixture-timings.mjs` turns those into a ceiling
  that fails the e2e CI job (defaults 15s work / 90s documented limiter
  wait; a zero-leg report fails too, so the gate cannot rot silently). Since
  session 110 the gate is also the TREND surface: it merges a run-over-run
  JSONL history published as a CI artifact, stamps `::warning` at 60% of the
  ceiling and `::error` on violations, and appends the slowest-legs-per-label
  table to the job summary — trend plumbing is cosmetic and can never change
  the verdict. Only
  the specs that OWN the login surface keep their own sequences:
  login-redirect-race, zz-login-abort, storefront-i18n-auth-id,
  storefront-i18n-account-id. `e2e/tests/zz-login-abort.spec.ts`
  pins both directions deterministically with a held login response.
- **Order status machine** — transitions validated server-side
  (`pending→confirmed→preparing→delivering→completed`, cancellable through preparing).
  `POST /orders/:id/cancel` lets the *customer* use exactly that machine edge
  (own orders only — foreign/guest orders answer 404 so existence is not
  leaked); restaurant-side progression goes through the owner-scoped
  `PATCH /restaurants/:id/orders/:orderId/status` route, and the generic
  `PATCH /orders/:id/status` path is admin-only (it used to be open).
- **Receipt reads prove a key, never just the uuid** — `GET /orders/:id`
  answers for the order's own customer (bearer `sub`), for ADMIN (bearer +
  role), or for ANY viewer who presents the order's stored `contactEmail`
  normalized case-insensitively (collected at checkout; the storefront
  carries it as `?email=` in the checkout redirect, history links and the
  OrderVerify island), or for a valid magic-link token `?rt=` (Phase 14 #5)
  minted for exactly that order id — the receipt link embedded in every
  order email. The token is a stateless HMAC capability
  (`orders/receipt-access.ts`, purpose-separated so an auth JWT and a
  receipt token can never impersonate each other); TIME-BOUNDED and
  deliberately NOT nonce-consumed, because reloads and multi-device email
  opens are legitimate use and a wire that stole the token already holds
  the mail itself — revocation is the expiry (default 72h,
  `RECEIPT_TOKEN_TTL_SEC`, 30d ceiling, garbage -> default). Everything
  else gets the same 404 as an unknown id — existence is never confirmed,
  matching the cancel route's convention. Orders stored without an email
  (legacy rows, API clients that omitted it) simply have no guest rung,
  and without a JWT_SECRET visible to the service the token rung is inert.
- **Register-time receipt CLAIM adopts guest orders (Phase 24 #1, session 187)** —
  creating an account is itself a proof: `AuthService.register` runs as ONE
  transaction (account row + `orders/receipt-claim.ts` adoption) so a signup
  and its claims commit atomically or not at all. Every order with
  `userId IS NULL` whose stored `contactEmail` equals the normalized
  registration email moves to the new account (`userId` NULL -> id, a CAS
  that can never steal an already-owned row) and gets one append-only
  `order_status_audits` row with `source='claim'`, `from == to` (claiming is
  not a status transition) and the new customer as actor. A `LIMIT` cap
  (`MAX_CLAIM_ORDERS_PER_REGISTER`) bounds the write so a mailbox stamped
  onto thousands of guest orders can never make signup pay for them. The
  register HTTP response is constant (session count never leaks), so the
  rung adds NO email-existence oracle; the adoption rides exactly the same
  normalized proof the read ladder's rung 3 already honors.
- **Signed-in receipt CLAIM (`POST /orders/:id/claim`, Phase 25 #1, session
  195)** — the register rung only helps accounts created AFTER the guest
  order; an EXISTING account whose email matches an orphaned receipt adopts
  it through this dedicated authenticated route, which runs the SAME
  DI-free `orders/receipt-claim.ts` core verbatim (normalized proof, `userId
  IS NULL` CAS, one `claim` audit row per moved order, the same `LIMIT` cap).
  The route's `:id` is the ANCHOR: the claim first adopts every orphan under
  the caller's normalized ACCOUNT email, and if the anchor id is not among
  the moved rows (unknown, already owned by anyone INCLUDING the caller, or
  an email mismatch) it throws INSIDE the transaction so the whole adoption
  rolls back and writes NOTHING — a stale or wrong click cannot sweep. The
  proof is the bearer's own account email, which is exactly the knowledge
  that already unlocks those receipts via `?contactEmail=`, so the rung adds
  NO new existence oracle. All three denial reasons answer the byte-identical
  canonical 404; success answers a constant `{ claimed: n }` (n >= 1, the
  anchor plus any same-email siblings swept in the same call). `users.email`
  is immutable after register (the profile DTO allowlists name/phone/address
  only), so the JWT email claim IS the account proof. NO status/stock/event
  emit — ownership moves; the claiming viewer's own re-read serves the flip.
- **Receipt offline resilience (session 137)** — every successful receipt
  view persists its row per-id in localStorage (`lib/order-cache`, capped
  10, shape-guarded, id-pinned on read; the browser copy is display-only
  and can never author a mutation). When the receipt route's server read
  fails DOWN (network drop/5xx, `isApiDown`), the page hands off to
  `CachedReceiptFallback`: a saved copy restores the FULL receipt body
  (`ReceiptBody` — one source for live and cached) under an amber
  "saved copy" banner with the save time, with the live-API islands
  (payment panel, live feed, rating) gated OFF so they cannot dress the
  drop up as data failure; with no copy it renders the shared
  `api-offline` card, never the not-found lie. A 4xx answer keeps the
  byte-identical not-found path — the no-existence-oracle contract did
  NOT widen: denials never learn the island branch. Successful account
  deletion clears the device copies (GDPR parity with the server-side
  anonymization).
- **FULLY-offline receipt restore (session 141)** deepens that contract to the
  case where the browser cannot reach the WEB SERVER either: the service worker
  serves the cached `/offline` shell for the failed navigation (address bar
  keeps the `/orders/<id>` URL) and `OfflineRestoreIsland` — hydrating from the
  install-pre-cached chunks — reads the REAL location and, when `lib/order-cache`
  holds a valid copy of THAT id, surfaces the same banner + `ReceiptBody` view
  through `CachedReceiptFallback` (new optional `notFound`/`onRetry` props; the
  server-branch defaults are untouched). Restore misses (unviewed/unknown/
  garbage ids, non-receipt URLs) render byte-identical generic offline card;
  retry is a document reload (the router state is the `/offline` tree, so
  `router.refresh()` would retry the wrong route). One honesty caveat: the
  cached shell HTML carries the next-intl catalog serialized at CACHE time, so
  a re-visit of `/offline` online refreshes the shell's locale slot.
- **Receipt-body chunk policy (session 193)** — `ReceiptBody` splits its islands
  by NETWORK TRUST, not by fold position: the offline-restore render (the
  rules above) hydrates entirely CLIENT-side while the network is dead, so
  any island it can render — `OrderAgainButton`, `CancelReasonShown`, the
  static receipt parts — must stay STATICALLY imported (a lazy chunk is
  unfetchable in exactly the situation the restore exists for, and a
  ChunkLoadError there would crash the very view the feature saves).
  Islands the `offline` prop gates OFF ride `next/dynamic` at the App-Router
  default `ssr: true`: SSR HTML is unchanged (every DOM pin renders
  server-side) while their code leaves First Load JS. A lazy island must sit
  behind a data-present render gate — the gate IS the code-split gate
  (session 90): RateOrderCard only ever fetches for a COMPLETED live
  receipt, so ordinary receipts never pay the request. Session 197
  (Phase 25 #3 audit) added the SECOND axis — ACTION CORE: an island whose
  deferred fetch would starve the route's primary action (PaymentPanel's pay
  CTA, the ?pay=1 handoff) stays STATIC even when a split measurably wins;
  its 1,704 B marginal relief was rejected against the money path. Pure
  progressive-enhancement islands (OrderLiveFeed: wake-up transports + a
  polite live region, no user-blocking action) MAY split even when they
  render on every live receipt — the fetch rides parallel with hydration and
  first-load shed 14,658 B gz (the socket.io stack left the receipt chain;
  lazy islands that always render still FETCH their chunk, the win is the
  critical path, not the total bytes).
- **Portal feed islands (session 204)** — the same two axes, now measured per
  portal surface, which RETIRES the unmeasured "the live feed is the portal's
  core function, so KEEP" premise: the owner dashboard, kitchen display and
  driver board were the last static holders of the engine.io/socket.io stack
  (lazy group 15,597 B gz: `9829` 12,683 + `6632` 2,000 + `5349` 914).
  IN-PATH A/B on CI-clean cold builds split each portal's `useOrderFeed` into
  the shared lazy island `components/PortalWsIsland.tsx`, failure-absorbed by
  `components/LazyFeedBoundary.tsx`: single-portal arms shed 12,199/12,232/
  12,201 B gz per route at a uniform +19 B runtime-map tax; the shipped
  combined shape sheds 11,767/11,811/11,895 at uniform +16 (one shared lazy
  group = one runtime-map entry; the wrapper costs back ~0.4 kB per page
  chunk). Verdict: CONVERT all three. ACTION-CORE does not bind — the hook is
  documented pure wake-up: every data fetch, every lane card and every status
  action live in the statically-loaded page chunks, so an island that has not
  loaded yet is exactly the designed WS-down state (SSE on the dashboard,
  polling everywhere), not a starved user action. NETWORK TRUST does not bind
  either — the offline shell restores `/`, `/cart` and `/offline` only, no
  portal is ever offline-restored. `e2e/tests/zz-portal-feed-split.spec.ts`
  pins the runtime contract (chunk-aborted portals still paint heading + data
  + fallback-rung pill; the abort must ride `context.route`, since
  `page.route` is blind to SW-served `/_next/static` requests) and doubles as
  the silent-revert ratchet: re-staticizing the import empties the spec's
  lazy-chunk scan and the suite fails loudly.
- **Unified island-boundary rule (session 207, Phase 27 #3)** — the app ships
  zero per-route error.tsx, so EVERY lazy island is wrapped in
  `components/LazyFeedBoundary.tsx`: an unguarded `next/dynamic` reject falls
  to the App Router default screen and blanks a route whose payload was
  already painted. The receipt's two lazy islands (OrderLiveFeed 197,
  RateOrderCard 193) now ride it: an absorbed reject unmounts the island —
  the receipt renders WITHOUT pill/live-region/rate-widget, exactly the
  offline-restore shape `ReceiptBody` already ships (the degraded view is a
  designed state, not a silent failure; the data stays painted). The
  chunk-scan + context-level abort rig graduated from
  `zz-portal-feed-split.spec.ts` into `e2e/helpers/feed-chunks.ts` (one
  source; `page.route` stays SW-blind) and
  `zz-receipt-island-boundary.spec.ts` pins the runtime contract plus a
  per-entry ratchet: no `engine.io`/`subscribe:restaurant`/`rate-submit`
  literal may ride the `/orders/[id]/page` manifest entry. SESSION 208
  (Phase 27 #5) CLOSED the audit: the last five lazy arms — the TrafficPanels
  behind `metrics != null` on /admin and `traffic != null` on
  /dashboard/analytics, the AlertsHistoryPanel, and the two `ssr:false`
  Leaflet islands — now ride the boundary too. The map wraps sit at their
  CHOKE POINTS (`OrderRouteMapView` / `RestaurantMapView` render
  `<LazyFeedBoundary>` around the dynamic mount), so every present and
  future consumer page is guarded by construction; the panel wraps sit at
  their render sites beside the page-owned ternaries. Degraded shapes are
  designed the same way: the receipt keeps its static card frame (title,
  badge, legend), /map keeps its server-rendered count + restaurant LIST,
  and the admin/analytics pages keep every static card and table with only
  the failed panel absent — and ONE boundary per arm, so a dead chunk never
  takes a sibling island down (`e2e/tests/zz-lazy-arm-boundary.spec.ts`
  cross-live admin legs; its ratchet pins `tile.openstreetmap.org` /
  `traffic-cards` / `alerts-history-panel` out of the four host page
  entries). A data-present render gate still narrows each fetch window, but
  the class is now closed app-wide: no `dynamic()` call site is unguarded.
  SESSION 210 (Phase 28 #1) made the rule STATICALLY enforced too:
  `ops/dynamic-guard.mjs` (selftests `ops/dynamic-guard.test.mjs` on the CI
  api-job ops-selftests line) fails on ANY `= dynamic(` declaration whose
  in-file `<NAME>` render sites are not all inside `<LazyFeedBoundary>`
  regions — a declared-but-never-rendered name is a violation too (the
  cross-file escape), and a walk finding zero declarations fails as a
  dead gate rather than passing vacuously. The eleven-arm inventory (the
  session-226 detail-page WsIsland registration grew it from session 208's
  ten) is pinned as a conscious ratchet; the behavioral sabotage legs stay
  the runtime
  backstop (by-reference renders stay invisible to a tag scan). SESSION 211
  (Phase 28 #2) completed the runtime parity: `zz-lazy-arm-boundary` gained
  the OWNER analytics abort leg, so every boundary-wrapped panel family now
  has a same-page runtime proof (admin legs for /admin, analytics leg for
  /dashboard/analytics) instead of relying on the shared component's
  sibling-page coverage.
- **Driver assignment is a separate, exact-role API boundary** — users may carry
  the `driver` role, while orders keep a nullable indexed `driverId` FK to users
  (`ON DELETE SET NULL`). Owners (or admins through the established owner-route
  bypass) assign or clear a DRIVER-role account with
  `PATCH /restaurants/:id/orders/:orderId/driver`; restaurant ownership and
  order path scoping are rechecked server-side, and completed/cancelled orders
  are immutable. Drivers use `GET /driver/orders` with the standard status/page/
  limit query contract, always scoped to the verified JWT subject. The exact-role
  `DriverOnlyGuard` deliberately does **not** grant the normal admin bypass.
  `PATCH /driver/orders/:id/status` exposes only `preparing→delivering` and
  `delivering→completed`; missing and foreign assignments share the same 404,
  while illegal transitions are 400. `/driver` is the exact-role browser portal:
  it lists the verified subject's assignments, exposes only the two legal driver
  actions, and renders pickup/drop-off/items/notes from canonical GET responses.
  It uses the shared Socket.IO hook as a wake-up path and 10-second polling as
  fallback; the header exposes its Driver link only to DRIVER accounts.
- **Status-step timestamps** — the order entity carries write-once
  `confirmedAt`/`preparingAt`/`deliveringAt`/`completedAt`/`cancelledAt` columns
  stamped by `OrdersService.applyStatus` on first entry into each step (every
  transition path — owner, customer-cancel, admin — goes through it; rejected
  transitions stamp nothing). The `AddOrderStatusTimestamps` migration backfills
  pre-existing rows: current step = `updatedAt`, earlier steps = `createdAt`
  (a true lower bound), pending untouched. The web `/orders/[id]` page renders
  them as the customer tracking timeline (`OrderTimeline` — done/waiting/future
  nodes, red terminal node when cancelled; `pending` step is `createdAt`).
- **Paginated reads** — `GET /orders/my` (`?status&page&limit`, default 20,
  max 50) and `GET /restaurants` share the `{items,total,page,limit}` envelope;
  `/orders/my` rows load `restaurant` + `items` relations so the web history
  page renders full cards in one request.
- **Admin oversight is read-only and server-gated** — `GET /admin/overview` is
  protected by `JwtAuthGuard + RolesGuard @Roles(ADMIN)` and returns aggregate
  user/restaurant/order counts plus bounded newest rows (10 users, 10
  restaurants, 20 orders). `AdminService` maps accounts through `toSafeUser`,
  so password hashes never enter the response; order money remains integer
  cents. The web `/admin` route repeats the role gate for UX, exposes summary
  cards and three oversight tables, and the shared header only advertises it to
  admin sessions. API authorization remains authoritative for direct requests.
- **Account portability and deletion use explicit privacy boundaries** —
  `GET /users/me/export` is scoped only from the verified JWT subject and maps
  every response through an allowlist: profile, addresses, favorites, customer
  orders, payments made, reviews, owned restaurants/menu, driver assignments,
  issued refunds, refresh-session metadata, and push endpoints. It never emits
  password hashes, refresh-token hashes, Web Push key material, raw tokens, or
  gateway client secrets. `DELETE /users/me` requires the current password plus
  the exact `DELETE` confirmation and executes in one transaction. Address,
  favorite, review, refresh-session, and push rows cascade; order/payment/refund
  audit rows survive through their existing `SET NULL` links. Before deletion,
  customer order snapshots are anonymized and refund-admin email snapshots are
  cleared; affected restaurant review aggregates are recomputed after the review
  cascade. The last admin cannot self-delete, and owners/drivers must first clear
  active orders/assignments. Existing signed access JWTs remain cryptographically
  valid until their normal short expiry, but refresh is revoked immediately and
  account-backed reads fail once the user row is gone.
- **Status-change auditing is append-only** — every accepted order status
  transition writes an `order_status_audits` row (`fromStatus`/`toStatus`, a
  constrained `source` of `owner`/`admin`/`driver`/`customer`/`stale_sweep`, and
  an actor snapshot of userId/role/email) from the same code path that saves the
  order: restaurant-owner route, driver route, generic admin route, customer
  cancel, and both stale-sweep entry points (HTTP ops route and the cron script).
  Rejected transitions never write a row. `orderId` cascades on deletion while
  `actorUserId` is `SET NULL`, so account erasure keeps the history with its
  email snapshot; `(orderId, createdAt)` and `actorUserId` indexes back timeline
  and actor queries.
- **Feature flags are DB-backed and deterministic** — `feature_flags` stores a
  unique key, global enabled switch, and constrained integer rollout percentage
  from 0 through 100. `FeatureFlagsService.isEnabled(key, subjectId)` fails
  closed for missing/disabled flags and partial rollouts without a stable
  subject. For a partial rollout, SHA-256 of the separated key and subject id
  assigns one stable 0–99 bucket; including the key keeps experiments
  independent for the same account. The module exports the helper for future
  product surfaces without exposing flag mutation publicly or using per-request
  randomness.
- **Owner inbox scoping** — `GET /restaurants/:id/orders` (same query DTO +
  envelope, plus a per-status `counts` map computed over ALL statuses so the
  dashboard tabs stay accurate while filtered) is guarded by
  `JwtAuthGuard + RolesGuard @Roles(OWNER)` and re-checked in
  `OrdersService.findForRestaurant`: only the restaurant's owner (or an admin)
  may read its orders — restaurant pages are public, order data is not. The
  web `/dashboard` page consumes it after `GET /restaurants/mine`, and its
  action buttons use `PATCH /restaurants/:id/orders/:orderId/status`
  (`OrdersService.setStatusForRestaurant`): same guard + ownership check,
  then the order must live under the path's restaurant (else 404 — a foreign
  order id gives no information) and the move must be a `STATUS_FLOW` edge.
  The inbox is LIVE through the Socket.IO restaurant room, with the SSE stream
  as its push fallback and a 10s poll as the final safety net. Every
  `order.created` / `order.updated` event fires one debounced silent refetch
  (`PUSH_SYNC_DEBOUNCE_MS` in `lib/live-sync.ts` coalesces bursts; a wake-up
  arriving while hidden/busy is remembered and flushed when the gate opens).
  Polling idles while either push transport is connected. Responses are
  dropped when the view (restaurant / filter / page) changed mid-flight, and
  a sync that started before a successful status action is discarded so the
  card never regresses.
- **Kitchen display is an active-order projection of the owner inbox** — the
  tablet-friendly web `/dashboard/kitchen` route reads the same guarded inbox
  endpoint in three parallel status slices (up to 50 each), sorts oldest first,
  and maps `confirmed` → Queued, `preparing` → Preparing, and `delivering` → Out
  for delivery. Large single-tap actions advance only the legal forward edge;
  completion removes the card. Pending acceptance/cancellation remains in the
  full Orders inbox, so unpaid or unaccepted work never appears on the prep
  board. The existing Socket.IO restaurant room wakes debounced board refetches;
  a wake-up received while an action is in flight is remembered and flushed
  afterwards, a 10s poll covers feed outages, and stale pre-action responses
  are discarded. Since session 217 the push rung ALSO cues: the feed hook
  forwards the socket EVENT NAME (`order.created` vs `order.updated` — the
  payload status cannot split them, a driver assignment on a pending order
  emits updated-with-pending) and the board flashes a transient alert row on
  `order.created` for the watched restaurant — auto-dismissing, re-armed in
  place (never stacked) by a second arrival, deferred through the same busy/
  hidden window the silent refetch defers in, and cleared on restaurant
  switch. The cue is push-only by contract: the polling fallback has no event
  stream, and lane membership never learns of an unaccepted order. Machine-
  pinned since session 219: with the WS constructor sabotaged on the kitchen
  board, a created+paid+accepted order MUST materialize its card through the
  10s poll tick while a MutationObserver proves NO cue row is ever inserted
  (`e2e/tests/zz-feed-degradation.spec.ts` poll-rung cue leg; the RED control
  is a cue-on-poll-diff probe, which the leg catches).
  Since session 218 the cue is ACTIONABLE: the row is ONE `next/link` block
  (single tab stop, global `:focus-visible` ring) pointing at
  `/dashboard?status=pending&restaurant=<id>` — the inbox slice that owns
  acceptance. The owner dashboard adopts both query params ONCE on mount
  (URLSearchParams idiom from the register page; the async restaurant load's
  selection-safe `setSelectedId` updater keeps a param-seeded id only when
  the owner actually owns that restaurant; unknown `status` values never
  become a tab). Deep-link params are pure ENTRY-STATE: later manual tab or
  restaurant changes always win, and no effect re-reads the URL afterwards.
- **The driver cue splits on SNAPSHOT MEMBERSHIP, not on kind** (session 220,
  Phase 30 #3). `/driver` mirrors the transient-cue shape (single re-armed
  row, `data-dismiss-ms` advertised window, busy/hidden deferral, push-only)
  but the ORACLE is different, and the session's honest answer to the
  payload-shape question is recorded here: on the driver room the event kind
  cannot split an assignment-wake (a fresh `order.created` NEVER routes to a
  driver room — no driverId exists at create) and putting `driverIds` into
  the payload would not either — `changeDriver` fans ONE IDENTICAL
  `order.updated` to BOTH the previous and the next driver's rooms, so the
  array never says which side of the swap I am. What DOES separate them is
  the client's own inbox snapshot: the driver room only receives events for
  orders whose assignment or status just moved, so an event whose orderId is
  ABSENT from the loaded page is exactly "work arrived" — cue; present is a
  repaint — never cue. The row went ACTIONABLE in session 225 (Phase 31 #4)
  once `/driver/[orderId]` gave the deep link a target: an inner Link
  (`driver-cue-open`) routes straight to the detail surface, mirroring the
  kitchen cue's session-218 shape. Accepted edge, honestly recorded: with >50
  open assignments an older order can slide off page 1 and its next status
  event would false-cue once. Push-only carries over by construction — the
  cue fires only inside `onEvent`, never on a poll diff. Machine-pinned
  since session 222: with the WS constructor sabotaged on `/driver`, an
  owner assignment MUST materialize its card through the 10s poll tick
  while a MutationObserver proves NO cue row is ever inserted
  (`e2e/tests/zz-feed-degradation.spec.ts` driver poll-rung cue leg; the
  RED control is a poll-diff cue probe, which the leg catches).
- **The driver detail read is ASSIGNMENT-scoped, never proof-laddered**
  (session 225, Phase 31 #4). `GET /driver/orders/:id` is the deep-link
  target behind the actionable cue and the the inbox card links
  (`/driver/[orderId]`): the JWT subject IS the ownership predicate (id + driverId in
  one WHERE), so unknown ids, foreign assignments and unassigned rows all
  answer the BYTE-IDENTICAL canonical 404 — a courier can never probe which
  orders exist elsewhere. The response is the order row with the two
  embedded relations the job needs (restaurant = pickup, items = frozen
  option/price snapshots) loaded in ONE statement via the session-169 QB
  pair; the customer-facing `delivery` countdown embed stays receipt-only,
  and driver reads NEVER attribute into the owner's per-restaurant traffic
  buckets (deliberate absence from the session-125 opt-in list, mirroring
  findForDriver). The web surface keeps the session-91 state contract
  (skeleton / offline-vs-failure split) plus a SINGLE not-found card for
  both 404 classes — the UI cannot render a distinction the API hides.
  Maps anchors render ONLY on a real coordinate pair (session-160 rule).
  Pinned by the jest http/service arms, the live smoke (statement budget +
  404-byte-identity + role ladder) and `e2e/tests/zz-driver-detail.spec.ts`
  (card link, direct URL, unknown uuid, actionable cue navigation, ID copy).
  The surface went LIVE in session 226 (Phase 32 #1) and the contract is
  REFETCH-ONLY: the same lazy feed island as the inbox (session-204 split)
  rides the driver room, and an event whose orderId IS the viewed job wakes a
  debounced silent re-read — never an optimistic patch from the trigger-only
  payload (`onReady` catch-up syncs after every (re)connect; while the feed
  is down the 10s poll rung carries the page, the same ladder as the inbox).
  Events for OTHER jobs never touch the view — the inbox is their surface. A
  mid-view unassign makes the re-read answer the SAME canonical 404, so the
  page honestly drops to the not-found card rather than painting a job the
  courier no longer owns; status moves additionally announce into the polite
  live region with the inbox's existing `announceMoved` machinery (zero new
  catalog keys). Machine-pinned by `e2e/tests/zz-driver-detail-live.spec.ts`
  (healthy-push leg bounded at 6s — inside the 10s poll tick, so timing is
  the push witness — unassign-to-card leg, request-counter negative for
  foreign events, and the sabotage leg proving the poll rung + the
  transport-independent row-diff announce; the WS-sabotage rig graduated to
  ONE source in `e2e/helpers/fixtures.ts` since session 226).
- **Cue rows are focus-NEUTRAL furniture** (session 224, Phase 31 #3) — a
  cue INSERT and its auto-dismiss must never move `document.activeElement`
  nor shift the page's real-Tab cycle at completion, for keyboard users
  parked anywhere below the header zone. Premise truth: NEITHER cue render
  site calls `.focus()` — the row never autofocuses, and the kitchen link is
  an ordinary tab stop (its visibility-window extra stop is the session-218
  actionable contract, not a violation). The removal itself is the sharper
  risk: the parked focus can NEVER live inside the row (a click on it
  navigates away), but a dismiss while focus sits on the cue link would drop
  activeElement to body — accepted by design, the row is transient by
  contract. Machine-pinned on the richer (kitchen) surface: park focus on a
  confirmed card button, walk the real-Tab cycle for a baseline (skip-link
  anchor + wrap sentinel, phantom body stops filtered — session-120 idiom),
  let a created cue insert and drain, then require (a) the parked identity
  still active at insert, (b) still active after removal, and (c) the
  re-walked cycle EQUAL to the baseline. RED control live: a mount-
  choreography `focus()` probe on the cue link fails the leg at exactly the
  insert witness (the same class busy-disabled-sweep caught for effects).
- **The kitchen badge ages off the lane's own write-once stamp** (session 213)
  — each card carries a minutes-in-lane pill computed from
  `confirmedAt`/`preparingAt`/`deliveringAt` for the lane it sits in (never
  `updatedAt`, which every unrelated write bumps and would silently reset the
  age; `createdAt` only as the NULL-stamp fallback for pre-stamp rows). The
  urgency band (ok < 30 min <= slow < 90 min <= late) is exposed as
  `data-age-level` so tests and any future logic pin the threshold without
  matching localized copy; the badge clock is re-synced on every successful
  board fetch and additionally ticked on a 30s interval so a push-quiet board
  still counts.
- **Owner analytics are completed-order SQL aggregates** —
  `GET /restaurants/:id/orders/analytics` uses the same JWT + OWNER role guard
  and service-side ownership check as the inbox (admins bypass both owner-role
  restrictions in the established way). Only `completed` orders contribute:
  `grossRevenueCents` is the all-time sum of the server-priced `totalCents`, and
  demand is grouped by the UTC hour of `createdAt`. The response always carries
  24 ordered hour buckets; the busiest hour is deterministic (earliest wins a
  tie) and null for an empty cohort. This is fulfilled-order gross revenue, not
  payment settlement after refunds. The web `/dashboard/analytics` page lets an
  owner switch restaurants and renders revenue, completed count, busiest hour,
  and an accessible hourly table; API authorization remains authoritative.
- **Order stream (SSE)** — `GET /restaurants/:id/orders/stream` streams
  `hello` (once), `order.created` / `order.updated` (trigger-only payload
  `{orderId, code, status}` — data truth always comes from the inbox GET),
  and a 15s `ping` heartbeat. Events are live-only from a process-local rxjs
  bus (`OrderEventsService`), published by `OrdersService` after create /
  owner-status / customer-cancel / admin-status writes; single-container
  scope is deliberate (the bus stays process-local even with multi-node
  deployments — the WS gateway below consumes the same bus).
  Auth is `SseJwtAuthGuard` + `RolesGuard @Roles(OWNER)` +
  `OrdersService.assertStreamAccess` (same 404/403 semantics as the inbox)
  asserted BEFORE the stream starts. `EventSource` cannot send headers, so
  the token may ride `?access_token=` — accepted ONLY on this route, header
  wins when both are present; trade-off: query tokens can reach access
  logs, mitigated by short TTLs + TLS at deployment. The client watches the
  heartbeat: two missed cycles (`STREAM_STALL_MS`) mark the connection a
  zombie → poll fallback + rebuild; the stream is also rebuilt with a fresh
  token every 15min, well inside the 30m access TTL.

- **Realtime order feed (Socket.IO)** — Phase 5 item: `RealtimeGateway`
  (`orders/realtime.gateway.ts`) mounts a Socket.IO server under the `/orders`
  namespace on the SAME HTTP port as REST (URL `ws://<api>/orders`, default
  path `/socket.io/`). It consumes the one `OrderEventsService` bus, so SSE
  and WS announce identical trigger-only payloads (`{orderId, code, status}`)
  and can never drift in content — only in transport. Handshake REQUIRES an
  access JWT (`auth: { token }`, query `?token=` fallback), verified with the
  same secret + `typ` rules as the REST guards; a bad socket gets an
  `auth_error` frame then a close, no events ever flow. Subscribing is an
  app-level protocol with acks: `subscribe:restaurant {restaurantId}` reuses
  `OrdersService.assertStreamAccess` (the exact inbox GET gate; 403/404/400
  surface as ack codes, never a join) and joins room `r:<restaurantId>`;
  `subscribe:me` joins `u:<sub>` with the id taken from the VERIFIED token —
  the customer-side live feed for one's own orders, which never had an
  endpoint before. Exact-role `subscribe:driver` joins `d:<sub>`; order events
  carry internal-only `driverIds` routing metadata that is never sent to clients.
  Assignment replacement includes both the previous and next driver, so an
  unassigned courier is woken to remove the card and a newly assigned courier is
  woken to add it. Driver status writes wake the current driver room. Guest orders
  (`userId` null on the event) fan out to the restaurant room only. No app-level
  heartbeat: Socket.IO pings at the
  transport layer. The web consumes it as its PRIMARY push transport
  (session 37): `lib/use-order-feed.ts` wraps the handshake/subscribe/
  reconnect lifecycle (WS-only transport so a dead feed fails fast and
  degrades instead of silently re-routing through engine.io polling;
  `reconnection: false` — the hook owns reconnect with capped backoff and a
  fresh-token handshake, `subscribe` ACKs gate the `wsUp` state, plus a
  15m proactive rebuild mirroring the SSE token rule). `/dashboard` runs a
  strict transport LADDER — WS up ⇒ SSE stays closed (`shouldOpenSse`);
  WS down ⇒ SSE opens (the Phase-2 stream unchanged, now the fallback);
  both down ⇒ the 10s poll; the Live pill renders the current rung as
  `data-feed-transport="ws|sse|poll|paused"`. `/orders/[id]` (customer
  tracking, previously manual-reload only) gained live updates the same
  way via the `OrderLiveFeed` island: `subscribe:me` events for THIS order
  trigger a coalesced `router.refresh()` (server component re-runs its
  own GET — the feed never carries truth), with 10s refresh polling as the
  fallback and no transport at all for guests or terminal orders. `/driver`
  selects the driver room through the same hook and uses the same WS→poll
  trigger/refetch model (there is no driver SSE endpoint).

- **Outbound order notifications** — `OrderNotificationsService` consumes the
  same process-local `OrderEventsService` bus after order creation/status
  writes, reloads the canonical order, and fans out independently to email
  (`MailService`, enabled by `SMTP_HOST`) and browser push (`PushService`,
  enabled by the complete VAPID subject/public/private triplet; the
  Phase-16 `PUSH_JSON_CAPTURE` rig — true/1/yes, takes precedence — logs
  each would-be send as one `PUSH_CAPTURED {json}` line with zero network,
  the push twin of `SMTP_JSON_CAPTURE`). Push delivery
  addresses live in `push_subscriptions`: one user may own multiple browser
  endpoints, endpoint re-registration transfers a shared browser to the
  current JWT subject, unsubscribe is user-scoped/idempotent, and provider
  404/410 responses prune stale rows. Email recipients: authenticated orders
  go ONLY to `user.email` (the stored `contactEmail` is checkout input, never
  a fallback), and guest orders go to `orders.contactEmail` re-normalized
  (trim/lowercase) at send time — guests without that column stay silent.
  Push remains bearer-only (subscriptions are JWT-scoped). Since Phase 14 a
  per-user channel opt-out (`users.orderEmailEnabled` / `orderPushEnabled`,
  migration 30, both DEFAULT TRUE so existing behavior is byte-preserved)
  gates each authed fan-out from the SAME single user read, with strict
  `=== false` checks: a never-written column reads as ON. Guest orders are
  unaffected — there is no account to consult, the proof-address receipt
  contract stands. The toggles live OUTSIDE the `SafeUser` allowlist (a
  settings surface, not a display property): GET/PATCH
  `/users/me/notification-settings` is the only API exposure, plus the
  GDPR export embeds them next to the profile they configure. The
  `/account` card (session 131) keeps the server the single source of
  truth: checkboxes render from the last re-read persisted answer only —
  a failed write self-reverts, a failed read shows an error card rather
  than fabricated toggle state.
  Push payloads
  contain only order code/status and a same-site receipt URL — no address,
  phone, item, or payment data. Copy doctrine: the
  API stores no recipient locale, so authenticated mail keeps the long-standing
  English templates byte-identical while guests (language unknown) receive ONE
  bilingual EN+ID email rendered by the DI-free `notifications/email-copy.ts`
  module — the `locales` array is the extension point for a future per-user
  locale. `SMTP_JSON_CAPTURE` swaps nodemailer's jsonTransport in: nothing is
  delivered and each message logs one `MAIL_CAPTURED {json}` line (live-smoke
  assertion target; takes precedence over `SMTP_HOST`). Its `fail` value
  (session 134) is the failing-transport arm of the same rig: every send
  rejects through a stub transport (exactly what a dead relay does), each
  rejection logs one `MAIL_FAILED {json}` line, and the metrics registry
  tallies every attempt as a failure. Mail delivery is TELEMETRY since
  session 134, not just a log line: `MailService.send(opts, channel)` folds
  per-channel attempts + failures into the metrics registry
  (`totals.mail`, GLOBAL-only like `throttled` — the scoped restaurant view
  never carries it), channels being `confirmation`, `status` and a
  defensive `general` catch-all so an attempt can never be silently
  uncounted. A DISABLED transport counts NOTHING — an unconfigured relay
  must never masquerade as a failing one. Best-effort semantics are
  unchanged: failures are tallied and logged, never thrown to the order
  path. Every order email
  (confirmation + status steps) appends a localized "View your order" /
  "Lihat pesanan Anda" line carrying the magic-link token over the
  `WEB_PUBLIC_URL` base (trailing slashes trimmed; unset -> dev default
  localhost:3000). The link builder is FAIL-OPEN by design: no visible
  secret or a throwing mint renders no link line (byte-identical legacy
  copy) — a notification can never die on its own link. Since Phase 16 the
  push payload carries the SAME per-event minted token on its relative
  receipt url (`/orders/:id?rt=<token>`; no secret -> bare url) so an app switch
  that dropped the web session still restores the read — one mint per
  notification event shared byte-identically by the email line and the
  push. The token is order-bound and time-bounded, so the payload stays
  privacy-minimal, and the session-136 money ladder is unchanged: rt never
  pays an OWNED order (canonical 404).
  Delivery is
  best-effort and inherits the process-local bus boundary; a durable outbox or
  broker is future multi-instance work. The web side is now complete:
  `PushNotificationsProvider` reads the public config only for signed-in users,
  exposes a header bell, and calls `Notification.requestPermission()` only from
  that explicit click. A granted browser registers `/sw.js`, subscribes with
  the VAPID public key, and POSTs only the endpoint + encryption keys; turning
  the bell off DELETEs the user-scoped row and locally unsubscribes. Sign-out
  performs that same detach before revoking the auth session, preventing a
  shared browser from continuing to receive the previous account's orders.
  Existing subscriptions are silently refreshed/transferred on the next
  signed-in load without another permission prompt. The service worker shows
  the API's privacy-minimal payload and focuses or opens its same-site receipt
  URL on click. Unsupported, server-disabled, and browser-blocked states never
  request permission and render a disabled control.

- **Owner daily digest mail is CLAIM-LEDGER gated, not cron-idempotent** —
  the `owner-digest` cron runner (session 147; `ops/owner-digest.sh` +
  systemd timer, covered day `DIGEST_DATE` default = local yesterday) mails
  each restaurant owner one report per day: order counts, COMPLETED-order
  revenue (integer cents) and top dishes (qty DESC, name ASC, top 3) per
  owned restaurant. Exactly-once lives in the DB, not the scheduler:
  `owner_digest_logs` carries a UNIQUE (ownerId, digestDate) pair claimed
  BEFORE the send, stamped `sentAt` after, and DELETED when the send fails
  or the transport is disabled — so a re-fire, a `Persistent=true` catch-up
  after downtime, or a crash mid-run (stale claim older than
  `DIGEST_CLAIM_STALE_MINUTES`, default 30, is taken over) can never
  double-mail an owner, while a dead relay costs the day nothing. Owners
  with zero orders in the closed-open local window receive NO mail and write
  NO row; a user who silenced `orderEmailEnabled` is skipped before any
  ledger touch (opt-out outranks the already-sent gate). Unowned
  restaurants (`ownerId IS NULL`) are excluded by the join, and cancelled
  orders count in the ORDER total but never in revenue nor in the dish
  ranking. All rules are one shared core (`notifications/owner-digest.ts`)
  the unit specs pin against fake ports; the SQL adapters live only in the
  runner and their truth is proven by the live smoke (`MailService.send`
  now resolves `'sent' | 'failed' | 'disabled'` so the ledger can gate on
  it; `DIGEST_DRY_RUN=1` reports without touching either).

- **Keyboard focus contract** — ONE global CSS rule owns it:
  `:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px }`
  declared after `@tailwind utilities` in `app/globals.css` (ties-and-wins vs
  Tailwind's bare `.outline-none`, loses only to explicit `focus:outline-none`
  variants). `--focus-ring` theme-switches — brand-600 `rgb(234,88,12)` on the
  light canvas, brand-500 `rgb(249,115,22)` under `html[data-theme='dark']` —
  so the ring holds >=3:1 non-text contrast on both. The skip link is the
  first stop on every page; its `#main-content` target is restyled to show no
  ring itself. Compact (<640px) sticky cart/checkout bars are rendered by
  matchMedia (`use-compact-viewport`), never hidden duplicates: they are the
  FINAL tab stops of their documents (footer ships no focusables), the sticky
  submit being the document's last focusable after the summary aside. The
  same matchMedia idiom drives the driver board's compact job footer — its
  CTA is the last tab stop of the phone-width driver document (session 256) — and the
  kitchen board's compact footer (session 257: the cue row renders ONLY there on
  phones; the footer carries no ghost CTA while the board is quiet). The owner
  PortalTabs strip WRAPS (never side-scrolls the document) below the tab row's
  natural width.
  All of
  it is pinned by real Tab-walks with exact computed-style equality in
  `e2e/tests/focus-skip-a11y.spec.ts` (sessions 117 + 120).

- **Busy-window control states** — the activated-button focus-killer class
  (sessions 168/184/189/190/191/192) converts BUTTONS that go busy mid-flight
  to `aria-disabled` + `aria-busy` (a natively `disabled` button dumps focus
  to `<body>` the instant Enter fires — the session-168 signature), with an
  in-handler guard as the real refusal. FORM-CONTROL field locks are the
  deliberate NON-SITE and stay NATIVELY `disabled` (Phase 25 #4 verdict,
  session 199, `MenuItemForm`): a save's payload is snapshotted at submit, so
  mid-flight edits can never reach the server and success discards them —
  an `aria-disabled` (still-editable) field renders a lie the native freeze
  honestly refuses. The one indicted consequence — a focused FIELD gaining
  `disabled` drops focus to `<body>` — is closed by a HAND-OFF, not an
  unlock: `submit()` focuses the aria-disabled save button before the lock
  repaint, so the keyboard place rides the submit rung across the window and
  the rejection re-enable returns to the same node with the draft intact.
  Pinned (RED against the pre-fix tree on the mid-flight focus + idle
  aria-absence legs) in `e2e/tests/portal-a11y.spec.ts`.

- **Owner menu manager** — web `/dashboard/menu` does full dish CRUD on the
  existing owner routes (`POST /restaurants/:id/menu`, `PATCH /menu/items/:id`,
  `PATCH /menu/items/:id/availability`, `DELETE /menu/items/:id`, all
  JWT+OWNER+ownership-guarded in `MenuService.assertCanManage`). The list view
  reads the UNFILTERED `GET /restaurants/:id/menu` so hidden drafts stay
  visible to the owner; the edit form clears optional text fields by sending
  `null` (@IsOptional skips null → MenuService stores it). `MenuService.remove`
  snapshots the entity BEFORE `repo.remove()` — TypeORM's `remove()` nulls the
  primary column on the disposed entity, so a naive `return item` serialized
  JSON without `id` (caught by session 14 runtime smoke; the jest repo mock
  now reproduces the mutation to guard it).
- **Menu images upload directly to S3-compatible storage** — an owner editing
  an existing dish asks `POST /menu/items/:id/image-upload` for a five-minute
  presigned PUT. The API first reuses the normal dish ownership check, accepts
  only JPEG/PNG/WebP/AVIF metadata up to 5 MiB, and signs the exact content type
  and byte length; image bytes never transit the Nest process. The browser PUTs
  to storage with the returned headers, then saves only the returned public URL
  through the existing menu-item PATCH. An incomplete `S3_*` configuration
  keeps the API healthy but returns `503 IMAGE_STORAGE_DISABLED`; the bucket's
  CORS policy must allow the web origin to PUT with `Content-Type`.
- **Optional auth on checkout** — `POST /orders` uses `OptionalJwtAuthGuard`:
  a valid access token attaches the order to the user (enabling history and
  self-cancel); a missing, expired or garbage token silently proceeds as a
  guest, so a stale session can never break checkout.
- **JWT access + opaque refresh tokens** — no passport for now; the guard
  verifies Bearer tokens and decorates `req.user` with
  `{sub, email, role, name, typ}`. See *Auth (Phase 1)* below for the full
  token model.
- **Snapshot order items** — `order_items` store name+unit price copies, so
  historical orders survive menu edits *and dish deletes* (the
  `order_items.menuItemId` FK is `ON DELETE SET NULL`). Menu-option picks follow
  the same rule as a `jsonb` `optionSelections` receipt
  (`{groupId, groupName, choiceId, choiceName, priceDeltaCents}`) frozen at order
  time with **no FK**, so deleting a group or a choice never rewrites past orders;
  the column is `null` for pre-options rows and for lines with no picks.
- **Option selections are optional-by-default** — seeded groups ship
  `minChoices 0` (a mandatory group with no client support would make the dish
  unorderable). Bounds live in two places and must match: DTO
  (`menu-option.dto.ts` constants) and migration CHECKs (`minChoices` 0..20,
  `maxChoices` 1..20 and >= min, `priceDeltaCents` 0..10_000_000 integer cents).
  The owner cannot starve a mandatory group either — deleting the choice that
  would drop a group below its own `minChoices` answers 400.
- **TypeORM migrations own the schema** — `synchronize` is off; the baseline
  `InitSchema` migration reproduces the Phase 0 dev schema exactly. Pending
  migrations run automatically on API boot; `db:stamp-baseline` adopts
  pre-migration databases. Entity changes require a committed migration.
- **One error envelope everywhere** — a global `ErrorFormatFilter`
  (`@Catch()`) renders *every* failure — guards, ValidationPipe, controllers,
  the router's own 404 — as `{ error: { code, message, details } }`,
  preserving the HTTP status. `code` is stable per status (unknown ones get
  `HTTP_<n>`); `AppException` carries explicit domain codes + structured
  `details`. Validation constraint lists move to `details` under a generic
  `"Validation failed"` headline; non-HttpExceptions are logged with stack
  and answered as a sanitized 500 so driver internals never reach clients —
  EXCEPT transport rejections carrying their own 4xx status (the raw-body
  family: `PayloadTooLargeError` 413, `UnsupportedMediaTypeError` 415):
  those keep the transport status + stable code with a WARN, because a
  client fault must never surface as 5xx (Phase 16 write sweep; a 5xx-
  carrying lookalike is NOT trusted at face value and still sanitizes).
  The web `lib/api.ts` throws a typed `ApiError` (`status`, `code`,
  `details`) parsed from this envelope. See README *Error envelope*.
- **Public query-surface contract** (sessions 84 + 87) — every `@Query`
  site must be registered in `common/fuzz/query-surface-audit.spec.ts`
  with mechanical evidence of its guard: raw text reaching Postgres is
  delete-only-sanitized at the service (`common/query-sanitizer.ts` —
  NUL/lone-surrogate → 22021 → 500 class), raw numerics land on a closed
  integer range (`common/int-range.ts` — `clampToIntRange` +
  `MAX_PUBLIC_PAGE`; unbounded `Number(page)` math bound OFFSET past
  bigint → 22001/22P02 → 500 class), query enums are allowlisted in
  memory before any write, and guest-proof strings are compared in JS
  memory only — never bound into SQL. A new `@Query` parameter without a
  registry entry fails CI; hostile inputs are proven inert against the
  real driver in `common/fuzz/` HTTP sweeps + the live smokes.
- **Public write-surface contract** (session 162) — every request BODY
  string is codepoint-clean BEFORE validation and the driver: `main.ts`
  and all HTTP harnesses share ONE `registerGlobalPipes()` factory, whose
  first pipe is `common/body-codepoints.ts` (deep in-place delete-only
  strip of the SAME session-84 set, body-scoped, depth-capped). NUL in a
  body string was live-proven to reach INSERT as
  `invalid byte sequence for encoding "UTF8": 0x00` → 500; a lone
  surrogate arrived as silent U+FFFD corruption. Strip-before-validate
  means an entirely-illegal required field collapses into the ordinary
  blank 400, never a 500, never a silent empty write. The query side
  deliberately keeps its per-site session-84/87 gates untouched (pinned
  oracles observe raw query values) — the wire truth of Nest 11.2.7
  `PipesConsumer` (a pipe's return value REPLACES the argument; there is
  no undefined-keeps-original fallback) is why the pipe returns the
  instance. Wire pins: `common/body-codepoints.spec.ts` +
  `body-codepoints.http.spec.ts` + the live smoke (DEVLOG session 162).
- **Cross-table integrity audit contract** (session 163) — the services'
  cross-table promises (every order has lines; lines point at the ordering
  restaurant's own dishes; terminal statuses carry their timestamps; restock
  markers agree with status; the money ladder re-adds from the rows) are
  continuously PROVEN, not just coded: ONE pure scanner `ops/integrity.ts`
  (10 invariants; the COUNT arm and the capped-sample arm are both derived
  from the SAME bodySql so a count can never out-describe its samples)
  shared verbatim by `GET /admin/integrity` (ADMIN, report returned as-is —
  a probe error downgrades the WHOLE report to `broken`, never a silent
  `clean`, and never a 5xx: the report IS the product) and the nightly
  `ops/integrity-audit.sh` cron, whose exit ladder mirrors alert-scan:
  0 clean · 1 findings · 2 scan broken ("smoke detector broken" pages
  differently from "building on fire"). All probes SELECT-only — safe on a
  live DB at any hour. Wire truth pinned live: pg delivers bigint
  aggregates (SUM) as STRINGS in sample rows.
- **Cancel-reason write contract** (session 165) — WHY an order moved to
  `cancelled` rides the ORDER itself (`cancelReasonCode` controlled enum +
  `cancelReasonText` free text, both nullable), while WHO/how stays in
  `order_status_audits`. The reason may be written ONLY by a path INTO
  `cancelled`: a present reason aimed at any other target is a clean 400
  BEFORE any row is touched (denial-writes-nothing), a bare cancel records
  NULL/NULL (never an empty-string ghost — blank text trims to NULL via the
  session-162 normalizer twin), the stale sweep stamps `stale_timeout` in
  the shared DI-free sweep so the HTTP route and the cron script cannot
  drift, and the columns NEVER touch any money field (the integrity money
  invariants re-add clean across every cancel path). Account erasure
  scrubs the free text like `note` while the enum code survives as order
  classification. The three human routes gained an OPTIONAL body without
  weakening the session-145 inert-body contract: smuggled keys are
  whitelist-STRIPPED (the DTO carries only `reasonCode`/`reasonText`).
  Wire pins: `orders/cancel-reason.spec.ts` + the status-write sweep reason
  ladder + the live smoke (DEVLOG session 165).
- **Cancel-reason composer (web) is the ONLY gate** (session 166) — both
  human cancel surfaces in `apps/web` route through one shared
  `components/CancelReasonDialog.tsx`: the customer history card
  (`/orders/my`) and the owner dashboard card (`/dashboard`). The dialog
  offers the FULL 8-code enum + optional 255-char note, and an untouched
  composer sends NO body at all — so the bare-cancel wire (and its NULL/NULL
  record) is still exercised in production by the same button, never a
  synthetic `{}`. Dismiss/Escape/overlay never reaches the network (writes
  nothing). The old `window.confirm` step on the customer path is gone: one
  dialog carries both the confirmation and the reason.
  Wire pins: `e2e/tests/zz-cancel-reason.spec.ts` (code+note round trip via
  the API read-back, dismiss-writes-nothing, guest-order owner rung, ID chrome
  + bare-cancel default). `histConfirmCancel` stays in the catalog unused —
  a copy decision, not an oversight.
- **Structured logs + request ids (pino)** — one JSON line per event on
  stdout, level from `LOG_LEVEL` (default `info`), `service` field on every
  line. `requestIdMiddleware` (global, registered first) assigns each request
  a correlation id — reuses a safe inbound `X-Request-Id` (≤64 chars,
  `[A-Za-z0-9._-]`, log-injection guard), else a UUID v4 — echoes it on the
  response (CORS-exposed), and activates an `AsyncLocalStorage` context for
  the whole chain. `PinoLoggerService` replaces Nest's console logger, so
  bootstrap messages and `new Logger(...)` call sites (e.g. ErrorFormatFilter)
  log as JSON too and pick up the active `reqId`. `pino-http` then emits
  exactly one access line per finished request (`method url -> status`,
  `responseTime`, 4xx→`warn`, 5xx→`error`, `/api/health` ignored) reusing the
  same `req.id` — app lines and access lines correlate 1:1 by `reqId`.
  Request/response serializers are minimal: no headers, no bodies, plus
  explicit redact paths (`authorization`, cookies, `**.password`, tokens).
- **Request metrics (in-process, no dependency)** — `common/metrics/`
  records per route TEMPLATE (matched Express path,
  never concrete ids; unmatched paths normalized + a 250-key cap folds
  overflow into `other`): counts, status-class tallies (2xx/3xx/4xx/5xx),
  a guard-throttled `throttled` counter (session 123: a 429 counts ONLY
  when `RateLimitGuard` stamped the request before throwing AND the
  response finished 429 — a 429 from any other producer stays invisible;
  the field rides GLOBAL rows/totals only — `restaurantSnapshot()` never
  emits the key, so the pinned OWNER-rung shape from sessions 85/98/116
  stays byte-identical) and
  a cumulative duration histogram (fixed 5ms–10s bounds + Inf). `/api/health`
  is ignored, matching the access logger. Two consumption surfaces read the
  SAME registry: the compact `{bucket, status_class}` summary is folded into
  the existing pino access line (no second stream; ORDER-SENSITIVE — the
  metrics middleware must be registered before `pino-http` so its `finish`
  listener decorates `res.metrics` first), plus a periodic aggregate line
  `event: "request_metrics"` every `METRICS_LOG_INTERVAL_SEC` (default 60,
  `0` disables the fold, garbage falls back to default — never crashes boot)
  and pull-based ADMIN `GET /admin/metrics`. Snapshots are cumulative
  since boot by design — and DURABLE since session 89:
  `MetricsPersistenceService` writes the full snapshot to the
  `metrics_snapshots` table (jsonb payload + capturedAt + the producing
  registry's bootStartedAt) every `METRICS_SNAPSHOT_INTERVAL_SEC` (default
  300, `0` disables, garbage→default never crash-boots) and prunes rows
  older than `METRICS_SNAPSHOT_RETENTION_SEC` (default 24h; `0` counts as
  garbage). The DELETE clause must reference the RAW quoted column
  (`"capturedAt" < :cutoff`), never the query alias — this TypeORM's
  DeleteQueryBuilder drops the alias from FROM, leaving `snap.capturedAt`
  a live "missing FROM-clause entry" error. `GET /admin/metrics` adds
  `durability` + `window` fields (strictly additive — the pre-existing
  snapshot shape never changed, so the admin TrafficPanel is untouched):
  the window is exact subtraction of the NEWEST SAME-BOOT row from the
  live totals; a row stamped by a previous boot yields `window=null`
  until the new process writes its first row (a restart can never inherit
  a false baseline), and store read failures degrade to
  `durability.error=true` with the route still 200 — a dead smoke detector
  must never 5xx like a fire. Session 98 added an explicit RESTAURANT
  dimension: a sample additionally lands in a per-restaurant sub-registry
  (same route-key space) ONLY when its MATCHED template is one of the
  restaurant-scoped controllers (`/api/restaurants/:id/...` or the
  `:restaurantId` menu variant — template-driven so a dish/order uuid can
  never be misread as a restaurant) and the url segment is a uuid
  (lowercased). Session 125 added an explicit SECOND channel for the
  order-centric surfaces (`POST /orders`, the payment ladder — intent,
  capture, the payments list — and AUTHORIZED receipt reads): their
  matched templates carry no restaurant param, so the SERVICE stamps the
  resolved row id through `attributeRequestRestaurant`
  (`common/metrics/restaurant-attribution.ts`, an AsyncLocalStorage hook
  on the request-id context; the metrics middleware captures the context
  reference at entry and folds `template ?? stamped` at finish). A
  template match ALWAYS wins (attribution can only cover routes the
  template never resolves, never override one it does); authorization
  denials and foreign-order 404s stamp NOTHING — the no-existence-oracle
  doctrine extends into the owner's own traffic view — and the channel
  never invents an extra DB read for telemetry. Explicit service-side
  opt-in, never a url heuristic. Buckets are MINTED by 2xx only (session 103 tightened the
  original 2xx/3xx rule: a 304 proves a browser cache, not this boot
  serving the page) — random-uuid probes
  404 and never grow the key space — while 3xx/4xx/5xx may top up an existing
  bucket; past the 250-bucket cap new buckets are REFUSED, never folded
  into a shared `other` (one owner must never be handed another's
  traffic). The metrics read `GET /api/restaurants/:id/metrics` is EXEMPT
  from attribution — polling never inflates its own numbers — and its
  payload is built exclusively from the requested bucket. Session 116
  closed the dimension's last live-only gap: `persistNow` now writes the
  FULL restaurant map into the same `metrics_snapshots.payload`
  (`payload.restaurants` keyed by lowercased id, one capture instant for
  both dimensions), and the OWNER route adds exactly one key — `durability`
  — whose `window` (nested, because the top-level `window` key is the
  session-98 honesty-marker string) subtracts the newest same-boot row's
  ENTRY from the live bucket. The session-85 ADMIN-only rule now extends
  from global traffic to global durability METADATA: the scoped block has
  no `stored` row count. Baseline honesty ladder: previous-boot row ->
  window null until this boot's first row (no false inherited baseline);
  pre-session-116 row without the map -> `restaurantsPersisted=false`,
  window null, NEVER zero-clamped; row whose map lacks this entry -> the
  bucket provably minted after the capture, so the window rides an honest
  ZERO baseline anchored at the row instant (`mintedAfterBaseline=true`);
  operator-corrupted entries -> null. Store errors degrade the block with
  the route still 200 (a dead smoke detector never 5xxs like a fire).
  The web owner panel (`/dashboard/analytics`, session 99)
  consumes the route through the SHARED `TrafficPanel`, generalized to a
  structural `TrafficView` Pick — the component reads totals/routes/
  generatedAt/uptimeSec plus ONE presence-gated ADMIN-only field
  (`totals.cache`, session 138 — rendered ONLY when the key exists, which
  a restaurant snapshot never does), so a global field cannot ride onto
  the OWNER rung through it even by accident, and the panel chunk stays
  code-split behind the `traffic != null` render gate (session 90 rule).
  The cache dimension itself (session 138; fifth counter session 140,
  Phase 16 #2): `recordCache` tallies five
  CLOSED event classes — `hits` (200s served completely from the store),
  `stores` (captured 200 bodies), `evictions` (URL-cap drops),
  `revalidations` (cache-layer 304s, both the fresh zero-SQL arm and the
  stale unchanged-bytes arm; an Express-native freshness 304 before any
  store entry is NOT counted) and `eligible` (whitelisted anonymous GETs
  whose HANDLER ran — the misses the store could have served, counted once
  at the capture-branch entry whatever the handler finally answered). The
  honest served-from-cache RATE the ADMIN strip derives is
  hits/(hits+eligible): of the requests needing a full body delivery (or
  a re-learn), how many the store served. Fresh-store 304s sit OUTSIDE the
  ratio on purpose — they delivered no body — and the stale 304 arm is
  already inside `eligible`; `stores <= eligible` holds by construction.
  The tally rides GLOBAL totals only, the third time the
  `throttled`/`mail` shape rule applies. One producer per class (the
  middleware branches own hits/stores/revalidations/eligible, the store's
  `onEvict` owns evictions), so totals can never double-count; a disabled feature
  (TTL=0) records nothing, surfacing as honest zeros. The ADMIN route
  serves it verbatim and the periodic fold line inherits it with zero
  extra wiring.
  On top of the snapshots sits the DI-free alert engine
  `ops/alerts.ts` (session 86): eleven rules — `error_budget` (5xx rate vs
  the 99.5% availability SLO, gated by a minimum sample), `p95_latency`
  (histogram estimate vs ceiling), `route_key_overflow` (cardinality-cap
  folding, a warning), `snapshot_stale` (session 109: fires while the
  session-89 durability writer is enabled but the newest
  `metrics_snapshots` row is older than `ALERT_SNAPSHOT_STALE_AFTER_SEC`,
  default 2x the snapshot interval — a silently dead writer zeroes the
  error budget's memory while every live number keeps looking healthy;
  zero rows grace from API uptime, an UNREADABLE store reports honestly
  as unreadable, and a DISABLED writer is EXEMPT by design; warning
  severity — telemetry degrades, users don't) and `rate_limit_pressure`
  (session 123: guard-throttled 429 share of the sample STRICTLY above
  `ALERT_RATE_LIMIT_PCT_MAX` (default 5) over the SAME `ALERT_MIN_REQUESTS`
  floor — 429s hide inside the 4xx class, so without this a store silently
  shedding customers looked healthy between the limiter headers and the
  complaint; warning severity on purpose: the 429 itself means the limiter
  WORKED, sustained pressure means customers are being turned away) and
  `restock_repair_backlog` (session 129: cancelled orders carrying a
  non-empty `stockDecrements` snapshot with `stockRestockedAt` still NULL
  past the repair grace — the exact session-73 orphan predicate, counted
  over the WHOLE table (no batch cap: a backlog larger than
  RESTOCK_REPAIR_BATCH must still alert) — fire STRICTLY above
  `ALERT_RESTOCK_BACKLOG_MAX`, default 0 = any backlog alerts; warning
  severity: reserved stock stays locked but nothing user-facing has
  failed. NOTE the shipped cadence interaction: the repair timer runs
  every 30min vs a 10min grace, so after a crash this warning can legitimately
  ride for up to ~20min until the next drain; raise the ceiling or shorten
  the timer to tune that) and `email_delivery_failure` (session 134: email
  transport failures as a share of ATTEMPTED sends over `totals.mail` — the
  fully SNAPSHOT-DERIVED rule: no DB observation, so the ADMIN pull, the
  synchronous fold line and the scan all evaluate it identically. Fires
  STRICTLY above `ALERT_EMAIL_FAILURE_PCT_MAX` (default 50: a dead relay
  fails ~100%, scattered single failures under half stay quiet) once at
  least `ALERT_EMAIL_MIN_ATTEMPTS` sends were attempted (default 5 — order
  mail is sparse, a lone bounce is noise; same small-sample veto as
  `ALERT_MIN_REQUESTS`). ERROR severity: unlike the warning class a lit
  rule here means receipts and status notices are NOT reaching customers) and
  `cache_saturation` (session 139: cumulative since-boot public-read HTTP-cache
  store evictions past `ALERT_CACHE_EVICTIONS_MAX` — also fully SNAPSHOT-DERIVED
  on `totals.cache` (session 138), so the pull, the fold line and the scan
  evaluate it identically. Evictions are PURE overflow: the first
  MAX_HTTP_CACHE_ENTRIES distinct URLs fill the store with ZERO evictions, so a
  LIT rule (default ceiling 500 = a full store capacity of spill) means a
  pinned working set — every overflow silently re-runs the handler and the
  zero-SQL promise degrades. Fires STRICTLY above; 0 is legal ("any eviction
  alerts"); an absent totals.cache reports an honest not-evaluated. WARNING
  severity like route_key_overflow: correctness never breaks, latency and SQL
  load do) and `integrity_findings` (session 164: the shared session-163
  cross-table audit rides the live verdict through a caller-supplied
  `IntegrityFindingsObserver.input()` — the rules 4/6 DB-observation doctrine
  a third time, and literally the SAME `runIntegrityAudit` the nightly cron
  runs, so alert and cron numbers cannot drift. TWO firing classes on one
  rule id: readable totalViolations STRICTLY above `ALERT_INTEGRITY_MAX`
  (default 0 = any predicate-proven corruption; whole-rows floor-0 policy)
  fires ERROR, and the scanner's broken-probe VETO fires WARNING even at
  zero readable violations — a broken detector never reads clean, and no
  ceiling silences that class. An UNREADABLE whole scan and the synchronous
  fold line report honest not-evaluated. Rides the ADMIN pull, every
  `alert_verdicts` tick row and the alert-scan exit-1 class with zero
  script changes) and `pending_backlog` (Phase 26 session 202: the
  stale-sweep cancels abandoned `pending` orders SILENTLY at
  `STALE_ORDER_MINUTES`, so an intake jam first surfaces as cancelled-order
  complaints — after the machine gave up. The rule counts pending orders
  older than `ALERT_PENDING_AGE_MINUTES` (default 20, deliberately BELOW the
  45min sweep horizon so the page lands while the orders are still rescuable)
  and fires STRICTLY above `ALERT_PENDING_BACKLOG_MAX` (default 3 — the
  walk-away trickle is noise, a cluster is a jam). THE PAIR IS BOOT-CHECKED
  (Phase 27 #2): the resolved floor must stay STRICTLY BELOW the resolved
  `STALE_ORDER_MINUTES` — at/above it the sweep cancels the counted orders
  before the rule can act, degrading the early warning into a post-mortem —
  so `PendingBacklogObserver.onApplicationBootstrap` compares BOTH resolved
  values through the very parsers each consumer uses (garbage folds to
  defaults before the compare; the equality case counts as inverted) and
  logs EXACTLY ONE startup WARN naming both numbers, never on a healthy
  pair. A fix is an env change + restart, not a hot reload.) The count runs
  `countStalePending`, the alert twin of the sweep's OWN candidate predicate,
  through a caller-supplied `PendingBacklogObserver.input()` (rules 4/6/9
  doctrine a fourth time; unreadable counts report honest not-evaluated).
  WARNING severity: nothing has failed yet — but every order the sweep then
  cancels is a customer the store could still have served) and
  `crawl_coverage` (Phase 39 #4: the sitemap walk clips its restaurant list
  at the mirrored `PAGE_LIMIT x MAX_PAGES` bound — above it the feed is
  BLIND to the tail and the only signal was the web-log SITEMAP_LIST_
  TRUNCATED CRITICAL at the next scan. The rule counts ALL restaurants —
  the SAME unfiltered predicate the admin overview embeds as
  `sitemap.totalRestaurants` (session 254), so panel, live verdict and
  persisted series cannot disagree — and fires STRICTLY above
  `ALERT_CRAWL_COVERAGE_MAX` (DEFAULT = the derived `SITEMAP_WALK_CEILING`,
  i.e. literally the truncation condition; tighten below it for early
  warning, 0 is a legal chain-proof ceiling, rows/floor-0 policy like the
  restock/cache/integrity knobs). Caller-supplied DB observation through
  `CrawlCoverageObserver.input()` (rules 4/6/9/10 doctrine a fifth time;
  unreadable counts report honest not-evaluated). WARNING severity like
  cache_saturation: discoverability degrades, users lose nothing.) — evaluated from
  env-resolved thresholds (`ALERT_5XX_RATE_PCT_MAX` / `ALERT_P95_MS_MAX` /
  `ALERT_RATE_LIMIT_PCT_MAX` /
  `ALERT_MIN_REQUESTS` / `ALERT_SNAPSHOT_STALE_AFTER_SEC` /
  `ALERT_RESTOCK_BACKLOG_MAX` / `ALERT_EMAIL_MIN_ATTEMPTS` /
  `ALERT_EMAIL_FAILURE_PCT_MAX` / `ALERT_CACHE_EVICTIONS_MAX` /
  `ALERT_INTEGRITY_MAX` / `ALERT_PENDING_AGE_MINUTES` /
  `ALERT_PENDING_BACKLOG_MAX` / `ALERT_CRAWL_COVERAGE_MAX`,
  read once at boot; garbage falls back, never crash-boots). ONE engine,
  three consumers that can never disagree: ADMIN pull route
  `GET /admin/alerts` (full report; the staleness rule reads
  `MetricsPersistenceService.freshnessInput()` and the backlog rule reads
  `RestockBacklogObserver.input()` and — since session 164 — the
  `IntegrityFindingsObserver.input()` and — since Phase 26 — the
  `PendingBacklogObserver.input()` and — since Phase 39 #4 — the
  `CrawlCoverageObserver.input()` (same caller-supplied-observation
  doctrine, DI-free engine) there — the synchronous
  fold line has no DB handle and honestly reports ALL FIVE DB-observation
  rules as not-evaluated, never as a false ok — while the snapshot-derived
  `email_delivery_failure` (session 134) and `cache_saturation` (session 139)
  rules DO evaluate on the fold line), the compact `{status, firing}`
  verdict folded into every `request_metrics` line (push), and the
  scheduler poller
  `ops/alert-scan.sh` → `src/scripts/alert-scan.ts` whose exit codes split
  `0 healthy · 1 alerting · 2 scan broken` so a broken smoke detector never
  pages like a fire. systemd examples: `ops/systemd/foodorder-alert-scan.*`.
  The poller also merges HOST-level side-reads behind ONE contract (session
  153 `slow-statements.mjs` -> `slow_statements`, session 158
  `disk-usage.mjs` -> `disk_usage`, session 178
  `GET /admin/metrics/trend` -> `p95_trend`, docs/LOGGING.md): run AFTER the
  HTTP verdict, an ALERTING report adds the rule name to `firingRules` and
  forces exit 1 on top of an otherwise-healthy poll, an UNAVAILABLE read
  (off-host log, no measurable path, unparseable report, throwing probe)
  rides the stdout JSON field and NEVER changes the exit code — a silent
  detector must be spotted, not felt; all are opt-out knobs
  (`ALERT_SCAN_SLOW_STATEMENTS`/`ALERT_SCAN_DISK_USAGE`/`ALERT_SCAN_P95_TREND`
  = off/0/false/no).
  Since session 112 verdicts are a PERSISTED time series:
  `AlertVerdictsService` reuses that same tick and appends one
  `alert_verdicts` row per metrics-snapshot tick (migration 29th — status
  CHECK + jsonb type CHECKs + capturedAt index; the SAME
  `METRICS_SNAPSHOT_INTERVAL_SEC`/`_RETENTION_SEC` knobs, so ONE durability
  switch governs both series and there is no half-on state), storing the
  engine's FULL report verbatim so history answers "since when and against
  which observed numbers", not just "is it firing". Reads NEVER write
  (session 98's observer-exemption: polling cannot grow the series). ADMIN
  `GET /admin/alerts/history` serves the windowed rows oldest-first plus a
  streak — `persistedTrailingAlerting` walks back from the newest row to
  the first ok (`trailingCapped` = the run hit the limit and is a LOWER
  BOUND), and `streak.alerting` counts this read's LIVE verdict on top
  (trailing + 1 while alerting, 0 once ok). The alert-scan escalation gate
  consumes that last field: an alerting poll also fetches history (ONLY on
  alerting), and
  `ALERT_SCAN_ESCALATE_AFTER` (default 3) bumps the page note — an
  ESCALATION stderr line + `escalated`/`streakAlerting` in the stdout JSON
  — while the 0/1/2 exit-code class NEVER changes; a broken history read
  leaves escalation honestly UNKNOWN, a fire never reads as healthy.
  Session 178 (persisted p95 trends) applies the streak doctrine to the
  LATENCY WINDOWS themselves: the engine's `p95_latency` rule reads only
  the LIVE cumulative histogram, so a restart silently zeroes its memory.
  `MetricsPersistenceService.p95TrendView()` subtracts ADJACENT same-boot
  `metrics_snapshots` rows through the SAME `computeWindowDelta` engine
  (per-route delta histograms now carry their own `p95Ms` estimate) and
  ADMIN `GET /admin/metrics/trend` serves the oldest-first window series +
  `chronic` (trailing TWO consecutive windows strictly above the server's
  resolved ALERT_P95_MS_MAX). The alert-scan side-read consumes it with
  the slow/disk contract: a chronic verdict merges `p95_trend` into
  firingRules, escalates ok -> alerting (exit 1) and appends a "P95 TREND"
  stderr note; an unavailable read (store error, durability disabled,
  HTTP/shape failure, throw) rides `p95Trend` in the stdout JSON and NEVER
  changes the class; `ALERT_SCAN_P95_TREND` = off/0/false/no opts out.
  Because that read runs on BOTH branches, a healthy poll is THREE
  requests since 178 (login, alerts, trend) — the engine rule itself is
  UNCHANGED, so the fold line and every existing verdict pin stand.
- **Public browse reads are ETag-cached** (session 103, Phase 9): a DI-free
  `common/http-cache/` middleware registered LAST in the chain (after
  metrics and pino-http both hook their `finish` listeners, so a served
  hit keeps its metrics sample AND access line) answers
  `GET /api/restaurants`, `GET /api/restaurants/:id` and `GET /api/search`
  from an in-process store keyed on the FULL request URL — strong sha256
  ETag over the exact bytes, `Cache-Control: public, max-age=N` and
  `Vary: Authorization`. The whitelist is EXPLICIT (a strict path matcher,
  sub-paths/non-uuid segments/bearer requests/HEAD/POST are fully
  transparent); a fresh hit is served WITHOUT routing, so a matching
  `If-None-Match` inside `HTTP_CACHE_TTL_SEC` (default 15, `0` off,
  garbage→default) answers 304 with provably ZERO SQL (live-smoke
  query-logger windows). Because routing was skipped, the middleware
  stamps the whitelisted route PATH template onto `req.route` before
  ending the response — finish-time attribution then composes the SAME
  `METHOD /api/.../:id` key as a matched request would (session-98
  template rule: explicit attribution from the whitelist, never a url
  heuristic). After the TTL the handler re-runs: identical bytes still
  answer 304 (no transfer) but the read genuinely happens — no cheap
  server-side versioning exists and the docs do not pretend otherwise.
  The store is capped (500 entries, evict-oldest). Known, accepted
  staleness: `isOpenNow` on a cached read can lag the clock by ≤ TTL.
  `e2e/playwright.config.ts` boots the API with `HTTP_CACHE_TTL_SEC=0` —
  the suite's write-then-assert flows and seed-absolute counts must never
  read a cached copy.
  DECISION (Phase 13, session 126 — recorded explicitly per the roadmap):
  `GET /api/search` STAYS in the whitelist. Query-parameter fan-out is
  real but bounded: the store keys on the FULL request URL, so every
  distinct `?q=` is its own entry (a repeated query within the TTL is the
  zero-SQL 304/200 path; a unique query costs exactly its own capture),
  and the shared 500-entry evict-oldest cap converts a unique-query flood
  into honest re-reads, never unbounded memory or stale-serving —
  live-proven with exact arithmetic (newest-flood replay 0 statements;
  the evicted oldest re-reads; `GET /api/search` metrics row closes
  2xx+3xx at the request total). Both k6 browse rotations now ride a
  `/search?q=nasi&limit=10` leg so the whole whitelist is measured, not
  just list/detail; `ops/load-test.contract.test.mjs` pins every replay
  shape against the `cacheTargetOf` template set.
- **Private reads get STORE-FREE ETag revalidation** (session 152,
  Phase 18 #2; owner portal pair added session 157, Phase 19 #2):
  `GET /api/users/me/favorites`, `GET /api/reviews/my`, and the owner
  pair `GET /api/restaurants/:id/orders` + `GET /api/restaurants/:id/
  orders/analytics` (the analytics route NESTS under the inbox controller
  prefix — the roadmap's `/restaurants/:id/analytics` shorthand does not
  exist) with a bearer ride a THIRD arm of the same cache middleware —
  `privateCacheTargetOf` is an explicit four-template whitelist mirroring
  the session-103 rule (never a url heuristic); the owner pair is
  additionally UUID-gated on `:id` so junk segments (which reach the
  ParseUUIDPipe 400) and the non-uuid `/restaurants/mine` never arm.
  NOTHING is ever stored: the validator is sha256 of THIS request's
  freshly computed bytes, so the arm is invalidation-free BY CONSTRUCTION
  — a write can never serve a stale inbox or hearts list (session 157
  DECISION: the roadmap floated a per-identity STORE with write-through
  invalidation on the order-event bus; rejected — one missed bus event
  would serve stale OWNER money truth, while live-bytes hashing makes the
  stale-304 class structurally impossible with zero wiring), one
  identity's bytes can never be keyed against another (the URL-keyed
  store stays bearer-free), and a replay whose tag mismatches simply
  ships 200 with the fresh body. Headers on a JSON 200: strong `ETag` +
  `Cache-Control: private, no-cache` + `Vary:
  Authorization`; the two verdict headers are set PREEMPTIVELY before
  routing, which also pins Express's own freshness layer OFF (`no-cache`
  in the response makes `req.fresh` false — the session-103 weak-304
  race cannot answer above this wrapper). The handler ALWAYS runs: this
  arm collapses BODY BYTES, not SQL (the live query logger counted the
  statements inside a 304 window) — no server-side version table exists
  and the docs do not pretend otherwise. The arm matches GETS ONLY and
  EXACT tails — the SSE sibling `GET /api/restaurants/:id/orders/stream`
  stays OUT (body-capturing a never-ending event stream would hang it;
  Nest's own SSE default header starts with the same `private, no-cache`
  PREFIX, so arm-presence checks must compare the EXACT arm value, never
  a substring). `revalidations` is THREE
  arms (fresh-store, stale, private); the private arm never tallies
  `eligible`, so the public served-from-cache ratio stays pure. Every
  other bearer'd route stays byte-transparent exactly as before; other
  authenticated reads (addresses, notification-settings, export,
  orders/my, the driver inbox) are deliberate non-targets until audited. The gzip layer
  does NOT cover these routes (its scope is `cacheTargetOf` only — a
  documented, accepted boundary: private lists are small and identity-
  specific). `HTTP_CACHE_TTL_SEC=0` turns BOTH arms off — which is why
  the e2e boot (TTL=0) never sees private-arm headers, and
  `ops/load-test-private-replay.js` measures the collapse under the
  shipped default (contract-pinned against this whitelist in
  `ops/load-test.contract.test.mjs` — the pin parses the function's
  `return { routePath: ... }` literals so code strings inside the
  matcher can never drift into the template set).
- **Browse gzip layer (`common/http-cache/browse-compression.ts`)** —
  registered BEFORE the cache middleware (the order IS the contract): it
  patches `res.end` first, so the bytes the cache serves straight from
  its store flow through the SAME wrapper as captured handler responses.
  Scope is the identical `cacheTargetOf` whitelist, GET-only,
  `application/json` 2xx-only, buffered body >=
  `HTTP_COMPRESS_MIN_BYTES` (default 1024, `0` off, garbage→default).
  The store keeps UNCOMPRESSED bytes and the strong ETag remains the
  sha256 of the DECODED payload — identical across the gzip and identity
  variants (a strong validator promises semantic equality; a lossless
  encoding preserves exactly that) and revalidation stays encoding-blind.
  `Vary` gains `Accept-Encoding` ONLY on actually-encoded responses; 304s
  and sub-threshold/4xx/bearers keep the cache's `Vary: Authorization`
  byte-pinned; bearer'd responses DO get encoded (encoding is orthogonal
  to the cache's bearer opt-out). Identity clients (no `Accept-Encoding:
  gzip` — plain curl) never get their `res` patched at all. Hand-rolled
  over the `compression` package for exactly these interleaving rules
  plus byte-exact encoded `Content-Length`.
- **Rate limiting (in-house guard, no dependency)** — sliding-window log per
  client IP over an in-memory store (`src/common/rate-limit/`). Opt-in per
  route via `@RateLimit('auth'|'orders')` + `RateLimitGuard` (guarded as the
  FIRST guard, so throttled requests never reach JWT/validation work): the
  whole `/auth` credential trio (`register`, `login`, `refresh`) shares one
  `auth` bucket (default 10/min), guest `POST /orders` and
  `POST /orders/:id/cancel` share `orders` (default 30/min); everything else
  is untouched. Every throttled response carries `X-RateLimit-Limit/
  Remaining/Reset`; blocks get `Retry-After` plus the standard error envelope
  `{code: "RATE_LIMITED", details: {bucket, retry_after_sec, window_sec,
  req_id}}` — the `req_id` matches the logged `X-Request-Id` (session 25
  hook-up) so a 429 is traceable. Blocked requests are *not* counted (retry
  storms can't extend a window). Identity is the socket IP by default;
  `RATE_LIMIT_TRUST_PROXY=1` switches to the first XFF hop — only safe behind
  a proxy that overwrites the header, otherwise spoofed XFF would mint free
  buckets. Limits/window per bucket are env-tunable
  (`RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_AUTH_WINDOW_SEC`,
  `RATE_LIMIT_ORDERS_MAX`, `RATE_LIMIT_ORDERS_WINDOW_SEC`). The store is
  process-local — correct for the current single API instance; multi-node
  deploys swap in a Redis-backed `RateLimitStore` behind the same interface
  (guard/decorators/response contract unchanged).

- **Payout economics are admin-exclusive and private (session 156).**
  `restaurants.commissionBps` is a `select:false` column: no default read —
  public detail, lists, owner profile PATCH responses — ever carries it (the
  live smoke pins the key's ABSENCE on GET /restaurants/:id). Minting ledger
  rows (`POST /restaurants/:id/payouts/close`) and setting the rate
  (`PATCH /restaurants/:id/payouts/commission`) are `@Roles(UserRole.ADMIN)`
  routes, deliberately kept OUT of the owner-editable profile PATCH so an
  owner can never zero their own commission. Owners READ only their own
  ledger through the session-98 getOwned ladder (404 no-oracle / 403 foreign /
  admin bypass). Each ledger row freezes its own money triangle at close
  time — a later rate change can never rewrite history, and the append-only
  shape (no update/delete route exists) keeps the ledger audit-grade.

## Deploy environment contract (build-time bake vs runtime)

Session 237 caught the class head-on: a `NEXT_PUBLIC_*` value that was PRESENT
in the build environment is inlined by `next build` into BOTH bundles, so a
runtime override of it is dead — an arm that "retargets" a baked value passes
vacuously or silently measures the old origin. Consolidated here (session 240)
from sessions 117/118/233/234/237; the mechanism rows were re-verified
end-to-end on this tree (Next 15.5.28) with a marker-value build whose baked
literals landed in the shared client chunk and the `robots.txt`/`sitemap.xml`
route files while every `process.env.NEXT_PUBLIC_*` read vanished from
`.next/static` AND `.next/server`.

**The two moments.** `next build` textually substitutes every `NEXT_PUBLIC_*`
key that EXISTS in the build env (shell, `.env.local`, Docker build ARG) —
both server and client outputs carry the literal and no env read survives;
keys ABSENT at build keep their live `process.env.X || fallback` form in the
server code (so a boot-time env line moves SSR), while the browser still
sees only the source-code fallback (client env never travels). Keys without
the `NEXT_PUBLIC_` prefix are plain server runtime config — they cannot reach
the client at any moment (`SITEMAP_TTL_SEC` measured 0 hits in `.next/static`,
1 in `.next/server`). The API has no build-time notion at all: `nest build`
reads no env; every key in `apps/api/src/config/env.validation.ts` (plus
`DATABASE_URL`/`JWT_SECRET`) is a fail-fast BOOT read, changed by restart,
never rebuild.

| Key | Readers (moment) | If set at BUILD | If absent at build (CI/e2e shape) |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `apps/web/lib/api.ts` module const — rides the SHARED client chunk, so the baked value ships in every browser bundle | Baked both sides; boot override DEAD | SSR follows boot env; browser lands on the `http://localhost:4000/api` source fallback |
| `NEXT_PUBLIC_SITE_URL` | `lib/site.ts` `siteUrl()`/`absoluteSiteUrl()` only — robots `Host:`/`Sitemap:`, every `<loc>`, canonical/og:url (server components + metadata routes; zero client readers) | Baked into the metadata-route chunks; boot override DEAD | Per-request live reads; since session 234 both metadata routes are `force-dynamic`, so robots and sitemap re-derive in LOCKSTEP at whichever value the code sees — split-brain impossible, one boot line moves both |
| `SITEMAP_TTL_SEC` | `app/sitemap.ts` at module load (server process) | — not a `NEXT_PUBLIC_` name; build presence is irrelevant | boot value wins per process; garbage/blank -> 600 s, `0` = always-live |

**Deployment shapes.**
- **docker-compose**: the web image's `NEXT_PUBLIC_API_URL` is a BUILD ARG
  (`apps/web/Dockerfile`; the runner stage does not re-export it) — changing
  the API origin means IMAGE REBUILD, not env edit; `SITEMAP_TTL_SEC` is an
  honest runtime passthrough (annotated as such in the compose file). The
  root `.env.example` lists both `NEXT_PUBLIC_*` keys as build-time docs.
- **CI**: builds with NEITHER `NEXT_PUBLIC_*` key — mechanically pinned by
  `e2e/site-origin.test.mjs` (the key must appear in neither
  `.github/workflows/ci.yml` nor `e2e/playwright.config.ts`), so every CI/
  e2e surface rides the `http://localhost:3000` `siteUrl()` fallback and the
  SEO pins are fallback literals BY CONTRACT, not test-env leakage (233).
- **Dev host**: untracked `apps/web/.env.local` DOES set `NEXT_PUBLIC_API_URL`,
  so local builds bake a value CI never sees — the exact reason the
  bundle-budget table carries CI-measured sums only and local A/B must be
  in-path (session 117: +39 B on precisely the URL-embedding routes).
- **Smoke doctrine**: any leg that must retarget a `NEXT_PUBLIC_*` value at
  BOOT requires a CI-clean build first (move `.env.local` aside at build,
  THEN set the boot env); over a baked build the override is dead and the
  leg proves nothing. The cheap runtime probe needs NO rebuild: boot
  `next start` with an env prefix over a CI-clean build and curl the
  surfaces (session 233 recipe).

## Auth (Phase 1)

- **Access token**: JWT signed with `JWT_SECRET`, TTL `JWT_ACCESS_TTL` (default
  `30m`), claims `{sub, email, role, name, typ: 'access'}`. `JwtAuthGuard`
  rejects anything whose `typ` is not `access`, so a refresh token (or a token
  from the pre-Phase-1 `7d` era) can never unlock an API route.
- **Refresh token**: *not* a JWT — 256-bit opaque random string
  (`crypto.randomBytes(32)`, base64url). Only its SHA-256 hex digest is stored,
  in `refresh_tokens(id, tokenHash UNIQUE, userId, expiresAt, revokedAt,
  createdAt)` with `userId` FK `ON DELETE CASCADE`. Revocation is exact rather
  than "wait for expiry", and a leaked table dump is not a session store.
- **Rotation + reuse detection**: `POST /api/auth/refresh` revokes the presented
  row and issues a new pair (one token is usable exactly once). Presenting an
  already-revoked token means it was copied, so *every* session of that user is
  revoked and the request 401s.
- **Logout** (`POST /api/auth/logout`, requires a valid access token) revokes
  one session (`refresh_token`), or all of the caller's sessions (`all: true`
  or an empty body). Scoped by `userId`, so one caller cannot revoke another's
  session; idempotent. Already-issued access tokens still live out their
  `JWT_ACCESS_TTL` — that is why it is minutes.
- **`GET /api/auth/me` reads the database**, not the cached claims, so profile
  edits appear immediately and a deleted account stops answering.
- **`PATCH /api/users/me`** self-service profile: allowlist of
  `name`/`phone`/`address` in `UpdateProfileDto`; `email` (identity), `role`
  (authorization) and password are *not* self-writable — email change needs a
  verification flow, role change is admin-only, and a password change must
  verify the old one. Empty patch → 400 (never a silent no-op "success").
- **Favorites (`/api/users/me/favorites`, Bearer)** — hearts on dishes in the
  `user_favorites` table (unique `(userId, menuItemId)`, both FKs cascade, so
  deleting a user or a dish never leaves dangling hearts). Add is deliberately
  idempotent: an existing heart answers 200 `{created:false}` (the unique
  index plus a 23505 catch covers the concurrent double-click race), and
  un-heart likewise answers `{removed:false}` for unknown pairs — the web
  heart button can fire optimistically and refetch on mismatch. Rows are
  always scoped to the JWT subject; there is no `:userId` route to leak.
- **Web favorites client** (`apps/web/lib/favorites.tsx`): one app-wide
  `FavoritesProvider` fetches the set once per signed-in user; menus and the
  `/favorites` page share it, toggles are optimistic with rollback + resync on
  failure, and a load-sequence guard drops stale responses after a user
  switch/logout. Guests clicking a heart are routed to `/login?next=` (the
  existing back-pointer flow), and SSR/first paint always render the neutral
  heart so hydration matches.
- **Reviews (`/api/reviews`, Bearer + public feed)** — customers rate their own
  COMPLETED orders in `reviews` (unique `orderId`: one review per order, the
  DB enforces it — duplicate POST answers 409 `CONFLICT`; unknown and
  foreign orders are both 404, no existence leak; other statuses 400). The
  author is the JWT subject and `restaurantId` is copied from the order — the
  whitelist strips anything else the body tries to inject. `PATCH`/`DELETE`
  are author-only (404 otherwise; empty PATCH → 400, DELETE is idempotent).
  **Server-side rating**: every review write recomputes
  `restaurants.rating = AVG(rating)` (2 decimals; platform default 4.5 when no
  reviews remain) plus `ratingCount` — the seed value a restaurant ships with
  is what it shows *until* its first review lands. Public list
  `GET /restaurants/:id/reviews` (page envelope + rating summary).
  **Owner replies**: ONE public reply thread lives ON the review row
  (`reviews.reply` + `repliedAt`, CHECK-paired, varchar 2000) — no child
  table until conversational depth exists. `PATCH /reviews/:id/reply`
  sets/replaces (second write REPLACES — no history) and
  `DELETE /reviews/:id/reply` clears (idempotent, no write when already
  empty); access is the `getOwned` ladder on the review's restaurant
  (owner or ADMIN — authorship does NOT grant it, the review AUTHOR as a
  plain customer gets 403; unknown/malformed 404). A reply NEVER recomputes
  the rating (reply contracts carry no `restaurant` aggregate at all), and
  owner reply text is NOT part of the customer GDPR export allowlist.
- **Web review UI**: `RateOrderCard` on `/orders/[id]` (completed orders only)
  — sign-in prompt for guests (?next= back-pointer), existing-review panel
  (matched via `GET /reviews/my`), star picker + capped comment, and a 409
  absorbed as "resync and show the stored review" for double tabs/retries.
  Restaurant pages render the recomputed badge (`★ 4.3 · 3 reviews`) plus a
  server-fetched "Recent reviews" section; `Stars.tsx` is display-only and
  SSR-safe. Review edit/delete exist on the API but have no UI yet.
  **Owner composer** (session 102): `/dashboard/reviews` (owner/ADMIN gate)
  lists the selected restaurant's reviews via the PUBLIC feed — the owner
  page reads exactly what the storefront renders — and `ReviewReplyComposer`
  wraps the PATCH/DELETE reply pair per row. The read needs no bearer; only
  the write does, and the `getOwned` ladder stays the real gate.
- **Promo codes (`/api/promos` + order-create hook)** — `promo_codes` rows are
  platform-managed: ADMIN-only CRUD at `/api/admin/promos` (list with live
  `usageCount`, create, PATCH where an omitted field keeps its value and an
  explicit `null` CLEARS expiry/caps) plus the read-only redemption ledger at
  `GET /admin/promos/:id/usages` — no owner access, owners must not mint or
  widen their own discounts. Definition: `percent` (1..100 of subtotal,
  optional `maxDiscountCents` cap) or `fixed` cents-off, gated by
  `minSubtotalCents` (checked against the PRE-discount subtotal, so a promo
  can't bypass a restaurant minimum either — that check still runs first) and
  optionally scoped to one restaurant (`restaurantId` null = platform-wide);
  `isActive=false` is the kill switch; `startsAt`/`expiresAt` form the
  redemption window (start INCLUSIVE, end EXCLUSIVE — equality with
  `expiresAt` rejects); `maxTotalUsages`/`maxPerUser` are redemption caps
  counted on the append-only `promo_usages` ledger (one row per consumed
  discount, unique per order, integer-cents snapshot; `userId` null = guest
  or GDPR-erased account — guests consume the total cap but are never
  per-user capped, since there is no provable identity to cap).
  `PromosService.evaluate` is the single decision point, called by
  `OrdersService.create` with the SERVER-computed subtotal plus the caller
  identity — the client's numbers are never consulted; a rejected code 400s
  the whole order. An applied code appends the ledger row AFTER the order is
  saved (FK needs the id); the count→insert window for simultaneous
  "last redemption" orders stays open until the order-create transaction
  lands. The applied code + `discountCents` are denormalized onto
  the order (text snapshot, not FK — receipts survive promo deletion). The
  discount is clamped to the subtotal: delivery fees are never discounted.
  `POST /promos/validate` is a soft-200 preview for the checkout UI (valid
  payloads add `startsAt`/`expiresAt`/`remainingUsages`; a bearer token
  additionally applies the per-user cap check). Seed ships demo codes for
  every gate (WELCOME10 per-user-capped + WARUNGHEMAT expiring + expired
  EXPIRED25 + not-yet-started NEXTWEEK5 + cap-1 FLASH3OFF) and writes a
  ledger row for every promo-coded seed order. Web: promo input in the
  checkout summary (apply/Enter, stale-cart reset, inline reason), discount
  line on the receipt `/orders/[id]`.
- **Delivery address book (`/api/users/me/addresses`, Bearer + checkout
  picker)** — `delivery_addresses` rows (label/recipientName/phone/address +
  `isDefault`), user FK cascade, indexed by `userId`, capped at 10 rows (400).
  The service maintains **exactly one default while the book is non-empty**:
  the first row is forced default, `POST /:id/default` promotes (clearing the
  previous one), and deleting the default promotes the oldest survivor
  (`promotedDefaultId` reports the handover). PATCH edits text fields only —
  the flag never moves through PATCH (whitelist strips it), keeping the
  invariant in one obvious place. Unknown and foreign ids are one
  indistinguishable 404; DELETE is idempotent `{removed}` like un-hearting.
  **Order integration:** `POST /orders` accepts optional `deliveryAddressId`;
  the server resolves it against the JWT subject (guest sender → 400,
  foreign → 404) and copies its OWN recipient/phone/address text onto the
  order — the client echo is ignored, and the order keeps a TEXT snapshot (not
  an FK), so later book edits never rewrite where past food went. Without an
  address id the three contact fields stay required; `OrdersService` enforces
  that either/or with a message listing what is missing. Web: `/addresses`
  management page (add/edit/delete/make-default, client-side bounds mirror
  the DTO) and a radio picker on `/checkout` that pre-selects the default,
  prefills the form, and drops back to "manual" the moment a field is typed —
  honest about what the server will actually use.
- **Payment abstraction (`/api/payments`, Bearer)** — Phase 5 core: one
  `PaymentGateway` interface (`createIntent` + `capture`, integer cents in,
  provider refs out) hides whichever adapter is mounted. `PAYMENT_PROVIDER`
  picks it at BOOT via a DI factory that fails fast on an unknown id — today
  the only adapter is `MockPaymentGateway` (deterministic `mock_pi_<paymentId>`
  refs, no network, `MOCK_PAY_GATEWAY_MODE=fail` forces declines so the
  failed-payment path is live-exercisable). Adding Stripe/Xendit = implement
  the interface + add the class to `GATEWAY_ADAPTER_CLASSES` — the ONE
  registration line (`payments.module.ts`, Phase 24 seam); the DI factory
  selects from the assembled `PAYMENT_GATEWAY_ADAPTERS` registry and never
  names an adapter. Adapter ids are the registry keys, so the wiring asserts
  uniqueness at BOOT (`assertUniqueAdapterIds`, Phase 25 #2): a collision
  names both classes and fails the module instead of first-wins silently
  shadowing one adapter behind the other — regardless of which id
  `PAYMENT_PROVIDER` asked for. Every clean boot logs exactly ONE structured
  `payment_gateway_selected` line carrying the selected `provider` and the
  registered `adapters`, so ops can prove which gateway a deployment serves
  without a charge attempt. `payment-gateway-seam.spec.ts` executes exactly
  that change shape with a second test adapter so a real one lands as a new
  implementation, not a surgery. `PaymentsService` never
  touches provider code. **Amounts are never client input:** `POST /payments`
  takes an order id and snapshots `order.totalCents` (integer cents) onto the
  `payments` row; capture settles the SNAPSHOT. One row per ATTEMPT with a
  unique `providerRef` and its own audit trail (`provider`, `failureReason`,
  write-once `succeededAt`); pay() is idempotent while an attempt is pending
  (the live row replays — a second intent per order is impossible), a
  succeeded row 409s `ORDER_ALREADY_PAID`, a failed row is terminal and
  retrying means a NEW row. `POST /payments/:id/capture` resolves the state
  table: pending→gateway verdict, succeeded replays (200, gateway untouched),
  failed 409s. Orders gate: only pending/confirmed accept NEW intents;
  capture additionally refuses when the order has since been cancelled
  (409 `ORDER_CANCELLED`). Access: owner pays their order, ADMIN pays any,
  GUEST orders are payable by any authenticated payer (the receipt-link path
  — payer is recorded on the row); foreign owned orders 404 (no existence
  leak, same stance as cancel).
  **DECISION (Phase 15 #3 — capability tiers on the money ladder):** the
  magic-link `rt` token was extended from VIEW into a PAY rung for GUEST
  orders ONLY. The reasoning is a strict-narrower substitution: a guest
  order was already payable by ANY signed-in account, so admitting its
  72h order-bound HMAC email token is a strictly narrower grant than the
  rung it joins — and without it the guest checkout the app deliberately
  ships (session 76) left money states the customer could never settle
  without inventing an account at the worst moment. Orders OWNED by an
  account stay bearer-only for money: mailbox access must never become
  money access on an account, so a valid rt on an owned order answers the
  SAME canonical 404 as a stranger (read ≠ transact is the tier). Capture
  follows the same shape mirrored on the ROW: an rt settles only payments
  with `userId IS NULL` (what the rung itself created), never a
  signed-in payer's attempt. Anonymous without any presented `rt` keeps the
  untouched 401 `Missing bearer token` baseline (`PaymentAccessGuard`:
  bearer attempt = strict JwtAuthGuard semantics, never a silent downgrade;
  presence-only admission, verification lives in the service ladder beside
  the loaded row — never a SQL predicate). A future real-gateway adapter
  inherits this posture: the rung INITIATES the intent; card entry/customer
  authorization stays provider-side, so the tier question is settled at the
  API boundary, not per adapter. Rows persist BEFORE the intent call, so a
  gateway explosion is recorded as a FAILED row + surfaced as 502
  `PAYMENT_GATEWAY_ERROR`, never lost. `payments` bucket throttles pay+capture
  together (default 10/min/IP). **Refunds** (same bucket): the optional
  `PaymentRefundGateway` add-on (`refundIntent`) — probed via
  `supportsRefunds()`, never forced onto the core interface; the mock ships it
  with an INDEPENDENT `MOCK_REFUND_GATEWAY_MODE=fail` knob (a live server can
  pay+capture while refunds decline, exactly the refund-failure path).
  `POST /payments/:id/refund` is ADMIN-only (@Roles + service re-check):
  refunds accumulate on the SUCCEEDED row (`refundedCents`/`refundedAt`,
  CHECK-constrained 0..amountCents); partial keeps status `succeeded`, the
  exact full amount flips it to terminal `refunded` (which frees the order to
  be repaid as a NEW attempt and blocks capture with 409). Omitted amount =
  full remainder; overspecs 400; declines never touch the row; a compare-and-set
  on `refundedCents` makes two racing refunds impossible. Order status does
  NOT gate refunds (refunding a cancelled order's payment is the normal case).
  **Refund audit trail** (`payment_refunds`): every LANDED refund appends one
  row — provider refund ref (mock `mock_re_<paymentId>_<remaining>_<cents>`;
  the remainder-before component makes even two equal partials of one intent
  carry distinct refs), this refund's cents, the running `refundedAfterCents`,
  and the acting admin (id FK SET NULL + email snapshot from the JWT, so
  attribution outlives account deletion) — written in the SAME transaction as
  the CAS balance update it explains; declined/errored attempts leave no trace.
  The row's cumulative `refundedCents` stays the fast balance check;
  SUM(ledger.amountCents) must equal it. `GET /payments/:id/refunds`
  (ADMIN-only) reads one payment's trail chronologically.
  Order confirmation is gated on a succeeded payment by the
  `ORDER_CONFIRM_REQUIRES_PAYMENT` flag (Phase 5 order-machine gate),
  ENABLED BY DEFAULT since session 44: every path into `confirmed` — owner
  portal AND the ADMIN backdoor — answers 402 PAYMENT_REQUIRED until a
  `succeeded` payments row exists for that order (existence probe, never a
  status write from the payment side; `refunded` rows do not satisfy it).
  Only the explicit opt-out spellings 0/false/no/off take the gate out;
  unset/garbage keeps it ON (a typo'd opt-out must not silently disable a
  money-integrity gate). **Web pay UI is wired**
  (session 43): `components/PaymentPanel.tsx` + `components/PayButton.tsx`
  on the order receipt page — one click runs the two documented calls
  (intent → capture), the paid/fail/pending/refunded views derive purely
  from `GET /orders/:orderId/payments`, and checkout hands signed-in
  customers over with `?pay=1` (elevated pay card). Guests see a sign-in
  hint because every payment route is Bearer-gated; the client re-implements
  no money rule — all rejections (409 ORDER_ALREADY_PAID / NOT_PAYABLE /
  ORDER_CANCELLED, 429, 502) surface the API envelope verbatim.
- **No token revocation list for access tokens** — deliberate: short TTL +
  stateless verification. Re-add a deny-list only if TTL ever grows.
- **Web session client** (`apps/web/lib/auth.tsx`): the storefront keeps the
  pair in `localStorage` as `{access_token, refresh_token, expires_at, user}`
  under key `foodorder.auth.v1` and rehydrates on every page load, so sign-in
  survives reloads. `AuthProvider` refreshes proactively 60 s before access-token
  expiry (deduped via an in-flight promise; a network failure retries once after
  30 s), clears the session on the first terminal 401 (revoked/rotated/unknown —
  the API's reuse-detection sweep makes that the correct client response), and
  `logout()` revokes server-side best-effort before always clearing locally.
  Pages never touch the token directly — they call `login/register/logout` or
  `getAccessToken()`, which refreshes on demand; `/login` honors a same-origin
  `?next=` only (`//` and `/\` prefixes rejected).

## Data model (v0)

users(1)──(N)orders(1)──(N)order_items(N)──(1)menu_items(N)──(1)restaurants
users(1)──(N)restaurants  (restaurants.ownerId → users.id; nullable, FK ON DELETE SET NULL, indexed)
cities(1)──(N)restaurants  (restaurants.cityId → cities.id; nullable for legacy rows, FK ON DELETE SET NULL, indexed; restaurants.city is the read-friendly name snapshot)
restaurants(1)──(N)restaurant_hours  (weekly windows [opensAt, closesAt) per dayOfWeek 0..6, closesAt <= opensAt wraps past midnight; CHECK domains mirror the DTO (HH:MM 24h regex), UNIQUE (restaurantId, dayOfWeek), FK ON DELETE CASCADE; a missing weekday row = closed; restaurants.timeZone (varchar 64, IANA, null = server-local) is the interpretation zone; NO rows at all = the legacy manual isOpen column governs)
menu_items(1)──(N)menu_option_groups(1)──(N)menu_option_choices  (both FKs ON DELETE CASCADE + indexed on the child side; a group carries minChoices/maxChoices/position, a choice carries priceDeltaCents/position — money columns integer cents with CHECK bounds mirroring the DTO)
order_items(1)──(jsonb)optionSelections  (denormalized receipt array, NOT a relation: no FK, so option rows can be deleted without touching order history)
users(1)──(N)reviews(1)──(1)orders(1)──(1)restaurants  (reviews: unique orderId, all FKs ON DELETE CASCADE; restaurants.rating/ratingCount are recomputed server-side on every review write)
restaurants(1)──(N)promo_codes  (restaurantId nullable: null = platform-wide, FK ON DELETE CASCADE; code unique uppercase; startsAt/expiresAt redemption window (timestamptz, nullable), maxTotalUsages/maxPerUser integer caps nullable with CHECK >= 0; orders keep promoCode/discountCents text+int snapshots, no FK)
promo_codes(1)──(N)promo_usages  (append-only redemption ledger: one row per consumed discount — the caps are counted on this table, never a mutable counter; promoId FK ON DELETE CASCADE, orderId FK ON DELETE CASCADE + UNIQUE (an order redeems at most one code once), userId FK ON DELETE SET NULL (GDPR erasure keeps the total count alive), discountCents integer-cents snapshot CHECK >= 0; indexed (promoId) and (promoId, userId))
orders(1)──(N)payments  (payments.orderId FK ON DELETE CASCADE; payer payments.userId FK ON DELETE SET NULL — audit row survives user deletion; providerRef UNIQUE nullable (null only when intent creation itself failed); amountCents = server snapshot of orders.totalCents at intent time; status enum pending|succeeded|failed|refunded; refundedCents/refundedAt accumulate refunds on the same row, CHECK 0..amountCents; indexed (orderId, createdAt) for the per-order history list)
payments(1)──(N)payment_refunds  (refund audit ledger — one append-only row per LANDED refund, written in the same transaction as the payment-row CAS update; paymentId FK ON DELETE CASCADE, indexed (paymentId, createdAt) for the chronological read; providerRefundRef varchar(128) snapshot — nullable, deliberately NOT unique: a schema rule must never reject a refund the provider already executed; amountCents > 0 CHECK; refundedAfterCents running balance; actingAdminId FK SET NULL + actingAdminEmail JWT snapshot for attribution outliving the account)
restaurants(1)──(N)restaurant_payouts  (APPEND-ONLY payout ledger — one row per manually CLOSED accounting period [periodStart, periodEnd) over orders.completedAt; grossCents/commissionCents/netCents integer cents with the DB-CHECKed net == gross − commission triangle and commission frozen at close time from restaurants.commissionBps (integer basis points 0..3000 CHECK, DEFAULT 0, column `select:false` so it NEVER rides a default/public read); orderIds jsonb snapshot with CHECK orderCount == jsonb_array_length(orderIds); restaurantId FK ON DELETE CASCADE, closedById FK ON DELETE SET NULL (audit survives account erasure); UNIQUE (restaurantId, periodStart, periodEnd) + service-side OVERLAP refusal under a FOR UPDATE lock on the restaurant ⇒ no completed order can ever ride two payouts; zero-order windows close as honest empty rows; no update/delete path exists anywhere)

Roles: `customer` (default), `owner`, `admin`. Owner-only routes guarded by `JwtAuthGuard` + `RolesGuard` (`@Roles(UserRole.OWNER)`); ADMIN bypasses `@Roles`. Owners create/update only their own restaurants (`PATCH /restaurants/:id` returns 403 unless caller owns the row). `slug`/`rating`/`ownerId` are not owner-writable — slug auto-derived and de-duplicated (`-2`, `-3`…) at create.
Multi-city scope is registry-backed: public `GET /cities` returns active cities; owner restaurant create/update accepts a validated active `cityId` and atomically stores both the FK and display-name snapshot. `GET /restaurants?city=` matches the registry slug or name (case-insensitive), with a legacy text fallback only for rows whose `cityId` is null.
Dish ownership is **derived through the parent restaurant** (menu_items carries no owner column): owner menu routes `POST /restaurants/:id/menu`, `PATCH /menu/items/:id` (content only), `PATCH /menu/items/:id/availability`, `DELETE /menu/items/:id` all check `MenuService.assertCanManage`; platform restaurants (`ownerId null`) are admin-only. Route params that must be uuids are screened by `common/uuid.ts isUuid` → 404 instead of a raw Postgres 22P02 500.
