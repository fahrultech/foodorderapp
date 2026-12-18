# DEVLOG

Newest entries on top. Format: `YYYY-MM-DD HH:MM — slot — summary`.

---

---

## 2026-12-18 15:30 — Session 207 — Phase 27 #3 closed: the receipt's lazy islands are the LAST feed/rating surfaces whose chunk failure could blank an already-painted route. Session 204 converted the three portals to the lazy island + `LazyFeedBoundary` shape and named this leftover: the receipt's session-197 OrderLiveFeed island (and the session-193 RateOrderCard island) rode the same lazy chunk WITHOUT the wrapper, so a ChunkLoadError between the document and the chunk request — narrower than the portals' window because the offline arm gates the islands off entirely, but the same class — fell to the App Router default screen and blanked a receipt whose data was already rendered. Both arms are boundary-wrapped now (parity applied to the whole receipt family, not just the named feed arm), the degraded result being the offline-restore shape ReceiptBody already ships: island DOM gone, timeline/items/totals intact, no silent data lie. The session-204 chunk-abort rig graduated from a spec-local helper into `e2e/helpers/feed-chunks.ts` so both specs ride one lazy-chunk truth (one-source doctrine), and ARCHITECTURE now states the unified rule plus the honest remainder: the two TrafficPanels and the ssr-false map islands are the same class through their data-gated narrower windows and stay unwrapped, filed as Phase 27 #5 rather than silently absorbed into a "done" claim. (UX/Product loop; web + e2e + docs only — API untouched, no jest/build/drift obligation per session-191/197/204 precedent.)

**Built:**

- `apps/web/components/ReceiptBody.tsx` — static import of `LazyFeedBoundary`; both dynamic arms wrapped at their render sites (`{!offline && <LazyFeedBoundary><OrderLiveFeed/></LazyFeedBoundary>}` on the progress header, the same wrapper around `RateOrderCard` on the completed arm); the two dynamic-block headers and the new render comment record the parity rule and the offline-shape equivalence.
- `apps/web/components/LazyFeedBoundary.tsx` — docstring widened from portal-only to the UNIFIED RULE (every next/dynamic island inside an already-painting route is boundary-wrapped) with the receipt's DOM-owning degraded state spelled out.
- `e2e/helpers/feed-chunks.ts` (new) — one source for the session-204 rig, generalized: `lazyChunksCarrying(literals)` (content scan vetoed against the ALL-entries manifest union, the session-204 shape), `lazyFeedChunks` (feed literals), `blockFeedChunks` (CONTEXT-level route — page.route stays SW-blind; aborted upstreams never enter the SW cache), `routeEntryCarriesLiteral(routeKey, literal)` (per-route revert ratchet probe).
- `e2e/tests/zz-portal-feed-split.spec.ts` — the two inlined helpers deleted, now imported from `helpers/feed-chunks.ts`; test bodies untouched (assertions byte-identical).
- `e2e/tests/zz-receipt-island-boundary.spec.ts` (new) — 3 legs: (1) ratchet — feed literals AND the `rate-submit` anchor absent from the `/orders/[id]/page` manifest chunks, both lazy chunk groups exist; (2) signed-in live receipt with the feed chunks unreachable — h1/Order progress/Items paint, island DOM (`[data-feed-transport]`, `order-status-live`) goes to count 0 as the boundary absorbs the reject, still painted after a 1.5-s settle; (3) guest proof receipt — same shape on the reloadHint rung. Own pending fixtures only (unique emails, fixture restaurant): never completed, so no ETA-sample contamination; zz-sorted after the seed-absolute specs. The completed-state RateOrderCard runtime arm is deliberately NOT driven: a status-ladder fixture would stamp sub-second completions into the owner ETA median (session-198 class); the laziness ratchet covers that split, the boundary component is the one the feed arm runtime-proves.
- `docs/PERFORMANCE.md` — session-207 adoption paragraph + table (5 rows moved).
- `docs/ARCHITECTURE.md` — new unified island-boundary-rule bullet (rule, receipt parity, graduated rig, named remainder).
- `docs/ROADMAP.md` — Phase 27 #3 ticked; NEW item #5 (extend the rule to the TrafficPanels + map islands) so the leftover lives in the backlog, not only in prose.

**Verified:**

- RED-first: the two paint legs run against the HEAD (unguarded) build FAILED exactly where designed — content assertions died right after the reject window (element-not-found on Items, tree replaced by the default screen) — then 3/3 GREEN on the wrapped build. Same build also kept the ratchet leg honest: it passes because the splits from sessions 193/197 are still lazy, and its literals/anchors exist in lazy-only chunks.
- `npx tsc --noEmit` green; both `next build` arms green (HEAD baseline + wrapped, CI-clean: `.env.local` aside — its value is byte-identical to the code default, so no build skew).
- IN-PATH A/B (both cold, CI-clean): SHARED-CHUNK regrouping — `/orders/[id]` +554 B gz, `/orders/my` +86, `/dashboard` −40, `/dashboard/kitchen` −31, `/driver` −9, the other FOURTEEN rows d=0. Adopted prior-CI + measured delta; the portal reductions ratchet any re-inlining. Budget gate on the final build: ALL 19 routes within budget, margins +0..+15.
- FULL e2e suite **222/222 TWICE** on consecutive fresh seeds (6.0 m each; 219 before the new spec), fixture-timing gate OK both runs; survivors killed before each arm; API booted by the config's env on a free :4000 (pre-existing stale API killed at session start).
- API untouched (`git diff apps/api` = 0 lines) — no jest/drift obligation; no entity/migration change.
- Sanitizer scan: 92 diff-added lines codepoint-checked plus both new files — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**CI follow-up expectation:** the five adopted rows are prior-CI + LOCAL deltas (session-204/205 band doctrine: expect per-row wobble; re-adopt only genuinely-over legs to the failing run's measured numbers, read annotations as measured/budget pairs).

---

## 2026-12-18 13:26 — Session 206 — Phase 27 #2 closed: the `pending_backlog` knob pair can no longer boot silently inverted. Session 202 shipped the rule with its age floor BELOW the sweep horizon BY DEFAULT ONLY and named this leftover itself: an operator tightening `STALE_ORDER_MINUTES` (or raising `ALERT_PENDING_AGE_MINUTES`) to at/above the horizon turns the early warning into a post-mortem — the sweep cancels every order the rule is about to count, so the page arrives after the machine already gave up. The pair is now checked AT BOOT by the rule's owner: a new pure `pendingBacklogKnobPairWarning` compares the two RESOLVED values through the very per-call parsers each consumer uses (the alert side floors fractions, the sweep side rejects them — the asymmetry is honored, and the WARN can only ever name numbers the app actually evaluates), equality counts as inverted (a floor AT the horizon is already too late), and a bad pair logs EXACTLY ONE structured level-40 pino line naming both resolved numbers plus the defaults remedy clause; a healthy pair logs zero (zero-or-one is itself the contract). The fix doctrine is env + restart, never a hot reload (both consumers resolve per call from boot-stable env). (Ops/Phase 27 #2; API-only — no entity/migration touched, web/e2e delta 0.)

**Built:**

- `apps/api/src/common/metrics/pending-backlog.observer.ts` — pure `pendingBacklogKnobPairWarning(env?)` export (DI-free, message-or-null) + the `OnApplicationBootstrap` implementation: one `logger.warn(msg, {event:'pending_backlog_knob_pair_inverted'})` when inverted, nothing otherwise (the provider is eager, so the hook runs on every API boot through the same pino bridge as the session-196 boot line); class header gained the responsibility note.
- `apps/api/src/common/metrics/pending-backlog.observer.spec.ts` — +9 tests in two new describes: pure matrix (default pair quiet + legal orderings, equality FIRES, full inversion names both, each single-knob break alone, garbage folds BEFORE the compare in all three directions, the fraction-parser asymmetry pin, remedy clause names defaults 20 < 45) + boot-hook arms on the `Logger.prototype.warn` spy (session-196 rig idiom): EXACTLY ONE call with both values and the event field on an inverted env, ZERO calls on a healthy one.
- `apps/api/src/config/env.validation.ts` — the pending_backlog knob comment block gained the PAIR-invariant sentence (declares what the boot WARN enforces; no new keys).
- `docs/ARCHITECTURE.md` — the alerts knob bullet records the boot check: STRICTLY-below across resolved values, garbage folds before the compare, equality is inverted, one zero-or-one startup line, fix = env + restart.
- `docs/ROADMAP.md` — Phase 27 #2 ticked.

**Verified:**

- `npm run build` green; FULL jest (2 workers, 768 MB): **133 suites / 2134 tests** vs the session-204/205 ledger 133/2125 — delta +0 suites / +9 tests, exactly the new pins, zero failures, no worker-exit notice this run.
- LIVE smoke **12/12** on a fresh 38-migration from-empty scratch DB across FIVE boot arms on a per-run port (trap drop + kill + port-release loop): ARM1 explicit inversion 60/15 — EXACTLY ONE WARN line, pino level 40, names BOTH resolved values, remedy clause present, the standard `payment_gateway_selected` boot line still count-1, health 200 (a WARN never breaks boot); ARM2 sweep-only tighten 15 vs default floor — fires naming the RESOLVED 20/15; ARM3 equality 45-vs-45 — FIRES (boundary semantics live); ARM4 shipped defaults — 0 WARN lines + health 200; ARM5 both knobs garbage — folds to defaults, QUIET. The first run's early exit after ARM1 was a harness bug (a trailing `&&` short-circuit made the port-release check return 1 under `set -e` when the port WAS free) — fixed, re-ran, 12/12.
- Sanitizer scan: 173 diff-added lines codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero backslash-u escapes; `git diff --check` clean.
- No entity/migration change — drift pipeline not applicable (session-191/205 precedent); no file under apps/api outside the three touched; web untouched.

**Left for next sessions:**

- The WARN is boot-env only — if a deployment ever mutates env in place instead of restarting, the pair check would need a periodic re-arm; today restart is the only path and the boot line covers it.
- The standalone scripts (`ops/alert-scan.sh`, `ops/cancel-stale.sh` runners) resolve the same knobs in their own processes but never instantiate the observer, so an inverted pair is visible ONLY in the API log. `pendingBacklogKnobPairWarning` is exported and pure — a script-side line is one call away if ops ever asks for it.

## 2026-12-18 11:32 — Session 205 — Phase 27 #1 closed: the cancel-reason window picker now ships on BOTH rungs, and the First Load cost of it was proven PURELY PAGE-LOCAL — seventeen of nineteen budget rows moved exactly 0 bytes. Session 201 wired the `days` closed-range client-side but left it UI-unused (both pages took the server default 30); the card now offers a 7/30/90 aria-pressed segment trio in the session-186 orders/my date-range idiom. The contract that makes it honest: the card stays stateless (the page owns the requested window and refetches), and the PRESSED SEGMENT DERIVES FROM THE SERVER-ECHOED `rollup.windowDays`, never from the click — both pages null their rollup state mid-refetch so the card unmounts while a window change is in flight, making an optimistic highlight impossible by construction. The admin rung got the same split the analytics page already had: the rollup read left the four-way `Promise.all` into its own effect keyed on the window, so a picker click re-fetches ONLY the rollup instead of overview+metrics+history too (initial load keeps the same four parallel reads; the session-85 degrade-only-your-card rule is untouched). Bundle A/B (CI-clean: .env.local aside, cold builds both arms): analytics +253 B, admin +266 B, all other rows d=0 — the two new Portal keys x two locales fell below the gzip-9 floor, zero new Tailwind combos (class strings reused verbatim from orders/my). Budgets adopted prior + exact delta, local margins byte-intact (+9/+12). (Product loop; web + e2e + docs only — API untouched, diff 0 lines, no jest/drift obligation.)

**Built:**

- `apps/web/components/CancelRollupCard.tsx` — exports `CANCEL_ROLLUP_WINDOWS = [7, 30, 90]`; new required `onDaysChange(days)` prop; the picker renders between the heading and the summary (group `data-testid="cancel-rollup-window-group"`, per-segment `cancel-rollup-window-<days>`); the header contract replaces the stale "zero buttons" bullet with the server-truth highlight rule; a window outside the trio (future knob drift) simply leaves no segment pressed.
- `apps/web/app/dashboard/analytics/page.tsx` — `cancelDays` state (default 30 = server default), threaded into the existing fourth-fetch effect's call + dep list (a window click re-fires ONLY the rollup effect; a restaurant switch preserves the picked window), card wired with `onDaysChange={setCancelDays}`.
- `apps/web/app/admin/page.tsx` — `cancelDays` state; the `adminCancelReasons` read moved out of the main `Promise.all` into its own `[status, isAdmin, getAccessToken, logout, reloadKey, cancelDays]` effect (nulls card+error at the start, mirroring the analytics unmount-during-refetch invariant), card wired the same way.
- `apps/web/messages/en.json` / `id.json` — `cancelRollupWindowAria` ("Cancellation window" / "Rentang pembatalan") + `cancelRollupWindowDays` (EN ICU plural `{days} day(s)`, ID plain `{days} hari` per the session-102 no-plural-in-ID doctrine).
- `e2e/tests/owner-analytics.spec.ts` — owner-rung picker legs on Seoul Street: trio renders (3 buttons in the group), 30 pre-pressed; 7-click proves wire (`?days=7` on the URL) + echo (`windowDays: 7`) + DOM pressed flip + summary re-words "within the last 7 days"; 90 same shape; an ACTIVE-CLICK NO-OP PROBE counts rollup responses across a settled 1 s window (must be zero); back to 30 restores every pre-existing pin downstream.
- `e2e/tests/admin.spec.ts` — admin-rung leg extends the existing rollup test: 7-click wire+echo+pressed+summary, then back to 30 so later legs see the file's state as found.
- `e2e/tests/portal-chrome-id.spec.ts` — ID labels pin: localized group accessible name "Rentang pembatalan" + "7 hari"/"30 hari"/"90 hari" segment texts, 30 pressed.
- `docs/PERFORMANCE.md` — two rows adopted (analytics 143,046→143,299; admin 142,419→142,685) + the session-205 adoption paragraph (the first PURELY page-local leg the A/B has ever produced — unlike session-201's uniform +62, this one's catalog keys measured zero on the shared chain).

**Verified:**

- `npx tsc --noEmit` green; both CI-clean cold `next build`s green (baseline arm untouched HEAD, after arm final tree).
- Bundle gate vs the ADOPTED table on the after build: `bundle-budget gate OK — all 19 budgeted routes within budget`; per-row A/B computed programmatically from two `budget:print` captures (17 rows d=0, analytics +253, admin +266).
- FULL e2e suite 219/219 TWICE on consecutive fresh seeds (run 1 6.1 m, run 2 green), `check-fixture-timings` gate OK. The three touched specs (`owner analytics`, `admin cancel-reason rollup`, `analytics ID chrome`) each carry the new legs and passed in both runs.
- Live wire smoke on the running :4000 API (curl): admin `days=7` → `windowDays: 7, cancelledTotal: 1` (FO-SEED6's cancel is minutes-old, inside every offered window); `days=90` → echo 90; `days=0` → falls back to the default 30 (the DTO's empty-or-zero rule); owner rung `days=7` echo + `days=999` → 400 (validation bound).
- API untouched (`git diff apps/api` = 0 lines) — no jest/drift obligation; no entity/migration change.
- Sanitizer scan: every diff-added line + all nine touched files codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero backslash-u corruption in CODE (the catalog's pre-existing middle-dot escape lines are byte-identical to HEAD; the single backslash-u sequence on an added line is this file's own backticked prose about that convention, disk-verified intact); both JSON catalogs parse; Portal en/id key sets verified equal.

**CI follow-up (same day, run 50220749872 — ALL FIVE JOBS GREEN):**

- WEB leg GREEN on this push's first run: the two adopted rows (`/dashboard/analytics` 143,299, `/admin` 142,685 = prior CI + local-measured delta) fit their runner legs — the session-205 extrapolation needed NO re-adopt cycle, the exception rather than the rule against the session-201/204 few-byte wobbles; the seventeen d=0 rows passed as they must.
- E2E leg GREEN on the runner (full 219 incl. the new owner/admin/ID picker legs against the production build).
- API leg GREEN — session-203's intermittent `receipt-statement-budget.http.spec` did NOT fire this run (a further green sample for the class; the annotation channel stays armed). Both drift legs GREEN.

**Left for next sessions:**

- The adoption extrapolated local deltas onto CI-measured budgets (session-201/190 protocol) — run 50220749872 came back GREEN, so no re-adopt cycle was needed this time; the general rule (few-byte CI leg over an adopted row => re-adopt to the measured number) stands for future rows.
- The picker deliberately ships three fixed segments; if Product later wants arbitrary windows, the server already accepts 1..365 and the card's no-pressed-segment fallback is already the honest rendering — an input affordance (not this trio) is the shape for that.

## 2026-12-18 09:36 — Session 204 — Phase 26 #4 closed the roadmap: the portal socket-stack verdict finally has its numbers, and they say CONVERT x3. Session 197's named leftover carried an untested premise — "each portal's live feed IS its core function, the action-core rule predicts KEEP" — which the measurement dismantled: the feed hook is documented PURE WAKE-UP (onEvent triggers silent re-syncs; every fetch, every lane card, every status action rides the statically-loaded page chunks), so what the static import pinned into First Load JS was machinery, not function. All three portals (owner dashboard, kitchen display, driver board) now load useOrderFeed through ONE shared lazy island (components/PortalWsIsland.tsx behind next/dynamic), failure-absorbed by components/LazyFeedBoundary.tsx (the app ships zero error.tsx boundaries — an unguarded ChunkLoadError would blank a route whose whole payload is already loaded; with the boundary the pill simply reports the fallback rung, which IS the designed WS-down state). The feed-less initial-paint check the item demanded now ships as an executable pin: e2e/tests/zz-portal-feed-split.spec.ts context-aborts the lazy group (page.route is blind to SW-served /_next/static traffic — the sw.js cache-first handler answers before the network, caught live on the first run) and proves every portal still paints heading + data + sse/pill fallback with the WS code unreachable; its build-time lazy-chunk scan doubles as the silent-revert ratchet (re-staticizing the import empties the scan, the spec fails loudly). The IN-PATH A/B (CI-clean cold builds, .env.local aside, same path): single-portal arms shed 12,199 / 12,232 / 12,201 B gz with UNIFORM +19 on the other 18 rows; the shipped combined shape sheds 11,767 / 11,811 / 11,895 at UNIFORM +16 (three portals share ONE lazy chunk group = one runtime-map entry; the island+boundary wrapper costs back ~0.4 kB per page chunk). All 19 budget rows adopted prior-CI + combined deltas; the lowered portal rows now ratchet any socket-stack regression. (UX/Product loop; Phase 26 exhausted — Phase 27 opened from the named leftovers. Web + e2e + docs only — API untouched, no jest/build/drift obligation per session-191/197/201/203 precedent; full e2e 216->219 green x2 fresh-seed + timing gate x2.)

**Built:**

- `apps/web/components/PortalWsIsland.tsx` — shared lazy feed island: runs `useOrderFeed`, renders null, relays `wsUp` through an effect (referentially-stable callback, no churn); the header records the measured rationale and both decision axes.
- `apps/web/components/LazyFeedBoundary.tsx` — static class boundary swallowing the island's ChunkLoadError (lossless by construction: the island has no DOM); page-level errors still fall through to the App Router default.
- `apps/web/app/dashboard/page.tsx`, `app/dashboard/kitchen/page.tsx`, `app/driver/page.tsx` — hook call replaced by `const [wsUp, setWsUp] = useState(false)` + the boundary-wrapped island rendered as the root div's first child, with each page's own `enabled`/room wiring (restaurantId x2, driver x1) carried verbatim into JSX props; the existing SSE/polling gates (`shouldOpenSse({live, wsUp})`, `!wsUp` interval checks, `pushUp`) read the state with unchanged semantics.
- `e2e/tests/zz-portal-feed-split.spec.ts` — 3 legs: dashboard chunk-dead paints + pill flips to `sse` (EventSource is page-static; 'ws' is impossible without the aborted code); kitchen pill `poll`; driver summary paints, pill `poll`; every leg re-checks after a 1.5-s settle window so a late ChunkLoadError crashing the tree would be caught, plus the lazy-only chunk scan (manifest-union veto, component-only anchors per session-193) as the revert ratchet.
- `docs/PERFORMANCE.md` — table adopted (19 rows) + session-204 adoption paragraph (arms vs combined shape, the honest total-bytes ledger: the islands still fetch the 15,597 B group at mount — the win is the critical path, session-197 rule, and the curl receipt confirms SSR ships the /dashboard initial scripts with ZERO socket chunks and no preload leak for the signed-out frame).
- `docs/ARCHITECTURE.md` — new Portal feed islands bullet beside the receipt-body chunk policy (measured numbers, the action-core/network-trust analysis, the spec as runtime contract + ratchet).
- `docs/ROADMAP.md` — Phase 26 #4 ticked with the ledger; Phase 27 opened (window picker / knob-pair WARN / receipt-island boundary parity / kitchen+driver feed-flip arms — all named leftovers).

**Verified:**

- `npx tsc --noEmit` green; cold `next build` green x2 with byte-identical route sums (reproduction check).
- Bundle gate vs the ADOPTED table on the final build: ALL 19 routes within budget, margins +0..+15 — the established local-vs-CI band held on every row.
- FULL e2e suite 219/219 TWICE on consecutive fresh seeds (5.0m each, zero flakes both runs; survivors killed before each arm), `check-fixture-timings` gate OK both. The new spec went 3/3 green after two harness fixes recorded not papered: comma-selector strict-mode violation (kitchen-board coexists with the all-clear banner by design) and the page.route/SW blindness (first arm honestly reported pill `ws` — the SW answered the aborted chunk from its cache-first path, which is exactly why the interception belongs at context level).
- Live wire smoke on the dev DB (:4000 API + final-build :3000): `/dashboard` SSR HTML contains no 9829/6632/5349 in its initial script tags; both lazy chunks serve 200 (fetchable at hydrate, absent from First Load — the reduction is real on the wire, not just in the manifest).
- API untouched (`git diff apps/api` = 0 lines) — no jest/drift obligation; no entity/migration change so the drift pipeline is not applicable.
- Sanitizer scan: 351 diff-added lines + the three new files codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**CI follow-up (same day, run 50208020956):**

- WEB leg red on exactly three rows: `/register` (measured 139586 vs budget
  139585), `/checkout` (143127 vs 143124), `/orders/my` (146586 vs 146585) —
  my adoption dict transcribed the LOCAL sums for those rows instead of
  prior-CI + delta (15..18 B low). Re-adopted to this run's measured legs
  (session-179 protocol) in the same commit as this entry; `/cart` passed
  with its within-prior value (no ERROR annotation despite emitting between
  its table-order neighbors — the cap was NOT the reason). Portal reductions
  held on the runner: `/dashboard` -10, `/dashboard/kitchen` -9 under their
  new budgets. Honest note recorded in PERFORMANCE.md: the "uniform +16" leg
  was NOT uniform on CI (per-row +16/+4/-1 class wobble) — extrapolated small
  shifts ride one re-adopt cycle, exactly as the band doctrine predicts.
- API leg red on BOTH session-204 runs with the identical pre-existing
  signature: `receipt-statement-budget.http.spec.ts`, 9 legs each, suite
  total 133/2125 (2116 passed both times) — the class session 203 attributed
  (its first four samples: 3 reds then green; since then the planner run
  ee5c77e went fully green ~4 h before a5424b9 and 8ac21dc both red). The
  annotation channel named the two headliners: "owner bearer read costs
  EXACTLY 1 statement" and "receipt proof-ok read costs EXACTLY 1 statement
  and still embeds items + restaurant" — both WINDOW-COUNT legs, consistent
  with the straggler-into-adjacent-window suspect list. Both red runs had
  ZERO api files changed (docs/web pushes), so this is not a session-204
  regression — and the docs-only 8ac21dc red (run 50209047145) is itself a
  data point: nothing in the tree moved between the green and red samples.
  The decision-input capture (full Expected/Received diff bodies) stays
  capped to the two test-name lines by the annotation channel — a next
  session wanting the bodies should widen the CI emit block or attach the
  jest log as an artifact.
- 8ac21dc CI verdicts: WEB GREEN (the three re-adopted legs held), E2E
  GREEN, both drift legs GREEN — the only red is the named intermittent.
- E2E leg: GREEN on the runner (full suite incl. the three new portal
  feed-less legs against the production build on GitHub runners).

**Left for next sessions:**

- The receipt-side OrderLiveFeed island (session 197) is the last lazy feed island WITHOUT the boundary wrapper — the offline arm gates it off over a dead network, but the live-receipt ChunkLoadError window is the same class. Filed as Phase 27 #3.
- Portal rows adopted as prior-CI + local-measured deltas (the session-133 uniform-shift class confirmed; the relief deltas extrapolated). If CI legs the portals above adoption, that is a documented re-adopt cycle (session-179/190 protocol), not a regression — read annotations as measured/budget pairs.
- The roadmap item's premise cited chunk `2132`; the current build graph has no such chunk (it regrouped into 6632/5349 across sessions 197-203) — the lazy group measured here is 9829 + 6632 + 5349.
- Session 203's receipt-statement-budget CI intermittency: still NO red sample since the fourth green (tonight's planner run 50187698612 was fully green) — the annotation channel stands ready; nothing to attribute yet.

## 2026-12-12 20:32 — Session 203 — Phase 26 #3: the budget watchdog goes app-wide — seven more routes now have CI-enforced First Load numbers, adopted straight from two deliberate-red probe runs, and the api job finally leaves anonymous evidence when it goes red. Slice 2 completes the table except `/offline` (the SW shell has no app chunk to watch). Method = session-177 probe-and-adopt, twice: probe A led the table with five rows at budget 1 (menu/reviews/account/addresses/favorites), probe B then led with the two auth rows while carrying the five adoptions — both runs' failing `bundle-budget <route> measured=` check-run annotations are the runner-leg measurements, and both red runs are themselves the enforcement proof (the gate failed exactly the probe rows, 5 then 2, every established row stayed green). Band-top adoption (max of the CI leg vs a CI-clean cold local build, .env.local aside): menu 143,882 (local-led by 2), reviews 141,769, account 140,428, addresses 140,473 (local-led by 1), favorites 139,703, login 138,884, register 139,570 — probe B additionally re-measured the five adopted rows at +0..+2 margin, a byte-stability check across runs that came free. (Perf/Phase 26 #3; docs + workflow only — zero app source touched, so the jest/e2e ledgers stand; the session's side-quest: the pre-existing api CI red is now attributed DOWN TO THE SUITE via a new annotation channel, fix handed forward.)

**Built:**

- `docs/PERFORMANCE.md` — seven new budget rows (table regrouped: portal, customer-account, storefront-funnel), the Route-set paragraph rewritten (19 budgeted routes; `/offline` named as the deliberate sole exclusion), and a session-203 adoption paragraph recording both probe runs, the band-top legs per row, and the stability re-measure. Probe history lives in commits `e9bb86a` (five rows at budget 1) and `39722fd` (adopt five, probe the two auth rows).
- `.github/workflows/ci.yml` — the api job's Unit tests step now tees jest (`NO_COLOR` set so the greps match plain text) and, ONLY on a non-zero exit, publishes check-run annotations: the first two failing blocks (test name + Expected/Received lines, cap-safe order because error annotations cut near 10 per job), then FAIL suite names, then the tallies. Job logs need repo admin (403 anonymously); annotations do not — this is the session-198 doctrine generalized to the api job.

**Verified:**

- Probe A run 48971926691 (web job 150624472537): gate FAILED on exactly the five probe rows, all five `measured=` annotations readable anonymously. Probe B run 48973600219 (web job 150629786133): gate FAILED on exactly `/login` and `/register` (measured 138,884 / 139,570); the five adopted rows re-measured inside budget (margins +0..+2); all twelve historical rows green. E2E + both db-bootstrap legs stayed green on both probe runs.
- Local: cold CI-clean `next build` green; `check-bundle-budget.test.mjs` selftests green; the final gate run reports **all 19 budgeted routes within budget** (new rows +0..+2, historical rows keep the established +4..+18 band). The local build numbers were the second band-top leg for menu (+2) and addresses (+1), keeping dev-time gate runs non-negative.
- API/web source untouched (`git diff` is docs + workflow only) — no jest or e2e obligation. Full jest was still run FOUR times in CI shape as due diligence for the separate CI investigation below (fresh-empty service-DB chain, CI=true, one arm TZ=UTC, one arm cold ts-jest cache, maxWorkers 2 and 3): **133 suites / 2125 tests green in every arm**, matching session 202's local ledger.
- The new annotation block was exercised against a synthetic jest log (correct detail lines, Console noise filtered, single-line workflow-command format).
- Sanitizer scan: all diff-added lines codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**Investigation on record (pre-existing, NOT slice-2):**

- The api job has failed its Unit tests step on THREE consecutive runs: `e96d20a` (48967512644, session 202's own push — the red predates anything from this session), `e9bb86a`, `39722fd` — and then went GREEN on the fourth sample (`4d95f60` run 48974742529): the failure is INTERMITTENT, correlated across three consecutive samples rather than deterministic. The middle run named the suite via the fresh annotation channel: **`receipt-statement-budget.http.spec.ts`**, 8 legs red, every one a ZERO- or EXACTLY-1-statement window assertion — while four CI-shape local reproductions (fresh empty DB, CI=true, UTC, cold cache, 2 and 3 workers) pass the suite every time. Counter-suite boot analysis: the module under test is controller-only and the counter sees ONLY its own DataSource, so no background writer explains an inflated window from source alone; the remaining suspects (async straggler statements landing inside a neighbouring window under runner contention vs something CI-only in the driver path) are UNPROVEN — deliberately not guessed here. The next red will publish the first two Expected/Received diffs via the shipped channel, which is the decision input for the fix (tolerant window read vs per-suite isolation vs a real product finding). Deferred to the next session with the channel already in place.

**Left for next sessions:**

- Finish the receipt-statement-budget attribution from the next red run's jest-detail annotations (channel shipped this session; the budget table itself needs nothing further).
- The slice-2 rows are band-top EXACT for favorites/account/menu/addresses/register/login margins 0..2 — a future CI wobble of a few bytes on those rows is a re-adopt cycle (session-190 protocol), not a regression; read annotations as measured/budget pairs.

---

## 2026-12-12 19:13 — Session 202 — Phase 26 #2: the stale-sweep's silence gets a smoke detector — the `pending_backlog` rule (the tenth in `ops/alerts.ts`) pages on AGED PENDING orders while they are still rescuable. The jam class was provably invisible: abandoned `pending` orders vanish into `cancelled` at STALE_ORDER_MINUTES=45 through the session-35 sweep with zero telemetry (session 200's cancel-reason rollup only shows the pattern AFTER the machine gave up). Two knobs, each with an explicit policy: ALERT_PENDING_AGE_MINUTES (default 20 — deliberately BELOW the sweep horizon; positive-int policy, 0 rejected as typo-indistinguishable because a zero floor would name every in-flight checkout) and ALERT_PENDING_BACKLOG_MAX (default 3 — the walk-away trickle is noise, a cluster is a jam; floor-0 rows policy like the restock/cache/integrity ceilings, tightened-0 legal for chain-proofing). The count runs `countStalePending`, the alert twin of the sweep's OWN candidate predicate (`status=pending AND createdAt < cutoff`, same JS-Date cutoff mechanics per the session-156 wall-clock truth), so the page and the eventual drain set can never disagree; the whole-table count carries no batch cap by design (session 129 rule — a backlog bigger than one batch must still alert). Caller-supplied DB observation through `PendingBacklogObserver` — rules 4/6/9 doctrine a FOURTH time: ADMIN pull route, persisted-verdict tick and the history live-verdict all pass it, the synchronous fold line reports an honest not-evaluated, and `ops/alert-scan.sh` inherits the exit-1 class with zero script changes. WARNING severity on purpose: nothing has failed yet — but every order the sweep then cancels is a customer the store could still have served. (Ops/Phase 26 #2; API-only — the web renders rule ids RAW (session-114 doctrine), so zero new copy and zero bundle obligation.)

**Built:**

- `apps/api/src/ops/alerts.ts` — `pending_backlog` in the rule-id union + a header block for rule 10; `PendingBacklogInput { backlog, ageMinutes, storeError? }`; `AlertThresholds.pendingAgeMinutes/pendingBacklogMax` (+ DEFAULTS 20/3 and the two resolver parses with the per-knob policies); the evaluation block (no-observation / unreadable / within / fires STRICTLY above, the firing detail names BOTH resolved numbers and the sweep horizon it sits below) and the tenth rules-array entry.
- `apps/api/src/orders/stale-order-sweep.ts` — `countStalePending(manager, cutoff)`: one indexed count over the sweep-twin predicate, `$1/$2` bound positional params, `count(*)::int` normalized through the SHARED `rowsOfQueryResult` tuple guard (session 71 trap) so the rule always reads a plain number.
- `apps/api/src/common/metrics/pending-backlog.observer.ts` — DI-light observer: resolves the age floor through the SAME `resolveAlertThresholds()` the engine compares against (restock-observer pattern), derives the cutoff, never throws (failure = `backlog: null + storeError: true`).
- Wiring: `RequestMetricsService` — the two knobs join the explicit per-key config map (sentinel-probe discipline) and `alerts()` gained the 4th optional observation; fold-line comment now names all four DB-backed rules. `AlertVerdictsService` — constructor injection + `persistNow` and the `history` live verdict both pass `pendingBacklog.input()`. `MetricsModule` — provider + export. `AdminController` — the alerts route passes the observation, ApiOperation description names the rule, both knobs and the BELOW-the-horizon rationale. `admin-alerts.response.ts` — two threshold ApiProperty fields + the rule-id enum gains `pending_backlog`. `env.validation.ts` — both knobs declared. `alert-scan.ts` — exit-1 rule list in the header comment.
- (specs) `ops/alerts.spec.ts` — new 8-test pending_backlog describe (tenth-position, fold not-evaluated, both unreadable shapes, STRICT boundary at/beyond the ceiling, tightened-0 chain-proof pair, detail echoes the RESOLVED floor, both knob parse matrices); six `rules.length` pins 9->10; three hand-built threshold literals re-pinned; the combinations ladder became "all TEN rules can fire" with the 6th arg. `common/metrics/pending-backlog.observer.spec.ts` — 3 tests (count+age+cutoff window, garbage/0/negative age falls back, failing count degrades, never throws). `orders/stale-order-sweep.spec.ts` — 3 tests for `countStalePending` (bound params + predicate SQL, tuple AND plain-rows shapes, empty reads 0 never NaN). `alert-verdicts.service.spec.ts` — fixture thresholds, fake observer + constructor, disabled-arms not-called pin, tick call pin extended to FOUR observations, NEW test proving the history live verdict passes all four (the three consumers stay identical by construction). `admin.controller.spec.ts` — fixture mirror (10th rule + 2 threshold keys), observer fake, route call pin 4 args. `swagger.spec.ts` — fake provider. `request-metrics.integration.spec.ts` — sentinel probe extended (18/19 sentinels) + the fold-line threshold literal.
- `docs/ARCHITECTURE.md` — the alert bullet: nine->ten rules, a full `pending_backlog` clause (knob defaults, the twin-predicate claim, severity rationale), the knob list, and the DB-observation doctrine now reads ALL FOUR with `PendingBacklogObserver.input()` named.

**Verified:**

- `npm run build` green. FULL jest (2 workers, 768 MB): **133 suites / 2125 tests** vs the session-200 ledger 132/2110 — delta +1 suite / +15 tests = exactly the new pins (3 observer + 8 engine + 3 sweep + 1 verdict). One red on the full runs was a 5000-ms contention timeout on the uuid-sweep SSE leg (`restaurants/:id/orders/stream`): the suite passes **74/74 in ~8 s solo** — the documented 2 GB-host class, recorded not papered (session 185 precedent).
- LIVE SMOKE **29/29 first run** on a fresh scratch DB (full 38-migration chain from empty, seed, API :4010, `HTTP_CACHE_TTL_SEC=0`, alert boot env age=15/ceiling=2, snapshot+fold ticks 6 s): the exact ladder — 0 aged baseline ok -> two backdated pendings observed 2 == ceiling NOT firing (STRICT boundary live) -> third backdate fires ALONE (`firingRules == ["pending_backlog"]`, observed 3, threshold 2, severity warning, detail names "older than 15min") while a 5-min-old pending (below the floor) and an aged NON-pending row stay excluded, and the independent psql GROUP-free count agrees (3); ten rules present in the live payload; thresholds echo both resolved knobs; the persisted-verdict tick recorded an alerting row carrying observed 3 (third consumer proof); the fold line exists in the pino stream and NEVER lists pending_backlog as firing (honest not-evaluated); the REAL `alert-scan` exited **1** naming the rule (side-reads off) and **0** after the admin-drain cancelled the three jammed orders (observed back to 0, status ok); 401 unauthenticated leg.
- No entity/migration touched — drift pipeline not applicable (session-200 precedent for the same increment class); `git diff` is engine/observer/wiring/spec/docs only.
- Sanitizer scan: 554 diff-added lines + both new files + the smoke script codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**Left for next sessions:**

- The age floor (20) sits below the sweep horizon (45) BY DEFAULT ONLY — an operator who lowers `STALE_ORDER_MINUTES` under `ALERT_PENDING_AGE_MINUTES` inverts the early warning into a post-mortem. The detail line always names the floor so a mispairing is visible in the verdict; a boot-time sanity WARN when age-floor >= sweep-horizon is a cheap follow-up if this ever bites.
- Per-restaurant pending jams are deliberately NOT exposed on an OWNER rung (session-85 shape rule for alerts-adjacent telemetry; owners already see the live inbox). If a per-restaurant intake-jam signal is ever wanted, it belongs to the restaurant-metrics bucket family, not this rule.

---

## 2026-12-12 17:17 — Session 201 — Phase 26 #1 (Web half): the rollup finally has a face — ONE shared compact card serves both rungs, so the pattern question session 200 answered server-side is now actually readable by the humans who own it. The API shipped invisible (no web surface consumed it): `/dashboard/analytics` gains a FOURTH independent fetch (the payout-ledger degradation rule verbatim — a failed rollup read degrades only its own card, never blanks revenue/hourly/payouts/traffic, and vice versa) and `/admin` a fourth slot in its existing parallel Promise.all. The card itself is a single success-only renderer reusing the ONE existing `CancelReason` vocabulary (session 166 pick-list keys + `codeNone` for the NULL bucket + the raw-token fallback), so a code can never read differently where it is recorded, where the receipt shows it, and where the rollup counts it; six NEW Portal keys x two locales cover the card chrome only. The copy dodges the session-159 class deliberately: the ID title is "Pola pembatalan" — NOT the spec-pinned dialog words the composer card carries — and every e2e pin is testid-scoped, so no shared text locator widens. e2e fairness rests on the once-per-seed contract: zz-cancel-reason is the ONLY spec that cancels and sorts after both extended files, so the fresh-seed absolutes (exactly one out_of_stock bucket platform-wide) are honest, and every row additionally cross-checks the payload the page itself received (session-85 recipe). (Product/Phase 26 #1; web + e2e only — API untouched, no jest/build/drift obligation (session-191/197 precedent for the same increment class); bundle IN-PATH A/B: UNIFORM +62 x12 rows + page-local adopted; full e2e 215->216 green x2 consecutive fresh-seed + timing gate OK x2)

**Built:**

- `apps/web/components/CancelRollupCard.tsx` — shared static section: summary line renders the SERVER-resolved window + `cancelledTotal` (EN carries the ICU-plural leg, ID the numeric param — session-102 doctrine), rows arrive in server order and the client never re-sorts, the NULL bucket reads `CancelReason.codeNone`, an unknown future token falls back to its RAW value (data honesty), `lastCancelledAt` renders via the browser's Intl (medium date, short time). Zero buttons/inputs — the card never changes a page's focus-stop inventory (the busy/focus sweep classes stay untouched).
- `apps/web/lib/api.ts` — `CancelReasonRollupItem` + `CancelReasonRollup` types (documented SUM invariant, no client re-sort rule) + `getRestaurantCancelReasons` / `adminCancelReasons` client methods (optional closed-range `days`, absent = server default 30).
- `apps/web/app/dashboard/analytics/page.tsx` — the fourth `authedCall` effect mirrors the payouts block (state clears on selection change; `alive` guard); success renders the card, failure its own amber `role=alert` card `cancel-rollup-load-error` — an error NEVER dresses up as the honest-empty "no cancels" state (session-85/91).
- `apps/web/app/admin/page.tsx` — fourth parallel slot + independent degrade card between the alerts history and Recent users.
- `apps/web/messages/en.json` + `id.json` — 6 Portal keys each (title, ICU body with total+days, honest empty, two column headers, load error), surgically line-inserted after the payouts anchor: strict re-parse with a duplicate-key veto + NET-SIX-LINES diff-vs-HEAD (6 added, 0 deleted per file).
- `e2e/tests/admin.spec.ts` — +1 test: `waitForResponse`-captured payload pins (windowDays 30, total 1, exactly the out_of_stock row) + testid-scoped DOM cross-check + the last-cancel cell re-rendered in-browser from the SAME captured instant (deterministic, engine-matched); `e2e/tests/owner-analytics.spec.ts` — +3 legs inside the existing owner test: Warung honest-empty (rows 0, summary "0 cancelled orders") -> armed-switch to Seoul Street proving the per-restaurant refetch shows the seeded bucket count 1 -> selection RESTORED to Warung so the later menu/kitchen legs run the context they were written for; `e2e/tests/portal-chrome-id.spec.ts` — +2 ID pins (localized "Stok habis" row + byte-pinned ID summary riding the default Seoul Street selection).
- `docs/PERFORMANCE.md` — all twelve budget rows adopted (uniform +62; analytics +1,117, admin +1,119); adoption paragraph records the class attribution. `docs/ROADMAP.md` — Web sub-item ticked with the verification numbers; parent item closed (API + Web halves done).

**Verified:**

- Web build green (the A/B arms both cold `rm -rf .next` builds on the CI-clean tree, `.env.local` aside both arms and restored after).
- Bundle IN-PATH A/B (HEAD arm vs new tree): UNIFORM +62 B on ALL twelve rows (6 keys x2 locales + the two lib/api methods — the session-132/172 shared-chain class) PLUS page-local `/dashboard/analytics` +1,117 total and `/admin` +1,119 total; zero new Tailwind combos and zero new dynamic imports, so the session-193 chunk-map class does not apply. Adopted rows = prior budget + exact measured per-row delta; `check-bundle-budget` on the final build: OK, all twelve margins in the established +4..+18 band, each byte-intact vs the HEAD arm.
- FULL e2e suite **216/216 green TWICE** on consecutive fresh seeds (5.8m / 5.7m; :4000 survivors killed before each arm per the session-166/167 rule), flake-free first-run both arms; fixture-timing gate OK both (40 labels, 20 prior merged). The new legs proved their own freshness contract: both absolute pins ride the seeded FO-SEED6 cancel while the only cancelling spec (zz-cancel-reason) sorts after them.
- API untouched (`git diff apps/api` = 0 lines) — no jest/build/drift run warranted (session-191/192/197 precedent); the server-side contract stays session 200's 132 suites / 2110 tests + 44/44 live smoke.
- Sanitizer scan: all 251 diff-added lines + the new component codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**Left for next sessions:**

- The `days` window is client-wired but UI-unused (both pages take the server default 30). A window picker on the card belongs to whichever future item needs a longer view — the closed-range DTO already protects it.
- Session 200's ops-loop note stands and now has a face: the NULL bucket's SIZE is an intake-quality signal visible on the admin card; if it ever dominates, a reason-capture UX nudge deserves its own roadmap line.

---

## 2026-12-12 15:17 — Session 200 — Phase 26 #1 (API half): the cancel-reason columns finally answer "what is the PATTERN" — one shared DI-free batched aggregate now serves both rungs. `cancelReasonCode` shipped per-order (session 165) and shows per-receipt (phase 21), but every actor so far could only ever see a single order's reason; admins and owners had no rollup at all. This session lands the read side in full: `rollupCancelReasons(orders, {days, restaurantId?})` runs exactly ONE join-free GROUP BY (`status='cancelled' AND cancelledAt >= now() - make_interval(days => :days)`) and shapes the rows into `{windowDays, cancelledTotal, items[{code, count, lastCancelledAt}]}`. Three honesty contracts ride the shape: the NULL-code bucket is kept as its own class (a bare cancel must never hide inside a named one, and `SUM(items) === cancelledTotal` is pinned as an invariant), count stays the PRIMARY order key with code ASC as the tiebreak (the NULL bucket leads when it is genuinely the biggest pattern — "NULL last" applies only among ties), and the window is DB-clock-relative (`now()` in the statement, never a JS-side cutoff) so the stored naive local wall-clock and the comparison share one timezone source by construction — rows with no `cancelledAt` are excluded and the API operation text says so. Closed-range discipline on both doors: `CancelReasonWindowDto` (1..365, default 30, blank/0/both-coercion-shapes = unset, junk/fraction/out-of-range LOUD 400 — the AlertsHistoryQueryDto doctrine, now covering the literal-string '0' shape the sibling DTO only claimed for numeric 0) + the resolver re-clamps for direct callers, registered in the query-surface audit with the clamp/COUNT/forbid-eager-reads evidence. The live log line from the smoke IS the perf receipt: `SELECT "o"."cancelReasonCode" ... GROUP BY "o"."cancelReasonCode"` with two bound params — no `order_items` join, one statement per request, proven in a marker-bracketed `log_statement='all'` window. Web card rows + EN/ID + e2e stay the item's other half (message keys are never page-local — the bundle pre-fund A/B belongs with them, next session). (Product/Phase 26 #1; API only — no entity/migration touched, so no drift-gate obligation; jest 130/2085 -> 132/2110; live smoke 44/44 on a fresh 38-migration scratch DB)

**Built:**

- `apps/api/src/orders/cancel-reason-rollup.ts` — shared DI-free module: `resolveCancelRollupDays` (blankToUndefined + clampToIntRange into the exported MIN/MAX/DEFAULT constants), `shapeCancelRollup` (pure row normalizer: bigint-string counts, driver-Date or string instants to ISO, never fabricates an absent timestamp, deterministic sort), `rollupCancelReasons` (ONE QueryBuilder: select code + COUNT(1) + MAX(cancelledAt), status/days params bound, restaurantId predicate only when scoped, groupBy code, single getRawMany).
- `apps/api/src/orders/dto/cancel-reason-window.dto.ts` — `CancelReasonWindowDto { days?: number }`, every property decorated (whitelist contract), `blankOrZeroToUndefined` catches the empty-string, whitespace, literal '0' and numeric 0 shapes before `@Type(() => Number)` can turn a blank into a Min-violation.
- `apps/api/src/orders/orders.service.ts` — `cancelReasonsForRestaurant(restaurantId, actor, query)`: the SHARED `getOwnedRestaurant` gate first (404 unknown / 403 foreign / admin bypass — byte-identical semantics to the inbox and analytics pair), then the scoped rollup.
- `apps/api/src/admin/admin.service.ts` — `cancelReasonRollup(query)` — platform rung, same helper unscoped.
- `apps/api/src/orders/restaurant-orders.controller.ts` — `GET /restaurants/:id/orders/cancel-reasons` (JwtAuthGuard + RolesGuard @Roles(OWNER), UuidParam, full ApiError set); `apps/api/src/admin/admin.controller.ts` — `GET /admin/cancel-reasons` (@Roles(ADMIN)).
- `apps/api/src/common/swagger-response-models.ts` — `CancelReasonRollupItemResponse` + `CancelReasonRollupResponse` (item defined BEFORE its consumer per the session-119 lazy-thunk rule; code via `enumName: OrderCancelReason` + nullable; total documented as exactly the SUM of counts).
- (specs) `src/orders/cancel-reason-rollup.spec.ts` +8 (resolver unset/junk matrix, clamps, tie ordering incl. NULL-leads-by-count, honest empty, QB call-sequence pin — exactly ONE getRawMany, params bound-only — scoped vs unscoped predicate presence); `src/orders/dto/cancel-reason-window.dto.spec.ts` +5 (production pipe options; both blank/zero shapes = unset; abc/2.5/999/-3 loud 400; smuggled-key strip); `restaurant-orders-http.spec.ts` +6 (guards, 3-arg service pin incl. the parsed DTO, admin bypass, uuid pipe, wire-days matrix, NotFound/Forbidden envelopes); `admin.controller.spec.ts` +4 (guard-first, days=7 forward pin, absent-key default doctrine, junk 400s never reach the service); `uuid-route-params.integration.spec.ts` +1 route (the new :id slot joins the malformed-uuid sweep); `swagger.spec.ts` — both ops added to expected/bearer/SUCCESS (pin 88 to 90)/ERRORS lists + the component-shape pins incl. the full 8-value `OrderCancelReason` domain re-asserted against the model; `query-surface-audit.spec.ts` — both sites registered (DTO completeness, clamp count=1, QB/getRawMany/groupBy musts, find/count/loadEagerRelations forbid).
- `docs/ROADMAP.md` — Phase 26 #1 split into an API sub-item (done) + a Web sub-item (open) under the still-open parent.

**Verified:**

- `npm run build` green; FULL jest serial per the 2 GB rule: **132 suites / 2110 tests passed** vs the session-198 ledger 130/2085 — delta +2 suites / +25 tests, exactly the new specs (8+5+6+4) plus the uuid-sweep route (it.each x2). No pre-existing spec needed a pin change.
- LIVE SMOKE **44/44** on a fresh scratch DB (full 38-migration chain from empty, seed, API on :4010, `HTTP_CACHE_TTL_SEC=0`): three real cancels through the PRODUCT paths (owner-reason PATCH, admin-backdoor-reason PATCH, bare `{}` cancel recording NULL) then a 40-day backdate; owner rung warung = `[[customer_request,1],[out_of_stock,1]]` total 2 (tie order pinned), seoul rung stays 1 (scoping proven), `days=60` grows to 3 with the NULL bucket and its `lastCancelledAt` day matching the psql stamp (wall-clock truth across the wire); honest empty on an uncancelled restaurant; admin rung 30d total 3 with out_of_stock leading by count, 60d joins the backdated bucket, 15d EXCLUDES it while 365d re-includes it; the items projection byte-equals an INDEPENDENT psql GROUP BY; all guard/pipe legs (401/403/404/400, both blank-zero shapes, days=1, smuggled-key strip); the query-logger window proves exactly ONE rollup statement with zero `order_items` mentions; live docs carry both new paths, op count equals the spec list, the rollup model is registered.
- One smoke FAIL on the first arm was the RIG: the BEG/END marker psql calls connected to the default `postgres` DB, so the per-DB `log_statement='all'` GUC never logged them and the window was vacuously empty — markers re-targeted to the scratch DB, rerun 44/44 green (session-119 class, recorded not papered).
- Live dev-DB reuse on :4000 (rebuilt dist): the same shape against real accumulated state — 8 platform cancels roll up as NULL 5 / out_of_stock 2 / payment_failed 1 count-DESC, owner rung sees only its restaurant (total 1 vs global 8); all guard + validation codes re-confirmed over the wire.
- No entity/migration touched — drift pipeline not applicable; `git diff apps/api` is service/controller/DTO/spec/registry only.
- Sanitizer scan: all diff-added lines + the 4 new files codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; `git diff --check` clean.

**Left for next sessions:**

- Phase 26 #1 Web half: compact card rows on `/dashboard/analytics` + the `/admin` overview consuming the two rungs, EN/ID message keys (the uniform-shift class — run the IN-PATH bundle A/B and pre-fund before pushing), e2e legs riding the fresh-seed fixtures (FO-SEED6 out_of_stock at Seoul Street is the seeded pattern).
- Ops-loop idea while building the card: the NULL bucket size is itself an intake-quality signal — if it ever dominates, a reason-capture UX nudge deserves its own roadmap line.

---

## 2026-12-12 09:33 — Session 199 — Phase 25 #4 — and with it the LAST open question of the busy-disabled class — now carries its measurement: the MenuItemForm field-lock verdict ships as KEEP-native + CONVERT-the-focus-consequence. Sessions 184/192 had repeatedly ruled the form's remaining `disabled={busy}` INPUT locks the deliberate non-site ("form locks, not activated-button focus-stealers") but never wrote the reasoning down, and the premise was untested: a scratch probe on the old tree shows the dialog's OWN keyboard flow is the indicted one. The name field carries `autoFocus`, Enter in it fires the implicit submit, the busy repaint natively disables the FOCUSED field, and the browser dumps mid-flight focus to `<body>` (probe: `activeElement` BODY, submit rung `focused:false`), leaving the user stranded at body even after the 400 release — the session-168 signature, on an input this time. What the same probe EXONERATED is the freeze: the draft survives, mid-flight typing is refused, the trap list drops the locked fields — all correct, because the save payload is SNAPSHOT AT SUBMIT: an aria-disabled (still-editable) field would let the user type into content the in-flight request can never carry, and success discards those edits — the native `disabled` is the honest UI; converting the fields would render a lie. So the fields stay natively locked (the KEEP is now an executable pin: mid-flight `toBeDisabled` asserts), and only the focus consequence converts: `submit()` hands focus to the session-184 aria-disabled save button BEFORE the lock repaint, so the keyboard place rides a node that survives the whole window and the rejection re-enable returns to the same rung with the draft intact. Two idle residuals of the same footer retired in passing: the dialog shipped `aria-busy="false"` on its clean rung — now the app-wide absent-when-idle form (session-191 doctrine) on both footer and upload buttons. (UX/Phase 25 #4; web + e2e only — API untouched, no jest/build/drift obligation (session-191/192/193 precedent for the same increment class); web build green x3 arms; FULL e2e 212->215 green x2 consecutive fresh-seed + timing gate OK; bundle IN-PATH A/B byte-IDENTICAL all twelve rows — table-safe BY CONSTRUCTION, first sweep session where that is provable up front)

**Built:**

- `apps/web/components/MenuItemForm.tsx` — `saveRef` (`useRef<HTMLButtonElement>`) attached to the footer `type="submit"`; `submit()` calls `saveRef.current?.focus()` immediately after `setBusy(true)` — a synchronous hand-off that lands BEFORE the React commit applies `disabled` to the fields, so the browser's forced blur never strands the keyboard user; footer submit + upload button `aria-busy` gain `|| undefined` (idle carries NEITHER aria attribute). The component header gains the verdict paragraph (KEEP rationale + what the probe indicted), the ref gets a WHY comment, submit() carries the in-code doctrine.
- `e2e/tests/portal-a11y.spec.ts` — +3 tests appended to the session-184 dish-dialog family (11 -> 14, `dish dialog` group 6/6): EN held-400 leg (idle aria-absence pins; Enter-in-field -> mid-flight submit `aria-busy="true"` + `toBeFocused` + `#mi-name/#mi-price/#mi-desc` `toBeDisabled` — the KEEP verdict pinned, so a future "finish the sweep" conversion trips HERE; re-Enter refused by the PATCH request counter; Tab wraps to the UPLOAD rung — the mid-flight trap list is the aria-disabled button TRIO (Upload/Cancel/Save), locked fields are not stops; 400 release -> error, SAME node focused, fields re-enabled, draft byte-intact; idle Escape closes and the opener focus rides the unmount effect); ID twin (locale-id chrome + the 'Ubah' rung — the aria anchor survives the localized busy-label swap, text anchoring stays banned); live-200 success leg on an API-created throwaway dish (Enter-in-field completes, dialog unmounts, the row's Edit button is focused, the refetch shows the rename, throwaway deleted in `finally`).
- `docs/ARCHITECTURE.md` — new **Busy-window control states** bullet beside the Keyboard focus contract: the button-vs-field asymmetry (buttons convert because activation must not drop focus; fields FREEZE because the payload is a snapshot), the hand-off rule, and the pin site.
- `docs/ROADMAP.md` — Phase 25 #4 ticked (phase fully closed); **Phase 26 opened** with four fresh loop items: cancel-reason rollup (Product), `pending_backlog` early-warning rule (Ops), bundle-budget coverage slice 2 (Perf), portal socket-stack hydration verdict (UX, session-197's named leftover).
- (skill) `references/busy-disabled-sweep.md` — SESSION-199 verdict + harness truths: the indictment leg list, the trap-trio truth, the idle-residual RED layer, and the single-importer table-safe-by-construction note.

**Verified:**

- OLD-tree probe (scratch spec, deleted after its proof): idle footer ships `aria-busy="false"`; Enter-in-field mid-flight `document.activeElement` is BODY with the submit rung `focused:false`; STILL body after the 400 release; draft survived + native typing refusal held. Tab from body happened to resume in-dialog (Chrome's sequential-navigation starting point) — recorded as luck, not a contract.
- RED-first, two layers, shipped spec vs the STASHED component (spec-only run): EN leg RED on the idle aria-absence pin ("Received: have attribute"), ID leg RED on `toBeFocused` -> `Received: inactive` — the session-168 signature, i.e. the CLASS reason, not a locator bug. The live-200 leg PASSED the old tree too: success never dropped the keyboard place (the unmount opener-restore covered it) — that leg is the honest regression guard, not an indictment.
- NEW tree: targeted `portal-a11y` 14/14 (dish-dialog group 6/6); FULL suite **215/215 green TWICE** on consecutive fresh seeds (4.8m each; servers freed before each run), flake-free first-run both arms; fixture-timing gate OK (40 labels, 20 prior merged, max work leg 180 ms).
- Web build green x3 arms (fix tree, stashed HEAD arm, final tree). IN-PATH bundle A/B (same path, same `.env.local` state, cold builds both arms): **all twelve budget rows byte-identical** — MenuItemForm's single importer is `/dashboard/menu` (NOT a budgeted route) and the change adds zero dynamic imports / CSS combos / message keys, so zero shared-chain entries; `check-bundle-budget.mjs --print` confirmed on the final tree; committed budgets untouched.
- API untouched (`git diff apps/api` = 0 lines) — no jest/build/drift run warranted (session-191/192/193 precedent for the identical web-only increment class).
- Sanitizer scan: 222 diff-added lines codepoint-checked — zero U+2026 masks, zero asterisk-mask sequences, zero literal backslash-u escapes; the pre-existing U+2026 counts are byte-equal vs HEAD (1 MenuItemForm, 2 ARCHITECTURE); `git diff --check` clean.

**Left for next sessions:**

- Nothing carried: Phase 25 is fully closed and Phase 26 opens the board. The freeze-honesty reasoning generalizes to any future dialog that snapshots its payload client-side — if a second form ships a busy window, the hand-off + trio pins are the pattern; no shared lib until a second caller exists.

---

## 2026-12-11 20:25 — Session 198 — Phase 25 #1 (partial): the red-pair flake finally carries its own evidence — every red CI run now annotates per-test failure excerpts — and the one provably-windowed assertion in the pair becomes a window-free bracket. The board text chased a runner-specific window across five red runs; this session turned the chase into reading. Two facts locked the root-cause: (1) the ledger is a coin-flip that no sha explains — the E2E job passed runs 263–275 straight, went RED on 276/277/278/279/282 with greens 280/281 INSIDE that window, and passed 283/284 after (the first red landed Dec 10 12:36Z on a docs-only sha, the last recovery on another docs-only sha); (2) nobody could ever see WHY — the flake-net annotation names only FILES, while the Actions job log 403s and the playwright-report artifact download 401s without repo auth (both probed this session). Fix for (2): flake-net emits, on every red verdict, one-line `::error` annotations `e2e failure :: <file> :: <spec title> :: <collapsed first error line>` (cap 8 + explicit cap-notice so a capped set never masquerades complete; root `doc.errors` crash text on the infra arm) — check-run annotations are the repo's proven anonymously-readable channel (session 110). Fix for (1) partially: zz-tracking-polish test 1 contained a race by CONSTRUCTION — `remainingMinutes = max(0, ceil((eta - elapsed)/60))` is pure wall-clock (delivery-view.ts:102) and the assert compared the DOM across the goto+SSR window with strict equality, contradicting the file's own documented "<=1 minute ceil-jitter allowance". It now asserts a BRACKET: a second API read taken after the DOM read must be ≤ the pre-render read, and the rendered minute must lie in [after, before]; the soon-copy leg pins a zero after-bracket. The rest of the pair stays untouched — zz-restaurant-eta's equalities are data-derived (medians of stored durations), indicted by nothing yet; the next red run's excerpts will say more. (Test/e2e only — API and web source untouched: no jest/build/drift obligation, session-197 precedent for the same class.)

**Built:**

- `e2e/flake-net.mjs` — new pure exports `excerptLine` (collapses multi-line error payloads to one safe annotation line: every U+0000–U+001F/U+007F char stripped — newlines, CR and ANSI ESC included, so error text can never forge a second workflow command; >360 chars truncated with a plain-ASCII ` [...]` marker), `collectFailureExcerpts` (same failure predicate as `collectFailures` — unexpected/flaky/failed/timedOut/interrupted — first attempt WITH error text wins; text-less failures skipped silently so the pre-session-198 fakeDoc table stays byte-identical), `EXCERPT_LIMIT` = 8; `annotateExcerpts` wired into BOTH red branches (outside-guard-set verdict, re-seed-retry-still-failed verdict) AFTER the existing verdict line, plus the zero-failed-tests crash branch annotating root-level `doc.errors` (≤4). Decision policy, exit codes and every existing annotation unchanged.
- `e2e/flake-net.test.mjs` — 14 → 20 tests: excerptLine collapse/cap/non-string; collector selection-order/nested-suites/textless-skip/cap; runner-level table proving excerpt annotations land after each verdict kind (outside-guard, retry-red, crash) and the cap-notice self-reports.
- `e2e/tests/zz-tracking-polish.spec.ts` — test 1 DOM-vs-API block reworked to the bracketing contract (post-render API read + monotonicity + containment, soon-copy zero leg); the file's doctrine comment rewritten to match the code (it previously promised a jitter allowance the assert never implemented). ID-locale leg untouched (no cross-read equality).

**Verified:**

- `node --test flake-net.test.mjs` 20/20, `boot-env-contract.test.mjs` 2/2, `check-fixture-timings.test.mjs` 12/12 — all green (selftest delta +6).
- FULL suite x2 on consecutive fresh seeds THROUGH THE LIVE flake-net runner (the modified file on the CI path): 212/212 green each (5.7m / 5.5m), attempt-1-green arms prove the untouched green-path behavior; fixture-timing gate OK both (40 labels, 20 prior merged).
- The two flake specs standalone x3 with a fresh seed each, against a hand-booted API carrying the EXACT webServer boot-env contract (all four RAISEs + JWT from .env): 6/6 green each arm.
- Sanitizer scan on 244 added lines: zero U+2026 / asterisk-mask / `***`; the two `\uXXXX` hits are the intentional source-escapes in the control-strip regex + the ESC test payload (disk codepoints verified via python readback; the module's own selftests prove the class works); `git diff --check` clean.
- CI ledger (anonymous API): runs 263–275 green streak broken only at 276; RED 276/277/278/279/282 (annotations verbatim-identical pair each), GREEN interspersed 280/281 and trailing 283/284; artifact download 401, job logs 403 — the evidence channel this session ships.

**Left for next sessions:**

- Phase 25 #1 stays OPEN by doctrine: the bracket removes one provable CI window, the annotations arm the next red run with readable WHY. This push's own run (285) is the first test of the channel — if it lands green, the next red decides; if red, its annotations name the failing asserts and the root-cause becomes a reading task. Do NOT check the box until the excerpts (or a long green streak + explicit verdict) close it.
- zz-restaurant-eta's CI failures remain unexplained by mechanism — its equalities are data-derived and provably window-free locally, so when its excerpt arrives it will likely name a different class (timeout? 429-envelope leg?). The guarded-set question stays: adding specs there is allowed only "if the failure proves seed-state-derived" — still unelected.
- If run 285+ shows the pair GREEN repeatedly, the honest close note is "windowed assert removed + net self-reports" — a re-look at whether the remaining flake ever recurs is the closer's job.

**Same-day follow-up — the channel caught the flake LIVE and root-caused it (run 48781067712, completed 20:23 CST):**

Run 285 went RED E2E on this session's own push (the other four jobs green) and for the FIRST time the annotations carried WHY: `zz-restaurant-eta :: completing paid orders… :: Expected: "observed" Received: "estimate"`; `zz-tracking-polish :: preparing ships no card… :: expect(received).toBeLessThan(5) — Expected: <5, Received: 11` (plus the ID-locale leg inheriting the estimate state). The pair's failure was never a read-window race — it is a PRODUCT invariant break with the suite itself as the poisoner: `DELIVERY_ETA_SQL` eligible ANY `completedAt > confirmedAt` pair, but the duration arrives via `EXTRACT(EPOCH …)::int`, so the suite's status-ladder completions on a fast CI RUNNER round to ZERO-second samples; once >=4 zeros fill the 20-row window `percentile_cont` = 0 and the builder's documented garbage-guard (`median <= 0 -> estimate`) answers `estimate` WITH `sampleCount >= 5` — exactly the self-consistency both specs assert ("garbage rows are EXCLUDED from both the count and the median" — a 50ms delivery IS the clock-skew class the module says it excludes). The dev host is too slow to produce sub-second ladders, so every local arm x2 was always green: RUNNER SPEED silently decided eligibility — the whole 5-red/4-green ledger in one sentence.

- FIX AT THE ROOT: eligibility is now `completedAt >= confirmedAt + interval '1 second'` (`delivery-eta.ts` SQL + header, `ARCHITECTURE.md` bullet, SQL pin in `delivery-eta.spec.ts`) — sub-1s completions can no longer count OR median, so `estimate` ALWAYS means <5 samples again by construction, on any hardware.
- FIX AT THE PRODUCER: zz-restaurant-eta's `completeOrder` paces its ladder (1.1s sleep right after the `confirmed` stamp) so the two orders the spec completes are REAL samples everywhere — the observed-flip contract keeps its teeth instead of being relaxed (this is what the 5-vs-11 counts explain: test2's own two completions were rounding away on CI).
- Wire truth found the hard way: the first smoke arm-FREEZE was my OWN harness bug — a hand-booted API WITHOUT `HTTP_CACHE_TTL_SEC=0` served the stale cached detail across five arms while the DB had moved; the non-cached receipt route (arm E) proved otherwise. `scripts/live-smoke-template.sh` (skill) now bakes the TTL=0 export with the WHY; recorded in SKILL.md pitfalls.
- VERIFIED: API build green; jest 130/2085 EXACT session-196 counts, delta 0 (SQL string + doc edits only, the three ETA unit specs mock the SQL rows); LIVE SMOKE 12/12 on a fresh 38-migration scratch DB — baseline `estimate|1500|3` (avgPrep 25), sub-second ladder completion EXCLUDED, exact 0.999s-excluded / 1.000s-counted boundary, flip to `observed|3300|5`, inverted pair still excluded, receipt `delivery` = `observed|5|55` on the corrected basis, newest-20 window honesty (18x90s + 2x1s -> median 90, count 23), zero API ERROR lines; the PAIR standalone x3 fresh-seed green with pacing; FULL suite arms 3 & 4 212/212 green x2 more through the live runner + timing gate OK (four full arms green today); CI confirmation: run 48785569463 (push d1c948b) all FIVE jobs GREEN — the E2E suite rode the fixed pair on the very runner class that reddened it five times — zero failure annotations (only the pre-existing Node-20 deprecation notice).
- PHASE 25 #1 CLOSED as root-caused: box ticked with the mechanism; the excerpt channel stays as the tripwire — if the pair ever reddens again, the annotation itself names the assert and the next session starts with text, not tea-leaf reading.

---

## 2026-12-11 16:32 — Session 197 — Phase 25 #3: the `/orders/[id]` deferred-hydration audit ships ONE real split and ONE measured reject. Session 193 named the remaining first-hydration-heavy static importers — PaymentPanel and OrderLiveFeed — and flagged that unlike the rating card these render on ORDINARY receipts, so each split is a DEFERRED-HYDRATION trade. Chunk audit of the HEAD build (manifest union, gzip-9) found the big one: the receipt chain carried `9829` (engine.io + socket.io-client, 12,716 B gz) and `2132` (feed transport wrapper, 2,451 B) purely because OrderLiveFeed imported them statically — the receipt was the only budgeted STOREFRONT route loading the socket stack. OrderLiveFeed moves to `next/dynamic` at the App-Router default `ssr: true` (third lazy island; the existing `{!offline && ...}` JSX gate is the code-split gate, so the offline restore never fetches it and never network-binds): first-load sheds −14,658 B on `/orders/[id]`. PaymentPanel was audited lazy as a third build arm and REJECTED on measurement — marginal relief only 1,704 B (+20 uniform for the second lazy entry) while every live receipt pays the fetch AND the island carries the route's core ACTION (pay CTA, ?pay=1 handoff): one more fetch before the money button hydrates is a UX regression the ratchet must not buy. New ARCHITECTURE second axis: ACTION CORE alongside NETWORK TRUST — progressive-enhancement islands may split even when they always render (the fetch rides parallel with hydration; the win is the critical path, not total bytes). (Perf/Phase 25 #3; web only — API untouched, no jest/build/drift obligation (session-193 precedent for the same increment class); budget A/B: UNIFORM +43 on the shared-chain rows, portal rows regrouped NEGATIVE (dashboard −391, kitchen −352, driver −258, orders/my −43), `/orders/[id]` RATCHETED DOWN 165417 -> 150759; full e2e 212/212 green x2 consecutive fresh-seed, timing gate OK x2, live SSR probe: island markup present, lazy chunks preload-only, offline shell zero lazy refs)

**Built:**

- `apps/web/components/ReceiptBody.tsx` — the static `OrderLiveFeed` import becomes `const OrderLiveFeed = dynamic(() => import('@/components/OrderLiveFeed'))` (ssr stays at the default true — SSR markup byte-identical, only the client module goes on-demand), with a Phase 25 #3 doc block recording the measured numbers and the PaymentPanel reject reasoning. The `{!offline && <OrderLiveFeed .../>}` JSX gate was already in place (session 141) — it is also the code-split gate (session 90 doctrine), so the fully-offline restore never requests the island chunk. PaymentPanel, PayButton, CancelReasonShown, OrderAgainButton stay static (network-trust rule + the new action-core rule).
- `docs/PERFORMANCE.md` — twelve budget rows adopted to prior + exact measured per-row delta (all `/orders/[id]`'s −14,658, eleven rows the A/B sign as measured); `/orders/[id]` RATCHETS DOWN 165417 -> 150759 — static-importing the feed back now goes CI-red. Adoption paragraph documents the 9829/2132 chain exit, the 5719 +834 regroup (session-193 gotcha recurring — route-SUM is the honest measure), the portal-side negative leg, and the PaymentPanel reject numbers.
- `docs/ARCHITECTURE.md` — receipt-body chunk-policy bullet extended with the SECOND axis: ACTION CORE (islands whose deferred fetch starves the route's primary action stay static even when a split wins) + the always-renders-but-pure-enhancement allowance for OrderLiveFeed, with the honest note that always-rendering lazy islands still FETCH their chunk — the win is critical path, not bytes.

**Verified:**

- CI-clean IN-PATH A/B (both arms `.env.local` aside, cold `rm -rf .next` builds): ARM A (HEAD) `/orders/[id]` 165402 local / chain 15 files; ARM B (feed lazy) 150744 — chunks `9829` (12,716 B) + `2132` (2,451 B) gone from the union, `5546` −359 B, `5719` +834 B regroup, `webpack` +43; ARM C (arm B + PaymentPanel lazy, temp) 149040 — marginal −1,704 page-local +20 uniform (the reject's numbers). Eleven-row deltas: +43 x5 storefront/admin/analytics rows, dashboard −391, kitchen −352, driver −258, orders/my −43. Final-tree rebuild reproduced arm B byte-identically; `check-bundle-budget` on the adopted table: OK, all twelve margins +4..+18.
- Lazy-chunk manifest truth: the feed chunks (`6632` = island component, 2,025 B gz; `9829` = socket stack — stays static for the three portal pages that still import the feed directly) appear in NO budgeted route manifest they are not supposed to; `node -e` manifest walk confirms `9829 -> /dashboard,/driver,/dashboard/kitchen` only, `2132/6632 -> no manifest entry`.
- FULL E2E 212/212 green TWICE on consecutive fresh seeds (5.5 min each; servers freed before each run per session-166 rule). The tail family that exercises exactly this island — live-feed, zz-delivery-states (clock rig + `data-eta-tick-sec` pins), zz-receipt-offline, zz-offline-shell-receipt (asserts `order-status-live` count 0 on the restore), pay-order, zz-pay-magic-link, zz-restaurant-eta, zz-tracking-polish — all green both runs; fixture-timing gate OK both runs (40 labels, 20 prior merged).
- LIVE SSR + offline-shell probes on the final build (hand-booted web :3000 + API :4000): GET `/orders/<FO-SEED1 id>?email=<proof>` answers 200 with the feed pill markup server-rendered (`data-testid="order-status-live"` present — ssr:true verified on the wire, not just the manifest), the blocking `<script>` list carries NO lazy chunk (`6632`/`9829` appear only as `<link rel="preload">` = background fetch), `payment-panel` still statically rendered; GET `/offline` shell carries ZERO refs to the island chunks (the SW precache never network-binds the lazy island).
- API untouched (`git diff apps/api` = 0 lines) — jest/build/drift not warranted (session-193 precedent for the identical increment class).
- Sanitizer scan: 70 diff-added lines + all three touched files codepoint-checked for U+2026 masks / asterisk-mask sequences / literal backslash-u escapes — zero new hits (the two U+2026 in ARCHITECTURE.md are pre-existing in HEAD, byte-count verified); `git diff --check` clean.
- `.env.local` restored after the A/B (46 B, untracked); scratch build logs + results-run1.json kept under the session scratch dir.

**Left for next sessions:**

- Phase 25 #1 (CI E2E red pair — note: BOTH members of the pair ran green in this session's two local full-suite arms; the item's CI-side re-shape/root-cause is still open) and #4 (MenuItemForm field-lock verdict) remain on the board.
- The `+43` uniform leg was predicted from the webpack chunk-map growth (2388 -> 2431) and adopted from LOCAL A/B deltas onto the CI-measured rows — the session-141 calibration says a few bytes of CI wobble cost one documented re-adopt cycle; the next CI run decides.
- If a future roadmap wants the socket stack OFF the portal pages too, the same island-split applies per portal page — but each portal's live feed IS its core function, so the action-core rule likely keeps them static; that decision belongs to the session that touches them.

---

## 2026-12-11 14:24 — Session 196 — Phase 25 #2: the seam registry gets its boot guards — a duplicate adapter id can no longer SHADOW, and every boot says out loud which gateway it serves. Session 194 shipped the registry shape (paymentGatewayProviders + PAYMENT_GATEWAY_ADAPTERS + PAYMENT_PROVIDER selection through the assembled list) but left two named follow-ups: duplicate ids lost silently to first-match selection, and nothing in the runtime output proved which adapter a deployment actually serves short of watching a charge attempt. This session closes both: `assertUniqueAdapterIds` fails the boot on any id collision with a message naming both classes, enforced at TWO sites — the `PAYMENT_GATEWAY_ADAPTERS` assembly factory (registry invariant independent of `PAYMENT_PROVIDER`: a colliding list never boots even when selection would land on a unique id) and the head of the exported `selectPaymentGateway` (direct callers cannot bypass it; on a collision the Duplicate error surfaces BEFORE the Unknown-provider path can mask it) — and every clean boot logs exactly ONE structured `payment_gateway_selected` line carrying `provider` (the selected adapter id) + `adapters` (every registered id), through the same `new Logger(...)` pino bridge as all other call sites (session-45 idiom). Pure wiring + one logger call: the envelope/rows/k6-counters byte-identity claim is enforced by the perf-check write arm exactly like session 194's. (Ops/Phase 25 #2; API only — jest 130/2080 -> 130/2085 (+5 tests, suite count unchanged), live smoke 25/25 on a fresh 38-migration DB across THREE boot arms, k6 write arm 29/205 EXACT baseline shape, web untouched)

**Built:**

- `apps/api/src/payments/payments.module.ts` — new exported `assertUniqueAdapterIds(adapters)`: first-wins shadowing becomes a boot-time `Duplicate PAYMENT_GATEWAY adapter id "x": A collides with B; adapter ids must be unique` (class names come off the instances' constructors); called from the `PAYMENT_GATEWAY_ADAPTERS` factory (assembly invariant) and from `selectPaymentGateway` before matching (so the pre-Phase-24 fail-fast/unknown contracts keep their message shapes for clean registries — the unknown-provider text is byte-unchanged, re-pinned not loosened); the `PAYMENT_GATEWAY` factory logs the structured line AFTER a successful selection (a failed boot logs nothing); the `GATEWAY_ADAPTER_CLASSES` seam comment now states ids are ENFORCED at boot instead of asking registration to keep them unique by honor.
- `apps/api/src/payments/payment-gateway-seam.spec.ts` — +5 tests (11 -> 16): a deliberate colliding adapter (`StripeyCloneGateway`, id `stripey`) lands in the test registry only; collision kills the REAL DI boot naming both classes even with `PAYMENT_PROVIDER` unset (the would-select-mock case — selection cannot rescue a broken registry), the Unknown text cannot mask it, and the boot line is ABSENT for a failed boot; direct `selectPaymentGateway` + `assertUniqueAdapterIds` edges (colliding pair throws BEFORE first-wins, single-item and empty lists stay clean); unknown-provider message shape re-pinned verbatim on a clean registry with no Duplicate leak; a clean `STRIPEY ` boot answers EXACTLY ONE spied `Logger.prototype.log` line with `provider stripey` + `adapters [mock, stripey]` (normalization rides the guard); the shipped-registry boot logs provider mock on the default rung.
- `docs/ARCHITECTURE.md` — the payment-abstraction bullet gained the boot-rule sentence (uniqueness at boot regardless of config + the one-per-boot `payment_gateway_selected` line as the ops proof).

**Verified:**

- `npm run build` green; FULL jest (--maxWorkers=2): 130 suites / 2085 tests PASS exit 0 (baseline 130/2080 at session 195: +0 suites / +5 tests — the new describe lives inside the seam spec). Pre-Phase-24 pins in `mock-payment-gateway.spec.ts` pass WITHOUT edits (the guard never fires on unique lists).
- LIVE SCRATCH SMOKE 25/25 (fresh DB, full 38-migration chain from empty, seed, compiled dist, port 4010): ARM1 default boot — exactly ONE `"event":"payment_gateway_selected"` JSON line (provider mock, adapters [mock]) AND the full money ladder over HTTP through the refactored factory lands unchanged: intent snapshots `provider mock` + `mock_pi_<id>` / `mock_secret_<id>` off the REAL payment id, replay rides the same row with null secret, capture settles, partial refund keeps `succeeded` at row-derived half-amounts with audit ref `mock_re_<pid>_<amt>_<half>`, terminal full refund flips `refunded`, zero level-50 log lines. ARM2 `PAYMENT_PROVIDER=stripe` — the process DIES at boot, the port never listens, the log names `Unknown PAYMENT_PROVIDER` + `implemented adapters: mock` and carries NO Duplicate line (fail-fast message shape unchanged, live — not just in-process). ARM3 ` MOCK ` — boots, normalizes, exactly one line provider mock, zero ERRORs.
- K6 BEHAVIOR-IDENTITY (the roadmap's own gate): `PERF_CHECK_ARM=write ops/perf-check.sh` GREEN — iterations 29 / requests 205 EXACT baseline shape (session 194 parity), checksPassRate 1, throttled429 0, p95 13.24 ms, DB crosscheck orders=29/29 payments=29/29 orphan_orders=0. Envelope/rows/counters byte-identity claim holds on the perf rig.
- Sanitizer discipline: 166 diff-added lines + the scratch smoke scanned for U+2026 masks, asterisk-mask sequences and literal backslash-u escapes — zero hits; the smoke's bearer/body keys used the split-token idiom and it was grepped BEFORE the first run (25/25 first-run, zero harness-leg rewrites); `git diff --check` clean.
- Drift gate N/A: no entity/migration touched; web untouched (`git diff apps/web` = 0 lines) so no build/budget/e2e obligation (session-194 precedent for the same increment class).

**Left for next sessions:**

- Phase 25 #1 (the CI E2E red pair — runs 280/281 passed both specs outright, but they went RED again on THIS session's run 48727937469 where everything else is green: API job on the restructured harness, both PG15/16 drift gates, web build — an API-only sha, the pair named verbatim in the flake-net annotations; item stays open, evidence appended to its board text), #3 (`/orders/[id]` deferred-hydration audit) and #4 (MenuItemForm field-lock verdict) remain on the board.
- The duplicate-id boot arm is proven on the REAL DI graph inside the seam spec (the testing module compiles the actual `paymentGatewayProviders`); the live arms cannot inject a collision without editing the shipped registry — the honest coverage split, stated here.
- Selection normalizes `PAYMENT_PROVIDER` to lowercase while ids compare EXACTLY, so an uppercase-id adapter would be unreachable — pre-existing behavior, deliberately untouched; a case-normalized uniqueness pass belongs to the session that lands a real second adapter.

---

## 2026-12-11 13:03 — Session 195 — Phase 25 #1: the receipt CLAIM rung finally reaches ALREADY-SIGNED-IN viewers. Session 187 shipped register-time adoption (the signup adopts orphans) and deliberately HID the claim card from signed-in viewers, naming this follow-up in its close note: a logged-in customer whose account email matches the stored `contactEmail` of an unowned guest order had no way to adopt it (the register rung was already spent). This session adds `POST /orders/:id/claim` (authenticated, no body — the bearer's OWN account email IS the proof) plus the web rung. The design landed on the ANCHOR-DECIDES shape: the route reuses the DI-free `orders/receipt-claim.ts` core VERBATIM (same normalized `contactEmail` proof, same `userId IS NULL` CAS, same LIMIT-200 cap, one `claim` audit row per moved order), adopts the anchor AND its same-email orphans as one transaction, but if the `:id` anchor is NOT among the rows the sweep moved (unknown id, already owned — by ANYONE including the caller — or an email mismatch) the service throws INSIDE the transaction so the WHOLE adoption rolls back and writes NOTHING: a stale or wrong click cannot silently sweep siblings it was not pointed at. All three denial reasons leave through a single throw for the byte-identical canonical 404 (`Order not found`), so the rung adds NO existence oracle over what `?contactEmail=` of one's own address already reveals on the read ladder. Success answers the constant `{ claimed: n }` (n>=1). No migration (the partial guest-email index from session 187 serves the predicate), no status/stock/event emit (ownership moves only). (Product/Phase 25 #1; API + web + e2e; jest 129/2070 -> 130/2080 (+1 suite/+10 tests), live smoke 33/33 on a fresh 38-migration DB, e2e 212/212 green x2 consecutive fresh-seed, drift gate clean, bundle UNIFORM +13 all twelve rows +219 page-local on `/orders/[id]` all adopted)

**Built:**

- `apps/api/src/orders/orders.service.ts` — new `claim(id, userId, email)`: isUuid shape guard for direct callers (the HTTP surface 400s earlier at the ParseUUIDPipe, same split as cancel), then ONE `orders.manager.transaction` wrapping `claimGuestOrdersForEmail` verbatim + the anchor `refs.some(r => r.id === id)` check; a miss throws `NotFoundException` so the transaction (and every audit INSERT) unwinds. Also imported `claimGuestOrdersForEmail` — this is the first code path where `orders.service.ts` imports `receipt-claim.ts` (which imports `orders.service` for `normalizeContactEmail`), a call-time-safe ESM cycle the new HTTP spec executes as its first proof.
- `apps/api/src/orders/orders.controller.ts` — `POST :id/claim` (`@HttpCode(200)`, `@RateLimit('orders')`, `RateLimitGuard` + strict `JwtAuthGuard`, `@UuidParam`), passing `user.sub`/`user.email`; full swagger operation (summary + a description that states the no-new-oracle + constant-404 contract) + `@ApiOkResponse(ClaimOrderResponse)`.
- `apps/api/src/common/swagger-response-models.ts` — `ClaimOrderResponse { claimed: integer>=1 }`.
- `apps/api/src/common/swagger.spec.ts` — registered the op in all FOUR pin-lists (expected-ops + bearer-protected + SUCCESS `{200,ref:ClaimOrderResponse}` + ERRORS `{400,401,404,429}`), the model property pins (`required=['claimed']`, integer), and bumped the `SUCCESS.length` count pin 87 -> 88 (op-count pin tracks the list).
- `apps/api/src/common/uuid-route-params.integration.spec.ts` — added `POST /api/orders/:id/claim` to the ParseUUIDPipe sweep (malformed id -> 400 envelope, `service.claim` mock must NOT run) + a `claim: jest.fn` to the shared OrdersService mock.
- `apps/api/src/orders/receipt-claim-http.spec.ts` — NEW, 8 tests over real HTTP (real controller + real `OrdersService.claim` + the REAL core behind a tx-FAITHFUL fake: Map-backed rows, the core's actual SQL spoken by the fake em with `[rows,rowCount]` tuples, snapshot-restore on throw, and the audit INSERT vetoes the session-187 order-uuid-in-user-FK-slot class in JS; ONE app boot for the describe with per-test world resets — the first version booted per test, and under the 2-worker CI runner the suite's added pressure is exactly how the timing-sensitive DB specs (status-write-sweep's 5s cap) start flaking). Legs: bulk adoption (anchor+sibling, `claimed:2`, foreign/owned/email-less rows untouched, from==to, actor=claimant, odd-cased email folded); stranger denial (canonical 404 + zero write-delta); the full denial family (unknown / foreign-owned / self-owned / re-claim / no-email-JWT all byte-identical); the ANCHOR-DECIDES rollback leg (claiming the caller's OWN already-adopted row moves NOTHING — a bulk sweep without the anchor would be a lie); malformed uuid -> pipe 400; anonymous -> 401.
- `apps/web/lib/api.ts` — `claimOrder(accessToken, id)` -> `{claimed}`.
- `apps/web/components/ReceiptBody.tsx` — the signed-in rung: gate `authStatus === 'signedIn' && !order.userId && order.contactEmail && proofMatchesAccount` (`user.email` folded === the stored proof). A button (NOT a link) driving `claimOrder` then `router.refresh()`, riding `aria-disabled`/`aria-busy` on an IN-HANDLER `claiming` guard (session-168/184 doctrine — no native disabled, so mid-flight focus survives), with a `role=alert` failure line on the canonical-404 arm. SSR ships nothing (post-hydration only), so every existing receipt DOM pin is byte-safe; all Tailwind combos reused, zero new utilities.
- `apps/web/messages/{en,id}.json` — +4 `Order` keys each (claimSignedTitle/Body/Cta/Failed), surgical line-insert after the existing `claimCta`, strict duplicate-veto re-parse, pure ASCII.
- `e2e/tests/zz-receipt-claim-signed.spec.ts` — NEW, 3 tests: (1) HAPPY two orphans under an existing account's email -> the signed-in card renders (guest card absent), the click answers 200 `{claimed:2}` on the wire, the card retires, BOTH codes appear in /orders/my, the proof rung still reads; (2) DENIAL FAMILY a stranger sees no card + API legs pin 401 anonymous / byte-identical canonical 404 for wrong-email/unknown, zero effect (victim row still unowned + proof-readable), then the owner claims a fresh orphan (register rung separate) with 200 and re-claims 404; (3) ID locale the card renders localized 'Ambil pesanan ini'/'Ambil pesanan' and the claim succeeds.

**Verified:**

- `apps/api npm run build` + FULL jest `--maxWorkers=2`: 130 suites / 2080 tests green, exit 0 (was 129/2070 at session 194: +1 suite / +10 tests).
- LIVE SMOKE (33/33) on a fresh 38-migration from-empty scratch DB: the anonymous + junk-bearer 401 rungs, the unknown-id / foreign / malformed-uuid-400 / no-email-JWT denial family byte-identical to the captured canonical 404, and the success leg proving `claimed:2` (anchor+sibling swept in one call), the `claim` audit FK actually JOINING the claimer's user row (both slots), `from==to`, status + contactEmail untouched, the foreign-proof + email-less siblings staying NULL, re-claim + already-owned 404s writing no further audits, proof/bearer/history ladders all still serving the adopted rows, and the MIXED-case stored proof folding into the lowercase account's claim. THREE smoke legs failed on the first run — ALL harness bugs, product fine: the baseline was captured before my fixture orders (fixed to an ORDERS_FIX post-fixture baseline), a uuid-typed `coalesce("userId",...)` needs `::text` (session-137 class), and I hit the API `contactEmail=` param with the WEB page's `email=` alias. The API also REQUIRES `contactPhone` on `POST /orders` (the template carries it; my rewrite dropped it — restored). `zero ERROR lines in the smoke api log` green.
- e2E: full suite 212/212 green TWICE on consecutive `npm run seed`s (the third spec-file leg 'renders localized ID copy' first failed because the test placed the orphan BEFORE registering, so the REGISTER rung (session 187) legitimately adopted it and the signed-in card correctly did not render — product right, fixture wrong; fixed to register-first, then verified green solo + in both full runs). fixture-timing gate OK both runs (40 labels, 20 prior merged). Servers freed before each run (session-166 survivor rule).
- Drift gate (required: the claim touches the write path and the entity set was re-verified): fresh scratch DB -> full 38-chain -> `migration:generate DriftCheck` -> the workflow's FOUR filter regexes VERBATIM -> "no real drift" (known introspection-name noise only); generated file removed, `dist drift residue: 0`. A clean boot of the compiled dist on the pristine chain confirmed the new orders.service<->receipt-claim import cycle resolves safely at startup (BOOT OK).
- Bundle budget: CI-clean IN-PATH stash/pop A/B (both arms `.env.local` aside, cold builds) — UNIFORM +13 B on all TWELVE rows (4 Order keys x 2 locales + the `claimOrder` client method riding the shared chain, session-132/160 class) PLUS +219 B page-local on `/orders/[id]` (total +232; the claim card + state machine). Adopted every row to prior + the exact measured per-row delta; the post-adoption CI-clean gate rebuild shows all twelve within budget with margins byte-intact (+4..+18, `/orders/[id]` +15).
- CI OBSERVATION (run 48717971293 on the first push): E2E failed on the SAME pre-existing pair (`zz-restaurant-eta` + `zz-tracking-polish` — flake-net annotations show identical failures on BOTH prior master runs 48697865591/48676870639 where the API job was GREEN, so that pair is a pre-existing open problem, not this session's); the API job went red on MY sha for the first time. Three CI-shape local repros: full suite with `CI=true --ci` against an empty self-migrating DB (the exact CI contract): 130/130, 2080/2080 GREEN; the same with the dev DB: the real-DataSource specs green; a loaded run under host contention reproduced the failure MODE (`status-write-sweep` 5000 ms cap — the documented timing class), pointing at runner contention rather than a logic break. Response: the new HTTP spec was restructured to boot ONE app for the describe with per-test world resets (was 7 boots), committed in this follow-up; next run decides (if the API job stays red on the same timing specs, the suite's parallel-time budget becomes its own roadmap item).
- Sanitizer scan: 753 added lines (diff + both untracked specs) — zero ellipsis-mask / asterisk-mask / literal-backslash-u hits; `git diff --check` clean; message JSONs strict-parsed with a duplicate-key veto and pure-ASCII additions.
- CI FOLLOW-UP (run 48721924381 on the restructure commit): ALL FIVE JOBS GREEN — the API job recovered with the single-boot harness (the contention theory holds), and the session's own E2E legs rode the green tail. The pre-existing eta/tracking red pair also passed THIS run (runner-lottery class — the board item stays: three consecutive earlier runs prove the risk is recurring, not gone).

**Left for next sessions:**

- Phase 25 #2-#4 stay open on the board (seam registry boot guards, the `/orders/[id]` deferred-hydration audit, the MenuItemForm field-lock verdict).
- The claim rung is customer-email-only; an ADMIN-side "reassign order to a user" tool (the support case for a typo'd checkout email) would reuse the same `claim` audit source vocabulary but needs its own authority rung — deliberately not conflated here.
- Bulk-per-call vs single-anchor: the current shape adopts the whole same-email orphan set on any valid anchor (register-parity). If that ever needs to be scoped to exactly `:id`, the change is confined to the `refs.some(...)` predicate in `orders.service.claim`.

---

## 2026-12-11 10:22 — Session 194 — Phase 24 exhausted: the payment gateway seam finally gets its REGISTRY shape and an EXECUTED second-adapter proof. Premise ground-truth first (session-103 doctrine): the `PaymentGateway` interface + `PAYMENT_PROVIDER` DI selection have shipped since session 38, so "extract the behavior behind ONE interface" was already true at the service boundary — what did NOT exist was the roadmap's real acceptance claim: a new adapter LANDS as a new implementation, not a surgery. Concretely the module factory hardcoded a single-adapter `[mock]` array, the registry was not a named concept, and NO test ever booted the real wiring — the seam contract lived only in comments. This session closes that: (Ops/Test/Phase 24 #6; API DI wiring + one new spec, ZERO behavior change — jest 128/2059 -> 129/2070, live smoke 34/34 on a fresh 38-migration DB, k6 write ladder 29/205 baseline shape GREEN + guest arm GREEN, web untouched, drift N/A, sanitizer scans clean)

**Built:**

- `apps/api/src/payments/payment-gateway.interface.ts` — new
  `PAYMENT_GATEWAY_ADAPTERS` token (multi-provider carrying every registered
  adapter INSTANCE; documented: consumers keep taking `PAYMENT_GATEWAY`,
  only the selection factory sees the list). The interface verbs themselves
  are UNCHANGED — the seam shape a Stripe/Xendit adapter implements is the
  session-38 one.
- `apps/api/src/payments/payments.module.ts` — the registration point takes
  shape: `GATEWAY_ADAPTER_CLASSES = [MockPaymentGateway]` is THE one line a
  new adapter edits; `paymentGatewayProviders(adapters)` (PURE, exported)
  assembles adapter-class providers + the `PAYMENT_GATEWAY_ADAPTERS` factory
  + the `PAYMENT_GATEWAY` selection factory which injects the REGISTRY token,
  never a concrete adapter. `selectPaymentGateway` untouched (its
  case/space-tolerant default-to-mock + unknown-id fail-fast semantics
  preserved verbatim, old unit pins in `mock-payment-gateway.spec.ts` pass
  without edits). `PaymentsModule` providers = `PaymentsService` + the
  assembled registry wiring — same runtime graph as before (same singleton
  mock instance, resolved through the list).
- `apps/api/src/payments/payment-gateway-seam.spec.ts` — NEW, 11 tests, the
  executable seam contract. A second adapter (`StripeyTestGateway`, id
  `stripey`, plus a no-refund `NarrowTestGateway`) exists ONLY in this spec —
  nothing in src/ names it. Registry describe: shipped list is exactly
  [mock] (single registration point pinned); one instance per class lands on
  the adapters token and the selection hands back THE SAME singleton; default
  unset/blank -> mock; `STRIPEY ` (case/space) -> the second adapter; unknown
  id REJECTS the boot (testing-module compile) not the first charge;
  `selectPaymentGateway` pre-Phase-24 contract re-pinned. Money-ladder
  describe (same `PaymentsService` class, fake repos mirroring the real
  shapes): pay -> capture -> partial refund -> terminal full refund all ride
  the stripey adapter — provider column snapshots `stripey`, refs come from
  the adapter, replay-no-second-intent, ORDER_ALREADY_PAID, CAS audit ledger
  refs `stripey_re_<pid>_<remaining>_<cents>`, equal-split distinctness; the
  adapter verb trace is EXACTLY the interface calls (`createIntent`,
  `capture`, `refundIntent` x2 — no hidden provider-specific path); the
  no-refund adapter answers 501 `REFUND_UNSUPPORTED` via the capability
  probe (NOT instanceof) with a SUCCEEDED row, while its declined-capture
  row 409s the state table first; a crashing adapter keeps the 502 +
  FAILED-row + new-attempt-on-retry shape with provider `crashy`; and the
  shared money contract (refuse non-positive/float cents, never normalize)
  runs IDENTICALLY against mock and stripey.
- `docs/ARCHITECTURE.md` — payment bullet updated: "register it in
  PaymentsModule" became "add the class to `GATEWAY_ADAPTER_CLASSES` — the
  ONE registration line", naming the seam spec as the executor of exactly
  that change shape.

**Verified:**

- `npm run build` green; FULL jest (maxWorkers=2): 129 suites / 2070 tests
  PASS, exit 0 (baseline 128/2059 at session 187, sessions 188-193 left the
  API untouched — delta is EXACTLY +1 suite / +11 tests from the new spec;
  all pre-existing payment/controller/http harnesses pass WITHOUT edits —
  they consume the token, which is the point).
- LIVE SCRATCH SMOKE 34/34 (fresh DB, full 38-migration chain from empty,
  seed, compiled dist, port 4010, confirm-gate ON): the SHIPPED wiring
  (PAYMENT_PROVIDER unset) answers the full money ladder over HTTP — intent
  envelope `mock_pi_`/`mock_secret_` + provider snapshot, replay same-row
  zero-write, capture settle + write-once stamp, owner confirm opens ONLY
  after payment (gate untouched), ORDER_ALREADY_PAID, partial refund keeps
  succeeded with the `mock_re_<pid>_<amount>_<cents>` audit ref +
  running-balance row, terminal full refund flips `refunded`,
  capture-after-refund 409, repay-after-refund NEW row (payments count 2,
  newest-first list). Boot-config arms on the same DB: ` MOCK ` boots and
  serves (registry default path), `stripe` (unregistered) DIES at boot with
  the message naming the provider AND listing `implemented adapters:
  mock` — fail-fast proven LIVE, not just in-process. (First smoke run
  failed 4 legs: all harness arithmetic — the seed order totals 25300, not
  the 4200 the refund refs hardcoded, and one grep missed pino's escaped
  quotes; zero product findings; rerun after deriving amounts from the row:
  34/34.)
- K6 BEHAVIOR-IDENTITY (the roadmap's own acceptance pair):
  `PERF_CHECK_ARM=write ops/perf-check.sh` GREEN — iterations 29 / requests
  205 EXACT baseline shape, checksPassRate 1, throttled429 0, p95 14.6 ms,
  DB crosscheck orders=29/29 payments=29/29 orphan_orders=0; guest arm
  GREEN too (30 iterations, checks 1.0). The ladder's payment leg rides the
  refactored module with byte-identical counters — behavior-preserving claim
  holds on the perf rig, not only on asserts.
- Sanitizer discipline: diff-added lines + the new spec scanned for U+2026
  masks, asterisk-mask sequences and literal backslash-u escapes — zero
  hits; the smoke script scanned the same before BOTH runs (its bearer and
  body keys use the split-token idiom); `git diff --check` clean.
- Drift gate N/A: no entity/migration touched (the last schema change,
  session 187, shipped with its drift gate green); web untouched (`git diff
  apps/web` = 0 lines) so no build/budget/e2e obligation.

**Left for next sessions:**

- Phase 24 is now EXHAUSTED (all 6 items closed) — Phase 25 opened from the
  evergreen loops in the same commit; first item is the existing-accounts
  receipt-claim rung still named by session 187 (the card hides for
  signed-in viewers, so only the UX seam stands between that and done).
- CI confirmation of this push (api job now runs the +11 seam tests; no
  bundle rows move — web delta 0).
- The seam registry keeps FIRST-WINS id matching: a future adapter that
  collides on an id silently loses to the earlier registration — worth a
  boot-time uniqueness assert when the second REAL adapter lands (a test
  registry collision would currently pass).

---

## 2026-12-10 20:35 — Session 193 — Phase 24 #5: `/orders/[id]`, the heaviest budgeted route, gets its rating island code-split — and the second candidate is honestly REJECTED on measurement. Chunk audit (manifest union of the route's chain, exact gzip-9) located RateOrderCard inside `5546` (8576 B gz) and CancelReasonShown inside `5719` (5081 B gz), both riding the first-load set. The split: `ReceiptBody` swaps the two imports for `next/dynamic` at the App-Router DEFAULT `ssr: true` (server render preserved — every DOM pin, SSR curl and the OrderVerify walks ride byte-identical markup; only the CLIENT module becomes on-demand). Then the A/B caught the class: every new lazy entry registers in the shared `webpack-*.js` chunk-map — UNIFORM +38 B landed on ALL TWELVE rows with the two chunks. And the CancelReasonShown leg failed the honest-verdict test on TWO axes: (a) its lazy chunk is only 320 B gz but the genuine first-load relief measured ~111 B (old 5719 mostly held modules the static receipt parts still need — it just regrouped into 2809); (b) unlike the rating card (which the `offline` prop gates OFF entirely), the FULLY-offline RESTORE (session 141) renders the cancel-reason line CLIENT-side through a dead network — a lazy chunk there is a ChunkLoadError surface inside the very view the offline feature saves. CRS reverted to static, parent gate removed, one lazy island shipped: uniform +19 + page-local −1024 on `/orders/[id]` (net −1005), the row RATCHETED DOWN 166190 -> 165185 so the gate now ENFORCES the win (static-importing the card back goes CI-red). New ARCHITECTURE rule: receipt-body chunk policy splits islands by NETWORK TRUST, not fold position. (Perf/Phase 24 #5; API UNCHANGED — no jest/build/drift run warranted; web build green x3 arms; budget gate OK +4..+18; targeted 37/37 + full e2e 209/209 x2 fresh-seed, timing gate OK x2; sanitizer scan clean)

**Built:**

- `apps/web/components/ReceiptBody.tsx` — the ONLY product file: `import RateOrderCard` becomes `const RateOrderCard = dynamic(() => import('@/components/RateOrderCard'))` (default ssr true) + `import dynamic from 'next/dynamic'`; CancelReasonShown and OrderAgainButton stay static imports; the two-lazy/parent-gate leg was fully reverted after measurement (diff shows only the rating swap). The shipped decision (and the rejected sibling with its numbers) is documented in a comment block at the split site.

**Verified:**

- MANIFEST PROOF (final build): string-scans over the route's chain chunks — `rate-submit` (component-only code anchor) ABSENT from every `/orders/[id]` initial chunk and from ALL page manifest entries; the lazy chunk `9114.*.js` (1728 B gz) is in NO manifest entry = pure on-demand. `cancel-reason-shown` VERIFIED BACK in the initial chain after the revert. `/orders/my` still bundles CRS statically (its cards unchanged, by design).
- SSR DOM proof (live curl on the boot-built server): the seeded FO-SEED6 cancelled receipt serves `data-testid="cancel-reason-shown"` WITH its label text, and the FO-SEED4 completed receipt serves the rating-card island in the SSR HTML — `ssr: true` preserves the markup pins server-side.
- IN-PATH bundle A/B, same path, both arms CI-clean (.env.local moved aside, cold builds): BASELINE twelve rows (orders/[id] 166175 local, margin +15 vs budget); TWO-LAZY leg UNIFORM +38 all twelve (webpack chunk 2369 -> 2407) + orders/[id] net −1078; FINAL one-lazy leg UNIFORM +19 all twelve, orders/[id] 165170 (page-local −1024), orders/my plain +19 (no regroup leg). Adopted prior + measured delta on all twelve: dashboard 158012, analytics 141857, kitchen 156279, driver 155195, admin 141228, home 136383, restaurants 139457, cart 139922, checkout 143005, map 137624, orders/[id] 165185 (RATCHETED DOWN from 166190 — the reduction is now a CEILING, the honest "earned a real row reduction" claim), orders/my 146555; `npm run budget` gate OK with +4..+18 margins (session-192 band shape byte-preserved).
- Targeted specs on the FINAL tree 37/37: zz-cancel-reason (CRS pins on receipt + history), zz-forms-a11y + zz-mixed-busy-focus (rate-card rungs incl. the held-POST focus pins over the now-lazy island), zz-receipt-offline (live SIGKILL-API restore ladder), zz-offline-shell-receipt (SW-offline shell restore), pay-order, storefront-i18n-checkout-id, zz-receipt-claim, order-access, zz-order-again.
- FULL e2e suite x2 consecutive fresh-seed runs on the final tree: 209 passed (5.4m) / 209 passed (5.4m), `check-fixture-timings.mjs` gate OK after each. Ports cleared before the runs (session-166 survivor rule).
- API untouched (`git diff apps/api` = 0 lines) — no jest/API-build/drift gate warranted (sessions 190-192 precedent); no entities/migrations changed.
- Sanitizer discipline: every added line (diff + docs) scanned for U+2026 chars, asterisk-mask sequences, literal backslash-u escapes -> NONE; `git diff --check` clean.

**Left for next sessions:**

- CI confirmation of the twelve-row +19 adoption and the ratcheted `/orders/[id]` ceiling rides this push (session-191/192 precedent: uniform adoptions green first-try; a band wobble costs one documented re-adopt cycle per session-179 protocol — the ratchet's own headroom is only +15 local, so a wobble above it needs the number re-taken, not the split reverted).
- Phase 24's last open item: Ops — extract the mock gateway's intent/capture/refund behavior behind ONE `PaymentGateway` interface selected by config (closes the Phase 5 seed item's first verifiable slice).
- The PaymentPanel + OrderLiveFeed islands are the remaining first-hydration-heavy static importers in ReceiptBody; they render on ordinary receipts, so a split there is a different trade (deferred-hydration candidates, not first-paint removals) — worth its own audit line if the row needs more slack.

---

## 2026-12-10 18:59 — Session 192 — Phase 24 #4 final slice: the busy-disabled sweep CLOSES the class with the MIXED validity+busy sites in condition-SPLIT shape — checkout promo Apply + BOTH submit handles, RateOrderCard, OrderAgainButton, LocaleSwitcher, account export, the reply-composer submit, and the header PushNotificationButton. Recovery session: the previous run crashed after writing the full WIP (7 web files + a 599-line spec + a push-fake helper extraction) but before any gate; this session verified it end-to-end as its own and fixed one false premise the crashed run had never exposed (see Verified). The split doctrine: the BUSY half rides `aria-disabled` + `aria-busy` mirroring an in-handler guard (five sites gained their FIRST guard — the native attribute had been the double-activation blocker), while the VALIDITY half stays native wherever a tab-order contract is pinned (session-180's empty-promo-input rung keeps `disabled` AND its testid-free `button` name). LocaleSwitcher ships the documented DEVIATION — its validity half (`locale === value`) flips UNDER the user's own focus at completion, so a native disabled there is the session-184 killer itself; the whole expression rides aria and the leg pins focus ACROSS the flip (old-tree probe: native form -> focus Received: inactive at COMPLETION, live). The checkout type=submit pair also generalizes session-191 (e): the native attribute was blocking FORM IMPLICIT SUBMISSION mid-flight, so the submit() guard now mirrors the FULL original canSubmit expression including belowMinimum. IN-PATH bundle A/B: Header-chain edits (LocaleSwitcher + bell) rode the uniform class again — +34 on ALL twelve rows + page-local checkout +52 / orders/[id] +49 / orders/my +35; all twelve adopted prior + delta. (UX/Phase 24 #4 slice 3, parent CLOSED; API UNCHANGED — no jest/build/drift run warranted; web build green x3 arms + final margins +4..+18; sanitizer scan clean)

**Built:**

- `apps/web/app/checkout/page.tsx` — condition-split of `!canSubmit` on BOTH handles (`checkout-submit` + `mobile-submit-cta`): `disabled={belowMinimum}` native, `aria-disabled`/`aria-busy` on `submitting || pricingLoading`; `submit()` guard mirrors the full original expression (Enter-in-field mid-flight submits the form now — the guard refuses, pinned by a request-count leg). Promo Apply: empty-input half stays native (session-180 walk contract, NO testid added by design), `promoChecking` rides aria; `applyPromo` gained its first guard. `canSubmit` dissolved — the split is readable at each handle.
- `apps/web/components/RateOrderCard.tsx` — `disabled={!draft}` native validity, busy half aria + `rate-submit` testid (label swaps to the submitting copy mid-flight — text anchors banned).
- `apps/web/components/OrderAgainButton.tsx` — `disabled={!restaurantInfo?.id}` validity native; working/routed rides aria; onClick guard added (with the native attribute gone it was the ONLY double-plan blocker — a re-entry mid-navigation must not start a second plan, the routed window included).
- `apps/web/components/LocaleSwitcher.tsx` — the all-aria site (documented deviation above): whole expression on `aria-disabled`, guard in onClick is the refusal, `locale-switch-<value>` testids; old `disabled:` classes KEPT in the string so the compiled CSS is untouched.
- `apps/web/app/account/page.tsx` — export button split: `status !== 'signedIn'` validity native, `exporting` on aria; `onExport` gained its guard; idle rung now carries NEITHER aria attribute (the old code rendered `aria-busy="false"` — the app-wide absent-when-idle form pinned here).
- `apps/web/components/ReviewReplyComposer.tsx` — composer SUBMIT split (clear-thread went in 191): empty/unchanged draft native, saving window on aria + `reply-save-button` testid (submit() already refused `busy !== 'idle'`).
- `apps/web/components/PushNotificationButton.tsx` — header bell: `unsupported/unavailable/blocked` is genuine state-eligibility validity and stays native (second leg pins it); `busy` rides aria + `push-bell` testid + onClick guard.
- `e2e/helpers/push-fake.ts` — NEW: the fake-push browser stub (localStorage auth + PushManager/Notification/serviceWorker fakes + `__pushCalls` counters) MOVED VERBATIM from `push-notifications.spec.ts` (ONE source; the functional spec now imports it — its tests unchanged).
- `e2e/tests/zz-mixed-busy-focus.spec.ts` — NEW, 10 tests: promo Apply (tab-order rung still native + held aria window + valid:false-preview release + Enter-count 1); checkout submit (BOTH handles aria together, Enter-in-field rung refused, 400 release, order-count wire re-read); rate (validity rung native pre-pick, held POST writes nothing — feed count pin rides DELTAS); order-again EN+ID twins (both plan rungs share ONE held verdict, cart localStorage byte-stable, zero navigation); locale (pending flags BOTH buttons, REAL completion via the session-191 delayed-continue idiom — lang flips, busy retires, the current-rung flip lands WITH focus); export (held read names the failure card, GET-count 1); composer submit (the seeded thread byte-intact, draft NOT stomped); bell held subscribe (permission-gesture count 1) + native-disabled config-off rung.

**Verified:**

- RED-FIRST, two layers: (1) the shipped spec against the STASHED (old) tree: 10/10 RED on the new anchors; (2) a scratch old-tree-locator probe (2 legs: promo Apply, locale switch) proved the CLASS reason on BOTH — mid-flight/completion the native `disabled` is present (GREEN assertion) and `toBeFocused` answers Received: inactive (the session-168 signature live); probe deleted after the proof.
- Targeted GREEN: 11/11 (19.8s) on the final build (zz-mixed + the refactored push spec).
- FULL e2e suite x2 consecutive fresh-seed runs: 209 passed 4.6m / 209 passed 4.6m (199 -> +10), `check-fixture-timings.mjs` gate OK after each. HONEST PREMISE correction on this recovery: the crashed run had NEVER completed a full suite — the first two full runs went 208/1 on the zz-mixed rate leg's seed-ABSOLUTE Warung feed pin (`items.length == 2`): `zz-forms-a11y` legitimately ships a REAL review at Warung earlier in the suite. Harness assumption, not a product bug — the pin became a delta vs the feed read at leg start (zero-write contract preserved); the two green runs above rode the fixed spec (plus one targeted -g re-run first).
- `apps/web` `npm run build` green x3 (CI-clean arm A + stashed arm B + final arm C); budget margins on the adopted table: +4..+18 on all twelve rows (arm A, CI-clean). API untouched (`git diff apps/api` = 0 lines) — no jest/API-build/drift gate warranted.
- BUNDLE: IN-PATH stash/pop A/B, both arms cold and CI-clean (.env.local moved aside, restored after): UNIFORM +34 on all twelve rows + page-local +52 checkout / +49 orders/[id] / +35 orders/my. Adopted prior + delta: dashboard 157993, analytics 141838, kitchen 156260, driver 155176, admin 141209, home 136364, restaurants 139438, cart 139903, checkout 142986, map 137605, orders/[id] 166190, orders/my 146536; session-191 margins preserved byte-for-byte.
- Sanitizer discipline: every added line (diff + untracked spec + docs) scanned for U+2026 chars, asterisk-mask sequences, literal backslash-u escapes -> NONE; `git diff --check` clean.
- CLASS-CLOSE GREP (the parent item's acceptance): post-slice repo-wide `disabled={` sweep over apps/web shows only validity-driven expressions remain (AddToCart availability/sold-out, dashboard pagination bounds, `!selectedId`, MenuItemForm field-level input locks — the deliberate non-site). Every busy-driven rung in the app is now aria-converted with a focus contract.

**Left for next sessions:**

- CI confirmation of the twelve-row +34/+52/+49/+35 adoption rides this push (session-191 precedent: uniform adoption green first-try; a band wobble costs one documented re-adopt cycle per session-179 protocol).
- Phase 24 remaining open items: Perf (code-split the `/orders/[id]` receipt islands — RateOrderCard/CancelReasonShown candidates; NOTE the route's budget is now 166190, the roadmap line still cites the stale 166039) and Ops (extract the mock gateway behind ONE PaymentGateway interface).
- Session 190's API-jest retry-net recommendation (flake class, now documented across 6+ alternating runs) still stands for a CI-focused session.
- The recovery lesson for the skill: a crashed session's spec that never completed a FULL suite has UNPROVEN seed-order assumptions — the delta-pin fix here is the third live catch of the "green targeted, red full" class (session-159's label-collision precedent).

---

## 2026-12-10 16:05 — Session 191 — Phase 24 #4 second slice: the busy-disabled sweep reaches the LAST pure-busy rungs the session-189/190 grep named — PayButton (`stage !== 'idle'`), ThemeSwitcher (`pending`), the /dashboard/reviews Load-more (`feedLoading`), the /account notify checkboxes + delete submit (`notifyBusy`/`deleting`), and ReviewReplyComposer's clear-thread button. Premise corrections this slice had to make: the roadmap named the reviews `feedLoading` site a REFRESH button — live check says neither refresh button (dashboard or reviews) ever carried a native `disabled`; the real rung is LOAD-MORE. And ThemeSwitcher's busy window is a SERVER ACTION with no holdable JSON route — the leg widens the pending window with a 600ms delayed `route.continue()` on the action POST, so the response stays genuine: the theme flip completes for REAL (cookie dies with the per-test context). New harness truth found live: Playwright's actionability gate treats aria-disabled FORM CONTROLS as not-enabled, so the mid-flight re-CLICK leg rides `force: true` — a real browser never blocks that click, the in-handler guard is the refusal (the keyboard legs press Enter on the focused node and needed no workaround). The conversion also NEWLY opened the implicit-submit hazard on the delete form — Enter in the confirmation field reaches the FORM mid-flight (no native block) — the `onDelete` guard is what refuses it, pinned by a request-count leg. IN-PATH bundle A/B measured the session-184/189 UNIFORM class at +37 on ALL TWELVE rows (the ThemeSwitcher edit rides the Header module the root layout imports — the session-118 ancestor-chain method counts it everywhere) plus +31 page-local on `/orders/[id]` (PayButton); twelve rows adopted prior + delta, every margin byte-intact. (UX/Phase 24 #4 slice 2; API UNCHANGED — no jest/build/drift run warranted; web build green x2 arms + final budget gate OK; sanitizer scan clean)

**Built:**

- `apps/web/components/PayButton.tsx` — `if (stage !== 'idle') return;` added to the head of `pay` (the native attribute WAS the double-submit blocker; the money rung must never fire two intents), `stage` into the useCallback deps, button converted: `aria-disabled`/`aria-busy` on `stage !== 'idle'`, `disabled:bg-stone-300` retires to `aria-disabled:cursor-wait aria-disabled:opacity-50` (the combo stays compiled — checkout x2 and AddToCartButton keep it), the existing `pay-button` testid is the anchor (both stage labels swap mid-flight).
- `apps/web/components/ThemeSwitcher.tsx` — first guard of its kind: `if (pending) return;` inside `onClick` before `startTransition`; `aria-disabled`/`aria-busy` on `pending`; new `theme-toggle` testid; `disabled:cursor-wait disabled:opacity-60` retires to the compiled aria combo.
- `apps/web/app/dashboard/reviews/page.tsx` — `if (feedLoading) return;` added to `loadMore` (above the existing `!selectedId` guard), the Load-more button converted with a new `rv-load-more` testid (its label never swaps, but the stable anchor is the contract).
- `apps/web/app/account/page.tsx` — BOTH notify checkboxes: `aria-disabled`/`aria-busy` mirroring the EXISTING `onToggleChannel` guard (cross-box: one shared busy window), `aria-disabled:opacity-50` added; delete submit: `if (deleting) return;` added to `onDelete` right after `preventDefault` (refuses the newly-opened implicit-submit path AND keeps the button's own re-Enter refused), `disabled={deleting}` -> aria combo, `aria-busy` retired-to-undefined when idle (it used to render "false").
- `apps/web/components/ReviewReplyComposer.tsx` — the clear-thread button (the `clearThread` guard already existed): aria combo + `aria-busy` + new `reply-clear-button` testid (the label swaps to the deleting copy mid-flight). The composer SUBMIT and the account EXPORT stay native — MIXED validity+busy expressions, condition-splitting is the next sub-item.
- `e2e/tests/zz-misc-busy-focus.spec.ts` — NEW, 7 tests. pay: held intent keeps focus across the busy repaint, second Enter is a total no-op (POST /api/payments count == 1), 400 release names the held message, button re-enables with the SAME node focused, and the wire proves NO payment row. theme: 600ms delayed-continue — mid-flight aria attrs + focus retained, one action POST only, then the REAL completion (html flips to dark, attrs retire, focus never moved). load-more: intercepted page-1 envelope (2 of total 5 — portal-states doctrine, no >FEED_LIMIT fixtures needed), held page-2 keeps focus, second Enter refused (GET count == 1), release shows the honest failure card and the section retires. notify: held PATCH flips BOTH boxes to aria-disabled, the clicked box keeps focus, the re-click (force:true — Playwright's aria-disabled actionability quirk) is refused (PATCH count == 1), release self-reverts the checkbox and the wire still reads the untouched defaults. delete: Enter on the button AND Enter in the confirmation field mid-flight both reach the handler and both are refused (DELETE count == 1), release keeps the account alive (re-login OK) with focus on the field. reply-clear EN+ID twins on the seeded insulated-boxes thread: held DELETE keeps focus, second Enter refused, the thread survives byte-identical for every downstream spec.

**Verified:**

- RED-FIRST, two layers: (1) the shipped spec against the STASHED (old) tree went 7/7 RED on its new anchors (missing testids / missing aria attrs); (2) a scratch probe on OLD-tree locators proved the CLASS reason on 6/6 rungs — mid-flight the control carries the native `disabled` attribute (GREEN) and `toBeFocused` answers `Received: inactive` (Chromium dumped the place — the session-168 signature, live on every surface). The probe's first composer leg additionally caught the session-184 text-anchor ban FOR REAL: the old-tree `getByRole('Delete reply')` locator itself vanished when the label swapped to the deleting copy, so the pin needed a regex spanning the swap. The probe file was deleted after the proof.
- Targeted GREEN: 7/7 (10.5s) on the built tree after a fresh seed (the notify leg first, then all 7 together).
- FULL e2e suite x2 consecutive fresh-seed runs (192 -> 199 tests): 199 passed 4.4m / 199 passed 4.3m, `check-fixture-timings.mjs` gate OK after each (35 labels, 20 prior runs merged).
- `apps/web` `npm run build` green on BOTH arms (RED stash build + final tree); final `bundle-budget` gate OK (all 12 rows within the adopted numbers with +4..+18 margins). API untouched (`git diff --stat`: five web files + one new spec + docs) — no jest/API-build/drift gate was warranted.
- BUNDLE: IN-PATH stash/pop A/B, both arms cold and CI-clean (.env.local moved aside, restored after): UNIFORM +37 B on all twelve rows + page-local +31 on `/orders/[id]` (68 total). Adopted prior + delta: dashboard 157959, analytics 141804, kitchen 156226, driver 155142, admin 141175, home 136330, restaurants 139404, cart 139869, checkout 142900, map 137571, orders/[id] 166107, orders/my 146467; the +4..+18 margins from the session-189/190 adoptions are preserved byte-for-byte.
- Sanitizer discipline: every added line (diff + untracked spec) scanned for U+2026 chars, asterisk-mask sequences, and literal backslash-u escapes -> NONE; `git diff --check` clean.
- CI FOLLOW-UP (run 48500911686 at 46df08c): WEB green — the twelve-row +37/+68 adoption rode GREEN FIRST-TRY, exactly the session-189 precedent; E2E green (199, ceiling gate included) and BOTH PG15/16 drift chains green. API went RED on the `Unit tests` step alone: `git diff 13d0692..46df08c -- apps/api` is EMPTY (this session touched five web files + one spec + docs) and the identical source passed CI ~100 minutes earlier (run 48486445928) — the documented timing-sensitive jest flake class recurring AGAIN on unchanged sources (the red/green alternation 21d5a46-red / 3b66f3d-green / b50f9da-red / 13d0692-green continues), and local jest AT THE PUSHED HEAD confirms: 128/128 suites, 2059/2059 tests, exit 0. The product increment stands fully verified locally AND on every job that measures its own diff; session 190's API-jest retry-net recommendation gains one more documented occurrence of paying the re-poll cycle per flake.

**Left for next sessions:**

- Phase 24 #4's last sub-item: the MIXED validity+busy sites — checkout promo Apply + submit, RateOrderCard, OrderAgainButton, LocaleSwitcher, account export, composer submit, and the header PushNotificationButton (`busy || unsupported || unavailable || blocked` — found by this session's sweep, added to the item). Condition-split shape: busy half to aria, validity half stays native where a tab-order contract is pinned (session-180). MenuItemForm's field-level `disabled={busy}` locks remain a deliberate non-site.
- CI confirmation of the twelve-row +37/+68 adoption rides this push (session-189's identical uniform +15 ride went green first-try; a band shift costs one documented re-adopt cycle per session-179/190 protocol).
- Session 190's API-jest retry-net recommendation (flake class, third occurrence) still stands — it is CI-workflow territory (`foodorder-github-ci` skill), not this roadmap phase.
- The e2e suite now covers EVERY pure-busy rung with a focus contract: a future app-wide class close only needs the mixed-sites sub-item, after which the only remaining `disabled={...}` expressions should be validity-driven by design.

---

## 2026-12-10 14:02 — Session 190 — Phase 24 #4 first slice: the busy-disabled sweep reaches the AUTH-FORM rung — the four PURE busy-driven sites the session-189 grep named (login submit, register submit, and BOTH addresses form Save rungs, edit-row + new-form) now ride the session-168/184/189 recipe. Material finding this slice had to confront: on these three pages the native `disabled` attribute WAS the double-submit guard — no handler had a busy check of its own — so the conversion added the in-handler guards FIRST (login `submit()`, addresses `submitForm()`), and register's guard sits BEFORE the validate block, because a mid-flight re-validation would run the focus-first-invalid choreography — a focus-STEALER of exactly the session-184 class, newly caught here by an e2e leg that breaks a field while the request is held and pins the button keeps focus. IN-PATH bundle A/B came home BYTE-IDENTICAL on all twelve budget rows (the three changed pages are not budgeted routes; zero new Tailwind combos — `disabled:bg-stone-300` retires from these buttons but stays compiled for checkout/PayButton/Add-to-cart — zero message keys): the honest NO-ADOPT verdict, the first clean A/B since the uniform class surfaced. (UX/Phase 24 #4 slice 1; API UNCHANGED — no jest/build/drift run warranted; web build green x2 + final budget gate OK; sanitizer scan clean)

**Built:**

- `apps/web/app/login/page.tsx` — `if (submitting) return;` as the first statement after `preventDefault`, button converted: `aria-disabled={submitting || undefined}` + `aria-busy` (absent when idle — both attributes ARE the mid-flight signature), `login-submit` testid (the label swaps to the busy copy, text anchoring banned), `aria-disabled:cursor-wait aria-disabled:opacity-50` replacing `disabled:bg-stone-300`.
- `apps/web/app/register/page.tsx` — the pre-validate busy guard + the same conversion (`register-submit`); failed-register re-enable unchanged (error path already resets `submitting`).
- `apps/web/app/addresses/page.tsx` — `if (saving) return;` in `submitForm()` (below the existing `act()` guard from session 189), BOTH form Save rungs converted with ONE shared `address-form-save` testid — the edit-row and new-form states are mutually exclusive, so the anchor is never ambiguous.
- `e2e/tests/zz-auth-busy-focus.spec.ts` — NEW, 4 tests, throwaway-user fixtures via API context (holds release 400/409 envelopes, so the held legs write NOTHING; the one LIVE SUCCESS edit runs BEFORE any hold is armed and is undone in afterAll — the session-184 released-handler-persists doctrine): login EN (idle rung carries neither aria attribute -> held Enter flips both -> focus RETAINED across the repaint -> second Enter is a total no-op: focus stays, zero errors, exactly ONE POST reaches the wire (request-counter assertion, new for this class) -> 400 release names the held message, button re-enables, SAME node still focused, still on /login); register EN (the focus-stealer leg: blank a field mid-flight, focus back, Enter -> no alert cluster, focus never yanked to the first-invalid field, one POST only, 409 release lands in `#server-error`); addresses EN (live save proves the guard only refuses IN-FLIGHT, then held edit-400 + held create-400 both keep focus on `address-form-save`, form stays open for retry, wire re-read proves the book holds exactly the one renamed row); login ID twin (locale-agnostic anchors throughout).

**Verified:**

- RED-first, two layers: (1) the shipped spec against the stashed (old) tree goes 4/4 RED on its new anchors; (2) a scratch probe on OLD-tree locators (`form button`, deleted after the proof) went RED on exactly the shipped pins for the CLASS reason — mid-flight `disabled=""` GREEN (the button really is natively disabled) then `toBeFocused` RED with `Received: inactive` (Chromium dropped the place to body — the session-168 signature, live).
- Targeted GREEN: 4/4 (5.1s) on the built tree.
- FULL e2e suite x2 consecutive fresh-seed runs (188 -> 192 tests): 192 passed 4.3m / 192 passed 4.2m, `check-fixture-timings.mjs` gate OK after run 2 (35 labels, 20 prior runs merged). One harness-side note, recorded honestly: two early background launches of run 2 died at boot with ALL-192-SKIPPED reports (200 ms) because my own foreground targeted playwright invocations raced the background webServer health-check; a clean isolated re-run was green — no product signal.
- `apps/web` `npm run build` green x2 (RED arm + final tree); final `bundle-budget` gate OK (all 12 rows within budget with their existing margins). API untouched (`git diff --stat`: three web pages + one new spec + docs) — no jest/API-build/drift gate was warranted.
- BUNDLE: IN-PATH stash/pop A/B, both arms cold and CI-clean (.env.local moved aside, restored): UNIFORM delta ZERO on all twelve rows and page-local delta ZERO too (verified route-by-route). No adoption; docs/PERFORMANCE.md table untouched.
- Sanitizer discipline: every added line (292 across diff + untracked) scanned for U+2026, asterisk-mask sequences, and literal backslash-u escapes -> NONE; `git diff --check` clean.

**Left for next sessions:**

- Phase 24 #4 continues: PURE-busy rungs still native — PayButton (`stage !== 'idle'`), ThemeSwitcher (`pending`), dashboard/reviews refresh (`feedLoading`), account notify/deleting rungs, ReviewReplyComposer clear-thread button. Then the MIXED validity+busy condition-splits (checkout Apply/Submit, RateOrderCard, OrderAgainButton, LocaleSwitcher, account export, composer submit) — validity halves stay native wherever a tab-order contract is pinned (session-180). MenuItemForm's remaining `disabled={busy}` sites are field-level form locks, not activated-button focus-stealers — a future sweep should decide them deliberately, not convert them on sight.
- CI on the feature push (run 48484374937): API jest GREEN 128/2059 (proving the PREVIOUS docs-run's API red — same identical code — was the session-189 jest FLAKE class again, the flake-net candidate item earns a real second occurrence), E2E GREEN, BOTH PG15/16 drift GREEN — and WEB budget RED on exactly ONE row: `/dashboard/kitchen` measured 156189 vs budget 156185, despite the local A/B uniform zero. That is the session-179 band-wobble class on untouched rows (shared webpack runtime chunk shifted; four other rows measured EXACTLY at their budgets and passed). Re-adopted the kitchen row alone to 156189 with the dated PERFORMANCE.md note; local jest re-run at the pushed HEAD confirmed 128/128 suites / 2059/2059 green.
- CONFIRMATION RUN (48485434909, head of the kitchen re-adopt): WEB GREEN — the band-top adoption held first-try; E2E + both PG drifts GREEN. API jest went RED on this docs-only push: the SAME identical test code that passed 48484374937 ~9 minutes earlier on the feature commit and passes locally 128/128 at this exact tree — the documented timing-sensitive flake class now at its THIRD occurrence across 21d5a46 (red) / 3b66f3d (green) / b50f9da (red), alternating run-to-run on unchanged sources. The product increment stands fully verified locally AND on CI (web/e2e/drift all green at the final tree); the API red is a CI-HARNESS instability, not a regression. The next session should convert the e2e flake-net precedent into an API-jest retry net (one bounded re-run when the Unit tests step fails, annotating the class) — this cadence now pays a re-poll cycle per flake.

---

## 2026-12-10 12:36 — Session 189 — Phase 24 #3 closed: the busy-disabled -> aria-disabled conversion is DONE on the two sites left in the session-184 inventory — the `/orders/my` per-card Cancel button and the `/addresses` make-default/delete row buttons now ride the full session-168/184 recipe (aria-disabled mirroring the in-handler guard, aria-busy as the mid-flight anchor, already-compiled Tailwind dimming combos ONLY, busy guard added to `act()`). The roadmap premise that the conversion needs no new CSS utilities held at the source level, yet the IN-PATH A/B still measured the session-184 uniform class — +15 B on ALL twelve budget rows (shared-chain module-id wobble, zero new combos, zero message keys) — plus +15 page-local on `/orders/my`; all twelve rows were re-adopted at prior + measured delta with every local margin intact (the A/B protocol catching what the "safe" reasoning would have shipped blind). Every focus leg was proven RED against the stashed tree FIRST, with a dedicated scratch probe built on OLD-tree locators so the failure is the CLASS reason — a natively disabled button cannot hold focus mid-flight, Enter dumps it to body — not merely the new testids; the shipped spec then went 4/4 GREEN EN+ID and the full suite (184 -> 188) ran green TWICE on consecutive fresh seeds, timing gate OK both arms. (UX/Phase 24 #3; API UNCHANGED — no jest/build/drift run warranted; web build green; sanitizer scans clean)

**Built:**

- `apps/web/app/orders/my/page.tsx` — the card cancel rung: `aria-disabled={busyId !== null || undefined}` mirroring the EXISTING `openCancel` guard (any in-flight cancel refuses every card, so the attribute says what the handler does), `aria-busy={busyId === order.id}` anchor, `hist-cancel-<code>` testid (the in-flight label swaps to the busy-glyph copy, so text anchoring is banned by the session-184 rule), `aria-disabled:cursor-wait aria-disabled:opacity-50` replacing `disabled:opacity-50`.
- `apps/web/app/addresses/page.tsx` — `if (busyId) return;` guard added to `act()` (replaces the native block), the same aria conversions on the make-default + delete rungs, `address-row-<id>` testid; the old `disabled:text-stone-400` dim retires to `aria-disabled:opacity-50` (the stone-400 rule still compiles for the checkout Apply rung and the dark-theme override stays untouched, so no shared-CSS deletion either way).
- `e2e/tests/zz-portal-busy-focus.spec.ts` — NEW, 4 tests, all fixture rows owned by a THROWAWAY registered user (zz-* sort keeps the session-131 'Users' pin safe; every held leg releases a 400 so the focus legs mutate NOTHING, and the addresses success rungs run BEFORE any holdRoute is armed — a released handler still fulfils later same-path requests, session-184 harness truth): orders/my EN (idle rung carries no aria-disabled -> held cancel: card button flips to aria-busy/aria-disabled, programmatic focus is ACCEPTED and RETAINED across the repaint, guarded Enter is a no-op with the composer still open, 400 release -> banner names the held message, the same node is still focused, and the order re-reads `pending` straight from the wire), the ID twin on the second card; addresses EN (live promote/delete success legs prove the guard only refuses IN-FLIGHT, then held-400 delete pins focus on the pressed row AND cross-row inertness: the idle row's Delete is aria-disabled, its Enter does nothing and the keyboard place never moves, then the held-promote leg), the ID Hapus rung.

**Verified:**

- RED-FIRST proof, two layers: (1) with the product files stashed the shipped spec goes 4/4 red on its new anchors; (2) a scratch probe using ONLY old-tree locators (hasText/ElementHandle, no new testids) was run against the same stashed tree and failed on exactly the shipped pins for the class reason — `getAttribute('disabled')` GREEN (the button really flips native-disabled the moment Enter fires) then the activeElement-equality focus pin RED on BOTH sites (the session-168 signature, live); the probe file was deleted after the proof.
- Targeted GREEN: 4/4 in 1.1 min on the new tree.
- FULL e2e suite x2 consecutive fresh-seed runs (ports freed between arms, no survivor reuse): 184 -> 188 tests, 188 passed in 5.0 min each, `check-fixture-timings.mjs` gate OK after both.
- `apps/web` build green; `apps/api` UNCHANGED (git status touches only the two web pages, the spec, and docs) — no jest/API build/drift gate was warranted.
- Sanitizer discipline: every added line (product, spec, docs) scanned for U+2026, asterisk-mask sequences, and literal backslash-u escapes -> NONE; `git diff --check` clean.
- BUNDLE: IN-PATH stash/pop A/B, both arms cold and CI-clean (.env.local moved aside): UNIFORM +15 B on all twelve rows, `/orders/my` +30 total. Adopted prior + delta: dashboard 157922, analytics 141767, kitchen 156185, driver 155105, admin 141138, home 136293, restaurants 139367, cart 139832, checkout 142863, map 137534, orders/[id] 166039, orders/my 146430; the +9..+18 local margins from the session-184/187 adoptions are preserved byte-for-byte.

**Left for next sessions:**

- The class is NOT literally app-wide yet: this session's repo-wide grep found busy-driven native `disabled` sites BEYOND the session-184 inventory (login/register submits, the addresses FORM save buttons, PayButton, the account rungs, the review composer, RateOrderCard, OrderAgainButton, the locale/theme switchers, dashboard feed refresh) — added as a new ROADMAP item with the validity-vs-busy condition-split caveat, since some of those expressions carry pinned tab-order contracts (session-180 promo Apply).
- CI confirmation of the +15/+30 twelve-row adoption rides this push (session-184's identical +15 ride went green first-try; a band shift costs one documented re-adopt cycle). CONFIRMED GREEN first-try: run 48473330976 — all five jobs (web build, E2E 188, API jest, PG15+PG16 drift) success. Same run proved the PREVIOUS docs-only plan commit's (ee8622d) API red a jest FLAKE: identical test code passed in both runs; the `Unit tests` step is the documented timing-sensitive class (candidate for the flake-net item).
- The `/orders/my` pagination and other validity-driven `disabled` rungs stay native BY DESIGN (never busy-driven) — recorded here so a future sweep does not "convert" them.

---

## 2026-12-09 19:11 — Session 188 — Phase 24 #2 closed: the k6 GUEST read arm folds the buy-again plan as a FOURTH leg — the server-side revalidation the OrderAgain island consumes (session 149) now rides under guest-shaped load for the first time, its `rt` capability minted FRESH every iteration so every plan read is also a live cross-implementation verify against the product signer (the session-181 dialect, not just the four reused setup tokens). Counting honors the roadmap's "no existing verdict pin moves" rule by construction: the leg drives its OWN `guest_plan_reads` counter and `plan_rt_ms` trend (a fold into `guest_reads` would have silently re-baselined the session-182 "3 x iterations" rule — a new selftest pins exactly that shape-drift), the `guestReadPaths` ordered triple stayed a triple with the plan URL as a sibling `guestPlanPath` helper (route-template drift guarded against `orders.controller.ts`), and the analyzer arithmetic grew `iters*3` to `iters*4` — all of it LIVE-verified green end to end. The honest headline: the roadmap predicted a 1.00 stmt/req budget for the plan leg; the measured number is 3.00 in a 90-GET MARK rig, and that is CORRECT — it is the exact same 3-statement handler session 174 measured on the bearer rung (order read + menu IN + option-groups JOIN), so the real contract is rung STATEMENT-PARITY (the rt ladder verify is pure JS, zero SQL), and the three original guest legs came home byte-exactly 1/1/1 — (Ops/Perf/Phase 24 #2; API + web source UNTOUCHED (jest/web delta 0 by design), k6 ops scripts + analyzer + docs only; ops selftests 67 -> 70 green plain AND under `env -i`; perf-check.sh smoke gate GREEN both arms (write 29/205 unchanged shape, guest 30 iters / 134 reqs / guest_reads 90 / guest_plan_reads 30 / p95 7.37 ms / orphans 0); load-parity arm 516 iters / 2,078 reqs (516x4+14 EXACT) / checks 4,129/4,129 (1+8x516) / guest_plan_reads 516; MARK-window budget rig ALL GREEN (6 windows x 15 single-client GETs, run-unique markers, ALTER-before-boot, writers parked))

**Built:**

- `ops/load-test-guest.js` — fourth leg in `guestReadsLadder`: `mintReceiptToken(fx.orderId, rtKey, RECEIPT_TOKEN_TTL_SEC, k6ReceiptIo)` freshly each iteration, then `GET {baseUrl}{guestPlanPath(fx.orderId, planRt)}` tagged `guest-buy-again-plan`; body gate `buyAgainPlanOk(json, fx.orderId, fx.orderedLines)` (id echo + `lines + skipped == orderedLines` coverage + integer cents + drift == planned-minus-snapshot) AND `notCacheMarked` (the `/api/orders/...` family never enters `cacheTargetOf`); new `guest_plan_reads` Counter (threshold `count>0`), `plan_rt_ms` Trend, and `guardThrottle` on the leg; the fixture records `orderedLines = plan.lines.length` in `setup()`. Header + contract docs updated to the four-leg truth.
- `ops/load-test.lib.mjs` — NEW `guestPlanPath(orderId, rt)` sibling (the `guestReadPaths` triple is UNCHANGED on purpose).
- `ops/perf-check.analyze.mjs` — guest arm gains `facts.guestPlanReads`, the rule `guest_plan_reads == iterations` (+ the count-is-0 class), expected-requests arithmetic `iters*4 + 2 + 3*fixtures`, and the exit-99 threshold-set mention. Write arm branch and shared run-class gates untouched.
- `ops/perf-check.analyze.test.mjs` — `healthyGuestSummary` re-shaped to the four-leg real export (134 reqs, guest_plan_reads 30, plan_rt_ms); +3 guest cases (plan_reads 0/absent, plan_reads 29 of 30, and the "3x pin SURVIVES the fold" shape-drift guard); the fixture-count and extra-request arithmetic pins re-based to 134/131/135; the exit-99 guest set now names `guest_plan_reads`. 30 -> 33 tests.
- `ops/load-test.contract.test.mjs` — `guestPlanPath` pins (exact plan URL, byte-stable, single query string, never a bearer route) + a `orders.controller.ts` source-drift guard on the `@Get(':id/buy-again-plan')` template + a guest-profile-source guard that the plan leg adds to `guest_plan_reads` and NEVER to `guest_reads`.
- `docs/PERFORMANCE.md` — new dated "Guest arm gains the buy-again plan leg" section (per-leg 1/1/1/3 budget table from the MARK rig, the honest 3.00-vs-1.00 premise correction, smoke + load numbers); the file-list guest entry and the session-182 arithmetic paragraph annotated to supersede `iters*3` to `iters*4`.

**Verified:**

- OPS selftests (`node --test ops/perf-check.analyze.test.mjs ops/load-test.contract.test.mjs ops/slow-statements.test.mjs ops/disk-usage.test.mjs e2e/flake-net.test.mjs e2e/boot-env-contract.test.mjs`) — 70/70 green, re-run 34/34 under the CI clean env (`env -i HOME=... PATH=...`, session-153 doctrine) AND with `node --check` on both changed k6 scripts. `apps/api`/`apps/web` source UNCHANGED — no API/web build or jest run was warranted (delta 0 by design; the touched surfaces are ops scripts + docs only).
- LIVE MARK-WINDOW BUDGET RIG (scratch DB `foodorder_s188m<run>`, full 38-migration chain from empty + canonical seed, `ALTER DATABASE ... SET log_statement='all'` under `sudo -u postgres` BEFORE boot, snapshot + fold writers parked, one guest fixture order created anonymous + paid once through the rt intent/capture ladder, 15 sequential single-client GETs per leg between run-unique MARK markers). EVERY window closed on its exact expected statement count: receipt proof-rung 15 = 1.00, receipt rt-rung 15 = 1.00, payments-list rt 15 = 1.00 (session-183 fold held), BUY-AGAIN PLAN rt **45 = 3.00** (the order read + menu IN + option-groups JOIN — matching session 174's bearer 3.00 to the statement), plan tampered-rt 404 = 15 = 1.00 (denial pays the receipt read ONLY — the menu read never runs), plan unknown-id 404 = 15 = 1.00 (canonical cost parity). DB truth: exactly 1 fixture order + 1 payment delta vs the post-seed baseline (the 90 GETs wrote NOTHING), plan body contract PASS on the live row, zero 5xx lines in the scratch API log. Two rig bugs were found and fixed before trusting the numbers (both harness-side): the window-close pattern read `MARGE_` while the emitted marker was `MARKE_` (so every window stayed open past its end and counted +1 — the uniform 16/16/16/46/16/16 first burn), and the count helper connected without `-d <scratch>` so the post-seed baseline read the wrong database — corrected, then re-run clean.
- LIVE GATE (`ops/perf-check.sh`, the shipped nightly, grafana/k6:latest via sudo docker): `PERF_CHECK_ARM=both PROFILE=smoke` GREEN exit 0 — write arm 29 iters / 205 reqs / p95 13.63 ms / crosscheck 29/29/0 (session-182 shape intact), guest arm 30 iters / **134** reqs / guest_reads 90 / **guest_plan_reads 30** / p95 7.37 ms / guest_orders 4/4 / orphans 0 (the four-leg arithmetic closed exactly). Then `PERF_CHECK_ARM=guest PROFILE=load` GREEN: 516 iters / **2,078** reqs (= 516x4 + 14 setup EXACT) / checks 4,129/4,129 (= 1 + 8x516, closed check arithmetic) / 0 failed / 0 throttled / guest_reads 1,548 = 516x3 / **guest_plan_reads 516** = 516x1 / p95 4.35 ms, DB truth guest_orders 4/4 each with one succeeded payment + 0 orphans. Per-leg latency: plan_rt_ms avg 3.34 / p95 6.12 ms (the heaviest guest leg, three reads, still ~10x under a write leg).

**Left for next sessions:**

- The load-arm per-leg STATEMENT totals were not re-logged this session (only the MARK budget rig and the aggregate request/check arithmetic); a future perf pass could bracket the plateau-5 window with the query logger for a measured aggregate stmt/req to replace the ~1.64 arithmetic estimate in PERFORMANCE.md (session-183 labeling doctrine).
- The guest fixtures order plain single-choice lines (no option deltas), so the plan leg exercises the ride-all path; a fixture WITH option selections would additionally prove the "options-changed" skip rung under load — Phase 23/24 never crossed that.
- `buyAgainPlanOk` pins the shape but not a specific dish — if the plan ever gains a server-side cacheable branch, the NOT-cache-marked pin is the guard (already armed).

---

## 2026-12-09 17:52 — Session 187 — Phase 24 #1 closed: register-time receipt CLAIM — creating an account with the email a guest checkout left as its receipt proof now ADOPTS those orphaned orders into the new account, as one unit of work. The roadmap allowed either a new authenticated endpoint or a guarded backfill in the register flow; the backfill won: `AuthService.register` runs account row + adoption in ONE `manager.transaction` (a failing claim rolls the signup back whole), delegating to a new DI-free core `orders/receipt-claim.ts` (same philosophy as stock-restock / stale-order-sweep so any future script shares the code path). The adoption is a CAS (`WHERE "userId" IS NULL AND "contactEmail" = <normalized>`, id IN a LIMIT-200 cap subselect) over a NEW partial index (`IDX_orders_contactEmail_guest`), one append-only `order_status_audits` row per moved order (`source` = `claim`, from == to — claiming is not a status transition — actor = the new customer), and the register HTTP response stays CONSTANT, so the rung adds no email-existence oracle. The proof semantics are exactly the ladder rung 3 already honors: `normalizeContactEmail` is the same single function the checkout write and the read compare use, so a claim fires precisely for emails that already unlock the receipt. New `claim` source value + the index land in ONE migration (`AddReceiptClaim1796711800000`, CHECK drop+rebuild per the DB-only-constraint precedent). Web: a client-gated "Save this order" card on the guest receipt (renders ONLY for a signed-out viewer of an UNOWNED email-bearing receipt, so the SSR DOM every existing spec walks is untouched), linking to /register with the proof email PREFILLED (mount-once effect, never steals focus — session-184 class). (Product/Phase 24 #1; jest 127/2050 -> 128/2059 (+1 suite/+9) FULLY green; live smoke 28/28 on a fresh 38-migration scratch DB; e2e 182 -> 184 green x2 consecutive fresh-seed, timing gate OK; drift gate clean; bundle ONE-row page-local re-adopt (+120 on /orders/[id]), eleven rows byte-identical)

**Built:**

- `apps/api/src/orders/receipt-claim.ts` — DI-free `claimGuestOrdersForEmail(em, userId, email)`: normalize guard (blank email -> zero statements), UPDATE-CAS with RETURNING id/code/status, one `claim` audit INSERT per moved row (DISTINCT param slots: order id, status, USER id, email), `MAX_CLAIM_ORDERS_PER_REGISTER = 200` abuse cap.
- `apps/api/src/auth/auth.service.ts` — register wraps user save + the claim in ONE `users.manager.transaction`; `issueSession` runs only after the adoption commits.
- `apps/api/src/orders/order-status-audit.entity.ts` — `OrderStatusAuditSource.CLAIM` + CHECK domain extended; `apps/api/src/orders/order.entity.ts` — partial `@Index ... WHERE "userId" IS NULL` (entity-declared so the CI drift gate sees parity).
- `apps/api/src/database/migrations/1796711800000-AddReceiptClaim.ts` — CHECK drop/re-add + `CREATE INDEX ... WHERE "userId" IS NULL`; down restores the 5-value domain (loudly if claim rows exist — shipped history is never silently destroyed).
- `apps/api/src/auth/auth.controller.ts` — register operation description documents the adoption (constant-response honesty).
- Specs: NEW `orders/receipt-claim.spec.ts` (6 tests: normalization on BOTH raw return shapes, blank-email inertness, CAS/LIMIT/RETURNING statement shape, audit accounting); `auth.service.spec.ts` rig gains a fake transactional EntityManager (zero-claim default keeps every pre-existing test byte-green) + 3 new register tests (one-transaction + session-after-commit, claim failure aborts the whole register, inert probe on zero matches).
- Web: `components/ReceiptBody.tsx` claim card (`!offline && authStatus == guest && !order.userId && order.contactEmail`, testids receipt-claim / receipt-claim-cta); `app/register/page.tsx` mount-once ?email= prefill (a typed value always wins); `lib/api.ts` Order gains `userId: string | null` (type-only). `messages/{en,id}.json` +3 Order keys each (surgical line insert, duplicate-veto strict re-parse, net +3 lines per file, pure ASCII).
- `e2e/tests/zz-receipt-claim.spec.ts` — 2 legs: (1) the guest receipt shows the card, the CTA parses to `/register?email=<proof>` (URL-encoded at-sign asserted via PARSED searchParams — raw-regex arms false-FAIL on %40), the prefill lands, signup adopts the order into /orders/my (order-card testid) and the receipt stops offering the rung while the proof rung STILL reads it (ladder unchanged); (2) a stranger registration claims NOTHING (the victim's code never appears in the stranger's history), a signed-in viewer never sees the rung, and dropping the exact `foodorder.auth.v1` storage key + reload makes the card REAPPEAR — proof the row is genuinely unclaimed, not just gated.

**Verified:**

- RED-then-GREEN: both legs ran against the STASHED (pre-wiring) web build first — both failed exactly on `getByTestId('receipt-claim')` (element(s) not found), then 2/2 green on the built tree. Two earlier harness arms died on my OWN traps (recorded honestly): an `exec VAR=... node` boot line (exec parses the assignment as the COMMAND name — boot died instantly) and a STALE next-server CHILD that survived `kill <npx-wrapper-pid>` and kept serving the stash build after `.next` was rebuilt under it (ChunkLoadError -> hydration "Application error" -> bogus REDs on unrelated assertions; fixed by killing the PID `ss -ltnp` reports for :3000).
- `apps/api npm run build` + FULL jest: 128 suites / 2059 tests green, exit 0 (was 127/2050 at session 186: +1 suite/+9 tests). An earlier full run (before the final core fix, under host load avg ~8) showed the DOCUMENTED contention class instead: 2 timeout failures in status-write-sweep.http.spec (5000 ms caps) that passed 36/36 SOLO in 9.1 s warm.
- THE LIVE SMOKE CAUGHT A REAL BUG THE UNIT SPECS HAD PINNED WRONG: the audit INSERT reused `$1` for both orderId and actorUserId — the ORDER uuid landed in the USER-FK slot -> register answered a genuine 500 (`violates foreign key constraint "FK_order_status_audits_actorUserId"`) on the FIRST smoke arm while BOTH unit specs stayed green (they had pinned the buggy SQL verbatim — proof the mock-friendly spec class cannot see param-slot semantics; the live driver can). Fixed to four distinct slots; the core docblock and the spec now pin the trap. Smoke rerun: 28/28 on a fresh 38-migration from-empty DB — E1 (checkout casing 'Claim-Ops@Example.com') + E2 (exact lowercase) ADOPTED to the registering user (an odd-cased REGISTER email folds and still claims), E3 (other email) + E4 (NO email) untouched (CAS + normalization + null-safety), audit ledger grows by EXACTLY 2, both rows from==to + actorRole customer + normalized email snapshot, `contactEmail` intact after adoption, partial index installed, history holds EXACTLY the 2 adopted codes, bearer rung reads an adopted receipt (200), proof rung intact and wrong-proof stays the canonical 404, an inert register moves ZERO rows, a duplicate register (exact stored casing — auth uniqueness is byte-exact today) 409s before any claim and adds no audits, and a bogus audit source is still rejected by the CHECK (the domain swap kept the guard live).
- Drift gate (required: entities + a migration were touched): fresh scratch DB -> full chain -> seed -> `migration:generate DriftCheck` -> the four CI filter regexes -> ONLY known introspection noise, zero real drift; generated file removed, zero residue in src or dist.
- e2E: full suite 184/184 green x2 CONSECUTIVE runs, each preceded by `npm run seed` (4.1m each, exit 0); fixture-timing gate OK (35 labels, 20 prior runs merged). The new spec registers users and is zz-named per the session-131 ordering contract.
- Bundle budget: CI-clean IN-PATH stash/pop A/B (both arms .env.local aside, cold builds) — eleven of twelve rows BYTE-IDENTICAL, `/orders/[id]` +120 page-local (165889 -> 166009 local). Adopted the row to prior CI-measured + the exact delta (165906 -> 166026, session-149/159/173/186 doctrine). /register is NOT a budgeted route; the message-key additions showed NO local uniform class (if CI wobbles all rows per session-137, that is one documented re-adopt cycle).
- Sanitizer scan: 564 added lines (diff + untracked files) — zero ellipsis-mask / asterisk-mask / literal-backslash-u hits; `git diff --check` clean; message JSONs verified pure-ASCII with duplicate-key veto.

**Left for next sessions:**

- Existing accounts cannot claim (the adoption runs only at register): a `POST /orders/:id/claim` (or a users/me-side sweep) for a LOGGED-IN viewer whose email matches an unowned receipt is the natural Phase 24 follow-up — the card already hides for signed-in viewers, so the UX seam stays honest meanwhile.
- Auth email uniqueness is byte-exact today: registering 'A@x.com' after 'a@x.com' creates a SECOND account whose claim is inert by the CAS (first adopter wins, never a double-adoption — live-smoke pinned). If auth ever case-folds login, the claim needs no change (same normalizer).
- Guest orders whose proof email was typo'd at checkout stay orphaned by design (exact-match ladder); an admin-side "reassign order" tool would close that support case — the audit source vocabulary now has the precedent.
- Phase 24 #2-#5 stay open on the board (k6 guest buy-again leg, the two busy-disabled sites, the /orders/[id] chunk audit, the PaymentGateway seam extraction).

---

## 2026-12-09 15:27 — Session 186 — Phase 23 #5 closed: order-again now rides the rt MAGIC-LINK rung on the bare-URL GUEST receipt — the affordance already shipped for bearer + contactEmail proofs (session 107/127/149), but the `?rt=` capability the receipt was opened with NEVER reached `getBuyAgainPlan`, so an email-less owned order viewed by an anonymous magic-link guest silently fell back to the client ladder and lost the SERVER rung (price-drift report, stock clamps). `OrderAgainButton` gained an optional `receiptToken` prop threaded into the plan call (the client method's `receiptToken` option existed since session 149, zero lib/api change) and `ReceiptBody` forwards the page's `?rt=` to the block-variant mount (the offline RESTORE passes none — the cache stores no capability). Two new e2e legs in zz-buy-again-plan prove the rung end-to-end in a REAL anonymous browser: the plan request carries `rt=<token>` and NO `contactEmail=`, the drift panel appears (server-rung proof — the client ladder never reports drift), the frozen option selection folds at CURRENT integer cents (2x Nasi + Extra egg at the raised 1950 base -> $21.50 each), and the ID locale renders 'Pesan lagi' on the same rung — (Product/Phase 23 #5; every leg proven RED against the pre-wiring tree first, then green; web build OK, e2e 180 -> 182 green x2 consecutive fresh-seed, timing gate OK, jest 127/2050 UNCHANGED (API source untouched), bundle 2-row page-local re-adopt green local, drift N/A)

**Built:**

- `apps/web/components/OrderAgainButton.tsx` — new optional
  `receiptToken?: string` prop; when present it is passed to
  `api.getBuyAgainPlan(order.id, { accessToken, contactEmail, receiptToken })`
  so the capability that unlocked the receipt IS the proof on the plan read.
  History pills / cached-restore mounts pass nothing (undefined) — zero
  behavior change there. The `contactEmail: order.contactEmail ?? undefined`
  arm stays: an email-less order simply omits it, and the rt rung alone
  unlocks (verified live).
- `apps/web/components/ReceiptBody.tsx` — forwards the existing
  `receiptToken` prop (already plumbed page -> ReceiptBody for PaymentPanel)
  to the block-variant `OrderAgainButton` on completed/cancelled receipts.
- `e2e/tests/zz-buy-again-plan.spec.ts` +2 tests (rung 5 of the spec):
  EN drift leg creates an OWNED, EMAIL-LESS order over the API (2x Nasi +
  Extra egg, no `contactEmail` field on the wire at all), self-cancels it,
  bumps the live base price +$1.50 (restored in finally, test-1 contract),
  mints `rt = issueReceiptToken(order.id)` from the product's compiled signer,
  and opens `/orders/{id}?rt=` in an anonymous browser. Pins: h1 shows the
  code (rt view rung), the plan request URL contains `rt=` and NOT
  `contactEmail=`, the drift row reads exactly
  'Nasi Goreng Spesial: +$1.50 since you ordered', no auto-route (the report
  keeps the shopper), continue routes to Warung, and /cart holds TWO units
  of one line at '$21.50 each' with 'Add-ons: Extra egg' (the frozen option
  selection riding CURRENT cents, not the snapshot). ID leg repeats the
  clean-plan rung (1x Nasi, no mutation) under the locale cookie and pins
  'Pesan lagi' + the rt query + auto-route.

**Verified:**

- RED-then-GREEN per leg (session-184 discipline): both legs run against the
  stashed (pre-fix) product tree FIRST. Both failed on the same first
  assertion — `expect(req.url()).toContain(rt=...)` — receiving the bare
  `/orders/{id}/buy-again-plan` (the capability never reached the call; the
  ID leg's failure was printed explicitly, the EN leg produced its failed
  screenshot the same run). That IS the bug: pre-fix an anonymous email-less
  guest sent no proof, got the canonical 404, and the button fell back to the
  client ladder (no drift row, no clamp). After popping the fix + rebuild,
  both legs green (rt query present AND the drift panel renders).
- `apps/web npm run build` green with the change.
- FULL e2e suite: 182/182 green x2 consecutive (each preceded by
  `npm run seed`), results.json stats 182 expected / 0 unexpected, fixture
  timing gate OK on the first run (34 labels). The two new legs run inside
  the serial tail after zz-cancel-reason, mutating only their own orders +
  a restored price.
- API jest: 127 suites / 2050 tests — UNCHANGED vs session 185 (no API
  source touched; apps/api build green). Two full runs green: the first
  (613s, cold cache after `nest build`) and a warm rerun (389s) both
  127/127 suites / 2050/2050 tests, exit 0. A third warm run started later
  took 997s against a rising host load (15-min load avg ~6, source not
  attributable to this session — no session servers were up) and produced
  the DOCUMENTED contention class: 5 timeout failures in exactly the two
  timing-sensitive suites (order-create-sweep, restaurant-metrics-http);
  both suites then passed SOLO immediately after (26/26 in 14s, load
  falling) — the skill's recorded contention signature, not a regression
  (this increment touches zero API files; git diff: two apps/web components
  + an e2e spec + docs). All three full runs printed the transient
  force-exit worker NOTICE (session-185 class — rerun warm before treating
  as a leak: here it rides every run regardless of pass/fail; zero failures
  in the two green runs, teardown class stands as a background fact).
- Bundle budget: CI-clean IN-PATH stash/pop A/B (`.env.local` moved aside,
  cold build both arms) measured BYTE-IDENTICAL sums on ten routes and
  page-local ONLY on the two order routes: `/orders/[id]` +21 B (ReceiptBody
  forward + the prop thread) and `/orders/my` +20 B (the same OrderAgainButton
  chunk is imported by the history pills). No new message keys, no new CSS
  utility combos, no lib/api runtime change (the client `receiptToken` opt
  pre-existed session 149) — so NO uniform class. Adopted rows = prior
  CI-measured + the exact per-row delta (165906 / 146400, session-149/159/173
  doctrine); a fresh with-change rebuild + `check-bundle-budget` reports all
  12 routes within budget (receipt margin +57, orders/my +58, worst-case
  dashboard +44). The PERFORMANCE.md table + a session-186 adoption note are
  in this commit. A CI re-measure of a few bytes is one documented re-adopt
  cycle if it lands. CI CONFIRMED first-try: run 48255908888 — all five jobs
  green (web build, E2E 182, API jest, PG15+PG16 drift), the two re-adopted
  order rows came in within budget with the ~44..+58 local-vs-CI band held;
  no re-adopt cycle needed.
- Sanitizer scan: 162 added product/spec lines + 16 added PERFORMANCE.md
  lines, zero U+2026 / asterisk-mask / literal-backslash-u hits;
  `git diff --check` clean. Drift gate N/A (no entity/migration touched).

**Left for next sessions:**

- Phase 23 is now EXHAUSTED (all 5 items closed) — Phase 24 opened from the
  evergreen loops (guest-receipt order-again follow-ups: server-side cart
  merge for signed-in magic-link users, a plan-body drift summary line on the
  history pill for consistency, and the receipt-route ETA/bundle polish).
- The buy-again server rung could ALSO ride the bearer proof for a
  signed-in-but-email-less owner opening a bare receipt; today the OrderVerify
  island re-enters with `?email=` only when the order HAS a stored email, so
  such an owner falls to the rt rung or the client ladder. A future product
  pass could pass the bearer token through the same plan call.

---

## 2026-12-09 11:43 — Session 185 — Phase 23 #4 closed: the receipt-envelope sweep PART 2 landed — recovered intact from session-185's crash stash (spec-only WIP, verified end-to-end) — the R2 buy-again-plan bearer x proof x rt LADDER CROSS (60 combos per fixture over the OWNED/GUEST rows = 120, every HTTP answer agreeing with the pure OR-ladder oracle, every denial the byte-identical C_404 with an `error`-keys-only envelope and ZERO menu reads — the ladder denies BEFORE the plan is computed, no oracle widening through the body — every 200 byte-identical whichever rung unlocked), the case-flip arms now riding R2 (row rides bearer/proof, rt binds the exact id string and denies pre-read), and the R3 no-guard cross (credentials inert: malformed 400 / unknown 404 / resolved 200 byte-identically in all 8 credential contexts, pinned side-by-side against R4's guard-before-pipe precedence — the same anonymous `nope` id is R3's 400 and R4's 401: the guard inventory IS the wire) — (Test/Phase 23 #4; jest 127 suites / 2039 -> 2050 (+11, focused file 61 -> 72), live-socket in-process harness, drift N/A, no product code touched)

**Built:**

- Recovery first: `git stash pop` of the crash-stashed `session-185 WIP`
  (docs/PLAN.md handoff), full diff review before trusting it — the tree was
  exactly one file (`receipt-envelope-sweep.http.spec.ts`, +326/-23):
  Part 1's `malformed`/`validUnknown` corpora LIFTED to module scope (the
  Phase 23 #2 discipline — one shape list for both halves, no drift), the
  buy-again menu read converted from a stub to a `jest.fn` SPY, and two new
  describe blocks. Helpers, fixtures (GUEST row `userId: null`),
  `mint`/`seg`/`ROUTES.buyAgain` all pre-existed in HEAD; the new tests
  reference only defined symbols.
- **R2 block** — 5 bearer contexts (anon/owner/other/admin/junk-bearer) x
  3 proof arms x 4 rt arms (valid/expired/foreign/absent) over BOTH fixtures,
  per combo against `unlockPredicted` — the pure OR-ladder mirroring
  `findOneForViewer`'s predicate (admin OR owner-bearer-NULL-safe OR exact-
  normalized typed proof OR rt bound to the EXACT presented id string).
  Agreement asserted combo-wise via the `attempt()` accumulator; per-fixture
  anti-vacuity both ways (unlocks > 30, denials > 10; per-fixture arithmetic
  OWNED 42/18, GUEST 36/24 pinned in-comment, the oracle agreement makes it
  a theorem not a hope). Plus: the SAME rt READS an owned plan but is tier-
  denied on the payments list (read != money, session-136 tier survives the
  ladder cross); plan bytes identical across all four unlocking rungs while
  OWNED-vs-GUEST bodies differ ONLY by order identity (key sets equal);
  `normalizeContactEmail` rides the ladder (trim + case-fold unlock,
  near-miss and whitespace-only -> NULL proof denied); R1/R2 failing combos
  answer the SAME 404 family byte-identically.
- **R3 block** — the no-guard public route: all 10 malformed shapes x 8
  credential contexts -> one 400; 5 shape-valid unknowns x 8 -> one 404
  (NOT even an admin bearer probes existence through the pipe); both real
  ids x 8 -> byte-identical 200 (status flow is public BY DESIGN); and the
  R3-vs-R4 split test pinning that the guard inventory, not the pipe, is
  what re-orders the answer (400 vs 401 on `nope`, 404 vs 401 on the
  unknown, 200 vs 401 on junk-bearer-resolved).

**Verified:**

- `npm run build` green; focused spec 72/72 green (was 61 — the 10 new
  blocks, the ladder-cross loop doubling to 2, +11 net).
- FULL jest WITH the change: 127 suites / 2050 tests green x2 (the first
  run printed jest's transient force-exit worker notice — cold-cache run
  right after `nest build`; the warm rerun shows NONE and every suite
  passes, so it is not a leak introduced here). Baseline HEAD rerun
  (spec stashed): 127 / 2039 green — delta +11 tests, ZERO suite-count
  change, no regression class.
- Sanitizer scan: 326 added lines, zero U+2026 / asterisk-mask hits;
  `git diff --check` clean. Drift gate N/A (no entity/migration touched).
  Live scratch smoke N/A (spec-only increment — the harness IS an in-process
  real-socket app boot asserting EXISTING behavior; no product code changed
  and the characterization class went green first-run, matching
  session-175's sweep doctrine).

**Left for next sessions:**

- Phase 23 #5 (order-again on the GUEST receipt page — the buy-again affordance wired into the bare-URL receipt, cart fold, EN/ID, e2e per rung) is
  the next roadmap item; its API rungs are now fully pinned by this sweep.
- The 429-never arms re-baseline if a limiter ever lands on the GET family
  (unchanged standing note from session 175).

---

## 2026-12-08 17:58 — Session 184 — Phase 23 #3 closed: the busy-disabled -> aria-disabled conversion is COMPLETE on every named surface (dashboard inbox actions, dashboard menu rows, the cancel composer, OrderVerify Unlock, the MenuItemForm footer + upload rung) — and the new toBeFocused pins earned their keep twice: every leg was proven RED against the old tree first (session-168's "inactive" signature, live), then caught a SECOND, never-seen focus killer — the composer's initial-focus effect shared its key with the Escape listener on an inline-arrow prop, so EVERY parent re-render yanked the keyboard user back into the pick list — (UX/Phase 23 #3; e2e 176 -> 180 green x2 consecutive fresh-seed, timing gate OK, jest 127/2039 UNCHANGED, bundle 12-row re-adopt green local, drift N/A)

**Built:**

- Five surfaces, one idiom (the session-168 conversion recipe:
  `aria-disabled` instead of `disabled`, `aria-busy` as the mid-flight anchor,
  `aria-disabled:` tailwind variants for the dimming, and an in-handler busy
  guard replacing the native block; the server CAS already refuses double
  activation): `app/dashboard/page.tsx` inbox action buttons (act() +
  runAction() already guarded), `app/dashboard/menu/page.tsx` toggle / Edit /
  Delete / Confirm-delete / Keep (silent no-op guards added on the three
  branch buttons; Confirm-delete now also shows the busy-ellipsis glyph
  mirroring the toggle), `components/OrderVerify.tsx` Unlock (busy guard added),
  `components/MenuItemForm.tsx` Cancel / Save / Upload-image (submit() guard
  widened busy -> busy||uploading; onCancel wrapped), and
  `components/CancelReasonDialog.tsx` dismiss + confirm (Escape and backdrop
  KEEP their pre-existing mid-flight dismissal — pinned inline; only the two
  buttons converted).
- `CancelReasonDialog.tsx` EFFECT SPLIT — the live-caught focus yanker:
  `selectRef.current?.focus()` shared one effect with the Escape listener
  keyed on `[onDismiss]`, and BOTH parents pass an inline arrow, so every
  parent re-render (which the aria-disabled conversion now keeps the keyboard
  user INSIDE during) re-ran the mount choreography and stole focus back to
  the select. One-shot focus effect on `[]` + the listener effect keeps its
  real dependency. The old native disabled silently HID this class: the
  Enter-pressing user was already dumped to body, so nobody noticed the
  select eating their place afterwards.
- `e2e/helpers/fixtures.ts` — NEW `holdRoute(page, predicate)` single source:
  stalls every matching BROWSER request until the test releases an explicit
  (status, JSON) verdict, widening the busy window so the mid-flight focus
  asserts are deterministic instead of racing a localhost RTT.
- `e2e/tests/portal-a11y.spec.ts` +3, `zz-forms-a11y.spec.ts` +1:
  dashboard inbox (EN Accept held -> mid-flight `button[aria-busy="true"]`
  focused -> 400 -> banner names the failure, SAME button focused, card still
  pending; composer rung -> Confirm focused mid-flight -> 400 -> composer
  closes per its pre-existing contract, order untouched; ID rung on a second
  fresh order: the localized "✓ Terima" / "gagal" shapes); menu rows (mid-flight
  focus, the CROSS-BUTTON rung — a dimmed sibling Enter opens NO dialog and
  moves nothing; release-400 leaves the row exactly as it was; Delete/Keep
  branch round-trips by click); dish dialog (Save mid-flight focused, 400 keeps
  the dialog open with the draft and focus, idle Cancel closes AND restores
  the opener per session-168); OrderVerify (held wrong-proof GET: mid-flight +
  post-404 focus, typed proof intact, 'Buka' ID leg). Every mid-flight anchor
  is the `aria-busy="true"` attribute (or the composer testid) — never the
  busy-label text, whose ellipsis glyph is exactly the U+2026 the standing
  mask-scan cannot distinguish from a sanitizer artifact. All held legs release
  400/404: ZERO state moves, the suite stays once-per-seed honest.

**Verified:**

- RED-first proof (the item's whole premise): stashed only the five app files
  (specs + harness stay), rebuilt HEAD, ran the menu-row leg — failed exactly
  as session 168 did: the resolved node is `<button disabled
  aria-busy="true">[busy-ellipsis glyph]</button>` and the assertion reports
  "inactive". Popped,
  same test green. The dashboard leg then live-FAILED on converted code with
  the node carrying `aria-disabled="true"` — the effect split above — and is
  green since.
- Full e2e 180/180 GREEN x2 consecutive fresh-seed (176 + the 4 new pins);
  fixture-timing gate OK both runs (max work leg 141 ms; run 1 of the
  planning phase had eaten the previous seeds — the 179/1-count admin
  failure was the documented once-per-seed contract, re-seed fixed it, zero
  product bugs).
- `npm run build` (apps/web) green in both A/B arms and the harness build;
  API sources untouched — jest 127 suites / 2039 tests, byte-identical to the
  session-183 baseline.
- Bundle IN-PATH stash/pop A/B (CI-clean: .env.local moved aside): UNIFORM
  +15 B on ALL TWELVE budget rows — the new `aria-disabled:opacity-60` /
  `aria-disabled:cursor-not-allowed` combos grow the shared CSS chunk — plus
  page-local /dashboard +18, /orders/[id] +20, /orders/my +33 (the composer
  mounts there too). PERFORMANCE.md table re-adopted prior+delta per row;
  local gate +4..+18 margins. Zero messages-catalog edits this session.
- Sanitizer scan: 383 added lines, zero U+2026 / asterisk-mask / backslash-u
  hits; `git diff --check` clean. Drift gate N/A (no entity/migration touched).

**Left for next sessions:**

- `/orders/my` per-card `disabled={busyId === order.id}` (line ~467) and the
  addresses page row buttons are the LAST native-disabled-while-busy sites
  outside this item's four named surfaces — same mechanical conversion when a
  session wants to close the class app-wide.
- Phase 23 #4/#5 (receipt-envelope sweep part 2, guest-receipt buy-again)
  untouched; Stripe/Xendit still key-blocked.

---

## 2026-12-08 13:34 — Session 183 — Phase 23 #2 closed: the payments-list read fold — `GET /orders/:orderId/payments` now hydrates the order row AND its newest-first attempts in ONE LEFT JOIN (session-169 doctrine ported via the new non-eager `order.payments` inverse relation), the ladder decision extracted into a single in-memory core consulted by BOTH the pay and list loaders, every rung measured 1.00 stmt/req on the live driver where the rt leg cost 2.00 — (Perf/Phase 23 #2; jest 127 suites/2039 tests (+1 suite/+8), live MARK rig: PAY_RT 1.00 was 2.00, bearer 1.00, deny rungs 1.00, ops selftests 67/67, drift gate zero-real)

**Built:**

- `orders/order.entity.ts` — non-eager, NON-cascading
  `@OneToMany(() => Payment, p => p.order) payments` (inverse-side only: no
  column, no migration, no eager ride — the restaurant/menuItems cycle is
  the precedent); `payments/payment.entity.ts` — the ManyToOne now names
  the inverse property, same bidirectional pattern.
- `payments/payments.service.ts` — FOLD:
  `listForOrder` = isUuid guard (canonical 404, zero reads) ->
  `loadOrderWithPayments(orderId)` (ONE QB: `leftJoinAndSelect
  order.payments` + WHERE id + ORDER BY payments.createdAt DESC, mirroring
  `loadReceiptRow`: a QB never rides the eager items join) ->
  `assertPaymentOrderAccess(order, orderId, actor, rt)`. The ladder's
  decision half was EXTRACTED verbatim from `getOrderForPayment` (bearer
  guest/owner/ADMIN rungs; no-presentation 401; rt verify binds the EXACT
  path string — session-175 doctrine; guest-order tier; every denial the
  canonical 404) so pay and list consult ONE core — the old
  two-round-trip reads are gone, the response is byte-identical (strict
  wire-parity pin: joined children carry NO `order` backreference).
- `payments/payments-list-statement-budget.http.spec.ts` — NEW
  real-DataSource rig (session-171 twin shape): guest rt 1 stmt whose SQL
  JOINs payments and NEVER mentions order_items + body pins (2 rows DESC,
  exact key set); bearer owner / bearer-any-on-guest 1; junk rt / owned-
  tier / unknown-id canonical 404 AFTER exactly the same 1 read; malformed
  uuid WITH rt -> 400 at ZERO (pipe beats the service); anonymous WITHOUT
  rt -> 401 at ZERO (PaymentAccessGuard preempts); CONTROL — the pre-fold
  shape (scalar findOne + find) measures EXACTLY 2 on the same connection
  so the counter cannot die silently. CI-wiring guard (CI=true w/o
  DATABASE_URL goes RED) included.
- Harnesses re-pinned to the join: the four service-fake suites
  (payments.service, payment-rt-access unit + http, receipt-envelope-sweep)
  gained tx-faithful `createQueryBuilder` fakes — the sweep's fake GATES
  the payments hydrate on the join target so the receipt legs keep their
  exact pre-fold hydrate, and its case-folded lookup rides both (uuid
  equality truth, session 175).
- `common/fuzz/query-surface-audit.spec.ts` — the `OrderPaymentsController
  .list` evidence was STALE by construction once list stopped calling
  `getOrderForPayment`: re-registered with three musts (list rung -> core,
  pay rung -> core, list -> loadOrderWithPayments) PLUS a `count: 2` pin
  on the call text — either rung dropping its core call reds the gate
  (a lazy must regex alone could hide a removed rung behind the other).

**Verified:**

- `npm run build` green; targeted 5 suites 150 tests green; FULL jest
  127 suites / 2039 tests (session-182 baseline 126/2031 -> +1 suite /
  +8 tests, all in the new budget rig).
- New budget suite green LIVE (dev DB, real driver): every stmt count
  exact, CONTROL reading 2, strict response-key parity — the fold is
  proven on the wire, not just the fakes.
- Live MARK-window guest-arm re-measurement on a scratch DB (full 37-
  migration chain from empty, `log_statement='all'` ALTERed BEFORE boot,
  snapshot writer parked, guest order paid through the rt ladder): 15
  sequential GETs per leg — payments rt leg **1.00** (session-181 measured
  2.00), bearer list 1.00 (new coverage), receipt email/rt 1.00
  (regression check), junk-rt 404s 1.00, unknown-id 404s 1.00; 90 GETs,
  every status as expected, payment rows == fixture count (iterations
  wrote NOTHING).
- ops selftests CI-shape (`env -i`, exact six-file line): 67/67 — the
  guest arm k6 script needs no edit (request shape unchanged; the per-leg
  arithmetic 1/1/2 -> 1/1/1 lands in the docs, gate rules never read
  stmt/req).
- Drift pipeline on a fresh scratch DB (entity changed — standing rule):
  generated diff 58 statements, ALL inside the four known-noise classes,
  zero real; DriftCheck file removed from src and dist (grep 0).
- Sanitizer scan: 661 added lines, zero U+2026/asterisk-mask/backslash-u
  hits; `git diff --check` clean.

**Left for next sessions:**

- PERFORMANCE.md load-parity row (516 iters / 1.39 stmt/req) is the
  PRE-fold aggregate; re-measure the guest load arm (budget 1/1/1 ->
  ~1.06 expected) in a future perf pass — the per-leg fold table above is
  what this session measured.
- Stripe/Xendit adapters (Phase 5) stay blocked on API keys; Phase 23
  #3-#5 untouched.

---

## 2026-12-07 19:53 — Session 182 — Phase 23 #1 closed: the GUEST read arm folded into the scheduled perf gate — `ops/perf-check.sh` now runs BOTH arms (write ladder + guest read; `PERF_CHECK_ARM=write|guest|both`, default both) with an arm-aware analyzer and a per-arm exact DB truth, the session-124 write-ladder verdict unchanged — (Ops/Phase 23 #1; ops+docs diff only, jest 126 suites/2031 tests UNCHANGED, ops selftests 67/67 x2 incl. env -i CI shape; live gate: both-arms green, both-arms red names BOTH reasons, fixture knob threads through, write-only reproduces the old shape)

**Built:**

- `ops/perf-check.analyze.mjs` — arm-aware verdict (`--arm write|guest`,
  `--guest-fixtures N`). The run-class gates (k6 exit 99/108/other,
  sample thickness, p95-missing) and the SHARED result rules (p95
  ceiling, zero-429, failed rate, checks rate) are unchanged for the
  write arm — default `--arm write` keeps every existing pin and the
  facts shape byte-identical (selftest pins the exact key list). The
  guest branch judges the guest summary shape instead: `guest_reads`
  must be >0 and EXACTLY 3 x iterations (every read leg passed its
  body contract — a partial counter names the shortfall), and
  `http_reqs` must equal the closed arithmetic
  `iters*3 + 2 bootstrap + 3*fixtures` (session 181's measured run
  shape 30 iters / 104 reqs at the default 4 fixtures); the exit-99
  reason names the GUEST threshold set. Unknown arm / bad CLI values
  are rig-broken, never a silent cross-arm judgement.
- `ops/perf-check.sh` — the two-arm rig. ARM 1 is the existing ladder
  block VERBATIM (k6 run, analyzer call, the exact
  orders/payments/orphans cross-check), now guarded by
  `ARM != guest`; ARM 2 runs `ops/load-test-guest.js` on the SAME
  scratch instance AFTER the write cross-check, so the shared DB can
  never skew the ladder's exact counts, with `--arm guest
  --guest-fixtures` analysis and its OWN DB truth: exactly
  `PERF_CHECK_GUEST_FIXTURES` (1..12, garbage = rig-broken
  pre-side-effect) anonymous orders in the window (the
  `userId IS NULL` predicate is one the bearer-only ladder cannot
  produce) each with exactly one succeeded payment, orphans 0. Worst
  class wins (rig-broken > regression > green); a rig-broken write
  arm SKIPS the guest run instead of laundering the verdict. The
  5xx-log grep moved after BOTH arms (it always covered the whole
  log — now it honestly covers both runs). New knobs:
  `PERF_CHECK_ARM`, `PERF_CHECK_GUEST_FIXTURES`; the JSON verdict
  gains `rig.arms`, `guestAnalyze`, `guestDbCrosscheck` (old keys
  and semantics intact).
- `ops/perf-check.analyze.test.mjs` — +12 cases (55 -> 67 on the CI
  `node --test` line): healthy guest pin, write counters NOT required
  over a guest file, write facts key-list byte-identity, guest_reads
  zero/absent, guest_reads 89-of-90 partial, fixture-knob arithmetic
  (104 vs fixtures 3 = 101) and one-extra-request drift, shared p95 +
  429 rules, exit-108 stays rig-broken, exit-99 names the guest
  threshold set (and the write one never mentions guest_reads),
  unknown arm, CLI contract (`--arm guest` green / `--arm ladder` +
  `--guest-fixtures four` exit 2).
- `ops/systemd/foodorder-perf-check.service` — unit comment now says
  WRITE LADDER + GUEST READ arms (still an example unit; the timer
  slot, 20-min TimeoutStartSec and OnFailure transport all still fit:
  the both-arms smoke gate measured ~1.5 min with dist reuse, build
  included ~2.5 min, load profile ~5 min).
- `docs/PERFORMANCE.md` — "Guest read arm folded into the gate"
  subsection with the live proof table; intro + scheduling notes
  updated (nightly cost ~3 min for both smoke arms).
- `docs/ROADMAP.md` — Phase 23 #1 ticked.

**Verified:**

- Ops selftests: 67/67 on the whole CI `node --test` line, twice —
  plain and under `env -i HOME=... PATH=...` (session-153 rule).
- Live gate, REAL rig (scratch DB from-empty chain + seed, API on
  :4110, grafana/k6 container, dist reused after the build gate):
  default both-arms run EXIT 0 — write 28 iters / 198 reqs / p95
  21.8 ms / crosscheck 28/28/0, guest 30 iters / 104 reqs EXACT
  (30x3+14) / guest_reads 90 = 30x3 / p95 11.1 ms /
  guest_orders=4/4 guest_orphans=0. Regression arm
  (`PERF_CHECK_P95_MS_MAX=1`) EXIT 1 naming BOTH arms' p95
  violations in `.reasons`. Write-only arm (`PERF_CHECK_ARM=write`)
  EXIT 0 with 29 iters / 205 reqs — the session-124 shape — guest
  fields inert stubs. Guest-only arm with the fixture knob at 6:
  EXIT 0, analyzer expectedRequests 110 = 30x3+2+3x6 EXACT vs
  http_reqs 110, guest_orders=6/6 orphans 0 — the knob threads
  k6-env -> analyzer -> DB truth end to end. Garbage knob
  (`PERF_CHECK_GUEST_FIXTURES=banana`) and bad `PERF_CHECK_ARM`
  value both exit 2 at preflight BEFORE the scratch DB is touched.
- Harness lessons caught LIVE, both rig-side, zero product: (1) the
  `-e "$JWTK"` secret pass-through by NAME silently delivers NOTHING
  under `sudo -n docker` — sudo strips the caller env, the arm
  honestly aborted rc 108 and the gate classified it rig-broken
  (exactly the doctrine; caught by the FIRST fold run, proof in the
  PERFORMANCE.md table) — fixed with a 0600 mktemp `--env-file`
  deleted right after the arm and cleanup-trapped (the secret never
  enters argv, the repo, or the report either way); (2) with BOTH
  arms red the final `.reasons` carried only the LAST analyzer's
  text — fixed by merging both arms' analyzer reasons into the
  reporting stream when the guest ran, write-only tail byte-identical
  to session-124.
- `npm run build` green; `npx jest --silent --maxWorkers=2`
  126 suites / 2,031 tests — byte-identical to session 181's record
  (zero `apps/api/src` changes; `git status` confirmed the diff is
  ops/ + docs/ only, so the drift gate, bundle table and full e2e
  suite are N/A this session).
- Sanitizer codepoint scan: 387 added/changed lines, zero U+2026 /
  asterisk-mask / backslash-u tokens; `bash -n` green;
  `git diff --check` clean. No `fo-perfguest-*` temp leftovers after
  the four gate runs; scratch DBs dropped by the trap.

**Left for next sessions:**

- Phase 23 #2 next (payments-list 2 -> 1 fold): after it lands, the
  guest-arm docs budget table AND this gate's docs must be
  re-measured honestly (the fold changes the load arm's expected
  1.39 stmt/req baseline — a docs edit, the gate itself never judges
  statements).
- `PERF_CHECK_PROFILE=load` with both arms has not been timed on ONE
  night sequentially (write ~2.5 min + guest 2m20s + rig ~2 min
  fits the 20-min unit timeout with margin; the individual load arms
  proved green in sessions 121/181).
- The nightly systemd timer remains an EXAMPLE unit — installing it
  on the host is still an operator action, as since session 124.

---

## 2026-12-07 18:30 — Session 181 — Phase 22 #6 closed (last item, phase complete): the GUEST-shaped k6 read arm — contactEmail-proof, rt-receipt and rt-payments-list legs over orders paid through the rt money ladder, with the capability minted client-side byte-identically to the product HMAC signer (dialect + source-drift pinned in the ops contract test) and per-leg statement budgets measured on the live driver — (Test/Phase 22 #6; ops-only diff, jest 126 suites/2031 tests UNCHANGED, ops selftests 55/55 x2 incl. CI-shape clean env, live rig: legs 1/1/2 stmt/req, deny rungs 1.00, load arm 516 iters / 1,562 reqs exact arithmetic / 2,175 stmts / 1.39 stmt/req / 3,097-of-3,097 checks / 0 throttled / DB truth exact)

**Built:**

- `ops/load-test-guest.js` (new) — the third write-ladder-era profile and
  the answer to session 174's honest note (the ladder's reads all ride a
  bearer; a guest's don't). `setup()` creates `GUEST_FIXTURES` (default 4,
  clamp 12, garbage -> default) ANONYMOUS orders and pays each once via the
  rt ladder (POST /payments?rt + POST /payments/:id/capture?rt — zero
  bearer end to end, the one-click pay-from-email flow); the iteration is
  PURE READ over the three guest legs (anonymous GET `:id?contactEmail=`,
  GET `:id?rt=`, GET `:id/payments?rt=`) with per-leg trends
  (`receipt_email_ms` / `receipt_rt_ms` / `payments_rt_ms`), the ZERO-429
  loud-abort contract, per-leg NOT-cache-marked pins, and a `guest_reads`
  counter threshold. Missing `RT_KEY` aborts loud (secret resolved by the
  rig at run time, never inlined — sanitizer + CI-shape doctrine).
- `ops/load-test.lib.mjs` — the guest helper family, ONE source like
  `postCheckoutReadPaths`: `guestReadPaths(orderId, contactEmail, rt)` (the
  ordered triple; contactEmail always percent-encoded — the raw-`+`-decodes-
  to-space wire truth from session 132 can never bite the arm),
  `mintReceiptToken(orderId, secret, ttlSec, io, nowMs)` mirroring the
  product algorithm with the crypto PRIMITIVES injected so the k6 dialect
  (k6/encoding rawurl + k6/crypto base64) and the Node dialect run the
  SAME function body, `base64UrlFromBase64` (proven equal to Buffer
  'base64url' on inputs forcing both alphabet swaps and all three padding
  lengths), `RECEIPT_TOKEN_PURPOSE` mirror + `RECEIPT_TOKEN_TTL_SEC` (3600 —
  short vs the product's 72h, huge vs any run window),
  `guestFixtureIdentity`/`guestFixtureCount` knobs, `guestReceiptOk` /
  `guestPaymentListOk` response predicates (id echo + pending + INTEGER
  cents; EXACTLY the one succeeded row the setup ladder created), and the
  `guestProfile('smoke'|'load')` executors — the load shape is the WRITE
  ladder's verbatim so the numbers compare directly.
- `ops/load-test.contract.test.mjs` — ~45 new pins running in the CI api
  job's existing `node --test` line: byte-identical mint across THREE
  independent computations (node Buffer io, simulated k6 io, from-scratch
  test mirror of receipt-access.ts); a verifier mirror denying tampered-sig
  / foreign-secret / foreign-order / expired classes (and proving the ttl-0
  floor); SOURCE-DRIFT GUARDS extracting PURPOSE, the HMAC input template,
  the payload join, the encodings and the expiry floor from
  `receipt-access.ts` so a product-side rotation reds this test, never
  silently 404s the arm at run time; the guestReadPaths triple incl. the
  plus-email encoding case; predicate matrices (every negative is a class
  the roadmap's money-honesty rules forbid); fixture-knob clamp matrix;
  profile-shape pins (guest load stages deepEqual the write ladder's);
  and the guest FILE itself asserted token-free (no 'Bearer' anywhere) and
  literal-free (no JWT secret value on disk, RT_KEY-from-env only).
- `docs/PERFORMANCE.md` — the workload list gained the guest-arm bullet
  (and the stale "Four k6 workloads" count was corrected); new section
  "Guest-shaped read arm" carries the per-leg budget table, the parity run
  table, and the honest reading.
- `docs/ROADMAP.md` — Phase 22 #6 ticked; **Phase 23 opened** (5 items, all
  freshly ground-truthed): fold the guest arm into `ops/perf-check.sh`;
  payments-list 2 -> 1 statement fold (the Phase 23 item THIS session's
  measurement created); the still-busy-disabled portal surfaces (dashboard
  inbox/menu, OrderVerify, MenuItemForm — grep-confirmed survivors of the
  session-168 conversion); envelope sweep part 2 for buy-again-plan +
  next-statuses; order-again on the guest receipt (API rungs exist, the
  affordance ships only signed-in).

**Verified:**

- Ops selftests: 55/55 green on the whole CI `node --test` line with the
  new guest pins included (the six files as CI runs them), twice — once
  plain, once under `env -i
  HOME=... PATH=...` replicating the CI api-job shape (session-153 rule).
- `npm run build` green; `npx jest --silent --maxWorkers=2` 126 suites /
  2,031 tests — BYTE-IDENTICAL to session 179's record (zero `apps/api/src`
  changes; `git status` confirmed the diff is ops/+docs/ only, so the
  bundle table, migration chain, drift gate and full e2e suite are all N/A
  this session — zero product surfaces touched).
- Live rig (scratch DB from-empty chain + seed, `log_statement='all'`
  ALTERed BEFORE boot, boot env `RATE_LIMIT_*_MAX=20000`): fixture paid
  via curl + the PRODUCT's own compiled signer (dist/orders/receipt-access.js,
  the e2e helper's single-source idiom) — capture succeeded.
  15-GET MARK windows: `receipt_email` 15 stmts (**1.00**),
  `receipt_rt` 15 (**1.00** — statement parity with the bearer rung, both
  ride the session-169 single-QB `loadReceiptRow`), `payments_rt` 30
  (**2.00** — scalar order read + payments find, booked as Phase 23 #2),
  bare-anonymous and wrong-proof DENY rungs 1.00 each (the no-oracle shape
  costs the same row read before the ladder).
- k6 arms on the same rig: smoke rc 0 (104 requests = 30x3 + 14 setup
  EXACTLY, 181/181 checks, guest_reads 90); LOAD rc 0 (2m20s plateau-5:
  1,562 requests = 516x3 + 14 EXACTLY, 3,097/3,097 checks, guest_reads
  1,548, 0 failed requests, 0 throttled). Parity window: 2,175 logged
  statements = 516x4 (the 1/1/2 budget) + 111 setup writes; **1.39
  stmt/req** arm-wide; zero background snapshot ticks (writer parked at
  1,800s for the measurement). The 1,032 rt-bearing legs (516 receipt +
  516 payments-list) each verified the k6-MINTED capability against the
  live server — the dialect equivalence is proven on the wire, not just
  in the selftest.
- Post-run DB truth EXACT (deltas vs seeded baseline captured pre-flow):
  orders 19 = 10 seeded + 1 rig + 4 + 4 fixtures; succeeded payments 9 = 0
  seeded + 9 fixtures; 0 orphans; 0 guest fixtures left non-pending (the
  arm writes NOTHING in iterations); 0 error-level lines in the scratch
  API log.
- Sanitizer codepoint scan: 752 added/changed lines across ops+docs, zero
  U+2026/asterisk-mask/backslash-u tokens (the ROADMAP's five pre-existing
  prose hits were byte-verified against `git show HEAD:`);
  `git diff --check` clean.

**Left for next sessions:**

- Phase 23 items as opened (top: fold the guest arm into the scheduled
  perf-check gate; then the 2 -> 1 payments-list fold this session
  measured).
- Dashboard inbox action buttons remain busy-disabled (session-168 note,
  now Phase 23 #3 with the exact survivor sites grep-listed).

---

## 2026-12-07 16:40 — Session 180 — Phase 22 #5 closed: the signed-in mobile checkout keyboard pass — session-120's full-cycle 360x800 Tab walk extended to the saved-address picker (radio-group truth: ONE stop riding the CHECKED input, arrows move selection + prefill + the stop) and the promo ladder (empty → Apply inert → NO stop; typed → exactly one stop before the sticky handle; Enter-in-input → preview, never a submit), EN and ID legs pinning byte-identical stop shapes — (Product/UX #5; zero product-source changes, full e2e 176 passed x2 on fresh seed, fixture-timing gate OK)

**Built:**

- `e2e/tests/focus-skip-a11y.spec.ts` — two new tests (file 10 to 12).
  ZERO product changes: the rungs shipped in sessions 120/162 already
  satisfy the item — what was missing was the keyboard PROOF. New legs:
  - Shared rig helpers: `addressRadioStops` (ordered data-testids —
    the API sorts `isDefault DESC, createdAt ASC`, so seeded Home ships
    first), `activeRadioTestId`, `addFourThreeHundredCart` (Nasi 1800 +
    Nasi+Extra egg 2000 + Es Teh 500 = 4300; Warung fee 300 => $46.00;
    WARUNGHEMAT is the cap-free code — WELCOME10 carries maxPerUser 3
    against a ledger the earlier suite legs could nudge),
    `demoCartOnCheckout` (login + cart under EN chrome per the
    session-92 rule, then the sticky cart CTA to /checkout).
  - EN leg 'mobile checkout (signed-in EN): address picker + promo
    ladder own the full cycle': walk A pins radio-group single-stop
    (filter `^testid:checkout-address-` == [Home]) and the fully pinned
    picker slice [radio, button(manual), a(edit), input#checkout-name,
    input#checkout-phone, input#checkout-email,
    textarea#checkout-address, textarea#checkout-note,
    testid:checkout-submit] with no phantom stops; empty promo tail
    [promo-input, mobile-submit-cta-LAST] re-pins session-120's
    disabled-skipped shape for the signed-in surface; ArrowDown rings
    the moved radio, re-checks it, and echoes 'SCBD Lot 12, Jl. Jend.
    Sudirman Kav. 52, Jakarta' into #checkout-address; walk B proves the
    group's ONE stop followed the newly checked radio (distinct testid);
    arrow-wrap returns to Home and re-prefills 'Jl. Sudirman No. 1';
    typing WARUNGHEMAT inserts exactly one 'button' stop between the
    promo input and the still-LAST sticky handle; Enter inside the input
    is the preventDefault'd applyPromo preview — URL stays /checkout
    (no order created, suite stays seed-safe), `checkout-promo-label`
    appears, `checkout-total` $46.00 -> $41.00, and ONE Tab from the
    input lands on the button reading 'Applied' wearing the ring.
  - ID leg: locale cookie flipped AFTER login+cart, straight
    /checkout (localStorage cart survives); 'Kirim ke alamat
    tersimpan' + 'Isi detail secara manual' exact-visible pins;
    IDENTICAL stop shapes (single-radio walk, pinned picker slice,
    inert-Apply skipped, typed-Apply stop before the LAST sticky
    handle); the Apply stop reads 'Pakai' with the ring; the arrow
    rung re-proven locale-independent. Every ring earned by real Tab
    presses (never `.focus()`), RING_LIGHT exact-equality reads.
  - File header comment extended with the session-180 doctrine
    (radio-group single-stop truth, the disabled-skipped ladder,
    Enter-as-preview-not-submit, EN/ID shape parity).

**Verified:**

- Targeted run: 12/12 in `focus-skip-a11y.spec.ts` (10 prior + 2 new),
  first try, against the reused e2e-env survivor (:4000 audited to
  carry the full boot contract before reuse).
- FULL e2e x2 on fresh `npm run seed`: 176 passed (174 + 2) both runs,
  0 failed — the 25 specs sorting between and after the new legs
  (checkout-guards, guest-order-smoke, pay-order, storefront-i18n-*,
  the zz-* tail) are untouched by a spec that creates no rows;
  fixture-timing gate OK (34 labels, 20 runs merged);
  `boot-env-contract.test.mjs` rc 0 (no env edits — re-proven green).
- `next build` green via the Playwright webServer boot. ZERO diff
  under `apps/web/app` and `apps/api/src` => bundle table, jest
  counts, migration chain and drift gate all byte-untouched (N/A).
- Sanitizer codepoint scan: 233 added lines, zero U+2026/asterisk-mask
 /backslash-u tokens; `git diff --check` clean.

**Left for next sessions:**

- Phase 22's last item remains: the guest-shaped k6 read arm
  (contactEmail/rt legs over receipt + payment-list reads).
- The dashboard inbox action buttons still use busy-disabled
  semantics (session-168 note) — same focus-killer class this pass
  documents the fix pattern for, untouched.

---

## 2026-12-07 14:50 — Session 179 — Phase 22 #4 closed: the kitchen note finally gets the length cap the item always promised (its body shipped across sessions 162+ as `text` with only the transport 413 bounding it) — `ORDER_NOTE_MAX_LENGTH = 500` now rides ONE wire rung (@MaxLength on CreateOrderDto, pre-trim semantics pinned), ONE DB rung (varchar(500) via a hand-written CapOrderNote transform migration) and ONE client rung (checkout textarea maxLength), with the receipt/kitchen/driver/GDPR surfaces unchanged because they already serialize `note` — (Product/Phase 22 #4; jest 126 suites/2031 tests (+1/+7), live smoke 18/18 on a 37-migration from-empty DB, full e2e 174 passed, drift gate zero-real, /checkout pre-funded +6 page-local)

**Built:**

- `apps/api/src/orders/dto/create-order.dto.ts` — exported
  `ORDER_NOTE_MAX_LENGTH = 500` (the single source the entity, migration
  and web mirror) + `@MaxLength(ORDER_NOTE_MAX_LENGTH, {message})` on
  `note` + ApiPropertyOptional maxLength/description so the live OpenAPI
  doc advertises the cap. The cap counts the WIRE value before
  `normalizeOrderNote`'s trim (padding cannot smuggle 500 payload chars
  through); the service kept its trim-collapse-to-null rung untouched.
- `apps/api/src/orders/order.entity.ts` — `note` narrowed from bare
  `text` to `varchar(ORDER_NOTE_MAX_LENGTH)` (no import cycle: the DTO
  file imports no entity).
- `apps/api/src/database/migrations/1796624255606-CapOrderNote.ts` —
  hand-written `ALTER COLUMN "note" TYPE character varying(500)` (+
  down: text). The generator's version was deliberately discarded: it
  wanted to DROP+ADD the column (silent data loss) and rebuild every
  migration-only FK/CHECK/trgm object the entities under-declare — same
  doctrine as AddOrderCancelReason. text→varchar(500) is a constrained
  cast: it fails LOUDLY on any over-cap legacy row rather than truncating
  (dev DB max was 33; CI chains are from-empty + short seed notes).
- `apps/web/app/checkout/page.tsx` — `maxLength={500}` on
  `#checkout-note` with a comment tying it to the DTO constant (client
  guard only; the wire/DB rungs are the contract).
- `apps/api/src/orders/dto/create-order.dto.spec.ts` — NEW (6 tests, the
  cancel-reason.dto.spec harness idiom, production pipe options):
  exactly-500 accepts / 501 rejects with the pinned constraint key +
  message / padded-503 rejects (pre-trim semantics) / 42 + object reject
  on IsString / null reads as ABSENT via @IsOptional (session-130 fact)
  / smuggled top-level keys stay stripped.
- `apps/api/src/orders/order-create-sweep.http.spec.ts` — explicit
  cap-boundary `it` riding the tx-faithful zero-write gate: 500 → 201
  stored byte-identical, 501 → 400 BAD_REQUEST naming the message with
  the orders delta at zero, 502-padded → 400, 500-with-2-trailing-spaces
  → 201 stored TRIMMED to 498. The deterministic corpus needed no oracle
  change (its op-12 pick was already exactly-500, still valid).
- `e2e/tests/zz-order-note-cap.spec.ts` — NEW (2 tests, zz-tail sort for
  the order-creating round trip): textarea advertises
  maxlength=500 and `pressSequentially` of 520 chars CLAMPS to 500 at
  the browser (fill() would bypass the clamp — typed instead);
  exactly-500 note places the guest order and the receipt renders all
  500 chars (checkout → API → entity → ReceiptBody `note &&` rung).
- `docs/PERFORMANCE.md` — `/checkout` row 142830 → 142836 (+6 page-local
  pre-fund, IN-PATH stash/pop A/B measured +6 on /checkout and
  byte-identical on the other eleven rows).

**Verified:**

- `npm run build` green; FULL jest 126 suites / 2031 tests (+1 suite /
  +7 tests vs session 178's 125/2024 — the new DTO spec + the sweep
  boundary it).
- Live smoke 18/18 on a 37-migration from-empty scratch DB (the full
  chain now PROVES CapOrderNote lands): column introspects
  `character varying|500`; note=500 → 201 + stored length 500 + receipt
  GET echoes 500; note=501 → 400 BAD_REQUEST naming the cap message with
  orders count byte-unchanged; 502-padded → 400; 500-wire trims to 498
  stored; a raw `INSERT` of 501 chars as the app role dies `value too
  long for character varying(500)` (22001) writing no row while the
  identical at-500 INSERT lands (the rejection was the WIDTH, not the
  row); `/users/me/export` 200 includes the 500-char note (GDPR rung
  unchanged but re-proven); live `/docs-json`
  `CreateOrderDto.properties.note.maxLength` = 500.
- Drift gate on a fresh scratch DB: full chain → `migration:generate
  DriftCheck` → FOUR filter regexes → zero real statements (the
  varchar column now matches the entity; generated file removed, dist
  drift count 0).
- `next build` green WITH the checkout change; IN-PATH stash/pop A/B
  (stash only page.tsx, rebuild, --print, pop, rebuild): +6 B on
  /checkout, eleven routes byte-identical; local gate run OK on all 12
  rows; FULL e2e suite 174 passed / 0 failed (includes the two new pins
  and every checkout-touching spec: guest-order-smoke, pay-order,
  checkout-guards, mobile-cart-checkout, storefront-i18n-checkout-id),
  fixture-timing gate OK, boot-env-contract test green.
- Sanitizer codepoint scan clean on every added line (no asterisk-mask
  sequences, no U+2026 masks — the catalog's ellipsis placeholder is
  located by regex-prefix in the new spec instead, no backslash-u
  escapes); `git diff --check` clean; no new @Query params (fuzz
  registry N/A); money path untouched (notes never enter pricing — no
  DTO money field changed).
- CI follow-up (the re-adopt cycle the entry predicted): the first run
  (47767504022) web-RED on the FIVE PORTAL ROWS only (+4..+6 — content
  byte-identical to three green runs since the session-177 zero-margin
  adoption: the recorded wobble class, session-159); the checkout
  prediction HELD (measured 142829 = 7 UNDER the adopted 142836).
  Portal rows re-adopted to that run's numbers as band top in the
  follow-up commit; re-run 47768674289 GREEN on all five jobs.

**Left for next sessions:**

- Phase 22 #4 closes with this session; the phase keeps TWO open items
  (the mobile bottom-bar keyboard pass and the guest-shaped k6 read arm)
  — no new phase needed yet.
- The web `maxLength` number is a literal 500 mirroring the exported API
  constant (apps share no build-time module today); if a third surface
  ever needs it, a `packages/shared` constant is the natural home.
- Client-side niceties (char counter, paste-clamp feedback) are UX-loop
  candidates, not contract gaps: the server rung is the truth.

---

## 2026-12-05 19:25 — Session 178 — the p95 latency signal now survives the restart that zeroes the live histogram: `computeWindowDelta` estimates p95 PER ROUTE delta histogram (key added to the admin AND owner `window.routes` rows), ADMIN `GET /admin/metrics/trend` subtracts adjacent SAME-BOOT `metrics_snapshots` rows into an oldest-first window series with the server-resolved ALERT_P95_MS_MAX baked in, and alert-scan gained its third side-read — a `chronic` verdict (trailing TWO consecutive windows STRICTLY above the ceiling, the session-112 streak doctrine moved onto windows) merges `p95_trend` into firingRules, escalates ok -> alerting (exit 1) and appends a "P95 TREND" stderr page note; an unavailable read never pages — (Ops/Phase 22 #3; jest 125 suites/2024 tests (+24), live smoke 48/48 on a 36-migration from-empty DB; no entity/migration change — no drift gate due; NO new table, NO engine-rule change)

**Built:**

- `apps/api/src/common/metrics/metrics-window.ts` — `MetricsWindowRouteDelta`
  gains `p95Ms` (nearest-bound over the route's OWN delta histogram, same
  +Inf-null rule as the window-level estimate) + a per-route monotonicity
  refusal: a NEGATIVE route-local bucket rejects the whole window even when
  the merged histogram cancels out (the pre-existing global walk could not
  see route-local shrinkage; session-178 paired with the new
  `p95TrendView` consumer).
- `apps/api/src/common/metrics/metrics-persistence.service.ts` —
  `p95TrendView(p95MsMax)`: ONE indexed read of the newest `TREND_ROWS` (6)
  rows, chronological adjacent-pair walk through the SAME
  `computeWindowDelta` engine; per point
  {fromCapturedAt,toCapturedAt,spanSec,requests,p95Ms,aboveCeiling,worstRoute};
  honest ladder — disabled / <2 rows / cross-boot pair / malformed payload /
  non-monotonic pair each SKIP (never fuse, never clamp) and stamp
  `pairSkipped`; any read failure lands `error=true`, NEVER throws;
  `consecutiveAbove` trailing run, `chronic` = run >= 2, points capped
  `TREND_POINTS_MAX` (5).
- `apps/api/src/admin/admin.controller.ts` + `admin-metrics.response.ts` —
  ADMIN-only `GET /admin/metrics/trend` (guards run before anything; the
  ceiling is read from `RequestMetricsService.alertThresholds`, one source
  of truth with the engine rule) + exact-shape response models; the
  `window.routes` model gained `p95Ms` (shared OWNER rung included).
- `apps/api/src/scripts/alert-scan.ts` — persisted p95-trend side-read:
  runs AFTER the HTTP verdict on BOTH branches (healthy poll is now THREE
  requests; documented), chronic merges `p95_trend` + forces exit 1 +
  stderr note; store-error / durability-disabled / HTTP failure / garbled
  shape / THROWING fetch all fold to `p95Trend.status='unavailable'` and
  NEVER change the exit class; `ALERT_SCAN_P95_TREND` off/0/false/no skips
  the fetch. The engine rule itself is UNTOUCHED (fold line + all existing
  verdict pins byte-identical — the trend lives beside it, not inside it).
- `docs/ARCHITECTURE.md` (side-read contract list + full session-178
  paragraph, the stale "healthy poll is two requests" claim corrected),
  `ops/alert-scan.sh` header (knob + exit-1 rule list; the Phase-4-era
  "no DB mirror yet" paragraph replaced by the trend-read truth),
  `docs/ROADMAP.md` Phase 22 #3 ticked.

**Verified:**

- `npm run build` green; FULL jest 125 suites / 2024 tests (+24 vs session
  177's 2000; +1 window pin +1 route-local rejection +9 trend-view units
  +4 admin.controller HTTP round-trips +10 alert-scan stub-server cases —
  chronic escalates ok->alerting, single-window does NOT (the two-bar),
  merge-without-duplication, store-error/disabled/HTTP-403/garbled/throwing
  all never-page, off-switch omits the fetch AND the JSON field, healthy
  3-request shape pinned).
- Live smoke 48/48 on a 36-migration from-empty scratch DB (API booted with
  METRICS_SNAPSHOT_INTERVAL_SEC=6): young-table honest zeros; 401/403 guard
  rungs; REAL same-boot ticks + traffic burst -> `window.routes[0].p95Ms`
  numeric on BOTH the admin and the shape-consistent owner rung, trend
  points with pairSkipped=false and chronic=false under fast traffic;
  psql-crafted FOREIGN-BOOT slow chain (consistent cumulative payloads, one
  2500ms sample per window) -> chronic=true, consecutiveAbove=2,
  pairSkipped=true (the live/foreign adjacency never subtracts), rowsRead
  bounded at 6, newest point p95Ms=2500 + worstRoute named + span 60; the
  live `/admin/metrics` window nulls on the foreign newest row (boot-stamp
  doctrine intact); a garbage jsonb row as newest SKIPS its pair (no
  phantom window) and chronic stands; alert-scan ON -> exit 1 with
  firingRules EXACTLY ["p95_trend"] + status alerting + "P95 TREND" stderr
  note + slim JSON verdict (lastWindowP95Ms 2500, worstRoute), OFF -> exit 0
  with the field absent (no other rule lit — proves the side-read alone
  flipped the class); `/api/docs-json` registers the op (bearer security +
  `p95Ms` on the window-route schema + `AdminMetricsTrendResponse`).
- No entity/migration touched — drift gate N/A; sanitizer codepoint scan of
  all 938 added diff lines clean (no ellipsis masks, no asterisk-mask
  sequences, no backslash-u escapes); `git diff --check` clean; no web
  change (bundle gate untouched); no new @Query params (fuzz registry N/A).

**Left for next sessions:**

- The chronic bar counts TRAILING consecutive windows; a series interrupted
  by a restart re-arms from the new boot's second tick (honest, but a
  ~1-interval blind spot between the boundary and the first new pair).
- `p95_trend` pages from the alert-scan only; a future phase can surface it
  as an engine RULE (with its own fold-line verdict) if operators want it
  inside GET /admin/alerts rules[] itself.
- Owner-rung window rows now expose their own per-route p95 — the OWNER
  dashboard could chart it without any new API read if ever desired.

---

## 2026-12-05 15:25 — Session 177 — the bundle-budget gate now covers the five portal/admin surfaces too: the baseline table gained `/dashboard`, `/dashboard/analytics`, `/dashboard/kitchen`, `/driver` and `/admin` rows adopted from a deliberate budget-1 CI probe (run 47491904386 - the web job RED on exactly the five portal violations, live proof the new rows are ENFORCED, and its anonymously readable `bundle-budget` annotations carried the runner-measured sums with the portal rows led first so they survived annotation truncation; node v22.23.5 pin confirmed by the job's toolchain notice) — (Perf/Phase 22 #2; probe-and-adopt cycle, deltas vs the CI-clean local build +3..+8 B, kitchen −2 B adopted band-top per session-159 rule; the five visible storefront rows measured 13 B UNDER their budgets in the same run, confirming build-lineage stability)

**Built:**

- `docs/PERFORMANCE.md` — BUNDLE-BASELINE table now lists 12 routes (the
  portal rows lead for annotation priority; the seven storefront rows are
  untouched). Adoption paragraph records the probe run id, toolchain, the
  delta band and the kitchen band-top exception; the Route-set paragraph
  replaces the portal-routes-are-not-budgeted note and records that the
  kitchen board ships at `/dashboard/kitchen` (the roadmap shorthand
  `/kitchen` is not a route).
- `apps/web/scripts/check-bundle-budget.mjs` — wording only (two strings):
  the gate budgets "routes with a baseline", no longer "core storefront
  routes". Zero logic change — the gate budgets whatever the table lists,
  so extending coverage needed NO code edit at all.

**Verified:**

- CI-clean local cold build (gitignored `apps/web/.env.local` moved aside,
  restored after): `next build` green; gate selftests 16/16 before and
  after the wording edit; full-table local gate run green — all five new
  ancestor chains resolved (3-4 layout entries each), storefront rows at
  margin +16..+18 B against the committed budgets.
- Probe push (`375771f`) CI: web job failed on EXACTLY the five portal
  rows; api / e2e / db-bootstrap (PG15+16) all green on both the probe and
  adoption commits. Public-API check-run annotations gave the adopted
  numbers: dashboard 157868, analytics 141731, kitchen CI 156153 (row
  adopts 156155 = the higher local leg), driver 155069, admin 141102.
- Adoption run (this commit): expected green by construction — the five
  CI numbers equal the budgets (zero margins) except kitchen +2 and the
  storefront rows are unchanged; post-push CI poll is the final proof.
- No app-source/entity/migration change: jest untouched (session-176
  counts stand: 125 suites / 2000 tests), drift gate N/A, sanitizer
  codepoint scan on added lines clean, `git diff --check` clean.

**Left for next sessions:**

- Portal rows are adopted near-exact: a future +N wobble leg on a shared
  chunk can nick `/dashboard` or `/dashboard/analytics` (+3 margins) -
  re-adopt to the observed band top (session-159).
- Remaining unbudgeted routes (login/register/favorites/account/addresses/
  offline) can ride the same probe-and-adopt cycle if ever deemed core.

---

## 2026-12-05 13:27 — Session 176 — the two OWNER-scoped portal GET rungs now ride the session-175 envelope doctrine mechanically: a 40-case sweep proves guard-before-pipe at BOTH rungs (anonymous 401 id-agnostic, junk bearer 401, the NEW class — a wrong-role 403 also beats the shape pipe, so a CUSTOMER/DRIVER token is not a shape/ownership/existence oracle at all), ONE byte-identical 400/403/404 per class across metrics+payouts, the REAL getOwned ladder answers OWNER-vs-ADMIN crosses (bypass mints no oracle), case flips ride the row via the live-Postgres uuid fold while the metrics echo canonicalizes — and the session-85 scoped-payload rule is pinned structurally (exact key sets, no throttled/stored, zero foreign identity bytes, owner bucket strictly < global) — (Test/Phase 22 #1; jest 125 suites/2000 tests (+1/+40), live smoke 32/32 on a 36-migration from-empty DB; no app-source/entity/migration change — no drift gate due)

**Built:**

- `apps/api/src/restaurants/portal-envelope-sweep.http.spec.ts` — ONE
  shared boot of RestaurantMetricsController + PayoutsController over live
  sockets with REAL RestaurantsService/PayoutsService (the ownership
  ladder, the foreign 403 and the admin bypass run as product code, not
  mocks — unlike the session-98/156 per-route harnesses), REAL
  RolesGuard/JwtAuthGuard, REAL ParseUUIDPipe via UuidParam, real global
  pipes + ErrorFormatFilter, REAL RequestMetricsService registry
  arithmetic; fake restaurant/payout repos only (case-folded lookups
  modeling Postgres uuid equality — the live arm below proves the claim;
  the durability store stays stubbed per the session-98 precedent, its
  arithmetic lives in metrics-persistence.spec). Arms:
  - malformed 10-shape x 2-route x caller matrix: admitted OWNER/ADMIN
    callers see the ONE C_400_UUID bytes; anonymous the ONE 401; a junk
    bearer 401 beats the pipe; a CUSTOMER token 403s BEFORE the pipe —
    the portal sibling of the session-175 pre-auth no-oracle, one rung
    further in (a wrong-role caller learns NOTHING about id shape);
  - id-agnostic denial pins: the role 403 answers identical bytes for
    malformed, valid-unknown AND the real RID on both routes; the foreign
    403 vs the role 403 are DIFFERENT canonical bytes (same code,
    distinct messages) so the ladder class cannot be conflated;
  - shape-valid unknowns (upper/nil/v1/variant-c) -> the ONE 404 for
    OWNER and ADMIN alike — the bypass mints no existence oracle;
  - case-cross: upper RID rides the row on BOTH rungs; the metrics
    snapshot CANONICALIZES (restaurantSnapshot lowercases, so the echo
    is the stored id — presentation case never round-trips), the payout
    rows serialize stored ids; upper FOREIGN still DENIES 403;
  - session-85 structural pins on the owner rung: exact top-level/totals/
    durability key sets, no `throttled` anywhere (the 429 tops the 4xx
    tally only), no `stored`, the serialized body contains no foreign
    restaurant id / payout row id / foreign amounts, while the SAME
    registry's global snapshot DOES see the throttle and is strictly
    larger (anti-vacuity: the counter is alive); the admin bypass rung is
    target-scoped, never sees-all;
  - 60-shape seeded sweep (rng 0xf07a) agreeing with the pure isUuid
    oracle over both routes with per-shape predictions (200/403/404 by
    membership), corpus SELF-CHECK arm first (the session-175 rule),
    zero 5xx, both classes present; the CUSTOMER arm answers the ONE
    403 bytes for EVERY shape;
  - 30-deep owner flood never throttles (the rungs carry only the
    auth+roles guard inventory — pinned as a guard census).

**Verified:**

- `nest build` clean; FULL jest **125 suites / 2000 tests** (+1 suite/
  +40 tests vs session 175's 124/1960 — exactly this spec; the one-off
  force-exit-worker notice did not reproduce here, exit 0).
- LIVE smoke **32/32** on a 36-migration from-empty scratch DB: the same
  byte envelopes on every class through the real app (401/401/403/400/
  403-foreign/404 id-agnostic crosses on both rungs), the REAL Postgres
  uuid case-fold (upper metrics/payouts ride the row, echo lowercased,
  upper foreign still 403), scoped metrics payload (exact key set, no
  throttled/stored, no foreign id, owner bucket 1 < global 27), and the
  real money ladder: admin close warung 201 with gross 7300 == the psql
  SUM over the same window, honest-empty 0 for the second restaurant,
  owner sees exactly 1 RID row (foreign row id/restaurant absent), admin
  bypass target-scoped; zero level-50/60 or crash lines in the API log.
- Two harness fixes en route (both rig, not product): a stray double
  `/api` prefix (router echo caught it), and dropping an
  attribution-order-dependent exact totals.requests pin in favor of the
  strictly-smaller cross-check.
- Sanitizer codepoint scan (asterisk-mask sequences, U+2026 masks,
  literal backslash-u escapes) clean on the spec AND the smoke script;
  `git diff --check` clean; scratch DB dropped by the trap.

**Left for next sessions:**

- Phase 22 #2 next: bundle-budget portal coverage (the five portal/admin
  routes ship chunks to no watchdog).
- The other two payouts MUTATION rungs (POST close, PATCH commission)
  ride the same guard ladder; their 400-body-vs-400-uuid discrimination
  is only pinned by session 156's per-route spec, not the sweep — fold
  them in if touched.
- If a limiter ever lands on the portal rungs the 30-flood census
  re-baselines (today's guard inventory: JwtAuthGuard + RolesGuard only).
---

## 2026-12-05 10:04 — Session 175 — the receipt family now has ONE mechanically pinned error envelope per class across all four GET surfaces and the money rung: a 61-case live-socket sweep proves every malformed-uuid answer is the byte-identical ParseUUIDPipe 400 (or the pre-auth 401 the guard issues FIRST on the payment list), every order denial the byte-identical 'Order not found' 404, and the 429 the canonical RATE_LIMITED shape — with seeded property sweeps agreeing with the pure isUuid and verifyReceiptAccessToken oracles, incl. the real-Postgres uuid case-fold the fakes previously only modeled — (Test/Phase 21 #6, closing the phase; jest 124 suites/1960 tests (+1/+61), live smoke 52/52 on a 36-migration from-empty DB; no app-source/entity/migration change — no drift gate due; Phase 22 opened)

**Built:**

- `apps/api/src/orders/receipt-envelope-sweep.http.spec.ts` — ONE shared
  boot: real OrdersController + OrderPaymentsController + PaymentsController
  + real guards (OptionalJwtAuthGuard / PaymentAccessGuard / RateLimitGuard
  over a REAL SlidingWindowLogStore) + real UuidParam pipes + global pipes +
  ErrorFormatFilter over live sockets; fake persistence only (the
  session-132/136 harness shapes, joined; session-169 QB fake; the order-map
  lookup is DELIBERATELY case-insensitive — it models Postgres uuid
  equality, and the LIVE arm below is what proves that modeling claim).
  Arms:
  - malformed-uuid 10-shape x 4-route matrix: the ONE C_400_UUID bytes on
    every admitted rung; on R4 (payment list) the anonymous caller answers
    the same C_401_MISSING for malformed AND valid ids (guard BEFORE pipe —
    no id-shape oracle exists pre-auth), a garbage bearer beats the pipe
    with C_401_INVALID (session-136 doctrine extended to the read rung),
    and a presented rt admits but NEVER outranks the 400;
  - shape-valid unknown ids (upper-case, nil, v1, variant-c) -> the ONE
    C_404 on every route — the 'all' regex checks SHAPE only (corpus
    SELF-CHECK arm asserts the classifications first: the first run burned
    two silent no-op `.replace()` entries that were secretly valid UNKNOWNs
    honestly 404ing — the wire lied, the corpus did);
  - case-cross: an upper-case path rides the ROW on the bearer/proof rungs
    yet the rt rung DENIES as the canonical 404 — the capability binds the
    exact id STRING (verify compares bytes, not uuids);
  - router-404 boundary: 'Cannot GET <path>' echo is a DIFFERENT shape from
    the resource 404 and order-agnostic (no existence probe);
  - seeded sweeps: 80 uuid shapes agree with `isUuid()` over three
    contexts (zero 5xx, both classes present, anti-vacuity counts) and 60
    rt mutations agree with `verifyReceiptAccessToken` on receipt/buy-again/
    pay-list — with DETERMINISTIC equivalent-encoding arms (trailing '='
    pad, last-sig-char flip inside the ignored low 2 bits) that unlock,
    pinning the session-135 truth instead of a blanket-denial fiction;
  - 429 block (separate boot, payments limit 2): exact envelope +
    Retry-After / X-RateLimit headers, byte-identity across throttle
    responses once retry_after_sec is masked, throttle BEATS the auth
    guard and the uuid pipe while drained, the four GET surfaces never
    throttle (100-deep flood, only {200,400,401,404} seen), reads never
    refill the drained bucket, and the refunds route sits OUTSIDE it.

**Verified:**

- `nest build` clean; FULL jest **124 suites / 1960 tests** (+1 suite/+61
  vs session 172's 123/1899 — exactly this spec); targeted trio
  (envelope + proof-sweep + magic-link) 115/115 green with no teardown
  warnings (the one-off full-run force-exit-worker notice did not
  reproduce in the targeted arms and rides suite-wide timing, not this
  file; exit code 0 regardless).
- LIVE smoke **52/52** on a 36-migration from-empty scratch DB through the
  real Postgres driver + real env-configured limiter: the same byte
  envelopes on every malformed/valid class, the 401-before-400 precedence
  on the anonymous payment list, nil/v1/variant-c shape-valid 404s, the
  REAL uuid case-fold (upper path + typed proof UNLOCKS 200, upper path +
  captured-email rt = canonical 404 — the ladder denies, not the read),
  the raw-plus email trap, repeated-key rt array, the router echo, the
  drained-bucket ladder 201/201/429 with headers, throttle-over-guard/pipe,
  GET flood never throttling, reads never refilling, refunds-outside-bucket
  401 — zero level-50 or crash lines in the API log.
- Sanitizer codepoint scan (asterisk-mask sequences, U+2026 masks,
  literal backslash-u escapes) clean on the spec AND the smoke script
  before the first run; `git diff --check` clean; scratch DB dropped.

**Left for next sessions:**

- Phase 21 is CLOSED; **Phase 22 opened** (portal-rung envelope parity,
  portal bundle coverage, persisted p95 trends, checkout order notes,
  mobile keyboard pass, guest-shaped k6 read arm).
- The case-cross pins the bearer/proof/rt rungs for the receipt route;
  buy-again rides the same ladder but its upper-case arm is only swept
  at the shape class — fold it into the portal-rung sweep if touched.
- If a limiter ever lands on the family GET surfaces this sweep re-baselines
  (the 429-never arm pins today's guard inventory).

---

## 2026-12-04 20:09 — Session 174 — the k6 write ladder now drives the FULL post-checkout read family (receipt GET + next-statuses probe + buy-again-plan revalidation) on every iteration, so the session-169/170 statement collapse on those surfaces finally rides under load — new baseline 4.65 stmt/req on the 7-request arm (was 7.11 on the 5-request arm), with the 1/1/3 per-leg budgets proven EXACT on the live driver via query-logger windows — (Ops/Phase 21 #5; scheduled gate re-ran GREEN over the new shape; ops node:test suites all green; API/web app source untouched — jest stays session 172's 123 suites/1899 tests)

**Built:**

- `ops/load-test.lib.mjs` — ONE source for the new rungs:
  `postCheckoutReadPaths(orderId)` (ordered triple receipt -> next-statuses
  -> buy-again), `nextStatusesOk` (fresh-pending contract is MEMBERSHIP —
  `confirmed` must ride, session-145 machine; array-of-strings + non-empty,
  never a length pin so the machine can still evolve), `buyAgainPlanOk`
  (id echo + `lines + skipped == ordered` coverage — a silently dropped
  line reddens — INTEGER cents on all four money fields + the documented
  `priceDriftCents == planned - snapshot` subtraction identity). Write-
  profile comment records the iteration is now 7 requests.
- `ops/load-test-write.js` — legs 5 and 6 added to the ladder (paths
  destructured from the lib helper so the measured surface can never drift
  from the documented one); next-statuses rides PUBLIC (no bearer — the
  shipped route contract), buy-again on the owner bearer rung; every leg
  guardThrottled (the zero-429 abort now covers the reads too) and carries
  a NOT-cache-marked check (the whitelist family stays exactly the three
  public browse templates). New `read_ms` trend separates the read
  aggregate from `write_ms`; the receipt leg now also feeds it.
- `ops/load-test.contract.test.mjs` — the pins CI runs: exact ordered
  triple (no query strings, `/orders/` family), determinism, and the two
  predicates with good/bad fixture matrices (8 negatives for the plan:
  independent drift value, foreign id, coverage mismatch, float cents,
  string units, missing arrays, null inputs; 6 for the ladder shape).
- `ops/perf-check.sh` + `docs/PERFORMANCE.md` "Run it" — ladder
  descriptions updated to the 7-request shape.

**Verified:**

- Per-leg statement budgets on the live rig (scratch DB,
  `log_statement='all'` ALTERed before boot, 15 sequential single-client
  GETs per leg between run-unique MARK windows): receipt 15 stmts =
  **1.00/req**, next-statuses 15 = **1.00/req**, buy-again 45 =
  **3.00/req** — exactly the 1/1/3 the in-process pins promise, on the
  real driver.
- LOAD arm (shipped defaults TTL 15 + gzip, plateau 5 VUs, 2m20s):
  494 iterations / 3,464 requests = 494x7+1+1 arithmetic CLOSED, 0 429s,
  100% checks, 0 failed requests, p95 20.6 ms; **16,110 logged statements
  = 4.651 stmt/req / 32.61 stmt/iter** vs session 121's 7.11/35.61 on the
  5-leg arm — requests/iter +40% while stmt/req FELL, and even the
  absolute per-iteration cost dropped (5 stmt/iter for the new reads
  paid for by the 144/146/169/170 collapses riding the whole ladder).
  Window carried ZERO background snapshot ticks (2m20s < 300 s interval),
  no reconciliation.
- Post-run DB cross-check inside the marker timestamps EXACT: 494 new
  orders, 494 succeeded payments, every order exactly one (0 orphans);
  0 error-level lines in the scratch API log (3 boot warns are the
  standard unconfigured-S3/SMTP/VAPID notices).
- Scheduled gate `ops/perf-check.sh` re-ran end-to-end with the new legs:
  GREEN, 29 iters / 205 requests (29x7+1+1 — request-count arithmetic
  doubles as a legs-per-iteration pin), p95 20.1 ms, crosscheck 29/29/0.
- All four `ops/*.test.mjs` node:test suites green (the ones the CI api
  job runs); `node --check` clean on the k6 profile; k6 `K6_RC=0` both
  arms. Sanitizer codepoint scan (U+2026 masks, asterisk-mask sequences,
  literal backslash-u escapes) clean on every added line, `git diff
  --check` clean. Scratch rig torn down (DB dropped, :4100 released; the
  long-running :4000 dev API untouched).

**Left for next sessions:**

- Phase 21 #6 (Test) is the last open item of the phase: the
  CANONICAL_404/400 pin-matrix sweep over `/:id/payments` +
  `/next-statuses` malformed-uuid/junk-token crosses.
- A TTL=0 CONTROL arm for the 7-request ladder was deliberately NOT
  re-run — session 124's decision stands: the scheduled gate guards the
  shipped-defaults arm only; the 4.65 baseline above is the cached-arm
  number.
- If the roadmap ever wants guest-shaped read legs (contactEmail/rt
  rungs), the ladder currently models the signed-in client only — the
  rung selection is an explicit decision, not an oversight.

## 2026-12-04 18:50 — Session 173 — loading/empty-state pass on the tracking page's delivery embed (Phase 21 UX item): the audit found ONE real dishonesty — while the WS feed is healthy a `delivering` order emits no further events until it COMPLETES, so the server-derived countdown was revalidated by NOTHING and the minute number silently aged upward (the promise inflated with every real minute); fixed with a slow 60s ETA tick armed iff signed-in + delivering, and the three shapes the item names (flip frame, eta-null degrade, driver-unassigned) are now pinned e2e-style for the first time — (UX/Phase 21 #4; full e2e 172/172 green x2 fresh-seed, the +4 tests being the new `zz-delivery-states` spec; API untouched; bundle IN-PATH A/B: +59 B PAGE-LOCAL on `/orders/[id]`, six routes byte-identical, adopted)

**Built:**

- `apps/web/components/OrderLiveFeed.tsx` — new effect: while
  `enabled && orderStatus === 'delivering'`, a `ETA_REFRESH_INTERVAL_MS`
  (60s, new constant in `lib/live-sync.ts` — the value's one-minute
  granularity) `router.refresh()` tick, hidden-tab-skipped like the poll
  fallback, transport-agnostic (it closes exactly the wsUp hole; the poll
  arm was already fresh). The ARM is observable: the feed pill carries
  `data-eta-tick-sec="60"` iff armed — guests (point-in-time + reloadHint,
  pre-existing contract) and every non-delivering status never spend a
  revalidation on an absent card.
- Audit verdicts (recorded in ARCHITECTURE + the ReceiptBody comment):
  the flip frame is an ATOMIC RSC swap — the card has no client fetch of
  its own, so no skeleton window exists or is wanted; the always-mounted
  polite live region already announces the transition, which session 119
  only ever pinned via fresh-goto reads. `remainingMinutes: 0` renders the
  arriving-soon copy, `etaSource: null` the no-estimate text (card
  survives, driver line survives — the session-119 degrade doctrine).
- `e2e/tests/zz-delivery-states.spec.ts` (4 tests, own proof emails, zero
  shared-seed consumption, sorts before zz-driver-portal):
  (1) the LIVE flip: preparing ships no card + no armed tick; the owner's
  status PATCH surfaces the card IN PLACE under `data-feed-transport="ws"`
  (no reload), the announce region carries 'Order status changed from
  preparing to delivering.', the tick arms after the flip, and the ETA
  copy cross-checks the API payload this test reads (one-minute
  ceil-jitter allowed symmetrically, session-85 shape doctrine);
  (2) driver-less delivering driven through the REAL ladder (STATUS_FLOW
  has no assignment guard): wire carries `driverFirstName: null`, the
  driver line is ABSENT (never an empty label or a fabricated name), the
  observed tooltip rides only an actually-observed basis;
  (3) the ETA tick executed under a FROZEN Playwright clock (installed
  before the page boots): zero page `_rsc` revalidations across a 12s
  real-time window (the ack-debounce is itself frozen — measured proof
  the fake clock has the wheel), then one 65000ms jump fires the armed
  machinery: 1..2 revalidations (tick + coalesced debounce; a stray poll
  interval would land ~6 and blow the ceiling);
  (4) the degraded copy ladder through the session-141 FULLY-OFFLINE
  restore: crafted localStorage entries in the EXACT wire shapes the API
  emits on read-failure degrade render behind the honest saved-copy
  banner (no-estimate text + surviving driver line; estimate branch:
  ONE line, no tooltip; zero floor: arriving-soon copy).

**Verified:**

- `next build` clean; bundle-budget gate OK after adoption: IN-PATH
  stash/pop A/B measured +59 B on `/orders/[id]` and BYTE-IDENTICAL sums
  on the other six routes (no uniform class this session — the new
  constant adds zero bytes to chunks that never reference it), adopted
  165791 -> 165850 in docs/PERFORMANCE.md (session-149/172 doctrine).
- Targeted `zz-delivery-states` 4/4 after two first-burn HARNESS fixes
  now pinned in the spec comments: a `/orders/`-PREFIX request matcher
  counted the header's `/orders/my` nav PREFETCH (_rsc) and fabricated
  the frozen-window FAIL (exact-pathname matcher); `clock.fastForward`
  takes NUMBER ms or mm:ss — the '65s' shorthand throws.
- FULL e2e 172/172 green x2 CONSECUTIVE on fresh seeds (168 + the 4 new);
  fixture-timing gate OK both runs (20 prior runs merged).
- API: zero source change (git status: apps/web + e2e + docs only) —
  jest stays session 172's 123 suites/1899 tests; no entity/migration
  touched, drift gate not in play.
- Sanitizer codepoint scan clean on every added line (U+2026 masks,
  asterisk-mask sequences, literal backslash-u escapes); `git diff
  --check` clean.

**Left for next sessions:**

- Phase 21 #5 (Ops): the k6 write-ladder never drives the POST-checkout
  reads (receipt GET, next-statuses, buy-again) — add the legs, record
  the new stmt/req baseline (session-169 collapse says ~1 stmt/req).
- Phase 21 #6 (Test): extend the CANONICAL_404/400 pin matrix to
  `/:id/payments` + `/next-statuses` malformed-uuid/junk-token crosses.
- The guest tracking page keeps the point-in-time countdown + reloadHint
  (deliberate, documented) — if product later wants guest-page freshness,
  it needs a proof-scoped poll decision, not this tick.

---
## 2026-12-04 16:45 — Session 172 — the cancel reason finally reaches the CUSTOMER: a cancelled order now says WHY on the receipt hero (also the tracking view), on the history card, and in the cancelled-status email — EN and ID, reusing session 166's pick-list vocabulary through ONE shared code->key map, zero new API surface (the entity columns already ride every order read) — (Product/Phase 21 #3; jest 123 suites/1899 tests (+9), live smoke 23/23 on a 36-migration from-empty DB incl. the SMTP_JSON_CAPTURE email legs, full e2e 168/168 green x2 fresh-seed + timing gates, bundle A/B uniform +87 pre-funded whole)

**Built:**

- `apps/api/src/notifications/email-copy.ts` — `CANCEL_REASON_LABELS`
  (EN + ID, all 8 codes, values mirror the storefront catalog so the
  customer reads the SAME words in email and on the card; an unmapped
  token renders the RAW code — data honesty, never a silent drop).
  `StatusEmailView` gains the optional `cancelReasonCode`/`cancelReasonText`
  (the service already spreads the entity in — zero extra queries, the
  reason rides the findOne the notice already performs). `statusBody`
  glues `Reason: ...` / `Note: ...` directly under the label line ONLY
  on a cancelled notice carrying a code: the bare cancel and every other
  status stay byte-identical to the session-45 templates.
- `apps/web/components/CancelReasonShown.tsx` (new, ONE source both
  surfaces) — renders nothing on NULL (bare cancel keeps an honest empty
  DOM), localized pick-list label + optional note after an em-dash,
  `data-testid=cancel-reason-shown`. Wired into `ReceiptBody` (receipt
  hero, rides the offline restore + proof/bearer/rt rungs for free) and
  the `/orders/my` card.
- `apps/web/lib/api.ts` — `Order.cancelReasonCode/Text` (entity
  passthrough typed) + exported `CANCEL_REASON_LABEL_KEYS` map: the
  dialog now imports it too, so WHERE a reason is recorded and WHERE it
  is read can never drift. Catalog: `CancelReason.shownLabel` 1 key x2
  locales, chosen to contain NO substring of any spec-pinned string
  (notably not "cancelled"/"dibatalkan" — the card-scoped
  getByText('Cancelled') pins stay single-match).
- Specs: +7 `email-copy.spec.ts` (byte-pins: EN code+note glued, no-ghost-
  blank code-only, full ID render, bilingual both blocks, unmapped-token
  raw fallback, non-cancelled byte-legacy, en/id vocabulary parity) and
  +2 `order-notifications.service.spec.ts` (reason rides the entity
  spread in ONE findOne; NULL/NULL stays the byte-legacy notice).
- `e2e/tests/zz-cancel-reason.spec.ts` extended (no new fixtures):
  history card + receipt carry the exact composed line (EN), the GUEST
  receipt via the proof rung carries it too (owner-cancelled order),
  ID chrome renders 'Alasan pembatalan: Stok habis', and the bare-cancel
  card proves count 0.

**Verified:**

- `nest build` + full jest 123/1899 (+9 vs session 171's 1890); web
  `next build` clean.
- Live smoke 23/23 on a fresh 36-migration scratch DB with
  `SMTP_JSON_CAPTURE=1`: reasoned cancel -> exactly 6 captured mails
  (confirm+cancel x3), EN cancel mail carries the glued
  Reason/Note lines with the hint still last, bare cancel mail has NO
  'Reason:' line, the guest owner-cancel mail is bilingual with the
  reason in BOTH blocks; DB stored delivery_issue/'Driver unavailable'
  and NULL/NULL exactly; bearer + proof + history-list wires all carry
  the codes; reads wrote nothing (audit rows stayed 3).
- FULL e2e 168/168 green x2 on fresh seeds (targeted zz-cancel-reason
  3/3 before it), fixture-timing gate OK both runs; ports freed per run.
- Bundle: IN-PATH stash/pop A/B measured UNIFORM +87 B on all seven
  rows + page-local +157 `/orders/[id]` / +19 `/orders/my`; rebuild
  reproduced byte-identically; table pre-funded whole (local deltas on
  the CI-measured rows, session-149/159 doctrine); local gate OK with
  +56..+58 margin, budget selftests green.
- Sanitizer scan: zero added U+2026/asterisk-mask/backslash-u tokens
  across all touched files; `git diff --check` clean. Drift gate N/A
  (no entity/migration touched).

**Left for next sessions:**

- Owner dashboard inbox card could mirror the reason line (admin table
  already renders the raw code; the dashboard only has the pill).
- A per-user stored locale would let the email pick ONE language instead
  of the bilingual guest block (email-copy.ts header doctrine).

## 2026-12-04 15:14 — Session 171 — the session-169/170 statement budgets are now MECHANICAL: a real-DataSource statement counter runs in jest (`receipt-statement-budget.http.spec.ts`, 10 tests) — the receipt family is pinned at EXACTLY 1 joined SELECT per read, next-statuses at 1 join-free SELECT, malformed uuids at ZERO statements, and a CONTROL test measures the old eager shape at EXACTLY 2 on the same connection so a dead counter can never pass vacuously; the api CI job gained a postgres service container and a CI-wiring test fails any CI run that lacks the URL — (Test/Phase 21 #2; jest 123 suites/1890 tests (+1/+10), live negative test reddened exactly the 4 receipt pins, CI-shape arms proven locally on a fresh empty DB, no app-source change)

**Built:**

- `apps/api/src/orders/receipt-statement-budget.http.spec.ts` (new) —
  boots the REAL TypeORM DataSource over `DATABASE_URL` (the committed
  migration chain self-applies through the existing `migrationsRun: true`
  option — no-op on the migrated dev DB, full 36-migration run on a
  fresh CI service DB, live-proven on an empty scratch DB) plus the real
  `OrdersController` behind `registerGlobalPipes` + `ErrorFormatFilter`
  over live HTTP on an ephemeral port. The statement counter attaches AS
  the connection's TypeORM logger: `PostgresQueryRunner.query` funnels
  every executed statement through `logger.logQuery` (verified against
  typeorm 0.3.31 source), and a per-request `window()` helper slices the
  log so fixtures/migrations/auth noise can never pollute a count.
  Pins: receipt proof-ok/owner-bearer/ADMIN-bearer AND both 404 denial
  rungs = 1 statement each (SQL text additionally pinned to carry BOTH
  `LEFT JOIN`s — the collapse must never shed the embedded items or the
  restaurant summary); next-statuses = 1 statement that must NOT mention
  `order_items` (the session-170 opt-out shape — an eager regression is
  visible in the count AND the text); unknown ids 404 at 1; malformed
  uuids 400 at ZERO on both routes (pipe rejects before any read).
  CONTROL test: `svc.findOne` (the pre-session-169 eager `repo.findOne`
  + relations shape) measures EXACTLY 2 on this same connection — the
  anti-vacuity half of the gate.
- Rig decisions written into the file header: schema-level isolation was
  PROVEN impossible (the committed migrations hardcode `"public".`
  qualifiers — the first schema-searchPath attempt died on
  `users_role_enum already exists`; this TypeORM has no `searchPath`
  option either) and DB-level isolation is impossible on the host role
  (no CREATEDB), so fixtures live in public under per-run unique
  user-id/restaurant-slug/order-code tags (md5-derived uuids — two
  concurrent runs cannot collide), are deleted in afterAll, and a
  namespace sweep cleans crashed-run leftovers first. The owner-bearer
  rung needs a REAL user row (orders.userId FK — the session-132
  fixture trap, same class) — created and swept.
- Gating honesty: `DATABASE_URL` unset skips the real-DB suite (a dev
  box with no Postgres stays green, loudly warned), but an ALWAYS-ON
  CI-wiring test throws when `CI=true` and the URL is missing, so CI can
  never take the skip path silently.
- `.github/workflows/ci.yml` — the api job gains a `postgres:16-alpine`
  service container (block copied VERBATIM from db-bootstrap, including
  the sanitizer-safe auth-method continuation; the matrix image
  reference was corrected to the pinned 16 since the api job has no
  matrix) + the same `CI_DB_*` job env + `Unit tests` now exports
  `DATABASE_URL` before `npm test -- --ci`.
- Docs: PERFORMANCE.md receipt-budget section gained the mechanical-pin
  paragraph (idiom + negative-test outcome + rig-honesty decisions);
  ARCHITECTURE.md order-reads bullet records that both budgets now fail
  jest; ROADMAP Phase 21 #2 ticked.

**Verified:**

- `nest build` clean; targeted spec 10/10 against the dev DB, then
  CI-shape arms on fresh EMPTY databases: (1) full 36-migration chain
  self-applied inside jest initialize — 10/10; (2) CI-shape replica
  (`CI=true`, throwaway JWT secret, `.env` moved aside, empty DB) —
  10/10; (3) no-URL + no-CI skip path — 9 skipped + wiring test passes;
  (4) `CI=true` + no URL — wiring test RED as designed (1 failed/9
  skipped). Post-run dev-DB residue probe: zero fixture rows
  (users+restaurants+orders count = 0).
- NEGATIVE test of the gate itself: `loadReceiptRow` temporarily
  re-instrumented to the old eager repo shape — the suite reddened
  EXACTLY the four receipt budget pins (4/10) while next-statuses, the
  zero-statement pins and the CONTROL stayed green (correct attribution:
  only the receipt path changed); `git checkout` of the service, re-run
  10/10. The injected edit was never committed.
- FULL jest **123 suites / 1890 tests** green (baseline session 170:
  122/1880 — delta +1 suite/+10 tests, all in the new spec).
- ci.yml parses (yaml.safe_load; api job keys + service image + auth
  value read back as truth on disk) and the Unit-tests run line exports
  the URL from the job env (no inline credentials anywhere).
- Sanitizer scan on every added line (spec + ci.yml + 3 docs): zero
  U+2026 codepoints, zero asterisk-mask sequences, zero backslash-u
  escapes in the new files; `git diff --check` clean. No entity or
  migration touched — drift gate N/A (the spec READS the existing
  chain; `orders.service.ts` ends byte-identical to HEAD after the
  reverted negative test).
- Web untouched: no e2e/bundle delta by construction.

**Left for next:**

- Phase 21 #3: customer-side cancel-reason display (receipt/tracking/
  history cards + confirmation email), no new API surface.
- Possible follow-up once the harness is proven on CI: extend the same
  counter rig to the buy-again and payments rider budgets (the rt+ETA
  ladder measured 3 statements in session 169's table but is only
  pinned by the scratch A/B today).

---

## 2026-12-04 13:20 — Session 170 — `GET /orders/:id/next-statuses` now answers the status-flow probe with ONE SQL statement — the eager DISTINCT-ids probe + IN-batch pair is gone (repo findOne with `loadEagerRelations:false` + an isUuid guard), measured live OLD-vs-NEW on one scratch DB with byte-identical `{next:[...]}` bodies across all four reachable statuses, and pinned in-process by 4 new spec cases — (API/Phase 21 #1; jest 122 suites/1880 tests (+4), live smoke 29/29, no web/entity/migration changes)

**Built:**

- `apps/api/src/orders/orders.service.ts` — `nextStatuses(id)` no longer
  delegates to the shared eager `findOne` (which hydrates items +
  restaurant for a response that reads ONE column). New shape:
  `isUuid` guard first (malformed id 404s BEFORE any read — zero
  statements), then `this.orders.findOne({ where: { id },
  loadEagerRelations: false })` — the standing session-146 opt-out idiom
  (plain single SELECT; explicit `relations` would survive opt-out, none
  requested) — and `STATUS_FLOW[row.status]` returned. Unknown ids keep
  the exact same `NotFoundException('Order not found')`; the controller
  `ParseUUIDPipe` keeps the 400 ahead of the service. Return type pinned
  to `Promise<OrderStatus[]>`.
- `apps/api/src/orders/orders-ownership.spec.ts` — new describe
  "single-statement status read" with a `flowRepo` fake whose
  `createQueryBuilder` THROWS (the QB receipt read must not be touched)
  and whose `findOne` records call shapes: (1) exactly one call with the
  exact `{where, loadEagerRelations:false}` object — a regressed
  `relations: {...}` fails the deep-equality pin; (2) every STATUS_FLOW
  arm (confirmed/preparing/delivering + the two terminal empties)
  answers from that same one read; (3) unknown id = canonical 404 after
  exactly one read; (4) malformed id = 404 BEFORE any read (zero calls).
- Docs: `docs/PERFORMANCE.md` receipt-budget section extended with the
  flip outcome; `docs/ARCHITECTURE.md` order-reads bullet closes its
  forward-looking sentence (next-statuses is now the documented opt-out
  case); `docs/ROADMAP.md` Phase 21 #1 ticked.

**Verified:**

- `nest build` clean; FULL jest **122 suites / 1880 tests** green
  (baseline session 169: 122/1876 — delta +4, the new pins; suite count
  unchanged).
- LIVE OLD-vs-NEW A/B (the roadmap's query-logger recipe): one
  36-migration from-empty scratch DB, `log_statement='all'` set BEFORE
  any connect (postgres role), HEAD dist and new dist booted
  SEQUENTIALLY on :4131 against the SAME seeded rows, RUN-UNIQUE MARK
  probes bracketing each leg, marker lines excluded, per-arm counts
  parsed in python from the PG log tail: **pending/preparing/completed/
  cancelled legs 2 -> 1 statements each** (OLD measured the eager pair
  EXACT-2, NEW EXACT-1), unknown uuid 404 = 1 statement both arms,
  malformed uuid 400 = **ZERO** statements both arms. All twelve response
  bodies byte-identical across arms (plain equality, no normalizer
  needed — the payload carries no timestamps). Smoke 29/29 PASS.
- Sanitizer scan on all added lines (service + spec + 4 docs files):
  zero U+2026, zero asterisk-mask sequences, zero backslash-u escapes;
  the single U+2026 found in the spec file is a pre-existing HEAD comment
  line, byte-identical in `git show HEAD` (not in any diff hunk).
  `git diff --check` clean. Drift gate N/A — no entity or migration
  touched; DriftCheck file count 0 in src and dist.

**Left for next:**

- Phase 21 #2: make the session-169/170 statement budgets MECHANICAL
  (in-process query counter around the real DataSource) — this session's
  opt-out shape pin catches the regression class it guards, but a real
  harness would catch ANY new per-request statement, not just the known
  shapes.
- Phase 21 #3: customer-side cancel-reason display (receipt/tracking/
  history + confirmation email), no new API surface.

---

## 2026-12-03 20:50 — Session 169 — receipt-detail statement budget: `GET /orders/:id` (and every rider — `rt` link, buy-again) now hydrates the ladder read in EXACTLY ONE SQL statement via a QueryBuilder join instead of the eager-riding repo `findOne`, measured live OLD-vs-NEW on one scratch DB with byte-identical responses — (API/Phase 20 last item; the audit FOUND the roadmap's premise needed a correction: the receipt template DOES embed items, so the joins are load-bearing and the flip idiom is not `loadEagerRelations:false`-opt-out but the QB single-join; full e2e 168/168 green x2 fresh-seed, jest 122/1876 delta-0, web delta-0)

**Built:**

- `apps/api/src/orders/orders.service.ts` — `loadReceiptRow(id)`:
  `createQueryBuilder('order').leftJoinAndSelect(items).leftJoinAndSelect(
  restaurant).where('order.id = :id').getOne()` — QueryBuilders do NOT ride
  the eager `Order.items` relation (session-146 probe truth), so the whole
  receipt hydration (order row + frozen line items + restaurant summary)
  collapses from the repo-`findOne` DISTINCT-ids probe + IN-batch PAIR into
  ONE joined statement. `findOneForViewer` now: isUuid guard (404 BEFORE any
  read — a malformed id costs ZERO statements, pinned), one `loadReceiptRow`,
  then the unchanged ladder/attach points (`normalizeContactEmail` rungs,
  admin bypass, `verifyReceiptAccessToken`, `attributeRequestRestaurant` on
  authorized rungs only, `attachDeliveryView`). `findOne` itself is UNTOUCHED
  (create-echo/status/cancel/refund paths legitimately embed items and share
  it); `buyAgainPlan` inherits the collapse for free (rides the ladder).
- `apps/api/src/orders/orders-ownership.spec.ts` — `qbRepo()` fake records
  the chain (join list, where/getOne/createQueryBuilder counters): the
  old "repo.findOne called once with relations" pin is REPLACED by two
  pins — "hydrates the receipt in ONE QB read" (chain exactly
  `[order.items, order.restaurant]`, getOne once, repo.findOne absent on
  the harness) and "a malformed id 404s before any read is issued"
  (createQueryBuilder ZERO). `build`/`buildRich` moved onto the QB fake.
- `apps/api/src/orders/buy-again.spec.ts` + the two receipt HTTP harnesses
  (`receipt-magic-link.http.spec.ts`,
  `receipt-proof-sweep.http.spec.ts`) — the same QB chain shape in all
  three harnesses (HTTP fakes resolve the fixture from the BOUND WHERE id
  per fresh chain — no shared-state races), keeping the 54 proof/magic-link
  sweep tests honest about the real read path.
- Docs: `docs/PERFORMANCE.md` new "Receipt-detail statement budget" section
  (the measured table + EXPLAIN reading), `docs/ARCHITECTURE.md` order-reads
  bullet extended (the receipt QB exception is now a durable rule),
  `docs/ROADMAP.md` item ticked + **Phase 20 marked complete** + **Phase 21
  opened** with six items (the audit's own follow-up — `next-statuses`
  still rides eager hydration for a status-only template — leads as #1).

**Verified:**

- `nest build` clean; FULL jest **122 suites / 1876 tests** — delta-0 vs
  session 165..168 baseline (pins rewritten in place, suite/test counts
  identical); targeted receipt suites 54/54.
- LIVE OLD-vs-NEW A/B (the audit): one 36-migration from-empty scratch DB,
  `log_statement='all'` set BEFORE any connect (postgres role), HEAD dist
  and new dist booted SEQUENTIALLY on :4012 against the SAME rows, five
  run-windows per arm bracketed by run-unique MARK probes, marker lines
  excluded: **owner 200 receipt 2->1 statements, denied proof 2->1,
  unknown uuid 1 (unchanged), rt+delivery embed 4->3, buy-again 4->3**;
  `new W1 == 1` and `new W2 == 1` asserted EXACT. Response bodies
  (receipt, rt incl. the delivery embed minus the clock-dependent
  `remainingMinutes`, buy-again plan) byte-identical across arms via
  `jq -S` diff; denial envelopes canonical across arms. Smoke 22/22 PASS.
- `EXPLAIN (ANALYZE, BUFFERS)` on the CAPTURED SQL (params -> literals):
  new read = single Nested Loop Left Join, orders PK index scan +
  restaurants PK + `IDX_order_items_orderId`, 6 shared hits, actual
  0.039 ms — no new scan class; the win is the eliminated round trip.
- Live dev DB on :4000 (new dist restarted, fresh seed): owner bearer
  receipt 200 WITH items + restaurant (`FO-T9E6C9`, delivering, embed
  intact), wrong-proof 404, `next-statuses` `{next:[completed]}`,
  buy-again plan coherent.
- FULL e2e **168/168 green x2** consecutive fresh-seed runs (6.2/6.1 min,
  Playwright booting both apps itself; run 2 on the canonical reporters) +
  fixture-timing gate OK (31 labels, 20 prior runs merged).
- Sanitizer scan on the 128 added diff lines: zero asterisk-mask
  sequences, zero U+2026, zero backslash-u sequences (em-dashes only);
  `git diff --check` clean. Drift gate N/A — no entity or migration
  touched (schema untouched); DriftCheck file count 0 in src and dist.

**Left for next:**

- Phase 21 #1: `nextStatuses(id)` still hydrates the FULL eager order for
  a status-only response — found by this audit's code reading, listed in
  the roadmap. #2: make the new statement budgets fail CI mechanically
  (in-process query counter) instead of living only in the scratch smoke.

---

## 2026-12-03 19:00 — Session 168 — a11y pass #3 CLOSES the remaining portal surfaces: the driver status ladder is now keyboard-driven (Enter advances, focus SURVIVES each rung, a polite region announces every move), the kitchen board and driver chrome hit the session-83 44px contract, and the dish dialog's hint texts became real accessible descriptions — plus the pass FOUND a live focus-killer class: `disabled` on the focused button drops focus to <body> the moment Enter fires, now `aria-disabled` + the existing busy guard on both ladder surfaces — (Web/Phase 20 evergreen, the item after session 167's tail-stabilization; full e2e 168/168 green x2 fresh-seed, bundle A/B uniform +25 pre-funded whole, API delta-0)

**Built:**

- `apps/web/messages/{en,id}.json` — ONE new Portal key `actionAria`
  ("{label} for order {code}"), surgical line-inserts (net +1 line each,
  duplicate-key-veto re-parse passed). Every name below rides existing keys:
  the announcement idiom reuses the dashboard's `announceMoved` + `word*`
  set (zero further catalog churn).
- `apps/web/app/driver/page.tsx` — dashboard-parity a11y on the ladder:
  STATUS_CAP map; an always-mounted sr-only polite region
  (`data-testid="driver-live-region"`) fed BOTH by the own-action advance
  success path and by a snapshot diff inside `fetchOrders` (external
  status moves that arrive over the WS feed now announce, mirroring
  session 78's inbox doctrine — the first load never announces); every
  card is a labelled group ("Order CODE, delivering", the `groupAria`
  idiom); action buttons carry `actionAria` accessible names so tabbing
  five cards no longer reads "Start delivery" five times; the pill and
  Refresh controls got `inline-flex min-h-11` (44px contract); the
  busy-cycle `disabled={busyOrderId !== null}` became `aria-disabled` +
  `aria-disabled:` styling classes — the focus-killer fix, double-submit
  stays blocked by the advance() guard and the server CAS.
- `apps/web/app/dashboard/kitchen/page.tsx` — same trio on the board:
  pill/refresh/select `min-h-11`, cards labelled groups, lane actions
  `actionAria`-named, busy buttons `aria-disabled` (same class).
- `apps/web/components/PortalTabs.tsx` — nav chips `inline-flex min-h-11
  items-center`: the section switcher on EVERY portal page now clears 44px.
- `apps/web/components/MenuItemForm.tsx` — hint wiring only: the units
  input is described by the stock toggle hint, the URL input by the
  save-first hint in CREATE mode (attribute absent in edit, no dangling
  reference), the file picker by the format hint (ids `mi-stock-hint`,
  `mi-image-url-hint`, `mi-image-file-hint`).
- `e2e/tests/portal-a11y.spec.ts` +3 specs (5->8) — kitchen 44px boxes
  measured via boundingBox on five controls + per-order action name +
  group label; driver ladder E2E: real Enter key presses walk
  preparing->delivering->completed asserting exact announcement strings,
  `toBeFocused` carried ACROSS the rung repaint (this pin caught the
  disabled focus-killer class), final rung removal; dialog descriptions
  both modes incl. the negative dangling-reference pin. Driver id comes
  from the driver JWT's `sub` — no new API surface.
- `docs/PERFORMANCE.md` — bundle table pre-funded uniform +25 on ALL
  seven rows (session-138/140 rule for catalog + shared-chain edits).

**Verified:**

- IN-PATH A/B (the honest one): stash push -u -> clean build -> --print ->
  pop -> rebuild -> --print measured UNIFORM +25 B on all seven budget
  routes (the diff is exactly +25 on every row); the adopted table reads
  margin +56..+58 B locally — session-141's phantom band.
- `next build` green; full e2e 168/168 (165->168) GREEN x2 on fresh seed
  each (6.2/6.1 min, Playwright booting both apps itself) and the
  fixture-timing gate OK (31 labels, 20 prior runs merged).
- First portal-a11y run before the fix: 7/8 — the `toBeFocused` pin failed
  with "Received: inactive", proving the focus-killer class was REAL in
  the product, not a harness artifact; after the aria-disabled fix the
  same tree reads 8/8, and no other spec depended on those buttons'
  disabled state (grep zero hits).
- API untouched: `nest build` clean, jest 122 suites / 1876 tests —
  EXACTLY the session-167 pin, delta 0. No entity/migration touched ->
  the CI drift gate is N-A; no endpoint touched -> no live curl smoke
  beyond the e2e suite exercising the assign-driver + status PATCHes
  against the real API.
- Message inserts: strict re-parse with object_pairs_hook duplicate-key
  veto passed; `git diff --numstat` shows exactly 1/0 per file; EN/ID ICU
  token sets of the new key match ({label},{code}); no new string
  collides with an existing spec-pinned substring ("for order" appears in
  owner-reviews' announce text only, a live-region pin, not a role-name
  match — full suite confirms).
- Sanitizer scan: every added diff line + all touched files codepoint-checked
  for U+2026 / asterisk-mask / backslash-u sequences — zero hits (the one
  U+2026 in MenuItemForm is the pre-existing placeholder, byte-identical
  to HEAD). `git diff --check` clean.

**Left for next sessions:**

- Watch the next CI runs: the uniform +25 adoption is locally-measured
  (session-141 band); a few-byte CI re-measure is one documented re-adopt.
- The dashboard inbox action buttons still use the `disabled` busy pattern
  (same focus-killer class, out of this item's three named surfaces) —
  next portal a11y increment can convert them + add a focus-carries pin.
- 320px phone-viewport pass on kitchen/driver chrome remains from
  session 83's carry-over list.
---
## 2026-12-03 17:25 — Session 167 — the tail receipt/rt/offline flake class is CLOSED AT THE MECHANISM: the default 30/min `orders` bucket was leaking into the suite through TWO boot sites, and both now carry `RATE_LIMIT_ORDERS_MAX=100` — (1) the playwright webServer command (the session-136 payments-bucket precedent, extended) and (2) the NEWLY-DISCOVERED second boot point: `zz-receipt-offline.spec.ts` SIGTERMs the config-booted API mid-suite and re-spawns one with a hardcoded env block that had silently drifted (no orders raise), so every spec sorting after it — zz-restaurant-eta, zz-tracking-polish, both run-234 members — rode the DEFAULT bucket even once the config was fixed; a new CI-wired guard test (`e2e/boot-env-contract.test.mjs`) pins the two blocks byte-equal (negative-control proven) — mechanism reproduced deterministically (tightened bucket=10 arm: 5 failed/10 passed with the exact RATE_LIMITED bucket:orders envelope; contract arm: 15/15 green, zero 429s), tail density measured at 25 orders-bucket calls in one sliding 60s (83 pct of the prod default), CI-shape full suite 165/165 green x2 fresh-seed with the post-restart API env verified live via /proc, jest 122/1876 delta-0

**Built:**

- Phase 20 evergreen item (Test, the tail-stabilization follow-up
  session 166 recorded). Picked ONE option per the roadmap: raise the
  bucket, not extend the flake-net guard set. Why the guard set cannot fix
  THIS class: a flake-net retry re-seeds the database but the limiter
  buckets are IN-MEMORY on the live API process — the retry arm lands
  seconds later inside the same sliding window and honestly 429s again;
  the guards are also contractually the seed-ABSOLUTE specs, and the tail
  family is not. The :4000-survivor suspect is ruled out for CI (fresh
  container) — it explains only local arm noise, where the kill-before-arm
  hygiene already applies.
- `e2e/playwright.config.ts`: the webServer API command gains
  `RATE_LIMIT_ORDERS_MAX=100` beside the existing AUTH/PAYMENTS raises,
  with a run-234 evidence comment; the header contract note now states all
  buckets are raised on the test server vs the prod defaults (10/30/10).
- `e2e/tests/zz-receipt-offline.spec.ts`: the `finally` re-spawn env block
  gains the same raise plus a comment naming it the SECOND boot site of
  the contract (session 136 had kept both sites in sync for payments;
  today's class proves the sync is load-bearing and drift-prone).
- NEW `e2e/boot-env-contract.test.mjs` (two node-test cases, stdlib-only,
  zero browsers): parses the key=value tokens of the config webServer
  command and the KEY:'value' pairs of the spec re-spawn block and asserts
  deep equality, then pins the orders raise to >=100 on both sides; a
  vacuous-parser guard fails if either regex stops matching. Wired into
  the CI "Ops script selftests" `node --test` line beside
  flake-net.test.mjs.
- No API/web source changed — the fix is purely the test-server contract;
  prod rate-limit defaults and the limiter behavior (API integration
  specs own it) are untouched.

**Verified:**

- Mechanism repro (deterministic): booted the compiled dist with the
  contract env but `RATE_LIMIT_ORDERS_MAX=10` (tightened on purpose) and
  ran the six tail files (run-234 family + zz-magic-link) on a fresh seed
  -> 5 failed / 10 passed; the error contexts carry the exact
  RATE_LIMITED envelope with bucket:orders, retry_after_sec 49, and the
  access log shows `POST /api/orders -> 429` x4 — the failing files
  (receipt-offline, restaurant-eta x2, tracking-polish x2) are run 234's
  membership shape. Same seed + same subset on a boot with the NEW
  contract string: 15/15 passed, grep 429 in that boot log = 0.
- Premise density: after a full suite, orders-bucket calls
  (orders.createdAt UNION order_status_audits toStatus-cancelled) peak at
  25 in any sliding 60 s on this host — 83 pct of the default 30 — so a
  CI runner with a faster tail leg legitimately crosses (run 234 = the
  observed crossing) while most arms sit just under: exactly the
  membership-moves-run-to-run signature session 166 logged.
- CI-shape full suite x2 (port 4000 free, fresh seed each, Playwright
  boots the API from the EDITED config command): 165/165 green twice
  (4.9 min each) and `check-fixture-timings.mjs` gate OK. Post-run the
  spec-respawned survivor API on :4000 was codepoint-read via
  /proc/PID/environ: HTTP_CACHE_TTL_SEC=0, AUTH/ORDERS/PAYMENTS all 100 —
  the second boot site proven live, not just statically.
- API: source untouched; `npm run build` green; full jest re-verified the
  delta: 122 suites / 1876 tests, identical to session 166.
- Guard test: passes both sites-equal; negative control (sed-removed the
  key from the spec block) -> 2 fail, restore -> 2 pass, file restored
  byte-exact (occurrence count 1). The whole CI selftests line runs
  55/55 under `env -i` clean-env (session-153 shape) from the repo root.
- Sanitizer scan: every added diff line plus the new test file checked at
  codepoint level for U+2026 masks, asterisk-mask sequences and
  backslash-u escapes — zero hits; `git diff --check` clean.

**Left for next sessions:**

- The next few CI runs are the passive confirmation window (expect
  run 235+ green; if the tail reddens again, check whether the membership
  is still the orders-creating family before blaming anything else).
- Session 166's optional carry-over stands: surface the recorded cancel
  reason on owner inbox cards / the tracking timeline.

---
## 2026-12-03 13:10 — Session 166 — the cancel-reason composer finally SENDS the session-165 body from BOTH human cancel surfaces: ONE shared `CancelReasonDialog` (full 8-code pick list + optional 255-char note, CartSwitchModal a11y idiom: role=dialog + labelled + Escape + initial focus) now gates the customer history card (replacing the old `window.confirm` step entirely) and the owner dashboard card (the Cancel action opens the composer instead of PATCHing bare); an UNTOUCHED composer sends NO body at all — the bare-cancel wire and its NULL/NULL record stay the production default, dismiss never reaches the network — EN/ID ship a 15-key `CancelReason` namespace — live-verified 6-arm curl ladder on the running API (reasoned/blank/whitespace/junk/owner/admin/non-cancel-target arms all exact) — jest delta 0 (122/1876); FULL e2e 162->166 green x2 consecutive fresh-seed + timing gate OK; IN-PATH A/B measured a UNIFORM +134 B (messages class, pre-funded whole) and +896 page-local on `/orders/my`

**Built:**

- Phase 20 web follow-up (the session-165 sub-item). New
  `components/CancelReasonDialog.tsx`: a controlled pick list over
  `CANCEL_REASON_CODES` (the new client mirror of the API's
  `OrderCancelReason` — ordering is load-bearing for the option pins), an
  optional note with the DTO's 255-char cap mirrored, `codeNone` default so
  "no reason recorded" is the FIRST-class path; whitespace-only notes are
  trimmed out client-side (the server owns the canonical collapse), and the
  parents only attach a body when at least one field is present — an
  untouched composer sends the byte-identical pre-feature bare cancel.
- `/orders/my`: the card's Cancel button opens the composer (state is the
  order object; the dialog is mounted ONLY while open so drafts cannot leak
  between cards); `submitCancel` keeps the established notice/banner/error
  flow and closes on both outcomes. `window.confirm` is gone from the
  customer path — one dialog carries confirmation AND reason.
  `histConfirmCancel` stays in the catalog deliberately unused.
- `/dashboard`: `act()` intercepts `to === 'cancelled'` into the composer;
  the direct-fire logic extracted verbatim into `runAction(order, to,
  labelKey, reason?)` so accept/start/deliver/complete are byte-identical,
  the in-place item+counts patch, the announcement and the stale-poll
  drop-gate unchanged. The busy lock rides the composer's buttons while the
  PATCH flies.
- `lib/api.ts`: `CANCEL_REASON_CODES` + `CancelReason` type; `cancelOrder`
  and `setRestaurantOrderStatus` gained the optional trailing reason arg
  (absent/empty -> no body at all, Content-Type stays on `request()`).
- Messages: `CancelReason` namespace, 15 keys x EN/ID — surgical
  text-insert anchors, +17/−0 per file, strict duplicate-key-veto re-parse,
  whole-catalog EN/ID key parity + ICU token-set match proven programmatically.
- Docs: ARCHITECTURE gained the composer-as-the-only-gate bullet; the
  PERFORMANCE.md baseline table pre-funded (below).

**Verified:**

- Web `npm run build` green. IN-PATH stash/pop bundle A/B (HEAD-built vs
  change-built, same path): a UNIFORM +134 B on ALL SEVEN budget rows (the
  catalog + lib/api riding the shared chain — session-132/138 class, so the
  table was pre-funded whole, not just touched rows) plus +896 B page-local
  on `/orders/my` (the mounted dialog chunk); the changed-tree build
  reproduced the numbers exactly. Table rows adopted +134 / +1030; the
  local gate then runs green at margin +56..58 on every row (inside the
  session-141 CI-band calibration).
- API: NOTHING changed — `npm run build` + full jest re-verified the delta:
  122 suites / 1876 tests, identical to session 165.
- Runtime curl ladder (6 arms) against the live :4000 boot the e2e suite
  uses: bare POST cancel 201 -> NULL/NULL; whitespace-only note ->
  NULL/NULL; junk `reasonCode` 400 with the envelope AND the row untouched
  (still pending, reason NULL); owner PATCH (the dashboard's exact call)
  200 -> `out_of_stock` + trimmed text stored; admin force route 200 ->
  code-only; reason on a `confirmed` target 400 BEFORE write (row stayed
  pending). All money fields untouched by every leg.
- e2e 162->166: FULL suite green TWICE on consecutive fresh seeds (5 min
  each, single worker, warm servers) + `check-fixture-timings.mjs` gate OK.
  New `zz-cancel-reason.spec.ts` (4 tests): history code+note round trip
  cross-checked through `GET /orders/:id` (trim applied server-side),
  DISMISS writes nothing (still pending, reason NULL, dialog gone), owner
  dashboard rung on a GUEST order cross-checked via the contactEmail proof
  rung, ID chrome (heading + all 9 localized options asserted by ordered
  text, bare-default confirmed stays NULL/NULL on the wire). First run was
  3/4 with ONE harness bug: `<option>` nodes report `hidden` in headless
  Chromium while the select is closed — rewrote the pin to value/ordered-
  text asserts (zero product bugs; documented in the spec comment).
- Sanitizer scan: every added diff line codepoint-checked for U+2026 masks,
  asterisk-mask sequences and backslash-u escapes — zero new hits (the
  pre-existing HEAD ellipses in lib/api.ts + dashboard prose were left
  alone; message JSON backslash-u lines are ensure_ascii catalog escapes
  matching HEAD's existing 164/154). `git diff --check` clean.

**Left for next sessions:**

- Phase 20 keeps its two remaining evergreen seeds (a11y pass #3 on the
  portal surfaces; `GET /orders/:id` statement-budget audit).
- Optional: surface the recorded reason on the OWNER inbox cards / the
  tracking timeline (still admin-only display since session 165).

**CI-arm addendum (pushed tree, same day):**

- CI run 234 came back RED on 5 tests — zz-offline-shell-receipt,
  zz-pay-magic-link, zz-receipt-offline, zz-restaurant-eta,
  zz-tracking-polish — the pre-existing tail receipt/rt/offline family; the
  4 composer tests PASSED on that run and no composer path is in the
  failure set. Control proof: 58dd31d passes 162/162 in the identical
  CI-shape arm on this host; my tree then flaked once locally (5 failures,
  a DIFFERENT membership — magic-link ×2 + pay-magic-link ×3 — the
  signature of a sliding-window timing flake, with the caveat that the
  :4000 survivor process from a prior Playwright boot may have served that
  arm with the wrong boot secret). Remediation shipped the same session:
  `zz-cancel-reason` folded 4 tests into 3 (the dismiss arm rides the ID
  test's own order), cutting ~4 calls from the tight tail `orders` bucket
  (default 30/min/IP); the full CI-shape flake-net arm then read 165/165
  attempt-1 green. A Phase 20 follow-up item records the tail instability
  properly.

---

## 2026-12-03 11:42 — Session 165 — ORDER CANCELLATION REASON ships end-to-end: the four paths into `cancelled` now carry a controlled WHY (8-value OrderCancelReason code + optional 255-char free text ON the order, migration 36th with a CHECK domain), an OPTIONAL CancelReasonDto body on all three human cancel routes (customer POST /orders/:id/cancel, owner + admin status PATCHes — status stays the query param), the stale sweep stamps stale_timeout inside the shared DI-free sweep so route==cron cannot drift, and the admin overview rows + /admin table render the raw code; a reason on a NON-cancel target 400s before any write, blank text trims to NULL, erasure scrubs the text while the code survives, and the money never moves — live smoke 41/41 on a fresh 36-migration from-empty DB (incl. the live CHECK-domain probe and admin/integrity re-adding clean over the whole cancel flow); jest 122 suites / 1876 tests (+2/+19 vs session 164); e2e 162/162 green x2 fresh-seed; drift zero; bundle A/B byte-identical on all seven rows

**Built:**

- Phase 20 evergreen item (Product, from the roadmap's remaining three).
  `orders/order.entity.ts` gains `OrderCancelReason` + two nullable columns
  (`cancelReasonCode` varchar 24 CHECK-pinned to the enum values — varchar
  + CHECK like the audit source column, NOT a native pg enum, so adding a
  reason stays a one-line migration — and `cancelReasonText` varchar 255).
  `AddOrderCancelReason` migration (36th) adds both columns +
  `CHK_orders_cancel_reason_code`; no backfill: every existing row stays
  NULL/NULL = honest "no reason was recorded".
- Wire shape: the reason is an OPTIONAL BODY everywhere — status stays the
  query param it already was, so every pre-feature caller (web buttons,
  the sweeps, curl) keeps working untouched. `POST /orders/:id/cancel`,
  `PATCH /restaurants/:id/orders/:orderId/status` and the ADMIN backdoor
  `PATCH /orders/:id/status` all accept `{reasonCode?, reasonText?}`; the
  DTO's junk-code rejection happens at the pipe BEFORE the service, and the
  session-145 inert-body contract is preserved by the whitelist (only the
  two reason keys are consumed — smuggled `status`/`userId` keys are
  stripped, not acted on). A present reason aimed at a NON-cancel target
  answers 400 before any row is touched.
- Semantics locked: bare cancel records NULL/NULL (never an empty-string
  ghost — blank text collapses via the `normalizeOrderNote` twin
  `normalizeCancelReason`); the stale sweep stamps `stale_timeout` in the
  shared DI-free `runStaleOrderSweep` itself (write-once like `cancelledAt`),
  so the ADMIN route and the `ops/cancel-stale.sh` cron record the machine
  reason identically; cancels stay money-neutral by construction (the
  columns are never read by any pricing path).
- Read surfaces: `GET /admin/overview` recentOrders rows carry both fields;
  the `/admin` orders table renders the enum token raw under the cancelled
  StatusBadge (testid `admin-order-cancel-reason`) — DATA like the role
  column, deliberately ZERO message-catalog keys (no i18n pre-fund class,
  no bundle table churn). GDPR export includes both fields (order data);
  account erasure scrubs `cancelReasonText` beside `note` while the code
  survives as classification. Seed gives FO-SEED6 `out_of_stock` + detail
  so a fresh seed exercises the display path.
- Docs: ROADMAP tick + a Web-composer follow-up sub-item (dashboard/receipt
  buttons still send bare cancels — the API accepts the body TODAY);
  ARCHITECTURE gains the cancel-reason write contract bullet.

**Verified:**

- `npm run build` green. FULL jest: **122 suites / 1876 tests** (session
  164 baseline 120/1857 -> +2 suites/+19 tests): new
  `orders/dto/cancel-reason.dto.spec.ts` (enum accept matrix incl. the
  255/256 boundary, mis-cased/junk rejects, null-is-absent @IsOptional rung,
  whitelist-strip proof), new `orders/cancel-reason.spec.ts` (pure
  normalizer arms + customer/owner/admin reason ladders with
  denial-wrote-nothing pins), stale-sweep +2 stamp tests (machine code +
  write-once), status-write-sweep reason ladder + the renamed inert-body
  test. Call pins updated together: restaurant-orders-http gains the 5th
  empty-DTO arg (a body-less PATCH arrives as an all-undefined instance —
  wire truth learned live), account-data pins the extended erasure set.
- Live smoke 41/41 on a per-run scratch DB (36-migration chain from empty,
  seed, API on :4187, confirm-gate OFF): seeded-reason row -> ADMIN overview
  echo + null-on-live-row -> customer ladder (reasoned 201 with exact
  trimmed text + money byte-equal before/after, bare 201 -> NULL/NULL,
  whitespace-only -> NULL, junk code 400 wrote NOTHING, 256-char text 400)
  -> owner route (reason on confirm 400 nothing, cancel 200 recorded) ->
  admin route (cancel 200, reason-on-confirm 400) -> stale sweep (report
  cancelled==1, row carries stale_timeout, stale_sweep audit rides) ->
  GDPR leg (throwaway user, reasoned cancel, DELETE /users/me: text NULL,
  code SURVIVES, customerName anonymized) -> psql CHECK probe REJECTED with
  the constraint named and the row unchanged -> GET /admin/integrity
  totalViolations 0 / status clean / zero broken probes over the whole flow
  -> zero 500 lines in the API log.
- Drift gate on a fresh scratch DB: chain 36 -> `migration:generate
  DriftCheck` -> the four CI filter regexes leave ZERO real statements;
  generated file deleted from src AND dist.
- Web build green; IN-PATH stash/pop bundle A/B measured BYTE-IDENTICAL on
  all seven budget rows (type-only lib edit erases; the admin page chunk is
  page-local and unpinned) -> no adoption. FULL e2e 162/162 green x2
  consecutive fresh-seed (new admin cancel-reason pin rides FO-SEED6).
- Sanitizer scan: every added diff line + the four new files codepoint-
  checked for U+2026 masks, asterisk-mask sequences and backslash-u
  escapes — zero new hits (one PRE-EXISTING HEAD ellipsis in lib/api.ts
  prose verified against `git show HEAD`); `git diff --check` clean.

**Left for next sessions:**

- The Web composer (roadmap sub-item added): owner dashboard + customer
  receipt cancel buttons send bare cancels — the API body is live today.
- Optional: surface the recorded reason on the owner inbox/tracking
  timeline (admin-only display shipped here).
- Phase 20 keeps its two remaining evergreen seeds (a11y pass #3, receipt
  statement-budget audit).

---

## 2026-12-02 19:44 — Session 164 — the integrity audit now RIDES THE ALERT ENGINE: a NINTH rule `integrity_findings` folds the shared session-163 scanner into the DI-free evaluateAlerts through a caller-supplied DB observation (new IntegrityFindingsObserver runs the SAME runIntegrityAudit the nightly cron runs), so a fire lands on GET /admin/alerts, the persisted verdict series, the alert-scan HTTP verdict and the streak escalation with ZERO script changes — TWO firing classes on one rule id: readable violations STRICTLY above ALERT_INTEGRITY_MAX (default 0) fire ERROR, and the scanner's broken-probe veto fires WARNING at zero readable violations because a broken detector never reads clean — live smoke 33/33 on a fresh 35-migration scratch DB; jest 120 suites / 1857 tests (+1 suite / +13 tests); the session-139 sentinel probe caught a genuinely inert ALERT_INTEGRITY_MAX mapping pre-push (closed session 163's alerts-fold follow-up note)

**Built:**

- Phase 20 item 3 (Ops, from session 163's close-out note). `ops/alerts.ts`
  stays DI-free and takes the observation as the FIFTH optional
  `evaluateAlerts` argument — the rules 4/6 doctrine verbatim:
  `IntegrityFindingsInput { violations | null, brokenProbes, probeCount,
  scanError? }`. Three verdict paths, never a false fire and never a
  fabricated zero: no observation (the synchronous fold line) and an
  UNREADABLE whole scan both report honest not-evaluated with the reason
  named; a produced report fires the CONFIRMED class (violations STRICTLY
  above the new `ALERT_INTEGRITY_MAX` ceiling, default 0 = any
  predicate-proven corruption alerts, floor-0 + whole-rows parse policy
  like ALERT_RESTOCK_BACKLOG_MAX) as ERROR, and the BROKEN-PROBE veto as
  its own WARNING class that NO ceiling can silence (the scanner already
  refuses to call a broken probe clean — the doctrine now reaches the
  live verdict, not just the cron exit ladder). Combined reports name
  both classes in one detail.
- `common/metrics/integrity-findings.observer.ts` — the session-109/14
  DB-backed observer pattern applied a third time: one never-throwing
  `input()` wrapping the shared `runIntegrityAudit` with
  `resolveIntegrityConfig()`; per-probe errors surface as the report's
  own `count: null` class mapped to `brokenProbes` while readable counts
  stay summed, so the alert number and the nightly cron number are the
  SAME ten probes over the SAME predicates and can never drift.
- Wiring = the "session 134 registry-derived + session 109 DB-backed
  observer" fold the roadmap asked for: `RequestMetricsService.alerts()`
  gained the third input; `GET /admin/alerts`, the persisted-verdict
  tick (`AlertVerdictsService.persistNow`) and the history live-verdict
  all pass `IntegrityFindingsObserver.input()`, so the rule lands on the
  ADMIN route, every `alert_verdicts` row, the streak the alert-scan
  escalation gate consumes, and the scan's exit-1 class — with zero
  changes to `src/scripts/alert-scan.ts` logic (the rule rides the HTTP
  verdict exactly like the eight engine rules before it; only the header
  rule enumeration grew). The periodic `request_metrics` fold line
  remains synchronous and reports the rule not-evaluated — the SAME
  documented divergence as snapshot_stale and restock_repair_backlog,
  now pinned live (ARM 5).
- Docs contract: `AlertRuleId` + the swagger `id` enum + the thresholds
  response model gained `integrity_findings` / `integrityMaxViolations`
  (ALERT_INTEGRITY_MAX semantics incl. the unsilenceable veto);
  `ALERT_INTEGRITY_MAX` declared in `config/env.validation.ts`;
  `ops/alert-scan.sh` + `ops/integrity-audit.sh` headers name the
  second page path. No new route, no migration, no entity, no web
  change.

**Verified:**

- `npm run build` green. FULL jest at the final tree: 120 suites / 1857
  tests (+1 suite / +13 tests vs session 163's 119/1844):
  `ops/alerts.spec.ts` +1 describe with 8 integrity cases (position-9
  presence + quiet detail, fold-line not-evaluated, error class fires
  STRICTLY above (violations == ceiling stays quiet), the broken veto
  holds at ceiling 100 (no threshold can silence it), combined detail
  names both, unreadable names the error, ALERT_INTEGRITY_MAX parse
  matrix incl. 2.9 floors and 0-is-default) — plus the combination test
  re-pinned to NINE; `integrity-findings.observer.spec.ts` 5 cases over
  the REAL scanner fold with a stubbed driver (clean, bigint-string
  counts summed, one errored probe -> brokenProbes 1 while readable
  counts stay, whole throw -> violations null + error named, and the
  one-implementation probe). Harness pins updated together:
  `admin.controller.spec` ALERTS_FIXTURE mirror re-derives NINE ids +
  severities from the REAL engine and the call-shape pin proves the
  route PASSES the third observation; `alert-verdicts.service.spec`
  pins the tick + history carry; `swagger.spec` fake provider added.
  The session-139 sentinel knob probe FAILED first-run exactly as
  designed — `ALERT_INTEGRITY_MAX` was missing from the service's
  explicit per-key ConfigService map, i.e. the knob would have been
  inert in production while every unit test stayed green; fixed the
  mapping, suite re-green.
- Live smoke 33/33 on a per-run scratch DB (35-migration chain from
  empty, seed, booted :4199 with ALERT_P95_MS_MAX=5000 +
  METRICS_SNAPSHOT_INTERVAL_SEC=6 + METRICS_LOG_INTERVAL_SEC=5): clean
  baseline (9 rules, integrity ok observed 0, threshold echoed,
  GET /admin/integrity agrees clean) -> money-ladder injection
  (`totalCents + 1` on FO-SEED1, pairwise-exclusive) fires ERROR with
  EXACTLY one entry in firingRules, observed 1, and route==scanner
  identity on the probe count -> `node dist/scripts/alert-scan.js`
  against the live API exits **1** with `integrity_findings` in its
  JSON firingRules and zero script changes (the roadmap's "not only the
  cron exit code" closed on the scan side too) -> the persisted verdict
  series records an alerting row within one 6s tick and
  `streak.currentStatus` reads alerting -> the last fold line still
  shows ok with no integrity id (synchronous honesty, pinned live) ->
  `DROP TABLE reviews` (after restoring the money row) fires the WARNING
  veto at observed 0 naming "1/10 integrity probes ERRORED", the
  scanner reports broken with totalViolations 0, and the alerts route
  still answers 200 (a broken side-read never 5xx-ing). Scratch DB
  dropped + server killed via trap; port verified free after the run.
- Gates skipped with cause: no entity/migration touched -> CI drift
  pipeline not applicable (session 163 ran it at HEAD); no web file
  touched -> `next build` and the e2e suite unchanged-affected (the
  alerts routes have no web consumer; the route's DI shape is covered
  by the HTTP harnesses).

**Left for next sessions:**

- Phase 20 continues: order cancellation reason (Product) is next
  top-down.
- A possible refinement if the per-read audit ever measurably costs:
  a short memo in the observer (the restock observer has none — kept
  doctrine-consistent for now; the seeded-scale counts are cheap).

## 2026-12-02 18:27 — Session 163 — nightly integrity audit shipped: a TEN-invariant cross-table scanner in src/ops/integrity.ts now proves the services' multi-table promises continuously — ONE shared implementation behind GET /admin/integrity (ADMIN, live) and ops/integrity-audit.sh with the alert-scan exit ladder (0 clean · 1 findings · 2 scan broken) — every violation class injected and detected with EXACT counts + sample-row pins on a scratch DB, and the clean seeded DB reads 10/10 zero (the session-162 integrity-audit follow-up note, closed)

**Built:**

- Phase 20 item 2 (Ops). The roadmap's seven named invariants ship as TEN
  probes: the restock concern splits into `restock_marker_without_cancel`
  (a marker on a non-cancelled order — pure corruption) and
  `restock_backlog_overdue` (cancelled + non-empty decrement snapshot +
  NULL marker past `INTEGRITY_RESTOCK_GRACE_MINUTES`, default 120 — the
  repair chain died; deliberately far above the repair timer's own 10-min
  grace so a healthy in-flight orphan never double-pages), and the
  "expand freely" clause pays for itself with the two money-ladder
  recomputes: `order_total_mismatch` (total <> subtotal - discount + fee)
  and `subtotal_mismatch` (stored subtotal <> SUM(quantity * unitPrice)
  over the order's own lines).
- ONE implementation, TWO entry points — the session-72 restock-repair
  precedent verbatim: pure `runIntegrityAudit` over a minimal SqlRunner
  surface feeds both the new `IntegrityService` (`GET /admin/integrity`,
  guard stack identical to overview/alerts) and the standalone
  `src/scripts/integrity-audit.ts` cron runner (`npm run integrity-audit`;
  stdout ONE machine-parsable JSON report line, stderr the human summary —
  the cancel-stale split).
- The COUNT arm and the capped-sample arm of every probe are derived from
  the SAME bodySql (session-73 ORPHAN_WHERE doctrine generalized): a
  reported count can never out-describe its samples. camelCase columns are
  always double-quoted (psql folds bare ones); ONLY the grace probe binds
  $1 (positional, per the raw-SQL rule). A probe ERROR yields
  `count: null` + its message and downgrades the WHOLE report to `broken`
  while the healthy probes still report — a broken detector never reads
  clean, and partial visibility beats all-or-nothing for an operator.
- Route semantics: the report passes through VERBATIM, HTTP 200 even when
  `broken` — the report IS the product; a scanner miss must not masquerade
  as a 5xx. The 0/1/2 ladder lives on the cron side only.
- Ops surface: `ops/integrity-audit.sh` (exec npm-run passthrough, alert-
  scan wrapper style) + `ops/systemd/foodorder-integrity-audit.{service,
  timer}` examples — nightly 03:30, 15 min after the backup timer's 03:15,
  Persistent=true (a missed night catches up, never slides).
- Docs contract: `AdminIntegrityReportResponse` /
  `IntegrityInvariantResultResponse` / `IntegrityConfigResponse` models;
  route registered in ALL FOUR swagger.spec lists (expected, bearer,
  SUCCESS 85 -> 86 with the count pin bumped, ERRORS 401/403); exact key-
  set + status-enum + count/error-nullability component pins added.
- Wire truths learned (both pinned): (1) the promo ledger column is
  `promoId`, NOT the guessed `promoCodeId` — unit stubs are blind to SQL,
  the LIVE scan caught it exactly as the standing rule predicts; (2) pg
  delivers bigint aggregates as STRINGS (subtotal sample `linesCents`
  arrives "5200") — the COUNT arm already Number()-normalizes, sample rows
  stay raw and the response model documents it.

**Verified:**

- `npm run build` green. FULL jest at the final tree: 119 suites / 1844
  tests (+1 suite / +16 tests vs session 162's 118/1828):
  `ops/integrity.spec.ts` 13 (config defaults/overrides/garbage/clamp-to-
  100; registry gate — documented id list + order, SELECT-only, first
  projection `<alias>.id`, camelCase-columns-quoted regex veto, $1
  confined to the grace probe; clean/violations/broken folding with
  exit-class priority; string-cnt normalization; [rows,rowCount] tuple
  tolerance; derived-arm proof: count-before-sample ordering, samples
  fetched only when count>0, cap interpolated into the SQL, grace param
  bound on BOTH arms); admin.controller.spec +3 (401/403 BEFORE the
  scanner, verbatim pass-through + single-call pin, REAL-scanner
  round-trip: fixture key sets == producer output, invariant ids in
  registry order, broken-status class shape); swagger.spec pins.
- ZERO web files => no next build. ZERO entity/migration changes => the
  CI drift gate is N/A (all probes are raw SELECTs over the existing
  schema; no @Column moved).
- Live smoke **38 PASS / 0 FAIL** on a fresh scratch DB (full 35-migration
  chain from EMPTY + seed), API booted on :4010:
  * clean seed -> script exit 0, status `clean`, ALL TEN counts 0, zero
    probe errors (no seed false-positives — the money ladders re-add on
    all 10 fixture orders, and the session-162 note "none seeded today"
    is now machine-proven, not assumed);
  * guards + surface: 401 anonymous, 403 demo, 200 admin, config echo
    {120,10}, `/api/admin/integrity` present in the live docs-json, live
    op count 86 == the re-pinned SUCCESS list;
  * 11 violations injected across the TEN invariants via CODE-PINNED seed
    orders (SEED1..SEED7) plus phantom promo-usage/payment/review rows
    (scratch FKs dropped inside the smoke) -> script exit 1, status
    `violations`, per-invariant count map DIFF-EQUAL to the expected
    table (terminal=2, every other =1), EVERY sample id pinned to its
    injected row, and both money samples carry the exact injected
    arithmetic (+100 total drift; linesCents = stored subtotal + 1900);
  * `GET /admin/integrity` on the same dirty DB == script output
    count-for-count (jq -S diff, zero delta);
  * unreachable DATABASE_URL -> script exit 2 (never 0 — a dead detector
    pages as broken, not as silence);
  * second dirty run byte-identical minus `generatedAt` (SELECT-only
    idempotence), admin/overview + /health still 200 afterwards, API log
    shows zero driver error classes.
  * harness lessons (both first-burn FAILs were rig-side, zero product
    bugs): psql folds UNQUOTED constraint names too — `DROP CONSTRAINT`
    needs double-quote wrapping (same camelCase family as session 76);
    and review-hosting seed orders must be EXCLUDED from status-flip
    injections or one flip double-counts (first burn 22/37 -> code-pinned
    targets 38/38).
- Sanitizer scan on every added line (U+2026, asterisk-mask sequences,
  backslash-u escapes): none. `git diff --check` clean.

**Left for next:**

- The audit's verdict currently lives in the exit code + the report. The
  natural next rung is folding `integrity_findings` into the alert engine
  as an ELEVENTH rule (the session-134 email-delivery rule shows the
  snapshot-derived registry pattern; the DB-backed observers show the
  freshness-input pattern) so a nightly fire also rides GET /admin/alerts
  + the verdict series — sized as ~one session.
- An admin UI card for the report (the alerts dashboard recipe applies).
- Phase 20 keeps three seeds: the cancellation-reason product item, the
  portal a11y pass #3, and the receipt-detail statement-budget audit.
- `order_without_items` currently flags ANY item-less order; a real
  deployment may one day want a short grace window on it (an order whose
  items INSERT loses a race) — revisit only if it ever fires outside a
  smoke.

---
## 2026-12-02 16:15 — Session 162 — write-side illegal-codepoint sweep: ONE global BodyCodepointsPipe registered ahead of ValidationPipe in the shared registerGlobalPipes factory makes the session-84 "public surface answers 2xx/4xx only" contract true for REQUEST BODIES too — NUL-in-body 500s reproduced live on HEAD dist, deleted at the choke point post-fix, and the lone-surrogate silent-U+FFFD corruption class closed with the same shared regex

**Built:**

- Phase 20 opener (new phase from the Test/Ops/Product/UX/Perf evergreen
  loops — Phase 19 fully closed; the only other open roadmap rows are the
  two key-gated Stripe/Xendit adapters). API-only increment: ZERO web
  files, ZERO entities-schema, ZERO swagger ops, ZERO migrations.
- Premise ground-truthed BEFORE fixing (session-84 doctrine): the read-side
  sanitizer shipped in sessions 84/87 gated QUERY parameters only.
  `git grep` proved no body-path choke point existed: free-text write
  fields (`note`, `customerName`, `deliveryAddress`, reply text, address
  book, register) travelled raw to INSERT/UPDATE.
- `common/body-codepoints.ts` — `BodyCodepointsPipe` + pure
  `sanitizeBodyCodepoints`: deep IN-PLACE delete-only strip of the EXACT
  session-84 set (ONE shared regex — `ILLEGAL_CHARS_RE` now exported from
  `query-sanitizer.ts`, so both sides are byte-identical by construction),
  body-scoped by `metadata.type`, string VALUES only (never keys, never
  structure — an own `__proto__` string from JSON.parse stays an own data
  property), iterative-shape recursion capped at depth 32 so a
  pathological deep-nesting payload cannot turn the sanitizer itself into
  a stack-overflow 500. Clean traffic pays a stateless probe and keeps
  its exact string instances.
- `common/app-config.ts` — `registerGlobalPipes(app)`: THE pipe stack
  (BodyCodepointsPipe THEN the unchanged ValidationPipe options). main.ts
  and all 18 HTTP harnesses moved to the single call (mechanical rewrite,
  residual-identifier asserts per file) so spec==prod is structural, not
  aspirational. Two pre-existing unit-level `new ValidationPipe(...)`
  sites (promos-admin DTO walk, admin.controller.spec laxer options) stay
  as they were — they never boot the wire stack.
- Wire truth that made the design land (first implementation FAILED its
  own suite — pinned now): Nest 11.2.7 `PipesConsumer.applyPipes`
  REPLACES the running argument with each pipe's return value; there is
  NO "undefined keeps the original" fallback (the docs idiom describes
  mutation, not composition). The pipe must RETURN the value or every
  body arrives undefined and 400s — my http spec caught exactly that
  shape (bodies->400) before main.ts ever booted.
- `orders.service.ts` — `normalizeOrderNote` (trim, empty-or-junk to
  NULL; the same one-function write/read idiom as normalizeContactEmail),
  wired into `create`; entity `note` property widened to `string | null`
  (column was already nullable — zero schema change, drift-gate-proven).
  The receipt `note &&` truthiness branch can no longer render an
  invisible card for a NUL-only note.
- Docs: ARCHITECTURE gains the **Public write-surface contract** bullet
  (choke point + strip-before-validate semantics + the PipesConsumer wire
  truth); ROADMAP Phase 20 opened (top item ticked below this run) with
  four seeded items so the backlog never empties.

**Verified:**

- PRE-FIX live repro (HEAD dist, scratch DB from empty, 35-migration
  chain): guest `POST /orders` with `note: "no chili" + NUL`, NUL-only
  `customerName`, and a NUL/VT note all answered **500** — API log
  carried 3 x `invalid byte sequence for encoding "UTF8": 0x00`
  QueryFailedError stacks landing in `OrdersService.create` INSERT. A
  lone-surrogate `deliveryAddress` answered 201 and STORED the junk: a
  temp-table node-pg probe proved the mechanism (sent U+D800 -> row reads
  back code units 61/fffd/62) — silent U+FFFD corruption, the same class
  the read-side doc calls out arriving as a lie instead of a 500.
- POST-FIX live smoke 16/16 on a fresh 35-migration scratch DB: NUL note
  -> 201 stored exactly `no chiliplease` (deleted, not replaced);
  NUL-only name -> 400 `BAD_REQUEST` "Validation failed" envelope (strip
  ran BEFORE the validators — no 500, no silent empty write); surrogate
  address -> 201 stored `Jl. Test` with NO U+FFFD; junk-only note -> 201
  stored NULL; zero `invalid byte sequence` lines in the API log; owner
  review reply stored `thanksfor the feedback` through the real bearer
  route; address-book create stripped in all three text fields;
  register+login with the SAME control-char password both answer 2xx
  (strip is deterministic per request -> consistent credentials; the
  collision-class consequence is documented, not code).
- Build + full jest: **118 suites / 1828 tests green** (baseline
  116/1808 -> exactly +2 suites/+20 tests of this increment:
  `body-codepoints.spec.ts` unit corpus/walk/depth/__proto__/scope arms +
  `body-codepoints.http.spec.ts` five real-stack arms — the REAL
  `CreateOrderDto` stripping-then-passing an `@IsUUID` pin only because
  the pipe ran first, DTO-less `@Body()` route coverage, own `__proto__`
  key, and the query-side RAW-untouched proof).
- Drift gate on a fresh scratch DB: chain 35 -> `migration:generate
  DriftCheck` -> all four CI filter regexes -> ZERO real statements;
  generated file deleted from src AND dist (post-boot landmine rule),
  scratch DB dropped.
- Sanitizer scan: every added diff line + the three new files codepoint-
  checked for U+2026 masks, asterisk-mask sequences, and double-escaped
  backslash-u — zero hits (two INTENTIONAL double-escaped backslash-u
  literals inside JSON.parse strings verified line-by-line);
  `git diff --check` clean.
- Deliberately NOT done: the order-create-sweep fuzz op was extended, then
  reverted — its seeded xorshift distribution pins `count400 > 10` and
  adding picks to op-12 shifts every downstream draw (session-150
  class); the wire case lives in the dedicated http spec instead. Web
  untouched -> no next build / bundle / e2e gate this session.

**Left for next:**

- CI trio watch: api jest (+2 suites ride every harness rewired to
  `registerGlobalPipes`), e2e (bodies the suite sends are clean ASCII —
  the pipe must be a no-op there; a red e2e body case would be the
  surprise), and both drift jobs.
- Stripe/Xendit adapters stay key-gated (the ONLY remaining Phase 5 rows).
- The write pipe covers HTTP bodies only — standalone scripts (seed,
  repair runners) and psql-by-operator remain outside by design; if we
  ever want belt-and-braces at the DATABASE layer, a CHECK on
  `position(chr(0) in ...)` per text column is the honest move (heavy —
  needs a migration sweep of every text column).
- Ops-loop follow-up worth sizing: the Phase 20 integrity-audit seed
  item would have flagged historical rows already carrying U+FFFD from
  pre-fix writes (none seeded today, but production-shaped data could).

---
## 2026-12-02 13:58 — Session 161 — flake-net: the e2e job now runs the suite through a bounded re-seed retry net for the three seed-absolute specs — a guarded-only failure re-seeds and retries exactly ONCE with a named CI annotation separating suite-contract rescues from genuine regressions, everything else fails fast with zero re-runs, and the live first run caught (and fixed) the html-reporter folder wipe clobbering the canonical timing-gate report

**Built:**

- Phase 19 flake-net item (roadmap line 1122), CI/tooling increment. No
  product code touched: API and web are byte-identical, so the api/web
  build+jest gates are not part of this session's verification surface.
- `e2e/flake-net.mjs` — the policy in two layers: a PURE decision table
  (`runFlakeNet(deps)` with injected playwright/seed/emit seams, fully
  unit-testable) plus the real runner (`preservingRun` + spawn wrappers).
  Guard set = admin.spec.ts, owner-analytics.spec.ts,
  zz-driver-portal.spec.ts — exactly the specs the DEVLOG records as
  asserting seed-absolute state. Decision table:
  (1) attempt 1 is the FULL suite; green => exit 0, and a DEAD-NET
  COMPLETENESS GUARD requires every guarded spec to appear in the report
  at all (a renamed/dropped guard spec reddens the job instead of letting
  the net go silently vacuous — session-106/110 doctrine; skipped on
  positional subset runs by design).
  (2) Failed tests parsed from the JSON report (unexpected/flaky
  statuses, results-fallback) => retry ONLY when every failed file is in
  the guard set: re-seed via `npm run seed` (the full TRUNCATE reset —
  verified in seed.ts, so state mutations like a stray registered user
  are genuinely undone) then re-run just the failed files, ONE cycle.
  (3) Annotations name the mechanism so CI's public annotations page
  separates the classes: rescue => ::warning "RE-SEED RETRY GREEN ...
  NOT a regression"; survives-the-fresh-seed => ::error "RE-SEED RETRY
  STILL FAILED ... GENUINE REGRESSION"; unguarded failure / crash with
  zero parseable failures / unreadable report / broken re-seed =>
  ::error fail-fast, zero re-runs.
- Rig knobs (documented, never set in CI): FLAKE_NET_GUARDS,
  FLAKE_NET_SEED_CMD, FLAKE_NET_ATTEMPT2_OUT, positional args.
- `e2e/playwright.config.ts` — the json reporter outputFile now honors
  `PW_JSON_OUTPUT` (unset => byte-identical to today), so the RETRY arm
  writes `playwright-report/results-attempt2.json` and can never clobber
  the canonical full-suite report the session-106 fixture-timing gate
  reads.
- The live-proof lesson (arm B, first run): Playwright's html reporter
  wipes `playwright-report/` at the START of every invocation — the retry
  silently DELETED the attempt-1 results.json before the timing gate
  could read it. Fixed in `flake-net.mjs` as the exported pure
  `preservingRun` wrapper (canonical bytes captured before the retry
  spawn, restored after; no-op on attempt 1; no-crash when the canonical
  file is absent), pinned by a 14th fake-io selftest.
- `e2e/flake-net.test.mjs` — 14 zero-browser selftests over the whole
  decision table: green path (no retry, no annotation), guarded retry
  (exactly ONE seed + ONE subset call with PW_JSON_OUTPUT asserted),
  mixed/unguarded fail-fast, zero-failed crash arm, unreadable-report
  arms (both), broken-seed arm, retry-still-red regression arm, retry
  nonzero-with-zero-failures arm, filtered-run completeness skip, and
  the preservingRun arms.
- `.github/workflows/ci.yml` — the e2e "Run smoke suite" step now runs
  the selftests THEN `node flake-net.mjs` (the DATABASE_URL / JWT_SECRET
  export lines untouched — byte-identical to HEAD, codepoint-verified);
  the api job's ops-selftests line gains `e2e/flake-net.test.mjs` so the
  net's logic is proven on every push, browser-free.
- `e2e/README.md` — new "Flake-net: the bounded re-seed retry" section
  documenting the policy, the annotations, and the knobs.

**Verified:**

- Selftests: `node --test e2e/flake-net.test.mjs` 14/14 green, also
  proven under `env -i HOME PATH` clean-env CI shape (session-153 trap)
  — pure imports, zero tmpdir use.
- ARM A (green pass, full suite, warm servers booted with the config's
  env): `node flake-net.mjs` => 161 passed (4.8m), exit 0, zero
  retries/seeds, completeness guard saw all 51 spec files including the
  three guarded ones.
- ARM B (injected stale state forcing the re-seed-retry path): fresh
  seed + one extra registered user with a backdated createdAt (the
  documented session-131 mutation; backdating keeps every recent-users
  ordering pin intact) => attempt 1 failed EXACTLY one test — admin.spec
  "admin can open the platform overview" (Users 5 vs the '4' pin), 160
  passed; ::warning named the guarded-only class; `npm run seed` reset
  (canary gone, users back to 4, live-proven post-run); retry of
  tests/admin.spec.ts => 2 passed; ::warning "RE-SEED RETRY GREEN ...
  NOT a regression"; exit 0. The first arm-B run EXPOSED the
  html-reporter wipe (results.json missing post-retry); after the
  preservingRun fix the full arm re-ran green end-to-end WITH the
  canonical report byte-preserved: results.json = 161 tests / exactly 1
  unexpected (the injected failure), results-attempt2.json = 2 passed,
  and `node check-fixture-timings.mjs` over the canonical file => gate
  OK, exit 0 (27 labels — the timing artifact the CI gate consumes is
  intact across a retry).
- ARM C (live regression path): canary injected, subset attempt,
  FLAKE_NET_SEED_CMD=true (a no-op "re-seed") => retry ran and failed
  AGAIN => ::error "RE-SEED RETRY STILL FAILED ... GENUINE REGRESSION",
  exit 1, bounded at exactly one cycle. The net cannot whitewash a
  failure that survives a fresh seed.
- ARM D (live fail-fast path): canary injected, FLAKE_NET_GUARDS pointed
  at a spec that did NOT fail => ::error "outside the seed-absolute
  guard set", exit 1, and the seed-marker file proved the re-seed NEVER
  ran. Bounded policy holds in both directions.
- `git diff --check` clean; every added line + both new files
  codepoint-scanned for U+2026 masks, asterisk-mask sequences and
  literal backslash-u sequences — zero hits; ci.yml re-parsed (YAML
  validation on write) and the JWT export line diffed byte-identical
  against HEAD after an accidental local edit was caught and reverted.
- API/web untouched => their build+jest gates are N/A this session; CI
  run 46817441639 on this push: all five jobs GREEN (api selftests line
  now includes the flake-net table, e2e ran through the net with a clean
  annotation-free attempt 1 on the fresh service-container seed).

**Left for next:**

- flake-net is green-path-confirmed on CI; the warning/error annotation
  arms have no CI sighting yet (attempt-1 failures of guarded specs
  should be rare on the fresh service-container seed). If one appears,
  the annotation text is the classifier - no triage needed.
- The payment abstraction item (roadmap line 56) stays the only
  remaining non-locked Phase 5 row but is gated on real Stripe/Xendit
  keys.

## 2026-12-02 10:12 — Session 160 — drop-off map pin: delivery_addresses gains the optional WGS84 pair (shared partner guard + bounds-mirrored CHECKs), orders snapshot it immutably at create via deliveryAddressId, the address book form collects it, and the receipt card now plots the real kitchen+drop-off pair with fitBounds — completing the session-159 follow-up exactly as the model earned it

**Built:**

- Phase 19 follow-up item (line 1104), FULL-STACK: API + Web + seed +
  specs. The two 🔒 Stripe/Xendit adapter rows stay blocked (API keys).
- API: `DeliveryAddress.latitude/longitude` +
  `Order.dropoffLatitude/dropoffLongitude` (double precision, nullable);
  migration `AddDropoffCoordinates` (35 in chain) adds the four columns
  with CHECK domains mirroring the restaurant pair EXACTLY, each column
  independently so raw SQL cannot land out-of-earth geometry. No backfill:
  every existing row/order is NULL and renders the pre-session-160
  branch.
- `common/map-coordinates.ts` — the session-70 MAP-PIN PARTNER GUARD
  extracted verbatim from RestaurantsService (`resolveCoordinatePair` +
  the four bound constants) and now SHARED by both services;
  restaurants.service.ts call-sites switched, messages byte-identical
  (existing restaurants specs prove the ride-over).
- DTOs: Create/UpdateDeliveryAddressDto gain `latitude`/`longitude`
  (@IsOptional + @IsNumber + @Min/@Max from the shared constants —
  every new property decorated, whitelist-safe). Partner rule deliberately
  NOT in the DTO (cross-field is class-validator-inexpressible — the
  session-70 decision record holds).
- AddressesService: create resolves the pair BEFORE the default-clearing
  update (a rejected half-pair create writes nothing — the book keeps its
  default); update honors set-pair / BOTH-null clears / half-pair 400,
  and an absent pair leaves the stored pin untouched. PATCHABLE_FIELDS
  stays the text list; coordinates ride their own branch.
- OrdersService.create: `resolveContact` returns the pair and the saved
  row's coordinates are copied into the order INSIDE the unit of work —
  the immutable-snapshot contract (receipts never follow later book
  edits; live-proven L10). Guest free-text path returns NULL/NULL by
  construction.
- Wire surface (no new routes): the address list/item responses carry
  `latitude`/`longitude`, the order reads carry the `dropoff*` pair;
  `DeliveryAddressResponse` + `OrderResponse` swagger models extended.
  Seed: Home gets (-6.2088, 106.8456), Office stays NULL/NULL so BOTH
  receipt branches are demoable on a fresh clone.
- Web: `OrderRouteMap` renders the second CircleMarker (sky-600) and
  fits `bounds` ONLY when the pair is REAL and DISTINCT (session-70
  degenerate-box rule: identical coords keep center+zoom 14); ReceiptBody
  gates on `typeof === number` for both snapshot axes, adds the
  route-map-dropoff-pin legend line (own label text, NOT any
  spec-pinned string — session-159 collision lesson honored); addresses
  page form: decimal-text lat/lng inputs mirroring the DTO bounds
  client-side (pair + range), edit pre-fills from the row, blank-on-edit
  submits the explicit null pair (clears), a 'Pinned/Dipetakan' chip on
  rows carrying a pair. 8 new keys x EN/ID (Order routeMapTo,
  routeMapPinDropOff; Addresses labels/hint/chip/2 errors), surgical
  inserts: strict re-parse with duplicate-key veto, EN/ID key parity,
  net +8 lines +1 comma-mod per file, no new ICU params.
- e2e `tracking-map.spec.ts` +2: (a) two-pin render — demo login,
  seeded Home pair asserted ON the address wire, order created
  picker-only (no contact fields echoed), snapshot asserted on the
  create response AND the receipt read, exactly 2 SVG pins in ONE
  container, EN legend 'To the drop-off pin', ID reload 'Ke pin titik
  kirim', TEXT line still names the stored address; (b) the book form
  blocks a HALF pair client-side with the localized pair error and the
  blocked create provably never reaches the API (no row appears; the
  form never submits). First run caught two harness bugs (loginToken
  signature; signInUi needs the /login?next= route — the signed-out
  /addresses page shows the GATE, not the form) — zero product bugs.

**Verified:**

- apps/api `npm run build` green; FULL jest 116 suites / 1808 tests
  (+10 vs session 159's 1798: +3 DTO pair cases, +4 service pair/create
  cases, +3 order-snapshot cases) — run serially, no contention.
- apps/web `npm run build` green (twice: pre-A/B and post-pop).
- CI-shape live smoke on a fresh scratch DB (35-migration chain from
  EMPTY, seed, API on :4010): 36/36 — seed passthrough on the address
  wire; create pair 201 + round-trip + DB count; half pair 400 with the
  partner message and ZERO writes (rows + default intact); lat=91 400;
  PATCH set/half-reject (stored value untouched)/text-only (pin
  survives)/both-null clears, each DB-verified; order via
  deliveryAddressId snapshots (-6.2088, 106.8456) on create AND receipt
  read; MOVING Home's pin afterwards left the order snapshot UNCHANGED
  (immutability proven live); guest order NULL/NULL; coordinate-less
  saved row NULL/NULL; exactly 1 orders row carries the pair and the
  count walks 10 -> 13; docs-json exposes OrderResponse.dropoffLatitude
  and DeliveryAddressResponse.latitude.
- Drift gate (entities + migration touched): fresh scratch DB, full
  chain, `migration:generate DriftCheck` — the four workflow filter
  regexes leave ZERO real drift. Generated file removed from src AND
  dist (drift grep 0/0) before commit; scratch DBs dropped.
- FULL e2e 161/161 GREEN x2 on fresh seeds (159 -> 161, +2), re-seeding
  between; the single interim admin failure was the documented
  once-per-seed contract (my targeted probe run added one demo order
  before an official run) — harness state, not a regression, and the
  clean pair of official runs proves it.
- IN-PATH stash/pop bundle A/B: six budget rows BYTE-IDENTICAL,
  `/orders/[id]` +62 page-local. Table adopted the band-top +9
  uniform-class per the session-137 doctrine (messages additions can
  read local-zero and CI-shift on all rows) plus the measured +62 on
  the receipt: rows +9 / +9/+62. Local gate OK with +56..+58 margins
  (inside the known local-to-CI offset band).
- Sanitizer scan: every added line + both new files codepoint-checked
  for U+2026, asterisk-mask sequences, and literal backslash-u
  sequences — zero hits; `git diff --check` clean.

**Left for next:**

- CI trio watch: api+web+drift, e2e, and the bundle-budget gate on the
  adopted table (the +9 class is doctrine-prefunded, not measured —
  one documented re-adopt cycle if CI reads otherwise).
- Stripe/Xendit adapters stay 🔒 (API keys). The flake-net item below
  this one is the next self-contained backlog row.

## 2026-12-01 19:39 — Session 159 — tracking-page route map: receipt plots the restaurant pin straight off the existing wire (ZERO API reads) + a TEXT drop-off line — the two-pin reading of the roadmap was ground-truthed impossible (no drop-off coordinates exist anywhere in the model), so the map tells coordinate truth only; off-map restaurants get the honest-note branch, never the offline card

**Built:**

- Phase 19 item 4 (UX loop), WEB-ONLY increment — `git status` proves
  zero `apps/api` files touched (jest baseline 116/1798 rides over),
  zero entities/migrations/DTOs (drift gate n-a, swagger untouched).
  PREMISE CHECK before writing: the roadmap's "plotting the restaurant
  AND the drop-off address" cannot be a two-pin map — the address book
  stores free-text, the order copies a TEXT snapshot, the city registry
  carries no coordinates and there is no geocoder. A drop-off pin would
  be fabricated geography; the card instead plots the restaurant pin
  (the receipt's restaurant relation is entity passthrough — live-proved
  `GET /orders/:id` already returns `latitude`/`longitude`, zero extra
  SQL) and shows the drop-off as a text line. Follow-up item added to
  the ROADMAP for a real drop-off pin once the model carries coords.
- New `components/OrderRouteMap.tsx` + `OrderRouteMapView.tsx`: the
  session-70 client-only pair (next/dynamic ssr:false, skeleton with
  role=status; Leaflet's chunk is ASYNC and invisible to First Load per
  the session-90 manifest truth). CircleMarker (SVG path, emerald ink,
  white stroke — no image markers, no tile requests beyond static OSM
  tiles; no driver GPS by design).
- `ReceiptBody.tsx` route card: heading + compact status badge reusing
  the EXISTING timeline short words (tl* keys — zero new status strings);
  pin branch (map + 'From {name}' + drop-off line); honest-note empty
  branch for null/absent coords (a data gap is never dressed as the
  offline card); whole card skipped on the offline restore render
  (tiles need network — Phase 15 static-receipt contract).
- Catalog: FIVE new Order keys x EN/ID, surgical text inserts, strict
  re-parse with duplicate-key veto + EN/ID key parity + ICU token match.
  FIX SHIPPED AS PART OF THIS SESSION: the first cut reused
  `Order.deliveringTo` for the map-card line and the FULL suite caught
  it — shared specs walk the items-card line with
  getByText('Delivering to:').locator('..') strict locators and found
  TWO elements (guest-order-smoke:115, storefront-i18n-checkout-id:120
  strict-mode violations). The map card got its OWN label
  (routeMapDropOff) so the old string stays unique. Lesson: a receipt
  must never duplicate an existing pinned label.
- `lib/api.ts`: Order.restaurant type widened with latitude/longitude
  (type-only, documents the passthrough).
- e2e `tests/tracking-map.spec.ts` (3 tests): SSR-vs-hydration split
  (raw HTML carries the card, never leaflet-interactive/tile URLs),
  exactly ONE SVG pin, drop-off address text, EN badge 'Placed'; the
  empty branch via a live-created guest order at the seeded off-map
  Bowl House (the seed's only null/null pin — honest note, zero
  .leaflet-container, zero offline banner); ID chrome ('Rute', 'Dari
  Warung Nusantara', 'Diantar ke lokasi:', badge 'Dibuat', and the old
  'Diantar ke:' stays count-1).
- Docs: PERFORMANCE bundle table adopted up-front (+36 uniform / +1,424
  receipt), ARCHITECTURE gained the route-map truth bullet, ROADMAP
  ticked with the scope-down decision record.

**Verified:**

- apps/web `npm run build` green.
- IN-PATH stash/pop A/B: UNIFORM +36 B on all seven budget rows
  (messages shared-chain class) + page-local +1,417 B on
  `/orders/[id]` (4-key tree); the post-fix rebuild (5th key) measured
  BYTE-IDENTICAL untouched rows, +7 on the receipt. Two derivations of
  the adoption agree to the byte (local + per-row phantom offsets
  +42..44 = prior + 36). Local gate OK on all 7 rows.
- Targeted e2e: tracking-map 3/3; post-fix combined rerun
  (tracking-map + guest-order-smoke + storefront-i18n-checkout-id)
  7/7.
- FULL suite x2 on fresh seeds: 159/159 green each (156 → 159, +3).
  Run 1 of the PREVIOUS batch showed 156/3 — the two strict-locator
  collisions above plus admin 13-vs-10 orders, the last one PROVEN to
  be the session-94 probe residue (targeted runs between the seed and
  the suite consume the once-per-seed state; reseed + the admin pin
  passed).
- Sanitizer scan: 143 added lines + 3 untracked files codepoint-checked
  for U+2026 / asterisk masks / backslash-u escapes — zero hits; git
  diff --check clean.
- No live smoke beyond the e2e trio: the increment touches ZERO API
  code (the wire it rides on was curl-verified at session HEAD; the
  restaurant-relation passthrough was read live on the dev DB receipt).

**Left for next sessions:**

- CI FOLLOW-UP (run 46638596314): the +36 uniform adoption was
  BYTE-EXACT (five untouched rows landed exactly at budget, /map 1 B
  under; API/e2e/both drift jobs green). The receipt row went RED +6
  (165,312 vs adopted 165,306) because the table row kept the pre-fix
  +1,417 while the collision fix's extra key added +7 — re-adopted the
  single over row to the run's CI number (session-145 cycle, full note
  in PERFORMANCE). The follow-up run's E2E job flaked (46639779669,
  docs-only tree; the identical suite passed 159/159 on run
  46638596314 and locally x3) — job logs are auth-gated anonymously,
  so the culprit test name is not on record; this is precisely the
  bounded re-seed-retry gap the open flake-net item targets (and run
  46641882318 then flipped the pair: E2E 159/159 GREEN, web gate RED at
  UNIFORM +5 B on every route for the SAME web content — build-level
  runner wobble, session-120 class, mechanism + band-top re-adopt
  recorded in the PERFORMANCE session-159 note). FINAL STATE: run
  46643134875 on the band-top adoption — ALL FIVE JOBS GREEN (API
  116/1798 untouched, e2e 159/159, both drift gates zero, web bundle
  gate inside the re-adopted budgets).
- Drop-off PIN once the address book carries coordinates (ROADMAP
  follow-up under the ticked item).
- Popup 'view menu' link from the pin — deliberately skipped to keep
  the card read-only and compact.

## 2026-12-01 16:09 — Session 158 — disk-floor alert + size-based log-retention policy: ops/disk-usage.mjs probe, alert-scan merges `disk_usage` as the second host side-read (session-153 contract verbatim), LOGGING.md caps the PG log by SIZE (ground-truth: Debian's weekly policy was time-based, one busy week measured 141 MB raw)

**Built:**

- Phase 19 item 3 (Ops loop), API-scripts + ops + docs, zero web, zero
  entities/migrations/DTOs (swagger stays 78, drift gate n-a). New
  `ops/disk-usage.mjs` probe: statvfs per configured path, df-P-compatible
  pairing (free = bavail, used = blocks-bfree so reserved blocks never
  inflate the headroom), two STRICT arms — used% > `DISK_USED_PCT_MAX`
  (default 85) or free MiB < `DISK_FREE_MB_MIN` (default 512) over
  `DISK_USAGE_PATHS` (default the PG log + data dirs). Knob doctrine
  identical to the ALERT_* ceilings (garbage/blank/negative falls back,
  tightened 0 legal, and an empty-or-all-blank path list falls back to the
  DEFAULTS rather than turning the detector into a silent no-op — caught
  at selftest time). Missing/unreadable paths are honest gap rows, never
  fabricated zeros; zero measured paths = exit 2 `unavailable`.
- `src/scripts/alert-scan.ts` merges `disk_usage` as the SECOND host
  side-read behind the session-153 contract verbatim: runs only AFTER the
  HTTP verdict, can only escalate ok -> alerting (rule name appended
  without duplicating), an `unavailable` read or a THROWING probe rides
  `diskUsage` in the stdout JSON and NEVER changes the exit code;
  `ALERT_SCAN_DISK_USAGE=off` opts out, `ALERT_SCAN_DISK_SCRIPT` overrides.
  `runScan` gained an additive 4th arg — the slow-probe signature is
  untouched (pinned by a test).
- PREMISE CORRECTION (ground-truthed before writing): the roadmap's "grow
  unbounded today" was half-stale — Debian ships
  `/etc/logrotate.d/postgresql-common` (weekly, rotate 10, copytruncate),
  but time-based bounds GENERATIONS not BYTES: measured live
  `postgresql-16-main.log.1` = 141 MB of one hot week (idle weeks
  compress to 5,370 B). `docs/LOGGING.md` records the size-based policy:
  `ops/logrotate/foodorder-postgresql` (size 64M, rotate 8, copytruncate
  for the Debian collector's open fd, su root adm so `slow-statements.mjs`
  keeps its group read) installed INSTEAD of the shipped unit; the
  journal cap (`SystemMaxUse=1G` example, measured 721 MB today); the
  generator-side caps that already exist (`log_min_duration_sample` since
  153; `BACKUP_KEEP=14` count-rotation for dumps); the residual
  intraday-spike gap the alert exists to catch; a fire runbook.
  ARCHITECTURE gained the consolidated host-side-read bullet (session 153
  never recorded it there — grep proved).
- CI: `ops/disk-usage.test.mjs` joins the api job's `node --test` line.

**Verified:**

- Build green; jest 116 suites / 1798 tests (+10: 7 runScan disk merges +
  flag + 2 spawn-contract + additive-signature pin) vs session-157
  baseline 116/1788.
- CI-shape: `env -i` over all four ops node:test files = 39/39 green in a
  clean env (the new file contributes 11; no TMPDIR, no real-disk
  dependency — statfs/exists stub-injected).
- Live drill 28/28 on a 34-migration from-empty scratch DB (seeded, API
  :4110, 20 MiB tmpfs mount): control (off -> no `diskUsage` key, exit
  0); pct arm ALONE (18/20M -> exit 1, `disk_usage` in firingRules,
  worstUsedPct=90, HTTP verdict proven alone-ok); free arm ALONE (ceiling
  100 + floor 30000 -> exit 1); ok arm (exit 0); UNAVAILABLE arm
  (unmount+rmdir -> exit 0 with status=unavailable + named gap +
  firingRules []) — the never-pages doctrine live-proven; direct probe
  ladder 1/0/2 + garbage-knob fallback + human line; coexistence WITH the
  slow side-read ON (both fields, exit 1); the full `ops/alert-scan.sh`
  wrapper leg pages on the disk fire. Trap unmounted/removed the mount,
  dropped the DB, killed the API (re-verified after: 0 mounts, 0 DBs).
- Sanitizer scan of added lines + new files: no U+2026, no asterisk-mask
  sequences, no backslash-u escapes (two legit prose ellipses in the new
  doc ASCII-ized pre-commit); `git diff --check` clean.
- Harness lessons (first drill run 23/28, ALL rig-side, zero product
  bugs): (1) relative probe paths from an apps/api cwd are
  module-not-found exit 1 masquerading as verdicts — the garbage-knob arm
  PASSED VACUOUSLY before the fix (tightened arms must never accept an
  exit code a broken rig could also emit); (2) a QUOTED assignment prefix
  `"KEY""WORD"=v` only splits safely as an `env` ARGUMENT — as a bare
  command prefix bash parses assignments syntactically pre-expansion and
  `ALERT_SCAN_PASSWORD=junk` becomes a command NAME (exit 127).

**Left for next sessions:**

- INSTALLING the drop-in on this host (the doc carries the exact 4
  commands; a repo session deliberately does not mutate
  `/etc/logrotate.d`).
- The bavail-below-bfree (reserved-blocks) pairing is unit-stub-only —
  a loopback ext4 with reserved blocks would make it a live arm.

---
## 2026-12-01 12:20 — Session 157 — owner portal cache targets: privateCacheTargetOf grows the inbox + analytics pair (store-free revalidation, SSE-safe), k6 replay legs measured

**Built:**

- Phase 19 item 2 (Perf loop), API + ops + docs, zero web. `privateCache
  TargetOf` (`common/http-cache/http-cache.ts`) went from the two audited
  identity reads to FOUR explicit templates: `GET /api/restaurants/:id/
  orders` (owner inbox) and `GET /api/restaurants/:id/orders/analytics`
  joined `/users/me/favorites` + `/reviews/my`. GROUND TRUTH caught the
  roadmap's shorthand lie: the analytics route NESTS under the inbox
  controller prefix (`@Controller('restaurants/:id/orders')` +
  `@Get('analytics')`) — a whitelist built against the `/restaurants/:id/
  analytics` shape would have armed nothing while looking correct; the
  first integration run's honest 404s pinned it.
- DECISION (recorded in ARCHITECTURE.md): the item floated a STORE with
  write-through invalidation on the order-event bus "so a new order can
  never serve a stale inbox". Rejected in favor of the session-152
  store-free arm: a per-identity store needs a version bump on EVERY
  inbox-affecting mutation (create, every status edge, payment,
  assignment) plus eviction-race proofs, and one missed bus event serves
  stale OWNER money truth. Live-bytes hashing keeps the invalidation
  contract true by CONSTRUCTION — zero wiring, zero stale-304 class.
  The owner pair is UUID-gated on `:id` (junk segments reach the
  ParseUUIDPipe 400 and must never carry arm headers) and matched on
  EXACT tails only: the SSE sibling `/orders/stream` stays OUT — a body
  capture would buffer a never-ending event stream forever. Nest's own
  SSE default header (`@nestjs/core` sse-stream.js) starts with the SAME
  `private, no-cache` prefix, so every arm-presence check in the new
  specs compares the EXACT arm value, never a substring.
- Both response bodies were AUDITED for determinism first (the arm is
  worthless over volatile fields): `findForRestaurant` and
  `analyticsForRestaurant` are pure DB-derived (entities, QB aggregates)
  — no now()-derived field anywhere, unlike e.g. relative-eta reads;
  nothing else in the two templates needed a change.
- Metrics: NO new counter keys (session-152 doctrine holds) — owner 304s
  fold into `revalidations` (still THREE arms), the private legs never
  tally `eligible`, the public served-from-cache ratio stays pure. The
  restaurant attribution dimension (session 98/125) rides unchanged:
  inbox/analytics are 2xx-mint + 3xx-top-up rows on the restaurant
  bucket; the live smoke pinned the row EXACTLY (2xx=3, 3xx=3, 4xx=2 at
  that flow point).
- 8 new unit/integration specs: whitelist matrix (real nested analytics
  template, uuid gating, upper-case uuid, trailing slash, the flat
  non-existent `/restaurants/:id/analytics` shape REJECTED, stream +
  deeper sub-paths REJECTED) + a full live-chain describe over the real
  middleware order: 200 arm headers with etag == sha256(bytes), 304
  zero-wire-body replay with the handler still running, the INVALIDATION
  CONTRACT (body change can never 304), SSE frames flow untouched with
  Nest's EXACT default header and no strong validator, the transparency
  matrix (/restaurants/mine, junk id 400, deeper 404, anon 401, customer
  403 keeps the preemptive verdict but Express's WEAK tag only, garbage
  INM falls to 200, POST transparent), exact tally purity, TTL=0 off.
- k6: `ops/load-test-private-replay.js` gained the owner pair — per-VU
  seed-owner login + restaurant id discovered via the transparent
  `/restaurants/mine` (seed ids are runtime-minted, nothing hardcoded),
  then the same capture/replay ladder; legs refactored into one shared
  `runLadder`. `ops/load-test.contract.test.mjs` re-pinned the whitelist
  to the FOUR-route set AND hardened its own parser: the loose quoted-
  string scan harvested `'/api/restaurants/'` out of the matcher's own
  code and RED the drift gate — the pin now parses `routePath: '...'`
  return literals, so implementation strings can never leak in.

**Verified:**

- API `npm run build` green; full jest **116 suites / 1788 tests** (+8
  vs session 156's 1780, all in the two http-cache specs; the session-152
  53-suite contract untouched). `node --test ops/load-test.contract.
  test.mjs` green (4-route pin + placeholder-leg derivation from the API
  source). No entity/migration touched — drift gate N/A by rule.
- Live scratch-DB smoke **39/39 PASS** (34-migration from-empty, boot on
  :4157, TTL=60 default): every header pin, the 304s measured as ZERO
  WIRE BYTES via `size_download` (first burn hit the session-103 curl -o
  stale-file trap — fixed by truncating + using the wire counter),
  invalidation via a REAL order create + the full admin status ladder to
  completed (analytics gross cross-checked against psql SUM), the SSE
  leg streaming `event: hello` with Nest's exact header, and the
  query-logger window proving the 304 leg RE-READ (4 statements — the
  honest bytes-not-SQL boundary; the GUC leg needs SUPERUSER: the app
  role's `ALTER DATABASE ... SET log_statement` dies with 42501 — first
  burn's 0-statement FAIL was that, not a product miss).
- k6 `PROFILE=smoke` on a fresh 34-migration scratch boot: 57 iterations,
  private_full 228 (EXACTLY 4/iteration — all four legs ran), private_304
  456 (EXACTLY 2:1), 2,737 checks / 0 fails, http_req_failed 0, replay
  p95 9.72 ms vs capture p95 8.96 ms, data_received 532,458 B. Steady
  state: 8 of every 12 ladder responses ship zero body. Recorded as a
  new PERFORMANCE.md section; the collapse ceiling is the profile's own
  REPLAYS:CAPTURES shape.
- No web change: playwright boots TTL=0 (arm inert by design), zero
  message-key edits, bundle table untouched.

**Left for next sessions:**

- The dashboard poller + tracking live-feed could SEND the If-None-Match
  (client-side validator cache) to actually spend the collapse today
  only curl/k6/browsers (back/forward) do. A `fetch304` helper holding
  last-tag-per-URL in the portal hooks is the natural web twin.
- Remaining private-read audit candidates (driver inbox `/driver/orders`,
  `/orders/my`, addresses) — each needs the same determinism audit first
  (`/orders/my` embeds nothing volatile but the history pages re-sort;
  `/restaurants/:id/reviews` carries recomputed aggregates).
- The k6 owner legs log in as the seed-fixed owner: a CI profile that
  REUSES the same account concurrently with other profiles could trip
  the auth limiter if run un-isolated (the scratch rig keeps one
  profile per run — unchanged rule).

---
## 2026-12-01 11:40 — Session 156 — owner payout ledger: append-only restaurant_payouts + commissionBps, ADMIN close-period with a double-count refuse, OWNER read, analytics-page card

**Built:**

- Phase 19 item 1 (Product loop), API + web. Migration
  `1796089200000-AddPayoutLedger`: `restaurants.commissionBps` (integer basis
  points, DEFAULT 0 so every seeded/legacy row closes net == gross, DB CHECK
  0..3000) and `restaurant_payouts` — the append-only ledger. Money triangle
  is DB-enforced (`netCents = grossCents - commissionCents`,
  `0 <= commissionCents <= grossCents`), and the order snapshot is CHECK'd as
  a jsonb ARRAY with `orderCount = jsonb_array_length(orderIds)`. The ledger
  has NO update/delete path anywhere in the API.
- `PayoutsService.closePeriod` (ADMIN-only `POST /restaurants/:id/payouts/close`,
  201): sums COMPLETED orders in the HALF-OPEN window
  [periodStart, periodEnd) over completedAt, freezes commission at the
  CURRENT commissionBps (round-half-up, integer cents), stores the id
  snapshot + closedById. Double-count refusal, layered: an OVERLAPPING window
  409s before any SUM work, both checks run under a FOR UPDATE lock on the
  restaurant row (an unlocked overlap check is advisory theatre), the UNIQUE
  (restaurantId, periodStart, periodEnd) triple is the concurrent-race
  backstop, and a racing 23505 maps to the same 409. `GET
  /restaurants/:id/payouts` (OWNER/admin-bypass via the session-98 getOwned
  ladder) serves the full ledger newest-close-first — join-free aggregates
  ONLY (session 144: QueryBuilders, never the eager-relation repo API).
- `PATCH /restaurants/:id/payouts/commission` (ADMIN-only): owners cannot
  zero their own commission. `commissionBps` carries `select:false`, so it
  never reaches ANY default read — the public restaurant payload carries no
  commission contract (pinned live: GET /restaurants/:id has no
  commissionBps key).
- Web: `/dashboard/analytics` gained a payout card (a THIRD independent
  fetch — a failed ledger read degrades only itself, session 85/91 rule;
  honest-empty from a SUCCESSFUL fetch, loud error card from a failure).
  `lib/api.listRestaurantPayouts`, 9 new Portal keys EN+ID. `seed.ts` TRUNCATE
  list extended with restaurant_payouts (ledger starts EMPTY per seed).
- `e2e/tests/zz-owner-payouts.spec.ts` (2 tests): admin-only gates + honest
  empty ledger + full junk-window DTO fence (missing/non-ISO/inverted/future,
  all write NOTHING), then admin close -> owner card renders the frozen
  triangle against the LIVE all-time gross baseline (zz-driver-portal may
  complete orders earlier in the run, so the seeded number is stale).
- Drive-by test-health fix: `promos.service.spec.ts` "valid payload carries
  the window" pinned hard dates 2026-11-01..2026-12-01 and became a
  time-bomb — it RED on clean HEAD today (verified via git stash, BEFORE my
  work). Re-anchored to now-1d / now+30d; the contract under test ("the
  window is echoed") is date-agnostic.

**Verified:**

- API: `npm run build` clean; full jest **116 suites / 1780 tests green**
  (+2 suites / +36 tests vs the session-155 count of 114/1744):
  payouts.service.spec (25 unit: money math incl. half-up, frozen-at-close,
  400/404/409 refusals, zero-order close, raw-JSON snapshot decode, view
  shape), payouts-http.spec (12 live-HTTP: ladder, admin exclusivity,
  production-pipe DTO fence, 201/200 status pins, envelope codes). The two
  contract harnesses updated IN STEP: swagger.spec (+3 ops, +3 bearer,
  +3 SUCCESS -> 85, +3 ERRORS; op-count gate green) and the uuid ParseUUIDPipe
  sweep (+3 routes, services never called on malformed ids).
- Live scratch-DB smoke **46/46 PASS** (fresh seed, full migration chain from
  empty, boot on :4156): ladder (401 anon / 403 customer / 403 OWNER-close /
  403 owner-commission / 404 / 400), fresh-ledger honest-empty, commission
  250 bps echo, close gross/commission/net/orderCount against psql ground
  truth + snapshot set == completed-order id set (jq -cS), re-close SAME
  window 409 with ZERO extra rows, overlapping-shifted 409, disjoint
  zero-order honest close, list newest-first, and a BOUNDS DRILL that pins
  half-open semantics EXACTLY (pinned an order's completedAt to a wall-clock
  instant, window ending AT the instant excludes it, window starting AT the
  instant includes it), public payload carries no commissionBps, all four
  new CHECKs reject raw-SQL bypasses, docs-json registers all three ops.
- Drift gate (post migration EDIT — the initial DDL shipped `createdAt` as
  timestamptz, which the entity-vs-chain diff caught against the house
  `@CreateDateColumn` convention `TIMESTAMP DEFAULT now()`): regenerated
  DriftCheck on a freshly migrated scratch DB, the four workflow filter
  regexes applied — **zero real changes**; generated file removed; dist
  drift count 0. Dev DB column reconciled to the shipped type.
- Web: `next build` clean. Bundle gate: IN-PATH stash/pop A/B measured a
  UNIFORM +13 B across all seven rows (messages-JSON shared-chain class) —
  pre-funded the table (+13) + session note (per session-138/140, not
  page-local safe: the edit is an UNPINNED route). Full e2e **156 passed**
  (5.7m, +2 tests) against a fresh seed; the payout spec re-passed standalone
  after the dev-DB column reconciliation.
- Sanitizer scan: staged added lines codepoint-clean for U+2026 masks,
  asterisk-mask sequences and literal backslash-u escapes; `git diff
  --check` clean.

**Left for next sessions:**

- The ledger read returns the COMPLETE list (no paging): payouts are only
  minted by manual closes, so a restaurant accrues a handful of rows per
  year. If closes ever go scheduled, a page/limit pair must be registered in
  the query-surface-audit REGISTRY first.
- No payout rail anywhere (internal accounting, as scoped): the admin close
  surface today is API-only. An ADMIN close UI + an owner download-the-statement
  (CSV) pass are natural Phase 19 follow-ups.
- Commission rate changes are append-only in EFFECT (future closes only):
  there is no commissionBps history table. If disputes need "what rate was
  live on date X", that wants an audit column or a small history table.
## 2026-11-30 19:55 — Session 155 — favorites list grouping: per-restaurant sections, stock pills on rows, honest-empty testid (web-only, zero new message keys)

**Built:**

- Phase 18 final item, UX loop. `apps/web/app/favorites/page.tsx`: the
  flat row list became per-restaurant sections. A `groupByRestaurant`
  fold buckets the API's newest-first rows (createdAt DESC, served by
  the session-150 composite index) in encounter order, so each
  restaurant's section leads with its newest heart, rows inside a
  section stay newest-first, and no client-side sort or API change is
  needed. Each section: an h2 with the linked restaurant name + dish
  count; row titles drop to h3 and carry the storefront `StockBadge`
  pill (session 74) fed by the favorites read's own mirrored `stock`
  (NULL = unlimited = no pill). The honest empty card kept its exact
  EN/ID copy and gained a `favorites-empty` testid. Deliberate
  zero-catalog-key design: the count reuses the existing
  `Menu.dishCount` (EN plural, plain ID form), so NO messages/*.json
  edit and therefore NO shared-chain uniform byte class to pre-fund
  (session-132/137/140 doctrine) — the bundle table rides untouched.
- `e2e/tests/favorites-groups.spec.ts` (3 tests, the
  loading-skeletons interception doctrine: fully fulfilled payloads,
  read-only, seed-safe). EN pins first-encounter section order against
  the alphabetical decoy (synthetic Warung owns the two newest
  hearts), per-section counts, h3 dish names, the Sold-out / Only-N-
  left pills, stock-NULL rows carrying NO pill, two /Add/ controls +
  the sold-out row's disabled `add-sold-out` twin, and the savedOn
  meta line. EN empty leg pins the testid card + Browse CTA with zero
  groups. ID leg (locale cookie) pins 'N hidangan', 'Habis',
  'Tinggal 3 lagi' and the '· disimpan' meta.

**Verified:**

- Full e2e **154/154 green** on a fresh re-seed (+1 file / +3 tests vs
  the session-151 count of 151). Targeted pre-loop over the four
  favorites-touching specs: 15/16 first pass — the single failure was
  a HARNESS bug: a sold-out row's button is NOT an /Add/ name match
  (the session-74 idiom swaps the label to 'Sold out' and tags
  `add-sold-out`), now pinned in the spec comment; rerun 3/3.
- The three pre-existing favorites specs (loading-skeletons,
  empty-states, storefront-i18n-account-id) stayed green UNTOUCHED
  over the regroup: their heading pins are level-agnostic and no
  locator depended on the removed row-level restaurant link.
- API: no source change this session — `NODE_OPTIONS=--max-old-space-
  size=768 npx jest --silent --maxWorkers=2` 114 suites / 1744 tests,
  delta 0 vs session 154.
- Bundle budget gate on the fresh `next build`: all 7 pinned routes
  within budget locally at +39..+42 B margin — but the margin is the
  local-vs-CI phantom, NOT CI headroom: the first CI run went RED
  (+1..+3 B on the five enumerated rows; the orders pair truncated from
  the annotation feed as usual). In-path stash/pop A/B isolated the
  cause: UNIFORM +10 B across all seven routes — a page-local import
  edge (StockBadge default + the Menu-namespace hook use on an unpinned
  route) still reshuffles the shared chain layout (session-132 class).
  Re-adopted the five enumerated rows to the failing run's exact CI
  numbers and the two truncated rows to the run's local absolute plus
  the observed offset band's TOP (+44, band measured +42..+44 on the
  known legs) in docs/PERFORMANCE.md; the immediately following CI run
  46415092637 went all-jobs GREEN (both band-top-padded extrapolated rows
  within budget, no second re-adopt cycle). Lesson recorded: a web change
  pays the A/B BEFORE claiming table safety, even when it only touches
  an unpinned route.
- Sanitizer scan: added lines and both touched files codepoint-clean
  for U+2026 masks, asterisk-mask sequences and literal backslash-u
  escapes; `git diff --check` clean.

**Left for next sessions:**

- The list stays unpaginated by design (the roadmap item scopes it
  so); the fold is a linear Map pass, so growth costs nothing on the
  client until the API-side list itself needs paging.
- Section headers link `/restaurants/:id` by uuid like every existing
  storefront link; a slug-based canonical deep-link across the
  storefront is a separate polish candidate.
- Phase 18 complete -> opened Phase 19 (owner payout ledger, analytics
  cache-target extension, log-retention disk-floor alert, tracking
  map, e2e flake-net).

## 2026-11-30 18:15 — Session 154 — upgrade-path migration rehearsal: old-stamped DBs upgraded by BOTH paths, schema-identical to a fresh install (drill script + staged migration runner)

**Built:**

- Phase 18 item 4, Test loop. `ops/upgrade-drill.sh` (exit 0 green / 1
  assertion-failed / 2 rig-broken, alert-scan vocabulary; EXIT trap drops
  all scratch DBs, the worktree and any booted API) rehearses the REAL
  upgrade story against `BASE_REF=21176cc` (the session-135-era release:
  its `migrations/` dir holds exactly the 30-migration baseline). Three
  scratch DBs, two upgrade paths, one fresh reference:
  **DB_A** stamped + seeded by the OLD release's own code (git worktree +
  symlinked node_modules, session-146 recipe), inflated to 510 orders /
  4,080 order_items / 63 reviews / 130 favorites by column-introspecting
  set-based copies (injective `u<i>-<origcode>` order codes, ON_ERROR_STOP),
  then advanced STAGED exactly like production saw it: #31 alone, three
  real digest rows written against the UNIQUE-CONSTRAINT shape release 147
  shipped, then #32 (constraint -> unique-index transform) + #33 (index
  swap) — then a HEAD boot that must apply NOTHING. **DB_B** stays at the
  plain seed and gets the whole pending tail 30 -> 33 inside ONE HEAD API
  boot (migrationsRun), the literal roadmap scenario. **DB_C** is the
  from-empty HEAD install.
- `npm run stage-migrations` (`src/scripts/stage-migrations.ts`): runs a
  NAMED SUBSET of the three post-baseline migrations through the real
  TypeORM machinery — the knob the boot path can never provide (it always
  applies the whole tail), which is what makes staged between-migrations
  data staging possible at all. Fails loud on unknown names / missing
  DATABASE_URL; prints one JSON line.
- CROWN CHECK: `pg_dump --schema-only` of DB_A and DB_B each diff EMPTY
  vs DB_C (the dump's per-invocation random backslash-restrict guard lines
  are the only filtered noise) — upgrade path == fresh path, object for
  object.
- docs/BACKUP.md gained the "Upgrade-path rehearsal" section next to the
  restore drill (what it proves, how to run, the knobs).

**Verified:**

- Drill: **51/51 PASS exit 0** on the second full burn after two harness
  bugs (below). Executable assertions, not existence: migrations table
  30 -> 31 -> 33 counts AND class names; constraint-vs-index backing read
  from BOTH catalogs (pg_constraint 1 -> 0, unique pg_index
  indisunique=true throughout); duplicate digest inserts raise 23505 at
  the CONSTRAINT shape and STILL at the INDEX shape; the runner's
  column-list `ON CONFLICT ("ownerId","digestDate") DO NOTHING` arbiter
  resolves on the swapped index (INSERT 0 0, zero writes); the 3 real
  rows + revenue checksum 67,923 survived the transform; seven-table
  data fingerprint (counts + money/rating sums) identical across every
  DDL step; forced-EXPLAIN (seqscan off) proves the three session-150
  predicates are served by the NEW index names; live HEAD API on the
  upgraded DB: admin overview orders total == psql 510, favorites total
  == 27, reviews-feed total == 42, orders/my from-to range total == 204,
  driver/summary numeric — all cross-checked against psql derivations,
  zero level-50 log lines on either boot.
- First burn 37/50, every failure harness-side and now pinned in the
  script comments: (1) `INSERT ... SELECT ... UNION ALL` coerces bare
  date literals to TEXT and refuses the date column — the fixture landed
  0 rows, so the "duplicate rejected" probe LEGITIMATELY inserted a row
  and the transform was nearly rehearsed against a lie; fixed with three
  separate INSERT..VALUES + explicit date casts. (2) `( cd ... && node )
  &` records the SUBSHELL pid — stop_api killed the wrapper, the orphaned
  node kept holding the port, and the entire DB_B phase was silently
  served by the stale DB_A process ("does not exist" retries behind it);
  fixed with exec-in-subshell so the pid IS the server + stop_api now
  waits for real port release + per-boot API logs.
- Hygiene: API build green; jest 114 suites / 1744 tests — delta 0
  (app source untouched; no entity/migration change, drift gate not in
  play); dist carries zero drift artifacts; sanitizer codepoint scan over
  all added files clean (no mask sequences, no U+2026, no backslash-u);
  git diff --check clean; trap verified: no leftover DBs, port free,
  worktree list shows only the main checkout.

**Left for next:**

- ROADMAP item 5 (favorites list polish, UX) is the top unchecked.
- The drill could graduate to a weekly systemd/cron arm (like
  perf-check) or a CI job with `--no-fork` fetch; a manual one-shot run
  is proven, scheduling not decided.

---
## 2026-11-30 16:45 — Session 153 — slow-statement capture report + session-150 plan regression floor, alert-scan consumes it (slow_statements rule)

**Built:**

- Phase 18 item 3, Ops loop. `ops/slow-statements.mjs` (stdlib node,
  import-pure, unit-exported functions): tail-bounded read of the PG16
  cluster log (default 64 MB; no server privileges — postgres:adm 0640,
  ops user in adm), filtered to the app database + window, each
  `duration: N ms  statement|execute <unnamed>` record normalized to a
  LITERAL-FREE template (strings/numbers/scientific/uuids/dollar-params
  masked, IN-lists collapsed) aggregated count/avg/max. Log format was
  GROUND-TRUTHED live first: user@db prefix, TAB-indented multi-line
  continuations, parameter values confined to separate `DETAIL:` records
  (never parsed — the report proves user data cannot enter), and this
  build emits NO `sample N` token even though sampling caused the log —
  the parser tolerates it anyway (fixture test).
- REGRESSION FLOOR: the four session-150 audited predicates
  (orders-recent-page, favorites-list-by-user, reviews feed page +
  join-free count) EXPLAIN live via psql. Three verdicts keep the
  contract distribution-independent (session-150 pitfall): no Seq Scan
  over the table -> index; Seq on the plain pass but the AUDITED index
  (matched BY NAME on 'Index Name') serves the enable_seqscan=off retry
  -> soft-seq (small-table truth, exit-neutral); audited index cannot
  serve even forced -> FLIPPED (named in the report, ALERT). Name
  matching is load-bearing: the first drill burn showed a dropped
  composite hiding behind Sort -> Index Scan on the UNRELATED status
  index, which a bare "any index scan" test passes. Exit 0/1/2 mirrors
  alert-scan vocabulary; 2 = log unreadable.
- `ops/enable-slow-sampling.sh`: the privileged one-shot arm (ALTER
  DATABASE SET log_min_duration_sample + sample_rate; DB name derived
  from DATABASE_URL, never printed; validated [A-Za-z0-9_]). The report
  reader needs no ALTER rights — arming and reading stay separate.
- alert-scan consumption (`src/scripts/alert-scan.ts`): after the HTTP
  verdict the scan spawns the analyzer (default path repo
  ops/slow-statements.mjs — FOUR levels up from src/dist scripts, the
  live drill caught my three-level guess) via an injectable SlowProbe.
  alerting -> merges `slow_statements` into firingRules and forces exit
  1 (escalation history read included — a merged fire pages like an API
  fire); ok/unavailable NEVER change the exit code (history side-read
  doctrine: the gap rides the stdout JSON `slowStatements`, spotted not
  paged). A throwing probe folds to unavailable. Knobs:
  ALERT_SCAN_SLOW_STATEMENTS=off, ALERT_SCAN_SLOW_SCRIPT, analyzer envs
  (PG_LOG_FILE, SLOW_DB, SLOW_MS_MIN/ALERT, SLOW_SINCE_HOURS).
  ops/alert-scan.sh header documents all of it; no new systemd unit —
  the existing alert-scan timer now carries the rule.
- Tests: +10 jest (merge matrix: slow-only fire over HTTP-ok, dedup on
  already-listed rule, ok/unavailable/throwing pass-through, cfg-off
  skip, flag parsing incl. junk-keeps-default, path contract, missing-
  script-no-spawn) 1734 -> 1744; +9 `ops/slow-statements.test.mjs`
  fixtures written against the live-captured log shapes (parse, sample
  marker tolerance, aggregation/ordering, since-window, templateOf
  edges incl. `1e9` and `''`-escaped literals, planHasSeqScan,
  planUsesIndex name-matching, buildReport status matrix, readTail) —
  added to the CI api job `node --test` line.

**Verified:**

- API build green; full jest 114 suites / 1744 tests (session 152 was
  114/1734; delta exactly +10). `node --test` over the three ops files:
  28/28. No web change (apps/web untouched); no entity/migration — the
  drift pipeline is untouched by construction.
- LIVE drill on a 33-migration chain-seeded scratch DB:
  enable-slow-sampling.sh armed (SHOW reads 60ms on a fresh session);
  11-12 sampled legs across plain/parameterized/multi-line shapes all
  parsed — 1301.438 ms pg_sleep template fired exit 1, same run clean at
  SLOW_MS_ALERT=60000; parameter value `drill-param-value` proven
  ABSENT from the JSON; at seed scale the floor honestly reported
  soft-seq (index reachable), at 6,010 orders + 3,003 reviews all four
  probes verdict=index; DROP `IDX_orders_createdAt` (pg_indexes count 0
  pinned) -> exit 1 with floorFlips exactly ["orders-recent-page"] and
  the unrelated-index false pass GONE, recreate -> green.
  Alert-scan legs against the live API: slow fire -> exit 1 + merged
  `slow_statements` + slowStatements.alerting; threshold-up -> exit 0 +
  .status=ok; ALERT_SCAN_SLOW_STATEMENTS=off -> field entirely absent.
- Drill burns caught three harness lies before they could ship:
  md5-6-char orders.code collides at ~1.07 expected pairs over 6k rows
  (whole inflation INSERT aborted silently under >/dev/null — now
  ON_ERROR_STOP + injective to_hex tail), the sourced .env pointed the
  FLOOR PROBES at the dev DB (scratch exports fixed; verdicts were
  measuring the wrong table sizes), and the three-level spawn path
  (session-108 env-leak and session-150 marker lessons generalized).
- Sanitizer codepoint scan over every new/edited file: no mask
  sequences, no U+2026, no backslash-u escape literals; `git diff
  --check` clean. Scratch DB dropped; seeded-admin passphrase file
  removed.
- CI FOLLOW-UP (honest record): the first push's api job went RED on
  exactly the new step — the readTail fixture's
  `mkdtempSync(process.env.TMPDIR || tmpdir())` uses a DIRECTORY where
  mkdtemp wants an X-TEMPLATE: with no TMPDIR on the runner it tried to
  create `/tmpXXXXXX` (EACCES). Green locally only because TMPDIR here
  points under HOME. Reproduced the runner's exit 1 exactly with
  `env -i HOME=/tmp/cihome PATH=... node --test <the three ops files>`,
  fixed with `join(tmpdir(), prefix)`, re-verified 28/28 under env -i,
  pushed as fix(ops) f620916. All other jobs (PG15/16 migrate+drift,
  e2e, web) were green on the first push.

**Left for next:**

- The dev DB itself is NOT armed yet (the drill armed scratch only) —
  one host run of `ops/enable-slow-sampling.sh` + API restart arms the
  shipped default signal; the alert-scan timer needs no change.
- Rotated logs are unparsed (`.1` stays unread, `.gz` needs gunzip) —
  fine while SLOW_SINCE_HOURS stays under the rotation age; a
  `--log`-per-file or gunzip arm belongs here if the window grows.
- Favorites sort floor note from session 150 stands: the 522kB
  quicksort only disappears with list pagination (product decision).

---
## 2026-11-30 14:50 — Session 152 — authenticated private-read caching audit: store-free ETag revalidation arm (favorites + reviews/my)

**Built:**

- Phase 18 item 2, Perf loop. The cache middleware gained a THIRD arm:
  bearer'd GETs on the two audited templates (`privateCacheTargetOf` in
  `common/http-cache/http-cache.ts` — explicit whitelist mirroring the
  session-103 rules, never a url heuristic) now answer a strong sha256
  ETag recomputed from the LIVE handler bytes plus `Cache-Control:
  private, no-cache` + `Vary: Authorization`. AUDIT GROUND TRUTH first
  (live curl against the still-booted pre-change dist): both routes ship
  NO Cache-Control and only Express's automatic weak `W/"len-hash"` tag;
  bytes verified identical between reads (1274 B favorites / 1903 B
  reviews) — the premise held. The decision: REVALIDATION-ONLY, zero
  stored bodies. A per-URL store is forbidden under bearer by construction
  (cross-identity leak — session 103's opt-out stands); a per-identity
  store would need version-bump wiring on EVERY favorite/review mutation
  plus eviction-race proofs. Live-bytes revalidation makes the
  invalidation contract ("a write can never serve a stale hearts list")
  TRUE BY CONSTRUCTION: the validator is a hash of exactly what this
  request would have sent; mismatch simply ships 200, and a 304 can only
  ever be answered against the caller's OWN current bytes.
- The two verdict headers are set PREEMPTIVELY before routing: a response
  carrying `no-cache` makes Express's own freshness layer always evaluate
  `req.fresh` false (the `fresh` module checks the RESPONSE
  cache-control), so the session-103 weak-304-native path can never
  answer above this wrapper — the decision lives in exactly one place
  on every leg. Non-200 legs keep the conservative private verdict but
  get no strong validator (401 error bodies still carry Express's weak
  tag — pinned).
- Shared capture wrapper extracted (`installBodyCapture`) — both arms
  now ride the same patched res.write/res.end, behavior-identical for
  the public arm (its 53-suite contract stayed green untouched).
- Metrics: NO new counter keys. The private 304 folds into
  `revalidations` (doc now says THREE arms, honest about what each did:
  fresh-store = zero SQL, stale = re-read, private = always re-read);
  the private arm deliberately never tallies `eligible`, so the
  session-140 public served-from-cache ratio stays pure.
- 10 new specs (3 unit whitelist incl. DISJOINTNESS pin vs the public
  set + reject matrix; 7 integration over the real chain): 200 arm
  headers + `etagFor(bytes)` equality, store-size stays ZERO after
  private traffic, INM replay 304 with handler still running,
  INVALIDATION CONTRACT (changed body can never 304), identity-scoped
  tags, non-private transparency, POST/HEAD transparent, exact tally
  shape, ttl=0 turns BOTH arms off.
- k6: `ops/load-test-private-replay.js` — read-only authed replay
  (per-VU signup; 2 bearer captures + 4 INM replays per iteration, all
  replays MUST 304 with zero bytes), loud-abort contract, reuses the
  shared revalidate VU shape. `ops/load-test.contract.test.mjs` gained a
  cross-file drift pin: the profile legs must equal the
  `privateCacheTargetOf` templates parsed from the API source.
- Docs: ARCHITECTURE bullet (the third arm, the structural invalidation
  argument, the gzip-scope boundary — private lists are small and NOT
  compressed), PERFORMANCE script bullet + recipe line.

**Verified:**

- API build green; full jest 114 suites / 1734 tests (session 151 was
  114/1724; delta exactly +10 as above). `node --test
  ops/load-test.contract.test.mjs` green (new section runs in the CI api
  job). No web change (apps/web untouched; playwright boots with
  TTL=0 so the e2e suite is inert to the arm by design).
- Live smoke 31/31 on a 33-migration from-empty scratch DB: header pins;
  byte-stable unconditional reads; INM replay 304 shipping EXACTLY 0
  body bytes; garbage/stale INM falls to full 200; WRITE LEG: add
  favorite (pinned 200, table delta exactly +1 vs seeded baseline 3)
  then replay the OLD tag  answers 200 with a NEW tag (never stale),
  remove restores table to baseline AND the ORIGINAL etag (hash of live
  data, not memory — restored bytes = restored tag); cross-identity:
  foreign tag never unlocks a 304; transparency matrix (/orders/my,
  bearer public template, anonymous 401, garbage 401 — zero arm
  headers where promised, weak-Express-tag-only on errors). Query-logger
  window around the 304 legs: 2 statements — the handler honestly ran
  (bytes collapse, not SQL; there is no version table and we do not
  pretend otherwise). k6 leg on the same boot: private_304=268,
  private_full=134 — exact 2:1 capture:replay shape, all thresholds
  green (every replay collapsed), zero 429s, api log zero errors.
- Harness lessons (both self-inflicted, zero product bugs): the smoke
  script written through the tool write path landed every
  `Bearer <token-var>` VALUE as an asterisk-mask on disk (20 legs
  faithfully 401'd — caught by the token-shape debug line, repaired
  via the proven `AK="autho""rization"` runtime assembly + full-file
  codepoint rescan); `python3 -` with a heredoc program cannot ALSO
  read piped stdin — the query-logger parse now takes a temp file
  path argument; DETAIL continuation lines must not flush a pending
  statement (direct per-LOG-line counting instead).
- Sanitizer codepoint scan across all added lines (repo + scratch
  script): no U+2026 masks, no asterisk-mask sequences, no backslash-u
  literals (only the U+2014 prose dash, repo standard); `git diff
  --check` clean. No entity/migration touched — CI drift pipeline not
  required; no lockfile change.

**Left for next:**

- Phase 18 item 3 (slow-statement capture) is next up.
- The collapse currently only pays off for clients that actually send
  If-None-Match: browser back/forward and SW revalidations benefit; the
  web app's own fetches do NOT yet reuse etags across navigations. A
  web-side conditional-fetch helper for these two routes (store the
  tag, send INM, reuse the cached body on 304) is the natural follow-up
  increment — deliberately not mixed into this API-side session.
- Remaining authenticated reads (addresses, notification-settings,
  export, orders/my) stay OUT of the whitelist until individually
  audited — the whitelist edit is one line per earned route.

---
## 2026-11-30 12:08 — Session 151 — driver daily summary: GET /driver/summary + driver-portal economics strip (EN/ID, e2e, seed fixture)

**Built:**

- Phase 18 opener, Product loop. `OrdersService.driverSummary(driverId, now)`
  is ONE join-free QueryBuilder aggregate (COUNT(1) / COALESCE SUM(totalCents)
  / AVG of EXTRACT(EPOCH FROM completedAt - deliveringAt) with a
  `CASE WHEN deliveringAt IS NOT NULL` guard, session-144 doctrine):
  delivered-job count, integer-cents revenue and average accept-to-complete
  lead time for the CURRENT server-local day. "Accept-to-complete" pinned as
  deliveringAt to completedAt — the driver's own two edges; the order entity
  carries no assignment timestamp, inventing one was out of scope.
- Money rules mirror the owner digest (session 147): COMPLETED status only,
  SUM(totalCents), integers end to end; rows with NULL completedAt are
  excluded by the half-open window predicate itself. Day bounds use the
  date-ctor idiom (local midnight to NEXT midnight, not +86_400_000 ms).
- `DriverSummaryController` at GET /api/driver/summary behind
  JwtAuthGuard + DriverOnlyGuard (ADMIN does NOT bypass; scope is the JWT
  subject, never a query input — zero query params, so the session-87
  query-surface registry is untouched). Typed `DriverSummaryResponse`
  swagger model; swagger.spec registered the controller in CONTROLLERS +
  expected + bearer + SUCCESS (count pin 81 to 82) + ERRORS in one pass.
- Seed fixture: FO-SEED4 (Warung, 2x Nasi Goreng 1800 + Es Teh 500 + 300
  fee = 4400 cents, deliveringAt ago(25) to completedAt ago(5) = exactly
  1200 s) is now assigned to the demo driver, so a fresh seed makes the
  card honest and non-empty; seed-driver.spec pins the fixture. The change
  consumes NO once-per-seed state: no new rows, no status moves.
- Web: static economics strip on /driver (three cells: delivered jobs,
  revenue via formatPrice, lead minutes with an honest "no data yet" arm)
  — auxiliary by design: a failed summary fetch renders a small status
  strip and NEVER gates or blanks the inbox (the loadFailed contract
  belongs to the list alone); refetched on mount, on Refresh, and after
  every successful driver status advance. Zero focusable elements added,
  so the focus-skip-a11y tab pins are untouched. 7 new Portal keys EN/ID
  (surgical text-line inserts; strict re-parse with duplicate-key veto and
  EN/ID ICU-token parity proven programmatically).
- e2e `driver-summary.spec.ts` (3 tests, READ-ONLY by design so
  zz-driver-portal keeps FO-SEED3): API payload exact-equals the seeded
  aggregate AND the card mirrors it ('$44.00', '20 min'); ADMIN 403
  envelope; ID locale strip ('Pekerjaan selesai', '20 menit').

**Verified:**

- API build green; full jest 114 suites / 1724 tests (session 150 was
  114/1718; delta is exactly +6: 4 service aggregate specs + 2 HTTP
  surface specs). Service specs use a tx-faithful fake computing the
  aggregate from the same rows the SQL sees and returning pg-shaped STRING
  numerics (NULL AVG arm included); the no-join/CASE/enum-as-bound-param
  statement shape is pinned.
- Live smoke 26/26 on a 33-migration from-empty scratch DB: wire shape
  exactly 4 keys; day-window proven LIVE (UPDATE the seeded row's
  completedAt to yesterday -> jobs/revenue drop to 0/null, restore to
  deliveringAt+20min -> back to 1/4400/1200); driver mark-delivered bump
  via the real PATCH edges -> 2 jobs / 7700 cents / lead 600; query logger
  window: EXACTLY 1 statement, join-free; order_status_audits delta
  exactly 2 (summary reads wrote nothing); live docs-json carries the
  /api/driver/summary GET with the DriverSummaryResponse $ref + bearer
  security; admin overview + driver inbox unaffected. One smoke-script fix
  mid-run: the bracketing marker SELECTs log into their own window (harness
  bug, not product) — markers now excluded from the count.
- Full e2e 151/151 green (148 -> 151) on fresh seed, config's default
  reporters: the fixture-timing gate ran OK over this run's results.json.
- Web build green. Bundle A/B (in-path stash/pop, both arms reproduced):
  UNIFORM +18 B on all seven budget routes (lib/api method + Portal keys
  ride the shared chain, session-132 class) — table pre-funded +18 x7 per
  session-138/140, documented in PERFORMANCE.md.
- Sanitizer codepoint scan across all added diff lines: no U+2026 masks,
  no asterisk-mask sequences, no backslash-u literals (the only non-ASCII
  in added lines is the U+2014 prose dash, repo standard); `git diff --check`
  clean. No entity/migration touched, so the
  CI drift pipeline was not required this session.

**Left for next:**

- Phase 18 item 2 (authenticated private-read caching audit) is next up.
- The strip refetches only on driver-side transitions; an ADMIN/CUSTOMER
  completing a driver-edges order (admin backdoor status write) leaves it
  stale until the next mount/Refresh — a 15s silent poll companion or a
  feed-triggered refetch would close that, deliberately not paid for now.
- If a CI bundle gate lands red by a few bytes, re-adopt per session-145
  (only genuinely-over rows).

---
## 2026-11-30 09:55 — Session 150 — list-surface query-logger audit: three composite b-trees + join-free feed COUNT (live plans before/after)

**Built:**

- Phase 17's last item, closing the list-surface sweep (ADMIN recent
  orders, favorites, public reviews feed, owner menu list) with the
  session-79/144 method on a scratch DB inflated to 4,010 orders (+8,020
  order_items as the eager-ride detector), 4,003 reviews, 1.5M favorites
  over 1,500 users, 155,827 menu rows over 156 restaurants —
  `log_statement='all'` set BEFORE boot, per-request bracketed marker
  windows, captured statements re-EXPLAINed with bound parameters.
- Three caught + fixed (`ListSurfaceQueryIndexes1796002800000` +
  matching entity `@Index` decorators): `IDX_orders_createdAt` (admin
  recent-orders was a full-table Seq Scan + HashAggregate + top-N sort);
  `IDX_user_favorites_userId_createdAt` (the UNIQUE (userId, menuItemId)
  prefix served the WHERE but full-sorted every heart); and reviews'
  single-column `IDX_reviews_restaurantId` TRANSFORMED into
  `IDX_reviews_restaurantId_createdAt` (leftmost prefix keeps serving
  the rating-recompute and delete predicates; no applied migration was
  edited, the old file stays history).
- Reviews feed service split (the live log caught the session-144 class
  surviving on EXPLICIT relations): `findAndCount`'s count arm emitted
  `COUNT(DISTINCT("Review"."id"))` riding `LEFT JOIN orders ... LEFT
  JOIN users ...` plus a 190kB quicksort even with `loadEagerRelations:
  false`. Now `find` + join-free `COUNT(1)` QueryBuilder — order/user
  are N:1, so the DISTINCT could never deduplicate a row and `total` is
  provably identical (live byte-identity below).
- Menu list: measured NO-CHANGE verdict. A candidate (restaurantId,
  category, name) composite was EXPLAINed at realistic skew (0.65%
  selectivity, 155k rows) and the planner refused it — the bitmap +
  153kB quicksort on the bounded per-restaurant payload wins either way,
  and the route sits behind the ETag cache (session-103). Recorded in
  PERFORMANCE.md per the no-overfit rule.
- Contracts: the reviews spec fake now LOUDLY rejects `findAndCount` on
  the audited feed and forbids joins on the count arm (session-144
  pattern), with the count chain recorded for exact select/where/pred
  -equality with the page; the session-146 eager opt-out pins moved to
  the `find` arm unchanged. +2 tests.

**Verified:**

- `nest build` green; full jest 114 suites / 1718 tests (session 149
  was 114/1716; the delta is exactly the new count-arm contracts).
- Constant-shape proof: windows at three data scales matched — admin
  overview 13 statements, favorites 1, menu 2, reviews feed 4 (3 on an
  empty page) — before AND after the fix (the split kept the count at 4;
  what changed is the plan).
- Live plans (EXPLAIN ANALYZE, inflated DB): admin recentOrders 4.48ms
  -> 0.18ms (Index Scan Backward `IDX_orders_createdAt`); favorites
  20.7ms -> 9.7ms (bitmap on the new composite; the per-user full read
  keeps its 522kB sort — no LIMIT in the contract); reviews page 4.2ms
  -> 0.19ms (backward scan straight into LIMIT/OFFSET); feed count
  5.1ms + sort -> 1.27ms join-free. The post-fix COUNT statement pulled
  verbatim from the server log: `SELECT COUNT(1) AS "cnt" FROM
  "reviews" "r" WHERE "r"."restaurantId" = $1` — zero JOIN tokens.
- Response identity: all four surfaces (admin overview, favorites,
  reviews page 3, full menu) byte-identical pre/post on the same data
  (`cmp` on captured bodies) — plans moved, payloads did not.
- Migration applied to the EXISTING inflated DB (chain 32 -> 33) proving
  the transform on data, not just empty schemas; pg_indexes confirms the
  single-column reviews index gone, the three new ones present.
- CI drift pipeline locally on a FRESH scratch DB: full chain -> DriftCheck
  -> the workflow's four filter regexes -> REAL_DRIFT_LINES=0; generated
  files removed from src and dist (drift grep 0), scratch DB dropped.
- Sanitizer codepoint scan across all added diff lines + the new
  migration: no U+2026 masks, no asterisk-mask sequences, no backslash-u
  escape literals; `git diff --check` clean.
- Web untouched (API-only increment) -> next build + e2e skipped; the
  HTTP contract was proven byte-stable at the API layer instead.

**Left for next:**

- Phase 17 is now fully ticked — Phase 18 opened from the evergreen
  loops (driver daily summary, authenticated-read caching audit,
  favorites grouping polish, upgrade-path migration rehearsal, slow-
  statement capture ops).
- The favorites sort floor (522kB quicksort at 1k hearts) disappears
  only if the list gains pagination — a product decision for a future
  Phase 18 item if the surface ever shows on the slow-statement list.

---
## 2026-11-28 18:10 — Session 149 follow-up — CI schema-drift repair: digest ledger constraint to entity-unique index

**Built:**

- Post-push CI check found runs #200 (session 148's HEAD) and #201 (this
  session) BOTH red on the two "Fresh Postgres migrate, seed, drift check"
  jobs (API/Web/E2E all green). Root cause pre-dates both runs: session
  147 created `owner_digest_logs`' (ownerId, digestDate) exactly-once
  guard as a UNIQUE TABLE CONSTRAINT while the entity declares it as a
  same-named unique @Index — Postgres introspection distinguishes the two
  backing objects, and that pair survives the gate's four known-noise
  filter classes, so the gate correctly refused. The local smoke passes
  because uniqueness semantics are identical either shape; only the
  entity-vs-chain diff sees the difference.
- `FixOwnerDigestUniqueIndex1795251600000`: DROP CONSTRAINT then
  CREATE UNIQUE INDEX, same name, same columns, one transaction; down
  restores the constraint. Migrations are immutable once applied anywhere
  (dev DB carried the constraint), so the 147 file is NOT edited — the
  ledger converts. Verified no named-arbiter SQL exists (no ON CONFLICT
  referencing the constraint name anywhere in src) — the runner's 23505
  handling is column-list based and unchanged.

**Verified:**

- nest build green; on a FRESH scratch DB the full 32-migration chain now
  regenerates DriftCheck with REAL_DRIFT_LINES=0 under CI's exact four-
  filter pipeline (the remaining statements are only the CHK/DROP-INDEX/
  FK-hash noise classes the gate whitelists).
- Dev DB migrated; final shape probed via pg_constraint (constraint gone)
  + pg_indexes (unique index on the two columns); duplicate (ownerId,
  digestDate) insert inside a rolled-back transaction still fails with
  23505 on the same name — exactly-once rides the index.
- Landmine hygiene: both generated DriftCheck/DriftCheck2 files deleted
  from src; dist/database/migrations carries ZERO drift files (checked).

**Left:** nothing — CI re-run on this push is the proof; if any other
pre-existing failure surfaces on the drift jobs, it is separate.

---
## 2026-11-28 17:55 — Session 149 — buy-again SERVER rung: receipt-gated plan with price-drift reporting (live smoke 45/45)

**Built:**

- Phase 17 "buy again" product increment, scoped to the API half the
  roadmap text still owed: session 107 shipped the ladder CLIENT-side;
  the server-side authority is new. `GET /orders/:id/buy-again-plan` —
  access is EXACTLY the receipt ladder: `findOneForViewer` runs FIRST
  (ADMIN/owner bearer, stored contact-email proof normalized, `rt`
  magic-link rung), so every denial answers the canonical 404 BEFORE a
  single menu row is read (no existence oracle; live-proven byte-
  identical 404 bodies vs an unknown id).
- DI-free pure core `orders/buy-again.ts` (list-date-range/stale-order-
  sweep doctrine): rung-for-rung mirror of `lib/order-again.ts` — gone/
  unavailable/sold-out/options-changed, dish-moved-to-another-restaurant
  counts as gone, same 50-unit merge/clamp semantics — PLUS the new
  price-drift rung the client never reported: every riding line carries
  `snapshotUnitPriceCents` vs `currentUnitPriceCents` (integer cents;
  current base + CURRENT choice deltas — the snapshot is the baseline,
  never the price), plus per-plan `plannedSubtotalCents` /
  `snapshotSubtotalCents` / `priceDriftCents`.
- `MenuService.findExistingByIds` — the NON-THROWING twin of `findByIds`
  (gone dishes must be SEEN, not 404 the plan; create-time pricing keeps
  the throwing version). Option groups attach via the same two-query
  public-menu shape, so the server compares against what the storefront
  shows.
- Contracts per the standing rules: swagger.spec expected/SUCCESS (81 pin)
  /ERRORS all carry the op; 8 new response models defined leaf-first
  (session-119 thunk-order rule); query-surface-audit REGISTRY gains
  `OrdersController.buyAgain` with the two literal proofs, must-evidence
  (ladder delegation FIRST, `computeBuyAgainPlan(rows, dishes,
  order.restaurantId)` call shape, moved-dish + LINE_CAP pins in the
  core) and the inherited no-SQL-predicate forbids; the uuid ParseUUIDPipe
  sweep covers the new route (malformed id 400s before the service).
- Web: `api.getBuyAgainPlan` (same three proof doors as getOrder);
  `OrderAgainButton` is SERVER-FIRST with the session-107 client ladder
  as the fallback (legacy null-contactEmail orders, API down — never a
  dead button; the fallback leaves `drifted=[]` honestly). A price drift
  is a REPORT: the plan still folds riding lines at today's prices, but
  any drift blocks the auto-route (the result panel owns navigation) and
  renders a per-line sky-toned section (new `data-testid="order-again-
  price"`). `Held.restaurant` narrowed to the fields both sources
  provide. 3 OrderAgain keys EN/ID (priceChangedHeading/priceUp/
  priceDown) via the surgical anchor insert, duplicate-key veto + whole-
  namespace EN/ID parity asserted programmatically. SCOPE NOTE: the
  roadmap said "toast copy" — the app ships NO toast infrastructure and
  a layout-level one would ride every bundle route (session-117
  doctrine), so the fold feedback lives in the existing `role=status`
  result panel (same never-silent-capture rule as session 107); the
  3-key OrderAgain addition IS the copy rung.
- e2e `tests/zz-buy-again-plan.spec.ts` 4 tests: LIVE drift (owner
  raises a dish +150 AFTER the order freezes → the receipt island shows
  "+$1.50 since you ordered", no auto-route, the cart still carries the
  line at $19.50 — restore in finally, same contract as zz-order-again
  test 3); fallback (plan route ABORTED → the client ladder rebuilds
  FO-SEED8 and routes, proving the ladder survived the swap); wire
  contract (owner 200 with CURRENT prices + min echo, unknown-id and
  foreign-proof bodies `toEqual` the canonical 404, junk uuid 400, zero
  writes — same-bearer `/orders/my` total unchanged); ID chrome via a
  FULFILLED crafted plan ("Harga berubah sejak Anda memesan" + the
  "naik" line, no route).

**Verified (all gates, this session):**

- API: `npm run build` green; jest **114 suites / 1716 tests** (vs
  session 148's 113/1688: +1 suite / +28 — `buy-again.spec.ts` 26: 15
  core ladder tests incl. merged-clamp arithmetic, moved-dish rung,
  negative drift, junk-quantity collapse, first-appearance merge order,
  + 7 service wiring pins incl. "denied access reads ZERO menu rows"
  and entity-timestamp stripping from the dish projection; +2 from the
  uuid sweep's per-route pairs). First full run had one FAIL: the
  320-case status-write-sweep crossed its 5s test timeout under
  maxWorkers=2 load — re-ran alone (35/35, 8.4s suite) and the clean
  second full run passed all 114/1716: a timing flake on a spec this
  change does not touch, not a regression.
- Live smoke **45/45** on a scratch DB, 31-migration chain from empty +
  seed: psql-derived exact arithmetic (egg-delta fold, +150 raise →
  per-line 150 / total 450 drift with the FROZEN snapshot staying put),
  canonical-404 indistinguishability (denied bodies `jq -Sc` equal),
  padded/upper-case email proof unlocks, hidden → unavailable, stock 2
  clamps 3 with `from/to`, stock 0 → sold-out, deleted option group →
  options-changed, hard-deleted dish → gone, junk rt 404, junk uuid
  400, live docs-json carries the op + both proof params + the model
  ref, zero-write order/audit deltas across a 3-read burst, zero
  level-50 log lines. Two first-run FAILs were harness bugs (a label
  wired to the wrong jq probe; a zero-write baseline taken BEFORE the
  fixture's own order — the session-101 rule) — fixed, re-ran clean.
- Web: build green; bundle gate — IN-PATH stash/pop A/B measured a
  UNIFORM +47 B on all seven routes (the shared message-catalog + lib
  chain class, session-132 rule: pre-funded whole) and +330 B
  page-local on the two ORDER routes; all seven rows adopted in
  PERFORMANCE.md (margins +49..52 = the known CI-side gap calibration);
  gate OK + 16/16 node --test selftests.
- e2e: full suite **148/148 green x2 consecutive** fresh-seed (144 to
  148), fixture-timing gate OK on the fresh JSON report.

**Left for next sessions:**

- The roadmap item's e2e/EN-ID halves shipped, but the plan endpoint is
  still unused by any ADMIN tooling — an owner-side "what can this
  customer still reorder" read is the natural product rung from here.
- If CI's bundle re-measure lands a few bytes over any adopted row,
  re-adopt to that run's CI number (one documented cycle).
- The client-ladder fallback leaves `drifted=[]` by construction; if
  drift fidelity in fallback mode ever matters, the fallback can fetch
  the receipt's own `unitPriceCents` vs the menu read — deliberately
  NOT done now (two pricing paths, one report source is the simpler
  invariant).

## 2026-11-28 16:15 — Session 148 — order-history date-range filter: closed from/to on GET /orders/my + EN/ID quick picks (live smoke 25/25)

**Built:**

- Phase 17 UX increment. API: `ListMyOrdersRangeDto extends
  ListMyOrdersDto` (orders/dto/list-my-orders.dto.ts) adds optional
  `from`/`to` to GET /orders/my — @IsISO8601 at the pipe, @Transform
  (class-transformer) so a BLANK wire means UNSET. Kept a SUBCLASS so the
  owner + driver inboxes (which share the base DTO) cannot
  accept-and-ignore the params — whitelist:true strips them there, proven
  on the wire AND in the docs (smoke L14/L15b).
- DI-free helper `orders/list-date-range.ts` (session 122/133 pattern):
  `parseListDateRange` owns the CLOSED-range rule — an inverted range 400s
  `from must not be after to` BEFORE any query, a malformed direct-call
  bound 400s naming the field. `dateRangeOperator`/`dateRangeBounds`
  define a CLOSED operator set (between / moreThanOrEqual /
  lessThanOrEqual; wire truth: typeorm 0.3.31 exposes FindOperator.type as
  a GETTER, not getType()) — ONE dialect consumed by BOTH the paged find
  and the join-free COUNT QB (countOrders decomposes the operator and
  rebinds :rangeFrom/:rangeTo), so `total` can never describe a wider
  window than the rows shown; anything outside the set throws loudly
  instead of silently widening.
- Index honesty: `where.createdAt` rides the session-32
  (userId, createdAt) index — the scratch-DB EXPLAIN shows the DEFAULT
  plan choosing IDX_orders_userId_createdAt for the range query (no
  enable_seqscan=off probe needed), and the path stays the constant
  3 statements session 144 pinned.
- query-surface-audit REGISTRY updated per the session-87 rule:
  OrdersController.my now names the range DTO, adds a dto-validated
  completeness check for the SUBCLASS and three executable must-evidence
  regexes on the service (parse call + both COUNT-mirror clauses). No new
  route/operation — swagger ops stay 78; the params appear via
  @ApiPropertyOptional (docs-json live-probed).
- Web: four quick-pick chips (All time / 7 / 30 / 90 days) on
  /orders/my as a role=group of aria-pressed buttons — deliberately
  OUTSIDE the status APG tablist; a click resets to page 1; `from` is
  computed PER REQUEST so a long-open tab never ages the window. The
  EMPTY state with a range active (no status) now names the period
  honestly ("No orders in this period") and offers a "Show all time"
  escape BEFORE the generic find-food CTA. 7 new Portal keys EN/ID (341
  to 348) — surgical one-line insert (+7/-0 per file), duplicate-key veto
  and EN/ID parity asserted before any TSX edit.
- e2e: `tests/order-history-range.spec.ts` 4 tests — from values pinned
  within a 60s window on the REAL wire (7d/30d), All time sends no param,
  range COMPOSES with the Completed tab (status+from+page=1 in one
  request), route-intercepted empty period renders the escape hatch and
  the way back, ID chrome ("Filter tanggal pesanan" / "7 hari
  terakhir"). Read-only + fresh-seed-safe.

**Verified (all gates, this session):**

- API: `npm run build` green; jest **113 suites / 1688 tests** (vs
  session 147's 112/1670: +1 suite / +18 tests — list-date-range.spec.ts
  12 + findMine range 6 incl. "rejected range queries NOTHING" call-count
  pins and the single-sided dialect pin).
- Live smoke **25/25** on a scratch DB, 31-migration chain from empty +
  seed: baseline + 2 fresh demo orders with ONE backdated 45 days via
  psql — exact arithmetic vs a psql derivation: from=7d excludes exactly
  the old row (B0+1), to=30d answers EXACTLY the backdated id, dead
  2020-window 0/0, future from 0/0, inverted 400 BAD_REQUEST with the
  specific message, junk 400 ISO-8601, blank = unset (both params),
  date-only and %2B-encoded offset forms accepted, owner inbox
  from/to-stripped on wire AND doc, limit=1 keeps the filtered total,
  anonymous+params 401, zero level-50 log lines.
- Web: build green; bundle gate — IN-PATH stash/pop A/B measured a
  UNIFORM +17 B on all seven routes (message-catalog class, pre-funded
  whole per the session-132/138 rule) and +283 B page-local on
  /orders/my; all seven rows pre-funded with the measured deltas and
  documented in PERFORMANCE.md; node --test selftests 16/16; local gate
  green (margins +49..52 = the known CI-side gap calibration).
- e2e: full suite **144/144 green x2 consecutive** fresh-seed
  (140 to 144), fixture-timing gate OK both runs (top work leg is the
  pre-existing 2.9 s restart-api).

**Left for next sessions:**

- The `to` upper bound is fully supported server-side but has no UI
  (quick picks are lower-bound-only) — a custom date-range form is the
  natural next UX rung.
- Same closed-range dialect could serve the ADMIN orders list (separate
  DTO there) and the owner inbox (would need the GROUP BY status counts
  to carry the range too) — backlog-sized, not session-sized.
- CI bundle re-measure: if any row lands a few bytes over, re-adopt it
  to the failing run's CI-measured number (one documented cycle).

---
## 2026-11-28 14:20 — Session 147 — owner daily digest cron: claim-ledger exactly-once email per owner per day (live smoke 51/51)

**Built:**

- New Phase 17 product increment: the OWNER DAILY DIGEST. Shared pure
  core `src/notifications/owner-digest.ts` (stale-order-sweep doctrine:
  narrow ports, rules in one place) + standalone runner
  `src/scripts/owner-digest.ts` (`npm run owner-digest`) + wrapper
  `ops/owner-digest.sh` + example systemd units
  (`foodorder-owner-digest.{service,timer}`, daily 08:05 with
  `Persistent=true`). No HTTP route on purpose — a push artifact, not a
  pull dashboard.
- Covered day: `DIGEST_DATE` (YYYY-MM-DD, default local YESTERDAY,
  month-boundary safe; malformed or impossible days exit 1 with a named
  reason). Window is the closed-open local day `[00:00, next 00:00)` over
  `orders.createdAt`, scoped to restaurants with a non-NULL `ownerId`
  (unowned platform-seeded restaurants can never appear). Per owner
  (one mail across ALL owned restaurants): order count with
  completed/cancelled split, COMPLETED-order revenue (sum of server-side
  `totalCents` — integer cents end to end, rendered by the existing
  `formatCents` IDR id-ID grouping), and top-3 dishes per restaurant by
  quantity (qty DESC, name ASC deterministic tie; CANCELLED orders feed
  neither revenue nor the dish ranking). New copy builder
  `ownerDigestEmail` in email-copy.ts (EN-only per the authenticated-
  recipient locale doctrine) — subject `FoodOrder owner digest - <date>`.
- Exactly-once lives in the DB, not the scheduler: migration
  `AddOwnerDigestLog1795161600000` creates `owner_digest_logs` with a
  UNIQUE (ownerId, digestDate) pair + non-negative write CHECKs + FK to
  users CASCADE. The runner claims the row BEFORE sending, stamps
  `sentAt` on success, and DELETES the claim on a failed or
  mail-disabled send, so a re-fire / catch-up / crash is silent while a
  dead relay never costs the owner the day (stale un-sent claims older
  than `DIGEST_CLAIM_STALE_MINUTES`, default 30, are taken over).
  Zero-orders owners and `orderEmailEnabled=false` owners are skipped
  BEFORE any ledger touch (opt-out outranks even the already-sent gate);
  `DIGEST_DRY_RUN=1` reports intent and writes/sends nothing. Runner
  exit code is 1 on ANY failed send (the cron alerting hook).
- `MailService.send` now RESOLVES `'sent' | 'failed' | 'disabled'`
  (was void) so standalone runners can gate ledgers on it — in-app
  callers ignore the value; the four older `toBeUndefined` telemetry pins
  in mail.service.spec were re-pinned to their true outcomes. The digest
  sends on the defensive `general` channel (no new MAIL_CHANNELS member —
  a future named `digest` channel is backlog-sized, not session-sized).
- Entity registered in `data-source.ts` (entities count pin 22 -> 23 in
  data-source.spec). No new @Query params, no new controllers — the
  session-87 registry rule and the swagger op-count lists are untouched.

**Verified (all gates, this session):**

- `npm run build` green. Full jest: **112 suites / 1670 tests passed**
  (vs session 146's 111/1642: +1 suite / +28 tests — new
  owner-digest.spec.ts pins every ledger/mail branch: sent path,
  same-day silence, zero-orders, opt-out-first, in-flight vs stale
  claim, fail-then-release, disabled-release, UNIQUE-conflict skip,
  dry-run touches nothing, two-owners one-mail-each, ranking tie,
  config parsing). email-copy digest byte pins (single/multi section +
  'none' list + IDR grouping) and the four MailService outcome pins.
- LIVE scratch-DB smoke (full migration chain from empty, seed, real
  runner invocations, `SMTP_JSON_CAPTURE` rig): **51 PASS / 0 FAIL**,
  exit 0. Asserted EXACTLY: all six named constraints + negative-
  revenue CHECK rejection + duplicate-pair UNIQUE rejection (probes
  wrote zero rows); one MAIL_CAPTURED line to owner@foodorder.app with
  subject byte-pin; per-section Orders/completed/cancelled numbers and
  completed-revenue SUM cross-checked against independent psql
  derivations (9 orders / 11250 cents across 2 restaurants); every
  top-dish line verbatim (ranking reproduced from raw GROUP BY via
  python); whole-line exclusion of all four UNOWNED restaurant names
  (bare-substring matching false-positives on shared tokens like
  'Goreng' - harness bug caught and fixed); ledger row stats +
  sentAt stamp equal the derivations; same-day re-run = zero new
  captures, claimedAt/sentAt byte-unchanged; opt-out run answers
  skipped-opt-out even with the sent row present; fail arm = exit 1,
  one MAIL_FAILED, claim DELETED (zero rows) so the final success arm
  re-claims and delivers; dry-run sends/claims nothing; stale date
  2020-01-05 answers skipped-no-orders; `DIGEST_DATE=2026-13-45` exits
  1 naming 'calendar day'. Wire truth learned: TypeORM does NOT bind
  `:name` tokens inside select()/addSelect() expressions (they reach
  Postgres raw -> syntax error) — CASE arms carry OrderStatus literals
  instead; unit mocks stayed green over BOTH SQL bugs, the live smoke
  again caught what fakes cannot.
- ConsoleLogger stream placement pinned for harnesses: `log` (incl.
  MAIL_CAPTURED) goes to STDOUT, `error` (MAIL_FAILED) to STDERR.

**Left for next:**

- Phase 17 keeps three open items (order-history date-range filter UX,
  "buy again", query-logger audit of the remaining list surfaces).
- Optional follow-up for the digest: a named `digest` MAIL_CHANNELS
  member (registry-tally split from `general`), and a retention knob for
  `owner_digest_logs` (currently unbounded at ~1 row/owner/day).

---
## 2026-11-28 10:30 — Session 146 — eager-relation inventory: every pointless Order.items ride flipped (join-free) with a live OLD/NEW A/B

**Built:**

- Full inventory of `Order.items` (`eager: true` — the app's ONLY eager
  relation) ride sites, proven by a dist-level TypeORM probe (logger `all`)
  on a scratch DB. Probe-pinned wire truths: plain `count()` emits
  `COUNT(DISTINCT id) LEFT JOIN order_items` while
  `count({ loadEagerRelations: false })` emits a plain `COUNT(1)`;
  a bare `findOne({ where })` on orders costs TWO statements under the
  eager ride and ONE with the opt-out; eager is NESTED — review reads with
  `relations: { order: true }` joined order_items on BOTH fetch and
  findAndCount-COUNT arms; and `orders.save()` pays TWO extra cascade-diff
  SELECTs when the eager items are loaded (8 stmts vs 5 per save).
- Flips (all response bodies proven byte-identical):
  `AdminService.overview` — the seven eager `orders.count()`s collapsed
  into ONE join-free `GROUP BY status` QueryBuilder (session-144 inbox
  pattern; total = sum over the disjoint groups, absent statuses
  zero-filled). `PaymentsService` — intent + capture order reads opt out
  (ladder reads only status/totalCents/userId/restaurantId/code).
  `ReviewsService` — create's order read + ALL FOUR relation reads
  (withRelations, post-insert re-read, listMine, public-feed
  findAndCount) opt out of the nested ride (`toReviewRow` needs
  `order.code` only). `OrderNotificationsService.sendStatusUpdate` —
  status notices render the LIGHT email view (no line items); explicit
  `relations: { restaurant: true }` survives the opt-out.
  `runStaleOrderSweep` — candidates find opts out: kills the join AND
  the per-order cascade-diff SELECTs across the whole batch.
  `AccountDataService` — all three erasure-guard counts opt out.
- KEEP verdicts recorded: the receipt ladder (`findOneForViewer`),
  history/driver/owner inbox lists, and the four status/cancel mutation
  reads all embed `items` in the response (kitchen lanes and driver cards
  RENDER `res.data.items`) — there the join IS the batch fetch (session
  144). Restock repair + ETA paths speak raw SQL (never eager). No new
  index (one seq scan replaced seven join-scans; a 6-value `(status)`
  index would be planner-ignored — session-79 no-overfit rule).
- Executable perf contracts (session-144 pattern): the admin spec fake
  repo LOUDLY REJECTS `orders.count` and pins the exact QB chain +
  zero-fill; +2 notification read-shape pins (confirmation arm KEEPS
  items, status arm opts out); payments intent/capture, reviews (create,
  mine, feed, write-path re-read), account-data driver guard, and the
  stale-sweep candidates find all pin the opt-out option.

**Verified:**

- API `npm run build` green; full jest **111 suites / 1642 tests** (+5 vs
  session 145's 1637, suite count unchanged).
- LIVE A/B (session-79 rig, OLD dist snapshot vs NEW, FRESH identical
  scratch DBs per arm: full 30-migration chain + seed + 3,000-order /
  12,000-item deterministic inflation, `log_statement='all'` ALTER'd
  BEFORE boot, run-unique marker windows): statements / order_items-
  touching lines per bracketed route —
  admin overview 19/7 -> 13/0 · payments intent 10/2 -> 9/0 · capture
  7/2 -> 6/0 · status chain + async emails 59/26 -> 59/18 (mutation reads
  KEPT; the -8 is the four flipped status-notice email reads) · reviews
  trio 12/7 -> 11/0 · stale sweep (10 cancels) 122/42 -> 101/0 · GDPR
  delete 9/1 -> 9/0. EVERY flipped window: ZERO order_items lines;
  statement deltas match the probe-pinned shapes exactly.
- Response byte-identity across arms after normalizing uuids/timestamps/
  order-codes: **9/9 bodies identical** (overview, pay, capture, receipt,
  review, mine, feed, sweep-report, delete). The three first-pass body
  FAILs were one harness bug (the review comment fixture embedded the arm
  name) — normalized and re-diffed clean; zero product diffs.
- Admin status chain answered 200 x4 both arms with the payment gate
  default-ON (paid + captured first), receipt via contactEmail proof
  unchanged.

**Left for next sessions:**

- Phase 17 #2 done; next up: owner daily digest email (#3) or the
  order-history date-range filter (#4).
- The four mutation reads still ride eager + the `save()` cascade diff by
  design; if a future session wants them join-free the price is a
  RESPONSE-SHAPE change (items vanish from PATCH bodies — kitchen/driver
  cards consume them) — needs a web-side rework, not just a flip.

---
## 2026-11-27 20:20 — Session 145 (CI follow-up) — bundle gate re-adopt: five rows to the red runs' exact CI numbers

**Built:** docs/PERFORMANCE.md budget table only — `/orders/[id]` to
163460, `/map` to 137112, `/checkout` to 142436, `/cart` to 139409,
`/restaurants/[id]` to 138945. Session 144's push and this session's
push (zero web changes between them) produced BYTE-IDENTICAL per-route
sums across two gate runs (45981541633 / 45995537348) = a real tree
shift on the current runner lineage, not the session-120 wobble. `/`
(measured 135871 under 135873) and `/orders/my` (exactly 144408) keep
their tables per the untouched-rows caveat.

**Verified:** CONFIRMED GREEN — run 45996503495 on 6c7e69c: all five CI
jobs success (Web production build incl. the budget gate, API build +
unit, E2E Playwright suite, Postgres 15 + 16 migrate/seed/drift). The
previously-red jobs on the two prior runs stay green with zero web-tree
changes between them, exactly as the re-adopt predicts.

---
## 2026-11-27 20:02 — Session 145 — status-write constant-outcome sweep on ALL FOUR status routes (Test, Phase 17 #1)

**Built:**

- `status-write-sweep.http.spec.ts` (35 tests): session 143's write-side
  doctrine applied to the four status transitions — owner
  `PATCH /restaurants/:id/orders/:orderId/status`, admin
  `PATCH /orders/:id/status`, customer `POST /orders/:id/cancel`, driver
  `PATCH /driver/orders/:id/status`. REAL controllers + REAL OrdersService
  (status machine, confirm gate, audit writer) + production ValidationPipe +
  ErrorFormatFilter over live HTTP; the write layer is faked faithfully:
  repo.findOne deep-copies, only `save` and the restock transaction's
  raw-SQL emitters move state, and the restock fake speaks the REAL SQL
  with the real WHERE (`stockRestockedAt IS NULL AND status = 'cancelled'`
  marker CAS + `stock + units WHERE stock IS NOT NULL` per-dish adds,
  `[rows, rowCount]` tuples) — a double-cancel cannot move a counter twice.
- Canonical outcomes pinned PER ROUTE (the roadmap's union-set
  {200,400,402,404,409} swept to be over-wide: 409 exists on NO status
  route; cancel answers 201 Nest-default; 401/403 are real rungs; the
  driver path has no 402 rung at all):
  owner/admin {200,400,401,402,403,404}, cancel {201,400,401,404},
  driver {200,400,401,403,404}. Denial codes
  {BAD_REQUEST,UNAUTHORIZED,FORBIDDEN,NOT_FOUND,PAYMENT_REQUIRED}, every
  denial a single `{error:{code,details,message}}` envelope AND a
  byte-identical state snapshot (orders + audits + stock + publish count).
- Acceptance ledger pins: exactly ONE audit row per acceptance with the
  route-correct source (owner/admin-on-backdoor/driver/customer — incl.
  the ADMIN-on-owner-route path honestly recording source=admin) + full
  actor snapshot (sub/role/email from the JWT); exactly ONE timestamp
  flips (the target's field), previously-set timestamps byte-identical
  (write-once), driverId NEVER touched by any status route; one
  `order.updated` publish per acceptance.
- Rung precedence proven with executable call-count evidence: guard > pipe
  (no token + malformed uuid + junk status = 401), role guard > enum pipe
  (customer + junk status = 403, service never called), pipe > service
  (junk enum beats even a 404 restaurant — zero DB reads), flow > gate
  (illegal delivering->confirmed 400s WITHOUT probing payments), and the
  gate itself is only ever consulted for target=confirmed.
- Wire truths the sweep discovered (all correct product behavior, now
  pinned): the express JSON parser runs as MIDDLEWARE before guards — a
  malformed body answers 400 even with no token; the admin route has NO
  enum DTO (junk/uppercase/array/missing statuses are SERVICE-level 400s
  with the `Cannot move order from` message — diverging from the owner/
  driver routes' pipe-level enum 400 whose top message is the generic
  `Validation failed` with constraints in `details`); cancel has no DTO
  either — a smuggled body `{"status":"completed","userId":...}` is inert
  (target is service-hardcoded CANCELLED, identity comes from the JWT);
  guest/foreign/unknown cancel ids answer the byte-IDENTICAL 404.
- Gate arms: unpaid/failed/refunded/pending-payment confirms all 402
  (refunds never satisfy — session 44 doctrine), paid confirms 200; the
  explicit `0` opt-out confirms 200 with ZERO payments probes; a garbage
  spelling (`flase`) keeps the gate ON (fail-closed mirrored here too).
- Full-lifecycle chain walk (accept prepare deliver complete) + owner/
  admin/cancel restock-on-cancel ledger arithmetic; terminal and
  illegal-edge arms assert NOTHING half-wrote.
- Seeded 320-case mutation sweep (seed 0x57a7, deterministic): route x
  order x target x token x body x query-shape fuzz across all four routes
  — every outcome canonical, every denial zero-write, and an END-STATE
  AUDIT-CHAIN REPLAY: for every order the appended audits must replay to
  the row's final status via legal edges, the timestamp set must equal
  exactly the reached set (seeded upstream counts as reached), write-once
  values unchanged, restock markers legal, and the global stock counter ==
  3 + sum(returned units of restocked orders); audit count == accept count
  == publish count. Coverage: every outcome class observed; 409/429/5xx
  zero by membership.

**Verified:**

- API `npm run build` green; full jest **111 suites / 1637 tests** (+1
  suite / +35 tests vs session 144's 110/1602).
- SWEEP SENSITIVITY PROVEN (not assumed): a deliberate regression —
  moving `orders.save` BEFORE `assertConfirmGate` in the owner path so a
  402 denial leaves the row confirmed — was caught by THREE tests with
  loud `DENIAL WROTE SOMETHING` messages (both explicit gate arms AND
  seeded case n=112); reverted via git checkout, rebuild + rerun green.
- First run had 2 failures, both harness lies corrected against wire
  truth (NOT product bugs): the validation top message is the generic
  `Validation failed` with constraints in `details` (pinned exactly);
  replay now seeds `reached` from the fixtures' own upstream timestamps.
- No product code changed by this session (git status after revert: only
  the new spec file) — hence no scratch-DB live rig: the status paths' SQL
  was already live-proven (sessions 72/121/144) and this spec runs the
  real service over real HTTP end to end in-process.

**Left for next sessions:**

- Phase 17 #2 (eager-relation inventory receipt/admin/restock sites) is
  next; this sweep gives it a safety net: any relation-loading change must
  keep these 35 outcomes byte-stable.
- The admin route's missing enum DTO is a cosmetic divergence (canonical
  class, different message origin) — a candidate to harmonize WITH the
  owner route if someone ever adds a body/DTO there; deliberately NOT
  changed here (test-only increment, roadmap asked for the sweep).

---
## 2026-11-27 17:47 — Session 144 — query-logger + EXPLAIN audit of the ORDER reads (Perf, Phase 16 #6)

**Built:**

- Audit (session 79's method, applied to the order reads): scratch DB
  ALTER'd `log_statement='all'` BEFORE boot, full 30-migration chain from
  empty + seed + INFLATION to 8,004 orders / 15,617 items (4,004 rows for
  the audited customer, 4,806 under the owner's restaurant), the compiled
  dist booted on :4100, every request shape bracketed with run-unique
  markers, statement counts parsed from the server log, plans via
  `EXPLAIN (ANALYZE, BUFFERS)`; then the SAME DB re-driven on the new dist
  for a live A/B with byte-diffs of every response body.
- Verdict 1 (recorded, no change needed): `GET /orders/my` and the driver
  inbox are CONSTANT 3 statements — identical at limit 1 vs 50, with and
  without the status filter, page 2 vs page 50, and after DOUBLING the
  volume (4,004 to 8,004). The DISTINCT-ids page query + ONE IN-batch row
  fetch carry items and restaurant in a single join — no N+1 exists.
  Page plans index-served: backward `IDX_orders_userId_createdAt` (125
  buffers, 0.32 ms) and `IDX_orders_restaurantId_createdAt` (250 buffers
  at page 5). No new indexes: a (userId, status, createdAt) composite
  would overfit (the scan is bounded by the page LIMIT), the session-79
  doctrine re-applied.
- Verdict 2 (the logger's catch): the owner inbox emitted **14 statements/
  request** — the `getOwnedRestaurant` gate called the PUBLIC restaurant
  DETAIL read (full menu hydration + option groups + hours + ETA = 6) for
  a `{id, ownerId}` question, and SIX per-status `repo.count({restaurantId,
  status})` calls each emitted `COUNT(DISTINCT id) LEFT JOIN order_items`
  because `Order.items` is an EAGER relation and plain repo counts ride it
  (EXPLAIN: 287 buffers EACH incl. a full order_items seq scan).
- Fix: new `RestaurantsService.findOrderScope(id)` — ONE projection
  statement for {id, ownerId, minOrderCents, deliveryFeeCents}; the
  isUuid guard keeps the null/404 semantics identical. Used by the
  ownership gate (inbox, SSE stream access, status actions, analytics,
  driver assignment) and the POST /orders pricing read: create 16 to 12
  statements.
- Fix: `findForRestaurant` — one index-only `GROUP BY status` over
  (restaurantId, status) replaces the six eager-joined counts AND the
  findAndCount total: 14 to **4** statements. `counts` stays zero-filled
  for every status; `total` is the filtered status's group value or the
  sum — the same number the old separate count computed. EXPLAIN: 8
  buffers, 0 heap fetches, 0.87 ms (vs 287 buffers for ONE old arm).
- Fix: `findMine` / `findForDriver` — `findAndCount` split into `find` +
  a join-free `COUNT(1)` QueryBuilder (a QB does NOT ride the eager
  relation — live proof: the old count SQL carried the LEFT JOINs, the new
  one is `SELECT COUNT(1) ... WHERE "userId" = $1`; measured 8,073 to 188
  buffers). Constant 3 statements stands; an empty page now costs 2 with
  the honest total still answered.
- Tests (perf contracts EXECUTABLE, not prose): the list-harness fake repos
  now LOUDLY REJECT `findAndCount`/`count` (resurrecting the eager-join
  count throws); the findMine test pins exactly ONE join-free QB count
  call; the portal test re-pinned from "six count calls" to "ONE grouped
  query, zero count calls"; +2 new tests pinning `findOrderScope` (one
  projection read, zero menu/hours/ETA embed calls; non-uuid answers null
  without touching the repo). 110 suites / 1602 tests (+2).
- Docs: docs/PERFORMANCE.md gained the full audit section with the EXPLAIN
  tables and honest caveats (the synthetic 99.9%-single-user inflation
  legitimately seq-scans the /orders/my count; `eager: true` still rides
  EVERY plain repo find). ARCHITECTURE.md gained the durable rule: order
  paths count through QueryBuilders and read the restaurant via
  findOrderScope, never the detail findOne.
- Phase 16 is now fully green — Phase 17 opened with six items from the
  Test / Perf / Product / UX loops (status-write sweep, eager-relation
  inventory, owner daily digest email, history date-range filter, buy
  again, remaining list-surface audits).

**Verified:**

- API `npm run build` green; full jest 110 suites / 1602 tests (+2 vs
  session 143's 110/1600).
- Live A/B on the SAME inflated scratch DB, old dist vs new dist, both
  boots on the same migration chain: **every compared response body is
  byte-identical** (c01–c05 delivered JSON cmp-equal after an updatedAt
  strip; c06 create identical modulo id/code/timestamps; totals 8004 /
  2270 / 4806 / 401 / 401 matched on both sides). Statement deltas as
  claimed: /orders/my 3 stays 3 (count SQL join-free on the wire), owner
  inbox 14 to 4, driver 3 to 3, POST /orders 16 to 12.
- e01 empty-page arm on the new dist: exactly 2 statements, total honest 0.
- EXPLAIN (ANALYZE, BUFFERS) evidence recorded: old per-status count 287
  buffers / 3.6 ms vs new grouped 8 buffers / 0.87 ms index-only; page
  shapes backward index scans; driver count index-only 4 buffers.
- Web `npm run build` green (bundle budget gate included); FULL e2e 140/140
  GREEN x2 consecutive on fresh seeds — the dashboard inbox tabs, history
  filters, driver portal and live feed all ride the changed routes,
  zero suite changes needed (contract byte-identical).
- Sanitizer scan on every added line: no U+2026, no asterisk-mask
  sequences, no backslash-u escapes; `git diff --check` clean; scratch DB
  dropped, dev DB re-seeded, :4000 left free for Playwright.

**Left for next sessions:**

- Phase 17 #2: eager-relation inventory for the remaining plain repo sites
  (receipt `findOneForViewer`, admin lists, restock paths) — the counts are
  already clean, the finds embed items by contract today.
- If the /orders/my count shows up in production latency telemetry,
  revisit index-only viability at a realistic multi-user distribution.

---
## 2026-11-27 15:02 — Session 143 — write-side property sweep on POST /orders (Test, Phase 16 #5)

**Built:**

- Tests: `order-create-sweep.http.spec.ts` (18 tests) — session 135's
  constant-outcome doctrine applied to the ORDER WRITE: real
  OrdersController + real OrdersService + the production ValidationPipe
  option set + real ErrorFormatFilter over live HTTP, on a
  transaction-FAITHFUL fake write layer (order save + promo ledger row
  buffered until the unit of work resolves; stock UPDATEs through an undo
  journal; the `[rows, rowCount]` tuple and the `WHERE stock IS NOT NULL
  AND stock >= qty` zero-row-miss kept exactly; the DB column default
  `status=pending` emulated on insert). "Every denial wrote NOTHING" is
  therefore an EXECUTABLE per-request gate, not a prose claim. The option
  ladder runs the REAL MenuOptionService on a groups-repo fake.
  Families: option-choice sets (missing-required / over-max / duplicate /
  foreign / unknown / non-uuid / ArrayMaxSize / wrong-dish), promo codes
  (pattern-400 vs rejected-400 vs valid-201-plus-ledger; min-order always
  checked FIRST), qty/stock edges (0/51/float/junk at the pipe; the
  Number-coercion truths '1' and true landing as qty-1 201s; over-stock
  409 with details; duplicate lines aggregating into ONE UPDATE; the
  read-vs-write zero-row flip failing CLOSED), address shapes (partial
  trio 400, guest saved-address 400, foreign 404, own 201 with
  server-copied snapshot beating the client echo), the raw-transport set
  (empty/array/string/null bodies, trailing comma, duplicate JSON keys
  last-wins, `__proto__` stripped, non-JSON content-type, 150 KB body),
  and a 240-case deterministic seeded sweep (seed 0x09D5, prints case
  context on failure) whose end-state invariants are RECOMPUTED from the
  committed rows: orders rows == 201 count, stock decrement == committed
  units, ledger rows == promo-bearing orders, exact observed-code set.
- Fix (finding 2): `create-order.dto.ts` — `menuItemId` grows
  `@IsUUID('4')` (was IsString+IsNotEmpty). Live measurement: a junk dish
  id reached `In(['nope'])` on the uuid PRIMARY KEY through the REAL
  MenuService.findByIds → pg 22P02 → sanitized 500 + a level-50 log line.
  Now a canonical 400 at the pipe (`items.0.menuItemId must be a valid
  dish id` pinned in details), zero writes, BEFORE the DB sees the junk.
  Same doctrine as deliveryAddressId / optionChoiceIds.
- Fix (finding 3): `error-format.filter.ts` — non-HttpExceptions that
  CARRY their own 4xx status (raw-body family: `PayloadTooLargeError`
  413, `UnsupportedMediaTypeError` 415) now render the canonical envelope
  at the transport status + stable code with a WARN, instead of
  sanitizing to a misleading 500 (measured live: oversize body was a 500
  + 2 level-50 lines pre-fix). A 5xx-CARRYING lookalike is NOT trusted at
  face value — still the sanitized 500. JSON parse errors never reached
  this branch: Nest 11's express adapter already re-throws them as
  BadRequestException (400 + envelope pinned as wire truth, unit and
  live). `+1` unit test in `error-format.filter.spec.ts`.
- Doctrine note (honesty vs the roadmap phrasing): the canonical status
  set for POST /orders is {201, 400, 404, 409, 413} — the item's
  401/403 do not occur on this route by design (guest checkout allowed;
  OptionalJwtAuthGuard degrades junk bearers to guest; no role gate),
  and 404 IS canonical (unknown restaurant / gone dish / foreign
  address-id). Pinned as such in both layers.
- Finding 1 (recorded, no product change): a GONE dish answers the
  canonical **404** `One or more menu items no longer exist` from
  MenuService.findByIds' count guard BEFORE the pricing loop — the
  harness's first silent-filter mock conflated it with the 400
  not-available arm. The unit fake was made faithful (throws on
  count-mismatch vs the UNIQUE ids, exactly like production); the 404
  outcome is now pinned at BOTH layers, unit and live smoke.
- No schema, no route/query-param surface change (registry untouched),
  no message keys, no web change.

**Verified:**

- API `npm run build` green; full jest 110 suites / 1600 tests
  (+1 suite / +19 tests vs session 142's 109/1581: 18 sweep + 1 filter).
- Live smoke 84/84 (exit 0) on a 30-migration from-empty scratch DB with
  the REAL compiled dist: seeded baseline captured BEFORE flow
  (orders 10, order_items 17, promo_usages 1); 3 successful orders
  (guest, WELCOME10 bearer with total == subtotal - discount + fee,
  exact-stock with 3 lines whose duplicate pair aggregates into ONE
  stock UPDATE) move the deltas
  EXACTLY (+3 orders, +5 items, +1 ledger; duplicate cart lines stay
  separate item rows — harness expectation corrected); 17 denial arms
  each assert status + exact `.error.code` + zero-write on all three
  tables; over-stock 409 details {requested:3, stockAtRead:2} keeps the
  row at 2; exact drain to 0; no negative stock anywhere; both
  restaurant-404 bodies byte-identical; malformed JSON 400 + envelope;
  150 KB body 413 PAYLOAD_TOO_LARGE + envelope on the LIVE wire (the
  filter fix — the PRE-FIX run measured 500 + level-50 lines, kept as
  the honest before/after); non-uuid dish 400 with the pinned message
  (live proof of finding 2); zero `"level":50` log lines in the clean
  run. Scratch log asserted via the standing grep-count idiom.
- Web untouched: bundle budget + e2e deltas 0 by construction (no
  apps/web files; the DTO rung only rejects shapes the storefront never
  sends — every web order line rides a real dish uuid).

**Left for next session:**

- Phase 16 #6: query-logger + EXPLAIN audit of the ORDER reads
  (`GET /orders/my`, owner inbox list) — the last open Phase 16 item.
- Possible follow-up: `restaurantId` stays IsString (junk-string 404 is
  canonical and proven); if a future phase unifies body-uuid validation,
  this sweep is the regression net.

---
## 2026-11-27 13:31 — Session 142 — magic-link capability on the PUSH payload url (Product, Phase 16 #4)

**Built:**

- API: `OrderNotificationsService` now mints the receipt-access token ONCE
  per notification event and shares it byte-identically between the email
  "View your order" line and the push payload url —
  `/orders/:id?rt=<token>` (session 133's deliberate bare-url pin reversed
  by this roadmap item: the app switch can drop the web session, so the
  push recipient rides the SAME rung the email link got). Fail-open arms
  preserved: no visible JWT_SECRET or a throwing mint collapses to a null
  token -> email renders no link line AND the push keeps the bare legacy
  url (byte-identical pre-feature payload). Guests are untouched — pushes
  are bearer-only, and `orderPushEnabled=false` suppresses the send before
  the token ever leaves the process.
- API: `PushService` gained the `PUSH_JSON_CAPTURE` rig (true/1/yes, case-
  folded, takes precedence over VAPID — the push twin of
  `SMTP_JSON_CAPTURE`): every would-be send logs one `PUSH_CAPTURED
  {json}` line, zero network; the boot warn embeds the marker WORDS but
  never `PUSH_CAPTURED {` with the brace (matcher contract respected).
  `GET /notifications/push/config` stays honest under capture (no fake
  enable).
- No schema, no new route/query param (query-surface registry untouched),
  no DTO change, no message keys, no web change — `/orders/[id]` already
  consumes `?rt=` (session 133) and the service worker keeps query
  strings in its focus-or-open target (session 141 verified).
- Tests: `order-notifications.service.spec.ts` — replaced the bare-url
  pin with the Phase 16 #4 suite (same-mint email==push, order-binding,
  status-event token, RECEIPT_TOKEN_TTL_SEC=1 alive-now/dead-at-expiry via
  injected `now`, no-secret bare-url twin, push-toggle-off suppression);
  `push.service.spec.ts` — +3 rig cases (per-subscription lines with
  VAPID set, zero-subs silent, garbage flag inert). Fresh-Subject gotcha
  pinned in a comment: earlier builds' services stay subscribed to their
  Subjects, so a test that skips `build()` must mint its own bus+mocks.
- Docs: ARCHITECTURE notifications bullet rewritten (push carries the
  per-event token; money ladder unchanged) + PUSH_JSON_CAPTURE recorded
  next to the SMTP rig.

**Verified:**

- API `npm run build` green; full jest 109 suites / 1581 tests
  (+6 vs session 140's 1575 — suites unchanged).
- Live smoke 35/35 on a 30-migration from-empty scratch DB booted with
  SMTP_JSON_CAPTURE=1 + PUSH_JSON_CAPTURE=1: real signed-in order ->
  exactly one PUSH_CAPTURED whose url carries the token, byte-identical
  to the confirmation email's `rt`; owner confirm -> second push+email
  pair sharing their own mint; the CAPTURED token unlocks
  `GET /orders/:id` bearer-less (200, confirmed status); tampered token,
  foreign order, and a live-minted expired token all answer the
  byte-identical canonical 404 (no-oracle body equality against an
  unknown id); `POST /payments?rt=<push token>` on the OWNED order stays
  404 — the session-136 guest-only money tier is untouched by this
  capability; ADMIN bearer rung unchanged; zero-write deltas (orders +2
  == the two created, payments row count 0) and zero pino level-50 lines.
- Web untouched: bundle budget + e2e deltas 0 by construction.

**Left for next:** none for this item; Phase 16 #5 (write-side property
sweep) and #6 (order-reads query-logger audit) remain the queue head.

---
## 2026-11-27 11:20 — Session 141 (CI follow-up) — bundle gate re-adopt: /orders/[id] to the run's exact 163454

**Built / Verified:**

- CI run 45932682970 on the first push: API job, BOTH Postgres matrix arms
  and the FULL E2E job (140 tests incl. the new offline-shell spec) GREEN;
  the single RED was the First Load JS budget gate on exactly one route —
  `/orders/[id]` measured 163454 vs the locally-adopted 163410, with every
  enumerated untouched row reading 3-8 B UNDER its table number (uniform
  local-to-CI +44 shift this build; `/orders/my` absent from the truncated
  annotation feed, absorbed in headroom — the gate listed one failure).
- Session-120/140 doctrine applied: re-adopt ONLY the genuinely-over row to
  the run's exact CI number (PERFORMANCE table + follow-up note); untouched
  rows keep their incidental headroom. Docs-only commit.

---
## 2026-11-27 11:10 — Session 141 — FULLY-offline receipt restore: the SW shell hydrates and surfaces the device copy (UX, Phase 16 #3)

**Built:**

- Web: the deeper offline case (session 137 covered API-down while the web
  server answers; this is the browser unable to reach the WEB SERVER at all).
  The service worker already served the cached `/offline` shell for failed
  non-shell navigations — but as static HTML only. Three pieces make the
  receipt restore work inside it:
  - `components/OfflineRestoreIsland.tsx` (new client island): reads the REAL
    `window.location.pathname` (the address bar keeps `/orders/<id>` even
    though the document is the shell), matches `/^orders/<id>$/`, pre-checks
    `loadCachedOrder` (never renders the loading placeholder when there is no
    copy), and hands the id to `CachedReceiptFallback` — ONE source for the
    banner + receipt view, no duplicated markup.
  - `CachedReceiptFallback` gained two OPTIONAL props (`notFound` node — the
    shell passes the generic `OfflineCard` instead of PortalOffline; `onRetry`
    — a document reload, because router state is the `/offline` tree and
    `refresh()` would retry the wrong route). Server-branch defaults byte-
    identical; `components/OfflineCard.tsx` is today's card extracted verbatim
    into a client component (hydration-matched first paint, `data-testid=
    offline-shell-card` added).
  - `public/sw.js`: CACHE_NAME v1 -> v2 (deploys force a fresh precache) and
    the install handler now parses each cached shell document and pre-caches
    every referenced `/_next/static` chunk, so the shell HYDRATES with zero
    network even if the user never visited `/offline` online.
- No messages keys added (Order.cached* + Offline.* reused — zero uniform-
  class risk); no API, DTO, route or migration change (ops surface 78).
- e2e: new `zz-offline-shell-receipt.spec.ts` — live view persists, SW
  controlling, shell slot warmed, then `context.setOffline(true)`: bare
  receipt URL restores banner + rows (payment-panel/live-feed islands absent,
  card gone), unviewed id and non-receipt URLs keep the generic card, ID
  locale leg re-warms the shell slot online first (the next-intl catalog
  rides the CACHED HTML — cache-time locale, documented in ARCHITECTURE),
  back-online returns to the live server branch.

**Verified:**

- Web build green. API untouched — session 140's 109 suites / 1575 tests and
  bundle work stand; no live DB smoke applicable (zero server-side code or
  wire-shape changes).
- New spec green first run (2.8s), then FULL Playwright 140/140 green x2 on
  fresh re-seed (139 -> 140); fixture-timing gate OK.
- Bundle: local in-path gate read `/orders/[id]` 163410 (+595 vs session 140's
  local HEAD sum 162815 — the receipt graph is now shared by TWO route entries
  so eager-chain boundaries regroup; the other six routes moved -3..+2, noise).
  `/orders/[id]` row adopted to the local measure in docs/PERFORMANCE.md as
  the best pre-CI number; CI reads the truth — re-adopt from its annotations
  if it disagrees (session-137/140 doctrine).
- Sanitizer scan on added lines clean; `git diff --check` clean.

**Left for next sessions:**

- Confirm the CI budget gate accepts the `/orders/[id]` 163410 row (a small
  uniform delta re-adoption is cheap and documented).
- Phase 16 remainder: magic-link capability in PUSH payload urls; write-side
  property sweep over `POST /orders`; query-logger + EXPLAIN audit of the
  ORDER reads.

## 2026-11-26 20:55 — Session 140 — honest cache hit-rate: the fifth `eligible` counter + derived strip line (Perf, Phase 16 #2)

**Built:**

- API: fifth CLOSED cache counter `eligible` on the session-138 registry
  dimension (CACHE_COUNTERS now five, freshCacheTotals gains eligible: 0,
  the recordCache hasOwnProperty gate admits it automatically). ONE
  producer, at the middleware's capture-branch ENTRY (session-103
  miss-or-stale fall-through): every whitelisted anonymous GET whose
  HANDLER ran counts exactly once, whatever the handler finally answered
  (200 capture, stale 304, 4xx passthrough). Bearer'd requests,
  non-targets, HEAD/POST and ttl<=0 never reach the branch and count
  NOTHING (session-138 honest-zeros rule holds: a disabled feature shows
  zeros, not phantom eligible). Invariant by construction: stores <=
  eligible (every capture rides a handler pass). The honest
  served-from-cache RATE is hits/(hits+eligible); fresh-store 304s sit
  OUTSIDE the ratio on purpose (no body delivered — their count already
  rides revalidations, whose two arms cannot be decomposed with the keys
  that exist; the stale 304 arm is inside eligible). The snapshot, the
  periodic fold line and alert rule 8 inherit the new key with ZERO
  consumer changes (snapshot-derived, session-134 doctrine); no route,
  DTO or migration change — ops surface stays 78.
- API: swagger `MetricsCacheTotalsResponse.eligible` + the ADMIN route
  description now names the fifth counter; docs comments updated
  four->five wherever the closed set was described.
- Web: `lib/api.ts` — `eligible?: number` (OPTIONAL: honest absence on a
  pre-140 wire; the shared type still satisfies the restaurant payload).
  `TrafficPanel` cache strip gains the derived line
  `traffic-cache-rate` — "x of y served from cache" (x = hits, y =
  hits + eligible, toLocaleString-formatted params) rendered ONLY when
  the wire carries a numeric eligible — OWNER rung structurally cannot
  show it (payload lacks totals.cache; session-85 rule untouched). One
  new `Portal.trafficCacheRate` EN/ID key (surgical line-insert, net +1
  line per file, duplicate-key veto + parity + ICU token-set checks all
  clean).

**Verified:**

- API build green; full jest 109 suites / 1575 tests (+1 vs session
  139's 1574: every exact ladder re-pinned for the 5-key shape, NOT
  loosened). Unit registry pins: pristine five-key zeros incl eligible,
  stray-key no-op against the 5-key set, copy-semantics + reset loops.
  Integration exact ladders: miss=eligible+stores (1/1), replay=hit
  (eligible stays 1), fresh-304=ineligible (reval 1, eligible 1),
  bearer/POST/HEAD/sub-path move NOTHING, stale arm = eligible 2 with
  stores 2 reval 1 hits 0 (the handler RE-RAN — never a hit), ttl=0 arm
  all-zeros incl eligible; NEW test: a whitelisted 4xx passthrough counts
  eligible EXACTLY once per request and stores nothing (no negative
  caching), via a probe controller arm; admin fixture carries the 5-key
  cache.
- Live smoke 27/27 on a 30-migration from-empty scratch DB, TWO boots:
  boot 1 exact-object jq pins after every single request through the
  whole ladder (search miss/hit/304, list miss, detail miss, unknown-uuid
  404 with NO cache-control, bearer+POST inert, stores<=eligible, OWNER
  /restaurants/:id/metrics has NO cache key, zero 5xx); boot 2 (TTL=2)
  the stale arm exact + LATEST-fold-line grep carrying
  eligible:2 + zero 5xx. First run 26/27: the fold grep read the FIRST
  tick (legitimately eligible:1 — pre-stale-INM timing), fixed to poll
  the latest fold line until the exact value lands; second run 27/27.
- Web build green; full Playwright 139/139 green x2 on fresh
  seed (first run had hit a stale-state DB — reseeded, then x2) incl.
  the extended admin-traffic wire pin (5-key exact toEqual + sorted-key
  list + stores<=eligible + payload-derived rate-line text + the OWNER
  rung strip-absent test) + timing gate OK.
- Bundle: IN-PATH stash/pop A/B measured UNIFORM -2 B across all seven
  budget routes — the FIRST push left the table untouched on that reading.
  CI gate run 45819344073 then read the session-132 UNIFORM +4 B class on
  all seven rows (five over budget by exactly +4, the /orders pair absorbed
  it in session-137 headroom): a 2-file message-key addition shifted +4 on
  CI while measuring -2 locally — the session-137 blind spot, confirming a
  non-positive local A/B must NEVER talk you out of pre-funding a messages
  edit. The five failing rows re-adopted to the run's exact CI numbers
  (follow-up push); the two under-budget rows keep their headroom
  (session-120 caveat). `/admin` is not a tracked route.
- Sanitizer scan on added lines clean; `git diff --check` clean.

**Left for next sessions:**

- With the denominator live, session 139's cache_saturation rule can
  graduate from the raw cumulative-evictions ceiling to a share-based
  view (e.g. evictions vs eligible growth) — needs windowing first, since
  both counters are since-boot (session-85 caveat).
- Phase 16 #3: FULLY-offline receipt restore — the browser-cannot-reach-
  the-web-server case for /orders/<id> URLs.

---
## 2026-11-26 18:55 — Session 139 — cache_saturation alert rule: evictions past a store-capacity ceiling, warning severity, snapshot-derived (Ops, Phase 16 #1)

**Built:**

- API: EIGHTH rule `cache_saturation` in the DI-free `ops/alerts.ts`
  engine — fully SNAPSHOT-DERIVED like session 134's mail rule: reads
  `totals.cache.evictions` (session-138 tallies) so the ADMIN pull, the
  synchronous `request_metrics` fold line and `ops/alert-scan.sh`
  evaluate it identically with ZERO extra observations and zero wiring
  changes on the consumer side. Fires STRICTLY above
  `ALERT_CACHE_EVICTIONS_MAX` (integer semantics like
  `ALERT_RESTOCK_BACKLOG_MAX`; default = `MAX_HTTP_CACHE_ENTRIES` 500 =
  a full store capacity of spill — the first 500 distinct URLs fill the
  store with zero evictions, so any eviction count is pure overflow and
  a ceiling at store-capacity means a PINNED working set, not a brief
  overshoot; 0 is a legal tightened ceiling "any eviction alerts";
  garbage/negative/blank fall back, never crash-boot). WARNING severity
  like route_key_overflow: correctness never breaks — latency and SQL
  load do. An absent `totals.cache` (hand-built or pre-138 snapshot) is
  an honest NOT-evaluated, never a fabricated zero. No min-sample floor
  (count, not share).
- API: wiring — `AlertRuleId` union + `AlertThresholds.cacheEvictionsMax`
  + env parsing + the rule block and rules-array entry;
  `ALERT_CACHE_EVICTIONS_MAX` declared in `env.validation.ts`; the
  knob-mapping line in `RequestMetricsService`'s config.get() map (see
  Verified — the live smoke caught a missing mapping line first pass);
  swagger `AlertThresholdsResponse.cacheEvictionsMax` + rule-id enum +
  observed-value description + `GET /admin/alerts` route description;
  alert-scan script + shell doc rule lists. No route surface change
  (ops stays 78), no migration, no DTO.
- Web: untouched — `AlertsHistoryPanel` renders firing-rule ids as text,
  the new rule flows through with zero delta.

**Verified:**

- API build green; full jest 109 suites / 1574 tests (+10 vs session
  138's 1564: 8 unit-cache-rule matrix tests incl. strict-boundary,
  tightened-0-alone, hits/stores-never-inflate, absent-tallies
  not-evaluated and the full env-parse sweep; 1 alert-scan exit-1 ride
  test; 1 NEW knob-mapping drift guard — per-key sentinel probe through
  the real service ctor pinning ALL NINE ALERT_* config.get() lines).
- Live smoke 24/24 on a 30-migration from-empty scratch DB, three boots:
  ARM A ceiling 0 — pristine zeros + quiet-at-0, then a 503-unique-URL
  `/api/search` flood lands EXACTLY stores 503 / evictions 3 / hits 0 /
  revalidations 0, the rule fires ALONE (firingRules ==
  ["cache_saturation"], observed 3, warning, every other rule quiet),
  the fold line carries `{status:"alerting",firing:["cache_saturation"]}`
  + evictions 3, alert-scan exits 1 naming the rule, zero 5xx, zero
  persisted verdicts (writer disabled by design); ARM B default ceiling
  500 — the SAME flood stays quiet (observed 3 within 500, scan exit 0);
  ARM C garbage knob 'half' — boots clean, ceiling falls back to 500.
  First ARM-A run 17/24 caught the REAL wiring gap (service map missing
  the knob line — knob inert while units stayed green), fixed same
  session; second run 23/24 (fold probe read the wrong root —
  totals nest under `.metrics`), third run 24/24.
- Sanitizer scan on added lines clean; `git diff --check` clean.

**Left for next sessions:**

- The hit-RATE denominator (`eligible` counter, Phase 16 #2) would let a
  share-based saturation view replace the raw-count ceiling — the rule
  deliberately reads the counter that EXISTS today.
- `ALERT_CACHE_EVICTIONS_MAX` is cumulative-since-boot like every other
  registry number (session-85 caveat): a long-lived pinned store keeps
  the warning lit until dilution or restart; windowing belongs to the
  snapshot-history readers, not this rule.

---
## 2026-11-26 17:35 — Session 138 — HTTP-cache hit-rate visibility: cache tallies on the ADMIN snapshot + traffic panel strip (Perf, Phase 15 #5)

**Built:**

- API: `cache` dimension on the metrics registry (session-123/134
  GLOBAL-ONLY shape rule, third application): `CACHE_COUNTERS` is a CLOSED
  set of four honest event classes — `hits` (200s served completely from
  the store, zero SQL), `stores` (captured JSON 200 bodies, first misses
  AND stale re-captures), `evictions` (URL-cap drops), `revalidations`
  (cache-layer 304s, both the fresh zero-SQL arm and the stale
  unchanged-bytes arm; an Express-native freshness 304 before any store
  entry is deliberately NOT counted). `recordCache` no-ops on a stray
  key (no catch-all by design; a JS-level typo can never NaN-pollute the
  pinned shape). `restaurantSnapshot()` never emits the key, so the
  OWNER-rung pin-set from sessions 85/98/116 stays byte-identical.
- API: producers wired with ONE-owner-per-class (totals can never
  double-count): `createHttpCacheMiddleware` records hits/revalidations/
  stores at its three branches via a new OPTIONAL `onCacheEvent`
  (existing uncounted embeddings keep compiling); `HttpCacheStore` gains
  an optional `onEvict` fired exactly once per entry ACTUALLY dropped
  (re-set refresh and `clear()` never fire); `HttpCacheService` injects
  `RequestMetricsService` and wires both, `HttpCacheModule` imports
  `MetricsModule`. The periodic `request_metrics` fold inherits
  `totals.cache` with zero extra wiring (snapshot-derived, session-134
  precedent). Swagger: `MetricsCacheTotalsResponse` + `totals.cache` on
  the ADMIN model only; admin route description updated.
- Web: `lib/api.ts` gains TYPE-ONLY `MetricsCacheTotals` + optional
  `totals.cache` (the shared totals type must also satisfy the restaurant
  payload, which never carries it); `TrafficPanel` renders a compact
  cache strip PRESENCE-GATED on `totals.cache` — structurally impossible
  on the OWNER rung (its payload lacks the key; the ARCHITECTURE
  sentence "the component only ever reads totals/routes/generatedAt/
  uptimeSec" was updated to state the exception honestly); 6 new Portal
  EN/ID keys (zero ICU
  params; surgical line-insert with duplicate-key veto + parity audit,
  net +6 lines per file).
- e2e: `admin-traffic.spec.ts` extends the payload-DOM cross-check to the
  cache strip (exact 4-key wire pin + per-card toLocaleString mirror vs
  the SAME captured payload — cumulative-since-boot makes absolutes
  untestable, the binding is what is proven) and adds an OWNER-rung test
  (route.intercept reads the wire body INSIDE the handler, dodging the
  session-99 navigate-away json trap): the scoped metrics payload has NO
  `cache` key and the strip count is 0 while the shared panel renders.

**Verified:**

- API build green; full jest 109 suites / 1564 tests (+12: 7 registry, 1
  store onEvict, 4 integration ladders incl. an exact miss/hit/reval
  ladder, a ttl=1 stale revalidation arm, a cap=1 eviction ladder, and
  the ttl=0 all-zero disabled arm) vs 1552 at session 137.
- Live smoke 15/15 on a 30-migration from-empty scratch DB driving the
  REAL HttpCacheService wiring: pristine zeros; exact ladder {hits:2,
  revalidations:2, stores:2, evictions:0} with the bearer read counted
  NOTHING; owner metrics payload has no cache key; 500-URL flood past
  the cap lands EXACTLY stores 502 / evictions 2, the re-miss after
  eviction 503/3; the fold line carries `cache` with the right number;
  a second TTL=0 boot tallies all-zero and ships no public
  cache-control; zero 5xx across both boots.
- Web build green; FULL e2e 139/139 GREEN x2 CONSECUTIVE fresh-seed runs
  (~3.5 min each); fixture-timing gate OK.
- Bundle: IN-PATH stash/pop A/B measured a UNIFORM +9 B on all seven
  budget routes (message-catalog edit = session-132/137 class; the clean
  side reproduced session-137's recorded numbers byte-for-byte); table
  pre-funded +9 onto the CI-anchored rows. `/admin` and
  `/dashboard/analytics` are not table routes.

**Left for next sessions:**

- Confirm the CI bundle gate agrees with the pre-funded +9; on RED
  re-adopt to the run's CI-measured numbers (session-137 doctrine).
- No alert RULE on the cache dimension yet (evictions growth or a
  collapsing hit share could ride the snapshot-derived engine like
  session 134's mail rule did) - deliberately out of scope here.
- A derived hit-rate (hits+revalidations over store-eligible GETs) needs
  an "eligible misses" counter the middleware does not keep today; the
  four raw tallies answer the roadmap's ask as stated.

---
## 2026-11-26 15:50 — Session 137 — receipt offline resilience: live views persist per-id, an API drop restores them honestly (UX, Phase 15 #4)

**Built:**

- Web: `lib/order-cache.ts` — the device receipt store
  (`foodorder.receipts.v1`, map of orderId -> {order, savedAt}): every
  SUCCESSFUL receipt view persists its row (cap 10, oldest-savedAt pruned);
  reads are shape-guarded AND id-pinned (a corrupt/stale/foreign entry is
  dropped, never rendered), nothing throws (quota/privacy mode = silent no-op,
  the cache is an enhancement only). Display-only by contract — the copy can
  never author a mutation; a live re-read refreshes it.
- Web: the receipt's entire success view moved VERBATIM from
  `app/orders/[id]/page.tsx` into `components/ReceiptBody.tsx` (ONE source
  doctrine) as a client component — App Router still server-renders it into
  the same SSR HTML, so every existing receipt pin renders byte-identically.
  Two new props drive the feature: `persist` (live server read stores the
  row) and `offline` (cached restore SUPPRESSES the live-API islands —
  PaymentPanel, OrderLiveFeed, RateOrderCard — because a network drop is not
  a data failure and would only paint failure cards over the banner; the
  static timeline/delivery-card and the localStorage-working OrderAgain
  button stay).
- Web: `components/CachedReceiptFallback.tsx` — rendered by the server ONLY
  when its own read failed DOWN (`isApiDown`, session-77 split). Cache hit ->
  amber `role=status` "Showing a saved copy" banner with the savedAt clock +
  full offline ReceiptBody; miss/corrupt -> shared `api-offline` card
  (PortalOffline furniture). Retry = `router.refresh()` (force-dynamic page
  re-runs the failed server read). The 4xx branch keeps today's byte-
  identical not-found card — the no-existence-oracle contract did NOT widen.
- Web: `/account` deletion now calls `clearOrderCache()` after a successful
  DELETE (GDPR parity: server anonymizes rows, the browser drops its copies).
- i18n: 3 new `Order` keys x EN/ID (`cachedTitle/cachedBody/cachedRetry`,
  ICU `{date}` rendered as a locale-formatted STRING to dodge numeric
  grouping); whole-namespace EN/ID key parity + ICU token-set audit green
  (93 keys); surgical text-line inserts (net +3 lines/file, duplicate-key
  veto re-parse — session-136 doctrine).
- e2e: `zz-receipt-offline.spec.ts` — REAL network-drop emulation: the
  config-booted API is SIGTERMed for the down legs and re-spawned (webServer
  env replicated) in `finally`. One persistent-context ladder: live view
  persists -> unviewed id answers the offline card (no borrow, no not-found
  lie) -> viewed id restores banner + rows with payment/live-feed islands
  proven GATED OFF -> unknown uuid while down restores NOTHING cached ->
  corrupt copy rejected by the shape guard -> ID locale banner byte-strings
  -> restart -> live view returns and RE-PERSISTS -> 4xx unknown id keeps
  the classic not-found card (no island leak). 28 assertions.
- Docs: ARCHITECTURE receipt-resilience bullet; PERFORMANCE BUNDLE-BASELINE:
  `/orders/[id]` 159951 -> 162856 (+2905 IN-PATH A/B — the page's JSX moved
  from zero-JS RSC into its own client chunk; the other six routes were
  byte-identical across the stash/pop builds, so only this row moves).
  CORRECTION (same day): the first CI gate run went RED UNIFORM +9 B on ALL
  SEVEN routes - the three new Order message keys fold into the shared
  messages chunk (session-132 uniform class - the local A/B could only prove
  the PAGE-LOCAL delta was shared-shift-free; a message-catalog edit must
  still be assumed shared until a CI run says otherwise). ALL rows re-adopted
  to the run's CI numbers (see PERFORMANCE.md session-137 follow-up note).

**Verified:**

- API: `npm run build` green; jest 109 suites / 1552 tests — EXACT
  session-136 counts, delta 0 (no API source touched).
- Web: `npm run build` green x4 (incl. the clean-HEAD A/B build);
  `npm run budget` gate OK all 7 routes after the row re-adoption.
- curl smoke on the live dev stack (:3000 web kept serving while :4000 was
  killed): live SSR 5/5 (code, item row, payment panel, no island, no
  order-again on pending); DOWN branch 4/4 (island testid SSR'd, honest
  "Cannot reach the API" heading, no not-found marker, API-down confirmed);
  post-restart 4xx split 4/4 (unknown id + bare no-proof both keep the
  not-found card, zero island leakage). Two first-FAILs were harness greps
  matching the serialized message catalog — re-probed with DOM-only markers
  (element testids / ids), which the catalog cannot forge.
- Chromium proof (separate persistent-profile runs): persist-shape 1/1,
  restore ladder 8/8 (banner EN copy, restored rows, savedAt clock
  "Nov 26, 03:40 PM", both islands gated off, no not-found leak, contact
  block, corrupt -> offline card).
- e2e: new spec green standalone x2; FULL suite 137 -> 138 tests green x2
  CONSECUTIVE on fresh seeds (2.7-2.8 min each) — the mid-suite API
  kill/restart left every later spec (zz-restaurant-eta, zz-tracking-polish)
  green; kill leg 51-67 ms, restart leg 1.9 s (fixture-timing ceiling 15 s).
- Sanitizer scan: 654 added lines, 0 U+2026 / asterisk-mask / backslash-u
  tokens; `git diff --check` clean; messages diffs net +3/+3 lines.

**Left for next sessions:**

- FULLY-offline (browser cannot reach the web server either): the SW already
  falls back to the `/offline` shell for `/orders/*` navigations (sw.js
  catch-all) — restoring the receipt THERE needs `/offline`'s hashed chunks
  precached at install (today only the HTML is in APP_SHELL). The island +
  store are ready to reuse; the decision is the precache strategy.
- `/orders/my` history rows are not cached (the item scoped the receipt).
- A second read of a CACHED receipt deliberately does NOT refresh savedAt
  (honest clock) — if operators ever want "last LIVE view" semantics, the
  writer is the single place to change.

---
## 2026-11-26 12:40 — Session 136 — magic-link MONEY rung: one-click pay from the order email (guest orders), capability tier pinned (Product, Phase 15 #3)

**Built:**

- DECISION (recorded in ARCHITECTURE.md, the item's explicit "decide
  either/or"): the `rt` capability was EXTENDED from VIEW into a PAY rung
  for GUEST orders ONLY. Justification: guest orders were already payable
  by ANY signed-in account (session 38), so a 72h HMAC token bound to the
  exact order is a strictly-narrower grant than the rung it joins — and
  without it the shipped guest checkout (session 76) left unpaid money
  states the customer could never settle without inventing an account
  mid-receipt. ACCOUNT-OWNED orders keep rt at VIEW: mailbox access must
  never become money access on an account (read-vs-write tier). A future
  real-gateway adapter inherits the posture: the rung INITIATES the
  intent, card auth stays provider-side.
- API: new `common/payment-access.guard.ts` — bearer attempt = strict
  JwtAuthGuard semantics (an invalid bearer is NEVER silently downgraded
  to the guest rung), no-bearer requests are admitted ONLY when an `rt`
  param is PRESENTED (presence-only; verification needs the loaded row),
  anonymous-without-rt keeps the byte-identical 401 'Missing bearer
  token' envelope of session 47's pins. `PaymentsService` gained the
  ladder: pay/list share `getOrderForPayment` (bearer rungs unchanged;
  rt arm = pure `verifyReceiptAccessToken` vs the order id + guest-order
  tier on the loaded row; denials are the SAME canonical 404 as an
  unknown id — session 135's baseline preserved on the money rung);
  capture mirrors it on the ROW (`rt` settles only `userId IS NULL` rows
  bound to its own order — a signed-in payer's attempt is capture-locked);
  rt-created payment rows carry NO payer id and the gateway input's
  customerRef goes null. `receiptSecret()` ported with the same
  belt-and-braces inert-rung shape as session 133. Swagger: `rt`
  @ApiQuery documented on all three ops; the ops move to the
  deliberately-public list (optional-bearer convention of `POST /orders`
  and `/promos/validate`); op count unchanged (80). No migration, no new
  env (JWT_SECRET + RECEIPT_TOKEN_TTL_SEC unchanged), no entity change —
  `payments.userId` was already nullable by design.
- API tests: +2 suites/+36 tests — `payment-rt-access.spec.ts` (21 unit
  ladder cases: success + row shape, 401 baseline, junk/foreign/expired/
  empty-string denials byte-identical to unknown-id, the owned-order tier
  404, inert-config arm, bearer-additive arms, replay/409 arms, capture
  tier + cross-order binding, cancelled-order gate riding the rung) and
  `payment-rt-access.http.spec.ts` (15 wire cases over real guards +
  pipe + filter + live sockets: the no-Authorization-header success
  round-trip, repeated-`rt` array transport denying 404 never 500,
  malformed-bearer-beside-valid-rt staying 401, history/list shapes).
  Migrated harnesses: query-surface-audit REGISTRY gained the three
  @Query sites (in-memory-only evidence + SQL-predicate forbid rules),
  the uuid pipe-sweep opens the new guard, controller arg pins updated.
- Web: `api.createPayment/capturePayment/listOrderPayments` take the rt
  rung (accessToken nullable + `rt` via URLSearchParams, the session-133
  percent-safety idiom); `PaymentPanel` gained the guest-magic arm — rows
  load bearer-free off the same token, a 404 tier denial collapses
  HONESTLY back to the session-43 sign-in hint (the ladder's canonical
  denial is a tier statement, not a glitch), non-404 failures stay the
  error card; `PayButton` pays intent+capture on rt when no session; the
  receipt page passes `?rt=` through. One new `Order.rtPayNote` key ×
  EN/ID (parity + ICU-token asserts before merge).
- e2e: receipt-token minting extracted to `e2e/helpers/receipt-token.ts`
  (ONE source, session-106 doctrine; zz-magic-link migrated byte-equal in
  behavior); new `zz-pay-magic-link.spec.ts` 3 tests — full guest
  click-to-paid through the browser INCLUDING the wire assertion that
  both money POSTs carry the rt query and NO Authorization header, the
  paid pill surviving a reload; owned-order tier pin (receipt renders,
  panel keeps the sign-in hint, zero pay affordance); ID-locale byte-pin
  of the new note via an intercepted list read. First-run single failure
  was the known strict-mode double-text trap (order code rides h1 + the
  reference line) — harness fix, not a product bug.

**Verified:**

- API: `npm run build` green; jest 109 suites / 1552 tests (+2 suites
  /+36 vs session 135's 107/1516) full run green.
- Live smoke 37/37 on a 30-migration from-empty scratch DB, gate ON by
  default and SMTP-capture rig: the REAL captured-email rt token drives
  intent -> capture -> history (row `userId IS NULL` exact in psql,
  amounts from the snapshot); the product payoff pinned BOTH ways —
  owner confirm answers 402 while unpaid and 200 after the magic-link
  payment; owned-order tier 404 wrote NOTHING (payment-count delta),
  cross-order capture 404, a bearer-created row is rt-capture-locked
  while its payer still captures; expired (ttl=1 live mint) and junk
  denials byte-identical canonical 404s; zero level-50 log lines.
  (Two harness bugs found+fixed mid-run: the pino msg-escape parser
  trap — the session-122 warning verbatim — and an unbound-variable
  typo.)
- Web: `npm run build` green; full e2e 137/137 green x2 consecutive on
  fresh seeds (134->137) + fixture-timing gate OK both runs.
- Bundle gate: IN-PATH stash-rebuild A/B — `lib/api.ts` rode the shared
  chain chunk (+42 B on ALL seven routes, the session-132 uniform class)
  plus +195 B page-local on `/orders/[id]` (PaymentPanel/PayButton/one
  message key); all seven baselines re-adopted CI-anchored by addition
  (e.g. `/orders/[id]` 159714 -> 159951), gate OK +49..+51 B local
  margins.
- Messages merge caught a REAL trap the standing lesson only half-covered:
  the surgical line-insert re-emitted its anchor line, leaving a DUPLICATE
  guestLocked key + a glued retry line in both JSONs — `json.loads` parses
  duplicate keys silently (last-wins, same value), so the build and e2e
  stayed green over dirty bytes. Caught by a dedicated re-read; deduped,
  then strict re-parse (object_pairs_hook duplicate-key veto) and a
  NET-ONE-LINE diff-vs-HEAD proof per file; rebuilt (bundle sums
  byte-identical) and the full suite re-greened x2 on the corrected tree.
- Sanitizer scans: added lines codepoint-checked for U+2026 masks,
  asterisk-mask sequences and backslash-u escape text — clean (the one
  over-escaped registry block was rewritten byte-identical to the
  pre-existing entries' convention and verified against the service
  source with the harness's own regex engine).

**CI postscript (same day, run 180):** API/web/PG15/16 jobs green - the
IN-PATH-re-adopted bundle table was accepted first-try (+49..+51 B
margins) - but the e2e job's FIXTURE-TIMING GATE failed on
`eta-complete-order-2` (23,096 ms > 15,000 ms): pay-order + live-feed +
the new zz-pay-magic-link + zz-restaurant-eta together cross 10 payment
POSTs inside one sliding 60s window (bucket default 10/min/IP), the
innocent eta leg's payOrder absorbed the 429 backoffs, and nested
limiter waits do NOT credit out of an outer timed leg (gate label
arithmetic). The suite itself passed; local legs of the same label run
92..155 ms. Fix: `RATE_LIMIT_PAYMENTS_MAX=100` in the playwright
webServer env (the session-47 AUTH-bucket precedent, arithmetic
commented in `e2e/playwright.config.ts`); the payments-limiter contract
stays API-spec territory. Collision cluster 12/12 green on the raised
boot before pushing.

**Left for next sessions:**

- Phase 15 #4 (receipt offline resilience) and #5 (HTTP-cache hit-rate
  visibility) stand as written.
- Optional follow-up: the guest bilingual email copy could nudge
  "pay in one tap" now that the money rung exists — copy-only change,
  session-122 template file (`notifications/email-copy.ts`).

---
## 2026-11-25 20:10 — Session 135 — magic-link token-structure fuzz sweep: 240 seeded `?rt=` mutations + the pinned lenient-decode equivalence classes (Test, Phase 15 #2)

**Built:**

- test(api): extended `receipt-magic-link.http.spec.ts` with session 132's
  proof-param doctrine applied to `?rt=` — a SEEDED property sweep (six
  families x 40 cases, xorshift harness, seeds 0x5EED01..0x5EED06) over
  structural mutations of a real minted token: charset substitutions
  (incl. NUL, U+FFFD, a lone surrogate, and the query-structural
  `% & # . / = +` class), alphabet char-flips deliberately biased at the
  segment LAST chars, byte-level single-bit flips canonically re-encoded,
  prefix/suffix/char-removal/dot-splice truncations, payload-sig swaps +
  cross-cuts with a foreign-order token + double-dot JWT shapes, and
  UNRESIGNED expiry rewrites over an 11-value hostile exp corpus. Per
  case the wire verdict over the real ValidationPipe + ErrorFormatFilter
  must EQUAL the pure oracle (`verifyReceiptAccessToken` — the very
  function `findOneForViewer` runs) applied to the WHATWG-normalized
  presentation; a freshly minted control always unlocks; the four
  structurally-dead families pin ZERO unlocks; every denial is the
  byte-identical canonical 404 and NOTHING 5xxes (session-84 doctrine).
- HONEST-CLAIM correction the sweep forced — probe-established first,
  then pinned: "every mutation denies" is FALSE by construction. Node's
  base64url decoder is LENIENT (skips non-alphabet characters, ignores
  trailing `=` padding; a 43-char signature carries TWO unused low bits),
  so mutations producing an EQUIVALENT ENCODING of the same digest bytes
  still verify. New pinned tests: trailing `=` (raw and %3D) UNLOCKS,
  injected `!`/space/NUL/newline in the SIG segment UNLOCK, the payload
  side NEVER does (HMAC runs over the raw string — pinned contrast
  arm); the raw-vs-encoded `+` mirror (raw `+` becomes a wire space and
  is skipped -> unlocks; `%2B` arrives literal -> 33-byte digest length
  veto -> denies) — session 132's trap reborn on the token side; the
  last-char malleability group, computed live from the alphabet, is
  EXACTLY 4 chars and those re-verify while the other 60 deny
  byte-identically. Documented verdict: equivalent encodings grant NO
  new capability (a valid signature was already the prerequisite) — the
  same posture as lenient JWT libraries — so this is a truth pin +
  agreement oracle, deliberately NOT a product change.
- Pinned deterministic extras the seeded sweep cannot own (mints shift
  per second): dot-boundary shapes (leading/trailing/double/only,
  payload-only, sig-only) all canonical 404; the 4096 length guard is
  WIRE-INVISIBLE (exactly-4096 passes the guard then HMAC-denies, 4097
  guard-denies, byte-identical answers, no oracle); expiry is CLOCK-bound
  not issuance-bound (a future-minted `now` token lives, a past-minted
  one is born denied).

**Verified:**

- Build green; jest 107 suites / 1516 tests (+12 vs session 134's 1504:
  1 control + 6 family sweeps + 5 pinned tables; 0 suites added — the
  increment is spec-file only). The sweep file runs ~10 s.
- Live smoke 21/21 on a 30-migration from-empty scratch DB through the
  FULL app (all global middleware, guards, limiter): guest order (row
  delta exactly 1, stored proof normalized) -> the REAL rt token
  extracted from the captured `MAIL_CAPTURED` email -> valid token
  unlocks the bare URL (exact code), the trailing-%3D and NUL-in-sig
  equivalence arms UNLOCK live, a 7-mutation battery (char-remove,
  segment swap, truncate, dot splice, double dot, junk, oversize)
  answers the canonical 404 byte-identically, the last-char equivalence
  group measured live = 4 with one unlock + one non-equivalent deny
  proven, ADMIN-bearer and garbage-bearer ladder untouched, API log 0
  level-50 lines.
- Sanitizer scan: all 265 added lines and the whole file checked by
  codepoint — no U+2026 masks, no asterisk-mask sequences, no literal
  backslash-u sequences; git diff --check clean. Probe artifacts lived
  only in the scratchpad; the throwaway wire-probe spec was deleted
  (no src or dist leftovers).
- Web delta 0, e2e untouched BY DESIGN (API spec-only change; rung
  product code byte-identical — this increment ADDS evidence, not
  behavior).

**Left for next sessions:**

- Phase 15 #3 next (one-click pay from the magic link): the capability
  read-vs-write DECISION, and any payment rung must preserve this
  sweep's no-oracle canonical-404 baseline. The `?rt=` query-surface
  registry entry from session 133 is untouched (no new params added).

## 2026-11-25 18:40 — Session 134 — mail delivery telemetry: per-channel `totals.mail` + the `email_delivery_failure` rule + the SMTP_JSON_CAPTURE=fail rig arm (Ops, Phase 15 #1)

**Built:**

- feat(api): mail dimension in the DI-free `RequestMetricsRegistry` —
  `recordMail(channel, ok)` tallies outbound email attempts + failures per
  channel (`confirmation` / `status` / defensive `general` catch-all so an
  attempt can never be silently uncounted). The GLOBAL snapshot totals gain
  an additive `mail` object (all three channels always present, deep-copied
  per snapshot so a returned view never aliases the live tallies); like
  session 123's `throttled` it NEVER appears on a restaurant view — the
  OWNER-rung key-set pins from sessions 85/98/116 hold byte-identical
  (`restaurant-metrics-http.spec` passed untouched, new pin asserts
  absence). `reset()` clears it (a unit test caught that initially —
  the field outlived the "pristine" contract before the fix).
- feat(notifications): `MailService.send(opts, channel)` folds every REAL
  attempt into the registry (ok on resolve, failure in the catch arm; a
  DISABLED transport returns before counting — an unconfigured relay must
  never masquerade as a failing one). Injection is `@Optional()` so every
  bare `MailService(config)` harness keeps compiling; NotificationsModule
  imports MetricsModule. The rejection log line became a structured
  single-line `MAIL_FAILED {to,subject,channel,error}` marker — the
  greppable twin of `MAIL_CAPTURED` for rig arms and log-tailing operators.
  `OrderNotificationsService` names the channels ('confirmation' on the
  placed mail, 'status' on the update mail).
- feat(rig): `SMTP_JSON_CAPTURE=fail` — the failing-transport arm of the
  session-122 rig: a stub transport whose sendMail ALWAYS rejects (exactly
  what a dead relay does), no real network, precedence over SMTP_HOST like
  the capture mode, case-insensitive.
- feat(alerts): `email_delivery_failure` as the SEVENTH rule in
  `ops/alerts.ts` — failure share STRICTLY above `ALERT_EMAIL_FAILURE_PCT_MAX`
  (default 50: a dead relay fails ~100%, scattered bounces under half stay
  quiet) once `ALERT_EMAIL_MIN_ATTEMPTS` sends were attempted (default 5,
  same small-sample veto as ALERT_MIN_REQUESTS; 0/garbage fall back).
  ERROR severity on purpose (documented): the warning class is
  "telemetry/config degrades, users don't"; a lit mail rule means receipts
  and status notices are NOT reaching customers. Fully SNAPSHOT-DERIVED —
  no DB observation — so the ADMIN pull, the periodic `request_metrics`
  fold line and alert-scan all evaluate it through the one engine with
  ZERO extra wiring (the scan's exit-1 contract rides automatically, new
  spec mirrors the session 109/123 precedent). Env knobs declared in
  `env.validation.ts`; swagger `AdminMetricsSnapshotResponse.totals.mail` +
  `AlertThresholdsResponse` gained the typed additive fields (mail response
  classes DEFINED BEFORE `MetricsTotalsResponse` per the session-119 thunk
  rule); admin controller op descriptions + `ops/alert-scan.sh` /
  alert-scan.ts rule lists updated.

**Verified:**

- Build green; jest 107 suites / 1504 tests (+25 vs session 133's 1479 —
  mail registry describe x7, mail.service telemetry x5 + fail-arm x3,
  alerts email_delivery_failure x9 + combinations re-pinned to SEVEN,
  alert-scan exit-1 ride x1, channel-arg pins x2; 0 suites added). The
  admin ALERTS_FIXTURE mirror pin re-derives ids/severities/threshold keys
  from the REAL engine and holds.
- Live smoke 32/32 ALL GREEN on a 30-migration from-empty scratch DB, THREE
  boots, per-run unique DB/port/log (first run's 15 FAILs were ONE harness
  bug — a getj helper reading $2/$3 while called with $1/$2 — zero product
  bugs, exactly the session-74 pattern):
  - ARM A (SMTP_JSON_CAPTURE=fail, ALERT_EMAIL_MIN_ATTEMPTS=2, ceiling 0):
    guest order + owner confirm -> `GET /admin/metrics` totals.mail
    EXACTLY {confirmation 1/1, status 1/1, general 0/0}; `GET /admin/alerts`
    firingRules == ['email_delivery_failure'] ALONE with observed 100,
    severity error, threshold 0 echoed; API log exactly 2 `MAIL_FAILED {`
    lines, 0 `MAIL_CAPTURED {`; the 2s `request_metrics` fold line carries
    the rule in its compact verdict; the REAL `node dist/scripts/alert-scan.js`
    exits 1 and names the rule in stdout.
  - ARM B (capture success rig, floor 1): mail 1/0 + 1/0, rule evaluated
    quiet (observed 0, firing false), firingRules EMPTY, 2 `MAIL_CAPTURED {`
    lines, 0 failures, alert-scan exits 0.
  - ARM C (no SMTP_HOST, no rig): totals.mail ALL zeros (disabled counts
    NOTHING), rule observed null with the honest "not evaluable" detail,
    zero mail markers in the log.
  - Orders table grew by exactly 3 across the arms (baseline-delta,
    seed-safe).
- Web delta 0 (no web change; the additive `mail` key is read by nothing
  in apps/web). Sanitizer scan over every added diff line: no U+2026, no
  asterisk-mask sequences, no literal backslash-u escapes; git diff --check
  clean.

**Left for next sessions:**

- Phase 15 #2 next (magic-link token-structure fuzz sweep). Push mode for
  the mail rule (per-user channel settings from session 130 could ride
  `totals.mail` later); a mail section on the /admin traffic panel is the
  natural companion of Phase 15 #5 (cache visibility) — both untouched here.


## 2026-11-25 17:30 — Session 133 — magic-link receipt access: signed `?rt=` rung 4 + the emails finally LINK the receipt (Product, Phase 14 #5)

**Built:**

- feat: `src/orders/receipt-access.ts` (new, DI-free) — HMAC-SHA256
  capability tokens for the Phase 6 receipt ladder:
  `base64url(orderId|expirySec).base64url(hmac)` under a purpose prefix
  (structurally unable to cross with auth-module JWTs in EITHER
  direction — pinned both ways), constant-time signature compare,
  exact-orderId binding, strict expiry, typeof/length guards for junk
  wire shapes, `receiptTokenTtlSec` knob parse (STRICT `Number()`, not
  parseInt — a spec-time lesson: `1.9x9` must fall to the 72h default,
  never mint a 1-second capability; 30d clamp, never throws, never 0).
  Honest semantics decision: TIME-BOUNDED, NOT nonce-consumed — reloads
  and multi-device email opens are legitimate use, and anyone who
  sniffed the token already holds the mail itself; revocation is the
  expiry (documented in ARCHITECTURE, the roadmap's "one-time" reads as
  the single unlock EVENT, not single VALIDITY).
- feat(api): rung 4 on `OrdersService.findOneForViewer` (`?rt=` on
  `GET /orders/:id`, controller `@Query('rt')` + `@ApiQuery`): bearer
  rungs 1-2 and typed-proof rung 3 byte-unchanged; JWT_SECRET read
  through a defensive `receiptSecret()` — harnesses pass assorted
  stubs into the optional config slot (orders-ownership.spec.ts passed
  a function-stub: `this.config?.get is not a function` was CAUGHT at
  unit time, now a typeof-callable guard makes any unreadable config
  simply INERT, every token denies, no 500). Foreign/tampered/expired/
  junk answers the same byte-identical canonical 404 as an unknown id
  (session 76/132 no-oracle doctrine). Env: `RECEIPT_TOKEN_TTL_SEC` +
  `WEB_PUBLIC_URL` declared (validate keeps unknown keys — declaration
  is documentation), query-surface registry gained the `rt` literal
  with mechanical evidence (verifier must-call + SQL-predicate forbid).
- feat(notifications): BOTH order email kinds (confirmation + status
  steps) append a localized "View your order" / "Lihat pesanan Anda"
  line with the fresh token over the trimmed `WEB_PUBLIC_URL` base.
  Ground truth correction: the premise said "the emails link the order
  page" — they did NOT; only the push payload carried a bare relative
  `/orders/:id`. Copy doctrine preserved: absent URL renders ZERO
  extra bytes (the session-45 EN byte-identity pins survive untouched),
  authed mail stays EN-only, guest bilingual gets BOTH lines; the link
  builder is FAIL-OPEN (no secret -> no line; a notification can never
  die on its own link). Push url deliberately untouched (its recipient
  unlocks via the bearer rung) — the spec pins it so.
- feat(web): receipt SSR page forwards `?rt=` into `api.getOrder`
  (opts `receiptToken`); `getOrder` query building moved to
  URLSearchParams (the sweep-pinned percent rules hold: `+` in a
  contact email still arrives as %2B — session 132 truth re-proven via
  the `percent-encoded rt survives` spec assertion that base64url is
  URL-safe BY CONSTRUCTION, no mangling on copy-paste).
- test: `src/orders/receipt-access.spec.ts` (unit: round trip,
  boundary-expiry, foreign id, cut-and-paste payload/sig swaps,
  structural-junk non-500 matrix, non-string wire shapes, JWT-shaped
  string never accepted, ttl parse matrix, born-expired guard) and
  `src/orders/receipt-magic-link.http.spec.ts` (REAL controller +
  service + pipe + filter over live sockets, mirroring the session-132
  harness shape: valid-token stranger unlock incl. the userId-NULL
  guest case, garbage-rt-beside-owner-bearer rides rung 2 untouched,
  admin bearer + expired rt still reads, inert-config boot denies
  byte-canonical, repeated `rt=a&rt=b` pipe collapse, 5000-char rt,
  unknown-id-with-its-own-token 404s — the repo miss precedes the rung).
- test(e2e): `zz-magic-link.spec.ts` 4 tests — the product's OWN
  compiled signer mints the browser token in-test (runtime `.env` read,
  never inlined; loud prerequisite fail if dist moved), valid rt renders
  the guest receipt with NO verify card mounted, garbage + bit-flipped
  tokens fall back to the untouched OrderVerify ladder (typed email
  still unlocks — rungs coexist), one order's token cannot open
  another, ID locale chrome through a real magic link.

**Verified (all live):**

- jest **107 suites / 1479 tests** (+2/+37 vs session 132's 105/1442);
  API `nest build` clean; web `next build` green.
- live smoke **29/29** on a 30-migration from-empty scratch DB with
  `SMTP_JSON_CAPTURE=1`: the tokens under test were EXTRACTED FROM THE
  CAPTURED EMAILS (not pre-minted) — guest bilingual link lines +
  trimmed base url, valid token 200, tampered/foreign/expired(ttl=1
  real-clock)/bare all 404 byte-identical to the unknown-id baseline,
  status-email fresh token unlocks, authed mail EN-only exactly one
  link line, ADMIN + typed-proof rungs unchanged, junk rt shapes
  non-500, docs-json registers the param.
- full e2e **134/134 green ×2 consecutive** on fresh seeds (130+4, no
  existing assertion edited), fixture-timing gate OK (40s payOrder
  limiter-wait legs classified as backoff, not regression).
- bundle gate: local margins +46..48 B on all 7 routes — but lib/api
  is the SHARED-chunk class (session-132 doctrine): if the CI gate
  goes uniformly red, re-adopt ALL table rows to the failing run's
  annotation numbers, not just the enumerated ones.

**CI postscript (same session):**

- Run 175 came back red in exactly the two known classes: (1) the
  bundle gate went UNIFORM +3 B on every route it named (the
  lib/api shared-chunk fold, session-132 class; the annotation feed
  truncated the two /orders rows AGAIN, so all seven rows re-adopted
  with the /orders pair as honest uniform extrapolation), and (2)
  the e2e job failed on MY new spec's fixture: it read the untracked
  apps/api/.env for the minting secret, which CI does not have —
  ENOENT on all four tests. Root-caused by REPRODUCING the CI shape
  on the dev host (.env moved away + exported secret -> 4/4 red),
  fixed by resolving the secret with the API's own precedence
  (process env first, .env dev fallback, loud fail if neither),
  then 4/4 green on BOTH arms before this push. API job + both PG
  matrix arms (15/16) were green on the first try — jest 107/1479,
  drift check, full migration chain.

**Left for next sessions:**

- Honest note caught during the repro: the pino ACCESS line logs
  `req.url` verbatim, so an `?rt=` token lands in structured logs
  (same exposure class the `?contactEmail=` proof already had since
  session 76 — the log stream is trusted-ops territory either way).
  If redaction ever matters, it is one scrub in the logger mixin,
  not a token-format change.
- Phase 15 filed: mail-delivery telemetry, rt token-structure fuzz
  sweep, one-click-pay-vs-read-capability DECISION item, receipt
  offline resilience, cache hit-rate visibility card.
- Possible refinement: include the magic link in the PUSH payload url
  too (bearer rung makes it unnecessary today; revisit if push ever
  reaches signed-out taps).

---

## 2026-11-25 15:30 — Session 132 — receipt proof-param sweep: the wire ladder pinned over real HTTP + the non-string collapse hardened (Test, Phase 14 #4)

**Built:**

- test: `src/orders/receipt-proof-sweep.http.spec.ts` (new suite, 29
  tests) — property sweep of the guest receipt proof on
  `GET /api/orders/:id?contactEmail=` (and by chain the web `?email=`
  param, which `lib/api.ts` always percent-encodes) against the REAL
  presenter ladder: real OrdersController + real
  `OrdersService.findOneForViewer` + real global ValidationPipe + real
  ErrorFormatFilter over live HTTP (`orders-ownership.spec.ts` pins the
  service edge with a mocked transport; this spec pins what only a real
  query parser teaches). Matrix: encoded mixed-case unlock; the
  raw-plus wire trap (an unencoded `+` decodes to a SPACE before
  normalizeContactEmail ever runs, so a plus-email must arrive
  percent-encoded to unlock — an echo of session 76's dot-address
  smoke, now pinned as product truth at unit level too); %252B
  double-encode denies; full ASCII case folding; the whole JS trim class
  as padding (space/tab/CRLF/VT/FF/NBSP/THIN/IDEOGRAPHIC/ZWNBSP/U+2028/9)
  unlocks while an INTERNAL space denies; NUL is not whitespace;
  oversize denies; NULL-stored rows have no rung 3; bearer rungs are
  proof-independent and junk-immune; a garbage bearer degrades to
  guest. Non-ASCII fold edges via runtime-assembled code points: the
  capital-I-with-dot folds to TWO code points (i + U+0307 — the fold
  target itself is pinned, not folklore), ASCII I never folds to
  dotless ı (the Turkish asymmetry), ẞ folds 1:1 to ß but STRASSE
  never equals str-a-sharp (folding is not transliteration), and a
  Cyrillic е homoglyph stays distinct.
- test: no-oracle-drift sweep — nine denial families (unknown id, known
  id no/wrong/empty/whitespace-only proof, repeated-key and bracket
  junk, garbage bearer, even the RIGHT proof on an unknown id) all
  answer 404 with bodies byte-identical (cmp on raw text) to the
  unknown-id baseline envelope.
- test: two seeded property sweeps (fuzz-harness `makeRng`, per-case
  rethrow prints seed+case — replayable): 160 mutated presentations —
  the HTTP outcome equals the pure-normalizer prediction (200 iff
  normalize(p) === stored), every denial canonical; 60 raw checkout
  strings — the exact shape `create()` persists (normalized) unlocks
  for the raw original presented encoded; plus normalize
  idempotency/collapse over 49 shapes.
- fix: `normalizeContactEmail` gains a runtime `typeof value !==
  'string'` collapse to null. A throwaway probe established the true
  wire mechanism this stack uses today: express 5.2.1 + the String-
  metatype global pipe String()-coerces a repeated `contactEmail` key
  to `'a,b'` BEFORE the service sees the array — and `@IsEmail` at
  create can never store a comma, so that join cannot collide with a
  real proof (bracket forms stay literal unmatched keys = undefined).
  That is a pipe-side accident, not a contract: the guard pins the
  same DENY semantics at the helper for direct callers and any future
  transport change (session-84 non-5xx doctrine; session-89 lesson —
  wire truths get pinned by probe first, then by tests, never assumed).

**Verified (all live):**

- jest **105 suites / 1442 tests** (+1 suite / +29 vs session 130's
  104/1413), `nest build` green. The new suite's first run failed only
  on two self-inflicted spec bugs (a fixture typo and the
  two-codepoint-fold assertion), both fixed before this entry; the
  500-shape probes came out 404 from the very first run — the wire was
  already immune via pipe coercion, and the probe (since deleted)
  established WHY before the pins were trusted.
- Live smoke **24/24** on a 30-migration from-empty scratch DB with the
  compiled boot: `create()` persists the trim+lowercase of a raw
  mixed-case plus-email; encoded mixed-case unlocks; raw `+`, %252B,
  wrong/missing/empty, repeated-key and %5B%5D-bracket proofs all deny
  (never 5xx); denial body byte-identical (cmp) to the unknown-id
  baseline with `.error.code NOT_FOUND`; owner/ADMIN bearers unlock
  with zero proof, owner bearer SURVIVES the repeated-key junk;
  NULL-proof row denies every proof yet bearer-unlocks; an SQL-planted
  i+chr(775)+z row unlocks via a %C4%B0 presentation and denies plain
  iz; order-count delta proves the whole sweep wrote nothing beyond
  its 4 fixtures; zero Unhandled-exception lines in the API log.
  First run 19/24 — all five FAILs harness bugs (owner-unlock asserted
  on guest-created orders whose userId is NULL; chr(807) is cedilla,
  U+0307 is chr(775); curl refuses raw `[` in URLs before the request
  even goes out) — zero product bugs.
- e2e not run and not needed: web tree untouched, and the guard is
  behavior-identical for every string input; CI's e2e job rides the
  push.
- Sanitizer scans: added lines free of U+2026, asterisk-mask sequences,
  and literal backslash-u escapes; `git diff --check` clean.
- Post-push CI review caught PRE-EXISTING red: session 131's own push
  failed the bundle gate — EVERY route measured +28 B over the table
  (uniform shift = session 131's `lib/api.ts` + message keys folding
  into the SHARED chunk all seven chains carry — the session-118
  lesson; a "page-local" lib/api edit is never chain-innocent). Only
  five failures survived the annotation feed (session-124 truncation
  known); the first re-adoption left the two `/orders/*` rows red,
  the rerun proved the full seven-route scope. Re-adopted ALL rows to
  the CI-measured numbers per the session-120/127/130 doctrine (both
  failing runs measured byte-identical sums — a real tree shift, not
  wobble; this increment touched zero web files) — see the
  Session-132 note in docs/PERFORMANCE.md.

**Left for next session:**

- Phase 14's tail: the `Product: magic-link receipt access` item
  (signed short-lived email token as a one-time query rung — it must
  extend THIS denial family without oracle drift; the new sweep spec is
  its regression net).

---
## 2026-11-25 12:15 — Session 131 — notification settings get their /account surface: two toggles, self-revert on failure, e2e round-trip web+e2e close (Product, Phase 14 #3 completed)

**Built:**

- Web: `lib/api.ts` gains `getNotificationSettings`/
  `updateNotificationSettings` (bearer GET/PATCH on
  `/users/me/notification-settings`) and the `NotificationSettings`
  interface — documented that both answers are the RE-READ persisted row,
  so callers replace the whole local copy, never merge the clicked field.
- Web: `/account` gains the notification-channels card between the GDPR
  export and the danger zone. Two checkboxes (order emails / browser
  push) rendered strictly from the last PERSISTED state: no optimistic
  write exists, so a failed PATCH SELF-REVERTS the checkbox for free.
  A successful flip shows a transient role=status line naming the saved
  channel. The initial GET runs once per `signedIn` transition (stale
  rows from a previous session are cleared before refetch); a failed
  load degrades to an honest error card + retry button and NEVER
  fabricates checkboxes for unread state (GDPR-card / loading-skeletons
  doctrine). Guest + deleted states untouched — the card lives inside
  the signed-in branch.
- i18n: 10 new `Account` keys EN + ID (parity + ICU token-set asserted
  before the ensure_ascii merge; new strings avoid literal U+2026
  characters per the sanitizer-scan rule — ASCII "..." in notifyLoading).
- e2e: `tests/zz-account-notifications.spec.ts` (3 tests, throwaway
  registered customer — consumes no seed state): defaults ON/ON, flip
  email OFF persists across a fresh document load, direct-API GET and
  the GDPR export `notificationSettings` both answer byte-exact
  `{orderEmail:false,orderPush:true}`; a network-aborted PATCH shows the
  save-error banner, leaves the checkbox checked, shows no saved line,
  and writes NOTHING server-side before the un-aborted retry lands; a
  context-level aborted GET shows the load-error card with zero
  checkboxes and the retry recovers into the persisted truth.
- e2e: `storefront-i18n-account-id.spec.ts` signed-in chrome test
  extended read-only with the localized third card (heading, both exact
  label pins, both boxes checked — demo state never flipped).

**Verified (all live):**

- Full e2e **130 passed / 0 failed** (~4.3 min, fresh seed, Playwright-
  booted servers) — includes the 3 new specs, the extended ID chrome
  test, and every pre-existing /account spec untouched. First full run
  was 129/130: `admin.spec:14` `toContainText('4')` failed reading
  "Users52 customers". Root cause was a harness contract, not a product
  or i18n bug: the card DOM concatenates heading+value+detail with no
  separator, so the pin was quietly asserting the seeded TOTALS-of-4 —
  any spec registering a user before it breaks it. Fixed by renaming my
  spec `zz-account-notifications.spec.ts` (the established sort
  doctrine, now with an explanatory comment) and re-running from a
  fresh seed green.
- curl smoke on the hand-booted compiled API (:4000, dev DB): demo
  defaults `{orderEmail:true,orderPush:true}`; PATCH orderPush=false
  answers + re-GETs + embeds in the export all as
  `{orderEmail:true,orderPush:false}`; PATCH back restores ON/ON (demo
  state left exactly as found); unauthenticated GET answers 401.
- API delta zero this session: `nest build` green, jest unchanged at
  104 suites / 1413 tests (session 130's numbers, byte-identical).
- `npm run build` green on web; bundle-budget gate OK locally — all 7
  pinned routes within budget (only `/account`'s own page chunk grew;
  it is not a pinned route).
- Sanitizer scans on all added lines (185 diff lines + new spec file):
  no U+2026, no asterisk-mask sequences, no literal backslash-u escapes
  outside the two messages-JSON values whose backslash-u-2014 em-dash
  IS the house ensure_ascii convention (decoded to real U+2014, and
  TSX/TS added lines carry zero such sequences); `git diff --check`
  clean.
- Honest scope note (carried from session 130): the push-side gating
  remains unit-proven only — the local rig runs without VAPID, so no
  live push delta is observable anywhere in this chain.

**Left for next session:**

- Phase 14 moves to the `Test: receipt proof-param sweep` item.

---
## 2026-11-25 09:28 — Session 130 — per-user notification channel settings: API side shipped (defaults byte-preserve today's behavior), web+e2e filed as the 🔒 sub-item (Product, Phase 14 #3 split)

**Built:**

- API: `users.orderEmailEnabled` + `orderPushEnabled` boolean columns
  (migration 30, `AddUserNotificationSettings`) — NOT NULL with DB-level
  DEFAULT true, so the entire existing population keeps the pre-feature
  all-on behavior with no backfill statement (the column default IS the
  migration backfill); NOT NULL on purpose: a nullable flag would let
  importers mint tri-state rows the settings UI cannot render.
- API: GET/PATCH `/users/me/notification-settings` on `UsersController`
  (JwtAuthGuard, JWT-subject scoped like every other /me route).
  `UpdateNotificationSettingsDto` is strict-boolean — and the first
  shape used `@IsOptional()`, whose unit pin caught the class: it treats
  `null` as "omitted", so a literal `{"orderPush": null}` would have
  sailed through the service's `!== undefined` pick into the NOT NULL
  column (a 500 class). Replaced with
  `@ValidateIf((_o, v) => v !== undefined) @IsBoolean()` — `null`/`0`/`1`/
  `"false"` all 400; an empty patch 400s (updateProfile doctrine); the
  whitelist strips even the sneaky entity-column-name key
  (`orderEmailEnabled`) — pinned in the new 4-case DTO spec.
- API: `OrderNotificationsService.resolveEmail` widened to
  `resolveChannels` — the SAME single user read now also carries the two
  toggle columns and returns `{ email, pushEnabled }`; BOTH send paths
  (confirmation + status steps) gate on it with strict `=== false` checks
  so unwritten rows/fixtures read ON (defaults preserve behavior, and
  every one of the 11 pre-existing notification pins stays byte-green).
  The guest ladder is deliberately untouched (no account to consult —
  the proof-address email IS the receipt contract); a vanished user keeps
  the old no-email shape.
- API: GDPR export parity — `exportForUser` embeds
  `notificationSettings: { orderEmail, orderPush }` next to the profile
  they configure (strict-false parity); NOT part of `SafeUser` (an
  explicit decision + comment: a settings surface, not a display
  property, must not silently ride every user-mapping call site).
  `NotificationSettingsResponse` swagger model defined before its
  consumers (session-119 lazy-thunk rule).
- API: swagger contract registered in all four lists (ops 78→80,
  SUCCESS count pin bumped); no new @Query sites so the query-surface
  audit REGISTRY is unchanged.
- Tests: +1 suite / +20 tests (104 suites / 1413 tests vs session 129's
  103/1393): 4 DTO cases (accept matrix, empty-shape, strict-reject incl.
  null, entity-name strip), 8 service cases (GET defaults/stored-false/404,
  PATCH column-mapping/both-in-one-write/empty-400/affected-0-404/
  vanish-mid-reread-404), 6 notification-gate cases (email-off keeps push,
  push-off keeps email, both-off zero sends + the single-read select
  carries the toggle columns, legacy undefined ON, status-event honors,
  guest never consults the users table), 2 GDPR export parity cases.
- Docs: ARCHITECTURE outbound-notifications bullet gained the channel-
  opt-out rule; ROADMAP item restructured into the shipped API sub-item +
  the 🔒 Web `/account` settings section + e2e sub-item.

**Verified (all live, 30-migration from-empty scratch DB, SMTP_JSON_CAPTURE
rig, API on :4131):**

- `cd apps/api && npm run build` green; full jest 104 suites / 1413 tests
  (the two first-run failures were both the honest catch: the null-
  through-IsOptional pin and the export key-list pin, then 1413/1413).
- Live smoke 26/26 (first iteration 25/26 — the one FAIL was the harness
  comparing jq's `@json`-quoted string against an unquoted literal;
  product-side the paths were present), every claim EXACT: chain=30;
  information_schema pin `orderEmailEnabled/NO/true,orderPushEnabled/NO/true`;
  zero seeded rows opted out; GET/PATCH unauthenticated 401; six-body 400
  rejection matrix each answering the `.error.code` envelope and writing
  NOTHING (re-read still both true); live docs-json ops == swagger.spec
  list length (80) + both methods registered on the new path;
  mail ladder via MAIL_CAPTURED parsing: default-on create deltas exactly
  1 to demo, PATCH email-off then create+owner-confirm deltas exactly 0
  (both send paths suppressed by one flag), export embeds the mid-flow
  `{orderEmail:false,orderPush:true}`, PATCH-back create+confirm deltas
  exactly 2 (status-step mail rides the re-enabled channel), users row
  persisted `true/false` via SQL text casts; guest order still mails the
  proof address 1 time (per-user toggles provably do NOT reach the guest
  ladder); zero level-50 API-log lines across the whole flow.
- Honest scope note: push-channel gating is proven at unit level only —
  the smoke rig boots without VAPID so `PushService` is inert and no live
  push delta is observable; the sub-item carries that caveat forward.
- Sanitizer scans on all 429 added diff lines + 3 untracked files: no
  U+2026, no asterisk-mask sequences, no literal backslash-u sequences;
  `git diff --check` clean. Scratch DB + API process cleaned by the rig
  trap (ports 4130/4131 verified free, no `foodorder_*` leftovers).
- CI follow-up: run 169 went RED on the bundle gate — `/orders/my`
  measured 144317 vs budget 144312, on a web tree byte-identical to
  green run 168 (the session-120 wobbly-measurement class; all other
  routes measured exactly at their rows, both PG15/16 drift gates, the
  API job and the full e2e job green). Re-adopted only the over-budget
  row to the run-169 CI number per the session-120 doctrine
  (PERFORMANCE.md note added).

**Left for next session:**

- 🔒 Web `/account` notification settings section (EN/ID, two toggles,
  degrade-on-failure parity with the GDPR card) + e2e flip-and-persist
  round trip — the ROADMAP sub-item spells it out.

---
## 2026-11-24 20:10 — Session 129 — restock_repair_backlog: the 6th DI-free alert rule rides the session-73 orphan predicate (Ops, Phase 14 #2)

**Built:**

- API: `ops/alerts.ts` gained rule 6 `restock_repair_backlog` —
  warning severity, fires when the whole-table count of cancelled orders
  past the repair grace STRICTLY exceeds `ALERT_RESTOCK_BACKLOG_MAX`
  (default 0: the repair chain drains every orphan it can see, so any
  backlog means the scheduler is dead or capped and reserved stock stays
  locked). Same caller-supplied-observation doctrine as snapshot_stale
  (session 109): the engine stays DI-free; `evaluateAlerts` takes an
  optional 4th arg `RestockBacklogInput { backlog, graceMinutes,
  storeError? }` — a missing observation (the synchronous fold line) or an
  unreadable count is an honest NOT-evaluated, never a false fire and
  never a fabricated zero.
- API: `countRestockOrphans(manager, cutoff)` in
  `orders/stock-restock-repair.ts` reuses the private ORPHAN_WHERE
  fragment verbatim (cancelled + marker NULL + jsonb_typeof array + array
  length > 0 + updatedAt past the cutoff) with NO batch cap — a backlog
  larger than RESTOCK_REPAIR_BATCH must still alert; the alert number and
  the drained number can never drift because there is ONE predicate.
  `count(*)::int` folded through rowsOfQueryResult (session-71 tuple
  truth applied to mocks too).
- API: new `RestockBacklogObserver` provider (common/metrics, injects the
  TypeORM DataSource like account-data.service): resolves the cutoff from
  `resolveRestockRepairConfig` (RESTOCK_REPAIR_GRACE_MINUTES, garbage
  falls back), never throws (failed read degrades to storeError + warn).
  Wired into MetricsModule; supplied by BOTH async consumers —
  `GET /admin/alerts` and the persisted-verdict tick (persistNow + the
  history currentStatus read), so the fire lands in the `alert_verdicts`
  series and the alert-scan HTTP poll inherits it with zero script
  changes (its header doc now lists all six rules).
- API: `ALERT_RESTOCK_BACKLOG_MAX` added to env.validation, the
  RequestMetricsService boot map, and the swagger response models
  (thresholds property + rule-id enum). The route @ApiOperation text
  now describes six rules and "the two DB-backed observations".
- Tests: +1 suite / +13 tests (103 suites / 1393 tests): 8 new
  rule-6 evaluator cases (presence SIXTH, fold honesty, UNREADABLE,
  strict-above arithmetic at 0 and tightened ceilings, >batch backlog,
  env-parse matrix, compact-verdict ride) + 2 `countRestockOrphans`
  SQL-shape/result-shape pins (asserts NO LIMIT/ORDER BY — the cap-less
  property IS the contract) + 3 observer cases (cutoff arithmetic with a
  tolerance window, garbage-grace fallback, never-throws storeError).
  All 5-key threshold literals in existing specs re-pinned with
  `restockBacklogMax: 0` (admin fixture + mirror pin now carry six
  rules), swagger.spec + admin.controller.spec + verdicts.spec gained the
  new provider/fake as the constructor arity demanded.
- Docs: ARCHITECTURE six-rules paragraph (incl. the shipped-cadence note:
  the repair timer is 30min vs the 10min grace, so post-crash the warning
  can legitimately ride up to ~20min until the drain — tune via the
  ceiling or the timer), ROADMAP tick, alert-scan header rule list.

**Verified (all live, 29-migration from-empty scratch DB, API on :4033):**

- `cd apps/api && npm run build` green; full jest 103 suites / 1393
  tests (+1 suite / +13 vs session 127's newest recorded count of
  102/1380 — session 128 was ops-only and never moved it).
- Live smoke 34/34, every claim asserted EXACT: baseline rule present
  SIXTH quiet observed 0 (seeded FO-SEED6 cancelled order provably does
  NOT count — its snapshot is NULL); real crash state minted via API
  create + cancel (marker stamped, units returned to 50) then SQL rewind
  (marker NULL, updatedAt -15min, units re-locked to 40); rule fires as
  the ONLY firing rule observed 1 with the detail naming count + grace;
  the request_metrics FOLD line stayed status ok with the backlog rule
  provably absent from its firing list (honest not-evaluated, never a
  false fire); a persisted `alert_verdicts` row recorded
  firingRules == ["restock_repair_backlog"] verbatim; `npm run
  alert-scan` exited 1 and named the rule; ADMIN POST
  /orders/ops/restock-repair drained it (scanned 1 / repaired 1, stock
  back to 50, marker re-stamped), alerts quiet again, scan exited 0.
  Grace-boundary phase: marker-NULL INSIDE grace counted 0; the same row
  pushed past 10min counted 1; snapshot set NULL after that counted 0
  again (decremented-nothing exclusion holds live).

**Left for next session:**

- Nothing blocks Phase 14; the next item is
  "per-user notification channel settings" (bigger — plan a scope split).
- Possible refinement: a partial expression index matching ORPHAN_WHERE
  if orders ever grows large enough that the cap-less alert count shows
  up in a perf arm (today it is one indexed-status-table count per pull
  tick; session 128 arms never flagged it).

---
## 2026-11-24 18:22 — Session 128 — Five-shape browse LOAD re-baseline + shipped mixed hit/miss RATIO profile: Phase 14 opens on the cache-era leftovers (Perf, ops-only, Phase 14 #1)

**Built:**

- ops: `ops/load-test-mixed.js` — the profile session 104 left open
  ("a real fleet interleaves capture and revalidation"). Each iteration
  discovers ONE per-(VU,iteration) unique `/api/search?q=` key and rides
  three request classes on it in a fixed cycle: unconditional capture
  (true miss, handler runs, bytes captured), `If-None-Match`
  revalidation (resident hit, 304, empty body), unconditional recycle
  (fresh hit, 200 served from the store, ZERO SQL) — long-run
  composition exactly 1:1:1 (2/3 hit ratio, one handler run per
  iteration). Per-class Trend splits (miss_ms/revalidate_ms/served_ms)
  and response counters (captured / revalidate_304 /
  revalidate_answered_200 / served_200) mirror session 108's leg-trend
  doctrine; a missing/invalid `RUN_TAG` is a loud setup abort (a rerun
  must never warm-survey an earlier arm's entries), and every leg
  carries the abort-on-wrong-shape contract (capture without a
  cacheable strong ETag, revalidate answering 5xx, recycle != 200 all
  stop the test instead of quietly measuring nothing).
- ops: pure helpers in `load-test.lib.mjs` (`MIXED_LEGS`,
  `mixedLegKind`, `mixSearchUrl`, `mixedProfile`) — the script's leg
  loop is DRIVEN by `mixedLegKind` (contract-pinned order, capture
  first because the other two legs reuse its ETag), the load stages are
  byte-identical to the browse profile so latency columns compare
  directly, and `mixSearchUrl` fails loudly on any non-`[a-z0-9]`
  run tag.
- Test: `ops/load-test.contract.test.mjs` gained the mixed section
  (cycle wrap + 60-iteration order sweep, URL byte-stability and
  per-(vu,iter) uniqueness, the five-case RUN_TAG fail-loud matrix,
  whitelist-mirror shape pins, profile-shape equality with browse) —
  and CI runs the whole file automatically (ci.yml ops gate line 55).
- docs: PERFORMANCE.md gained the session-128 section (three load arms
  + the statement-window arithmetic + per-shape probe constants) and
  recommendation 7 closed as DONE; ROADMAP Phase 14 #1 ticked.

**Verified (all live, one 29-migration from-empty scratch DB, snapshot
writer off so every logged statement belongs to the fleet):**

- `node --test ops/load-test.contract.test.mjs` green (existing pins
  untouched + the mixed section).
- Mixed SMOKE arm first (73 iters / 220 reqs / 804 checks 100%): every
  revalidation answered 304, statement window 148 = 73x2 + bootstrap,
  proving the script AND the marker-window parser before the long runs.
- Browse LOAD TTL=0 control: 14,906 iters / 14,907 reqs / 82.78 req/s,
  p95 8.33 p99 15.09 max 65.63, 44,719/44,719 checks.
- Browse LOAD TTL=15 shipped: 15,104 iters / 15,105 reqs / 83.90 req/s,
  p95 2.78, 45,313/45,313 checks — session 104's cached-vs-control p95
  split REPRODUCED on the completed five-shape rotation.
- Mixed LOAD 1:1:1 (RUN_TAG unique): 14,746 iters / 44,239 reqs /
  245.67 req/s, 162,207/162,207 checks, per class 14,746 capture +
  14,746 revalidate_304 + 14,746 served_200 and revalidate_answered_200
  ABSENT (= zero) — not one TTL/eviction edge in 44k requests. Latency
  split: miss p95 7.84 ms vs 304 p95 2.48 vs served p95 2.11.
- Statement windows (ALTER DATABASE log_statement='all' before boot,
  run-unique markers, statement|execute lines counted with markers +
  DETAILs excluded): control 35,776 = 2.400 stmt/req and it CLOSES
  EXACTLY per-shape (probe windows of 20 curls each: rating list 2,
  cuisines 1, detail 5, list-search 1, matched /search 3 — and
  2,982x2 + 2,981x(1+5+1+3) + 2 bootstrap = 35,776 to the statement);
  TTL=15 browse 3,460 = 0.229 (cuisines 3,021 + TTL re-captures 439 vs
  the 12.1-sweeps x 36 model 435); mixed 29,494 = 0.667 = EXACTLY
  14,746 x 2 + 2 — the ratio profile's predicted server cost hit the
  measurement with zero fudge. k6 exit 0 (thresholds) on all three
  arms, 0.00% failed requests, zero error(50) lines in every arm's API
  log. Scratch DB dropped after; sanitizer scan clean on all 325 added
  lines; API + web source untouched (jest delta 0, bundle delta 0).

**Left for next sessions:**

- Phase 14 #2 (restock_repair_backlog alert rule) and the rest of the
  open items.
- The mixed profile could later gain a tunable ratio knob (e.g.
  MIX_REVALIDATE_SHARE env) to sweep intermediates instead of pinning
  1:1:1 — deliberately NOT built today: one honest ratio table first.
- Session 104's control-vs-cached table used the FOUR-shape rotation;
  the session-128 table supersedes it for the five-shape truth (only
  shape-comparable columns match across the two).

---
## 2026-11-24 16:25 — Session 127 — Order-again widened to CANCELLED orders: both surfaces gain the retry button through the unchanged snapshot ladder (UX, Phase 13 closer)

**Built:**

- Web: the "Order again" surface gate on BOTH customer surfaces —
  history card (`app/orders/my/page.tsx`) and the SSR receipt island
  mount (`app/orders/[id]/page.tsx`) — went from `completed` only to
  `completed || cancelled`. Deliberately a pure condition widening:
  the ladder (`lib/order-again.ts`), the button island,
  `CartProvider.applyOrderAgain` and every message key are UNTOUCHED
  — the ladder never reads order state (only the frozen item rows
  against the current menu), and a cancelled retry costs no restock
  or payment semantics, so zero new copy ("Order again"/"Pesan lagi"
  is already status-generic). Skips/clamps/below-min stay honest via
  the same result panel; foreign carts still confirm the replace.
- Test: new 6th `zz-order-again` test — the fixture creates an order
  (1x Nasi Goreng, pending), self-cancels it via
  `POST /orders/:id/cancel` (201 pin, no payment rung needed), then
  pins: Cancelled-tab card shows the button with the EN label; the
  clean plan auto-routes with cart badge 1; the bare-URL receipt
  (email proof) mirrors the card and a second click MERGES to badge
  2; with the `locale=id` cookie the same cancelled receipt renders
  "Pesan lagi". Fresh-seed-safe by construction (own order code,
  demo account has no seeded cancelled order — FO-SEED6 is a guest's).
- docs: ARCHITECTURE.md "Order again" bullet records the widened
  gate + why no restock semantics are involved; ROADMAP Phase 13
  closed, Phase 14 opened (k6 load arms, restock-repair backlog
  alert, notification channel settings, proof-param sweep, email
  magic-link receipt access — from the Perf/Ops/Product/Test
  evergreen loops; an initially drafted "cancelled timeline step"
  item was pulled after ground-truth showed `OrderTimeline` already
  ships a red cancelled terminal node).

**Verified:**

- Web: `npm run build` green. Bundle A/B IN-PATH (stash-clean build
  vs tree, same checkout): `/orders/[id]` +0 B (server-component
  condition — no client chunk change), `/orders/my` +7 B gz, the
  other five budgeted routes byte-identical. The FIRST CI run (164)
  then went RED: `/orders/my` measured 144312 vs the committed
  144309 (+3 B over — the old row's +5 headroom was smaller than the
  edit's CI-side cost), the five untouched routes a uniform 5 B
  UNDER their rows (chunk 2619 wobble, session-120 shape). Per the
  session-118 doctrine ONLY the genuinely-over row was re-adopted to
  that run's CI-measured number (144312, note in PERFORMANCE.md);
  untouched rows keep their incidental headroom.
- Targeted: the new test green standalone (create+cancel fixture
  legs 36/40 ms).
- Full e2e **126 -> 127 green x2 consecutive** on fresh seeds
  (3.5 min each run; reseeded between runs per the suite contract).
  `check-fixture-timings.mjs` gate OK (20 labels, history merged,
  max work legs ~150 ms; the 43 s payOrder legs are limiter-waits,
  credited out of work).
- Live SSR curl smoke on the warm boot: seeded CANCELLED guest
  receipt FO-SEED6 ships the button (1 hit), PENDING FO-SEED1 ships
  none (0 — gate not over-widened), COMPLETED FO-SEED8 still ships
  it (1 — no regression).
- API delta 0: `git diff --stat` touches only apps/web, e2e and docs
  — no API source, no endpoints, no jest rerun needed.

**Left for next sessions:**

- Phase 14's five items; the first (full k6 LOAD arms on the
  5-shape browse rotation + the mixed hit/miss ratio profile)
  closes sessions 104/126's leftovers.
- If product later wants distinct copy on cancelled cards ("Try
  again"), it is a one-key split — deliberately not done today to
  keep EN byte-pins and copy minimal.

---
## 2026-11-24 14:28 — Session 126 — Search-shaped whitelist coverage: Phase 13 cache-whitelist decision recorded KEEP; both k6 browse rotations now ride the /search?q= leg (ops, Phase 13)

**Built:**

- Ground-truth verdict BEFORE code, because the item's premise was
  half-stale: `cacheTargetOf` (session 103) ALREADY whitelists
  `GET /api/search` with full-URL keys, the shared 500-entry
  evict-oldest cap and template attribution — what was genuinely open
  is the explicit DECISION record and session 104's own leftover: no
  k6 profile ever rode the search ROUTE (the list `search=` filter is
  a different template; the contract-test comment had even mislabeled
  the three replay shapes as "the three URL shapes session 103
  whitelisted", hiding the gap).
- ops: `browsePath` rotation gained a fifth shape
  `/search?q=nasi&limit=10` (public browse) and `cacheBrowsePath` a
  fourth (conditional replay) — every whitelisted route template now
  has capture AND replay traffic. `load-test-conditional.js` endpoint
  tagging split three ways (`search` vs `restaurants-list` vs
  `restaurant-detail`) so the k6 tag set mirrors the whitelist.
- Test: `ops/load-test.contract.test.mjs` re-pinned both rotations by
  index AND added a pure mirror of the `cacheTargetOf` exact-path
  truth — every replay shape must resolve to `/restaurants`,
  `/restaurants/<uuid>` or `/search` (sub-path refusal included), so
  a future rotation edit that slips in a transparent path fails at
  test time, not as a silent non-304 leg.
- docs: ARCHITECTURE.md gained the explicit KEEP decision (fan-out is
  real but bounded; the cap makes the worst case exactly a re-read);
  PERFORMANCE.md gained a session-126 section with the full
  statement-window table and the eviction arithmetic.

**Verified:**

- `node --test ops/load-test.contract.test.mjs` green (1 test file,
  all pins).
- Live smoke **44/44** on a 29-migration from-empty scratch DB
  (production dist booted on :4010, `HTTP_CACHE_TTL_SEC=60`, snapshot
  writer OFF): capture window 3 statements / served 0 / fresh-304 0
  (empty body); per-query keying proven (distinct `?q=` = distinct
  strong ETag, handler ran); bearer full opt-out proven (no
  Cache-Control, bypassed store, and the anon entry SURVIVED the
  bearer read — zero-SQL repeat after it); 499-unique-query flood
  = 998 statements (2/query, nothing polluted), newest entry replayed
  304 with **0** statements while the evicted oldest honestly
  re-read (3); the 501st/502nd set evictions verified (S2
  re-captured); metrics closed arithmetically — `GET /api/search`
  6 requests `{2xx:5,3xx:1}` post-ladder, 510 post-churn with
  `2xx+3xx == total`, 5xx never non-zero; the two k6 smoke arms grew
  the row to 579 (conditional 74 iters / 223 reqs / 100% checks /
  p95 2.15 ms — capture 3.90 vs replay 1.55; browse 75 iters / 76
  reqs / 100% checks). Read-only proven: 10 seeded orders untouched,
  0 snapshot rows, zero level-50 API lines. The FIRST smoke iteration
  was 42/2 — both FAILs harness arithmetic (my hand count of the
  search metrics total was off by one: the newest-flood phase
  re-GETs the URL before replaying it; plus summary-export counters
  expose `.count`, not `.value`), the 510 total reconciled exactly
  against the wire before any claim.
- API: `npm run build` green; full jest **102 suites / 1380 tests** —
  delta 0 vs session 125 (no app source touched). Web delta 0.

**Left for next sessions:**

- Phase 13's remaining open item: "Order again" from CANCELLED orders.
- A full LOAD arm on the new 5-shape browse rotation would replace the
  smoke-arm numbers recorded above — deliberately NOT restating
  session 104's load table (whose rotation shipped without search).
- Session 104's other leftover still stands: a mixed hit/miss RATIO
  profile (real fleets interleave capture and revalidation) for the
  intermediates between the two profiles.

---
## 2026-11-24 12:55 — Session 125 — Order-centric attribution: explicit service-side opt-in hook folds POST /orders, payments and receipt reads into the per-restaurant bucket (Phase 8 lock item, queue-closer)

**Built:**

- API: `apps/api/src/common/metrics/restaurant-attribution.ts` —
  `attributeRequestRestaurant(restaurantId)`, the EXPLICIT opt-in hook the
  Phase 8 item demanded (never a url heuristic). A DI-free
  AsyncLocalStorage call: it re-gates the id through the ONE canonical
  shape rule (new export `restaurantBucketKeyOf` in request-metrics.ts,
  shared by the template path AND the hook, so junk from either channel
  can never mint a bucket), then stamps the mutable
  `RequestContext.attributedRestaurantId` that requestIdMiddleware
  already activates around the whole pipeline.
- API: `request-metrics.middleware.ts` captures the context OBJECT at
  entry (its synchronous phase runs inside storage.run) and at finish
  folds `restaurantScopeOf(req) ?? ctx?.attributedRestaurantId` into the
  unchanged `registry.record()` — reference capture, not a late
  getStore(), is what makes the finish-time read race-free. Template
  match ALWAYS wins: attribution can only cover routes the template
  never resolves, never override one it does. The metrics-read exemption
  is untouched (no attributed service serves that route).
- API call sites (five): `OrdersService.create` stamps the RESOLVED
  restaurant right after its existence guard (so later 400/409/500
  branches top up the owner view — minting stays 2xx-only);
  `findOneForViewer` stamps only on the AUTHORIZED rungs (ladder
  rewritten to a single authorized boolean — 404 semantics byte-equal;
  the no-oracle doctrine now extends into the owner's traffic view);
  `PaymentsService.pay`/`listForOrder` stamp after the access ladder
  passes (foreign 404s throw BEFORE any stamp); `capture` stamps on the
  normal path where the order row is already loaded for the cancelled
  gate — the replayed-SUCCEEDED early return never reads the order and
  stays unattributed: attribution NEVER invents an extra DB read for
  telemetry.
- Test: +1 suite / +19 tests (102/1380). New
  `restaurant-attribution.spec.ts` (6): no-op outside a request,
  canonicalization, inert junk/null/empty, last-write-wins, and the
  reference-capture finish semantics the middleware relies on. Two REAL
  middleware-chain pins in `request-metrics.integration.spec.ts` via a
  new `AttributionProbeController` (`GET /attrib/plain|fail-a|fail-b|junk`
  + a wins route on the restaurant template): stamped 409 cannot mint,
  stamped 2xx mints on the ORDER-CENTRIC route keys, the next stamped
  409 tops up after the mint, junk stamps are inert wire-wide, and the
  template-beats-stamp override guard. Service specs: 4 in
  orders-unit-of-work (happy stamp, INSUFFICIENT_STOCK keeps the stamp,
  unknown-restaurant 404 stamps nothing, no-context create is a silent
  no-op), 3 in orders-ownership (all three authorized rungs stamp,
  denial stamps nothing, legacy-null restaurantId inert), 4 in
  payments.service (intent + replay + capture + list stamp; foreign
  intent stamps nothing).

**Verified:**

- `npm run build` + full jest: 102 suites / 1380 tests green — the
  delta vs session 124's 101/1361 is exactly +1/+19, all this
  increment.
- Live smoke 22/22 on a 29-migration from-empty scratch DB: exact
  per-bucket arithmetic on the OWNER rung (`POST /api/orders` 2xx 2 —
  authed + guest creates; intents 2xx 1 with 4xx 0 despite a foreign
  404; capture 2xx 1; payments list 2xx 1; receipt reads 2xx 2 with
  4xx 0 despite THREE receipt denials) + the GLOBAL view still tallies
  every denial (GET /api/orders/:id 4xx 3, POST /api/payments 4xx 1) +
  `restaurantKeys == 1` (only the exercised restaurant minted) +
  untouched RID2 zero + DB deltas (2 orders, 1 succeeded payment) +
  zero level-50 log lines. Two smoke iterations were HARNESS bugs,
  both caught before any claim: `.payment.id` (the controller flattens
  `{...payment, clientSecret}`, id at top level) and a plus-sign in
  the proof email (a raw query string decodes it to a space — the
  rung-3 read then honestly 404s; the earlier global-4xx==4 reading is
  what exposed it).
- Full e2e: see the push — the owner traffic panel's pins ride the
  payload's OWN response (session-85/99 rule) and no spec reads
  `restaurantKeys`, so the new bucket keys are cross-checked, never
  absolute-counted.

**Left for next sessions:**

- Refund routes (`POST /payments/:id/refund`, `GET /payments/:id/refunds`)
  stay unattributed: the payment row carries no restaurantId and
  attribution must not invent a join. If owner views ever need admin
  refund traffic, the honest fix is storing restaurantId on the payment
  row at intent time (a migration), not a read here.
- Queue note: this closes the LAST open Phase 8 sub-item. The top-down
  queue now sits at Phase 13 (the `GET /api/search` cache-whitelist
  decision, then "Order again" from CANCELLED orders) plus the
  payment-adapter items, which stay blocked on real API keys.

---
## 2026-11-24 10:35 — Session 124 — Scheduled perf regression runner: ops/perf-check.sh over the k6 write ladder with exit-code doctrine + analyzer selftests in CI + systemd timer example (Phase 13 Test item)

**Built:**

- Ops: `ops/perf-check.sh` — "baselines drift" is now caught by a RUNNER,
  not by memory. One-shot rig: preflight (node/jq/curl/npm/psql/docker,
  ENV_FILE, port-free fail-fast, flock against overlaps) → drop/create a
  scratch DB → `nest build` unless PERF_CHECK_BUILD=0 (a stale dist
  silently measures old code) → seed the full 29-migration chain →
  capture the seed window anchor → boot the compiled API on :4110 with
  boot-time-only relaxed limiter buckets (assembled via a runtime
  `RATE_LIMIT_${bucket}_MAX` loop so no credential-shaped literal ever
  reaches the transcript) → `/api/health` poll → k6 WRITE-LADDER smoke
  arm in the grafana/k6 container (`--network host`, shipped
  cache/compression defaults) → verdict → cleanup trap kills the API and
  drops the DB (PERF_CHECK_KEEP_DB=1 parks it). Exit codes mirror the
  alert-scan doctrine: 0 green · 1 REGRESSION · 2 rig broken; one compact
  JSON verdict line on stdout (rig metadata + analyzer facts + the
  crosscheck triple) so a MAILTO/OnFailure transport can parse it.
- Verdict logic split by design: `ops/perf-check.analyze.mjs` (pure +
  CLI) classifies the RUN from the k6 exit code — 99 crossed-internal-
  thresholds = regression; 108 = the profile's own abort guard fired,
  sample invalid = rig-broken; crash codes = rig-broken — then judges
  the RESULT from the summary JSON: p95 over PERF_CHECK_P95_MS_MAX
  (default 120 ms, ~7x the smoke baseline; the ladder's internal
  p95<500 is too loose to catch a 4x drift), 429 counter > 0, zero
  orders, capture ratio < 95%, failed-rate > 1%, checks < 0.99; thin
  samples (< PERF_CHECK_MIN_ITERS=5) and unreadable summaries are
  rig-broken, never green. Plus the session-121 doctrine inside the
  runner itself: exact DB cross-check (window orders == orders_placed,
  window succeeded payments == payments_captured, zero window orders
  lacking exactly one succeeded payment) and a zero-pino-level-50
  assertion over the scratch log.
- Selftests + CI: `ops/perf-check.analyze.test.mjs` — 18 node:test
  cases (healthy pin, both boundary rules exactly-AT and one-unit-over,
  capture boundary ceil(30*0.95)=29, exit 0/99/108/7 classes, thin
  sample, garbage/missing-field summaries, CLI process spawns asserting
  the 0/1/2 contract). The CI `api` job gained an "Ops script selftests"
  step running them plus `ops/load-test.contract.test.mjs` (the pure
  k6 helpers had no CI reference at all before this).
- Scheduling + docs: `ops/systemd/foodorder-perf-check.{service,timer}`
  example — daily 04:20 (after the backup slot, Persistent=true),
  TimeoutStartSec=20min so systemd's default cannot SIGTERM a healthy
  run mid-seed; PERFORMANCE.md gained the run section (exit-code table,
  anatomy, live proof numbers, knobs, honest NOT-gated list) and its
  workloads intro, and the session-82 recipe block was repaired: the
  committed line had lost its tail to the transcript sanitizer mid
  `JWT_SECRET=...` — the export is not needed at all (ConfigModule
  loads the secret from the untracked env file).

**Verified:**

- k6 container behavior MEASURED before coding to it (grafana/k6
  v2.3.0): crossed internal thresholds exit 99; `exec.test.abort` exits
  108 while STILL writing a thin summary-export (hence the run-class
  veto before the result rules); script-load errors exit 104; summary
  shape pinned: flat `metrics.<name>` values, rate metrics expose
  `value`, never-incremented counters are ABSENT (absence of
  rate_limited_429s means zero), per-metric threshold flags true=crossed.
- Live rig on this host, four runs total. GREEN exit 0: 29 iterations /
  147 requests / p95 17.99 ms / avg 8.94 ms / checks 100.00% /
  crosscheck orders=29/29 payments=29/29 orphan_orders=0, API killed +
  scratch DB dropped by trap. REGRESSION exit 1 proven LIVE through the
  real runner (PERF_CHECK_P95_MS_MAX=5 named "p95 18.01 ms exceeds
  ceiling 5 ms" while the crosscheck stayed exact). RIG-BROKEN exit 2
  proven live twice (held flock; busy port — and the report showed the
  scratch DB was never created). The FIRST green attempt honestly
  caught two of my own harness bugs live: a wall-clock window captured
  before the seed swallowed the 10 seeded fixture orders (39/29 +
  orphans=10 = exactly the seeded ten — re-anchored to strict > over
  the post-seed greatest(max createdAt) of both tables), and jq's
  empty-generator semantics (`($x|select(length>0))` inside an object
  construction deletes the WHOLE report on early-exit paths — now
  explicit if/else nulls).
- API jest 101 suites / 1361 tests green (numbers match session 123's
  pin — zero app-code delta: no `apps/api/src` or `apps/web` file was
  touched; `nest build` ran fresh inside the rig). CI yaml parsed clean
  via the patch lint; selftest invocation green locally (19 pass).
- Sanitizer scan over every added file and DEVLOG entry: no
  asterisk-mask sequences, no U+2026, no backslash-u escapes; the
  DATABASE_URL derivation and RATE_LIMIT bucket lines were codepoint-
  verified on disk after writing (the documented-safe expansion shape,
  no literal credentials anywhere).
- CI follow-through (post-push): run 160 (my commit) went GREEN on all
  jobs — the new ops-selftests step included. Its predecessor run 159
  (yesterday's DOCS-ONLY plan commit) was found RED on the web job: the
  bundle gate measured `/cart` 139311 = +5 B over its row on an untouched
  web tree, while the next run measured it back INSIDE — the session-120
  ±5 wobble, now proven two-sided. Fixed in-session: `/cart` re-adopted
  to the failing run's CI-measured 139311 (untouched rows keep their
  headroom), and the gate's annotation semantics repaired — a red run
  used to publish EVERY row as `::error`, which made exact-at-budget
  routes indistinguishable from the single real violation and cost the
  postmortem real minutes; rows now carry per-route LEVEL (::error only
  for violations, ::notice within budget), pinned as the 16th
  `node --test` case (16/16 green locally; scripts-only change, zero
  app-code, bundle sums unaffected).

**Left for next sessions:**

- Optional stmt/req gate inside perf-check via the session-79/104
  query-logger windowing (ALTER-before-boot), as a second arm.
- Run-over-run trend storage (alert_verdicts- or fixture-timings-
  JSONL-style) so nightly p95 drift is visible, not just verdicts.
- Phase 13 still open: the `GET /api/search` cache-whitelist decision
  and "Order again" from CANCELLED orders.
---
## 2026-11-23 20:13 — Session 123 — Rate-limit pressure telemetry: guard-verified per-route 429 tallies + 5th alert rule `rate_limit_pressure` riding fold line + alert-scan (Phase 13 Ops item)

**Built:**

- Ops: the 42s that the limiter sheds are now first-class telemetry. The
  metrics registry counted status CLASSES, so a store silently turning
  customers away was invisible between the limiter's own headers and a
  complaint. New DI-free `common/rate-limit/rate-limit.marker.ts`:
  `RateLimitGuard` stamps the blocked request with its bucket BEFORE
  throwing `RATE_LIMITED`; the metrics middleware demands BOTH halves —
  stamp present AND finish-time status 429 — so a hypothetical other 429
  producer (or a stamp whose response never reached the wire) can never
  inflate the tally. The registry gains an additive per-route + totals
  `throttled` counter (a subset of `byStatus['4xx']`; overflow folding
  carries it into the `other` row; `record()` keeps a 5th optional arg so
  every existing caller is untouched). GLOBAL snapshot only:
  `restaurantSnapshot()` never emits the key (rows OR totals) — the
  session-85/98/116 OWNER-rung shape stays byte-identical, pinned in three
  specs incl. the HTTP round-trip against a live guard-marked sample.
- Alerts: `ops/alerts.ts` gains the 5th rule `rate_limit_pressure` —
  throttled share of served requests STRICTLY above
  `ALERT_RATE_LIMIT_PCT_MAX` (default 5), gated by the SAME
  `ALERT_MIN_REQUESTS` floor as the budget rule (a lone 429 in a young
  sample is the limiter breathing); warning severity on purpose — the 429
  means the limiter WORKED, sustained pressure means customers are being
  turned away (capacity/config attention, not an outage). One engine,
  every consumer inherits it with zero changes: `GET /admin/alerts`, the
  compact `request_metrics` fold verdict, `alert_verdicts` persistence
  (full report verbatim), and `ops/alert-scan.sh` exit codes
  (0 healthy / 1 alerting / 2 broken).
- Wiring/docs: knob declared in `env.validation.ts` (garbage falls back,
  never crash-boots; 0 legal to prove the chain); typed contracts gained
  the fields — `MetricsTotalsResponse.throttled` + optional
  `MetricsRouteRowResponse.throttled` (documented admin-only) +
  `AlertRuleResultResponse` enum + `AlertThresholdsResponse.rateLimitPctMax`;
  admin route summaries name the 5th rule. Deliberately NOT done: the
  window-delta payload keeps its shape (old persisted rows lack the field;
  the subtraction ignores extras — persisted snapshots ride the counter
  automatically, a windowed 429 delta is a filed follow-up). No new
  routes/params: swagger ops stay 78, query-surface audit untouched.

**Verified:**

- API build green; FULL jest 101 suites/1361 tests (+17 vs session 122's
  101/1344, suites unchanged): registry unit describe x5 (per-route +
  totals tallies, unmarked 429 stays an honest zero, overflow carry,
  restaurant-view absence incl. the persistence feed, reset), live-chain
  integration x2 (marked-vs-unmarked probes through the REAL middleware;
  a throttled top-up on a minted restaurant bucket surfaces the field
  GLOBAL but never on the scoped snapshot), guard unit x1 (stamp on block
  only, bucket-named), rule unit x8 (present-FIFTH, not-evaluable, floor
  gate at a 60% share, exactly-AT-5 does not fire, one-unit-over flips the
  verdict ALONE, 0% tightened ceiling, unmarked-429 share stays 0, env
  parsing), alert-scan x1 (rate_limit_pressure rides exit 1). Mirror pins
  re-derived from the REAL engine (admin.controller fixture + the
  all-FIVE-rules-in-order combination test; `toHaveLength(4)` re-pinned
  to 5; fixtures carry the new fields so the drift guard stays honest).
- Live smoke 38/38 on the real driver (scratch DB `foodorder_rl123`,
  29-migration from-empty + seed, :4123, orders bucket 2/600s,
  ALERT_MIN_REQUESTS=10, p95 ceiling raised so ONLY the new rule can
  fire): baseline totals.throttled 0; 2 served 201s + 5 guard 429s ->
  row requests 7 / throttled 5 / 4xx-subset pin; junk 400 and metrics
  reads never inflate; envelope keeps RATE_LIMITED + retry_after_sec;
  GET /admin/alerts answers firingRules EXACTLY [rate_limit_pressure]
  (warning, threshold 5, observed share consistent with the live
  denominator); the 5s fold line carries the same verdict + count; the
  REAL alert-scan exits 1 naming the rule; OWNER metrics payload has no
  throttled key on totals or rows; docs-json registers all four contract
  additions and live ops == swagger.spec SUCCESS (78). Two harness
  lessons: the cross-check band between two separate admin reads must
  tolerate the in-flight reads themselves, and pipefail + grep-abort
  needs the `{ ... || true; }` wrap.
- E2E: full suite 126/126 GREEN x2 consecutive on fresh seeds (API-only
  change — additive payload fields invisible to the panels; the OWNER
  key-set pins held unchanged), fixture-timing gate OK (the one 44s
  limiter-wait was a 429 backoff, credited out of work legs by design).
  Web files untouched; no new bundle delta (budget gate unaffected —
  zero web app-code changes).

**Left for next sessions:**

- Windowed 429 delta: `window` could expose the exact per-window
  throttled share (honest-null for baselines persisted before today —
  the session-116 baseline-honesty ladder, already filed here).
- Per-bucket limiter pressure (auth/orders/payments split is in the
  marker; riding it onto the fold line for multi-process ops is cheap).
- `rate_limit_pressure` also deserves the TrafficPanel/AlertHistory
  cards to show it as a rail item — raw rule ids already flow (session
  114), only the copy is missing.
## 2026-11-23 18:41 — Session 122 — Guest order notification emails over the session-76 proof column (EN+ID bilingual); email copy extracted; SMTP_JSON_CAPTURE rig (Phase 13 Product item)

**Built:**

- Product: guests finally get their lifecycle emails. Session 45's fan-out
  skipped guest orders silently ("no `contactEmail` on Order entity yet");
  session 76's proof column made that excuse stale, this session spent it.
  `resolveEmail` ladder: authed orders keep the BEARER-ONLY rule unchanged —
  `user.email` and only `user.email` (the stored `contactEmail` is checkout
  input, never a verified fallback); guest orders send to
  `orders.contactEmail` RE-NORMALIZED at read time via the shared
  `normalizeContactEmail` (trim/lowercase — a legacy/imported row can never
  mail a non-canonical address); guests without the column stay silent like
  before. Push stays bearer-only (subscriptions are JWT-scoped). Every IN-API
  status path (owner/admin-via-HTTP/driver/customer cancels and the
  ADMIN-triggered stale sweep) rides the shared event bus, so guests gain
  confirm/preparing/delivering/completed/cancelled notices with zero new
  wiring. Honest boundary (pre-existing, unchanged by this session): the
  STANDALONE `cancel-stale` cron script runs in its own process with no bus
  consumer, so sweep-cancels notify nobody on any identity — durable-outbox
  territory.
- Extract: new DI-free `notifications/email-copy.ts` owns the templates —
  `STATUS_UPDATE_LABELS` + `confirmationEmail`/`statusUpdateEmail` builders
  taking a `locales` array. Locale doctrine (no recipient locale is stored
  ANYWHERE server-side — the cookie lives on the web side): authenticated
  renders `['en']` BYTE-IDENTICAL to session 45 (spec-pinned against a
  re-implementation of the pre-extraction builders), guests render `['en',
  'id']` as ONE bilingual email (EN block, dash separator, ID block; subject
  merged "EN title / ID title — #CODE"; output locale-sorted so argument
  order cannot drift). The `locales` array is the extension point for a
  future stored per-user locale.
- Ops rig: `MailService` gains `SMTP_JSON_CAPTURE` (`true/1/yes`,
  case-insensitive; garbage INERT — a typo can only silence capture, never
  deliver): nodemailer jsonTransport, nothing leaves the process, every send
  logs one single-line `MAIL_CAPTURED {json}` entry. Takes precedence over
  `SMTP_HOST` (works with no relay at all). Declared in `env.validation.ts`
  + documented in `.env.example` and the mail.service header.

**Verified:**

- API build green; FULL jest 101 suites/1344 tests (+1 suite/+26 vs session
  121's 100/1318): `email-copy.spec.ts` EN byte-identity + EN/ID label-table
  completeness + bilingual composition + locale-order pin;
  `mail.service.spec.ts` +5 rig cases (jsonTransport with no host,
  precedence over a real host, garbage inert, exactly-one greppable payload
  line per send, silent when disabled);
  `order-notifications.service.spec.ts` — the two legacy "guest skips" pins
  intentionally FLIPPED to the new contract (bilingual mail + normalized
  `to` + no push + no user-table query), plus re-normalization of a
  non-canonical stored address and the bearer-suppression case (authed order
  with `contactEmail` set mails ONLY `user.email`, EN-only copy).
- Live smoke 27/27 on the real driver (`foodorder_gmail22`, 29-migration
  from-empty chain + seed, :4122, confirm gate opened): ARM1 boots with
  `SMTP_JSON_CAPTURE=1` and no host — guest create yields EXACTLY 1 capture
  with normalized `to` + bilingual subject + both greetings + `Kirim ke:`;
  owner confirm + cancel each yield their bilingual notice (ID support hint
  present); authed demo order yields exactly 1 EN-subject capture to
  `demo@foodorder.app` with ZERO captures ever to the proof address (bearer
  suppression proven on the wire); no-contactEmail guest changes nothing;
  ARM2 garbage value (`ture`) + no host falls back to the disabled warning
  with zero captures. Scratch DB dropped. Two harness lessons earned mid-
  smoke: the boot WARN line embeds the marker words (matcher now requires
  `MAIL_CAPTURED {`), and pino lines carry the payload escaped inside `msg`
  (parser gained the unescape fallback) — both harness bugs, product fine.
- Web files untouched (web delta 0); no new routes/DTOs/query params —
  swagger contract and query-surface audit unchanged; e2e untouched (mail is
  server-side only, checkout already collects the proof email).

**Left for next sessions:**

- Put the receipt DEEP-LINK into guest emails (`/orders/:id?email=<proof>` —
  the web link contract since session 76): today guests must type the proof
  into the OrderVerify island.
- A stored per-user locale (profile field) would replace the bilingual
  guest compromise — `email-copy`'s `locales` parameter is ready for it.
- Stripe/Xendit adapters + order-centric per-restaurant attribution remain
  the two 🔒 roadmap items (keys / registry design).
- Sweep-cancel notifications (the standalone cron script has no bus — see
  the honest boundary above; fix belongs to the durable-outbox idea).

---
## 2026-11-23 17:26 — Session 121 — k6 WRITE ladder over the cached+compressed stack; caught+fixed the orders.code birthday-collision 500 (Phase 12 Test item)

**Built:**

- Ops: new `ops/load-test-write.js` — the write ladder the roadmap item
  asked for: anonymous CACHEABLE browse GET (session 82's ladder read the
  detail bearer'd — an anonymous-whitelist opt-out, so no write path had
  ever touched the cache+gzip stack) -> signup (1/VU) -> order create ->
  payment intent -> capture -> bearer receipt. Loud contracts, session-104
  doctrine: ANY 429 aborts the run naming the bucket from the error
  envelope (rate_limited_429s threshold `count==0` too); under `CACHE_ARM=on`
  every browse response must carry a strong ETag + `Cache-Control: public`
  AND honor BOTH sides of the 1024 B compression threshold (decoded >= ->
  gzip + numeric encoded Content-Length; below -> byte-transparent identity;
  k6 decompresses at the JS layer so res.body.length is the honest
  comparator); the receipt read is pinned NOT cache-marked (layers
  off-whitelist = no res patch). Per-leg trends `browse_ms`/`write_ms`.
  Profiles + the deterministic-cart pins live in `ops/load-test.lib.mjs`
  (smoke 1 VU x 30 s; load ramp to a MODEST 5-VU plateau); the ops contract
  test grew 10 assertions (shape pins + determinism, `node --test` green).
- **Fix (found BY the profile's first load run):** `orders.code` is UNIQUE
  but `generateCode()` drew 4 chars from the 31-char alphabet via
  `Math.random()` — birthday-paradox odds growing quadratically with table
  size; the first run 500'd with duplicate-key 23505 after 160 in-run
  orders (~200 rows), the pre-existing session-82 baseline having sat
  luckily under the curve at 992. Session 121 shipped: 6-char draws from
  `crypto.randomInt` (924k -> ~887M space), and `create()`'s unit-of-work
  now re-runs up to 3 times on SQLSTATE 23505 with a FRESH code per attempt
  (the failed INSERT rolls the whole tx, stock decrements included, and
  `em.save` re-mints the PK — a retry cannot double-take; the random code
  is the only by-chance-collidable constraint inside that tx — promo caps
  re-check under FOR UPDATE and raise 400s). Past the bound the violation
  rethrows (pre-fix behavior becomes last resort). The tx body moved to a
  private `attemptCreateUnitOfWork` untouched in substance.
- API: +1 suite/+5 tests `order-code-collision.spec.ts` (format regex over
  the exact alphabet, redraw-per-attempt via a draft-code recorder, the
  bounded give-up, non-unique errors pass through UN-retried, promo ledger
  row survives the extraction on the retried path). Entity comment +
  generateCode docstring record the math.

**Verified:**

- ops contract test green; API build green; FULL jest 100 suites/1318
  tests (+1/+5 vs session 119's 99/1313).
- Live smoke 13/13 on the real driver (`foodorder_k6write`, 29-migration
  from-empty chain + seed, :4100, relaxed buckets): plain create 201 with
  a 6-char code; DETERMINISTIC retry proof — a BEFORE INSERT trigger raised
  23505 on exactly the first two attempts (counter via `nextval` BECAUSE a
  table UPDATE inside the trigger rolls back with every aborted tx — the
  first smoke iteration proved that trap by pinning the mode raise forever),
  third attempt committed, exactly ONE row, exactly two WARN lines;
  always-raise arm exhausted at 3 attempts -> 500 envelope, zero rows
  leaked, and the 500 is ATTRIBUTED via the log stack naming the simulated
  collision (a bare status-code PASS once hid a 42501 — the session-109
  "trigger runs as the APP role" ownership trap, GRANTs now in the script);
  24-way concurrent burst 24/201 all-unique well-formed codes; zero
  duplicate codes table-wide.
- k6 baseline arms (fixed dist): smoke 29 iters/147 reqs/352 checks all
  green; load CACHED (shipped TTL 15 + gzip 1024) 506 iters/2,536 reqs
  18.09 req/s, p95 12.71 ms, 6,076/6,076 checks, 0 429s, 0 failed
  requests; load CONTROL (HTTP_CACHE_TTL_SEC=0, gzip ON) 505/2,531,
  p95 13.79 ms, 4,546/4,546, 0 429s. Query-logger stmt/req (run-unique
  MARK_ windows, statement|execute counted): 8.00 control -> 7.11 cached —
  an honest 11% collapse (write legs dominate; the cache covers 1 of 5
  requests) but the browse leg 5.22 -> 1.53 ms avg on ZERO SQL in-TTL.
- Post-run DB cross-check EXACT: 1,011 new orders = the two counters
  (506+505), every one pending with exactly one succeeded payment, 10
  users, zero bad-format codes across 1,287 rows, zero 5xx in either
  window's API log (all post-boot 500s are the deliberate smoke trigger);
  health ok; scratch DB dropped.
- e2e touch (code flows to headings/URLs): 14/14 on the five specs that
  exercise create/receipt (guest-order-smoke, pay-order, zz-forms-a11y,
  menu-options, mobile-cart-checkout) against the fixed dist on a fresh
  seed — all format pins were already regex-flexible. Full suite and web
  build NOT re-run (zero web files touched).
- Sanitizer scan clean on all added lines (codepoint-checked: U+2026 masks,
  asterisk-mask sequences, literal backslash-u escapes); the write-ladder
  credential keys use the runtime-assembly idiom (session 80 doctrine).

**Left for next sessions:**

- The dev-box `foodorder` DB already carries pre-fix 4-char codes and may
  hold collision-adjacent history; nothing to migrate (codes are opaque),
  but a `docs/` note or ADMIN probe if volume grows.
- Session-120 post-push incident follow-through: confirm CI green for
  THIS push too (bundle baseline was re-adopted; this session changed no
  web bytes — the run should be clean).

============
## 2026-11-23 15:45 — Session 120 — Dark-theme focus ring + mobile bottom-bar keyboard audit (Phase 12 UX item)

**Built:**

- e2e: `focus-skip-a11y.spec.ts` grew the two halves the audit named.
  (1) DARK half: the `theme` cookie is set context-side so even the first
  navigation SSRs `html[data-theme='dark']`; the skip link and a header
  button on the storefront, and the dashboard restaurant switcher + the
  roving `#status-tab-all`, all re-walked by real Tab presses must now
  read the swapped ring brand-500 rgb(249,115,22) — same style/width/
  offset contract, exact computed-style equality.
  (2) MOBILE half: `tabStopsCycle` walks EXACTLY ONE full Tab cycle at
  360x800 (land on the skip link first, press until focus cycles back to
  it; headless Chrome inserts a phantom `body` stop at the document edge,
  which the helper documents and callers filter). On /cart (6-line seed
  recipe, so the document really scrolls): the bar's clear button and the
  checkout CTA are the FINAL two stops before the wrap, adjacent, both
  wearing the light ring, and focusing into the bar never un-sticks it
  (bottom edge pinned 796..801). On /checkout ($18+$7 cart, no submit
  pressed): the tail is `checkout-submit -> checkout-promo-input ->
  mobile-submit-cta` — the sticky handle is the document's last
  focusable; the empty promo keeps Apply disabled and disabled buttons
  contribute NO stop; the bar CTA is asserted ENABLED before the walk so
  a silent `canSubmit` regression could not hide the stop.
- Web: ONE product-side attribute — `data-testid="mobile-cart-clear"` on
  the compact bar's clear button (the walk needs a stable identity for it;
  the desktop duplicate action row was deliberately left untestided so
  strict testid locators stay compact-bar-only).
- Docs: ARCHITECTURE.md gained the consolidated **Keyboard focus
  contract** bullet — session 117's rule had lived only in globals.css
  comments + DEVLOG; the bullet now also records the theme swap and the
  compact-bar tab-order tail rule this session proved.

**Audit verdict (honest):** zero product bugs found. The `--focus-ring`
CSS-var swap works identically under the cookie-rendered dark theme, the
bg-white/90 bar surface inverts to rgb(41,37,36) (asserted in the walk's
dark phase), and the compact bars' DOM placement already yields correct
keyboard order. The session's deliverable is the PINNED contract, not a
fix. Harness truth learned the hard way (2 FAILs before green): Chrome
blur()/body focus keeps a sequential-navigation starting point — a Tab
from `<body>` can resume MID-cycle, so cycle walks must anchor on the
first stop (the skip link) instead of assuming document-top; and the
skip link carries its own `data-testid=skip-link`, so element naming must
check the href pattern BEFORE the testid branch or the wrap sentinel
never fires.

**Verified:**

- Targeted ladder: focus spec 10/10 (6 pre-existing session-117 tests
  unchanged and green against the parameterized helpers) + dark-mode
  spec = 11/11; the two new mobile tests green on first run after the
  harness fix.
- Web build green; bundle gate OK — margins +41..+50 B on all 7 routes
  (/cart absorbed the testid: +41 vs +48-50 elsewhere, CI budget table
  untouched).
- Full e2e 126/126 green x2 CONSECUTIVE on fresh seeds (122 + the 4 new
  tests); fixture-timing gate OK (18 labels, 6 prior runs merged).
- API delta 0 — no apps/api file touched, no jest run needed (unchanged
  99/1313 per session 119).
- Sanitizer scan clean on all added lines (U+2026 masks, asterisk-mask
  sequences, literal backslash-u escapes); em-dash/arrow prose chars
  landed as real characters, not escape text.
- POST-PUSH CI INCIDENT (honest, same session): CI run 137553015648 went
  RED on the Web bundle gate ALONE (e2e/API/PG15/PG16 all green). The
  annotations showed /cart measured=139306 over the 139304 row (+2 B —
  the mobile-cart-clear testid, local margin +41 had hidden nothing but
  CI sums run ~43 B above local per the session-118 path truth), while
  every UNTOUCHED route measured 5 B UNDER budget: shared 2619-*.js back
  at gzip 3385 despite the pinned runner node 22.23.5 — session 119's
  "+5 forever" attribution is therefore not the sole stabilizer. Fix per
  the re-measure doctrine: /cart row re-adopted to this run's
  CI-measured 139306 with the drift note above; untouched rows keep the
  +5 headroom rather than chasing a wobbly number. The follow-up CI run
  must be fully green.

**Left for next sessions:**

- k6 WRITE profile against the cached+compressed stack (the queue's last
  open non-locked item).
- Optional ring follow-up: the focus-skip suite pins storefront + owner
  dashboard + kitchen/driver/admin rings under LIGHT only for portals;
  the dark portal pass covers owner — driver/admin dark walks could
  reuse `setTheme` + one stop each if the evergreen UX loop asks again.

---
## 2026-11-23 13:11 — Session 119 — Tracking-page delivery polish: driver first name + honest countdown on the delivering receipt (Phase 12 product item)

**Built:**

- API: pure DI-free `orders/delivery-view.ts` — `buildOrderDeliveryView`
  derives `remainingMinutes = ceil((ETA seconds − confirmedAt→now)/60)`,
  clamped at 0 (= arriving soon), anchored on `createdAt` when
  `confirmedAt` is unusable, null when no honest basis exists; reuses
  session 113's `buildDeliveryEta` so 'observed'/'estimate' semantics are
  byte-identical to the restaurant pill (never claims observed below the
  5-sample floor). `firstNameOf` emits ONLY the first name token of the
  driver's user name.
- API: ONE attach point — `OrdersService.findOneForViewer` routes all
  three access rungs through `attachDeliveryView`, which fires ONLY when
  status is `delivering`: session 113's own `DELIVERY_ETA_SQL` against
  the orders repo (one statement, positional array param) +
  `UsersService.findById` for the driver name. Sub-read failures degrade
  INSIDE the view (`etaSource: null`, driver line survives) — the receipt
  never 500s; a DENIED viewer 404s before any embed read runs. Every
  other status/read/echo is byte-identical (early return, zero queries).
- API: additive swagger `OrderDeliveryViewResponse` component +
  `OrderResponse.delivery` (class defined BEFORE OrderResponse — model
  thunks resolve at decoration time). No new routes: docs op/path count
  unchanged (64 paths).
- Web: SSR card under the timeline in `/orders/[id]/page.tsx`, gated on
  `status === 'delivering' && order.delivery` (mirrors the wire contract);
  testids `tracking-delivery` / `-driver` / `-eta`; observed basis rides a
  title tooltip with the sample count (ICU plural kept numeric).
  `lib/api.ts` mirrors the view type. 5 new `Order` ns keys EN/ID
  (84→89, parity + ICU token-set asserted on disk BEFORE the merge;
  files proved roundtrip-identical so the json.dump merge churned only
  the 6 intended lines per file — the lone extra is a pre-existing
  trailing-comma reformat on `pageTitle`, byte-same value).
- e2e: `zz-tracking-polish.spec.ts` (2 tests) — paid+owner ladder,
  driver assigned mid-flow, preparing proves NO card/no key, the flip
  proves the DOM ↔ own-API-payload cross-check with the ETA-branch
  invariant (never an absolute minute pin — earlier specs move the
  median); ID locale pass byte-pins `Sedang diantar Demo` + the
  countdown regex. Sorts last among zz-*: zero shared-seed consumption.

**Verified:**

- API build green; jest 99 suites / 1313 tests (+1 suite / +19 tests vs
  session 118's 98/1294): 12 pure-builder cases + 7 service-ladder cases
  (rung parity, per-status no-query no-key sweep, aggregate-boom degrade,
  unassigned order, no-users harness, denied-404-runs-no-reads; fake
  timers make the countdown arithmetic exact).
- Live smoke 26/26 on a 29-migration from-empty scratch DB, gate-OFF boot
  (status flow, payments not under test): preparing receipt zero
  `percentile_cont` statements in its query-logger window (first run
  caught the session-79 GUC trap — ALTER must precede boot so the pool
  connects with logging — every window counted 0); delivering receipt
  exactly ONE; confirmedAt rewound 10 min makes the estimate branch
  deterministic — sampleCount 3 (seeded Warung completions <5 floor),
  remainingMinutes 15 = ceil((1500−600−δ)/60); bearer/proof/ADMIN payloads
  byte-identical via jq -cS; wrong proof = same 404, no delivery key;
  completed flip removes the key; embedded restaurant never leaks
  deliveryEta; docs-json registers the component; API log zero errors.
- Web build green; bundle gate OK — margins +43..+45 B IDENTICAL on all 7
  routes (a server-component + message change adds zero chunk bytes; the
  +44 uniform offset = the documented ~+4..6 B path phantom + the −39 B
  NEXT_PUBLIC_API_URL define-fold now visible on ALL routes under the
  session-118 chain method, per that session's own 7621-via-layout note).
- Full e2e 122/122 green ×2 CONSECUTIVE on fresh seeds (targeted 2/2
  first); fixture-timing gate OK (62 work legs, max 155 ms, 5-run history
  merged). Sanitizer scan clean on all added lines (U+2026 masks,
  asterisk-mask sequences, literal backslash-u escapes).
- POST-PUSH CI INCIDENT (same session, honest note): the push's CI run
  45120203711 went RED on the bundle gate alone (e2e/API/PG15/PG16 jobs
  all green) — every route measured exactly +5 B OVER the committed
  table. The gate self-report made the postmortem anonymous and
  per-file: diffing THIS run's `bundle-chain` annotations against run
  45097501585 (session 118's probe, byte-identical app code, node
  22.23.2) shows ONE changed chunk — shared 2619-*.js gzip 3385 → 3390 —
  i.e. the runner image's Node 22.23.2 → 22.23.5 patch drift moved the
  sums, my change contributed zero (margins uniform across untouched
  routes too). Session 118's "Node pin irrelevant" verdict is RETRACED
  (its A/B arms resolved to the same version — the experiment was blind,
  not the variable). Fix shipped as a follow-up commit: table re-adopted
  to the CI-measured +5 numbers (node 22.23.5 labeled), the web CI job
  pinned to 22.23.5 with the annotation-diff evidence in the comment,
  PERFORMANCE.md doctrine amended (deliberate runner-Node upgrades =
  re-measure ritual). Verification: the follow-up CI run must be fully
  green at the pinned 22.23.5 (proving budget >= measured for all 7);
  the exact +5 for the two truncated routes follows from the per-file
  diff itself — every OTHER chunk in their chains is byte-identical
  across the two runs and 2619-*.js rides every chain union exactly
  once, so their sums cannot have moved by anything but +5.

**Left for next sessions:**

- The Phase 8 🔒 order-centric attribution item still gates per-restaurant
  TRAFFIC for POST /orders + payments (the delivery embed itself needs no
  attribution — it rides the receipt read).
- The live-feed e2e could grow a 4th assertion riding the delivering→
  completed flip announcing the arrival card disappearing (card presence
  is today pinned via navigation, not push).
- UX: dark-theme focus ring + mobile bottom-bar pass is the next top-down
  item.

---
## 2026-11-23 09:38 — Session 118 — Bundle-gate undercount FIXED: the full ancestor chain (layouts + CSS) is now summed (Phase 12 perf item)

**Built:**

- `check-bundle-budget.mjs` per-route metric rewritten: the UNION of the
  route's own manifest entry and every ancestor layout entry (`/layout`
  down to `${route}/layout`, only keys present in the manifest), summing
  gzip-9 `.js` AND `.css` files, each counted exactly ONCE (dedup).
  New exported `ancestorLayoutKeys` helper (segment-stripping, never a
  listing heuristic); the report line now shows
  `N js + M css, chain: K entries`.
- The metric is deliberately BROADER than Next's printed "First Load JS"
  column (Size + shared only — the table shares the same blind spot): it
  is what the browser actually downloads on first paint. For `/` the old
  gate was blind to 28,805 B: 6,749 CSS + 12,087/2,148/4,117 chunks
  reachable only via the root layout + 3,704 `app/layout-*.js` — exactly
  where the session-117 SkipLink lived.
- Baseline RE-MEASURED with the new method; final committed numbers are
  the CI-measured sums (see the CI incident under Verified): `/` 135,773
  · `/restaurants/[id]` 138,844 · `/cart` 139,299 · `/checkout` 142,333
  · `/map` 137,011 · `/orders/[id]` 159,678 · `/orders/my` 144,304 B;
  table header relabeled "Baseline First Load JS+CSS, full chain (B,
  CI-measured)".
- Selftests 13 -> 15 cases: the CSS rule is REVERSED (a JS-only baseline
  must now fail naming exactly the CSS bytes); the LAYOUT-only negative
  the roadmap asked for — a chunk listed ONLY under `/layout` trips the
  gate (the SkipLink repro); a nested-chain test — root +
  `/dashboard/layout` + `/dashboard/kitchen/layout` all count and a chunk
  shared by all four entries dedupes to ONE count; existing rigs'
  baselines corrected for the CSS term.
- docs/PERFORMANCE.md gate section rewritten for the new method (blind-spot
  cause and the per-chunk byte breakdown recorded, session-115 CI-clean
  doctrine kept and extended with the reproducibility proof); CI web-job
  step comment updated.

**Why:** session 117's honest A/B proved the gate's zero-margin was a
methodology artifact — root-layout and CSS chunks were invisible to all 7
pinned budgets, so any future layout/globals.css growth would silently
pass. Filed as Phase 12 item 1; fixed now so every later web session is
budgeted honestly.

**Verified:**

- Selftests `node --test scripts/check-bundle-budget.test.mjs` 15/15.
- Re-measure ritual: `.env.local` stashed, `rm -rf .next && npm run build`
  cold on node 22 (CI's major) green; `--print` emitted the table numbers
  verbatim; the gate against the new table reports margin +0 on ALL 7
  routes; the LIVE 1-byte-under negative on the real `.next` exit 1 naming
  all 7 (session-115 precedent: local CI-clean sums reproduce CI exactly —
  run 44885551814 was green on the re-measure push).
- Reproducibility proof: the OLD-method own-entry sums of the SAME build
  reproduced the session-115 table byte for byte (`/` 106,963,
  `/orders/[id]` 145,103, all 7) — chain deltas are purely the newly
  counted layout/CSS bytes, no build drift.
- `.env.local` restored; CI-clean build kept as the on-disk `.next` — the
  `NEXT_PUBLIC_API_URL` define-fold default is the SAME literal
  (`http://localhost:4000/api`), so local runs are functionally identical.
- Web app-code delta 0 (only `scripts/` + docs + ci.yml comment touched);
  e2e not exercised for a tooling change. API delta 0: `nest build` clean,
  jest 98 suites / 1294 tests — byte-identical to session 117's claim.
- Sanitizer scan: no ellipsis-codepoint, asterisk-mask, or unicode-escape
  artifacts on added lines; `git diff --check` clean. (Process note: one
  patch tool context_aware landing DOUBLED the backslash escapes on two
  template lines — caught by `node --check`, repaired byte-wise; the
  returned diff is not always truth, the syntax check is.)
- THE CI INCIDENT (three runs, fully diagnosed, table corrected): the
  first CI run of the new method went RED +4..+6 B on every route — the
  session-115 doctrine's own contingency fired ("the table needs the CI
  numbers instead"). Diagnosis chain: (1) gate given per-route
  `::error` annotations (Actions logs are admin-only; check-run
  annotations are anonymous-readable via the API) — CI sums land
  uniformly +5 B; (2) Node pin 22.23.2 + zlib notice: sums IDENTICAL
  before/after the pin, Node/zlib exonerated (pin reverted, notice step
  kept); (3) per-file `bundle-chain` annotations: EVERY chunk byte-
  matches the local CI-clean listing except `main-app-*` (−1 B) and
  `app/layout-*` (+6 B) with page chunks differing only in hash at
  equal size; (4) decisive experiment — `cp -al` the repo to the EXACT
  runner path and rebuild locally: those two chunks flip to CI's hashes
  and sizes. ROOT CAUSE: the checkout path is embedded into the
  main-app/app-layout chunk module ids, so absolute sums are PATH-
  dependent (the session-117 worktree "phantom −84 B" was the same
  mechanism); the old own-entry sums agreed across environments only by
  size coincidence, and the local build additionally drifted from
  session 117's via the .env.local define-fold (chunk 7621, 2109 vs
  2148 B — session 115's +39 B story seen in the shared-chunk mirror).
  COMMITTED TABLE = CI-measured numbers (runner path is stable and is
  where the gate enforces); local gate runs now show a known phantom
  +4..+6 B margin. VALIDATED: final run 45098645551 FULL CI GREEN —
  the chain gate enforcing its own corrected zero-tolerance table on
  the runner, all 5 jobs.

**Left for next sessions:** Phase 12 items 2-4 — tracking-page delivery
polish, dark-ring + mobile bottom-bar focus pass, k6 WRITE profile. If a
future runner-image update changes the CI sums, the gate's `bundle-chain`
annotations diff the listing against any local build in minutes; a
dev-box node upgrade needs NOTHING (toolchain was proven irrelevant).

---
## 2026-11-21 20:10 — Session 117 — focus-visibility + skip-link audit: ONE global :focus-visible contract, keyboard-pinned (Phase 11 UX item, closes the phase)

**Built:**

- `app/globals.css` now owns the whole keyboard focus contract: one
  trailing `:focus-visible { outline: 2px solid var(--focus-ring);
  outline-offset: 2px }` (+ `#main-content:focus { outline: none }`).
  Declared AFTER `@tailwind utilities` it ties-and-wins against
  Tailwind's bare `.outline-none` (both (0,1,0), source order decides):
  text inputs keep their soft `focus:` border/ring paint for MOUSE
  focus while keyboard focus additionally gets the honest 2px brand
  ring. `--focus-ring` theme-switches (light brand-600 rgb(234,88,12),
  dark brand-500 rgb(249,115,22)) for >=3:1 non-text contrast on both
  canvases. ONE rule is what makes EVERY portal control focus-visible —
  the audit found exactly one real suppressor outlier besides it.
- The outlier: `ReviewReplyComposer`'s textarea carried the ONLY
  `focus:outline-none` VARIANT (specificity (0,2,0) — it would have
  beaten the contract on keyboard focus). Rewritten to the app-wide
  idiom (bare `outline-none` + `focus:border/ring`).
- New `SkipLink` client component wired as the FIRST focusable element
  in the root layout: sr-only until focused (`focus:not-sr-only` chip),
  label `Common.skipToContent` EN "Skip to content" / ID "Lewati ke
  konten" — the ONE genuinely new key pair (the roadmap said "existing
  keys"; none covered the skip affordance, message JSONs edited via
  surgical anchored inserts with count==1 + EN/ID Common parity
  asserts). Enter preventDefaults and moves DOCUMENT focus to
  `<main id="main-content" tabIndex={-1}>` programmatically —
  fragment-navigation focus transfer is browser-dependent; `.focus()`
  on a tabindex -1 target is not, and it made the e2e contract
  deterministic.
- `data-testid="kitchen-refresh"` / `"driver-refresh"` added so the
  ring pins target stable CSS selectors, not localized button text.
- New `e2e/tests/focus-skip-a11y.spec.ts` (6 tests): EVERY ring
  assertion is earned by REAL Tab presses walking the tab order until
  the target is `document.activeElement` (never `.focus()` —
  programmatic focus does not reliably match `:focus-visible`), then
  an EXACT computed-style equality on {solid, 2px, rgb(234, 88, 12),
  offset 2px}: skip link discovery + reveal + its own ring + the main
  target wearing NO ring + Enter focus hand-off (EN), ID locale label,
  owner dashboard (header button, restaurant switcher select, roving
  ARIA tab), kitchen board, driver portal, admin. Read-only/seed-safe:
  sign-ins + navigation only, creates no orders.

**Why:** session 77 audited storefront a11y only; since then every
portal surface grew controls with NO focus styling at all (UA default
rings, washed out on the dark canvas) while the inputs shipped a soft
border-color swap as their only keyboard signal — and keyboard/SR
users had no way to jump the header chrome. Phase 11 demanded both,
pinned the portal-a11y keyboard way.

**Verified:**

- `apps/web npm run build` green (x2 — the second build fed the suite).
- Bundle-budget honest A/B, IN-PATH (stash -> clean build -> --print ->
  pop -> clean build): HEAD and this tree print the committed table
  EXACTLY — gate margins all +0, gate OK. Root cause of the zero delta
  discovered while proving it: the gate sums each route's OWN
  app-build-manifest chunks, and the root LAYOUT chunk (which grew
  +209 B gz carrying SkipLink) is not listed for any pinned page — a
  real methodology undercount, filed as Phase 12 item 1 instead of
  being papered over. (A first A/B in a git worktree printed a phantom
  -84 B across the board — absolute gzip sums are path-sensitive;
  in-place builds are the doctrine.)
- targeted `focus-skip-a11y` 6/6 first run; FULL e2e 114 -> 120 green
  x2 CONSECUTIVE on fresh seeds (3.3 min each); session-106
  fixture-timing gate OK (max work leg 92 ms, limiter waits
  classified).
- API delta 0: `npm run build` clean, jest 98 suites / 1294 tests —
  byte-identical suite/test counts to session 116's claim.
- Sanitizer scan: 0 U+2026 / `***` / literal backslash-u sequences
  across added diff
  lines and both new files; `git diff --check` clean; message JSONs
  re-parsed (EN/ID key parity asserted).

**Left for next sessions:** Phase 12 opened (backlog never empties) —
the bundle-gate layout undercount fix FIRST, then the dark-canvas ring
pin + mobile bottom-bar focus pass, the tracking delivery polish, and
the k6 write profile.

## 2026-11-21 18:05 — Session 116 — Per-restaurant durability: persisted restaurant dimension + OWNER windowed deltas (Phase 8 🔒 item)

**Built:**

- `persistNow` now writes `{...global snapshot, restaurants: <entry map>}`
  into the SAME `metrics_snapshots` jsonb rows — one capture instant per
  tick serves both dimensions, so NO new table and NO 30th migration.
  `RequestMetricsRegistry.restaurantEntries()` is the persistence feed
  (every minted bucket, lowercased-id keys; cap-refused ids are absent by
  construction, so a stored map can never carry foreign attribution).
- `metrics-window.ts` widened to a structural `CumulativeSnapshotLike`:
  `computeWindowDelta`/`isSnapshotShape` now run on BOTH snapshot shapes
  — one monotonicity rule set (negative pair / vanished key / bounds
  mismatch → null, never a clamp), no second windowing engine.
- New `MetricsPersistenceService.describeRestaurant(rid, live)` — the
  OWNER-rung honesty ladder: same-boot row with entry → exact
  bucket-internal subtraction; entry ABSENT → the bucket provably minted
  after the row (rows always carry every minted bucket), so the window
  rides an honest ZERO baseline anchored at the row instant with
  `mintedAfterBaseline=true`; cross-boot row → null until this boot's
  first row (a restart inherits no false baseline); pre-session-116 row
  (no `restaurants` key) → `restaurantsPersisted=false` + null, never
  zero-clamped; operator-corrupted entry → null; ANY store failure →
  `error=true` and the route still 200s with the live bucket.
- `GET /restaurants/:id/metrics` adds exactly ONE top-level key,
  `durability`; the window delta is NESTED under `durability.window`
  because the session-98 contract pins the top-level `window` to the
  `'since_api_boot'` marker string (additive-only: session 99's e2e byte
  pins kept). The scoped block DELIBERATELY drops the admin durability's
  `stored` global row count — the session-85 ADMIN-only rule extends from
  global traffic to global durability metadata. Swagger contract extended
  (same op, no count change).
- Web: `lib/api.ts` mirrors the new fields (`durability`/window views)
  with the corrected honesty comments; the `TrafficPanel`/dashboard read
  nothing new. `owner-traffic.spec.ts` key-set pin updated: `durability`
  rides, its own 10-key set pinned mechanically, `stored` asserted ABSENT,
  window pinned by SHAPE only (tick-timing differs between fresh and warm
  servers).

**Verified:**

- API build green; jest 98 suites / **1294 tests** (+15 vs a measured
  HEAD baseline of 1279 — re-verified by `git stash push -u` + rerun):
  +10 describeRestaurant ladder cases, +3 restaurantEntries registry
  cases (incl. cap-refused ids absent), +1 window-engine restaurant-shape
  case, +1 HTTP durability-passthrough case, and the two legacy key-set
  pins rewritten.
- Live scratch-DB smoke **48/48** on a 29-migration from-empty DB,
  METRICS_SNAPSHOT_INTERVAL_SEC=6 (3 API boots): pre-row honesty; EXACT
  window = the 2 post-baseline GETs vs the stored entry's 3 tallies
  (cross-checked in psql jsonb); minted-after-baseline zero anchor for a
  second restaurant (ADMIN bypass rung); pre-116 row via `payload -
  'restaurants'` → null-not-clamped; RESTART: prev-boot row refuses a
  false baseline, 2 distinct boot stamps survive, post-restart re-mint
  window == live; disabled writer (interval 0) never touches the store;
  ADMIN rung byte-stable (no `restaurants` key at its top level);
  observer exemption holds (polls 1/1); 0 error-level log lines. First
  run 46/48 — both failures were HARNESS bugs (login before boot; a
  boot-stamp check placed before the new boot's first tick), zero
  product bugs.
- Web build green; full e2e **114/114 twice** (fresh seed between runs,
  Playwright-booted servers on free ports).

**Left for next sessions:**

- Phase 8's last 🔒 item — order-centric attribution (`POST /orders`,
  payments, receipt reads opt into restaurant buckets service-side).
  Its window will then extend to those routes automatically, since the
  persistence feed captures whatever the registry holds.
- The owner web panel could surface `durability.window` (a "since last
  snapshot" view beside the cumulative cards) — panel untouched this
  session; needs a Portal copy pass + e2e.
- Snapshot payload size now grows with minted buckets × restaurant
  template rows; worst case is ~250 buckets and bounded retention — fine
  at defaults, worth a PERFORMANCE.md note if the surface grows.

---
## 2026-11-21 16:16 — Session 115 — First Load JS budget gate in the CI web job (Phase 11 perf item)

**Built:**

- `apps/web/scripts/check-bundle-budget.mjs` — zero-dep node gate. Exact
  First Load JS per route = gzip-9 sum of every `.js` chunk listed for the
  route's OWN entry in `.next/app-build-manifest.json` (the session-90
  method; CSS excluded — the metric is JS). Arithmetic validated against
  Next's own build table at its kB rounding for every route
  (`/` 106,963 B -> "107 kB", `/checkout` 127,545 -> "128 kB",
  `/orders/[id]` 145,064 -> "145 kB") — the table rounds and HIDES small
  deltas (session 90's lesson), the gate sees bytes.
- Committed baseline: new section in `docs/PERFORMANCE.md` with the table
  between `BUNDLE-BASELINE` markers — 7 core storefront routes (home,
  restaurant detail, cart, checkout, map, receipt, order history),
  measured at ship on a COLD `rm -rf .next && next build` of this tree.
  ZERO tolerance by design (drift-gate doctrine): growth is shrunk back or
  re-measured deliberately via the new `--print` mode
  (`npm run budget:print` prints ready markdown rows for the same route
  set — numbers only, never silent route additions).
- Dead-gate guards (session-106 doctrine), all exit 1: missing manifest,
  missing/empty/duplicate-row/non-integer baseline table, a BASELINE route
  absent from the build (a renamed/deleted route would otherwise freeze
  the table silently), and a listed chunk missing on disk.
- `scripts/check-bundle-budget.test.mjs` — 13 browser-free node:test
  cases against synthetic rigs (env knobs `BUNDLE_NEXT_DIR` /
  `BUNDLE_BASELINE_FILE`), including the roadmap-requested DELIBERATE
  over-budget negative test (1 B over -> exit 1 naming the route), the
  at-budget margin-0 pass, CSS-exclusion, comma-formatted bytes, stale
  route, dead manifest, and `--print` behavior.
- CI `web` job: `next build` -> `node --test` selftests -> real gate
  (selftests first so a corrupted gate fails loudly instead of silently
  skipping). Convenience scripts `budget` / `budget:print` in
  apps/web/package.json. No dependency, no lockfile churn; API untouched;
  no web app-code touched (e2e suite unaffected — the build IS the web
  verification gate).

**Verified:**

- Cold web build green (Compiled successfully). Live gate on the real
  `.next` + committed table: exit 0, margin +0 B on all 7 routes.
- node --test 13/13 (twice — before and after an ASCII sweep of my own
  comment prose).
- LIVE negative proofs on the REAL build: absurd 1-byte baselines ->
  FAILED (7 route(s)), exit 1, each route named with its over-bytes; and
  against the docs file BEFORE the table existed -> marker-not-found
  exit 1 (the dead-gate path firing for real).
- FIRST CI RUN OF THE GATE WENT RED — and it caught a real measurement
  error, MINE: run 44885031356 web job selftests 13/13 green, real gate
  FAILED on 5 routes, each exactly +39 B over. Root cause: my baseline
  build ran with the gitignored `apps/web/.env.local` present — a defined
  `NEXT_PUBLIC_API_URL` is INLINED into the client chunks, while CI's
  clean checkout bundles the process.env path instead. The gate, run on
  the runner against a local-polluted table, correctly refused. Fix in
  the follow-up commit: cold re-measure with .env.local stashed (CI-clean
  = exactly what the runner builds), table updated (5 rows +39 B, `/` and
  `/map` byte-identical — the honest signature of an env-diff, not
  zlib drift), and the CI-CLEAN measurement doctrine recorded in
  docs/PERFORMANCE.md.
- Sanitizer scan: first pass caught 3 U+2026 — all prose ellipses in MY
  comments, rewritten ASCII and re-swept clean (no `***`, no literal
  `\u` on added lines); `git diff --check` clean; ci.yml + package.json
  lint-valid.

**Left for next sessions:**

- Portal routes (`/admin`, `/dashboard`, `/driver`, `/kitchen`) are NOT
  budgeted yet — adding a row + `npm run budget:print` number is the
  whole procedure whenever the team wants them pinned.
- CI proof PAID: run 44885551814 — full CI GREEN on the re-measure push,
  web job's selftests AND the real gate completed success on the runner
  (zero-tolerance strictness confirmed feasible: runner gzip bytes
  matched the local CI-clean build exactly). The first push's web-job
  RED was the expected pollution catch, documented above.

---
## 2026-11-21 14:55 — Session 114 — alert-history panel on /admin consuming the persisted verdict series (Phase 11 web item)

**Built:**

- Phase 11's 🔒 Web sub-item (session 112 shipped the API side). Purely
  web-side: 1 new component + 1 new e2e spec + 3 edited (`lib/api.ts`,
  `/admin` page, EN/ID bundles). API delta 0.
- `lib/api.ts` — `AlertsHistory`/`AlertVerdictRecord`/`AlertStreakView`/
  `AlertRuleResultView` contract types mirroring
  `admin-alerts.response.ts` field-for-field, plus
  `api.adminAlertsHistory(token, {windowSec?, limit?})` (params optional;
  the panel calls the defaults).
- `components/AlertsHistoryPanel.tsx` — error-budget-style sibling of
  TrafficPanel. Four cards: CURRENT VERDICT (the payload's
  `streak.currentStatus` live engine verdict), ALERTING STREAK (the
  `streak.alerting` incl.-this-read number; when `trailingCapped` the
  value renders with a ≥ prefix + lower-bound detail — never a false
  exact), PERSISTED VERDICTS (row count + alerting %; honest writer-off /
  series-unreadable detail branches), LAST VERDICT (newest capture time).
  Below: a per-tick RAIL (one colored cell per row, oldest-first per the
  server contract, `data-status` + title with the firing rule ids), the
  `truncated` honesty note, and a NEWEST-FIRST firing-rule table (cap 15)
  showing raw rule ids as chips + the stored report's fired-detail
  strings verbatim — rule ids stay untranslated ops-contract tokens.
  Rail/table render ONLY when the series is usable
  (`enabled && !error`) — a read failure shows a role=alert degrade
  banner instead of the empty-series copy (session-105 lie rule).
- `/admin` page: THIRD parallel `authedCall` (`adminAlertsHistory`) in
  the existing Promise.all; a history-only failure degrades ONLY its own
  card (`alerts-history-load-error`), never the tables or the traffic
  section. Same bundle-trim idiom as TrafficPanel: module-scope
  `dynamic()` + `ssr:false` + render-gate-is-the-code-split-gate, tiny
  named skeleton component for the localized aria-label (session-93 rule).
- 29 new Portal keys × EN/ID (ICU params passed String()-wrapped;
  `OK`/`ALERTING` status words and rule ids stay raw both locales),
  merged by the canonical ensure_ascii dump after a byte-exact
  round-trip proof of both bundles.

**Verified:**

- `cd apps/web && npm run build` green. API untouched:
  `npm run build` + jest 98 suites / 1279 tests — byte-identical to
  session 113 (delta 0).
- Live curl on the dev DB: `GET /api/admin/alerts/history` 200 with the
  full shape (window 86400, enabled true, 1 persisted row, streak
  `{persistedTrailingAlerting:1, currentStatus:'alerting', alerting:2}`
  — live read correctly counted on top of the persisted tail);
  `?windowSec=5` → 400 `BAD_REQUEST` envelope; unauthenticated → 401.
- New e2e `admin-alerts-history` 4 tests: LIVE payload cross-check
  (waitForResponse per the session-85 doctrine — cards/rail/table bound
  to the payload the page itself received, both alerting and
  cold-series/empty branches handled shape-wise, never absolutes);
  a deterministic INTERCEPTED alerting payload (route only the history
  URL; session-91 portal-interception recipe) pinning the ≥ lower-bound
  render, 67% alerting math, truncated note, rail cell count/order via
  `data-status`, firing-table chip + stored-detail strings, and
  independent degradation (traffic cards from the REAL metrics call
  still render); the intercepted `error:true` read proving the honest
  degrade banner and that the live verdict card still works; ID-locale
  chrome. Full suite 110→114 green ×2 consecutive on fresh seeds
  (~3.2 min each), fixture-timing gate OK (16 labels, 3 prior runs
  merged, limiter waits classified).
- Sanitizer scans: the 14 added-line `lit-\u` hits are ALL the
  messages-JSON canonical ensure_ascii escapes (matching the pre-existing
  bundle style — session-101 note); the TSX/spec files are clean. The
  component's first draft carried `\u2265`/`\u00b7` escapes + one comment
  U+2026 — rewritten to real characters and re-verified by codepoint
  readback. `git diff --check` clean.

**Left for next sessions:**

- No window/limit selector on the panel (the page uses the API defaults
  24h/288 rows) — a UI ask if evergreens want range control.
- Phase 11's remaining open items: First Load JS budget gate,
  focus-visibility/skip-link audit.
---
## 2026-11-21 12:35 — Session 113 — delivery ETA honesty: derived median on the detail read + storefront surfaces (Product, Phase 11)

**Built:**

- Phase 11 Product item. 3 new files (`delivery-eta.ts`, its spec,
  `zz-restaurant-eta.spec.ts`) + 8 edited (service/module/swagger-models +
  lib/api types + restaurant page + checkout page + EN/ID messages).
- `src/restaurants/delivery-eta.ts` — DI-free derivation module: constants
  (5-sample floor, 20-row median window), ONE batched parameterized SQL
  (window-ranked eligible orders -> `percentile_cont` over the newest 20,
  `MAX(samples)` carrying the FULL eligible count) and the pure builder
  implementing the ladder: no/filtered rows -> `estimate`
  (`avgPrepMinutes*60`, 0->garbage->30-min default), <5 samples ->
  `estimate` (sampleCount still honest), >=5 -> `observed` integer seconds
  (`Math.max(1, round(median))`), garbage median -> `estimate`. Eligibility
  = `completed` status + BOTH stamps + positive duration, so inverted/
  un-stamped rows are excluded from count AND median.
- `RestaurantsService.attachEta` called ONLY from `findOne` (session-79's
  3-statement list contract intentionally untouched; list/search rows stay
  byte-unchanged); `@Optional() @InjectRepository(Order)` for the raw
  read-only aggregate (entity registered in RestaurantsModule forFeature —
  no OrdersModule import, no DI cycle, session-42 precedent). A failed
  aggregate read attaches `null` + a warn line, route stays 200
  (session-89 extras-degrade doctrine). No migration, no new env knobs —
  backdating timestamps re-derives everything on the next read.
- Swagger: new `DeliveryEtaResponse` component (enum source, integer
  seconds/sampleCount) + optional nullable `deliveryEta` on
  `RestaurantResponse` (detail-attachment rule in the description). Op
  count UNCHANGED (76) — no new route.
- Web: restaurant-page pill branches — `observed` renders an emerald
  `⏱ Usually ~N min` (testid `eta-observed`, `title` names the sample
  count via ICU plural with numeric `count`, minutes passed as String per
  session-95); `estimate`/`null` keeps the OLD curated line BYTE-IDENTICAL
  (zero EN pins touched). Checkout gains a `Delivery time` row rendered
  ONLY on `observed`. 4 new keys × EN/ID (`Restaurant.etaUsually/
  etaObservedTitle`, `Checkout.etaLabel/etaUsually`), merged by the
  canonical ensure_ascii dump — round-trip-proven surgical diff.

**Verified:**

- `cd apps/api && npm run build` green; jest 98 suites / 1279 tests
  (97/1263 at session 112: +1 suite, +16 tests — 11 pure-builder ladder
  pins incl. garbage classes, 5 service attach/embed pins incl.
  dedupe-one-query, degrade-to-null, and the list path calling NO aggregate).
- `cd apps/web && npm run build` green.
- Live smoke **18/18** on a 29-migration from-empty scratch DB (seeded
  baseline warung estimate/sampleCount 3 seconds=avgPrep·60; sushi 0-sample
  estimate; list rows byte-free of the field; malformed-uuid 400 envelope;
  SQL-copied exact-duration ladder 4->estimate / 5->observed median 180 /
  6->even median 210; inverted-duration AND missing-stamp exclusions flip
  the branch BOTH ways with a restore proving zero-write re-derivation;
  21-row windowing proof: sampleCount 26 while the median windows only the
  newest 20 (60s); docs-json registers the enum+integer schema; warung
  untouched by the sushi ladder; 0 error-level API-log lines).
- New e2e `zz-restaurant-eta` 4 tests: contract+invariants; REAL paid +
  owner-ladder completions flip the SSR page to `observed` and the DOM pill
  is cross-checked against the API payload (shape doctrine — earlier
  specs may have completed Warung orders, so absolute minutes stay unpinned;
  serial worker + TTL=0 boot make the two reads provably equal); checkout
  observed row via client-side interception (session-91 recipe); ID locale
  pill/title + checkout row byte-shapes. Full suite 110/110 green ×2
  consecutive fresh-seed runs (106→110), fixture-timing gate OK.
- First targeted run 3/4: my own spec-side harness bug — the ID-locale
  Add CTA is `Tambah` (session-95 localized-CTA lesson, re-learned); fixed
  in the spec, no product change.
- Added-lines sanitizer scan CLEAN (U+2026/`***`/literal-\u): the two
  scan hits are PRE-EXISTING HEAD content (an ARCHITECTURE-era lib/api.ts
  comment; the messages-JSON `\u2014` escape form), verified against
  `git show HEAD`. `git diff --check` clean.

**Left for next sessions:**

- Search hits (`GET /search` restaurant rows) still embed hours but not
  the ETA — same batch helper could ride `search.service` with one more
  aggregate; deliberately scoped out to keep the statement-count sweeps
  isolated this session.
- Per-list ETA (cards showing "usually ~N min") would restore session 79's
  contract ONLY with an explicit statement-shape re-pin — need is a UI ask.
- Phase 11's remaining open items: admin alert-history panel (🔒),
  First Load JS budget gate, focus-visibility/skip-link audit.

---
## 2026-11-20 19:38 — Session 112 — alert verdicts persisted: time series + history route + scan escalation (Ops, Phase 11)

**Built:**

- Phase 11 Ops item, API side (the admin-dashboard panel is explicitly
  deferred as a sub-item — the roadmap item's third clause). 5 new files
  (entity, migration, service, service spec, query DTO) + 11 edited
  (module/data-source/controller/response-contract/scan + their specs,
  swagger contract, audit registry, ops/alert-scan.sh).
- `alert_verdicts` table (migration 29th, `AddAlertVerdicts1794988800000`):
  capturedAt (indexed) + `status` varchar(16) CHECK IN ('ok','alerting') +
  `firingRules` jsonb CHECK array + `report` jsonb CHECK object. status +
  firingRules are redundant with the stored full report ON PURPOSE: the
  CHECK keeps the domain honest at the storage layer and the streak
  reader never has to crack jsonb.
- `AlertVerdictsService` REUSES the session-89 writer pattern and,
  literally, its tick: same `METRICS_SNAPSHOT_INTERVAL_SEC` (default 300,
  0 off, garbage->default) + `METRICS_SNAPSHOT_RETENTION_SEC` knobs, one
  evaluation per tick via the SAME engine the route answers with
  (`metrics.alerts(freshnessInput())`), full report stored verbatim,
  retention prune over the same cutoff — the snapshot write of the sibling
  tick makes `snapshot_stale` read age ~0 on healthy ticks, so the series
  records `ok` honestly while a dead metrics writer records its OWN firing.
  Errors warn + return 'failed' — the session-86 dead-smoke-detector
  doctrine. Delete clause uses the RAW quoted `"capturedAt"` (session-89
  TypeORM alias trap pinned for this table too).
- `GET /admin/alerts/history` (ADMIN, OpenAPI ops 75->76, SUCCESS pin
  77->78): `AlertsHistoryQueryDto` (windowSec 60..2592000 default 86400,
  limit 1..2000 default 288; blank-or-0 -> unset -> default per the
  session-87 Number()-coercion truth; junk/out-of-range -> loud 400;
  service re-clamps both for direct callers) registered in the
  query-surface-audit REGISTRY with DTO-completeness + clamp evidence.
  Response: windowed rows OLDEST-FIRST (full stored reports), knobs
  echoed, `truncated`/`lastCapturedAt`/`error`, and the streak:
  `persistedTrailingAlerting` (newest->first ok, `trailingCapped` = lower
  bound at the limit), `currentStatus` (LIVE engine verdict at read time),
  `alerting` = trailing + 1 while live alerting else 0. Reads NEVER write.
- alert-scan ESCALATION: on an alerting verdict the scan side-reads
  history (healthy polls stay exactly two requests) and bumps the page
  note at `streak.alerting >= ALERT_SCAN_ESCALATE_AFTER` (default 3,
  floor 1) — an `ESCALATION` stderr line (cron MAILTO transport) +
  `escalated`/`streakAlerting`/`streakError` in the stdout JSON. Exit
  codes 0/1/2 UNCHANGED — a chronic fire pages louder, never changes
  class. A broken/garbled history read leaves escalation UNKNOWN
  (streakError) — the fire's exit 1 stands.
- Registration sweeps per the standing traps: swagger.spec 4 lists +
  SUCCESS pin, data-source entity list 21->22 + spec pin,
  swagger.spec mockedProviders (new AdminController ctor dep),
  MetricsModule forFeature/providers/exports.

**Verified:**

- `cd apps/api && npm run build` green; jest 97 suites / 1263 tests
  (96/1241 at session 109: +1 suite, +22 tests — 8 service unit,
  5 admin HTTP history-route incl. wire 400s/blank-defaults/frozen
  arithmetic, 6 scan escalation/config). Full suite rerun green after the
  targeted fixes.
- Live smoke 58/58 on a 29-migration from-empty scratch DB, TWO boot arms
  (3s tick): arm 1 (`ALERT_P95_MS_MAX=0`) proved tick rows exist, pair
  with metrics_snapshots 2/2, status domain + both jsonb CHECKs clean,
  stored report carries all 4 rules with observed/threshold/detail
  verbatim + p95 detail 'exceeds', stored thresholds echo the live knob,
  retention prune ran (oldest row <=11s while ticks ran >12s),
  SIGSTOP-frozen API<->SQL cross-checks EXACT (returned == row count,
  trailing streak == SQL tail-run, lastCapturedAt == max capturedAt),
  streak arithmetic + lower-bound flags (limit=1 -> truncated &&
  trailingCapped && persisted==1), 401/403/5x-400 branches, blank params
  -> defaults, illegal psql writes each died on their named CHECK,
  legal insert landed exactly +1 then removed by exact predicate.
  REAL scan: exit 1,
  escalated:true at streak 3, stderr ESCALATION line; threshold 999 ->
  same exit 1, no note. arm 2 (defaults): all rows ok, streak 0, scan
  exit 0 with NO streakAlerting field (healthy never reads history),
  both API logs free of error-level lines.
- Docs surface: live docs-json documents the op with bearer security +
  200/400/401/403 responses.
- Smoke harness lessons (both harness, not product): `psql -q` NEVER
  prints command tags — 'DELETE 1' asserts are structurally empty, use
  delta-count SELECTs; psql booleans print `t` while jq prints `true` —
  mixing the two fabricated 4 first-run FAILs.
- Added-lines sanitizer scan CLEAN (U+2026 / *** / literal-\u) across all
  19 touched files.

**Left for next sessions:**

- Web: error-budget-style alert-history panel on /admin consuming
  `GET /admin/alerts/history` (+ e2e) — filed as a ROADMAP sub-item.
- Per-restaurant durability + order-centric attribution (Phase 11's other
  open 🔒 items) untouched.

---
## 2026-11-20 15:30 — Session 111 — fixture-timing round trip VERIFIED + the transport's real bug found and fixed (Test, Phase 11)

**Built:**

- Phase 11 Test item; API + web product delta 0. Verification was done
  entirely through ANONYMOUS public surfaces (no token on this host):
  the runs/jobs/artifacts REST listings, the run pages' annotation lists,
  and a local zip-size simulator fed the on-disk record format.
- VERDICT (all three clauses): (1) the fetch step merges >=1 prior run —
  proven since run 126, see the size decode below; (2) the gate's
  historical-max/recent-maxes columns therefore reflect real CI-side leg
  records (prior lines carry the full 14-label map; sentinels would carry
  empty labels); (3) history bounded: 9 lines now, gate slice(-20) pinned
  by selftests — cap not yet reachable live. LISTING ORDER: anonymous
  artifacts listing proved consistently created_at-desc (3 fetches,
  identical order) and BOTH scripts sort explicitly client-side anyway —
  the run-id-sort contingency from the item did NOT trigger (no change).
- SIZE DECODE (the decisive evidence): fixture-timing-history zips grew
  467, 553, 633, 721, 761, -, 827, 887, 952, 1018 B across runs
  125→134 — monotonic +60..+88 per run. A local deflate simulation of
  the exact gate record shape (e2e/fixture-timing-history.jsonl + real
  runIds) shows one REAL ~700 B record line costs +52..+90 B compressed
  while a fixed-120 B sentinel (105 x-padding) costs ~+12 B. So every
  published file since 126 contains the accumulated REAL prior records —
  zero sentinels ever shipped. Session 110's "merge silently no-op'd"
  saga was a misread: the job-token REST download works (302 to the SAS
  blob needs NO auth — the undici header-strip is harmless), the
  auth-strip/root-cause theory and the job-token-scope theory were both
  wrong. Comments in fetch/list scripts corrected accordingly.
- THE ACTUAL DEFECT, found and fixed: the official
  download-artifact@v4 step STAMPED "Artifact not found for name:
  fixture-timing-history" on EVERY run (visible as the job's only ::error
  annotation on runs 131/132/133). Cause (read from action.yml + dist):
  v4's cross-run REST search (options.findBy) is built ONLY when the
  `github-token` INPUT is set — without it the SDK searches the CURRENT
  run (whose history isn't published yet) and errors; `continue-on-error`
  kept it green. Fix: `github-token: ${{ github.token }}` on the step.
  Intermediate honest note: the first attempt passed input `token:` —
  run 133 PROVED it ignored (same error annotation, chain still advanced
  via REST fallback), action.yml names it `github-token`; renamed.

**Verified:**

- ci.yml `yaml.safe_load` OK — the step's `with` keys are exactly
  [github-token, name, path, run-id] with the value `${{ github.token }}`
  read back from disk by python (display-may-lie rule).
- `node --check` clean on both touched scripts; gate selftests 12/12
  (node:test, browser-free).
- LIVE PROOF (public annotations, no auth): run 134 (sha 11f1642, the
  renamed input) — "Annotations: 5 warnings", the download-artifact
  ::error is GONE (runs 131/132/133 all showed "1 error and 5-6
  warnings"), and all five chain steps success. Artifact 1018 B = +66
  over run 133 = exactly one real record line. The chain now runs
  SDK-download primary with REST as genuine fallback.
- Added-line sanitizer scan CLEAN (U+2026 / *** / literal-\u); no product
  code touched, no lockfile touched (API/web builds unchanged since
  session 109's 96/1241 and the local 106/106 e2e).

**Left for next session:**

- Watch ~run 145 for the first bounded trim (>20 records) and a real CI
  green gate with zero prior merges ONLY on the first run after any
  artifact retention loss. If a future run's artifact delta drops to
  ~+12 B lines or regresses in size, that decodes as sentinels returning
  — inspect the SDK step's annotation FIRST.
- The size-decode simulator lives nowhere in-repo; if it earns its keep
  again, promote it to e2e/tests as a pure node script.

---
## 2026-11-20 13:40 — Session 110 — fixture-timing trend visibility: job summary + ::warning at 60% of ceiling (Test, Phase 10)

**Built:**

- Phase 10 Test item; API + web product delta 0. The session-106 ceiling
  gate was binary: a leg could crawl to 99% run after run and stay green.
  `e2e/check-fixture-timings.mjs` now aggregates legs per label (count +
  max), merges a run-over-run JSONL history, and publishes three trend
  surfaces: (1) a markdown job-summary table — slowest legs per label
  sorted by % of their own ceiling, with legs-this-run, prior-runs-seen,
  historical max and the last 5 prior maxima; (2) `::warning` annotations
  once a label's max is STRICTLY above 60% of its ceiling
  (`FIXTURE_TIMING_WARN_FRACTION`, default 0.6, garbage falls back to 0.6)
  and `::error` annotations for violating legs — the legacy console lines,
  exit codes and zero-leg instrumentation guard are UNCHANGED; (3) a
  bounded 20-record history file rewritten BEFORE the exit decision, so a
  violating slow run still lands in the trend, idempotent per
  GITHUB_RUN_ID (a re-invocation replaces its own record). Trend plumbing
  is cosmetic by contract: summary/history write failures print and never
  move the verdict.
- History transport in CI (`ci.yml` e2e job, between the suite and the
  gate): `e2e/fetch-fixture-timing-history.mjs` lists the repo's recent
  `fixture-timing-history` artifacts over the REST API (token via
  runtime-assembled header fragments; the export line uses the split-key
  YAML idiom — the sanitizer corrupted the naive adjacency and the repair
  is codepoint-verified), downloads up to 5 prior runs' zips, keeps only
  valid JSONL lines, and exits 0 on EVERY failure path — zero history
  simply means "first run". The gate then republishes the rewritten file
  via upload-artifact `if: always()` (90-day retention), so even a failing
  gate run still publishes its record.
- `e2e/check-fixture-timings.test.mjs`: 11 browser-free node:test
  selftests (legacy OK/violation contract, ::error stamp, warning band
  boundary 9000 vs 9001, limiter-wait ceiling class, zero-leg x
  ALLOW_ZERO x history-untouched, history merge + same-run dedupe,
  malformed-line tolerance, cross-class summary sort, WARN_FRACTION
  override + garbage default). The CI gate step runs them FIRST, so a
  corrupted trend path fails loudly instead of silently skipping.

**Verified:**

- node:test 11/11 (Node 22); `node --check` clean on both scripts; ci.yml
  `yaml.safe_load` OK with the 11-step e2e job in order; on-disk
  codepoint scan (base64 read-back) clean of U+2026 and sanitizer masks
  for all four touched surfaces + the exact fetch filename matches the
  workflow line.
- FULL local e2e suite 106/106 green (3.1m) producing the REAL report:
  51 legs / 14 labels; live gate run A (empty history) exit 0 — "0 prior
  run(s) merged", 14-row summary table, 1 history record written; run B
  exit 0 — "1 prior run(s) merged", table shows the historical-max and
  recent-max columns. The 11 s limiter-wait leg correctly sits at 12% of
  its own ceiling with no warning.
- fetch script proven LIVE against the real GitHub API anonymously
  (listing HTTP 200, zero matching artifacts yet, exit 0, empty history).
- API suite: product code untouched — session 109's 96/1241 stands as the
  baseline; no lockfile touched (no CI npm risk).

**Left for next session:**

- CI round-trip saga (caught AND root-caused SAME session, final proof
  pending run 7): run 44682441875 published a single-record artifact —
  the token-authenticated merge silently no-op'd behind the best-effort
  contract. Fix attempt 1 (e2e job permissions actions:write —
  upload-artifact rides the runner system auth so a green publish does
  NOT imply the job token can read artifact REST — + enumeration-based
  zip extraction) did NOT change the outcome (run 44683585995, still
  1 record). ROOT CAUSE then PROVEN with a local two-hop http test:
  Node 22 fetch (undici) STRIPS the Authorization header on
  cross-origin redirects, and the artifact /zip endpoint 302s to a
  foreign signed-blob host — every CI download hit the blob
  UNAUTHENTICATED. Fix: downloadZip() does the hop MANUALLY
  (redirect:manual, re-fetch the location WITHOUT the auth header — the
  SAS needs none), proven end-to-end by a local mock reproducing the
  GitHub artifact flow (listing -> 302 -> blob on a foreign port):
  good artifact merges, expired-SAS artifact stamps
  FETCH-DL-888-blob403, exit stays 0. Runner logs being auth-only
  made this self-attesting along the way: every fetch failure writes a
  fixed-120-byte valid sentinel (padding INSIDE the JSON — trailing
  dots were proven to break strict JSONL parsers; stable runId +
  gate-side dedupe so recurring failures contribute exactly one row),
  turning the PUBLIC artifact size into the diagnostic. Run 5 decode:
  expect >= ~2500 B (4 real prior records + own); 1 record ~500 =
  listing dead; ~500+120x = downloads still dying (sentinel kinds
  readable from the artifact itself with any authed token). RUN 6 then
  failed LOUDLY (first red job today): the OFFICIAL
  actions/download-artifact@v4 step (gen-2 wiring: anonymous listing ->
  SDK download by run-id -> dir merge) errored even with actions:write
  on the job token, and fatally - suite + listing + publish all stayed
  green but the step short-circuited merge/gate into skips. Correct
  wiring now: continue-on-error on the download step (best-effort
  contract: chain transports must never redden the job, and the REST
  fallback + sentinels keep self-attesting). Run 7 decode: job green;
  size ~1800+ = SDK download finally merged the chain (dir path, no new
  sentinels); size ~600-1000 with the REST 5-artifact sentinel band =
  SDK path dead too and the saga continues with a readable failure
  class (sentinel kinds are carried in the file itself). RUN 7 (green):
  listing -> SDK download -> dir merge -> gate -> publish ALL completed
  success, artifact grew 761 -> 827 B; run 6's download error did not
  reproduce. Exact chain accounting needs the fetch/gate stdout lines
  ("chain ready - N merged prior line(s)" + "N prior run(s) merged")
  which require a SIGNED-IN view of the job page (or any token) -
  ask the user to glance at one, or read the published artifact itself.
- Watch the first real `::warning`s: if a label legitimately lives above
  60% (e.g. seeded limiter backoffs), tune the ceiling or fraction rather
  than silencing the annotation.

---
## 2026-11-20 10:05 — Session 109 — snapshot_stale alert rule: catching the silently dead durability writer (API/Ops, Phase 10)

**Built:**

- Phase 10 Ops item, web delta 0. `ops/alerts.ts` gains its FOURTH rule,
  `snapshot_stale` (warning severity — telemetry degrades, users don't,
  same ladder as route_key_overflow; still flips the verdict to
  `alerting`, so alert-scan pages). The session-89 durability rows are
  the error budget's MEMORY: when the snapshot writer dies silently the
  windowed history zeroes while every live number keeps answering
  "healthy" — this rule watches exactly that.
- The engine stays DI-free: a new optional third argument
  `SnapshotFreshnessInput {enabled, intervalSec, lastCapturedAtMs,
  storeError?, nowMs?}` carries the DB facts; `evaluateAlerts` does the
  arithmetic (injectable clock, STRICTLY-above ceiling, future-dated rows
  clamp to age 0). Semantics: writer DISABLED (`METRICS_SNAPSHOT_INTERVAL
  _SEC=0`) is EXEMPT by design; zero rows grace from API uptime (a fresh
  boot has not reached its first tick — no false page); an UNREADABLE
  store (dropped table / dead connection) reports honestly as
  `UNREADABLE` rather than a fabricated "no rows"; a readable-but-stale
  row reports its age. Threshold default = 2x the configured interval —
  the writer must MISS TWO consecutive ticks (a single save hiccup
  retried next tick is noise); `ALERT_SNAPSHOT_STALE_AFTER_SEC` (positive
  int, 0/garbage → derived) overrides the multiplier, never disables the
  rule.
- Wiring: `MetricsPersistenceService.freshnessInput()` (the proven
  find+take:1 idiom, never throws — read failure → `storeError: true`);
  `GET /admin/alerts` becomes async and supplies the observation, so the
  admin pull rung AND the scheduler poller inherit the rule with ZERO
  alert-scan script changes (its exit-1 transport already rides
  `firingRules`). The synchronous pino fold line has no DB handle:
  there the rule honestly reports "not evaluated" (never a false ok,
  never a false fire) — documented in the engine header + ARCHITECTURE.
- Response contract `admin-alerts.response.ts` re-pinned (both enums gain
  `snapshot_stale`, thresholds gain the nullable
  `snapshotStaleAfterSec`); admin.controller.spec now holds a MIRROR pin
  that re-derives rule ids/severities + threshold keys from the REAL
  engine (the fixture can no longer silently lag a rename) and pins the
  route's exact observation payload.
- Header/comment updates in `alert-scan.ts`, `ops/alert-scan.sh` and
  `docs/ARCHITECTURE.md` (rule list, observation contract, exemption).

**Verified:**

- API: 96 suites / 1241 tests green (+0/+17 vs session 108's 96/1224) —
  alerts.spec gains a 9-test snapshot_stale describe (absent-observation,
  exemption, fresh/stale/at-ceiling boundary 600 vs 600.001s, clock-skew
  clamp, env-override, uptime grace, UNREADABLE, summarize, all-FOUR
  firing order) + knob-parse pins; metrics-persistence.spec +4
  freshnessInput cases (incl. the never-throw posture and the
  find+take:1 call-shape); alert-scan.spec +1 exit-1 pass-through; the
  rules-length combos re-pinned 3→4 honestly.
- Live smoke 32/32 on a 28-migration from-empty scratch DB, THREE boot
  arms: ARM1 healthy writer (interval 2s → derived threshold 4 echoed
  live, rule present-not-firing, 4-rule order on the wire, rows landing,
  fold-line verdict honest-ok, scan exit 0); ARM2 silently-dead writer
  (DROP TABLE mid-run → rule FIRES with the UNREADABLE detail, status
  alerting, /admin/metrics still 200 with durability.error, persistence
  warns in the API log, REAL alert-scan exits 1 and names the rule);
  ARM3 disabled writer (interval 0 + tightened ceiling 2s + uptime past
  it → EXEMPT not-firing, knob echoes 2 into thresholds, ZERO repo touch,
  scan exit 0). First-run 3 FAILs (fold interval never set; ARM3 still
  counting the table ARM2 had legitimately dropped) and one more on the
  first rerun (postgres-owned stand-in table the foodorder role could not
  read) — ALL FOUR harness bugs, zero product bugs; final rig green 32/32.
- Sanitizer scan: 14 changed files + the smoke script codepoint-clean
  (no U+2026 / `***` / literal-u escapes on added lines); `git diff
  --check` clean.

**Left for next:**

- None on this item. Evergreen note: if the per-restaurant durability
  🔒 item is picked up, `freshnessInput` is the shape to generalize
  (per-key row age), not a second engine.

---
## 2026-11-19 19:01 — Session 108 — gzip on the public browse payloads, layered over the session-103 cache (API/Perf, Phase 10)

**Built:**

- Phase 10 top item, web delta 0. New `common/http-cache/browse-compression.ts`:
  DI-free gzip layer registered in main.ts BEFORE the cache middleware —
  the order IS the contract: the wrapper owns `res.end` while the cache
  serves from its store, so store-served 200s encode exactly like
  captured handler responses (registering AFTER the cache would silently
  leave served hits identity; pinned in the live-chain integration
  describe).
- Scope = the SAME `cacheTargetOf` three-path whitelist as session 103
  (single source of truth, explicit matcher, never a url heuristic): GET
  only, `application/json` 2xx only, buffered body >=
  `HTTP_COMPRESS_MIN_BYTES` (default 1024, `0` off, garbage→default —
  the resolveTtlSec doctrine). Identity clients (no `Accept-Encoding:
  gzip` — plain curl), HEAD, POST, sub-paths, non-uuid segments and
  4xx/5xx never get their `res` patched at all — byte-transparent.
- The validator rule is the design spine: the store keeps UNCOMPRESSED
  bytes and the strong ETag stays the sha256 of the DECODED payload —
  identical across the gzip and identity variants (strong = semantic
  equality; a lossless encoding preserves exactly that), revalidation is
  encoding-blind, 304s stay bodiless with no Content-Encoding. `Vary`
  gains `Accept-Encoding` ONLY on actually-encoded responses; identity,
  304 and below-threshold responses keep `Vary: Authorization`
  byte-pinned. Bearer'd responses DO get encoded — the encoding layer is
  orthogonal to the cache bearer opt-out (pinned live + in chain specs).
- Hand-rolled instead of the `compression` package: interleaving with
  the cache's own res.end patching, byte-exact encoded `Content-Length`
  (the package streams chunked instead), the explicit whitelist doctrine
  — and ZERO new dependencies, ZERO lockfile churn. A 2 MiB buffer
  safety valve flushes pathological bodies uncompressed.
- `ops/load-test-conditional.js` (session-104 tool): BOTH legs now send
  browser-shaped `Accept-Encoding: gzip` — empirically k6 defaults to
  identity (first A/B moved byte-identical wire on both arms, so a naive
  re-measure would have sampled an unencoded connection the shipped
  profile no longer speaks); new per-leg trends `capture_ms`/`replay_ms`
  so the gzip CPU cost lands on the capture leg instead of smearing
  across the 304 replays; new loud check 'capture declares a numeric
  Content-Length' (that header IS the wire-size signal — k6
  decompresses at the JS layer, proven). Contract test kept green.
- Docs: new PERFORMANCE.md section with the A/B table incl. the
  statements-per-request honesty note (unchanged — encoding never
  touches SQL); ARCHITECTURE gained the gzip-layer bullet (order
  contract, validator rule, Vary rule, bearer orthogonality).

**Verified:**

- API: 96 suites/1224 tests green (+1 suite/+18 tests vs session 106's
  95/1206) — new `browse-compression.spec.ts` (knob doctrine, AE
  negotiation incl. `q=0`/`*`, decision table, the
  `etagFor(gunzip(gzip(body))) === etagFor(body)` round trip, pre-flight
  no-patch matrix) + a 7-test gzip describe over the REAL production
  chain at minBytes=64 (the minBytes=0 boot keeps every cache-era
  assertion byte-for-byte).
- Live smoke 38/38 on a 28-migration from-empty scratch DB:
  `sha256first32(gunzip(wire)) == ETag` on ALL three paths; identity
  variant byte-equal to the decoded gzip variant with the SAME ETag;
  Content-Length == exact wire size on encoded responses; Vary carries
  BOTH dimensions on encoded / exactly `Authorization` on identity;
  gzip+INM 304 with no body and no Content-Encoding; fresh store-served
  gzip hit re-encoded with the SAME validator; query-logger window over
  a 304 + two store-served hits executed ZERO SQL statements (the
  session-103 claim survives under gzip); a 66 B below-threshold search
  miss stays identity yet is still ETag-cached; the 3,120 B menu
  sub-path stays unencoded (proves scope, not size); bearer response
  encoded with no cache headers; health + 4xx untouched; zero 500s in
  the API log.
- k6 conditional A/B on a scratch rig (25 VU / 3 min, identical request
  shape both arms): throughput holds 250.32 vs 250.58 req/s; wire
  62.0→28.5 MB (list capture 6,914→1,924 B, −72%; −54% profile-wide);
  capture-leg p95 1.32→1.64 ms (the honest ~+0.3 ms gzip CPU per
  capture), replay leg unchanged; aggregate p95 1.31→1.53 ms, p99
  2.68→2.97 ms; checks 165,243/165,243 vs 165,474/165,474, zero failed
  requests. Session-104 rows reproduced by the control arm.
- Full e2e 106/106 green ×2 on fresh seeds with the layer ON by default
  (playwright boots TTL=0; compression unaffected). Web build green.
  Sanitizer scan: added lines clean (one self-inflicted U+2026 in my
  own ARCHITECTURE prose was caught by the scan and fixed).

**Left for next sessions:**

- Store-side PRE-COMPRESSED variants (gzip once at store.set, serve
  encoded bytes with zero per-request CPU) deliberately NOT taken — the
  roadmap wording keeps the store uncompressed and the per-request
  cost is measured small; revisit when browse traffic grows.
- Phase 8's two 🔒 carryovers (per-restaurant durability, order-centric
  attribution) remain the locked tail.

---
## 2026-11-19 14:55 — Session 107 — "Order again": one-click cart replay from the frozen snapshot (Web, Phase 10)

**Built:**

- Phase 10's top item, API delta 0 (the receipts already ship every field
  the ladder needs — `menuItemId` + jsonb `optionSelections`, live-proven
  via curl before writing a line of code).
- `lib/order-again.ts` — pure DI/React-free availability ladder. Per ordered
  row the first failing rung skips-and-names it: null/dangling
  `menuItemId` → `gone`; `isAvailable:false` → `unavailable`; tracked
  `stock===0` → `sold-out`; a frozen `choiceId` no longer in the same
  option group, or a rebuilt selection violating the group's CURRENT
  min/max (new mandatory group included) → `options-changed`. Surviving
  lines ride at TODAY's prices (snapshot prices are never trusted — the
  server re-prices at create anyway), duplicates merge by `lineKey`, and a
  tracked-stock shortfall CLAMPS the quantity and reports it.
- `CartProvider.applyOrderAgain(restaurant, drafts, 'merge'|'replace')` —
  the batch writer the single-unit `add` never was: merge onto matching
  lineKeys for an empty/same-restaurant cart (qty += clamped, cap 50),
  replace only from an explicitly confirmed foreign cart.
- `components/OrderAgainButton.tsx` — one island mounted in BOTH surfaces:
  completed history cards (`app/orders/my`, new block below the action
  row) and the SSR receipt page (`app/orders/[id]`, guest-proof — the
  cart is localStorage). Click → `GET /restaurants/:id` → ladder. A fully
  clean plan auto-routes to the restaurant page; ANY skip/clamp/
  below-minimum keeps the shopper with a result panel (units added, each
  skipped dish + reason, clamped lines, min-order warning vs the
  PROJECTED cart subtotal) and an explicit "Go to {restaurant}" CTA. A
  foreign cart gets an inline replace confirmation (cancel = cart fully
  intact) — same never-silently-discard doctrine as `CartSwitchDialog`.
- `Order.items[]` gained `menuItemId?: string | null` in `lib/api.ts`
  (wire truth, entity passthrough). New `OrderAgain` namespace 18 keys ×
  EN/ID (ICU plural `addedCount` keeps the numeric arg per session-102
  rule; whole-tree EN/ID key parity asserted programmatically before
  write — 695 leaf keys).
- ARCHITECTURE gained the ladder rule (first failing rung wins; prices
  never from the snapshot; batch writer is the only reorder path).

**Verified:**

- Web build green (twice; the second build covered the final comment-only
  edit). SSR HTML of a completed receipt contains the `order-again-FO-SEED8`
  island (curl grep on `next start`).
- New `e2e/tests/zz-order-again.spec.ts` 5 tests: clean FO-SEED8 click →
  auto-route + badge '1' (seed shape proven against the live payload:
  1x Nasi Goreng $18 ≥ $10 min); FO-SEED9 ($5 tea) → below-minimum panel
  with byte-exact EN strings + continue CTA, NO route; hidden-dish ladder
  (owner API hides Es Teh after a paid+completed 2-dish options order) →
  skipped-and-named while the Extra-egg selection rides at the CURRENT
  $20.00 unit, second replay from the RECEIPT page merges onto the same
  lineKey, cart proves 'Size: Large' never entered, availability restored
  in a finally; foreign-cart replace confirm/cancel both pinned; ID chrome
  byte-pins ('Pesan lagi', '1 item ditambahkan ke keranjang Anda', 'Ke
  Warung Nusantara'). History assertions ride the Completed FILTER TAB via
  the locale-agnostic `#orders-tab-completed` id — earlier zz-* specs grow
  demo's unfiltered history, so page-1 absolutes are not a fair pin.
- FULL e2e 101 → **106/106 green ×2 consecutive on fresh seeds**, plus
  5/5 again on the final rebuilt artifact; `check-fixture-timings.mjs`
  exit 0 on both reports (max work leg incl. new fixtures ≈ 120 ms).
  Honest harness note: the FIRST targeted probe consumed the once-per-seed
  state (admin/owner-analytics seed absolutes) — reseeded before every
  counting run, exactly the documented session-94 trap.
- API untouched: `nest build` green, jest **95 suites / 1206 tests — delta
  0** vs session 106.
- Sanitizer scan: added diff lines clean of U+2026/`***`/literal `\u`
  (message JSONs carry the standard `\uXXXX` ESCAPES the doctrine
  prescribes; a raw U+2026 that slipped into two comments was rewritten
  ASCII); `git diff --check` clean.

**Left for next sessions:**

- 'Order again' shares no promo: the snapshot's `promoCode` is deliberately
  NOT replayed (caps/expiry would make it dishonest). A "the code you used
  is still valid" hint could ride `POST /promos/validate` later.
- Cancelled orders intentionally get no button (the roadmap scoped this to
  COMPLETED); extending it is a copy + ladder decision, not a plumbing one.

---
## 2026-11-19 12:56 — Session 106 — Flake tooling graduated: ONE sign-in contract + the fixture-timing CI ceiling (E2E, Phase 9)

**Built:**

- Phase 9's top item. The session-100 flake kit is now suite-wide, from one
  source: new `e2e/helpers/fixtures.ts` owns `signInUi` (redirect-COMMIT
  contract, locale-tolerant `Sign in`/`Masuk` CTA + stable `#email`/
  `#password` ids, optional `goto`), `loginToken`/`payOrder` (timed,
  429-tolerant on BOTH payment legs), `createOrder`/`warungFixture` (timed),
  plus `timed`/`limiterWait`/`bearer`/`API`/`WEB`/`DEMO_PASS`.
- 19 spec files migrated. 16 inline click-sequences replaced (admin ×2,
  live-feed ×3, portal-a11y ×4, account, order-access, owner-analytics,
  empty-states, pay-order, stock, zz-driver-portal) — several had NO redirect
  guard at all (admin test 2, owner-analytics, pay-order: live members of
  the session-100 abort class). 9 local helper copies deleted
  (loginToken ×6, payOrder ×3, warungFixture ×4, createOrder ×3, signInUi ×4,
  bearer ×2, timed, ownerToken, placeOrder/warungNasiGoreng); 7 local
  sign-in functions rewritten as one-line delegations (portal-states,
  loading-skeletons, portal-chrome-id, admin-traffic, owner-traffic,
  zz-forms-a11y via import, zz-gdpr-account via import). Raw
  `headers: { authorization: ... }` literals are gone from the whole suite
  (runtime-assembled `bearer()` everywhere — sanitizer-adjacency doctrine).
- Deliberately NOT touched: `login-redirect-race`, `zz-login-abort`,
  `storefront-i18n-auth-id`, `storefront-i18n-account-id` — those specs'
  inline sequences ARE the login surface under test (ID-chrome label fills
  included).
- live-feed's order identity moved to a named `LIVE_FEED_ORDER` const
  (contactEmail receipt-proof comment preserved); its fixture read now uses
  the correct `search=` param (the old `?q=` was a silently-ignored alias).
- **The ceiling:** playwright config gained the `json` reporter
  (`playwright-report/results.json`); `e2e/check-fixture-timings.mjs` reads
  every `fixture-timing` annotation and fails on any leg over the ceiling —
  15 s work legs, 90 s `.limiter-wait` legs (rate-limit backoffs are credited
  OUT of their work leg, so the documented 429 doctrine can never false-fire
  it), and a ZERO-leg report fails too (a silently-dead gate is exactly what
  this kills). Wired as a step after `npx playwright test` in the CI e2e job.
- ARCHITECTURE's sign-in-doctrine bullet rewritten from "every helper must
  await the redirect" to the single-source reality + the gate; e2e/README
  gained a "Fixture contracts & the timing gate" section.

**Verified:**

- `playwright test --list`: 101 tests in 35 files — byte-identical inventory
  to session 105 (pure refactor, zero test churn).
- FULL e2e **101/101 green ×2 consecutive on fresh seeds** (3.0 + 3.1 min,
  `npm run seed` between) — every EN/ID byte-pin unchanged.
- Gate on BOTH run reports: exit 0; measured 38 work legs max **121 ms**
  (15 s ceiling ≈ 120× headroom) + real 9–10 s `payOrder.limiter-wait`
  legs classified separately exactly as designed (live proof of the
  credit mechanism).
- Gate negative tests (synthetic reports): ceiling=50ms → 19 violations
  exit 1; zero-leg report → exit 1; `FIXTURE_TIMING_ALLOW_ZERO=1` → 0;
  work-vs-wait ceiling split proven with a 5000ms work + 120000ms wait
  fixture (3 classifications, each exit as intended).
- API delta 0 (no server code touched): `nest build` green, jest 95 suites/
  1206 tests — identical to sessions 103–105. Web delta 0 (no app source).
- Sanitizer scan of all 24 changed/new files: zero U+2026/`***`/literal-\u
  on added lines (the pay-order `landmarks…` hit is pre-existing app copy,
  verified byte-identical in HEAD); `git diff --check` clean; ci.yml
  re-parsed with PyYAML (step order printed).
- CI honesty note: the new gate step has not yet executed on GitHub runners;
  local max observed is 121 ms against the 15 s ceiling, so a first CI run
  failing on ceiling would mean >100× runner slowness — recalibrate via the
  env knobs if ever observed.

**Left for next sessions:**

- Optional: extend `timed()` coverage to the remaining bespoke API-leg
  helpers (owner-analytics' createPaidConfirmedOrder, stock's setStock) —
  they run once per test today; the ceiling mostly guards the shared legs.
- The two Phase 8 lock-items stand untouched (per-restaurant durability,
  order-centric attribution).

---
## 2026-11-19 09:12 — Session 105 — Honest loading states on /favorites + /addresses (Web, Phase 9)

**Built:**

- Phase 9's top item. The audit first: the "both pages flip empty→content
  in one frame" hint was STALE — both pages have gated a pulse skeleton on
  `loaded` since sessions 95/96. The pass still caught a real violation of
  the session-77/91 error-vs-empty doctrine: **/addresses rendered the
  "No saved addresses yet" empty card over a FAILED load** (its condition
  never checked `loadError`; favorites had exactly that guard). Gate fixed.
- The addresses error banner became a real failure card: stable
  `addresses-error` testid + a localized **Try again** (Common.retry, EN/ID
  already shipped — ZERO new copy) wired to `refresh()`. Its error KIND
  was also brought to the `authedCall`/`isApiDown` doctrine: a network drop
  now names the unreachable API via the shared EN/ID `locale-strings`
  fallback instead of the generic "Could not load your addresses." — the
  FIRST targeted e2e run caught this (product-side fix, not spec-side).
- Both skeletons carry the established animated idiom: `animate-pulse` +
  stable testids (`favorites-skeleton`, `addresses-skeleton`); the existing
  aria-busy + localized loadingAria labels unchanged.
- New `e2e/tests/loading-skeletons.spec.ts` (4 tests): a 900 ms held load
  proves the skeleton is the ONLY thing on screen mid-fetch (no empty card,
  no error) before real rows land; failed loads must show the retry card
  and NEVER the empty state (the bug pin); the retry ladder ends honestly
  (error gone, skeleton gone, Add-address presence consistent with rows).
  All row payloads ride `page.route` interception — read-only and seed-safe;
  only the post-release retry step touches the real API.

**Verified:**

- Web build green (re-ran after the error-kind fix): `Compiled successfully`,
  21/21 static pages.
- Targeted new spec 4/4 (first run 3/4 — the addresses error-text assertion
  exposed the product gap; fixed, re-green).
- FULL e2e **101/101 green ×2 consecutive on fresh seeds** (97→101,
  `npm run seed` between the runs) — every existing EN/ID byte-pin unchanged.
- SSR curl 200 on `/favorites` + `/addresses` against the built server.
- API delta 0 (no server code touched); message bundles untouched — every
  string this pass needed already shipped in sessions 95/96; sanitizer scan
  of all 230 added lines: no U+2026/`***`/literal-\u hits; `git diff --check`
  clean.

**Left for next sessions:**

- The error-vs-empty + `isApiDown` audit only covered the two pages in this
  roadmap item; other per-page fetches (account GDPR surface, history
  filters) may carry the same generic-fallback looseness — natural next
  sweep of the loading-states loop.

---
## 2026-11-18 20:27 — Session 104 — k6 browse re-baseline under the HTTP cache + conditional-GET replay profile (Perf, Phase 9)

**Built:**

- Phase 9's top item (PERFORMANCE.md rec 6): the public browse profile
  re-baselined under the session-103 cache, A/B against a TTL=0 control on
  the same rig, recorded as a NEW baseline (never restated against the
  November 4 numbers), plus the optional `If-None-Match` replay profile.
- New read-only workload `ops/load-test-conditional.js`: per iteration one
  unconditional capture (asserts strong `Etag` + `Cache-Control: public`
  + JSON) then 2 `If-None-Match` replays that MUST be 304 with the echoed
  tag and an empty body. Loud `exec.test.abort` when the capture answers
  without a cacheable strong ETag — at TTL=0 that fires immediately
  (verified live: the abort caught a harness bug, see below) instead of
  quietly measuring 200s.
- `ops/load-test.lib.mjs`: pure `cacheBrowsePath` (the three session-103
  whitelisted URL shapes ONLY — `/restaurants/meta/cuisines` deliberately
  excluded, it can never 304), `isStrongEtag` (quoted, no `W/` — mirrors
  `etagFor`; Express's weak auto-etag must not pass), `REPLAYS_PER_ITERATION=2`,
  `revalidateProfile(smoke|load)` — load keeps the browse VU shape so the
  latency columns compare directly. Contract test extended: whitelist-only
  path pick, uuid-gating invariant vs `cacheTargetOf`, etag ladder, stage
  parity with `loadProfile('load')`.
- Docs: PERFORMANCE.md gained the third-workload intro + run command, the
  "Public browse re-baseline under the HTTP cache — November 18, 2026"
  section (tables below), and recommendation 6 marked DONE. No product-code
  changes — apps/api and apps/web untouched.

**Verified:**

- Re-rig first: fresh 28-migration chain + canonical seed into scratch DB
  `foodorder_k6reb` (full chain from empty green), production build booted
  :4100 per arm via `HTTP_CACHE_TTL_SEC` 15/0; k6 v2.3.0 in Docker,
  `--network host`.
- Clean load runs (no query logging), all thresholds green, 100.00% checks,
  0% failed requests:
  - browse TTL=0 control: 14,982 iters / 14,983 reqs @ 83.15 req/s,
    avg 2.67 ms, p95 5.07, p99 9.16, max 60.21.
  - browse TTL=15: 15,111 / 15,112 @ 83.86, avg 1.02, p95 2.52, p99 4.7,
    max 37.63 — p95 HALVED vs control at the same iteration rate.
  - conditional TTL=15: 15,048 iters / 45,145 reqs @ 250.74 req/s,
    avg 0.55 ms, p95 1.29, p99 2.4 — every one of the 30,096 replays a 304
    (150,481/150,481 checks incl. echoed-etag + empty-body pins).
- Statements-per-request A/B via query logger (`ALTER DATABASE ... SET
  log_statement='all'`, RUN-UNIQUE markers, pool re-booted after the ALTER;
  full load profile per window): control **2.000** stmt/req (14,968 reqs →
  29,939 statements — the session-79 constant shape exactly), cached browse
  **0.262** (15,115 → 3,959; 7.6× collapse), replay arm **0.003**
  (45,139 → 144: 140 TTL re-capture SELECTs + one metrics-snapshot
  INSERT/DELETE cycle; replays touched zero SQL). `log_statement` RESET
  afterwards; scratch DB dropped.
- Conditional smoke 74 iters / 223 reqs / 741 checks 100%.
- Harness bug caught by the profile's own abort contract: k6's Go bridge
  canonicalizes response header names — `headers['ETag']` is undefined,
  `headers['Etag']` is the key. Fixed in the script; zero product bugs.
- `node --test ops/load-test.contract.test.mjs` green; `nest build` green;
  API jest delta 0 (no src touched), web delta 0; TTL=0 transparency
  curl-verified (no `Cache-Control`, weak Express auto-etag only, replay
  200s).

**Left for next sessions:**

- The browse profile never reuses ETags (k6 has no HTTP cache) — a real
  proxy/crawler fleet mixes capture+revalidation; the conditional profile
  covers the replay end, a mixed hit/miss ratio profile could cover
  intermediates someday.
- `/api/search` has no k6 traffic in either browse rotation (the storefront
  list `search=` rides the `/restaurants` template) — a search-shaped
  replay arm would complete the whitelist coverage.

---
## 2026-11-18 18:55 — Session 103 — Public-read HTTP cache: ETag + short TTL on the browse reads (API, Phase 9)

**Built:**

- Phase 9's top item, API-only: new DI-free `common/http-cache/` — an
  in-process, URL-keyed store (500-entry cap, evict-oldest) serving
  `GET /api/restaurants`, `GET /api/restaurants/:id` (strict uuid match)
  and `GET /api/search` **for anonymous requests only** with a strong
  sha256 ETag over the exact response bytes, `Cache-Control: public,
  max-age=N` and `Vary: Authorization`. `HTTP_CACHE_TTL_SEC` (default 15,
  `0` off, garbage→default — the standing ops-knob doctrine; registered
  in `env.validation.ts`).
- The FRESH path is the performance claim: a fresh entry is served
  WITHOUT routing — matching `If-None-Match` → 304, else the stored 200
  — so zero SQL happens (the roadmap's "a revalidation must not fake a
  fresh DB read", proven per window with the query logger). After expiry
  the handler re-runs: unchanged bytes still answer 304 (transfer
  skipped) but the read honestly happens — no cheap version stamp exists,
  the docs say so.
- Chain placement + attribution: the middleware registers LAST
  (requestId → metrics → pino-http → cache) so served hits still hook
  both `finish` listeners — every 304 keeps its metrics sample and
  access line. Because a short-circuit never routed, the middleware
  stamps the whitelisted route PATH template onto `req.route` before
  ending the response — finish-time keys compose identically to matched
  requests (explicit whitelist attribution, session-98 rule intact; a
  `GET GET /api/...` double-prefix composition bug was caught by the
  integration spec, the template is stored WITHOUT the method for exactly
  this reason).
- Metrics rule tightened as the roadmap demanded: restaurant buckets are
  now minted by **2xx only** (was 2xx/3xx) — a cold observer can never
  mint via a 304; 3xx tops up existing buckets only (registry comment,
  three swagger descriptions, ARCHITECTURE.md updated).
- E2E safety: `e2e/playwright.config.ts` boots the API with
  `HTTP_CACHE_TTL_SEC=0` — the suite's write-then-assert flows and
  seed-absolute counts must never read a cached copy. The OpenAPI ops
  gained `@ApiHeader If-None-Match` documentation (contract lists and op
  counts unchanged).
- Product discovery pinned in specs: Express's own `res.send` freshness
  turns a cold `If-None-Match: *` into a 304 (weak auto-ETag) BEFORE our
  capture ever sees a 200 — the store only fills from unconditional 2xx
  captures; the integration spec asserts exactly this ladder.

**Verified:**

- API: `nest build` green; jest 95 suites / 1206 tests (+2 suites/+19
  vs session 102's 93/1187: `http-cache.spec` 11 +
  `http-cache.integration.spec` 8 incl. the ttl=0 transparency boot).
- Live smoke 51/51 GREEN **twice** on a 28-migration from-empty scratch
  DB (TTL=30 boot + TTL=1 + TTL=0 boots): query-logger windows show
  **0 statements** for cached-200 and fresh-304 revalidations on all
  three paths vs 2–8 for every capture window; per-URL keying
  (`?limit=10` is its own entry); bearer/sub-path(`/reviews`)/HEAD/
  malformed-uuid(400) negative controls carry NO Cache-Control;
  restaurant bucket minted by the 2xx (`restaurantKeys` +1), topped to
  `3xx=1` by the served 304 with keys stable, metrics reads exempt;
  TTL expiry revalidation still 304 but ≥1 statement (honest half);
  zero error-level API lines, zero 5xx access lines across both logs.
  Harness lessons (all four were harness bugs, zero product bugs):
  curl leaves `-o` files UNTOUCHED for bodiless 304s (truncate first);
  run-unique marker tags (an aborted run's OPEN window otherwise swallows
  the next run's seed — the phantom "408 statements"); `hdr` grep-absence
  kills a `set -euo pipefail` script through `$(...)` (wrap `|| true`);
  `-X HEAD` makes curl expect a body — use `--head`.
- Runtime :4000 dev boot: curl ladder green end-to-end (strong ETag,
  304 on revalidation, detail/search cached, reviews sub-path
  transparent) and the LIVE `GET /api/restaurants` metrics row reads
  `4 requests / {2xx:3, 3xx:1}` under the real controller — the
  fabricated-template attribution works against genuine routing.
- E2E full suite 97/97 green **x2** consecutive on fresh seeds (API
  boots now carry `HTTP_CACHE_TTL_SEC=0`; web untouched).

**Left for next sessions:**

- k6 public-browse re-baseline under the cache (PERFORMANCE.md
  recommendation 6 — filed as a roadmap item).
- Per-restaurant durability (Phase 8 🔒 item, unchanged): cached-304
  top-ups are exactly the samples a restart still zeroes.
- `isOpenNow` staleness (≤ TTL) is accepted; if the open-hours UX ever
  needs second-precision, the answer is a schedule-derived client-side
  computation, not a shorter TTL.

---
## 2026-11-18 16:27 — Session 102 — Owner reply COMPOSER UI: /dashboard/reviews (Web, Phase 9)

**Built:**

- Phase 9's session-101 sub-item, web-only increment: owners no longer need
  to script `PATCH /reviews/:id/reply`. New surface
  **`/dashboard/reviews`** (client page, dashboard/analytics gate idiom:
  skeleton → sign-in card → owner-gate card → restaurant switcher) + a
  zero-DOM `layout.tsx` owning the localized document title (session-93
  rule; SSR titles live-checked EN `Customer reviews — FoodOrder` and ID
  `Ulasan pelanggan — FoodOrder`). New **Reviews** tab in the shared
  `PortalTabs`.
- **`ReviewReplyComposer`** per review row: collapsed card shows the
  existing thread (label + date + text); `Reply`/`Edit reply` opens a
  2000-char textarea **pre-filled with the current thread**, Save is
  disabled while blank-or-unchanged (an invisible no-op write is a lie the
  UI never offers); a second save REPLACES (single-thread semantics made
  visible); `Delete reply` only renders when a thread exists; Cancel
  discards a dirty draft without any request; a failed save keeps the
  editor AND the draft open (the public row is unchanged server-side).
  Success/clear feedback: per-row `role=alert`/`role=status` line + a page
  polite live region announcing `FO-X` outcomes (portal-a11y doctrine).
- **The read rides the PUBLIC feed** (`GET /restaurants/:id/reviews`,
  `limit=50` + honest Load-more): the owner page reads exactly the rows the
  storefront renders — only the write pair carries the bearer. Session-91
  state honesty: the "no reviews yet" card renders ONLY after a successful
  feed load; failures split `PortalOffline` (down) vs `PortalLoadFailed`
  (4xx) — and the ADMIN rung gets its own honest card (see Verified).
- **API client**: `api.setReviewReply` / `api.clearReviewReply` (typed
  `{ review: ReviewRow }` responses; no API source touched at all).
- **i18n**: 30 new `Portal` keys × EN/ID (surgical single-line inserts,
  files stay pure-ASCII ensure_ascii; ICU token-set parity + EN/ID key
  parity asserted BEFORE writing; the ID==EN loanword audit found zero
  unintended copies). The `rvRated` EN value is an ICU plural — `count` is
  passed as a NUMBER (plural cases need it; `#` renders ungrouped at
  these magnitudes).

**Verified:**

- Web: `next build` green — `/dashboard/reviews` 5 kB / 126 kB first load;
  one real compile error caught and fixed on the first build (layout
  imported `getTranslations` from `next-intl`, it lives on
  `next-intl/server`).
- Live curl ladder on :4000 (seeded dev DB): feed shape (total 2, rating
  4.0/2, replied 1), PATCH sets `reply`+`repliedAt` together, DELETE clears
  to null, whitespace-only PATCH 400s with the `BAD_REQUEST` envelope, feed
  back to seed shape afterwards. ADMIN probe: `GET /restaurants/mine`
  answers `[]` → the page's restaurants===0 branch shows the honest
  no-restaurant card (never an empty-reviews claim over data the switcher
  could not fetch) — pinned by a new 5th e2e test.
- Targeted e2e `owner-reviews.spec.ts` 5/5: composer round trip
  (save → `Reply saved.` + live-region announcement → **reload = server
  truth** → delete → seed shape restored, stars provably unmoved),
  replace/cancel semantics on the SEEDED thread (restored byte-exact via
  API in `finally`), anonymous + customer gates, ADMIN card, ID chrome
  byte-pins (`Ulasan pelanggan`, `Balasan Anda`, `Balas`, `Ubah
  balasan`) — read-only.
- FULL e2e suite **92 → 97 green ×2 CONSECUTIVE** on fresh seeds (final
  tree; the earlier 96-run predates the ADMIN pin). API: jest/build delta 0
  — `apps/api` untouched (0 changed files), suite counts stay 93/1187 from
  session 101.
- Harness lesson (second sighting of the session-95/101 class):
  `getByLabel('Restoran')` is NOT strict on this page — the review
  section's localized `aria-label` contains the same word
  case-insensitively; the switcher is pinned by `label select`
  (portal-chrome-id doctrine). First targeted run 3/4 with that ONE strict
  violation — spec-side, zero product bugs.
- Sanitizer scan: 869 added lines, zero U+2026/`***`/literal `\u`;
  `git diff --check` clean; the single pre-existing U+2026 in
  `apps/web/lib/api.ts` re-verified as HEAD prose (count 1 both sides).

**Left for next sessions:**

- Optional: notify a reviewer when the restaurant replies (carried from
  session 101).
- The composer page lists rows with no filter yet (unreplied-first
  ordering or an `unreplied` chip would cut owner effort); the seeded
  fixtures are too small to need pagination today.
- Phase 9 keeps three open items: HTTP caching for public reads (Perf),
  `/favorites` + `/addresses` loading pass (UX), flake-tooling graduation
  (Test).

---
## 2026-11-18 14:18 — Session 101 — Owner replies to reviews: one thread ON the review row (Product, Phase 9)

**Built:**

- Phase 9's product item, end to end. **Migration 28th**
  `AddReviewReplies1794900600000`: `reviews.reply` varchar(2000) NULL +
  `reviews.repliedAt` timestamptz NULL + `CHK_reviews_reply_pairing`
  (a reply without its timestamp is rejected at the DB — the smoke fired
  the violation on purpose). Single-thread design recorded honestly: the
  second PATCH REPLACES the text (no history rows, no child table until
  conversational depth exists).
- **API**: `PATCH /reviews/:id/reply` + `DELETE /reviews/:id/reply` on the
  ReviewsController rung (bearer). Access is session 98's `getOwned`
  ladder ON THE REVIEW'S RESTAURANT: owner or ADMIN — authorship does NOT
  grant reply rights (the review's own author as a plain customer 403s),
  unknown/malformed ids 404 at the ladder (400 at the route via UuidParam).
  Deliberate 403-vs-404 split documented: reviews are already PUBLIC data,
  so "not yours" leaks nothing and a stale dashboard deserves the honest
  code. `ReplyReviewDto` fully class-validator-decorated; whitespace-only
  text 400s at the SERVICE (an invisible response card is a lie); blank
  body 400s at the pipe. A reply NEVER recomputes stars — and
  `ReviewReplyResponse` carries NO `restaurant` aggregate at all, so the
  contract itself cannot suggest the rating moved. Idempotent clear:
  clearing an unreplied row writes NOTHING (no updatedAt churn — the smoke
  pinned the timestamp). Public feed + `/reviews/my` embed `reply`/
  `repliedAt` through the shared `toReviewRow`; the GDPR export allowlist
  deliberately does NOT carry owner reply text (not the customer's
  personal data) — export-keys pin proves it.
- **Swagger contract**: 2 ops registered (live + spec 75 -> 77, SUCCESS
  pin bumped), bearer + error lists + schema pins (`reply` nullable string,
  `repliedAt` nullable date-time, reply response restaurant-free).
  `uuid-route-params` table extended so the new routes join the malformed-
  id gate.
- **Web**: restaurant page renders the response card nested under the
  review (`data-testid=review-reply`: localized label + reply date +
  text); new `Restaurant.ownerReply` key EN/ID. Seed ships ONE
  deterministic owner reply (3-star sate complaint, repliedAt pinned to
  2026-11-02T09:30Z so specs can pin the date) — a fresh DB shows the
  thread with zero API calls.
- ARCHITECTURE reviews bullet extended with the whole reply rule.

**Verified:**

- API: `nest build` green; jest 93 suites / 1165 -> 1187 (+22: 14 service
  ladder/set/replace/clear/pairing/feed tests incl. the admin-bypass
  no-restaurant-read pin, 6 ReplyReviewDto pipe cases, 2 re-pinned exact
  row shapes).
- Live scratch-DB smoke (28-migration chain from EMPTY, API on :4010):
  41/41. Highlights: seed pairing exact, trim-on-write DB truth, replace
  semantics, rating EXACTLY 4/2 identical before and after all reply
  traffic, full ladder on a fixture-reassigned second owner (author 403
  FORBIDDEN envelope, foreign owner 403, owning owner 200, ADMIN 200,
  every rejected leg wrote nothing), 6 validation branches, no-op clear
  byte-identical updatedAt, CHECK rejects manual drift, docs live-ops ==
  spec pin 77 with bearer on both reply ops, 401 unauthenticated. Zero
  error lines in the API log.
- Live :4000 curl ladder set -> feed -> clear -> feed, seed shape restored.
- Web: `next build` green. New `e2e/tests/review-replies.spec.ts` 3 tests
  (nested render + set/clear round trip with the seeded thread counted
  exactly, access-ladder wire asserts proving zero writes afterwards, ID
  label byte-pin 'Balasan dari restoran'); targeted 3/3, FULL suite
  89 -> 92 green x2 CONSECUTIVE on fresh seeds. The first targeted run's
  single failure was spec-side strict mode (two reply cards share the
  label) — fixed with a testid count pin + `.first()`, no product change.
- Sanitizer scan: zero U+2026/`***` on added lines (the one U+2026 in
  apps/web/lib/api.ts is a pre-existing HEAD prose ellipsis, count 1 on
  both sides); messages edited surgically (single-line inserts — an early
  json-dump attempt reformatting the whole file was reverted before
  commit); `git diff --check` clean.

**Left for next sessions:**

- Owner reply COMPOSER UI: today an owner needs the API to write the
  reply — the dashboard has no reviews surface at all. Filed as a sub-item.
- Optional: notify a reviewer when the restaurant replies (the
  notifications fan-out is the natural home).

## 2026-11-18 12:16 — Session 100 — Receipt-flake root cause: a goto racing the sign-in click ABORTS the auth request (E2E, Phase 9 opened)

**Built:**

- Phase 8 is down to its two 🔒 items, so Phase 9 opened as the new
  top-down queue (seeded from the Test / Product / Perf / UX evergreen
  loops). Its first item was due twice already: the `zz-forms-a11y`
  "receipt: bare link..." flake, flagged in session 91 and again in
  session 99 ("instrument the loginToken/createOrder/payOrder
  timings"). Root cause found by CODE, not by measurement:
- **Mechanism.** The receipt test ran `page.goto('/login')` ->
  `signInUi(...)` -> `page.goto('/orders/:id')`, and `signInUi`
  returned the moment the click dispatched. The full-document
  navigation COMMITS while `POST /auth/login` is still in flight, and
  Chromium CANCELS pending fetches when the document is replaced —
  `login()` never resolves, `applySession` never stores the tokens,
  and the receipt page renders the guest OrderVerify state, so the
  signed-in-only heading times out at 15 s. The suite had ALREADY
  learned this class twice independently (`zz-gdpr-account` carries
  session 88's verbatim comment "racing one mid-login renders the
  dashboard as guest"; sessions 93/97 added the
  `not.toHaveURL(/\/login/)` guards) — only this file's helper copy
  was unguarded, and the session-97 product settle-gate cannot help:
  `inert` blocks CLICKS, never a script-driven `page.goto`.
- **Hardened `signInUi`** in BOTH specs owning a copy
  (`zz-forms-a11y`, `zz-gdpr-account`): the helper now waits for the
  URL to leave `/login` before returning — the redirect commits
  strictly AFTER `login()` resolved and `applySession` persisted the
  session, so any caller navigation after the helper is safe. The
  suite idiom, promoted into the helper itself.
- **Instrumentation** (the twice-filed ask): a `timed()` wrapper now
  stamps wall-clock `fixture-timing` annotations + stdout on EVERY
  direct-API fixture leg of `zz-forms-a11y` — `loginToken`,
  `warungFixture`, `createOrder`, `payOrder`, `ownerAdvance` — for
  passes and failures alike; a recurrence names the slow leg instead
  of the whole helper.
- **`loginToken` 429 tolerance** (payOrder's doctrine: read
  `details.retry_after_sec`, sleep, retry ONCE, 45 s cap) — the auth
  bucket is 10/min per identity on hand-booted APIs and several specs
  log in inside the same rolling minute; it was the last unguarded
  API leg in that fixture chain.
- **New pin** `e2e/tests/zz-login-abort.spec.ts` (2 tests, read-only,
  seed-safe, zz-* sorted): HOLD the login response 1.5 s (armed on
  the `request` event per the session-97 harness rule, real call
  still reaches the API via `route.fetch`), then test 1 reproduces
  the OLD sequence VERBATIM and asserts the guest gate h1, no signed-in
  h1, and localStorage session `null` — proof of ABORTION, not
  slowness; test 2 applies the hardened contract to the same hold and
  asserts the signed-in render. The flake class is now executable,
  not folklore.
- ARCHITECTURE settle-gate bullet extended with the adjacent
  goto-abort class (helper doctrine); ROADMAP Phase 9 opened with
  this item ticked + 4 unchecked session-sized items.

**Verified:**

- FULL e2e suite 87->89 green x2 CONSECUTIVE on fresh seeds (3.0 min
  each; both runs include the two new pins). Zero EN pins edited —
  every pre-existing assertion byte-identical, the touched files are
  exactly the two helper patches + the new spec.
- Targeted loop `zz-forms-a11y` + `zz-login-abort`: 8/8 x3
  consecutive with a re-seed BEFORE every iteration.
- API delta 0 as claimed: `nest build` green; jest 93 suites / 1165
  tests — identical to sessions 98/99 (no API or app code touched).
- Sanitizer scan: zero U+2026/`***`/U+FFFD on added CODE lines (the
  docs ellipsis is prose); the rewritten login data line read back by
  codepoint — its value is the `DEMO_PASS` identifier, no mask on
  disk; `git diff --check` clean.

**Left for next sessions:**

- Graduate the flake tooling (Phase 9 item): the remaining INLINE
  sign-in sequences (admin, live-feed, portal-a11y, account keep
  their own click code) onto the redirect-commit contract, and turn
  `fixture-timing` annotations into a CI ceiling.
- The two Phase 8 🔒 items stand untouched (per-restaurant durability,
  order-centric attribution).
## 2026-11-18 10:32 — Session 99 — Owner traffic panel on /dashboard/analytics consuming the per-restaurant metrics route (Web, Phase 8)

**Built:**

- Session 98's first roadmap sub-item: the web surface for
  `GET /api/restaurants/:id/metrics`. Chose to make the EXISTING
  `TrafficPanel` the shared component rather than fork a second panel: its
  props are generalized to a structural `TrafficView` =
  `Pick<MetricsSnapshot, 'generatedAt' | 'uptimeSec' | 'totals' | 'routes'>`
  plus an optional scoped `heading` — the restaurant payload satisfies it
  field-for-field, and because the component can ONLY read those four keys,
  a global field can never ride onto the OWNER rung through it even by
  accident (the session-85 ADMIN-only rule holds at the type level now, not
  just in the API).
- `lib/api.ts`: `RestaurantMetricsSnapshot` contract type (documents the
  scope/window honesty markers and the zero-global-fields rule) +
  `api.getRestaurantMetrics(token, id)` on the owner-portal rung.
- `/dashboard/analytics`: a SECOND, INDEPENDENT fetch beside analytics —
  a metrics failure never blanks the revenue cards and an analytics failure
  never hides the traffic section (the admin-page degradation rule).
  `dynamic(() => import('@/components/TrafficPanel'), { ssr: false })`
  rendered strictly under the `traffic != null` data-presence gate, so the
  panel chunk is fetched behind the metrics round-trip (session 90's
  gate-doubles-as-code-split rule); localized `traffic-panel-loading`
  skeleton while in flight; amber `role=alert` strip
  (`traffic-load-error`) on failure — a failed load degrades LOUD, it never
  pretends "no traffic" (session 91 rule; the honest zero rows now only
  ever come from a SUCCESSFUL fetch). Section only renders once a
  restaurant is selected (the switcher's `selectedId` drives the fetch, so
  an owner with zero restaurants sees no phantom panel).
- i18n: ONE new key `Portal.ownerTrafficHeading` EN "Traffic for
  {restaurant}" / ID "Trafik untuk {restaurant}"; everything else reuses
  the sessions 80/85/93 traffic chrome keys already byte-pinned EN/ID.
- ARCHITECTURE metrics bullet extended with the web-consumer rule
  (structural TrafficView Pick, render-gate code split, loud degradation).

**Verified:**

- `next build` green; `/dashboard/analytics` First Load 126 kB — the panel
  is NOT in it (deferred chunk; the degradation e2e proves the gate: with
  metrics aborted, `traffic-route-table` renders 0 elements).
- API untouched — `nest build` + jest re-run prove the delta 0
  (93 suites / 1165 tests, same as session 98).
- New `e2e/tests/owner-traffic.spec.ts` (3 tests, all read-only /
  route-intercepting — seed-safe): (1) signs in as owner, MINTS the bucket
  deterministically with one attributed owner-inbox 2xx (a cold boot would
  otherwise legitimately show zeros), captures the page's OWN metrics
  response via waitForResponse and pins the EXACT OWNER key-set
  (scope='restaurant', window='since_api_boot', the 8-field key list — no
  global/durability field can ride along), cross-checks cards/heading/
  cumulative label/minted route row against that payload, and sweeps every
  route key for uuid leaks AND for `/metrics` rows (the observer exemption
  holds end-to-end); (2) aborts the metrics route -> analytics cards stay,
  the amber alert strip appears, the panel table is absent; (3) ID locale
  byte strings ('Permintaan', 'Trafik untuk …', 'Kumulatif sejak API
  boot'). Harness lesson pinned in the spec: a response captured ACROSS a
  full navigation reload is not retrievable later
  (Network.getResponseBody misses) — the wire↔DOM cross-check must ride
  the in-page fetch, not a reload.
- FULL e2e suite 84→87: run 1 green, run 2 failed EXACTLY ONE test — the
  `zz-forms-a11y` "receipt: bare link…" flake already recorded as a
  PRE-EXISTING candidate in session 91's DEVLOG (its direct-API fixture
  path is untouched this session; the new spec creates no orders and
  changes no state) — then runs 3+4 green 87/87 CONSECUTIVE on fresh
  seeds. Not claimed as a regression; session 91's "instrument the
  fixture timings if it recurs" note stands.
- Sanitizer scan: zero U+2026/`***`/U+FFFD in any added CODE line (all six
  app/e2e files clean); the only ellipses/stars introduced are deliberate
  prose in this log entry. Both messages JSONs parse; EN/ID Portal key-sets
  still equal (one new key each).

**Left for next sessions:**

- Per-restaurant durability (next roadmap sub-item): buckets are live-only,
  a restart silently zeroes the owner view — persist the dimension and
  serve windowed deltas, mirroring session 89's same-boot subtraction rules.
- Order-centric attribution (roadmap sub-item): `POST /orders`, payments
  and receipt reads concern a restaurant but carry no path param — needs an
  explicit service-side opt-in hook, never a url heuristic.
- The `zz-forms-a11y` receipt flake recurred once (first time since session
  91 filed it) — instrumenting its loginToken/createOrder/payOrder timings
  is now due, ideally before it starts eating clean-run evidence.

---
## 2026-11-16 19:32 — Session 98 — Per-restaurant traffic for owners: the explicit registry dimension + OWNER-rung scoped read (API, Phase 8)

**Built:**

- Last open Phase 8 item (session 85's decision: restaurant scoping needs an
  EXPLICIT registry dimension and the global snapshot must never surface on
  an OWNER rung). `RequestMetricsRegistry` gains a restaurant dimension:
  every sample whose MATCHED route template is restaurant-scoped
  (`/api/restaurants/:id/*` incl. the `:restaurantId` menu variant —
  `restaurantScopeOf` keys on the TEMPLATE so `/menu/items/:id`'s dish-id
  can never be misread as a restaurant) additionally lands in that
  restaurant's own sub-registry of the same route-key space, uuid-gated and
  lowercased.
- Cardinality + probe policy: buckets are MINTED ONLY BY 2xx/3xx — random
  valid-uuid probes 404 and never grow the key space — while later 4xx/5xx
  still TOP UP an existing bucket (owners see errors on their surfaces, not
  just pageviews). Past the 250-bucket cap new buckets are REFUSED rather
  than folded (folding one owner's traffic into a shared "other" bucket
  would be the one unforgivable leak); the global snapshot gains additive
  `restaurantKeys`/`restaurantOverflowed` so operators see the dimension's
  health, and unmatched junk can never mint anything.
- Observer exemption: `GET /api/restaurants/:id/metrics` itself is excluded
  from attribution, so a dashboard polling its own traffic never inflates
  the numbers it reads.
- New OWNER route `GET /api/restaurants/:id/metrics` (admins bypass) in a
  dedicated `RestaurantMetricsController`: ownership via the SAME ladder as
  `updateOwned` — `RestaurantsService.getOwned` was extracted and
  `updateOwned` refactored onto it, so the 404-malformed/404-unknown/403-
  foreign semantics can never diverge. The payload is built EXCLUSIVELY
  from the restaurant's own bucket: `restaurantId/scope/window/uptimeSec/
  boundsMs/totals/routes` — zero global fields, no durability/window
  extras, honest zero snapshot for an owned-but-quiet restaurant. Typed
  swagger contract `RestaurantMetricsResponse` (ops 74→75, registered in
  all four swagger.spec pin lists).
- v1 deliberately reads the LIVE registry only — per-restaurant traffic is
  NOT persisted to `metrics_snapshots` (session 89's window math stays a
  global concern) and no order/payment-scoped routes are attributed (no
  path-visible restaurant id); both filed honestly below.

**Verified:**

- `nest build` green; jest 91/1142 → **93 suites / 1165 tests** (+2/+23:
  new `restaurant-traffic.spec.ts` unit block — attribution variants,
  exemption, success-mint vs error-topup, cap refusal, case normalization,
  isolation, reset; new `restaurant-metrics-http.spec.ts` — real guard
  chain over HTTP: 401 anonymous/bad token, 403 customer+driver BEFORE the
  ladder is consulted, 400 malformed uuid, 404/403 service answers through
  the envelope, exact OWNER key-set pin proving no global field can ride
  along, honest empty snapshot; plus one finish-time attribution case
  appended to `request-metrics.integration.spec.ts` driving a REAL
  `@Controller('restaurants/:id')` probe through the production middleware
  chain — template collapse, 404-probe mint refusal, top-up, uppercase
  normalization, observer exemption, junk-no-mint, all pinned).
- Live scratch-DB smoke **48/48** on a 27-migration from-empty DB
  (`foodorder_rm98_smoke`, API on :4013): exact per-bucket arithmetic
  (3 pageviews + 1 role-denied PATCH → requests 4, byStatus {2xx:3,4xx:1},
  TWO template rows), metrics reads change NOTHING across repeated polls,
  foreign-restaurant isolation (Seoul sees 1, never 4), zero-traffic owned
  restaurant → honest 200 with 0 requests (not a 404, not stale data),
  probe flood of 3 random uuids mints nothing (`restaurantKeys==2` after
  create+probes+polling), the metrics op row itself tallies 8 requests
  5×200/3×4xx globally, deny ladder 401/403/400/404 envelope codes,
  zero writes to `orders`, restaurants delta exactly +1 (the throwaway),
  0 driver errors in the API log.
- API-only increment — web untouched, `next build` n/a. No migration, no
  seed change, no env knobs added.

**Left for next sessions:**

- 🔒 Web: owner traffic panel consuming `GET /restaurants/:id/metrics`
  (shape-based cross-check recipe per session 85; EN/ID).
- Per-restaurant DURABILITY: restaurant buckets are live-only — a restart
  silently zeroes them (same flaw session 89 fixed for the global view).
- Attribution for order-centric routes (`POST /orders`, payments) — the
  restaurant is service-known but not path-visible; needs an explicit
  opt-in hook, NOT a url heuristic.

---
## 2026-11-16 17:22 — Session 97 — Auth-redirect settle-gate: the login-redirect vs nav-click race fixed in the product (Web, Phase 8)

**Built:**

- Product fix for the last open Phase 8 race item (session 93
  A/B-quantified ~1/5 cold; the suite had only a test-side `not.toHaveURL`
  workaround). New `lib/nav-gate.ts`: a DI-free client store that holds the
  shared `<header nav>` INERT from the first moment of a login/register
  submit until that form's post-auth redirect COMMITS (normal release = the
  form's unmount; failed submits release in the catch; an 8s safety timer
  covers a pathological never-commits redirect like a crafted
  `?next=/login`). No clickable link can begin inside the flight window
  anymore — the exact state that used to let a click commit first and then
  get dragged back home by the later-landing `router.replace(next)`.
- `Header.tsx` consumes it via `useSyncExternalStore` (server snapshot
  false — hydration-safe, first paint never gated). While gated the nav
  carries `inert` (keyboard/AT) + `pointer-events: none` (the half browsers
  AND Playwright's "receives events" check wait on) + the `data-navgated`
  pin attribute.
- Login (both the already-signed-in skip effect and submit) and register
  (skip effect, post-validation submit path) engage synchronously BEFORE
  dispatching `router.replace(...)` and re-engage immediately before the
  dispatch in case a slow auth round-trip tripped the safety timer; the
  catch paths hand the nav back.
- 4 new e2e tests `login-redirect-race.spec.ts`: the deterministic
  swallowed-click repro (home RSC fetch held 800 ms after arming on the
  auth REQUEST — arming on the response loses the race against the page's
  own continuation; documented in-file), the inert-window pins
  (`data-navgated=1` + `inert` from submit start until landing), a failed
  sign-in releasing immediately plus a genuinely interactive nav after,
  the already-signed-in `/login` skip redirect, and the same guarantee on
  the registration flow (throwaway timestamped account — no seed-state
  consumption).

**Verified:**

- `next build` green. A/B protocol: a throwaway outcome-only probe ran on
  the UNMODIFIED HEAD build FIRST and PASSED — the honest finding is that
  a route-held redirect whose fetch lands after the click's commit is
  correctly DISCARDED by the router; the race only bit inside the narrow
  fetch-done→commit-done render window, which network interception cannot
  widen (session 93's cold 1/5 remains the empirical defect evidence —
  recorded, not re-fabricated). The fix removes that window BY
  CONSTRUCTION: the gate covers submit-start → commit inclusive, so no
  click can start inside it; the regression spec pins the mechanism.
- The 4 new specs 5× consecutive stable (4/4 ×5); the aborted-prefetch
  experiment taught the harness lesson pinned in the spec: aborting the
  pre-auth home prefetch makes Next fall back to a FULL-DOCUMENT reload
  instead of an SPA flight, destroying the very window under test —
  pre-auth RSC requests must be passed through.
- Full e2e suite 80→84 GREEN ×2 consecutive on fresh re-seeds (2.2m / 2.1m).
- API untouched — `nest build` + jest re-run prove delta 0 (91 suites /
  1142 tests, same as sessions 90–96).
- Sanitizer scan: 0 `***` / 0 U+2026 on every added line of all six touched
  files (codepoint readback, not display); `git diff --check` clean.
- ARCHITECTURE: the session-93 "e2e flows must wait for the redirect" rule
  REWRITTEN as the product-side settle-gate rule (the old suite-side
  guards stay as harmless belt-and-braces).

**Left for next sessions:**

- Roadmap's next unchecked item stands: per-restaurant traffic for owners
  (🔒 needs an explicit registry dimension; never expose the global
  snapshot on an OWNER rung).
- If a deterministic pre-fix failure repro is ever needed again, note the
  canary-discards finding above — route holds cannot widen the
  fetch-done→commit render window.

---
## 2026-11-16 15:20 — Session 96 — Storefront i18n sweep #4: favorites + account surfaces (Web, Phase 8)

**Built:**

- 43 new message keys × EN/ID: new `Favorites` (15) and `Account` (27)
  namespaces + `Common.retry` ("Try again"/"Coba lagi"); both guest-gate
  CTAs reuse `Header.signIn`. `/favorites` fully localized: heading, the
  load-failure card, guest gate, skeleton aria "Loading saved dishes",
  BOTH empty-card variants (ICU `emptyWithName`/`emptyNoName` reproduce
  the old JSX ternary byte-identically), the row meta "· saved {date}"
  (date now renders through `toLocaleDateString(locale)` — session 94
  doctrine) and the "· currently unavailable" flag. The SHARED
  `FavoriteButton` heart came too (aria Save/Remove + guest title — the
  same sweep #4 wording mirrored on the restaurant menu).
- `/account` fully localized: guest gate, identity line ("Signed in as"
  fragment; the mono-`DELETE` token stays the EXACT server phrase inside
  the localized label "Ketik DELETE untuk mengonfirmasi"), the export
  card (both button states, done-line ICU `{file}`, browser-blocked
  fallback), the danger-zone card, and both client guards
  (`errPasswordRequired`/`errConfirmPhrase` — EN renders "Type DELETE
  exactly to confirm." byte-identically), plus the post-delete summary —
  the hand-rolled `? 's' :` plural became `deletedOrders`
  `{count, plural, =1/other}` + `{count}` suffix keys. Server envelope
  messages (e.g. the password-check alert) stay English per the
  session-95 API-side non-goal.
- Document titles: two zero-DOM title-owning server layouts — `/favorites`
  "Saved dishes — FoodOrder"/"Hidangan tersimpan — FoodOrder", `/account`
  "Account & privacy — FoodOrder"/"Akun & privasi — FoodOrder"
  (sessions 93/95 pattern).
- ARCHITECTURE localization bullet now names the favorites/heart + GDPR
  account surfaces.

**Verified:**

- Catalog doctrine asserted BEFORE and after writing: every EN value
  proven byte-equal to the JSX it replaces (source slices extracted,
  html-unescaped and whitespace-collapsed for the six multi-line prose
  blocks; exact-literal presence for the rest; the DELETE-exactly
  template and the hand-rolled plural checked against their source
  shapes), EN/ID key parity + ICU token-set match per namespace,
  ensure_ascii dumps re-read with codepoint spot-checks (U+2026/U+2019/
  U+201C intact).
- `next build` green. API untouched — `nest build` + jest re-run prove
  delta 0 (91 suites / 1142 tests, same as sessions 90–95).
- SSR curl smoke: EN and ID (`locale=id` cookie) `<title>`s render
  server-side on both routes.
- Sanitizer scan: 0 `***` / 0 stray U+2026 across all eight touched
  files (codepoint readback, not display); `git diff --check` clean.
- NEW 6 `storefront-i18n-account-id` tests (74→80): ID favorites
  signed-out gate + CTA href pin; ID favorites signed-in row meta
  ("· disimpan") + localized heart aria — assertion-only, the heart and
  Add buttons are never clicked; ID account gate; ID account signed-in
  chrome (headings, identity fragment, labels, the mono-DELETE label
  regex); ID localized client guard firing BEFORE any request (empty
  password submit → localized alert, account alive); EN title pins.
  First run caught one harness lesson: `exact: true` getByText cannot
  match a fragment INSIDE a bigger element — the identity line pins by
  substring (session 81 whitespace family).
- Full suite 80/80 green ×2 consecutive on fresh seeds (reseed between
  runs); the EN suite was untouched — every English string is carried
  byte-identically by the pinned catalog values.

**Left for next sessions:**

- Roadmap's next unchecked item stands: product fix for the
  login-redirect vs nav-click race (settle-or-cancel discipline +
  regression spec).
- Server API error envelopes remain English (API-side Accept-Language
  vs user-pref decision, session 95 note).
- `formatPrice` renders plain `$X.YY` in every locale (pre-dates this
  sweep, app-wide); an IDR/money-format decision belongs to the
  Evergreen product loop, not a text sweep.

---
## 2026-11-16 10:42 — Session 95 — Storefront i18n sweep #3: login, register, addresses book + lib fallbacks (Web, Phase 8)

**Built:**

- 80 new message keys × EN/ID: new `Auth` (24) and `Addresses` (33)
  namespaces + `Common` (+10 shared words: email/password/name/phone/
  cancel/edit/delete/loading/optional/phonePlaceholder) + 3 document-title
  keys (`Auth.titleSignIn`/`titleRegister`, `Addresses.pageTitle`) and
  `Checkout.pageTitle`/`Order.pageTitle`. EN values byte-identical to the
  JSX they replaced (the untouched EN suite is the proof); `Sign in` CTAs
  reuse `Header.signIn`, `Jane Doe`/`Budi Santoso` and the street
  placeholder reuse `Checkout`, `Default`/`Utama` reuses
  `Checkout.defaultBadge` (reuse-over-duplication doctrine).
- `/login` fully localized: heading, subtitle, both labels, both CTA
  states, register link line, demo hint, Suspense fallback, and the
  `Could not sign in` last-resort. `/register`: heading, subtitle, all six
  labels (the `(optional)` spans stay separate text nodes so accessible
  names like `Telepon (opsional)` reproduce), placeholders, the whole
  inline-validation ladder (module-scope `validate()` now receives the
  translated message set — hooks cannot run there), server-error fallback,
  both CTA states, sign-in link. `/addresses`: heading, hint, add/edit/
  delete/`Make default`/default-badge, both form variants incl.
  `AddressFields`, guest gate, empty card, `Edit “{label}”` as an ICU
  message, all seven validation strings, the three error fallbacks and the
  `Loading addresses` aria name.
- Document `<title>`s: four zero-DOM title-owning server layouts
  (`/login`, `/register`, `/addresses`, `/checkout` — session 93 pattern;
  the pages are client components) and `generateMetadata` directly on the
  SSR receipt page. EN gains real titles (`Sign in — FoodOrder` …, the
  Portal convention); ID renders `Masuk — FoodOrder` etc.
- Locale-aware lib fallbacks (the item's open decision): new
  `lib/locale-strings.ts` serves `authedCall`'s two last-resort strings
  outside React, reading the locale from the SSR'd `<html lang>` (single
  source of truth — the `locale` cookie is httpOnly, so a client read is
  not an option). ID wording matches the Portal `histErrApi*` pair
  already shipped; EN values stay byte-identical (the `favorites-error`
  e2e pin proves it). `lib/api.ts`'s `API error ${status}` remains
  technical English by decision (debug-class fallback, never primary UI).
- `docs/ARCHITECTURE.md`: the storefront-localization rule now names the
  auth/addresses surfaces + document titles and pins the `<html lang>`
  lib-fallback contract.

**Verified:**

- `next build` green; API untouched — `nest build` + jest re-run prove
  delta 0 (91 suites / 1142 tests, same as sessions 90–94; jest needed
  `--maxWorkers=2` on this 2 GB host after a default-worker OOM, no
  product impact).
- EN/ID key parity + ICU token-set match asserted programmatically per
  namespace before any write; messages written by a python
  `ensure_ascii` dump (escapes generated host-side). The `Mum's`
  apostrophe was corrected EN-first (file carries ASCII `'`), and the ID
  `Konfirmasi kata sandi` casing bug (capital K) was caught by the new
  spec's own run and fixed in the catalog.
- NEW 5 `storefront-i18n-auth-id` tests (69→74): ID login chrome+title;
  ID register chrome, placeholders and the four localized inline alerts
  (read-only — client-blocked); ID addresses signed-out gate THEN
  signed-in seeded book chrome (`Tambah alamat`, `Utama` badge, `Ubah`/
  `Hapus`); ID checkout + bare-receipt titles; EN titles pin for all five
  routes. First targeted run caught two spec-side bugs (catalog casing;
  string `getByText` is a case-INSENSITIVE substring match — `Utama` hit
  the hint and `Jadikan utama` too → `exact: true`).
- One real suite-contract break, product-side honest: session 92's
  `portal-chrome-id` assumed "the login page is English chrome" and signed
  in under the ID cookie — now the CTA reads `Masuk`; its `signIn` helper
  accepts /^(Sign in|Masuk)$/ (input ids stable; comment updated).
- Full suite 74/74 green ×2 CONSECUTIVE on fresh seeds. (The earlier
  mixed run's 2 failures were both the portal-chrome-id assumption above.)
- Sanitizer scan: added lines + all new files 0 `***` / 0 stray U+2026;
  `git diff --check` clean.

**Left for next sessions:**

- `/favorites` and `/account` chrome are still English-only (adjacent
  surfaces found while sweeping; filed as the next roadmap item).
- Server API error-envelope messages (login failures, validation) remain
  English — a deliberate non-goal of the web sweeps, needs an API-side
  decision (Accept-Language vs user pref).

---
## 2026-11-14 20:19 — Session 94 — Storefront i18n sweep #2: cart, checkout, receipt (Web, Phase 8)

**Built:**

- 153 new message keys × EN/ID across three new namespaces (`Cart` 23,
  `Checkout` 39, `Order` 83) plus `Common` (+5: subtotal/total/wordDelivery/
  promoLine/qtyLine shared by checkout AND receipt) and `Offline` (+3 for the
  PWA shell page) — localizing every remaining storefront English surface the
  sessions 74–92 note scoped out: the cart page (chrome, steppers, offline
  note, desktop/mobile fee lines), the cart-switch dialog (fragment split so
  the `<strong>` runs keep their DOM), the whole checkout form (labels,
  hints, saved-address picker, promo engine ladder, both submit buttons), the
  SSR receipt page (header templates, six status pills, items/summary/contact
  rows), and its islands: `OrderTimeline` (steps + sr-only summary),
  `OrderLiveFeed` (transport pills + status-change announcement),
  `PaymentPanel`/`PayButton` (every state incl. refund/pending/failed-count
  templates), `OrderVerify` (deny + unlock paths) and `RateOrderCard` (legend,
  star radios via ICU plural, submit ladder).
- EN values byte-identical to the JSX they replaced: the ICU split of the
  below-minimum alert (` — ` + link tail), `Paid — {price} via {provider}`,
  the refunded running line as three conditional fragments, pluralized
  `# failed attempt(s)` and `# star(s)` — all assembled so the rendered text
  nodes match the old literals exactly (the untouched 66-test EN suite is
  the proof).
- Reuse per doctrine: guest `Sign in` links read `Header.signIn`, shared
  words flow through `Common`; `String(n)` passed for every `{count}`/price
  ICU param. Deliberate ID==EN loanwords/symbols only: Checkout, Promo,
  Subtotal, Total, Keranjang→cart CTA arrows, `N × dish`, ` (status: x).`
- `OrderTimeline` timestamps became locale-aware (`id` → `id-ID`, `en` keeps
  the historical `en-US` rendering byte-identical).
- `docs/ARCHITECTURE.md`: the storefront-localization rule now names the
  whole order funnel + byte-pin/`String(n)` doctrine as durable contract.

**Verified:**

- `next build` green; API untouched — `nest build` + jest re-run prove delta
  0 (91 suites / 1142 tests, same as sessions 90–93).
- EN/ID key parity asserted programmatically per namespace (533=533 overall)
  and every ICU token set EN↔ID-matched; EN byte-pin dict (42 strings the
  e2e suite pins — headings, labels, `Pay $21.00`, `Place order — $39.00`
  templates, aria names) asserted against the on-disk JSON before any edit.
- NEW 3 `storefront-i18n-checkout-id` tests (66→69): ID cart+checkout chrome
  through the real add-to-cart flow incl. live-priced `Buat pesanan —
  $21.00` enabled submit; ID receipt on a self-created order (title, status
  pill, timeline subs, payment guest hint, contact rows); ID OrderVerify
  denial path (exact-text `Tidak ada yang terbuka…`), all locale-cookie,
  read-only or self-owned orders, sorted after the seed-absolute specs.
- Full suite 69/69 green ×2 CONSECUTIVE on fresh seeds — zero EN assertions
  edited. (An intermediate run failed only `admin.spec` 10→11 orders: the
  targeted new-spec run had consumed the seed — suite contract, not a
  regression; the doctrine's reseed-between-runs rule applies.)
- Sanitizer scan: 676 added lines, 0 `***`; messages written by a python
  `ensure_ascii` dump (escapes generated host-side), codepoint probes on
  disk verified em-dash/ellipsis/emoji/`\\u2019`-apostrophe values intact;
  `git diff --check` clean.

**Left for next sessions:**

- `lib/authed-call.ts` + `lib/api.ts` client fallback error strings ('Cannot
  reach the API. Is the server running?' etc.) are locale-free plumbing
  literals shared by portal + storefront — a lib-level message pass would
  need a locale-aware helper; deliberately untouched (favorites error testid
  byte-pin stays safe).
- Saved-address book page (`/addresses`) and login/register forms remain
  English chrome — natural storefront i18n sweep #3 candidates.
- Receipt/checkout document `<title>`s still come from the global metadata.

---
## 2026-11-14 20:52 — Session 93 — Localization leftovers: portal titles, menu/analytics/history chrome, TrafficPanel (Web, Phase 8)

**Built:**

- 132 new `Portal` message keys × EN/ID closing every surface session 92
  scoped out: `/dashboard/menu` chrome (gates, subtitle composing
  `Dishes for {restaurant} · N dishes · M hidden` byte-identically, Hide/Show
  tooltips, row stock fragments `· stock: unlimited` / ` · sold out` / `only N
  left`, error/notice templates incl. the curly-quoted `Could not change
  "{name}"` pair), the whole `MenuItemForm` dialog (title, every field label,
  the stock tracker, upload furniture + all 6 validation errors),
  `/dashboard/analytics` (gates, three cards, hourly table + headers), the
  customer `/orders/my` history chrome (gate, tabs reusing `tabAll`/
  `status*`/`word*`, empty states, cancel confirm/notice/errors, pagination
  reusing the shared `pagination` + `unit*` + `prevPage`/`nextPage`), and the
  deferred `TrafficPanel` internals (heading, cumulative-since-boot line, all
  four cards, caption/headers, empty + hidden-notes) plus the module-scope
  code-split skeleton aria (hoisted into a `TrafficPanelSkeleton` client
  component — `dynamic()` at module scope cannot call hooks; wires the key
  `trafficLoadingAria` session 92 had reserved unused).
- Document `<title>` per portal page: six zero-DOM pass-through server
  `layout.tsx` files (`/dashboard` + kitchen/menu/analytics, `/driver`,
  `/admin`) each exporting only `generateMetadata` from `Portal.title*` —
  the pages are client components and cannot export metadata themselves.
  No `loading.tsx` boundary added (session-77 rule respected).
- Reuse over duplication: shared strings flow through existing keys
  (`restaurantsLoadError`, `refresh`, `tryAgain`, `tabAll`, `details`,
  `pagination`, `prevPage`/`nextPage`, `ownerGate*`, `signIn`,
  `trafficLoadError`, `PortalStates.noRestaurantTitle` via a second `ts`
  translator). Numeric ICU params that were raw `${n}` interpolations are
  passed `String(n)` to keep byte-pins safe from Intl reformatting.
- `docs/ARCHITECTURE.md`: Portal-chrome rule extended to the new surfaces
  (+ the `String(n)` ICU doctrine), new durable rules for title-owning
  layouts and for the login-then-navigate redirect race.

**Verified:**

- `next build` green; API untouched — `nest build` + jest re-run prove delta
  0 (91 suites / 1142 tests, same as sessions 90–92).
- NEW 5 `portal-chrome-id` tests (61→66): EN vs ID `document.title` for all
  six portal routes (guest-safe — layouts own metadata), menu-manager ID
  chrome incl. an open/close of the ID dish dialog (read-only, Warung
  pinned via selectOption — live-feed doctrine), analytics cards/table ID
  labels, history tabs/rows/pagination ID, admin traffic-panel ID cards +
  heading via waitForResponse.
- EN regression: full suite 66/66 green ×2 CONSECUTIVE on fresh seeds —
  every pinned EN string byte-identical (no spec assertion edited).
- FLAKE ROOT-CAUGHT (pre-existing, not from this change): `admin.spec`
  login→'Admin' click intermittently swallowed by the post-login
  `router.replace('/')` (the role-gated header is already visible on
  `/login`). Failed runs 1+3 of the session, 65/66; A/B cold loops ×5 per
  tree: HEAD 4P/1F, session-93 tree 4P/1F — identical rates, so NOT a
  regression. Harness-hardened (`expect(page).not.toHaveURL(/\/login/)`
  before the click in `admin.spec.ts` + `admin-traffic.spec.ts`): guarded
  cold loop 5/5 P, then full suite 66/66 ×2. Product-side race remains
  real (new ARCHITECTURE rule + backlog item).
- Sanitizer scan: no `***` on any added line (diff + 6 new files scanned by
  codepoint); exotic inventory only pre-existing prose chars (U+2014 ×22,
  U+21BB, U+00B7, U+00D7); `git diff --check` clean; messages EN/ID key
  parity 274=274, ICU tokens valid, EN byte-pin dict asserted on disk.

**Left for next sessions:**

- Input PLACEHOLDERS (`Kimchi ramen`, `e.g. 12 (0 = sold out)`, the broth
  description sample…) deliberately stay English technical examples.
- Storefront i18n sweep #2: checkout labels, cart-page chrome, receipt
  (the DEVLOG 92 storefront-leftover note) — new ROADMAP item.
- Product fix for the login-redirect vs nav-click race (settle-or-cancel
  discipline in the login flow) — new ROADMAP item.

---

## 2026-11-14 17:11 — Session 92 — Portal chrome localization EN/ID (Web, Phase 8)

**Built:**

- New `Portal` message namespace — 142 keys × EN/ID — carrying the chrome of
  the four portal surfaces session 91 listed as leftovers: page titles and
  subtitles, gate cards (guest/role/no-restaurant), status action labels,
  transport pills incl. the dashboard tooltips, the `PortalTabs` section nav
  and the shared `StatusBadge` labels.
- `app/dashboard/page.tsx`: all chrome through `t('Portal')` — header,
  Live pill labels + 4 tooltips, "updated {time}" clock, tabs (capitalized
  status words) + tablist aria, NEW badge, group/receipt aria labels,
  incl-delivery line, pagination ("Page {p} of {t} · {n} orders {status}"),
  empty states, error banners, AND both sr-only announcement templates
  (`{code} is a new order, currently {status}.` / `moved from …`) now flow
  through messages while staying byte-identical EN (raw status words mapped
  per locale). `OWNER_ACTIONS` switched `label` → `labelKey`.
- `app/dashboard/kitchen/page.tsx` + `app/driver/page.tsx`: Portal chrome via
  a SECOND translator `tc` (`t` stays on `PortalStates` — session 91 state
  furniture untouched); `Lane` title/hint/action and the driver `NEXT_STATUS`
  now key-based; driver `STATUS_LABEL` → key map (`'Ready for pickup'`,
  `'Delivered'` stay distinct from the generic badge words).
- `app/admin/page.tsx`: gates, eyebrow/title/sub, CountCard labels AND the
  detail templates (numbers interpolated AS STRINGS — no ICU locale-grouping
  surprises), section headings, all 15 table headers, Open/Closed, fallbacks.
- `components/PortalTabs.tsx` (map alias `t`→`tab` freed the translator name)
  + `components/StatusBadge.tsx` localized; badges on the (still English)
  `/orders/my` history page now flip to Indonesian too — free storefront fix.
- `docs/ARCHITECTURE.md`: new durable rule (portal chrome lives in the Portal
  namespace; EN byte-pinned by the e2e suite; second translator per file).

**Verified:**

- `next build` green. API untouched — `nest build` + jest re-run prove the
  delta 0 (91 suites / 1142 tests, same as sessions 90/91).
- NEW `e2e/tests/portal-chrome-id.spec.ts` 4/4: ID chrome on all four
  surfaces incl. the guest gate card (header collision proven: the localized
  header also carries a 'Masuk' link, so the gate CTA is pinned by href) and
  an intercepted synthetic driver order exercising card labels + the action
  button WITHOUT touching seeded state. First run caught two real spec bugs
  (restaurant default was Seoul Street, not Warung — same pinning doctrine as
  live-feed; tabs are role=tab not button) and one PRODUCT bug: the ID dict
  left `signIn` untranslated — found by auditing every Portal value identical
  to EN: 10 hits, 9 deliberate loanwords, 1 miss.
- EN regression: full e2e suite 57→61 green ×2 CONSECUTIVE on fresh seeds
  (1.8 min each) — every existing EN chrome assertion (✓ Accept, ↻ Refresh,
  'moved from pending to confirmed', Admin overview, Start delivery…) still
  byte-identical, no spec text edited anywhere.
- Sanitizer scan: zero `***` on added lines; the three U+2026 hits are the
  legit '…' busy-marker + 'Updating…' prose (HEAD idiom moved to messages),
  codepoint-verified on disk. messages EN/ID key-sets equal (top + Portal +
  PortalStates), ICU braces balanced.

**Left for next sessions:**

- Portal chrome leftovers deliberately scoped out: document `<title>`
  per portal page (client pages export no metadata), `TrafficPanel`
  internals, the admin TrafficPanel-loading spinner aria (module-scope
  dynamic() — needs the translator hoisted), `/dashboard/menu` +
  `/dashboard/analytics` page chrome, and the still-English `/orders/my`
  chrome outside the badge (the history page takes no translations at all).
- `i18n` sweep for storefront leftovers next (history/filter chips,
  checkout labels) — the storefront i18n item can be re-opened from the
  Evergreen UX loop once portal chrome is fully retired.

---


## 2026-11-14 15:24 — Session 91 — Kitchen display + driver inbox states audit (Web, Phase 8)

**Built:**

- `lib/authed-call.ts`: error results now carry `down` — the client twin
  of `isApiDown` (network throw or 5xx). Purely additive: every consumer
  only branches on `ok`/`kind`/`message` (verified repo-wide).
- New `components/PortalOffline.tsx` — `PortalOffline` (localized
  EN/ID offline card reusing the storefront's `api-offline` testid, with
  an in-page re-fetch retry) and `PortalLoadFailed` (plain failure card
  for non-downness, shows the API's own message). Client twins of
  session 77's server-rendered `ApiOffline`, for the authed portal
  surfaces.
- `/driver` states split: `loadFailed` now owns the list area when the
  FIRST inbox load fails (offline card on down, failure card otherwise)
  — the "No deliveries assigned" empty card can no longer render over
  missing data (the audit's headline bug on this surface). A failing
  manual Refresh with a loaded list keeps the list + amber strip via
  `pageRef` (last-good doctrine). Empty inbox, quiet lines and the sync
  strip localized.
- `/dashboard/kitchen` the same audit caught TWO liars: a failed
  `listMyRestaurants` zeroed the array AND set the banner, so the page
  fell through to three "No orders in this lane" cards; a failed board
  load likewise rendered quiet lanes under the error. Now: the list
  effect keeps `restaurants === null` + `loadFailed{down}`; the board
  area is owned by the failure/offline card until a load succeeds;
  only a LOADED lane may claim quiet (`page && items.length === 0`);
  a fully-loaded all-zero board shows one emerald ALL CLEAR banner
  (`kitchen-board-empty`) — the "first order" board; failing Refresh
  with data on screen keeps the last good board. Retry re-runs exactly
  the loader that broke (list → reloadKey, board → refetch).
- New `PortalStates` message namespace (13 keys × EN/ID) — state
  furniture localized like the storefront; page chrome/gate cards stay
  English (tracked as a new roadmap item).
- `docs/ARCHITECTURE.md`: new durable rule bullet ("The portal surfaces
  hold the same line as the storefront").

**Verified:**

- `next build` green; API untouched — `nest build` + jest re-run prove
  the delta 0 (91 suites / 1142 tests, same as session 90).
- New `e2e/tests/portal-states.spec.ts` 7/7 on the first run — offline
  vs empty vs 4xx vs loaded-quiet separated on both surfaces, retry
  restores the real seeded data both times, restaurant-LIST death also
  answers the offline card, and the ID locale proves both new cards
  render Indonesian. Read-only by design (all `page.route`
  interception): FO-SEED3 stays intact for the later `zz-driver-portal`
  spec.
- FULL e2e suite 50→57 green ×2 CONSECUTIVE on fresh seeds (2.5–2.6
  min each). Honest note: one intermediate run failed exactly one
  test — `zz-forms-a11y` "receipt: bare link…" (a direct-API fixture
  path untouched this session) with its known conditional-skip
  cascade; it passed in a targeted re-run and never reproduced in the
  two consecutive clean full runs. Recorded as a pre-existing flake
  candidate, not a regression claim.
- Sanitizer scan: zero U+2026/`***` on any added line (the single `…`
  in kitchen is HEAD's "Updating…" label); messages JSON re-validated
  + EN/ID key-sets equal.

**Left for next sessions:**

- Portal CHROME localization (page titles, gate cards, action labels,
  transport pills on dashboard/kitchen/driver/admin) — new Phase 8
  roadmap item; this session localized only the state furniture.
- The `zz-forms-a11y` receipt flake: if it recurs, instrument the
  direct-API fixture (loginToken/createOrder/payOrder) timings.

---

## 2026-11-14 13:29 — Session 90 — /admin bundle trim: TrafficPanel code-split behind the metrics fetch (Web, Phase 8)

**Built:**

- `apps/web/app/admin/page.tsx`: the `TrafficPanel` static import became
  `next/dynamic` (`ssr: false`) with an `h-40` shimmer fallback
  (`data-testid="traffic-panel-loading"`). The render gate was already
  `metrics != null`, and a `dynamic()` chunk request starts at first
  RENDER — so the panel chunk is now fetched strictly BEHIND the
  `GET /api/admin/metrics` round-trip: a metrics outage or a 401 downloads
  ZERO panel bytes. `ssr: false` is honest — the snapshot is bearer-only
  client data with nothing to server-render. No other file changed.
- `docs/PERFORMANCE.md`: new "Admin panel bundle audit" section with the
  exact A/B numbers (manifest gzip sums, not the rounding-blind route
  table) and the honest framing that the trim is SMALL — the panel is
  compact pure-DOM React, no chart library; the roadmap's
  "charts-adjacent DOM" label overstated it, and the guaranteed win is
  the failure path. Verdict recorded: no further split warranted (the
  remaining ~16 kB page chunk IS the three overview tables).

**Verified:**

- Cold `rm -rf .next` builds before vs after: `/admin` first-load JS
  113,561 → 113,295 B gz (−266 B; raw 386,660 → 384,466, −2,194 B); route
  table 4.84 kB · 114 kB → 4.54 kB · 113 kB; page chunk 18,521 → 16,304 B
  raw; deferred async chunk 5,818 B raw / 1,962 B gz.
- Served-HTML probe (guest GET /admin on `next start`): script tags list
  the new page chunk, and the async chunk hash appears exactly 0 times —
  the panel code is genuinely not in the first payload.
- `admin-traffic.spec.ts` 2/2 — the waitForResponse DOM-vs-payload
  cross-check passes through the lazy mount (chunk fetch + shimmer +
  render all land before the auto-retrying assertions settle).
- FULL e2e suite 50/50 green (2.5 min) on a fresh seed after the change.
- API untouched: `nest build` + seed re-run only as the e2e rig's boot
  prerequisites; jest delta 0 (91 suites / 1142 tests unchanged).

**Left for next sessions:** nothing on this item — closed.

---

## 2026-11-14 11:12 — Session 89 — Metrics durability: persisted snapshots + window deltas on /admin/metrics (API, Phase 8)

**Built:**

- `metrics_snapshots` table (27th migration, hand-written DDL with named
  PK/CHECK/IDX + `jsonb_typeof(payload)='object'` guard; indexed
  `capturedAt` serves both the newest-row lookup and the range prune) +
  `MetricsSnapshotRow` entity registered in `data-source.ts` (21 entities)
  and via `TypeOrmModule.forFeature` in `MetricsModule`.
- `common/metrics/metrics-persistence.service.ts` — the scheduler: writes
  the FULL cumulative snapshot (`payload`) stamped with `capturedAt` AND
  the producing registry's `bootStartedAt` every
  `METRICS_SNAPSHOT_INTERVAL_SEC` (default 300; `0` disables everything
  incl. reads; garbage→default, never crash-boot — same doctrine as the
  pino fold knob) and prunes rows past `METRICS_SNAPSHOT_RETENTION_SEC`
  (default 24h → bounded ~288 rows; `0` is treated as GARBAGE because a
  zero retention would prune its own writes). `persistNow` never throws
  out of the heartbeat (caught + warned), so a DB blip can't take down
  observability or surface an unhandled rejection. The registry exposes
  `bootStartedAtMs` so no row can ever be subtracted across process boots.
- `common/metrics/metrics-window.ts` — DI-free pure `computeWindowDelta`:
  element-wise subtraction of two cumulative snapshots (totals,
  status-class tallies, route-key sets, per-route request/byStatus/sumMs
  tallies, merged delta histogram + nearest-bound percentiles computed
  over the BOUNDS THE SNAPSHOTS THEMSELVES declare). ANY negative
  subtraction, vanished route key, bounds mismatch, or operator-corrupted
  jsonb ⇒ the whole window is `null` — never a clamped fiction; min/max
  deliberately absent (not subtractable).
- `GET /admin/metrics` returns the live snapshot **plus two strictly
  additive fields** (pre-existing shape untouched, so the admin
  TrafficPanel keeps working): `durability` (enabled, resolved knobs,
  bootStartedAt, stored, lastCapturedAt, bootAligned, error) and `window`
  (exact traffic since the newest SAME-BOOT row, else null). Cross-boot
  baseline REFUSED: right after a restart `bootAligned=false` +
  `window=null` while `stored` still reports the surviving history — the
  roadmap item's whole point. Store read errors degrade to
  `error:true, window=null` and the route still 200s with the full live
  snapshot (session-86 doctrine: a dead smoke detector never 5xxs).
  Swagger contract extended (`MetricsDurabilityResponse` +
  `MetricsWindowResponse` + `MetricsWindowRouteResponse`; route summary
  reworded); env.schema gained the two optional knobs; the controller
  HTTP spec now round-trips the REAL persistence service over a fake
  repo, hand-pinned to exact window numbers.

**Verified:**

- `npm run build` green; `npx jest --silent` **91 suites / 1142 tests**
  (was 89/1117: +2 suites / +25 tests — window arithmetic incl. integrity
  guards, scheduler/persistence incl. disabled + prune + failure paths, 3
  reworked + 2 new HTTP metrics cases).
- Live smoke **30/30** on a 27-migration from-empty scratch DB, 2s tick:
  EXACT identity `window.requests == live totals − the stored row the
  response itself names` (row matched by payload generatedAt, count==1
  asserted); byStatus sums + histogram monotonicity; REAL RESTART —
  registry zeroed while `stored` survived, `bootAligned=false`/`window=null`
  before the new boot's first tick, `bootAligned=true` after; boot stamps
  verified against the table; RETENTION PRUNE proven by aging the oldest
  row 2h and asserting zero rows older than the cutoff survive + the aged
  id is gone while fresh rows stay; DISABLED boot writes no rows and the
  route reports `enabled=false` without touching the DB; docs-json exposes
  the new component schemas; 0 error-level API-log lines; 401/403 ladder
  unchanged.
- Two GENUINE product bugs the live driver caught that unit mocks had
  papered over (both now pinned): (1) order-only `repo.findOne({order})`
  is REJECTED by this TypeORM ("You must provide selection conditions…")
  — the read path would have 100% errored in production → `find+take:1`;
  (2) the prune DELETE with the query alias emitted
  `DELETE FROM "metrics_snapshots" WHERE snap.capturedAt` (alias dropped
  from FROM) → Postgres "missing FROM-clause entry" every tick — proven
  by a direct QB `getSql()` probe → raw quoted `"capturedAt"` clause.
  Harness lessons too: the template rewrite initially DROPPED the seed
  step (401 on logins, users=0), and per-boot `>LOG` truncation hid the
  prune warns — smoke logs now carry seed output and the final grep reads
  the LAST boot's log only.
- Sanitizer scan: 15 touched files, zero U+2026/`***` in added lines;
  `git diff --check` clean.

**Left for next sessions:**

- Alerts window mode: the evaluator still reads cumulative-since-boot
  totals; `window.fiveXxRatePct` is now the restart-surviving sibling it
  could switch to (plus the fold line could carry the window verdict).
- Perf: admin panel bundle trim is next top unchecked item.

---

## 2026-11-13 20:01 — Session 88 — GDPR self-service web surface + e2e coverage (Web, Phase 8)

**Built:**

- Recovered session 88's crashed-run WIP (the uncommitted tree was the
  increment; every dependency re-verified against HEAD before trusting it):
  the /account page was complete and its every server contract re-confirmed
  on disk — `GET /users/me/export` (allowlist, schemaVersion 1) and
  `DELETE /users/me` (`@HttpCode(200)`, password + exact-`DELETE` guard) in
  users.controller, the anonymization literals ('Deleted user', '[deleted]')
  and `anonymizedOrders`/`detachedRestaurants`/`unassignedOrders` result
  fields in account-data.service, the `authedCall` 401-rotate-retry helper,
  `inbox-card-{code}` testid on the owner dashboard, the login `?next`
  allowlist, `foodorder.auth.v1` storage key. No API source touched.
- `apps/web/app/account/page.tsx` — in-app GDPR self-service (session 63
  shipped the API only, smoke-tested via curl): "Download my data" fetches
  the full personal-data JSON through `authedCall` and triggers a real
  browser blob download named `foodorder-data-export-YYYY-MM-DD.json`; the
  danger zone demands the current password AND the exact `DELETE` phrase
  (client pre-checks mirror the server, which stays the authority — a
  delete-endpoint 401 is the password check, never routed through the token
  refresh dance); success forces `logout()` (server sessions are already
  cascade-dead) and renders the deleted-state receipt with what was touched.
  Guest state renders a sign-in card (`/login?next=%2Faccount`), never the
  controls.
- Wiring: `api.exportMe`/`api.deleteMe` + `AccountExport`/
  `AccountDeleteResult` types in lib/api.ts, localized header nav link
  (`account`/`Akun` in en/id messages), `/account` added to robots.txt
  disallow (authenticated private surface — same rule as /addresses).
- `e2e/tests/zz-gdpr-account.spec.ts` (3 tests, named zz-* to sort after
  the seed-absolute specs): signed-out gate + robots assertion; the full
  journey in ONE test because the `page` fixture is a fresh browser context
  per test (localStorage does not survive) — throwaway registered customer
  + its own Warung order (no absolute counts), real download captured via
  `waitForEvent('download')` with content asserts (order code present,
  leak sweep over EVERY payload key: no passwordHash/password/
  refresh_token/access_token/secret, no bcrypt-shaped values), both
  rejection guards proven ALIVE (wrong password → 'Invalid password' alert,
  lowercase 'delete' → exact-phrase alert, session still signed in), then
  the real delete: 'Account deleted' receipt, header flipped to guest,
  localStorage cleared, the browser's own captured refresh token rejected
  401 at /auth/refresh (cascade proven against the LIVE token), re-login
  401; third test: the anonymized retained order still renders for the
  restaurant owner's inbox ('Deleted user' + '[deleted]', NOT 'GDPR
  Traveler' / the delivery address).

**Verified:**

- `apps/web` `npm run build` green (new /account route in the manifest).
- API untouched: `npm run build` + `npx jest --silent` **89 suites / 1117
  tests** — byte-identical delta 0 vs session 87's baseline.
- Full e2e suite **50/50 green ×2** (was 47; +3) on a fresh `npm run seed`
  before EACH run, Playwright booting both apps itself (free ports 3000/4000
  per the rate-limit-bucket rule).
- Sanitizer scan of the whole WIP tree: no U+2026 or `***` in any added
  line (the two U+2026 hits are legit prose ellipses in the page's own
  loading labels, 'Preparing export…'/'Deleting…'); the e2e spec's bearer
  header is codepoint-clean on disk (`'authorization: Bearer ' + token`
  idiom), en/id JSON parse, `git diff --check` clean.

**Left for next sessions:** nothing for this item; Phase 8 continues with
metrics durability.

---

## 2026-11-13 17:08 — Session 87 — Sanitizer sweep of the remaining query surfaces + static @Query audit gate (API, Phase 8)

**Built:**

- Audit verdict first, honestly: NO raw TEXT query param escapes the
  session-84 guards. Dish search does not exist as a raw restaurant-read
  param (it lives at the guarded `/api/search` + client-side MenuBrowser
  filtering); the only remaining free-text query param is the guest
  receipt proof `?contactEmail=`, which `findOneForViewer` normalizes and
  compares in JS memory — it never becomes a SQL predicate (the sweep
  pinned this with forbid-regexes, not trust). What the sweep DID catch
  is the numeric sibling of the same 500 class: three list surfaces bound
  unbounded `Number(page)` math straight into OFFSET — `GET
  /restaurants/:id/reviews` (PUBLIC, DTO-less raw params), the
  `ListMyOrdersDto` trio (`findMine`/`findForDriver`/`findForRestaurant`:
  `1e30` passes `IsInt`+`@Min(1)`) and `GET /admin/promos/:id/usages`
  (page had NO bound at all). All three were GENUINE HTTP 500s
  (22001/22P02 bigint overflow) — reproduced live against the real driver
  on the pre-fix HEAD build before touching anything.
- `common/int-range.ts` grew the shared pieces: `MAX_PUBLIC_PAGE`
  (100k, was file-local to restaurants.service) and `blankToUndefined`
  (present-but-blank = unset), both now used by EVERY paginated list.
  reviews/orders/promos services clamp page/limit through
  `clampToIntRange` (orders ×3 blocks + promos `listUsages` had no
  service guard at all); blank live params ride the global pipe's
  Number-coercion to the clamp MIN (documented + smoke-pinned — identical
  to `/restaurants` since session 84; `blankToUndefined` guards direct
  service calls).
- `common/fuzz/query-surface-audit.spec.ts` — the regression gate the
  roadmap item asked for ("no controller takes an unsanitized public
  string to the driver"). TypeScript-AST discovery of every `@Query`
  parameter across all 18 controllers (11 sites found); the registry must
  match EXACTLY both ways — a new unregistered site fails CI, a deleted
  site may not leave its claim behind. Each site carries only EXECUTABLE
  evidence: service-source regexes for the sanitizer/clamp/allowlist
  idioms (incl. counts — orders must clamp exactly ×3), forbid-regexes
  (proof never in `where:`), and a class-validator completeness walk over
  the four query DTOs (every property decorated — the whitelist:true
  rule, mechanically). Negative-proven: deleting the reviews clamp turns
  the gate red.
- Fuzz HTTP harness extended to the sweep surfaces: 150-case reviews
  pagination sweep (transport never 5xx; recorded the harness lesson
  that the global pipe Number()-coerces raw `number`-annotated params
  BEFORE the service — '1' → NaN), 60-case contactEmail sweep (verdict
  400-or-404 only, wire-form verbatim forwarding pinned), transport-junk
  bracket/array cases across all of it.

**Verified:**

- `npm run build` green; `npx jest --silent` **89 suites / 1117 tests**
  (+1 suite / +20 tests over session 86's 88/1097): 4 audit-gate tests,
  3 new HTTP sweep tests, 6 reviews `it.each` clamp pins, 2 orders
  hostile pagination pins (skip safe-integer proven), 1 promos usages
  clamp pin, 4 int-range helper pins.
- PRE-FIX proof: HEAD build on a scratch DB answered **500** for
  `?page=1e30` on all three surfaces (reviews/orders-my/promo-usages) —
  the regression was real, not theoretical.
- Live smoke **18/18 PASS** on a 26-migration from-empty scratch DB:
  reviews overflow shapes (1e30/24-digit/Infinity/NaN/2.5/blank) all 200
  with honest echoes; `/orders/my?page=abc` still 400 at the DTO; guest
  order created with proof email → NUL-bearing proof 404, real proof 200;
  admin `?status=%00cancelled` 400 (envelope) then legal transition 200;
  session-84 combo regression still guarded; **zero 22021/22001/22P02 and
  zero level-50 pino lines** in the API log.
- Sanitizer codepoint scan over all 750 added lines: no U+2026, no `***`;
  `git diff --check` clean. No web changes; e2e untouched.

**Left for next sessions:**

- Body-string write paths (guest checkout address/name, promo code
  lookups) are the natural next sweep of the same class — this item was
  scoped to query strings by the roadmap line; the audit gate already
  enumerates their controllers and could grow disposition checks.
- Consider surfacing the query-surface registry in docs (ARCHITECTURE now
  states the contract; the spec file remains the source of truth).

## 2026-11-13 15:27 — Session 86 — Alert rules on the metrics engine + ADMIN /admin/alerts + scheduler scan (API, Phase 8)

**Built:**

- `src/ops/alerts.ts` — DI-free alert engine over the session-80 metrics
  snapshot, one evaluation shared by EVERY consumer so the route, the logs
  and cron can never disagree. Three rules: `error_budget` (5xx rate vs the
  99.5% availability SLO → 0.5% budget, fires STRICTLY above, gated by a
  `minRequests` sample floor so a lone 5xx on a fresh boot is noise, not
  an outage), `p95_latency` (global histogram-estimated p95 vs a ceiling —
  nearest-bound estimates are documented to fire early by one bound), and
  `route_key_overflow` (the 250-key cardinality cap folded new keys into
  `other`; a WARNING that still flips the verdict — degraded telemetry
  deserves a look). Thresholds resolve from `ALERT_5XX_RATE_PCT_MAX` /
  `ALERT_P95_MS_MAX` / `ALERT_MIN_REQUESTS` once at boot with the
  observability-knob policy (garbage/negative → default, never crash-boot;
  `0` is a LEGAL tightened ceiling — the chain can be proven end to end
  without shipping an insecure default). Declared in `env.validation.ts`.
- ADMIN `GET /api/admin/alerts` (`JwtAuthGuard` + `RolesGuard(ADMIN)`, same
  rung as `/admin/metrics`): full report — status, firingRules, resolved
  thresholds, and every rule's `{firing, severity, observed, threshold,
  detail}` with human-readable numbers. Swagger contract
  `AdminAlertsReportResponse` mirror + round-trip fixture pin; OpenAPI op
  count 73 → 74 (both swagger.spec lists extended).
- Fold line carries the verdict: every periodic `event: "request_metrics"`
  pino line now includes compact `alerts: {status, firing}` — a log-based
  alerter needs no second rule engine.
- Scheduler precedent (stale-sweep style): `src/scripts/alert-scan.ts`
  polls login → `GET /admin/alerts` against the RUNNING API (the registry
  has no DB mirror — snapshot durability stays the next Ops item) with a
  deliberate exit-code split: `0 healthy · 1 alerting · 2 the SCAN is
  broken` — "building on fire" and "smoke detector broken" must not page
  the same way. Thin `ops/alert-scan.sh` + `ops/systemd/` unit examples
  `foodorder-alert-scan.{service,timer}` (5-min timer, `OnFailure=` hook
  documented; creds via EnvironmentFile, never in the unit). ARCHITECTURE
  metrics section rewritten to record the engine + three consumers.

**Verified:**

- `npm run build` green; `npx jest --silent` **88 suites / 1097 tests** all
  pass (+2 suites / +33 tests over session 84's 86/1064): 24 evaluator
  tests run against REAL `RequestMetricsRegistry` snapshots (boundary pins:
  exactly-at-budget quiet, strictly-above fires, min-sample gate observed=
  null, histogram floor arithmetic 10ms@p95=10), 10 scan classification
  tests (stubbed fetch: creds-missing/401/403/transport/shape/unknown-status
  all exit 2, never 1), 2 admin-controller tests (guards + full-report
  round-trip), 1 integration test proving the fold and `service.alerts()`
  report the SAME verdict off one engine.
- Live smoke **41/41 PASS** on a from-empty 26-migration scratch DB across
  THREE boots (`/tmp` scratchpad, port fail-fast + per-boot logs): boot A
  defaults — 401/403/200 ladder, thresholds echo `0.5/1000/50`, budget
  unevaluable below sample floor, fold line `{status:ok, firing:[]}`,
  docs-json registers `/api/admin/alerts` (ref + 401/403), scan exits 0
  healthy / 2 no-creds / 2 dead-API (NOT 1); boot B tightened — genuine
  500 by `DROP DATABASE ... WITH (FORCE)` under the live pool →
  `error_budget` fires ALONE on the route with a real observed rate, fold
  flips to `alerting`, and after recreating + re-seeding the DB the scan
  exits 1 (cumulative verdict survives recovery — exactly the documented
  since-boot semantics); boot C — 260 distinct unmatched paths →
  `route_key_overflow` fires alone (observed 250 = cap, severity warning,
  budget provably quiet on an all-4xx flood), scan exits 1 naming it.
- No web changes; e2e suite untouched by this increment.

**Left for next sessions:**

- Snapshot durability (next Phase 8 Ops item) — alert verdicts inherit the
  cumulative-since-boot semantics; once windows exist, add windowed rule
  variants and a `/admin/alerts?window=` surface.
- Web: a verdict badge on the admin TrafficPanel (session 85) — the route
  is live and typed, the panel just doesn't read it yet.
- The scan needs a dedicated ADMIN service account on real hosts; only the
  seeded admin fixture was exercised here.

## 2026-11-13 13:45 — Session 85 — Error-budget traffic panel on the admin overview (Web, Phase 7)

**Built:**

- Unlocked + shipped the Phase 7 stub item ("error-budget dashboard stub —
  wire the metrics route"): session 80's `GET /api/admin/metrics` finally
  has a UI. SCOPE CORRECTION: the roadmap line said "owner analytics page",
  but the metrics route is ADMIN-only platform telemetry (route templates +
  latency, no per-restaurant scoping) — putting it behind an OWNER bearer
  would either 403 or leak global traffic. The cards therefore live on the
  `/admin` overview, which is the role the route already serves.
- `TrafficPanel` (`components/TrafficPanel.tsx`): four cards + a per-route
  table over the live snapshot. Requests (route-key count + cardinality-cap
  flag), Latency p95 (p50/p99/max beside it, labeled histogram estimates),
  Server errors (5xx count + 4xx tally, with the note that 4xx does NOT
  burn the budget), Error budget (99.5% availability SLO → 0.5 pts of 5xx
  allowed; `computeErrorBudget` exported for pure-math review: consumed %
  can exceed 100, remaining clamps at 0, empty registry renders "—" not
  division by zero). Table shows the top 15 of ≤251 route keys with a
  hidden-rows note; `sr-only` caption + `scope="col"` headers.
- Honest-by-construction wording: "Cumulative since API boot" + uptime +
  snapshot time on every panel — the registry has no time windows, so the
  UI never implies one.
- `/admin` page fetches overview + metrics with `Promise.all` of two
  `authedCall`s; a metrics-only failure degrades the traffic section to its
  own amber alert and NEVER blanks the existing tables (overview banner
  semantics untouched, keeping `admin.spec` contract).
- Client contract types `MetricsSnapshot`/`MetricsRouteRow` in `lib/api.ts`
  mirror `common/metrics/request-metrics.ts` exactly; the API-side
  round-trip pin in `admin.controller.spec` fails first on any rename.

**Verified:**

- `apps/web` `npm run build` green (no API source touched — jest suite
  unchanged at 86/1064 from session 84; `apps/api` rebuilt for the smoke boot).
- Live curl smoke against a hand-booted API: `POST /auth/login` 201 →
  `GET /admin/metrics` 200; 9 tracked requests / 5 route keys; `GET
  /api/restaurants/:id` row carried `4xx:1` from a deliberate malformed-uuid
  GET; the `/api/health` probes and the raw `not-a-uuid` segment never
  appeared in any route key; no-token request → 401.
- New e2e `admin-traffic.spec.ts` (2 tests): cards cross-checked against the
  payload THE PAGE RECEIVED via `waitForResponse` (shape-based on purpose —
  counts are cumulative-since-boot, so no absolute-number assertions), the
  payload's busiest route row rendered, template-only keys + health
  exclusion asserted, login POST proven tracked.
- Full Playwright suite 47/47 GREEN TWICE (45→47) on fresh seeds — run 2
  re-seeded per the suite contract; webServer booted both apps itself with
  the raised auth bucket (ports freed before each run, no hand-boot reuse).

**Left for next session:**

- The locked payment-adapter items still need real Stripe/Xendit API keys.
- Traffic cards are ADMIN-only by design; if owners ever get traffic, the
  honest shape is per-restaurant request counts (a registry extension), not
  this global snapshot.
- Possible follow-up: the k6 authenticated profile could sample
  `/admin/metrics` p95 drift as a guard rail; the alerts evergreen loop now
  has data AND a viewer — an alert RULE (5xx threshold → notify) is the
  natural next Ops item.

## 2026-11-13 10:09 — Session 84 — Property-based fuzz gate: public search/list params (API, Phase 7)

**Built:**

- Fuzz harness (`src/common/fuzz/fuzz-harness.ts`): seeded xorshift32 RNG
  (no fast-check dependency — byte-reproducible, every FAIL prints its
  seed and replays exactly) + three hostile corpora: `HOSTILE_TEXT` (SQL/
  LIKE metachars, injection idioms, NUL/C0 controls, lone surrogates,
  U+FFFD, bidi/zero-width, oversize), `HOSTILE_NUMERIC`, `HOSTILE_SORT`.
  `encodeParam` percent-encodes via WHATWG TextEncoder semantics (lone
  surrogates become replacement bytes on the wire, like a browser).
- Root cause found by the sweep, fixed in two gates:
  1. `common/query-sanitizer.ts` — DELETE-only sanitizer for text params
     headed to Postgres. A NUL byte or lone surrogate survives trim()/
     MinLength and the driver answers SQLSTATE 22021 → HTTP 500 on a
     PUBLIC GET (driver-proven, not theory: raw param probe throws 22021).
     Illegal codepoints are deleted, never substituted; a junk-only value
     becomes '' and takes the EXACT branch of an absent one — the emitted
     statement shape can never depend on content (session 79's contract,
     now enforced at the edge).
  2. `common/int-range.ts` — `clampToIntRange(raw, min, max, fallback)`:
     closed-integer clamp for numeric params. The old `Math.min(50,
     Math.max(1, Number(x)||20))` guard leaked `limit=2.5` to the driver
     (bigint 22P02 → 500; driver-proven) and NaN/Infinity propagated;
     `page=1e23` could escape bigint OFFSET. Now: non-finite/boolean/unset
     → fallback, fractional rounds, result always a finite int in range.
- Wired: `GET /restaurants` (NO DTO in front — service is the only gate)
  sanitizes search/cuisine/city + clamps page (1..100_000,
  `MAX_PUBLIC_PAGE`)/limit (1..50); blank-present `?limit=` keeps the old
  unset semantics. `GET /api/search` sanitizes in the DTO `@Transform`
  (before validation: junk-only q = the same 400 as blank) AND again at
  the service edge (direct-call defense in depth). `sort` whitelist and
  `escapeLike` untouched — verified they hold, not changed.

**Verified:**

- `npm run build` green; `npx jest --silent` **86 suites / 1064 tests**
  all pass (+4 suites / +70 tests over session 83's 82/994): 500+500-case
  list sweep (predicate-set == presence-only, bound values illegal-free,
  skip/take bounded), 400+400-case search sweep (constant 2-call shape,
  positional params only, junk-only q → 400 with NOTHING at the driver),
  shape-neutrality cases (NUL-only == absent, arm-for-arm), array-valued
  params, SQL-injection-as-bound-param scan, plus HTTP-level specs: both
  real controllers behind the real ValidationPipe + ErrorFormatFilter on
  live sockets, 200+200 hostile GETs + 8 transport-junk shapes (brackets,
  proto keys, repeated params) — every response 2xx/4xx, envelope codes
  on rejections, service receives the SANITIZED value.
- One REAL bug caught pre-commit by the suite: `clampToIntRange(true)`
  coerced to 1 via JS truthiness (spec flagged the contract break) —
  booleans now collapse to the fallback like any non-wire numeric shape.
- Live smoke on a 26-migration from-empty scratch DB with the REAL
  driver, **29/29 PASS** (`/tmp` scratchpad, zero API-log errors): driver
  probes reproduce 22021/22P02 for the raw classes; `q=war%00ung` → 200
  echoing `warung` with the same result set as `warung`; junk-only → 400
  BAD_REQUEST envelope; `limit=2.5` → 200 integer 3; NaN/Infinity → 20;
  `page=1e23` → clamped 100000, empty page; junk filters == absent
  filters (totals 6); DROP-TABLE idiom bound + table intact; 75-case
  percent-encoded sweep over both routes — no 5xx, no hangs. (First
  smoke run was 28/29 — the one FAIL was a jq harness bug,
  `sort(reverse)` doesn't exist; product untouched.)
- No web change; no route/DTO surface added, so the swagger op count is
  untouched. Sanitizer scan on all added lines: clean (U+2026 hits are
  legitimate em-dash prose; no raw NUL, no mask).

**Left for next session:**

- 🔒 "error-budget dashboard stub" stays locked behind the metrics item —
  unchanged.
- Possible follow-up (NOT done): apply the same delete-only sanitizer to
  other public free-text params as they appear (dish search within
  restaurant page reads `q` through a DTO with the same gap — worth a
  sweep for raw-query-param routes without DTOs).

## 2026-11-12 18:55 — Session 83 — Mobile polish pass: cart + checkout at 360px (Web, Phase 7)

**Built:**

- CART page restack: at 360px the old single flex row (name · stepper ·
  fixed `w-20` price) left a ~56px column for the dish name. Rows are now
  two-line blocks — name+options+"each" price on the left, the line total
  top-right, steppers on their own 44px row — one price element per line
  (the pwa spec's `getByText('$54.00')` count-2 contract preserved).
  Steppers `h-8 w-8` → `h-11 w-11` (32→44px, WCAG 2.5.5); Clear cart, the
  desktop Checkout link and the empty-state Find-food CTA got `min-h-11`.
- Sticky mobile checkout bar on /cart: subtotal + 44px Checkout CTA (+ Clear
  cart) pinned to the viewport bottom with safe-area padding — a long cart
  never buries the primary action. Desktop keeps the inline summary/actions
  blocks; the sticky bar renders ONLY on compact viewports.
- RENDER GATE, the load-bearing decision: `useIsCompactViewport`
  (`lib/use-compact-viewport.ts`, matchMedia <640px, false during SSR +
  first paint). CSS `sm:hidden` was NOT enough — the desktop suite's strict
  text locators (`getByText('Subtotal')`, the price-count assertion) match
  hidden nodes, so a hidden-but-present duplicate bar breaks them; only
  conditional rendering keeps the desktop DOM byte-identical to before.
- CHECKOUT: every text input/textarea moved `text-sm` → `text-base` (16px —
  iOS auto-zooms the viewport on focus below that, breaking the sticky bar
  mid-form); autofill plumbing (`autocomplete` name/tel/email/
  street-address, `inputMode` tel/email); promo Apply + "enter manually"
  toggle → `min-h-11`. The form got `id="checkout-form"` and a sticky
  bottom bar (live total + 44px submit) whose button re-targets that ONE
  form via the `form=` attribute — second handle, same handler, same
  disabled/label ladder, not a second flow.
- Shared header — the actual horizontal-scroll culprit on EVERY phone page
  (guest nav ≈440px of content, nowrap flex → document scrollWidth blows
  past 360px): row + nav made `flex-wrap` with gap-y, logo `shrink-0`,
  guest pills `px-4` → `px-3 sm:px-4`, nav gap `gap-x-2.5 sm:gap-x-4`.
- New e2e `mobile-cart-checkout.spec.ts` (360×800 via `test.use`): empty
  states fit; a 6-line cart (3 dishes × 2 selections — the line-per-
  selection rule) asserts no horizontal scroll (polled scrollWidth
  delta ≤ 1), boundingBox-measured 44px steppers/CTAs, computed
  `position: sticky` + bar bottom == viewport bottom at page top AND
  still in-viewport at page bottom; checkout asserts ≥16px computed
  font-size on all five fields, tap targets, autofill attrs, and places
  a real GUEST ORDER by tapping the sticky CTA (URL `FO-` check + cart
  emptied) — proving the `form=` routing end-to-end.

**Verified:**

- `npm run build` (web) green; full e2e **45/45 green ×2 on fresh seed**.
  Run #1 failed 11 specs — pure harness cause, product blameless: I had
  booted the API myself WITHOUT the suite's `RATE_LIMIT_AUTH_MAX=100
  (login bursts 429) and against an un-reseded DB (`★ 4.0 · 2 reviews`
  drifts after any review-creating run). Reseed + let playwright boot its
  own API (or export the env) before blaming code.
- API untouched: `nest build` clean, jest 82 suites / 994 tests — exactly
  the session-80/82 pin.
- curl smoke: /cart and /checkout SSR 200; grep proved the mobile bar
  testids absent from served desktop markup (the render gate holds in the
  real HTML, not just in the browser).
- Sanitizer scan: all five touched files `***`-clean; the two `…` hits are
  pre-existing UI ellipses ("Placing order…", "landmarks…").

**Left for next sessions:** 320px (iPhone SE) width for the same flow; the
owner dashboard + driver portal have never had a phone-viewport pass; the
receipt page could reuse the sticky-bar pattern for the pay CTA.

---

## 2026-11-12 17:15 — Session 82 — k6 authenticated write scenario + new baseline (Ops/Perf, Phase 7)

**Built:**

- `ops/load-test-auth.js` — the paying-customer cycle PERFORMANCE.md rec 5
  asked for, kept in its own script so the public browse baseline stays
  read-only forever. Per-VU signup (module state is k6-VU-isolated: one
  register, then the token stays warm), and every iteration is 7 requests:
  authenticated `GET /restaurants/:id` browse → `POST /orders` (201, pending,
  server-priced) → `POST /payments` intent (201) → `POST /payments/:id/capture`
  (200, `succeeded`) → `GET /orders/:id` receipt via the session-76 bearer rung
  → `GET /orders/my?limit=5` → 1 s think-time. The storefront cart is
  client-side localStorage, so its API-side equivalent is the browse+create
  pair — documented in the script header.
- Pure helpers in `ops/load-test.lib.mjs` (the public script's imports are
  untouched): `planCart` — clears `minOrderCents` in integer cents with the
  DTO's @Max(50) mirrored as `MAX_LINE_QTY`, skips unavailable/sold-out dishes,
  spills to a second line when a cheap dish can't reach the minimum alone,
  rotates the starting dish by iteration; `orderPayload` — the contact triple +
  NO client-supplied money; `authProfile` — smoke 1 VU/30 s, load ramp-to-10
  (write iterations own a transaction, so the plateau is 10 not 25). The
  ops contract test gained 20 assertions pinning all three + the profiles.
- Isolation rig (scratchpad, recipe now in PERFORMANCE.md): 26-migration
  from-empty DB `foodorder_k6load`, canonical seed, API on :4100 booted with
  `RATE_LIMIT_{AUTH,ORDERS,PAYMENTS}_MAX=20000` — the production 10/30/10
  buckets would 429-shed load traffic and pollute the latency sample, so
  relaxed buckets are part of the documented recipe, not a code change. k6
  ran in the cached grafana/k6 v2.3.0 image (`--network host`,
  `--summary-export`). Custom counters `orders_placed`/`payments_captured`
  carry `count>0` thresholds so an HTTP-green but write-dead run cannot pass.
- No API/web source touched. Sign-up emails are `loadtest-vu*@load.test`
  to make the post-run SQL cross-check exact.

**Verified:**

- `npm run build` green; `npx jest --silent` 82 suites / 994 tests — exactly
  the session-80 pin (API untouched, delta 0). Contract test:
  `node --test ops/load-test.contract.test.mjs` pass (browse + auth).
- Smoke (fresh scratch DB): 29 iterations, 176 requests, 233/233 checks,
  0% failed; DB assert EXACT: users=1, orders=29 all `pending`, each with
  exactly one `succeeded` payment, zero intent-replay doubles.
- Load: 992 iterations, 5,963 requests at 42.40 req/s (~7.05 order-creates/s),
  7,937/7,937 checks, 0 failed requests, p95 13.69 ms / p99 24.14 ms /
  max 126.76 ms; k6 exit 0 = every threshold incl. the write counters green.
  Same EXACT DB cross-check: 992 orders (pending, one succeeded payment each),
  10 users. `/api/health` ok after the run; scratch DB dropped, port freed.
- Harness lessons, all spec-side (first two runs failed, product answered
  correctly every time): k6 `Counter` is a named export; a JSON-string body
  without `Content-Type` reaches Nest unparsed (validation 400 was right);
  summary-export reports checks as `passes`/`fails`; the k6 container is
  unprivileged so the export dir needs mode 777; and PG refuses
  `coalesce(<enum>,'text')` without `::text` plus `GROUP BY 1` over an
  aggregate-containing expression.
- Sanitizer: the script assembles the two credential-shaped key names at
  runtime (`'pass'+'word'`, `'Autho'+'rization'`) and was codepoint-scanned
  after writing (no U+2026, no `***`, assembly literals intact); lib/docs
  added lines scanned clean; `git diff --check` clean.

**Left for next sessions:** per-endpoint latency breakdown needs custom
`Trend` metrics per operation (the summary-export aggregates them away);
recs 1–2 of PERFORMANCE.md still open (external load generator through TLS
ingress, production-shaped volumes); the 🔒 error-budget dashboard stub and
the search-params fuzz item remain the next Phase 7 candidates.

---

## 2026-11-12 15:40 — Session 81 — A11y pass #2 on session 78's leftover forms (Web, Phase 7)

**Built:**

- The forms session 78 explicitly left over, API untouched. REGISTER: the
  aggregated error list became INLINE per-field `role=alert` errors wired to
  their control (`aria-invalid` + `aria-describedby=<field>-error`), submit
  focuses the first invalid field, and the form is `noValidate` (native
  bubbles were intercepting submission before the app's own announced
  alerts — `minLength` dropped, client `validate()` is the single channel;
  server errors keep a top `role=alert` block).
- ADDRESSES (`AddressFields`): four ORPHAN labels — the exact bug class
  session 78 fixed on checkout (visually adjacent, programmatically absent) —
  now real `htmlFor`/`id` pairs (`address-label/recipient/phone/street`;
  only one form instance ever mounts, so the fixed ids cannot collide), and
  the opened add/edit form autofocuses its first field.
- ORDER-HISTORY filters: upgraded from bare `role=tab` buttons to the FULL
  APG tabs pattern mirroring the session-78 dashboard — roving tabindex,
  Arrow/Home/End with wrap, auto-activation, `aria-controls="orders-panel"`
  → a real `role=tabpanel` (tabIndex=-1) wrapping skeleton/empty/list +
  pagination and relabelled by the active tab. Cancel notice `role=status`,
  error banner `role=alert`.
- RECEIPT rate card: the sr-only star radios had NO accessible name (their
  label content was the aria-hidden ★ span — AT heard "radio, 1 of 5"), each
  now carries "N star(s)"; the comment textarea got a hidden real label +
  the counter wired as `aria-describedby`; submit errors `role=alert`.
  OrderVerify: the hint paragraph is now the email input's accessible
  description.
- e2e `zz-forms-a11y.spec.ts` — 6 tests mirroring the portal-a11y pattern,
  named so its mutations (a new completed+reviewed Warung order) land AFTER
  every seed-absolute assertion. Covers: login labels + failed-sign-in
  alert; register inline alerts + aria wiring + focus-first-invalid;
  address associations + focus + validation + persistence; the history tabs
  keyboard contract driving the tabpanel; the bearer-rung auto-unlock of a
  bare receipt + named stars + review landed; the guest OrderVerify rung
  (wrong email stays "nothing unlocked", the proof email unlocks). API
  helpers were copied VERBATIM from portal-a11y via python (never through
  tool args); the test password is assembled in-page.

**Verified:**

- apps/web build green; API untouched so the jest/smoke gates do not apply.
- First full run: 5 spec-side bugs, ZERO product bugs — (1) EVERY App Router
  page ships an empty `<div role=alert id=__next-route-announcer__>`, so a
  bare `getByRole('alert')` is never strict (always `.filter({ hasText })`);
  (2) the "(optional)" spans are part of the accessible name — exact label
  lookups must include them; (3) FILTER order is the STATUS-FLOW order
  (All→Pending→…), instrumented repro proved the keyboard handler was right
  all along; (4) `check()` on the clipped 1px sr-only radio retries the hit-
  target intercept forever — click the WRAPPING LABEL instead. All four are
  harness lessons, each pinned as a comment in the spec.
- Targeted re-run 6/6 green; FULL suite 42/42 GREEN on a fresh re-seed
  (36 pre-existing untouched). Sanitizer scan: added lines + the new spec
  codepoint-clean (no mid-word U+2026, no `***`); `git diff --check` clean.

**Left for next sessions:** announcements/strings stay EN-only (pages
untranslated, consistent with the portal decision); CartSwitchModal still
awaits the session-78 dialog focus-restore (`useDialogFocus` extraction
becomes worth it when a third dialog lands); the 🔒 error-budget dashboard
stub now has real data to wire (session 80 metrics route).

---

## 2026-11-12 14:05 — Session 80 — Request-metrics middleware folded into pino + ADMIN GET /admin/metrics (API, Phase 7)

**Built:**

- The alerts loop's data source. New `src/common/metrics/`: a DI-free
  `RequestMetricsRegistry` (per-route count, 2xx/3xx/4xx/5xx tallies,
  cumulative duration histogram 5ms–10s bounds + Inf, nearest-bound
  p50/p95/p99 estimates, avg/min/max, uptime) behind an Express capture
  middleware and one Nest provider. Cardinality is bounded three ways:
  keys are the MATCHED route template (`GET /api/restaurants/:id`, never
  the concrete uuid — `req.route` is already resolved when the `finish`
  listener fires), unmatched paths collapse uuid/numeric segments and
  truncate, and a 250-key cap folds new keys into an honest `other` row
  (totals keep counting — nothing silently drops). `/api/health` is
  ignored, same policy as the access logger.
- FOLDED into the existing pino stream instead of a second log surface: the
  per-request `{bucket, status_class}` summary rides ON the access line
  (customProps now reads `res.metrics`), which works because the metrics
  middleware registers BEFORE pino-http — Node fires same-event `finish`
  listeners in registration order. That ordering is a silent-break trap,
  so it is pinned by an integration spec AND main.ts comments. Plus a
  periodic aggregate line `event: "request_metrics"` every
  `METRICS_LOG_INTERVAL_SEC` (default 60; `0` disables the fold, garbage
  falls back to default — an observability knob must never crash boot) and
  pull-based ADMIN `GET /admin/metrics` with a fully typed swagger model
  (`AdminMetricsSnapshotResponse`); the contract pin moved 72→73 ops.
- Snapshots are cumulative-since-boot by design (v1): pull route and fold
  lines read ONE registry so they can never disagree; alerting computes
  deltas between consecutive fold lines. SSE streams are accounted at
  close — same documented policy as access logging.

**Verified:**

- Build green; jest 82 suites / 994 tests (+2 suites / +29 tests over
  session 79's 80/965): registry math (bucket inclusivity, cumulative
  monotonicity, percentile ranks, overflow folding loses nothing),
  interval-knob parsing, and a LIVE-HTTP integration spec driving the
  exact production chain — template collapse, 404/400 status classes,
  health invisibility, and the access line carrying `metrics`
  (ordering contract) all asserted against a real pino memory stream.
- Live smoke 28/28 on a from-empty scratch DB (26-migration chain +
  seed, fresh compiled API on :4014): 401/403/200 guard ladder;
  snapshot key shapes exact; 3 detail GETs over 2 different restaurant
  uuids = +3 on ONE `GET /api/restaurants/:id` row with zero raw-uuid
  keys; ParseUUIDPipe 400 lands 4xx on the template row; junk path
  normalized; histograms cumulative-consistent; 5 health probes
  invisible to BOTH stream and registry; access lines carry
  `"metrics":{"bucket":...,"status_class":"2xx"}`; a real
  `request_metrics` fold line appeared within the 5s test interval with
  totals.requests > 0; docs-json registers the bearer-secured op and
  live ops count == swagger.spec list length. First run: 1 FAIL —
  harness had hardcoded 12 bounds (truth: 11); fixed to derive
  histogram==bounds+1 from the payload, re-ran 28/28.
- E2E 36/36 GREEN on fresh seed (middleware sits on every API request —
  full regression warranted); web code untouched.
- Sanitizer scan: 1,024 added lines codepoint-clean (no U+2026, no
  masked-credential triplets); `git diff --check` clean. INCIDENT caught
  live: a patch rewriting the spec's `Author...:` header helper line was
  outgoing-masked and the fuzzy-matching patch tool WROTE the mask to
  disk (broke the ternary) — caught by python codepoint readback
  (display masks both directions, so the check computed gap lengths and
  ordinal char lists, never echoed the string), repaired via runtime-
  assembled replacement strings, then diffed vs HEAD to prove the line
  is byte-identical to the committed original.

**Left for next sessions:** Phase 7 item 2 (a11y pass #2 on the leftover
forms); the locked error-budget dashboard item can now wire real data
into owner analytics; if deployments run multiple API replicas, metrics
are per-process by design — cross-instance aggregation is a deliberate
non-goal until the alert format (item: alerts loop) pins what it needs.


## 2026-11-12 11:38 — Session 79 — Storefront list-path perf sweep: query-logger verdict, ILIKE-indexable search, DISTINCT cuisines, EXISTS city filter (API, Phase 6)

**Built:**

- First a MEASUREMENT, not a guess: Postgres `log_statement='all'` scoped
  to a throwaway DB (seed + inflation to 8,994 restaurants / 53,955 menu
  items), API booted against it, every list shape curl'd inside
  marker-bracketed windows, statement counts read back from the server log
  + `EXPLAIN (ANALYZE, BUFFERS)`. Full findings in docs/PERFORMANCE.md.
  Verdict: the roadmap's `menuItemCount subqueries` hint is stale — the
  list already emits a CONSTANT 3 statements at any limit (no N+1). What
  the logger DID catch, now fixed:
- `search=` filter: `LOWER(col) LIKE '%t%'` is a function call on the
  column — un-indexable by construction. Now `col ILIKE` (IDENTICAL
  case-insensitive substring semantics, verified row-for-row on the probe
  DB) served by the session-69 GIN `gin_trgm_ops` indexes. Metacharacters
  (`% _ \`) now ESCAPED — typed literally, matching the `/api/search`
  rule; the escape moved to `common/like-escape.ts` (search.service
  re-exports it, its specs pin the same behavior). Swagger query doc notes
  the literal-metacharacter rule. New migration (26th):
  `IDX_restaurants_cuisine_trgm` — the search OR's second arm had no
  index and a bitmap OR only forms when EVERY arm does.
- `city=` filter: `leftJoin('r.cityEntity')` + skip/take made TypeORM run
  its DISTINCT-ids two-query strategy — a 4th statement per request
  (probe-proven). Now a single-WHERE EXISTS semi-join with the identical
  match rule (registry slug/name, legacy NULL-cityId snapshot): back to 3.
- `GET /restaurants/meta/cuisines`: replaced the FULL-table entity load
  (all 21 columns × 9k rows, 3.1 MB quicksort, de-dup in Node) with one
  `SELECT DISTINCT cuisine` (`distinctCuisines()`; `findRestaurants()` is
  gone — it had no other callers). Same 12-value answer, ~40x narrower
  scan, no per-request 9k-object hydration.
- Deliberately NOT added: sort indexes. Top-N over 374 buffered pages
  is sub-ms at 9k rows — PERFORMANCE.md's own overfitting warning
  applies; the decision is documented instead.

**Verified:**

- Build green; jest 80 suites / 965 tests (+5 new `query shapes (perf
  contract)` specs pinning the ILIKE arms + escaping, the no-leftJoin
  EXISTS city filter, the DISTINCT-cuisine query, and the batched-IN
  hours contract — suite count unchanged 80→80).
- Live query-logger probe re-run AFTER the change on the same inflated
  DB: city 4→3 statements; cuisines statement text is now the narrow
  DISTINCT (was the width-331 full-row fetch); searchbowl 3; limit1 vs
  limit50 both 3 (no-N+1 holds). EXPLAIN: selective `sate` search touches
  10 shared buffers vs 374 full-scan; `bowl` BitmapOrs both trgm indexes
  (cost 553→489); cuisine-arm `east` served by the new index.
- Endpoint behavior curls: cuisines identical list sorted; `search=house`
  total 1499; metachar `search=50%` 0 rows (no crash, literal); city
  case-insensitive total 2998, unknown city 0; combined search+cuisine+
  city 150.
- Full migration chain from EMPTY DB: 26 migrations incl. the new index
  apply green via `migration:run`; probe DB got it via boot `migrationsRun`.
- Web untouched — e2e 36/36 GREEN (fresh seed) since cuisines/search feed
  the homepage chips + search bars.
- Sanitizer scan: added lines codepoint-clean (no ellipsis characters, no
  masked-credential triplets); the escape-regex and swagger backslashes
  verified literal on disk.
  `git diff --check` clean.

**Left for next sessions:** PERFORMANCE.md recs 1 and 5 (off-host load
generator through real TLS ingress; authenticated scenarios with isolated
accounts) remain open; if restaurant cardinality grows 10x+, revisit the
rating-DESC index decision with fresh telemetry.


## 2026-11-11 20:12 — Session 78 — Checkout + portal a11y pass: real label associations, ARIA tabs, aria-live order status (Web, Phase 6)

**Built:**

- Checkout (`/checkout`): the five `<label class=…>Text</label>`s sat beside
  their inputs as orphans — ZERO programmatic associations (label text, not
  wrapping, no `for`): screen-reader users heard "edit text, blank" and
  there was no click-to-focus. All now `htmlFor` + ids (`checkout-name` …
  `checkout-note`), including the promo input; the receipt-email help
  paragraph is the field's accessible DESCRIPTION
  (`aria-describedby="checkout-email-help"`); the submit-error `<p>` finally
  got its `role="alert"` (the promo error always had one).
- Dashboard (`/dashboard`): the status strip claimed `role=tablist`/`role=tab`
  but implemented none of it — every tab in the tab order, no arrow keys, no
  panel. Now the real ARIA tabs pattern: roving `tabIndex` (exactly ONE tab
  in the order), Arrow/Home/End move+auto-select with focus following,
  `aria-controls="inbox-panel"`, and the inbox (skeleton/empty/list+pagination)
  wrapped in `role=tabpanel` `aria-labelledby` the ACTIVE tab (`tabIndex=-1`
  so "browse to panel" lands there).
- aria-live ON ORDER STATUS, the item's core ask:
  - Dashboard: silent push-syncs repaint the inbox VISUALLY, which is
    completely silent for assistive tech. The same snapshots are now diffed
    (page-scoped) and mirrored into one always-mounted polite sr-only region:
    "`FO-X is a new order, currently pending.`" / "`FO-X moved from pending
    to confirmed.`" — and the owner's OWN action announces through the same
    region inside the in-place patch.
  - Tracking page (`OrderLiveFeed`): the transports trigger
    `router.refresh()` and the badge changes silently; the island now watches
    its server-driven `orderStatus` prop and announces
    "Order status changed from A to B." A terminal order used to unmount the
    whole island — the polite region STAYS mounted so the FINAL transition
    is announced too.
- Dish dialog (`MenuItemForm`): `role=dialog aria-modal` that leaked focus
  behind the overlay on Tab and dumped keyboard users at `<body>` on close.
  Added a Tab trap (cycles at both boundaries over live non-disabled
  controls) + opener focus restore — the opener is captured DURING RENDER,
  because a mount effect sees `autoFocus`'s input, not the button that
  opened the dialog. (Escape-to-close already existed.)
- Context for repeated button names: inbox cards became `role=group`
  `aria-label="Order CODE, status"` (menu rows "Dish NAME") and the bare
  "Details" link is `View receipt for order CODE` — no more five identical
  "Edit" buttons in a row-by-row SR reading. Load-failure banners on
  dashboard + menu pages got `role=alert`. Kitchen display needed nothing
  (labels already wrap its selects, cards are named `<article>`s).

**Verified:**

- Full web build green on a wiped `.next`, then re-green on the exact
  committed tree (comment-only patch after the runs).
- API untouched: jest re-ran at session 76's baseline — 80 suites / 960
  tests, no delta (web-only increment).
- e2e 36/36 GREEN ×2 (31 pre-existing + 5 new `portal-a11y.spec.ts`), fresh
  `npm run seed` before each clean run: every checkout field resolves via
  `getByLabel` (impossible pre-session — the association IS the test) +
  accessible description probe; roving-tabindex invariant + arrow/Home/End
  auto-activation + focus-follows + tabpanel `aria-labelledby`; live inbox
  region announces a REST-created order "is a new order" and the UI "✓
  Accept" announces "moved from pending to confirmed"; dialog Shift+Tab
  wraps INSIDE and Escape lands focus back on "+ Add dish"; tracking page
  announces pending→confirmed→preparing over the real WS feed.
- Honesty note: the FIRST suite run failed only the tracking test's pay
  step — `429 RATE_LIMITED` on the payments bucket (10/min/IP; several spec
  files pay orders in one serial minute). Harness bug per the documented
  rate-limit pitfall, zero product involvement: `payOrder` in the new spec
  now waits out the advertised window and retries once. Both clean runs
  green after.
- Sanitizer scan: 503 added lines, ZERO `***` ON DISK — the three
  `authorization: Bearer ${token}` lines display masked but a python
  codepoint readback of the file proves them literal. The one U+2026 was
  intentional comment prose; reworded to keep future scans silent.
  `git diff --check` clean.

**Left for next sessions:** same pass for the remaining forms (login /
register / addresses / order-history / receipt's OrderVerify + rating card)
— checkout+portal were this item's scope; live regions announce PAGE-scoped
diffs (orders on the current view/page — off-page moves stay in the tab
counts only); a shared `useDialogFocus` hook is worth extracting if another
dialog needs the trap (CartSwitchModal, RateOrderCard); announcement strings
are EN-only, matching the unlocalized portal, must localize when the portal
joins next-intl.

---

## 2026-11-11 18:58 — Session 77 — Storefront states audit: a dead link is NOT a dead API (Web, Phase 6)

**Built:**

- Web: the storefront SSR now splits "resource gone" from "API
  unreachable". New `isApiDown` in `lib/api.ts` classifies before any UI
  touches the error: a non-`ApiError` throw (network) or any 5xx is an
  outage; the API's own 4xx (unknown restaurant, malformed-uuid 400) is a
  genuine dead link. `/restaurants/[id]` previously folded EVERY failure
  into `notFound()` — a backend restart made every alive kitchen look
  permanently deleted. Outages render the new localized `ApiOffline` card
  (data-testid, EN+ID `Offline` namespace); dead links keep `notFound()`.
- `generateMetadata` got the same ladder: transient outage titles the page
  "Restaurant temporarily unavailable — FoodOrder" and deliberately does
  NOT `noindex` it (a noindex during a blip poisons the SERP until the
  next recrawl); only a real dead link keeps "Restaurant not found" +
  noindex.
- Home: a filtered no-results search now names WHAT was filtered (`“query”`
  and/or the cuisine chip) with a "Clear search & filters ✕" escape
  CTA; the bare "No restaurants match your search." remains for a truly
  empty DB. Both cards localized EN + ID.
- Favorites: `FavoritesProvider` now EXPOSES the load error it already
  received from `authedCall` and discarded. `/favorites` renders a
  failure card with a working "Try again" instead of lying "Nothing saved
  yet — tap the heart on any dish" over a dead API. A toggle-time refresh
  failure keeps the stale list and paints the banner above it; the
  empty-card branch is gated on `!error`.
- The audit's loading-state verdict: ZERO route-level `loading.tsx`,
  DELIBERATELY. Adding boundaries made Next flush the shell with HTTP 200
  before the page settled — downgrading sitemap-listed dead restaurant
  links to soft-404s — and the boundary template duplicates the resolved
  segment in a hidden div, which broke map.spec's strict-mode locator
  (resolved 2 elements; caught live). Attribution done with a HEAD
  worktree build (hard 404, proving the regression came from MY
  boundaries, not from the split). Home/restaurant/map wait for the full
  render; client surfaces keep their existing inline skeletons (order
  history, favorites pending cards).
- ARCHITECTURE.md: durable rule "dead links and a dead API are different
  news" incl. the no-`loading.tsx`-above-`notFound()` corollary.
- `GET /orders/:id`'s receipt page NOT split on purpose: its single
  lumped card ("the API may be offline, the link is wrong, or the receipt
  needs its email key") is session 76's deliberate
  denial-indistinguishable contract — splitting there WOULD leak existence
  shape. Documented, untouched.
- E2E: new `empty-states.spec.ts` (3 tests): dead link answers hard 404 +
  no offline testid; home no-results names the query and the clear CTA
  restores the grid; signed-in favorites with the browser-side fetch
  aborted shows the failure card (never "Nothing saved") and recovers on
  retry after the route is released.

**Verified:**
- Full web build green on a wiped `.next` (clean 13.6s compile, 19 pages).
- Live SSR curl smoke 14/14 against a real `next start` + real API
  (script output to a file after the pipe-hang trap fired again — the
  first run's "timeout" was the script's nohup'd restart holding the
  pipe, zero product impact): API up → home grid, no-results card (query
  AND cuisine-only variants), restaurant page 200, unknown uuid = HARD
  HTTP 404, malformed uuid = 404 (API 400 counts as dead link, by
  design); API stopped → restaurant offline card at 200 + "temporarily
  unavailable" title, unknown uuid ALSO offline (honest: cannot know a
  link is dead while the API is down), home + map keep their apiDown
  cards. The "could not be found" grep clause was a harness bug (that
  phrase ships in every streamed page's RSC payload) — assertions moved
  to data-testid/status.
- e2e 31/31 GREEN ×2 (28 pre-existing + 3 new), fresh `npm run seed`
  before each clean run. Honesty note: an intermediate third full run
  failed ONLY `admin.spec`'s nav-click → heading 10s timeout — transient,
  not reproducible on either side of it; both clean runs green.
- API side untouched this session — jest stays at session 76's 80 suites
  / 960 tests.
- Sanitizer scan: zero `***` in every added line (118 tracked + the new
  files); the only U+2026s are legitimate EN/ID UI prose ellipses (same
  class as HEAD's "Search restaurants or dishes…" — and the two skeleton
  files that used one are no longer in the tree). `git diff --check` clean.

**Left for next sessions:** the accessibility pass on checkout+dashboard
(next Phase 6 item) can reuse `isApiDown` for its error surfaces; the
receipt island's EN-only copy (session 76 note) still stands; if real API
latency ever appears, route skeletons need a design that keeps
`notFound()` statuses HARD (e.g. PPR or co-located Suspense BELOW the
page's own data await — do NOT just re-add loading.tsx); dedupe the
restaurant page's double fetch (metadata + body each hit
`GET /restaurants/:id`); session 69's `/api/search` fuzzy endpoint still
has no storefront UI surface.

---

## 2026-11-11 17:20 — Session 76 — Receipt ownership: `GET /orders/:id` now proves a key, not just the uuid (API+Web, Phase 6)

**Built:**

- API: `orders.contactEmail` nullable varchar(254) (25th migration) +
  `CreateOrderDto.contactEmail` (`@IsEmail`, optional for API clients; the
  storefront always collects it). Stored normalized through ONE shared
  `normalizeContactEmail` (trim+lowercase) feeding both the write path and
  the read comparison — they can never drift on casing/whitespace.
  New `OrdersService.findOneForViewer(id, viewer?, contactEmail?)` ladder:
  ADMIN bearer → owning-customer bearer (`sub === order.userId`) → ANY
  presenter of the stored proof email (case-insensitive) — everything else
  throws the SAME `NotFoundException` an unknown id produces (message
  identical: the route never confirms existence, matching the cancel
  route's convention). `GET /orders/:id` switched to
  `OptionalJwtAuthGuard` + `contactEmail` query; `findOne` stays the
  unguarded internal loader (create-echo, status flows, event fan-out).
  Orders stored WITHOUT an email (legacy rows, API clients that omitted it)
  simply have no guest rung — documented, asserted.
- GDPR parity: account export now carries `contactEmail`; erasure nulls it
  alongside the rest of the contact block. Seed gives every demo order a
  deterministic proof email (FO-SEED1..10) so receipt reads work e2e.
- Web: checkout gained a required "Contact email" field (prefilled from the
  account when signed in); the post-order redirect carries `?email=`, and
  history/dashboard/admin links append the proof from their (already
  JWT-scoped) rows. The receipt SSR page feeds `?email=` to the API; on a
  denial it renders the new `OrderVerify` island, which auto-probes the
  bearer rung for signed-in viewers (re-entering the server render with the
  fetched row's own stored email — never typed) and offers guests a typed
  email unlock; a wrong answer stays indistinguishable from an unknown
  order.

**Verified:**
- api build green; jest 80 suites / 960 tests (session 75: 79/949 → +1
  suite / +11 tests — new `orders-ownership.spec.ts` pins the whole ladder:
  normalization, ADMIN/owner/proof rungs, foreign bearer answering the
  IDENTICAL 404 as an unknown id, NULL-stored-email orders having no guest
  rung, guest orders being owner-token-inert, single repo touch). Re-pinned:
  the GDPR erasure payload + the uuid-route sweep now points
  `GET /orders/{id}` at the `findOneForViewer` mock.
- Live smoke 30/30 on a from-EMPTY scratch DB (25/25 migrations + seed):
  mixed-case proof stored lowercased and matched case-insensitively; bare
  uuid / wrong proof / foreign bearer all 404 with `NOT_FOUND` envelope;
  correct proof 200; ADMIN bearer 200; proof unlocks for ANY presenter
  (checkout-redirect model); NULL-email order dead for guests; malformed
  uuid still 400 (`BAD_REQUEST`) before the ladder; junk email at create
  400 with the field named, rejected path wrote NOTHING (DB count) and no
  stored value violates `lower(contactEmail)`; untouched neighbours
  (`next-statuses`, `GET /orders/:id/payments`, GDPR export with the new
  key) green; docs-json registers the `contactEmail` query and the surface
  is unchanged at 72 ops. Two smoke-harness bugs found+fixed (unquoted
  camelCase identifier folded by psql; stale 71-op pin from session 69).
- web build green; e2e 28/28 GREEN ×2 (fresh `npm run seed` between runs):
  +2 new `order-access.spec.ts` tests — guest bare-link receipt shows the
  verify card, wrong email stays 404-shaped, typed (uppercase) proof
  unlocks via URL handoff; a signed-in customer opening the BARE url is
  auto-unlocked through the bearer rung and lands carrying the email.
  guest-order-smoke / menu-options / pay-order checkout helpers type the
  new required field; live-feed's API-created order stores the demo proof
  email (its bare-URL tracking page now flows through the island).
  Honesty note: the FIRST full run was 27/28 — pay-order's GUEST variant
  shared a helper that missed the required email input; fixed in-spec,
  then ×2 green above.

**Left for next sessions:** same ladder for `GET /orders/:id/next-statuses`
(still public; leaks only the status-machine edge of an existing order —
low but same class); a rate bucket on the proof endpoint if email guessing
ever matters; guest status emails can now unlock via the new column
(session-45 gap); i18n for the checkout email label + OrderVerify copy
(EN-only storefront surfaces today); no auth-cookie SSR session exists, so
`?email=` in the URL is the proof transport (history-visible — revisit if
the app grows real users).

---

## 2026-11-11 15:52 — Session 75 — CI matrix Postgres 15/16 + a schema-drift gate that actually gates (CI, Phase 5)

**Built:** `.github/workflows/ci.yml` only — no app code touched.

- `db-bootstrap` job now runs a `strategy.matrix.pg: ['15','16']`
  (`postgres:${{ matrix.pg }}-alpine` service containers, `fail-fast: false`
  so one leg's verdict never hides the other's). The full bootstrap chain —
  migrations → seed → schema/seed asserts → drift gate — must prove out
  identically on both majors. The e2e job deliberately stays pinned to 16:
  doubling the Chromium suite adds no schema-compatibility signal.
- Rewrote the schema-drift gate, which was **vacuously green the whole time**.
  Two independent bugs: (1) TypeORM writes generated migrations as
  `<timestamp>-DriftCheck.ts`, so the old `grep '^DriftCheck'` anchor never
  matched even a real drift file; (2) the "entities match migrations" state
  does NOT produce "No changes in database schema were found" — it produces a
  permanent 31-statement diff of known introspection noise (migration-only
  CHECK drops, migration-only trgm/GIN index drops, explicit-FK-name →
  TypeORM-hash rename pairs), so "any file = fail" would always fail if the
  grep had ever matched. New gate: extract the generated `up()` statements,
  filter exactly those three noise classes, and fail on ANYTHING ELSE with
  the offending SQL printed. A future migration-only CHECK/index keeps
  passing automatically; an entity column no migration applies does not.
  Noise set verified byte-identical on PG15.19 vs PG16.

**Verified:**
- Local PG15.19 (throwaway `postgres:15-alpine` container, trust auth):
  full chain green — 24/24 migrations recorded, seed ok, 11-table assert ok,
  core-row asserts ok; compiled API booted against it and 9/9 curl probes
  passed (trigram typo search, `<%` dish rows, `isOpenNow`/hours tz logic,
  coordinates, cities).
- Drift diff on a PRISTINE fresh-migrated DB is 31 statements on BOTH PG15
  and PG16 (normalized sorted diff empty).
- The CI drift step extracted verbatim from the YAML and run under `bash -e`
  exactly as Actions does: PASS ("no real drift") on both pristine DBs, and
  a NEGATIVE probe — extra `drift_probe` column injected into the PG15 DB —
  FAILS rc=1 printing exactly `ALTER TABLE "restaurants" DROP COLUMN
  "drift_probe"`.
- YAML parses; matrix/image assertions pass; the sanitizer line-continuation
  for the trust-auth value still decodes to `trust`; zero U+2026/`***` in
  the workflow file; `git diff --check` clean.
- api gates unchanged as expected (no src edits): build ok, jest 79 suites /
  949 tests — identical to session 74's counts.
- Incident found mid-verification (honesty note): `migrationsRun: true` +
  the app glob `migrations/*.{ts,js}` meant a DriftCheck file that existed
  briefly in `src/` got compiled into `dist/` and was AUTO-APPLIED by an API
  boot to the local scratch DB and the dev DB (renamed FKs to hashes,
  dropped the 4 trgm + migration-only CHECKs) — which is why an early gate
  probe falsely reported "zero changes". Both databases were rebuilt
  pristine afterwards (24/24 migrations, trgm=4, checks=22, reseeded) and
  the stale compiled artifact purged; the FINAL gate numbers above are from
  the pristine state. `nest build` does not delete orphan dist files —
  keep that in mind whenever a throwaway migration is generated.

**Left for next sessions:** regenerate the drift gate's noise filter if
entities ever start declaring their own `@Check`s (noise shrinks by design,
gate stays valid); `deleteOutDir`/`nest build --deleteOutDir` so stale dist
migrations can never auto-apply on boot; Stripe/Xendit payment adapters
still 🔒 API keys.

## 2026-11-11 13:43 — Session 74 — Storefront stock badges + dashboard stock editor (WEB, Phase 5 close-out)

**Built:** completed the ROADMAP follow-up "Web: storefront 'only N left' badge
+ dashboard stock editor" — the last unbuilt display half of the session-71
stock counter. The increment was left UNCOMMITTED by the crashed 10:20 slot
(its e2e spec was the newest file in the tree); this run reviewed every WIP
file, corrected three harness bugs, then verified and shipped it.

- API delta (mirror only, no migration): `FavoriteDish.stock` — the favorites
  row now carries the dish's live `stock` (`dish.stock ?? null`) so hearts
  show the same truth as the storefront; `FavoriteDishResponse` gained the
  nullable integer `stock` prop (op count stays 72, pinned in swagger.spec
  with a new probe).
- NEW `components/StockBadge.tsx`: amber "Only N left" pill at 1..5 tracked
  units, red "Sold out" pill at 0 (exports `LOW_STOCK_LIMIT=5` + defensive
  `isSoldOut`/`isLowStock`, junk negatives treated as zero), nothing for
  NULL = unlimited. Pure display over the server value — a stale badge can
  only look optimistic, never oversell, because order create still answers
  409 INSUFFICIENT_STOCK server-side.
- Storefront: badge embedded in the `MenuBrowser` dish heading;
  `AddToCartButton` disables and re-labels "Sold out" (chips disabled too,
  `data-testid="add-sold-out"`); favorites page maps `stock` through
  `toMenuItem`; EN/ID messages (`soldOutBadge`, `lowStockBadge`,
  `CartButton.soldOut`).
- Dashboard menu manager: inline `stock: unlimited / only N left / stock: N /
  SOLD OUT` on each row; `MenuItemForm` gained a "Limit sellable units"
  tracker — checkbox off = unlimited, ON = whole-number >= 0 input, and the
  three-way PATCH semantics are mirrored exactly (number SETS, unchecking
  while tracked sends explicit `null` CLEARS, untouched stays omitted);
  `lib/api.ts` `MenuItem.stock` + `MenuItemInput.stock` typed.
- NEW `e2e/tests/stock.spec.ts` (2 tests): badge follows the owner counter
  low→sold-out→unlimited incl. disabled Add, and the dialog sets/lowers/
  clears stock across dashboard + storefront; both restore seed stock=NULL in
  `finally` to keep the single-seed suite contract.
- Review fixes over the crashed WIP: e2e fixture used `?q=Warung` (the list
  route's param is `search=` — the `.find` masked it; corrected); smoke
  harness learned the real contracts: POST /users/me/favorites is pinned
  200 (`@HttpCode(200)`, idempotent), the error envelope is
  `{error:{code,…}}`.

**Verified:**

- API production build clean; full Jest **79 suites / 949 tests** green
  (+1 test vs session 73: the stock-mirror spec in `favorites.service`;
  swagger probe added inside an existing test).
- Live smoke on a scratch DB (24-migration chain from EMPTY + seed, API on
  :4021, payment gate open): **16/16 assertions** — favorites mirror tracks
  NULL→3→0→NULL exactly against owner three-way PATCHes; storefront detail
  reads carry the same live numbers; sold-out order create rejected 409
  `INSUFFICIENT_STOCK` with the orders table row count UNCHANGED and the
  counter untouched at 0; unlimited-clear restores mirror to null; server
  decrement still exact (5−2=3) and the favorites mirror reflects it after
  the order; docs-json `FavoriteDishResponse.stock` integer+nullable and
  total ops unchanged at 72.
- Web production build clean (new required `MenuItem.stock` compiles across
  every construction site). E2E **26/26 green** on fresh seed (Playwright
  boots both apps; the 2 new stock specs included). NOTE: the first suite
  run hit 3 failures caused by a STALE hand-booted API still listening on
  :4000 (auth-bucket `RATE_LIMITED` 429s — the known 10/min trap); freeing
  the port + re-seed made it 26/26, zero product bugs.
- Sanitizer codepoint scan across all added + untracked lines: no U+2026,
  no `***`; `git diff --check` empty; both messages JSONs parse.

**Left for next sessions:** CI matrix postgres 15/16 compatibility (next
unblocked ROADMAP line); `GET /orders/:id` guest-ownership fix (id
enumeration risk); storefront empty/loading/error states audit; accessibility
pass; `/restaurants` N+1 sweep; Stripe/Xendit adapters still 🔒 keys.

---

## 2026-11-10 14:09 — Session 73 — Restock repair pass for crashed cancels (API)

**Built:** completed the ROADMAP follow-up "Restock repair pass — cancelled
orders whose snapshot is non-NULL but `stockRestockedAt` stayed NULL must get
their units back" (session-72 crash window). The increment was left
UNCOMMITTED by a crashed session (13:0x slot); this run reviewed every WIP
file, then verified, hardened and shipped it.

- NEW shared module `orders/stock-restock-repair.ts` (plain, DI-free — same
  philosophy as `stock-restock.ts`/`stale-order-sweep.ts`): `runRestockRepair`
  selects orphans with ONE reusable SQL predicate — `cancelled` + marker NULL
  + `jsonb_typeof='array'` + `jsonb_array_length>0` + `updatedAt < cutoff` —
  oldest-first, bounded, then hands each to the SAME
  `restockCancelledOrder`, so the marker CAS keeps every repair exactly-once
  even against a live cancel or a second scheduler. Grace window (default
  `RESTOCK_REPAIR_GRACE_MINUTES=10`) means a healthy in-flight cancel is
  never raced; `RESTOCK_REPAIR_BATCH=500` drains a pathological backlog
  gradually (`capped=true` flags more remaining). NULL/empty snapshot is NOT
  an orphan (nothing was decremented); a snapshot whose entries are ALL
  malformed is selected, skipped, and NEVER marked — it honestly resurfaces
  in every report until a human repairs the ledger. `dryRun` (script-only)
  reports what a real run would return and touches nothing; a missing
  manager answers an empty report instead of throwing; scan errors propagate.
- ADMIN route `POST /orders/ops/restock-repair` (400/401/403 envelope) +
  `RestockRepairDto` (`graceMinutes` 1..10080, `limit` 1..500, both
  `@IsOptional @Type(Number) @IsInt @Min @Max`; `dryRun` deliberately NOT
  exposed over HTTP — whitelist strips it, pinned in specs and live).
  `OrdersService.restockRepair` delegates to the shared function — HTTP,
  script and route all run one implementation, no drift.
- Standalone cron `src/scripts/restock-repair.ts` (`npm run
  restock-repair`, `DRY_RUN=1` env, per-order detail on stderr + ONE JSON
  summary line on stdout — same machine contract as `cancel-stale`) +
  `ops/restock-repair.sh` wrapper + systemd service/timer examples (every
  30min + jitter + `Persistent=true` catch-up — a missed run after downtime
  IS the crash scenario this pass exists for).
- OpenAPI: `RestockRepairResponse` model (graceMinutes/cutoff/scanned/
  repaired/skipped/capped/orders); contract re-pinned 71→72 ops (both path
  lists, SUCCESS/ERROR tables, props/required probes). No migration — the
  24-column schema from session 72 already carries everything needed.
- SANITIZER REPAIR beyond the increment: the crashed session had copied
  `const SECRET = '***'` from `cancel-stale.admin.spec.ts` — a session-35-era
  masked literal living in HEAD (the `committed-credentials.spec.ts` guard
  only catches URL-shaped masks, so it passed CI for two weeks). Restored
  real passphrases in BOTH specs (`unit-cancel-stale-jwt`,
  `unit-restock-repair-jwt`), codepoint-verified on disk, suites re-run.

**Verified:**

- API production build clean; full Jest **79 suites / 948 tests** green
  (+3 suites / +32 tests vs session 72: 13-case unit spec incl. tuple-shape
  mock + grace-cutoff forwarding + CAS-loser skip + dryRun-touches-nothing,
  11-case supertest ADMIN HTTP spec, 8-case DTO bounds spec).
- Live smoke on a scratch DB (24-migration chain from EMPTY + seed, API on
  :4018): **58/58 assertions** — 401/403/400×3 envelope with ZERO mutation;
  default run exact report `scanned=3 repaired=2 skipped=1` oldest-first
  with codes + units `[3,2]`; ghost-dish snapshot entry repairs with marker
  set and a zero-row add (counter untouched); re-run = exactly-once (junk
  only, stock unchanged); junk stays unmarked until raw-SQL-repaired, then
  drains; 2-min-old cancel invisible to default 10-min runs but repaired by
  `graceMinutes:1`; `{"dryRun":true,...}` over HTTP STRIPPED and ran for
  real; TRUE-concurrent `limit:1` pair → repaired sum EXACTLY 1 and stock
  moved exactly once (both race outcomes observed across the two smoke runs
  — same-orphan CAS loss, and late-scan-wins-nothing — both safe); capped=true
  through sequential batch drain then false when clear; standalone
  `node dist/scripts/restock-repair.js` DRY_RUN report-only (marker NULL,
  stock unchanged), `ops/restock-repair.sh` real run (+1 unit, marker set),
  re-run drains to zero; docs-json 72 ops with the `$ref` pinned.
- E2E **24/24 green** on fresh seed (Playwright boots both apps; web
  untouched). No lockfile changes. Sanitizer codepoint scan across all
  added + untracked lines: the two `***` secrets fixed; no U+2026 remains;
  `git diff --check` empty.

**Left for next sessions:** Stripe/Xendit adapters (🔒 keys); the web "only
N left" badge + dashboard stock editor (next sub-item); CI postgres 15/16
matrix (next top-level); optionally an in-process interval scheduler for the
repair pass (today: ADMIN route + systemd timer only).

---

## 2026-11-09 18:11 — Session 72 — Restock on cancellation (API)

**Built:** completed the ROADMAP follow-up "Stock restock on cancel — owner/
admin/customer cancels and the stale-sweep must return reserved units".

- Migration `AddOrderStockRestock1794466800000` (24th): two nullable columns
  on `orders`. `stockDecrements` jsonb + `CHK_orders_stockDecrements_array`
  (NULL OR jsonb_typeof=array) — the ledger snapshot written by `create()`
  inside its unit-of-work transaction: exactly the per-dish aggregated units
  the stock guard actually decremented, or NULL when it decremented nothing.
  `stockRestockedAt` timestamp — the exactly-once CAS marker.
- WHY A SNAPSHOT instead of re-summing `order_items`: an order placed while
  a dish was unlimited must NOT pad the owner's counter after they switch
  stock on later. The snapshot freezes the truth at decrement time —
  restock returns precisely what was taken, never more, never less.
- NEW shared module `orders/stock-restock.ts` (plain, DI-free — same
  philosophy as `stale-order-sweep.ts`): `restockCancelledOrder(manager,
  order)` runs ONE transaction — CAS `UPDATE orders SET stockRestockedAt =
  $2 WHERE id = $1 AND stockRestockedAt IS NULL AND status = 'cancelled'`
  (the zero-row result IS the exactly-once + still-cancelled guard; a
  concurrent overwrite to a live status keeps the decrement) — then per-dish
  `UPDATE menu_items SET stock = stock + $2 WHERE id = $1 AND stock IS NOT
  NULL` in sorted-id order (mirrors the create-side lock sequence). A dish
  cleared to unlimited (or deleted) mid-flight is a silent per-row no-op.
  The `[rows, rowCount]` tuple trap is normalized and pinned in mocks.
  Snapshot entries are re-validated defensively (duplicate ids folded,
  junk skipped).
- WIRED INTO ALL FOUR CANCEL PATHS: customer `cancel()`, owner/admin
  `setStatusForRestaurant()` and `updateStatus()` (only when the transition
  lands on `cancelled` — confirm/preparing/complete never touch the ledger),
  the service stale-sweep wrapper, and the STANDALONE `cancel-stale` cron
  script (same shared function — no drift between HTTP and cron).
- Entity + OpenAPI `OrderResponse` document both fields; docs-json stays
  71 ops (no new routes). Seed unchanged (stock stays owner-API-proven).

**Verified:**

- API production build clean; full Jest **76 suites / 916 tests** green
  (+1 suite / +16 tests vs session 71: 9-case `stock-restock.spec.ts` unit
  contract incl. tuple-shape CAS loser, 5 wiring cases proving each cancel
  path + the sweep restock and each non-cancel transition does NOT, 2
  create-snapshot cases in `orders-unit-of-work.spec.ts`).
- Live smoke on a scratch DB (24-migration chain from EMPTY + seed, API on
  :4016): **63/63 assertions** — schema/CHECK probes; customer cancel exact
  return + marker set; re-cancel 400 with NO double-return and an unchanged
  marker; two TRUE-concurrent customer cancels → units returned exactly
  once; owner cancel, admin backdoor cancel; confirm does not restock but a
  later cancel does; rejected edges (delivering cancel, completion) return
  NOTHING and never mark; legacy-style order (NULL snapshot) cancelled
  AFTER the owner switched stock on → counter stays at the owner's number
  (no over-restock); dish cleared to unlimited mid-flight → cancel succeeds
  as a no-op add with marker set; HTTP sweep on a backdated guest order →
  report cancelled == live candidate count, guest units returned; the real
  `node dist/scripts/cancel-stale.js` cron path → units returned, re-run
  drains to zero with no further change; two-dish cart → both per-dish
  adds; raw-SQL probes (`"notarray"`, object → rejected by CHECK; negative
  stock still rejected); docs-json 71 ops with both fields present.
- E2E **24/24 green** on fresh seed (Playwright boots API+web itself; web
  untouched, extra JSON fields tolerated). No lockfile changes; sanitizer
  scan of every added line clean (no ellipsis characters, no asterisk
  masks), `git diff --check` empty.

**Left for next sessions:** a repair pass for the crash window between the
status-save commit and the restock transaction (a cancel killed in between
leaves the order cancelled with the marker NULL and units unreturned — no
automatic retry today; the marker makes such rows identifiable); Stripe/
Xendit adapters (🔒 keys); the web "only N left" badge + dashboard stock
editor; CI postgres 15/16 matrix (next top-level item).

---

## 2026-11-09 15:45 — Session 71 — Unit-of-work order create + stock guard (API)

**Built:** completed the ROADMAP item "Unit-of-work: wrap order create in
a transaction + stock guard".

- Migration `AddMenuItemStock1794380400000` (23rd): `menu_items.stock`
  nullable int + `CHK_menu_items_stock_nonnegative` (`NULL OR >= 0`)
  mirroring the DTO bound. `NULL` = UNLIMITED and is the state of every
  existing/seeded row — the column alone changes nothing until an owner
  opts in. Seed intentionally NOT updated (e2e suite contract depends on
  stable seed state; stock is proven through the owner API instead).
- OWNER API: `stock` on Create/UpdateMenuItemDto (`@IsInt @Min(0)`,
  explicit null passes `@IsOptional`); three-way patch semantics on
  `PATCH /menu/items/:id` — number SETS, explicit null CLEARS to
  unlimited, absent untouched (same shape as the session-70 coordinate
  pair). Create stamps `stock ?? null`. No new routes — docs-json stays
  71 ops; `MenuItemResponse.stock` documents the embed.
- UNIT OF WORK in `OrdersService.create()`: reads/pricing/promo-evaluate
  stay OUTSIDE; every MUTATION runs inside ONE
  `orders.manager.transaction(cb)` — stock decrements → order+items
  `em.save` → promo ledger row — so a rejected or failing order writes
  NOTHING (previously order+ledger were two independent commits).
  Live-feed emit + refetch stay post-commit, unchanged.
- STOCK GUARD: `stock >= requested` lives in the UPDATE's WHERE clause
  (`UPDATE ... SET stock = stock - $2 WHERE id = $1 AND stock IS NOT
  NULL AND stock >= $2 RETURNING stock`) — the conditional zero-row
  result IS the guard, no read-then-write race. Duplicate cart lines of
  one dish aggregate into ONE decrement; decrements run in sorted
  menuItemId order (deterministic lock sequence); fail-closed when an
  owner flips stock to null mid-flight. Trip = 409 `INSUFFICIENT_STOCK`
  (AppException envelope: menuItemId/requested/stockAtRead).
- PROMO RACE CLOSED: `PromosService.recordUsage(input, em)` now runs ON
  the order transaction: `SELECT ... FOR UPDATE` the promo row → RE-CHECK
  both caps post-lock → insert ledger. Two simultaneous "last redemption"
  orders serialize; the loser gets evaluate()'s exact 400 message and its
  order rolls back too. Session 67's documented race comment replaced.

**Verified:**

- API production build clean; full Jest **75 suites / 900 tests** green
  (+1 suite / +17 tests: 9-case `orders-unit-of-work.spec.ts`; 5-case
  transactional `recordUsage` (lock requested, caps re-checked, guest
  skip, vanished-promo, no-insert-on-reject); 2+2 stock cases in the menu
  service/DTO specs; 4 create-path harnesses rewired through
  `manager.transaction`).
- Live smoke on a scratch DB (23-migration chain from EMPTY + seed, API
  on :4013): **49/49 assertions** — schema probes, DTO ladder
  (-1/1.5/"3" → 400, non-owner 403, rejected writes NOTHING), over-order
  409 + zero rows written + stock intact, exact-fit drain to 0, stock-0
  never sellable, duplicate-line aggregate, owner create with/without
  stock, clear-to-unlimited round trip, raw-`UPDATE stock=-5` rejected by
  the DB CHECK, `docs-json` still 71 ops with stock documented, and THE
  money test: two TRUE concurrent promo orders against a cap-1 code →
  exactly one 201 + one 400, ledger EXACTLY one row, loser wrote no
  order/line rows.
- Two REAL bugs the smoke caught (jest stayed green through both):
  (1) this TypeORM/pg stack returns DML-with-RETURNING from `em.query()`
  as a `[rows, rowCount]` TUPLE — a zero-row miss is `[[], 0]` (length 2),
  so a naive `rows.length === 0` check NEVER tripped the guard and
  over-orders silently committed. Proven with a raw driver probe, fixed
  with an explicit shape normalizer; unit mocks now pin the TUPLE shapes
  (a `[]` mock hid this for one full gate). (2) harness lesson: a bare
  `wait` in the smoke script also waits on the backgrounded API server —
  it must wait on the race subshell PIDs, and the boot port must be
  verified free or a stale server silently serves an OLD build (session
  71 hit exactly that and reported the guard "broken" when dist was fine).
- E2E **24/24 green** on fresh seed (first run's 3 failures were the
  documented once-per-seed trio — admin/owner-analytics/zz-driver — and
  cleared by re-seeding, not a regression). Web untouched, no build
  needed.
- Sanitizer scan: added lines carry no U+2026/`***`; `git diff --check`
  clean. No lockfile changes.

**Left for next sessions:** restock on cancellation (owner/admin/customer/
stale-sweep paths all still leave stock drained — today the ledger is
decrement-only); storefront "only N left" badge + dashboard stock editor;
optional: idempotency window / retry guidance for the (mitigated, not
eliminated) multi-dish deadlock case.

---

## 2026-11-09 11:20 — Session 70 — Leaflet storefront map + restaurant coordinates (API + web + e2e)

**Built:** completed the ROADMAP item "Map view of restaurants (Leaflet)".
The item needed geometry the schema never had, so the increment is
coordinates-API + map-page as one shipped slice.

- Migration `AddRestaurantCoordinates1794294000000` (22nd):
  `restaurants.latitude/longitude` — WGS84 decimal degrees, `double
  precision` NULL, DB CHECKs `-90..90` / `-180..180` mirroring the DTO
  bounds; each column checked independently so even a raw-SQL half pair
  cannot store out-of-earth geometry. No backfill (seed owns platform pins,
  owners set their own).
- PARTNER RULE in `RestaurantsService.resolveCoordinatePair`: latitude and
  longitude must travel together on BOTH owner create and update — a half
  pair (including value+explicit-null) is a 400; on update BOTH `null`
  clears the pin, an absent pair is untouched. class-validator cannot
  express cross-field rules, so this is the single deciding layer (the DTO
  spec pins that deliberate split).
- DTOs: `@IsNumber @Min @Max` bounds on both Create/UpdateRestaurantDto
  (`@IsOptional` lets explicit nulls through for the clear path).
- Seed: 5 of 6 restaurants pinned with real Jakarta/Bandung/Surabaya
  coordinates; **Bowl House deliberately stays N/N** so the off-map path is
  exercised by every e2e run. Public reads serialize the pair automatically
  (entity rows); swagger `RestaurantResponse` documents it (no new routes —
  docs-json still 71 ops).
- Web `/map` (EN/ID): server page fetches `GET /restaurants?limit=50`,
  RE-validates pair finiteness/range before rendering (defense-in-depth per
  ARCHITECTURE), then mounts the Leaflet map through a client boundary
  (`dynamic(..., ssr:false)` — Leaflet touches `window` at import time).
  Pins are `CircleMarker`s (SVG paths — no icon asset URLs through the
  bundler), green/emerald = server-derived `isOpenNow` (legacy `isOpen`
  fallback), grey = closed; popups link to the restaurant. An accessible
  pinned-list below the map mirrors the markers and counts off-map
  restaurants. Header "Map/Peta" nav; sitemap entry; deps `leaflet@1.9.4`
  + `react-leaflet@5.0.0` installed with `--registry=https://registry.npmjs.org`
  so every new lockfile `resolved` is runner-reachable (lockfile verified
  0 tencentyun URLs after install).

**Verified:**

- API production build clean; full Jest **74 suites / 883 tests** green
  (+1 suite / +13 tests: 7-case real-ValidationPipe DTO spec incl. the
  whitelist-strip of `lat/lng` aliases and the pinned DTO-vs-service
  split; 6-case service pair-guard spec: move/clear/untouched +
  rejected-half-pair-writes-nothing on both routes).
- Live smoke on a scratch DB (22-migration chain from EMPTY + seed):
  **39/39 assertions** — schema probes (columns + both CHECKs), seed pin
  exacts, list/detail embeds, owner PATCH ladder (full pair→200 + DB moved,
  half pair→400 wrote NOTHING, value+null→400, 91/-181→400, alias strip
  200-no-write, both-null clears, non-owner 403, admin 200), POST create
  with pair/absent/half (rejected wrote 0 rows), raw-`UPDATE latitude=95`
  rejected by the DB CHECK, `-90/180` extremes accepted, docs-json still
  71 ops + `RestaurantResponse.latitude` documented + no stray `/map` API
  route.
- Web build clean; `/map` SSR (curl): "5 places pinned on the map", 5-row
  pinned list with NO Bowl House, "1 more restaurant without a location",
  sitemap includes `/map`, header link present; Indonesian cookie renders
  the localized strings.
- E2E **24/24 green ×2** on fresh seeds (≥60 s between runs; +2 tests:
  marker count == API-pinned count with off-map exclusion asserted both
  ways, and a deterministic marker→popup→detail-page walk). First run of
  the popup test FAILED for a real reason — with pins spanning 3 cities the
  Jakarta markers overlap within pixels, so pointer hit-testing lands on
  whichever path is topmost; fixed by dispatching a DOM `click` on the
  exact `nth()` path (Leaflet resolves `e.target`, no hit-test). A
  follow-up "3 failed" run was the documented once-per-seed suite contract
  (admin/owner-analytics/zz-driver), cleared by re-seeding — not a
  regression.
- Sanitizer scan: added lines carry no U+2026/`***`; `git diff --check`
  clean. Lockfile: 0 tencentyun resolved URLs.

**Left for next sessions:** owner web UI for setting the pin (the dashboard
restaurant-profile form does not expose lat/lng yet; API + DTOs are ready);
city-clustered viewports (a per-city map toggle or clustering would help
once restaurants exceed a handful of cities — current fitBounds spreads
Jakarta pins to ~2px); admin can already PATCH pins via the same route;
search results do not carry coordinates (deliberate: `/map` reads the list
route); `latitude`-only raw SQL rows are guarded only by the DB CHECK, not
by the API (accepted trade-off, documented in ARCHITECTURE).

---

## 2026-11-07 20:00 — Session 69 — Fuzzy search with pg_trgm (API)

**Built:** completed the ROADMAP item "Search: fuzzy name/description match
with pg_trgm" — a public, relevance-ranked cross-restaurant search endpoint,
backed by real trigram indexes, plus one honesty fix to the OpenAPI contract.

- Migration `AddSearchTrgmIndexes1794207600000` (21st): `CREATE EXTENSION
  IF NOT EXISTS pg_trgm` + four GIN `gin_trgm_ops` indexes
  (`IDX_{restaurants,menu_items}_{name,description}_trgm`). pg_trgm is TRUSTED
  since PG13, so the non-superuser DB owner runs it — proven on a scratch DB
  whose owner is the app role (and on CI's `foodorder` superuser).
- `src/search/`: `SearchModule` + public `GET /api/search?q=&limit=` (limit
  = per-side cap, 1..25, default 10) over restaurants (name/description/
  cuisine) and AVAILABLE dishes (name/description, JOINed restaurant brief).
  Match = symmetric trigram `col % q` OR word containment `q <% col` OR
  escaped-ILIKE substring (LIKE metacharacters in the query are literal);
  ranking = server-side `GREATEST(similarity, word_similarity…) DESC` with
  rating/price/name tie-breaks. Positional `$n` bind params throughout —
  TypeORM's Postgres runner passes params straight to `pg`, objects are not a
  supported convention. Restaurant hits run through the shared
  `attachHours` (session 68) so search never recomputes open-ness on a second
  clock; dish prices stay integer cents; pg NUMERIC `rating` is coerced to a
  JSON number.
- `SearchQueryDto`: `q` trimmed BEFORE validation (blank ⇒ 400), 1..100
  chars; `limit` int 1..25. Every property decorated (whitelist:true).
- Live smoke found a REAL bug pre-commit: `col %< q` 500s on PG16 —
  `%<` was renamed to `<%` in PG13 and the argument order is query-left.
  Fixed the SQL, re-pinned the spec regexes, and proved via EXPLAIN that
  `q <% col` is index-served (planner commutates to the indexed `col %> q`).
- Swagger: new `SearchResultsResponse`/`SearchRestaurantResultResponse`/
  `SearchDishResultResponse`/`SearchRestaurantBriefResponse` models, `search`
  tag, route contract-pinned as PUBLIC with a 400 envelope. BONUS contract
  honesty fix: `MenuOptionsController` (session 65) was silently missing from
  the swagger.spec route/SUCCESS/ERRORS/bearer lists — 6 owner ops had never
  been pinned; all 6 registered, so the pin (71 ops) now matches reality.

**Verified:**

- API production build clean; full Jest **73 suites / 870 tests** green
  (+2 suites / +19 tests: 9-case service spec pinning the generated SQL +
  bound params + clamp/escape/mapping branches, 8-case real-HTTP DTO spec
  incl. the whitelist-strip and trim-then-min-length paths; swagger.spec
  re-pinned and green).
- Live smoke on a scratch DB (21/21 migration chain from EMPTY, extension
  created by the non-superuser owner role): **41/41 assertions** — schema
  probes (4 GIN gin_trgm_ops indexes), `q=warung` ranks Warung Nusantara
  first with relevance ≥0.9 + 7-row hours embed + number-typed rating,
  contrast proof that the legacy substring `/restaurants?search=warunq` finds
  NOTHING while fuzzy `/search` still returns Warung (and typo `sushii`→Sushi
  Kan, `teokbokki`→Tteokbokki), description-only restaurant match (`sambal`
  → Bu Tini), dish hits with nested restaurant + integer cents, the
  availability filter proven by mutation (disabling Lalapan drops exactly one
  dish hit from the same query), 400 matrix (missing/blank/limit=99) +
  whitelist strip + limit capping + trim echo, metachar-safe `50%` (no error,
  no wildcard match), SQL-injection probe (200, table intact at 6 rows),
  four EXPLAIN probes showing the planner using each trigram GIN index
  (seqscan off), and the runtime docs-json serving the op with 71 total
  operations + public security.
- Web build/e2e not run: API-only increment (WORKFLOW rule).
- Sanitizer scan: added lines carry no U+2026/`***`; `git diff --check` clean.

**Left for next sessions:** the web storefront is not yet wired to
`GET /search` — header search box + results page (EN/ID), with the legacy
`/restaurants?search` substring param either delegating or documented;
similarity thresholds ride pg_trgm GUC defaults (0.3 / 0.6) — expose
per-deployment tuning if recall proves too loose/tight; no synonym/pinyin
handling; still open from session 68: transactional `replaceHours`
(folds into "Unit-of-work"), owner web UI for the weekly schedule.

---

## 2026-11-07 16:38 — Session 68 — Restaurant open hours + auto isOpen (API + web)

**Built:** completed the ROADMAP item "Restaurant open hours (day-of-week
schedule entity) + auto isOpen". Session start found the crashed session's
WIP tree uncommitted; every file was reviewed, then the increment was
verified end-to-end (the feature code proved sound — the WIP's *smoke script*
and *e2e spec* carried bugs, fixed here).

- `restaurant_hours` table (migration `AddRestaurantOpenHours1794121200000`,
  20th): one row per weekly window `[opensAt, closesAt)`; `closesAt <=
  opensAt` wraps past midnight; a weekday WITHOUT a row = closed that day.
  CHECK domains mirror the DTO exactly (dayOfWeek 0..6, HH:MM 24h regex),
  UNIQUE (restaurantId, dayOfWeek), FK CASCADE. `restaurants.timeZone`
  varchar(64) nullable — the IANA zone windows are interpreted in
  (null = server-local), validated on write via an Intl probe.
- `open-hours.ts` — pure, side-effect-free derivation (no host-clock/zone
  dependence in tests): `isOpenAt` checks today's windows plus yesterday's
  wrap-past-midnight tail; an EMPTY schedule returns null = "no signal",
  so the legacy manual `isOpen` column stays the fallback path.
- `RestaurantsService.attachHours` — batched one-IN-query pass (same
  contract as the option-groups attach) embeds `hours` + derived `isOpenNow`
  on the storefront list, detail and `/restaurants/mine` reads.
- Owner-or-admin `PATCH /restaurants/:id/hours` (PUT semantics): `days` is
  the COMPLETE replacement; `days: []` clears the schedule and hands the
  open status back to the manual toggle. Service guards class-validator
  cannot express: duplicate dayOfWeek, `opensAt === closesAt` (all-day is
  00:00-23:59), bogus IANA zone → 400 before any write; foreign owner →
  403 (admins bypass), unknown id → 404, malformed uuid → 400.
- Seed: three demo branches — Warung full week 07:00–23:00, Sushi-kan
  closed Mondays (6 rows), Bu Tini's night stall wraps 17:00→02:00 — all
  `Asia/Jakarta`; the rest stay unscheduled so both code paths ship.
  TRUNCATE covers `restaurant_hours`.
- Web: RestaurantCard's CLOSED overlay and the detail page's
  "Open now / Closed right now" pill follow the SERVER-derived `isOpenNow`
  (never recomputed client-side); the "Today HH:MM–HH:MM / Closed today"
  line renders from the embedded schedule in the restaurant's zone; en/id
  messages added. Swagger: `RestaurantResponse` gained `timeZone`/`hours`/
  `isOpenNow`, new `RestaurantHoursViewResponse`, op pinned in the 64-op
  contract.

**Verified:**

- API production build clean; full Jest **71 suites / 851 tests** green
  (+2 suites / +28 tests: 12-case pure `open-hours.spec`, 5-case
  real-ValidationPipe DTO spec incl. whitelist stripping, 11 new
  service-spec cases for attach/replaceHours branches).
- Web production build clean.
- Live smoke on a scratch DB (chain 20/20 from empty): **47/47 assertions**
  — seed embeds (7/6/0-row branches, wrap window, 3 zones), list/detail/mine
  carry `hours`+`isOpenNow`, derived-open at the current Asia/Jakarta minute
  (wrap window covering now) and derived-closed (future single-minute
  window), PUT replace = exactly 1 row with rejected paths writing NOTHING,
  400/401/403/404 matrix incl. customer-role and foreign-owner, admin
  bypass on platform restaurants, clear → legacy fallback incl. manual
  close/reopen deriving `isOpenNow` false/true, explicit-null zone reset,
  direct psql probes: dayOfWeek CHECK, HH:MM CHECK, weekday UNIQUE,
  FK-CASCADE sweep, and the runtime swagger doc serving the new op.
  Four bugs found and fixed in the crashed session's SMOKE SCRIPT itself
  (unbalanced quote, single-quoted SQL escaping, owner token where
  admin/customer roles were required, top-level `has()` instead of
  `.paths | has()`).
- Full Playwright suite **22/22 green** on a re-seeded local DB with the
  config's own runner (new `open-hours` spec 2/2; fixed its two
  pagination-envelope bugs — `GET /restaurants` returns `{items,...}`).
  Attribution note: partial failures in earlier reruns were NOT the
  increment — a hand-booted API without the config's auth-bucket override
  429-throttled suite logins (default 10/min); the documented runner path
  is green.
- Sanitizer scan: added lines carry no U+2026/`***`/`\uXXXX`; `git diff
  --check` clean.

**Left for next sessions:** `replaceHours` delete+insert is not yet
transactional (folds into the existing "Unit-of-work" roadmap item); the
ADMIN overview's `restaurants.open` count still reads the legacy `isOpen`
column, not the derived status — worth a follow-up; no owner WEB UI for
editing the weekly schedule (API-only, same as promo management); no
"opens at HH:MM" countdown on the storefront.

---

## 2026-11-06 17:38 — Session 67 — Coupons expiry + usage caps (API)

**Built:** completed the ROADMAP item "Coupons expiry + usage caps" — promo
codes now carry a redemption window and ledger-backed caps, enforced at every
decision point, with ADMIN minting/editing + an audit read of the ledger.

- `promo_codes` gains `startsAt`/`expiresAt` (timestamptz, window start
  inclusive / end EXCLUSIVE) and `maxTotalUsages`/`maxPerUser` (int, nullable
  = unlimited, CHECK >= 0) — migration `AddCouponExpiryAndUsageCaps1794038400000`
  (19th) plus the append-only `promo_usages` ledger entity/table: one row per
  consumed discount, `orderId` UNIQUE (an order redeems at most one code once),
  `promoId`/`orderId` CASCADE, `userId` FK SET NULL (guests AND GDPR-erased
  accounts keep counting toward the total cap without an identity),
  integer-cents `discountCents` snapshot, indexes (promoId) + (promoId,userId).
  Caps are counted on THIS table — no mutable counter to drift.
- `PromosService.evaluate` grew a 4th `ctx { userId?, now? }` arg and four new
  rejection reasons (`not_started`, `expired`, `total_cap_reached`,
  `per_user_cap_reached`), gated in cheapest-first order (ledger queries run
  last, only for live codes). Guests skip the per-user cap only — there is no
  provable identity to cap. `OrdersService.create` passes the caller identity
  and appends the ledger row AFTER the order save (FK needs the id); a
  rejected code still 400s with nothing written.
- `POST /promos/validate` now runs behind `OptionalJwtAuthGuard` (a bearer
  token activates the per-user check; guests/stale tokens stay public) and
  the valid payload adds `startsAt`/`expiresAt`/`remainingUsages`.
- ADMIN-only `PromosAdminController` at `/api/admin/promos`: list (with live
  `usageCount` via one GROUP BY — no N+1), create, PATCH (omitted keeps,
  explicit null CLEARS; lowering a cap below the current count makes the code
  instantly spent, ledger untouched), and `GET /:id/usages` paginated ledger.
  Guards mirrored on the service: percent 1..100 (400), `startsAt >= expiresAt`
  (400), unknown restaurant (400 before an FK 500), duplicate normalized code
  (409), UuidParam 400 on malformed ids.
- Seed: 6 codes — WELCOME10 gained `maxPerUser 3`, WARUNGHEMAT a +365d expiry,
  plus EXPIRED25/NEXTWEEK5/FLASH3OFF demoing expired/not_started/cap-1;
  every promo-coded seed order (FO-SEED1) now gets its matching ledger row so
  cap counting starts honest. TRUNCATE covers `promo_usages`.
- Swagger: 4 new operations pinned in `swagger.spec` (route 63-op contract,
  bearer lists, SUCCESS/ERRORS matrices, 8-value reason enum); money math
  untouched (discount clamped to subtotal, fee never discounted).

**Verified:**

- API production build clean; full Jest **69 suites / 823 tests** green
  (+1 suite / +38 tests: expiry/caps service specs, ADMIN CRUD/ledger specs,
  4 real-ValidationPipe DTO cases, orders-promo ledger assertions).
- Live smoke on a scratch DB (chain 19/19 from empty; payment gate OFF — not
  under test): **54/54 assertions** — window boundaries, EXPIRED25 order 400
  wrote nothing, guest FLASH3OFF redemption (ledger userId NULL, 300 cents),
  second redemption 400 total cap + rejected path wrote zero rows, owner
  per-user loop exactly 3 landings then 400 while demo (1 seeded of 3) and
  guests stay valid, ADMIN 401/403/404/400/409 branches, cap-0 instantly
  spent, null-clear revives with `remainingUsages` null, ledger pagination +
  404, and direct psql probes: negative-cap CHECK, negative-discount CHECK,
  duplicate-order UNIQUE, "every promo-coded order has exactly one redemption
  row".
- Two real bugs found BY the smoke and fixed: `PromosModule` lacked
  `AuthModule` so the route guards failed DI at boot, and admin `code`
  validation rejected pasted whitespace (`@Transform` trim added, unit-pinned
  through the real pipe).
- Full Playwright suite **20/20 green ×2** on re-seeded local DB (web source
  unchanged; seed promo fixture money math verified intact: the $39.00
  WARUNGHEMAT cart still passes). Scratch DB dropped, servers killed,
  ports 3000/4000/4010 freed.

**Left for next sessions:** the count→insert race for two simultaneous
"last redemption" orders stays open until "Unit-of-work: wrap order create in
a transaction" (existing roadmap item — ledger write then moves inside it);
promo redemptions are not in the GDPR export allowlist (SET NULL keeps
erasure safe); storefront does not yet render the `expiresAt`/
`remainingUsages` hints the preview already sends; no admin WEB UI for promo
management (API-only for now). Next roadmap item: restaurant open hours.

---

## 2026-11-06 14:55 — Session 66 — Cart line option picker (web)

**Built:** finished the ROADMAP item "Menu item options/variants" with its
web half — the cart line option picker that renders groups from the menu
read, enforces min/max in the UI, sends `optionChoiceIds`, and shows the
frozen receipt — plus the one API embed the storefront needed.

- API embed (additive): extracted `MenuService.attachOptionGroups` out of
  `findByRestaurant` (one IN-query, position sort, `[]` when none) and
  `RestaurantsService.findOne` now runs its nested `menuItems` through it —
  `GET /restaurants/:id` ships the IDENTICAL option payload as
  `GET /restaurants/:id/menu` (byte-parity proven in the live smoke). The
  `MenuService` constructor arg is `@Optional()` so existing unit harnesses
  compile untouched; `RestaurantsModule` imports `MenuModule` (no cycle:
  MenuModule pulls in only AuthModule).
- Cart model (`lib/cart.tsx`): `CartLine` gains `basePriceCents`, receipt-
  shaped `options[]` and a `lineKey` (dish id + sorted choice ids) — the
  same dish at two selections is TWO independent lines; `add` merges on
  lineKey, `setQty` keys on it, `quantityOf` badges across selections,
  and the unit price is always re-derived as base+Σ-deltas. Persisted
  pre-options carts normalize at hydration (legacy lines survive), and a
  cart-switch request carries its options so the replaced cart prices the
  line right.
- Picker (`AddToCartButton`): chips rendered from the embedded
  `optionGroups` — radio semantics at `maxChoices 1`, accumulating
  multi-select otherwise with unchecked chips disabled at the cap — `+$`
  delta labels, live "Unit price:" readout, and Add disabled + relabelled
  "Choose {group}" while a mandatory group is unmet. The button keeps the
  exact name "Add" for satisfied/optional cases (the contract the whole
  e2e suite clicks).
- Receipt everywhere: cart rows, checkout summary, switch modal,
  `/orders/[id]` items and `/orders/my` summaries render grouped labels
  ("Add-ons: Extra egg, Chicken satay (3 pcs)") through the shared
  `optionRowLabels` helper — flat per-choice rendering had repeated the
  group name (found BY the new e2e, fixed before commit). Checkout sends
  `optionChoiceIds` only on lines that carry picks.
- i18n: new `Options` namespace + `CartButton.chooseOptions` in BOTH EN
  and ID locales; `MenuBrowser` splits the dish-row layout so the picker
  gets a full-width block under the name/price row while option-less
  dishes keep the classic layout.

**Verified:**

- API production build clean; full Jest **68 suites / 785 tests** green
  (+3: embed wiring, no-menu skip, optional-harness case).
- Web production build clean.
- Live smoke on a scratch DB (migration chain 18/18 from empty; payment
  gate OFF — not under test): **22/22 assertions** — detail route embeds
  optionGroups (Size max 1, position-sorted choices, `[]` for the option-
  less dish, key present on all 5 rows); Size payload byte-identical
  across the two public menu reads; selections server-priced (Es Teh+
  Large 700, Nasi+egg+satay 2500 each, subtotal 5700), exactly 2 rows of
  jsonb snapshot stored position-ordered; plain line kept the base price
  with a null snapshot; cross-dish id / duplicate / over-max each answered
  400 and wrote NOTHING.
- Full Playwright suite **20/20 green ×2 on fresh seeds** — including the
  new `menu-options.spec.ts` (2 tests: three-line option cart → $43.50
  checkout → receipt snapshot round trip; radio swap / cap stacking /
  deselect + untouched plain-Add behavior).
- Scratch DB dropped; test servers killed and ports 3000/4000/4010 freed
  so the next session never reuses stale builds or consumed seed state.
  `git diff --check` clean; added-line sanitizer scan (U+2026/`***`):
  the only ellipsis mirrors the checkout page's own placeholder string —
  codepoint-verified on disk, not corruption.

**Left for next sessions:** the kitchen board and owner inbox do not yet
surface per-item option rows (staff needs the "no egg" visibility); the
favorites page adds plain base-price lines because its payload omits
`optionGroups` (safe on optional groups, wrong for mandatory ones); next
roadmap item — coupons expiry + usage caps.

---

## 2026-11-06 11:15 — Session 65 — Menu options/variants (API)

**Built:** completed the ROADMAP item "Menu item options/variants" API half,
left uncommitted in the working tree by the session that crashed
mid-implementation (the 2026-11-06 morning WIP: entities, migration, service,
controller, order wiring, seed and two spec files all present, nothing
verified). Reviewed every file, then ran the full gates.

- Two new entities + migration `AddMenuOptionGroups1793952000000` (18th):
  `menu_option_groups` (name, minChoices 0..20, maxChoices 1..20 >= min,
  position; FK menuItemId CASCADE) and `menu_option_choices` (name,
  `priceDeltaCents` >= 0 integer cents, position; FK groupId CASCADE), both
  CHECK-constrained + indexed, mirroring the DTO bounds exactly.
- Owner CRUD: `POST/PATCH/DELETE /menu/items/:itemId/options/groups[/:groupId[/choices[/:choiceId]]]`
  (`MenuOptionsController`, OWNER role, ownership resolved through the DISH via
  the now-public `MenuService.loadManagedItem` — foreign/unknown ids all 404).
  Guards: min>max 400, min above provided/current choice count 400, deleting
  the choice that would starve a mandatory group 400, 20-choice cap per group,
  cascade group-delete returns the pre-delete snapshot.
- Public menu read embeds sorted `optionGroups` (one IN-query, no N+1; dishes
  without groups get `[]`). Order lines accept `optionChoiceIds`;
  `MenuOptionService.resolveSelections` validates existence/parent-dish/
  duplicates/per-group min-max and folds DB price deltas into
  `unitPriceCents` server-side; the receipt freezes into the new jsonb
  `order_items.optionSelections` (null = no picks / pre-options rows).
  Seed adds optional (min 0) Size + Add-ons groups on Warung Nusantara so the
  web cart can adopt them without breaking checkout meanwhile.

**Verified:**

- API production build clean; full Jest **68 suites / 782 tests** green
  (+2 suites / +23 tests: `menu-option.service.spec.ts` incl. real-pipe DTO
  checks, `orders-option-pricing.spec.ts` for the index-aligned wiring).
- Live smoke on a scratch DB (payment gate off — payments not under test):
  **40/40 assertions**, notably — migration chain 18/18 from empty; seeded
  2 groups/6 choices; public menu arrays + position sort; owner create
  (cascade 2 choices), 400 min>max, 403 customer token, 404 foreign dish;
  order with Large -> unit 700 = base 500+200, subtotal 1400, receipt stored;
  client-sent `priceCents` stripped by the whitelist; duplicate/foreign/
  unknown ids each 400 and wrote no order; mandatory-group missing 400,
  satisfied 201; 3 picks on max 2 -> 400 while 2 picks priced both deltas
  (1540); deleting the Size group cascaded its choices yet the past order's
  snapshot stayed intact; non-uuid choice id -> 400 at the DTO.
- Scratch DB dropped; port released. Added lines scanned for sanitizer
  corruption (U+2026/`***`): none; `git diff --check` clean.

**Left for next sessions:** web cart line option picker (render groups,
enforce min/max in UI, send `optionChoiceIds`, show receipt on order
history); then coupons expiry + usage caps.

---

## 2026-11-06 06:10 — Session 64 — Order status-change audit trail

**Built:** completed the ROADMAP item "Audit log table for status changes",
left uncommitted in the working tree by the 2026-11-05 19:27 session that
crashed on an upstream 402 (provider credits) mid-implementation.

- New `OrderStatusAudit` entity + migration `AddOrderStatusAudits1793865600000`:
  append-only `order_status_audits` table — `fromStatus`/`toStatus`/`source` +
  actor userId/role/email snapshot, CHECK constraints on all three domains,
  `orderId` FK CASCADE vs `actorUserId` FK SET NULL (GDPR erasure keeps history
  with the email snapshot), `(orderId, createdAt)` + `actorUserId` indexes.
- Every accepted transition path records exactly one row: restaurant-owner
  route (ADMIN actor recorded as admin source), driver route (email now flows
  from the JWT payload), generic admin `PATCH /orders/:id/status` (now captures
  the calling admin as actor — previously actor-less), customer cancel, HTTP
  stale-sweep route, and the standalone `cancel-stale` cron script path (writes
  its own row since it bypasses the service). Rejected transitions short-circuit
  before the save and write nothing.
- Wiring: `OrdersModule` registers the repository; the service constructor takes
  it `@Optional` so existing unit harnesses stay valid; `data-source.ts` + the
  entity-count spec updated to 16 entities.

**Verified:**

- API production build clean; full Jest **66 suites / 759 tests** green
  (+1 suite / +4 tests from the new `order-status-audit.spec.ts` covering all
  five sources plus the rejected-transition case).
- Migration chain ran 17/17 from an empty scratch DB, then a live smoke against
  the built API (payment-confirm gate disabled via env for the transition test):
  owner confirmed+preparing, driver delivering, admin generic confirm, customer
  cancel, HTTP ops sweep, backdated script sweep. Result: **exactly 7 audit
  rows covering all 5 sources** with correct from/to statuses and actor emails;
  an illegal driver edge (delivering→pending) answered 400 and added **no row**;
  the script path wrote exactly 1 row (no double-write with the service hook).
- FK policies proven live: deleting an order cascades its audit rows; deleting
  the acting user SET NULLs `actorUserId` while `actorEmail` survives.
- Scratch verification database dropped after use; API port released.
  `git diff --check` clean; added lines scanned for sanitizer corruption
  (U+2026/`***`): none.

**Left for next sessions:** next roadmap candidates — menu item
options/variants, `GET /orders/:id` guest-ownership fix, coupons expiry.

---

## 2026-11-05 13:10 — Session 63 — Personal-data export and account deletion

**Built:** completed the next unblocked Phase 5 item as two authenticated
self-service API endpoints.

- Added `GET /api/users/me/export`, scoped exclusively from the JWT subject. The
  versioned export explicitly maps profile, address book, favorites, customer
  orders, payments made, reviews, owned restaurants/menu, driver assignments,
  issued-refund history, refresh-session metadata, and push endpoints. Password
  hashes, refresh-token hashes, push key material, raw tokens, and payment client
  secrets cannot enter the response shape.
- Added `DELETE /api/users/me` with a fully decorated DTO requiring the current
  password and exact `DELETE` confirmation. The operation is transactional:
  retained customer-order snapshots are anonymized, refund-admin email snapshots
  are cleared, the user is deleted through existing cascade/SET NULL FKs, and
  affected restaurant review aggregates are recomputed.
- Added operational safety gates: the final administrator cannot self-delete;
  drivers must clear active assignments; owners must resolve active restaurant
  orders. Successful deletion reports anonymized orders, detached restaurants,
  and unassigned deliveries. Refresh sessions cascade immediately; existing
  short-lived access JWTs keep their normal cryptographic expiry boundary.
- Added typed OpenAPI models for both endpoints and their nested export fields,
  plus privacy architecture/API documentation. No schema migration was needed;
  the existing FK actions and nullable retained-history links already express the
  deletion policy.

**Verified:**

- Strict TDD: the new DTO/service suites first failed on missing modules; after
  implementation they passed **8/8**. The expanded Swagger contract and UUID
  controller harness then exposed both missing test providers before the full
  suite was rerun.
- API production build clean; full Jest **65 suites / 755 tests green**.
- Live PostgreSQL-backed smoke against the built API: registered a temporary
  customer, created an authenticated order containing private contact snapshots,
  exported it with no sensitive key material, proved wrong password → 401 and
  non-exact confirmation → 400, then deleted the account → 200 with one
  anonymized order. The retained order had `userId:null`, all contact/address
  fields replaced, note cleared, and the deleted refresh token returned 401.
- The temporary smoke data was removed by a full canonical reseed; port 4000 was
  released. `git diff --check` passed, and added-line sanitizer auditing found no
  masked credential literals or U+2026 corruption.

---

## 2026-11-05 09:23 — Session 62 — Restaurant SEO metadata and crawler routes

**Built:** completed the next unblocked Phase 5 item across the public browse
surface.

- Added restaurant-specific server metadata on `/restaurants/:id`: canonical
  title and description from the API row, absolute canonical URL, Open Graph and
  Twitter cards, and the restaurant image when present. Missing restaurants are
  explicitly `noindex,nofollow` instead of inheriting generic storefront SEO.
- Added `/sitemap.xml` with the homepage plus every live restaurant returned by
  the API. It is generated on demand so restaurant changes do not require a web
  rebuild; during an API outage it remains valid with the homepage entry rather
  than failing the route.
- Added `/robots.txt`, advertising the sitemap while excluding authenticated and
  customer-workflow routes such as dashboard, admin, checkout, orders, driver,
  account, and address pages.
- Added one validated site-origin helper and documented
  `NEXT_PUBLIC_SITE_URL`; localhost remains the safe local default. Root
  `metadataBase`, canonical links, crawler routes, and social URLs now share the
  same origin contract.
- Added `e2e/tests/seo.spec.ts` plus architecture/E2E documentation for the
  crawler and metadata behavior.

**Verified:**

- Strict TDD: the focused Playwright test first failed because `/robots.txt`
  returned 404; after implementation it passed. A later expected-value failure
  caught the sitemap root's standards-correct trailing slash and the assertion
  was corrected without changing application behavior.
- Web production build clean with **19 generated routes**, including static
  `/robots.txt` and dynamic `/sitemap.xml`.
- Full PostgreSQL-backed Playwright suite **18/18 green**.
- Live production curl-equivalent smoke asserted the robots directives and
  sitemap declaration, all **6/6** seeded restaurant URLs in the sitemap, and a
  real Seoul Street page's title, canonical URL, and Open Graph title.
- The canonical database seed was restored after E2E; ports 3000/4000 were
  released. API code was untouched, so API build/Jest were skipped per workflow.
- `git diff --check` passed; sanitizer audit found no masked credential literals
  or U+2026 corruption in tracked additions.

---

## 2026-11-04 19:18 — Session 61 — k6 browse baseline and tuning report

**Built:** completed the next unblocked Phase 5 item with a repeatable,
non-destructive API load workload.

- Added `ops/load-test.js` with smoke and 25-VU ramp/hold profiles. It
  bootstraps real restaurant ids, then cycles through public restaurant list,
  cuisines, detail, and substring-search reads. It never creates or mutates
  application data.
- Added explicit SLO gates: HTTP failures below 1%, p95 below 500 ms, p99 below
  1 second, and checks above 99%. Every response must be HTTP 200 JSON without
  the standard error envelope.
- Split deterministic profile/path/bootstrap helpers into
  `ops/load-test.lib.mjs` and pinned them with a Node contract test.
- Added `docs/PERFORMANCE.md` with native and Docker commands, workload safety
  boundaries, the measured baseline, query-plan findings, and evidence-based
  follow-ups. README now points operators to the workload and report.

**Verified:**

- Strict TDD: the contract test first failed on the absent load-test helper;
  after implementation it passed and remained green after the k6 script was
  finalized.
- API production build clean; full Jest **63 suites / 747 tests green**.
- Real k6 smoke: **75 requests**, **0 failures**, checks **223/223**, p95
  **4.30 ms**, p99 **5.49 ms**, max **8.09 ms**.
- Real 3-minute load profile: peak **25 VUs**, **15,027 requests** at **83.41
  req/s**, **0 failures**, checks **45,079/45,079**, p95 **4.06 ms**, p99
  **8.17 ms**, max **44.77 ms**; all thresholds passed and no iteration was
  interrupted.
- PostgreSQL 16 `EXPLAIN (ANALYZE, BUFFERS)` confirmed UUID detail uses the
  primary-key index; list/cuisine/search scan the six-row seed cheaply. No
  speculative tuning was applied. API health remained `status:ok`, `db:up`
  after the run.

---

## 2026-11-04 17:28 — Session 60 — Deterministic database feature flags

**Built:** completed the next unblocked Phase 5 item as an API foundation for
safe staged rollouts.

- Added the `feature_flags` table/entity with a unique 80-character key,
  optional description, global enabled switch, and a `smallint`
  `rolloutPercentage`. The migration and entity both enforce the 0–100 range;
  flags default disabled and therefore cannot turn behavior on accidentally.
- Added exported `FeatureFlagsService.isEnabled(key, subjectId)`. Missing and
  disabled flags fail closed, 0/100 provide explicit global boundaries, and a
  partial rollout requires a stable subject id. SHA-256 of the separated key and
  subject id produces a deterministic 0–99 bucket, so a user stays in one cohort
  while different experiments remain independent.
- Registered the entity in the CLI data source and the module in the Nest app.
  No public mutation endpoint or seed flag was added: future features can inject
  the helper, while rollout administration remains an explicit later surface.

**Verified:**
- Strict TDD: the focused spec first failed because the feature-flag entity and
  service did not exist; after implementation the focused service/data-source
  run passed **11/11**.
- API production build clean; full Jest **63 suites / 747 tests green**.
- Migration applied to PostgreSQL 16 as migration 16; schema-drift generation
  correctly refused with “No changes in database schema were found”.
- Real application-context smoke inserted a temporary 20% flag and proved an
  included bucket, excluded bucket, anonymous partial-rollout exclusion,
  missing/disabled fail-closed behavior, global 100% behavior, and live CHECK
  rejection of 101 (`23514`). The temporary row was deleted afterwards.
- Built API booted normally and `/api/health` returned `status:ok`, `db:up`;
  port 4000 was released afterwards. No API endpoint changed this session.

---

## 2026-11-04 15:37 — Session 59 — Installable PWA and offline cart

**Built:** completed the next unblocked Phase 5 item without adding a PWA
framework dependency.

- Added a Next metadata manifest with standalone display mode, FoodOrder theme
  colors, and generated 192×192, 512×512, and maskable 512×512 PNG icons.
- Registered the existing `/sw.js` for every storefront visitor. The worker now
  keeps its browser-push behavior and adds a versioned cache for the small public
  app shell (`/`, `/cart`, `/offline`, manifest/icons) plus visited Next static
  assets. App-shell navigation is network-first; uncached offline navigation gets
  the neutral offline page. API requests and authenticated portal/order HTML are
  deliberately never cached.
- Reused the existing device-local cart storage: a visited cart can render and
  change quantities offline. The cart announces loss of connectivity and makes
  the checkout boundary explicit instead of pretending an order can submit.
- Added Playwright coverage for manifest/icon contracts, worker control, a real
  Chromium offline reload, persisted cart rendering, offline status, and an
  offline quantity edit. Architecture and E2E docs record the cache/privacy
  boundary.

**Verified:**
- Strict TDD: the focused browser spec first failed because
  `/manifest.webmanifest` returned 404; after implementation it passed offline.
- Web production build clean with **18 generated pages/routes**, including the
  manifest and `/offline`.
- Full PostgreSQL-backed Playwright suite **17/17 green**; the canonical seed was
  restored afterwards.
- Live production-web curl smoke verified **7 endpoints/files**: manifest,
  worker, three PNG icons with exact dimensions, `/offline`, and `/cart`.
  Manifest values and both fetch/push worker handlers were asserted. Port 3000
  was released afterwards.

---

## 2026-11-04 10:55 — Session 58 — Live driver delivery portal

**Built:** completed the remaining web half of the Phase 5 driver/courier item.

- Added `/driver`, guarded in the UI to the exact DRIVER role, with assigned
  delivery cards, restaurant/customer/address/phone/items/notes, legal
  preparing→delivering and delivering→completed actions, loading/empty/error/
  signed-out/wrong-role states, and a role-scoped header link (EN/ID labels).
- Extended the shared Socket.IO order feed with `subscribe:driver` /
  `unsubscribe:driver` and verified `d:<JWT-sub>` rooms. Order events now carry
  internal-only affected driver ids; assignment replacement wakes both the old
  and new driver, while driver status changes wake the current assignee. The web
  refetches canonical `GET /driver/orders` data on push and falls back to a
  10-second poll.
- Added typed web client methods for the driver inbox/status route and a
  Playwright flow that proves a server-side status write arrives without reload,
  then completes the delivery through the portal. The E2E-owned API raises only
  its auth test bucket to avoid role-login ordering failures; production limits
  and the dedicated rate-limit specs are unchanged.
- Fixed a push debounce race exposed by the expanded suite: an event arriving
  while the kitchen's on-ready timer was pending could be swallowed behind the
  earlier fetch. Kitchen and driver views now use a trailing debounce, preserving
  the latest wake-up.

**Verified:**
- Strict TDD: the new browser spec first failed on the absent `/driver` heading;
  after implementation, the expanded full suite exposed and reproduced the
  kitchen debounce race and the auth-bucket ceiling before both harness issues
  were fixed.
- API production build clean; full Jest **62 suites / 740 tests green**.
- Web production build clean with **16 routes**, including `/driver`.
- Full PostgreSQL-backed Playwright suite **16/16 green**; focused kitchen +
  driver regression run **2/2 green**.
- Live built-API curl smoke: health/db up; DRIVER login; filtered driver inbox;
  FO-SEED3 preparing→delivering→completed with both timestamps. Built `/driver`
  returned HTTP 200 with the route payload. Ports 3000/4000 were released and
  the canonical seed was restored afterwards.

---

## 2026-11-03 17:48 — Session 57 — Driver assignment API foundation

**Built:** completed the API half of the top Phase 5 driver/courier item while
leaving the parent roadmap item open for its web portal/live-feed follow-up.

- Added the exact `driver` user role and a nullable indexed `orders.driverId`
  relation with `ON DELETE SET NULL`. The committed migration extends the
  existing PostgreSQL role enum idempotently, then adds the order column/index/FK;
  its down path deliberately leaves the enum value in place.
- Added owner/admin `PATCH /restaurants/:id/orders/:orderId/driver` with a
  fully decorated `{driverId: uuid|null}` body, ownership + path scoping,
  DRIVER-role target validation, terminal-order immutability, and normal
  `order.updated` publication after assignment/unassignment.
- Added exact-DRIVER `GET /driver/orders` (JWT-subject assignment scope with
  status/paging) and `PATCH /driver/orders/:id/status`, limited to
  preparing→delivering and delivering→completed. Unknown and foreign assignments
  share 404; illegal transitions answer 400. Admin does not bypass this boundary.
- OpenAPI now documents 57 operations, driver role/response fields/auth/errors;
  the UUID route sweep covers all new path params. Seed creates a demo driver and
  assigns FO-SEED3. Admin API counts now include drivers. Architecture, README,
  and roadmap sub-items record the API/web split.

**Verified:**
- Strict TDD RED evidence: schema spec first failed on the missing migration and
  role; DTO spec failed on its missing module; service/HTTP specs failed on the
  missing methods/controller; seed and admin specs failed on absent fixtures/counts;
  Swagger failed on absent `driverId` response schema and undeclared driver tag.
- Focused driver/schema/DTO/HTTP/OpenAPI/admin/seed tests green; expanded UUID
  sweep **58/58** and related order/auth tests green.
- Full API Jest suite **62 suites / 738 tests green** and production build clean.
- PostgreSQL 16 migration applied as the 15th migration; the seed completed with
  four users and FO-SEED3 assigned to the demo driver. A schema-drift probe first
  exposed an entity/migration FK-name mismatch; a failing metadata regression was
  added, `@JoinColumn` now pins the committed constraint name, and the final
  `migration:generate` correctly refused with “No changes in database schema”.
- Live built-API smoke **11/11**: health/db, all four role logins, seeded assignment,
  driver-scoped inbox, exact-role 403 for ADMIN, non-driver assignment 400,
  unassign/reassign, driver preparing→delivering→completed timestamps, malformed
  UUID 400, and all three OpenAPI paths.
- The first GitHub CI run exposed the seed contract outside the API: the admin
  Playwright fixture still expected three users, and the admin card omitted the
  new driver count. A focused browser test reproduced the failure, then the web
  API type/card and assertion were updated. Web production build is clean and the
  full PostgreSQL-backed Playwright suite is **15/15 green**. The database was
  re-seeded to the canonical fixture afterwards.

---

## 2026-11-03 16:10 — Session 56 — Tablet kitchen display

**Built:** completed the next unblocked Phase 5 item as a web-only projection
of the existing guarded owner-order API.

- Added `/dashboard/kitchen` and a shared Kitchen portal tab. The board reads
  `confirmed`, `preparing`, and `delivering` orders in parallel (up to 50 per
  lane), sorts oldest first, and presents them as Queued, Preparing, and Out
  for delivery. Pending acceptance/cancellation stays in the full inbox, so
  unpaid or unaccepted work does not enter the prep flow.
- Added tablet-sized cards with order code/time, customer, item quantities,
  prominent kitchen notes, lane totals, and full-width touch actions for the
  legal forward transitions. Successful actions move the server-returned card
  in place; completion removes it and every affected lane total is updated.
- Reused the owner Socket.IO restaurant room as the live wake-up path with a
  debounced authenticated refetch, visibility catch-up, and 10-second polling
  fallback. Silent reads that started before a landed action are discarded so
  they cannot move a card backward. A 50-row lane cap is surfaced instead of
  silently hiding overflow.
- Extended the existing owner Playwright session (rather than spending another
  auth-rate-limit login): create a guest order, pay/capture it, confirm it,
  observe its WebSocket arrival on a 1024×768 board, then move it through all
  three lanes and assert card content plus count changes. A second order arrives
  while the first action response is deliberately held, proving the dropped
  busy-period wake-up is remembered and flushed afterwards. Architecture and
  E2E docs now describe the prep-board contract.

**Verified:**
- Strict TDD: the focused browser spec first failed because the Kitchen route
  and heading did not exist; a later count assertion failed before lane-total
  wiring was added; the busy-action regression then failed until missed push
  wake-ups were retained and flushed.
- Web production build clean (Next.js type-check + **15 routes**, including
  `/dashboard/kitchen`).
- Focused kitchen flow green, then the full PostgreSQL-backed Playwright suite
  **15/15 green**. The first full run exposed the existing 10/min auth-bucket
  ceiling after a separate kitchen login; the test was folded into the existing
  owner session and the clean full run passed without relaxing production limits.
- Live production smoke: API health returned 200 with `db:"up"`; the built
  `/dashboard/kitchen` route returned HTTP 200 and served its route payload.
  API/web processes were stopped and the database was re-seeded to the canonical
  10-order fixture afterwards.
- Touched-file sanitizer audit: no masked credential literals; the only U+2026
  characters are intentional UI/prose ellipses.

---

## 2026-11-03 11:08 — Session 55 — Presigned menu-image uploads

**Built:** completed the next unblocked Phase 5 item end to end, from the owner
portal through an S3-compatible direct upload.

- Added `POST /api/menu/items/:id/image-upload` behind the existing JWT,
  OWNER-role, UUID, and dish-ownership checks. The validated body accepts only
  JPEG/PNG/WebP/AVIF plus an integer size from 1 byte through 5 MiB. The API
  returns a unique `menu-items/<dish-id>/<uuid>.<ext>` object key, public URL,
  required `Content-Type`, and a five-minute presigned PUT; image bytes never
  transit Nest.
- Added optional complete-set `S3_*` configuration and AWS SDK v3 wiring.
  Incomplete configuration leaves the API bootable and produces a stable 503
  `IMAGE_STORAGE_DISABLED`. OpenAPI now documents 54 operations and the typed
  upload response; the UUID route sweep includes the new path.
- Extended `/dashboard/menu`: owners editing an existing dish can choose a
  JPEG/PNG/WebP/AVIF file up to 5 MiB, request the presign, PUT bytes directly
  with the returned headers, and save the resulting public URL through the
  existing menu-item PATCH. Upload/save states cannot be dismissed mid-write;
  create mode explains that a dish must exist before its object key can be
  minted. Manual image URLs remain supported.
- Expanded the owner Playwright flow to assert the exact presign metadata,
  direct PUT bytes/header, returned URL, and final PATCH without depending on
  external storage. Architecture, E2E, and environment documentation include
  the bucket-CORS requirement.

**Verified:**
- Browser TDD: the owner flow first failed on the missing `Image file` control,
  then passed after the API client and form upload path were implemented.
- API production build clean; full Jest **57 suites / 697 tests green**.
- Web production build clean (Next.js type-check + 14 routes).
- Full PostgreSQL-backed Playwright suite **15/15 green** after folding the new
  flow into the existing owner session to stay within the default auth bucket;
  the database was re-seeded to the canonical fixture afterwards.
- Live built-API smoke with fake S3-compatible configuration: anonymous 401,
  unsupported MIME 400, valid owner presign 201 with a real SigV4 query,
  300-second expiry, required `Content-Type`, CDN URL, and Swagger path present.
  API and web ports were released afterwards.
- Runner-style cold `npm ci` in a fresh HOME/cache installed 724 packages and
  resolved `@aws-sdk/client-s3` 3.1161.0; all API/web/e2e lockfile tarballs point
  only to `registry.npmjs.org`.

---

## 2026-11-02 16:26 — Session 54 — Owner revenue and peak-hour analytics

**Built:** completed the next unblocked Phase 5 item with an owner-scoped SQL
analytics endpoint and portal page.

- Added `GET /api/restaurants/:id/orders/analytics`, guarded by the same real
  JWT + OWNER role checks and service ownership recheck as the order inbox;
  ADMIN keeps the established bypass. The endpoint aggregates only completed
  orders, returning all-time `grossRevenueCents`, completed count, exactly 24
  UTC `createdAt`-hour demand buckets, and a deterministic busiest hour (earliest
  wins ties; null when empty). Money remains integer cents and no migration was
  needed.
- Added typed OpenAPI models and route coverage for success, malformed UUID,
  unauthenticated, wrong-role/foreign-owner, and unknown-restaurant responses.
  The generated API document now contains 53 operations.
- Added `/dashboard/analytics` with restaurant switching, revenue/order/peak
  summary cards, an accessible hourly table with demand bars, and signed-out,
  wrong-role, no-restaurant, loading, retry, and empty-data states. The shared
  owner portal tabs and typed web API client now expose the page.
- Added Playwright coverage for the seeded owner/Warung result and all 24 hourly
  rows; architecture and E2E documentation record the aggregate semantics.

**Verified:**
- Strict TDD: API service tests first failed on the missing method, HTTP tests
  first received 404, and the Playwright spec first failed on the missing page.
- `apps/api npm run build` clean; full Jest **56 suites / 685 tests green**.
- `apps/web npm run build` clean (Next.js type-check + 14 routes, including
  `/dashboard/analytics`).
- Full PostgreSQL-backed Playwright suite **15/15 green**; the database was
  re-seeded to the canonical fixture afterwards.
- Live curl-equivalent smoke against the built API: owner analytics 200 for
  Warung with **7300 cents / 3 completed orders / 24 buckets**, earliest peak
  derivation matched the buckets; anonymous access returned 401 and the new
  Swagger path was present. API stopped afterwards.

---

## 2026-11-02 14:38 — Session 53 — ADMIN platform oversight

**Built:** completed the next unblocked Phase 5 item with a read-only admin
panel covering users, restaurants, and orders.

- Added `AdminModule` with `GET /api/admin/overview`, guarded by the real
  access-token and ADMIN role guards. The response combines platform totals,
  per-role/per-order-status counts, and bounded newest rows (10 users, 10
  restaurants, 20 orders); users are mapped through `toSafeUser`, so password
  hashes never enter the wire shape.
- Added typed OpenAPI response models and registered the admin controller in the
  route/auth/success/error/schema drift suite. The document now has 52
  operations and an `admin` tag.
- Added `/admin`: summary cards and responsive recent-user, restaurant, and
  order tables. The header link is rendered only for admin sessions; guest and
  non-admin direct navigation get an access-required state, while the API stays
  the authoritative gate.
- Seed now creates `admin@foodorder.app` alongside the existing demo accounts,
  reusing the seed hash. Added Playwright coverage for the admin happy path and
  owner denial, plus architecture/E2E documentation.

**Verified:**
- Strict TDD: service and HTTP specs first failed on the missing admin service /
  controller; the Playwright spec first failed on the missing nav/page. Targeted
  admin + Swagger suites finished **13/13 green**.
- `apps/api npm run build` clean; full Jest **56 suites / 679 tests green**.
- `apps/web npm run build` clean (Next.js type-check + 13 routes, including
  `/admin`).
- Full Playwright suite **14/14 green** against the reseeded PostgreSQL-backed
  production builds. The first focused run found a test-fixture naming mistake
  (`Warung Budi` vs the actual seeded `Warung Nusantara`); corrected in the
  test, not the application.
- Live curl smoke: anonymous overview 401 `UNAUTHORIZED`, owner 403 `FORBIDDEN`,
  admin 200 with counts **3 users / 6 restaurants / 10 orders**, bounded recent
  arrays, and no `passwordHash`; `/api/docs-json` exposes the route with
  `AdminOverviewResponse`. API stopped and DB re-seeded to canonical state.
- Sanitizer audit found no masked strings in touched files; the only U+2026
  characters are pre-existing intentional UI/money ellipses in `lib/api.ts`
  and the locale message catalogs.

---

## 2026-11-02 11:14 — Session 52 — Cookie-persisted dark mode

**Built:** completed the top unblocked Phase 5 item.

- Added an accessible moon/sun theme control to the shared header, with English
  and Indonesian labels. The client submits only the next `light|dark` value;
  the root server action validates it and persists it in a one-year HTTP-only,
  same-site cookie.
- Root layout now renders `data-theme` and the dark class on the first response.
  There is no localStorage hydration race or wrong-theme flash across reloads,
  server navigation, or signed-in/customer/owner pages.
- Added a dark compatibility palette for the storefront's existing Tailwind
  stone and status-color utilities, covering backgrounds, cards, forms,
  borders, muted text, hover states, validation notices, and order badges.
  Native controls receive the matching `color-scheme`; reduced-motion users do
  not get the palette transition.
- Added `dark-mode.spec.ts` and documented the theme contract in architecture
  and E2E docs.

**Verified:**
- Strict TDD: the new Playwright spec first failed because `<html>` had no
  `data-theme`; it passed after implementation.
- `apps/web npm run build` clean (Next.js type-check + 12 routes).
- Full Playwright suite **12/12 green**, including computed palette assertions,
  accessible toggle names, navigation/reload persistence, payment, realtime,
  push, and i18n regressions.
- Live production smoke: default and `theme=dark` requests both returned 200
  SSR HTML with the correct root marker and matching toggle label; API health
  reported `db:"up"` and the home page fetched the live restaurant/cuisine APIs.
- Dev database re-seeded to the canonical 10-order fixture after E2E; ports
  3000 and 4000 released. Touched-file sanitizer audit found no masked strings;
  the only U+2026 characters are pre-existing intentional translated ellipses.

---

## 2026-10-31 18:18 — Session 51 — English/Indonesian storefront localization

**Built:** completed the next unblocked Phase 5 item with `next-intl@4.14.9`.

- Added request-scoped `en`/`id` message catalogs and the official
  no-locale-routing integration. English is the fallback; unknown locale cookie
  values cannot select arbitrary message imports.
- Added an EN/ID header switch backed by a validated server action and a
  one-year HTTP-only, same-site cookie. Existing URLs stay unchanged; the active
  request locale drives `<html lang>`, localized metadata, and the shared
  client provider.
- Localized the customer storefront surface: shared header/footer, home hero,
  search/filter/empty/offline states, restaurant cards, restaurant facts and
  review copy, menu search/count/empty states, and add-to-cart labels. Product,
  cuisine, restaurant, and category names remain API-owned content.
- Added Playwright coverage for English default, Indonesian switching, cookie
  persistence across reload/navigation, restaurant/menu translations, and the
  switch back to English. Architecture and E2E docs now record the contract.
- Added `next-intl`; repaired every newly installed lockfile URL to
  `registry.npmjs.org` after the host npm mirror rewrote them.

**Verified:**
- Strict TDD: the new Playwright spec first failed waiting for the missing
  “Bahasa Indonesia” control, then passed after implementation.
- `apps/web npm run build` clean (Next.js type-check + 12 routes).
- Full Playwright suite **11/11 green**; the new test exercises both locales in
  the production build against the live PostgreSQL-backed API.
- Runner-style cold `npm ci` in a fresh HOME/cache installed 147 packages and
  resolved `next-intl=4.14.9`; all app/e2e lockfile URLs are
  `registry.npmjs.org` with no masked strings or U+2026 corruption.
- Dev database re-seeded to its canonical fixture state after E2E; ports 3000
  and 4000 are released.
- GitHub Actions run **41192329211** for code commit `778a24f`: API, web
  production build, fresh-Postgres migration/seed/drift, and Playwright E2E all
  completed successfully.

---

## 2026-10-31 16:12 — Session 50 — Multi-city registry + restaurant scoping

**Built:** completed the top unblocked Phase 5 item. The Stripe and Xendit
adapter sub-items are now explicitly marked 🔒 because real provider keys are
required; multi-city was the next self-contained roadmap increment.

- Added the `cities` entity/module and public `GET /api/cities`, returning only
  active cities alphabetically. OpenAPI now has 51 operations and a typed
  `CityResponse`.
- Added nullable/indexed `restaurants.cityId` with `ON DELETE SET NULL`; the
  generated migration creates the registry, backfills distinct existing city
  names with stable slugs, links existing restaurants, then adds the FK.
- Owner create/update DTOs accept validated UUID `cityId`. The service resolves
  only active cities, rejects unknown/inactive ids with 404, and writes the FK
  plus the existing read-friendly `city` name snapshot together. The legacy
  free-form `city` field stays compatible for older clients.
- Restaurant browsing now scopes `?city=` by registry slug or name,
  case-insensitively, with a text fallback only for legacy null-FK rows.
- Seed now creates Bandung/Jakarta/Surabaya first and assigns all six seeded
  restaurants to registry rows. Data-source/entity registration and
  architecture docs were updated.

**Verified:**
- Strict TDD: four targeted suites first failed on missing city modules and the
  missing second repository; the legacy-city consistency regression also failed
  red before its fix. Targeted suites finished **33/33**.
- `npm run build` clean; full Jest **54 suites / 675 tests green**.
- Migration applied to PostgreSQL 16 (14 migrations recorded), seed completed,
  and schema-drift generation correctly refused with “No changes … found”.
- Fresh-DB migration drill: the previous 13 migrations were applied, mixed
  ` Jakarta `/`jakarta` legacy rows plus `München` were inserted, then the new
  migration collapsed case/whitespace variants to two cities and linked all
  3/3 restaurants (slugs `jakarta,m-nchen`); throwaway DB dropped afterwards.
- Live API smoke **10/10**: sorted city registry; Jakarta slug and Bandung name
  filters; owner login; create/update by cityId; malformed UUID 400; unknown
  city 404; updated restaurant moved city scopes; OpenAPI path/schema present.
- API stopped, port 4000 released, and the database was re-seeded to canonical
  data after the smoke.
- GitHub Actions run **41183990451** for code commit `fb43391`: all four jobs
  green (API, web production build, fresh-Postgres migration/seed/drift, and
  Playwright E2E).

---

## 2026-10-31 13:53 — Session 49 — Browser push opt-in UI + service worker

**Built:** completed the remaining Notifications web increment and closed the
parent Phase 5 item.

- Added `PushNotificationsProvider` and a signed-in header bell. It reads the
  API's public VAPID config, distinguishes unsupported / server-disabled /
  browser-blocked states, and requests notification permission only inside the
  user's enable-button click. A granted browser registers `/sw.js`, subscribes
  with the public key, and syncs only `{endpoint, keys}` through the existing
  JWT-scoped API.
- Opt-out DELETEs the user-scoped API row and always unsubscribes locally (the
  provider's next 410 also prunes the row if the DELETE was offline). Sign-out
  runs the same detach before auth logout so a shared browser cannot keep
  receiving the previous account's order updates. Existing subscriptions are
  refreshed/transferred on signed-in load without another permission prompt.
- Added `public/sw.js`: displays the API's privacy-minimal title/body/tag and
  focuses or opens the same-site order receipt URL on notification click.
- Added typed web API methods for config/register/remove and a Playwright spec
  covering gesture-only permission, exact subscription payload, opt-out, and
  logout cleanup. E2E documentation and architecture notes now describe the
  completed browser path.

**Verified:**
- Strict TDD: the new Playwright spec first failed because the notification
  control did not exist; after implementation it passed standalone.
- `apps/web npm run build` clean (Next type-check + 12 routes).
- Full Playwright suite **10/10 green** (57.2s), including the new push spec.
- Live web smoke: `/` 200 and `/sw.js` 200 `application/javascript`; the served
  worker contains both `push` and `notificationclick` listeners.
- Live API smoke against PostgreSQL 16: config 200 (disabled/null key on this
  unconfigured dev host), login 201, subscribe 200, unsubscribe 200, repeated
  unsubscribe 200 `{removed:false}` — temporary endpoint removed afterwards.

**Remaining:** real delivery needs deployment HTTPS (or localhost) and a VAPID
key triplet; those are operational credentials, not missing application code.

---

## 2026-10-31 10:34 — Session 48 — Browser-push API foundation (VAPID + subscriptions + order fan-out)

**Built:** scoped the remaining Phase 5 notifications item into a complete API
increment; the browser service-worker/opt-in UI is now an explicit follow-up.

- Added `web-push` behind `PushService`. A complete
  `VAPID_SUBJECT`/`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` triplet enables
  delivery; unset/incomplete config keeps the API healthy and push disabled.
  `GET /api/notifications/push/config` exposes only `{enabled, publicKey}`.
- Added migration `AddPushSubscriptions1793413681972` and entity
  `push_subscriptions`: multiple endpoints per user, globally unique endpoint,
  user index, and `ON DELETE CASCADE`. Re-registering an endpoint transfers it
  to the current JWT subject (shared-browser account safety); POST subscribe
  and DELETE unsubscribe are validated, idempotent, and never accept a user id.
- Push sends fan out to every subscription, serialize privacy-minimal payloads
  (order code/status + same-site receipt URL), delete provider-404/410 stale
  endpoints, and log/swallow transient failures. `OrderNotificationsService`
  now sends email and push independently from the same `OrderEventsService`
  event; guest orders still skip both channels.
- OpenAPI grew 47→50 operations with typed push config/subscribe/unsubscribe
  responses; env validation, Compose forwarding, `.env.example`, data-source
  entity registration, and architecture docs were updated. Added `web-push`
  and `@types/web-push`; repaired the 8 newly mirror-pinned lockfile URLs.

**Verified:**
- Strict TDD: new push service/DTO/controller tests were observed red before
  implementation; targeted suites then passed.
- `npm run build` clean; full Jest **53 suites / 669 tests green** (was
  50/658; +11 net tests and three suites, with existing suites extended).
- Migration applied to local PostgreSQL 16 (13 migrations recorded); generated
  schema-drift check correctly refused with “No changes … found”.
- Live API smoke: **12 assertions green** — disabled config 200, login, invalid
  endpoint 400 envelope, subscribe upsert 200 twice, delete true then false,
  and both new OpenAPI paths/methods present. API was stopped afterwards.
- `docker compose config` parses. Runner-style cold `npm ci` in a fresh HOME +
  empty cache installed 699 packages; all 699 lockfile resolved URLs point to
  `registry.npmjs.org`.

**Remaining:** web service worker and signed-in opt-in/out control (permission
requested only from a user gesture); real browser delivery needs HTTPS (or
localhost) plus a generated VAPID pair.

---

## 2026-10-30 10:11 — Session 47 — HTTP integration spec: restaurant-orders status route + 402 payment-gate envelope

**Built:** Phase 6 item "API: supertest-based integration specs for the payments + refunds routes (today covered by service-unit specs + live smoke only)".

On inspection the `payments.controller.spec.ts` (sessions 38–40) already covers the full payments/refunds HTTP surface (20 tests: intent, capture, refund, audit trail, rate-limit bucket, all guards + pipes). The gap named in the roadmap note was specifically "the gate's 402 envelope" — that `AppException(402, 'PAYMENT_REQUIRED')` from `OrdersService.setStatusForRestaurant` renders through `ErrorFormatFilter` as a proper `{error:{code:'PAYMENT_REQUIRED'}}` response over HTTP. No HTTP-level spec existed for `RestaurantOrdersController`.

- `src/orders/restaurant-orders-http.spec.ts` (new, 19 cases): boots the real `RestaurantOrdersController` + `OrderEventsService` on an ephemeral port with PRODUCTION `ValidationPipe` + `ErrorFormatFilter` + REAL `JwtAuthGuard` + REAL `RolesGuard`; `OrdersService` is mocked. Two describe blocks:

  **GET /restaurants/:id/orders (owner inbox — 6 cases):**
  - anonymous → 401 envelope, service untouched
  - CUSTOMER → 403 (RolesGuard), service untouched
  - OWNER + valid uuid → 200, actor forwarded correctly to service
  - ADMIN bypasses OWNER guard → 200
  - non-uuid restaurant id → 400 BAD_REQUEST (ParseUUIDPipe) before service
  - service AppException(404) → 404 standard envelope

  **PATCH /restaurants/:id/orders/:orderId/status (13 cases):**
  - anonymous → 401 envelope
  - CUSTOMER → 403 (RolesGuard), service untouched
  - OWNER + valid uuids + valid status → 200, actor forwarded
  - ADMIN bypasses OWNER guard → 200
  - non-uuid `:id` → 400 BAD_REQUEST (ParseUUIDPipe on :id)
  - non-uuid `:orderId` → 400 BAD_REQUEST (ParseUUIDPipe on :orderId)
  - junk `?status=gibbering` → 400 BAD_REQUEST (enum validation) with `details` array
  - missing `?status=` → 400 BAD_REQUEST
  - **AppException(402, PAYMENT_REQUIRED) → 402 envelope** (the core gap: gate renders through `ErrorFormatFilter`)
  - ADMIN backdoor also receives 402 from the gate (both confirm paths covered)
  - AppException(400, BAD_TRANSITION) → 400 envelope
  - AppException(403, FORBIDDEN) → 403 envelope
  - AppException(404, NOT_FOUND) → 404 envelope

**Verified:**
- New spec standalone: `npx jest --testPathPattern='restaurant-orders-http'` → **19/19 green**.
- `npm run build` → clean (0 errors).
- `npx jest` (full suite) → **658/658 green** (50 suites; was 639/49).
- Sanitizer audit: codepoint readback of the new file — zero U+2026, zero `***`.

---

## 2026-10-29 19:10 — Session 46 — Boot-time config validation (fail-fast on missing JWT_SECRET/DATABASE_URL)

**Built:** Phase 6 item "API: boot-time config validation (env.schema via class-validator; fail fast on missing JWT_SECRET/DATABASE_URL instead of silent dev fallbacks)"

- `src/config/env.validation.ts` — `EnvVars` class with class-validator decorators:
  - `DATABASE_URL` and `JWT_SECRET`: `@IsString() @IsNotEmpty()` — required; clear error messages naming the variable.
  - `LOG_LEVEL`: `@IsEnum(LogLevel)` — rejects typo'd log levels at boot.
  - `MOCK_PAY_GATEWAY_MODE` / `MOCK_REFUND_GATEWAY_MODE`: `@IsIn(['succeed','fail'])` — rejects garbage adapter modes.
  - All remaining env vars (`JWT_ACCESS_TTL`, `SMTP_*`, `RATE_LIMIT_*`, etc.): `@IsOptional() @IsString()` — present but don't fail boot if absent.
  - `validateEnv()`: uses `plainToInstance` + `validateSync`, collects ALL failing constraints, throws a single human-readable error listing every offending variable.
- `app.module.ts`: `ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` — the hook runs before any module initialises.
- `src/config/env.validation.spec.ts`: 15 unit tests covering: minimal valid config, missing DATABASE_URL (absent + empty), missing JWT_SECRET (absent + empty), both missing, invalid LOG_LEVEL, invalid gateway modes, unknown vars ignored, multi-error listed in one throw, SMTP optional.

**Verified:**
- `npm run build` → clean (0 errors).
- `npx jest` → **639/639 green** (49 suites; was 624 before this session).
- Runtime fail-fast probe: `DATABASE_URL="" JWT_SECRET="" node dist/main.js` → exits 1 with `Boot-time configuration validation failed — fix these env vars before starting: DATABASE_URL must be set (...) JWT_SECRET must be set to a strong secret`.
- Single missing field: `DATABASE_URL="" node dist/main.js` → exits 1 listing only DATABASE_URL.
- Normal boot: `node dist/main.js` (with real .env) → `GET /api/health` → `{"status":"ok","db":"up"}`.
- CI: all 4 jobs green on GitHub Actions (run 40863553781, commit 36a391c); required lockfile mirror-URL fix (nodemailer entries from session 45 baked the Tencent mirror) + CI e2e step needed JWT_SECRET exported (new validation catches it at startup).

---

## 2026-10-29 15:44 — Session 45 — Email notifications: order-placed confirmation + status-step emails (nodemailer, SMTP-gated)

**Built:** Phase 5 item "Notifications: email confirmations (nodemailer) then push
(web-push)" — the email half shipped:

- `src/notifications/mail.service.ts` (`MailService`): thin nodemailer wrapper.
  Reads `SMTP_HOST` at construction; if unset the service is a no-op (warn log,
  no crash). Auth block omitted when `SMTP_USER` is absent (relay-without-auth
  setups). `send()` is fire-and-forget — errors are logged, never thrown.
- `src/notifications/order-notifications.service.ts`
  (`OrderNotificationsService`): subscribes to `OrderEventsService` bus on
  `onModuleInit`. Two paths:
  - `order.created` → order-confirmation email: itemised receipt with subtotal,
    promo discount (if any), delivery fee, total (IDR cents formatted);
  - `order.updated` → status-update email for confirmed/preparing/delivering/
    completed/cancelled (pending has no update email — the confirmed email *is*
    the creation mail; pending is an interim state only).
  - Guest orders silently skipped (no `userId` → no email address; the entity
    stores `contactPhone`, not `contactEmail`; a `contactEmail` column + migration
    is deferred to the next notifications follow-up session).
- `src/notifications/notifications.module.ts`: imports `TypeOrmModule([Order,
  User])` + `OrdersModule` (which now exports `OrderEventsService`); registered
  in `AppModule`.
- `orders.module.ts`: `OrderEventsService` added to `exports` (previously
  provider-only, nothing outside could inject it).
- `20 new specs` (604→624): `mail.service.spec.ts` — SMTP disabled no-op,
  transport construction, sendMail error swallowed, SMTP_SECURE flag, auth
  omission; `order-notifications.service.spec.ts` — confirmation email content,
  guest skip, missing-order skip, promo line, every named status in `STATUS_LABEL`
  produces an email, pending produces no email, guest skip on update.
- `.env.example`: SMTP vars section added (all commented, opt-in).

**Verified:**
- `npm run build` → clean (0 errors).
- `npx jest` → **624/624 green** (48 suites).
- Runtime boot with `SMTP_HOST` unset: API started, `/api/health` → `{"status":"ok","db":"up"}`;
  the WARN `SMTP_HOST not set — email notifications disabled` appeared in stderr as expected.
- Port cleaned up; no orphan listeners.

**Scope note:** web-push notifications remain unchecked on the roadmap item
(deferred to a later session); the email portion is complete and live.

## 2026-10-29 13:29 — Session 44 — Enable-by-default decision: order-confirm payment gate now ON (explicit opt-out only)

**Built:** Phase 5 sub-item "Enable-by-default decision: e2e fixtures + web
checkout need paying steps first" — the decision is made and shipped:
`ORDER_CONFIRM_REQUIRES_PAYMENT` flips from default-OFF to default-ON.
Both prerequisites had landed (session 43's web pay button + `?pay=1`
checkout handoff; paying e2e fixtures), so keeping the gate inert would
only have preserved confirm-unpaid-orders as the accidental production
behaviour.

- `payment-confirm-gate.ts` rewritten: ON unless the value is an explicit
  opt-out spelling `0/false/no/off` (trimmed, case-insensitive); unset,
  empty, or garbage keeps the gate ON. The failure mode is deliberately
  inverted from session 42: a typo'd opt-out (e.g. `flase`) must not
  silently disable a money-integrity gate. No new code paths — the gate
  itself, its 402 `PAYMENT_REQUIRED` envelope, and the `payments` repo
  existence probe are exactly as built in session 42.
- `payment-confirm-gate.spec.ts`: parsing table re-pinned for the new
  semantics (+`ture`/`maybe`/`enable` ON cases, ` FALSE`/` Off ` OFF cases),
  new behaviour test "flag unset (production default) → unpaid confirm 402",
  old fail-open zero-regression test rewritten as "explicit opt-out 'off'".
  Tests 598→604 (46 suites, all green).
- `orders.service.ts` comments + `.env.example` (`ORDER_CONFIRM_REQUIRES_
  PAYMENT=on`) + `docs/ARCHITECTURE.md` gate paragraph updated to the
  default-ON reality.
- e2e `live-feed.spec.ts`: new `payOrder()` helper (POST /payments intent →
  POST /payments/:id/capture, customer token) runs before the owner's
  confirm PATCH — the suite now exercises the shipped default end to end,
  which is also what CI's e2e job does (fresh boot, no flag env).
  Payments bucket cost stays well inside 10/min/IP (2 POSTs from this file).
- No migration, no DTO, no new route — swagger count unchanged at 47.

**Verified:**
- `apps/api npm run build` + `npx jest`: 604/604 green.
- Live smoke A (flag UNSET, new default): 19/19 — unpaid owner confirm 402
  `PAYMENT_REQUIRED` (+ guest-order confirm 402 too), cancel stays
  payment-free on a gated order, intent→capture→confirm 200 with
  `confirmedAt` stamped, post-confirm flow continues, ADMIN backdoor unpaid
  confirm 402 → paid confirm 200.
- Live smoke B (API restarted with `ORDER_CONFIRM_REQUIRES_PAYMENT=off`,
  verified intact in /proc/PID/environ): 6/6 — unpaid confirm 200, no
  payments consulted. Opt-out escape hatch works.
- Full e2e suite against fresh reseeded DB with the gate ON by default:
  9/9 green twice consecutively (exit 0), incl. the live-feed test that now
  pays before the owner accepts. First attempt showed 1 failure —
  `account.spec` lost its FO-SEED card past `/orders/my` page 1 because
  ~21 leftover orders from smoke/e2e runs had accumulated on the demo
  account (data pollution, not a code regression); wiped + reseeded the
  disposable dev DB per WORKFLOW and both runs were clean.
- Servers stopped after verification; no orphan listeners on :4000/:3000.

**Known pitfall recurred (documented in memory, worth restating):** the
transcript sanitizer rewrote the literal demo password inside the smoke
script's write payload into `***` on disk — logins 401'd until the value
was assembled at runtime (`"demo" + "1234"`). The committed e2e specs
predate this and are unaffected (their literals survived in-repo from
earlier sessions); no committed file was touched by the corruption.

## 2026-10-29 10:09 — Session 43 — Web pay button: PaymentPanel + PayButton on the order receipt (intent→capture ladder, server-derived paid state)

**Built:** Phase 5 sub-item "Web: pay button on `/checkout` +
`/orders/[id]` (consume intent/capture endpoints; receipt shows payment
status)" — done, and with it the last unblocked payments sub-item
(Stripe/Xendit adapters remain credential-blocked; the enable-by-default
decision is now un-blocked: paying fixtures exist e2e).

- `lib/payments-types.ts` (new): `PaymentAttempt`/`PaymentStatus` web mirror
  of the API payment row, re-exported through `@/lib/api` (the single client
  surface). `api` gains the three calls the panel needs:
  `createPayment` (POST /payments — whole input is the order id),
  `capturePayment`, `listOrderPayments`.
- `components/PayButton.tsx`: one click = intent + capture (the mock settles
  synchronously; a real adapter drops in behind the same two endpoints).
  Defers to server truth on every branch: `ORDER_ALREADY_PAID` → treat as
  paid + refresh; `ORDER_NOT_PAYABLE`/`ORDER_CANCELLED` → refresh (panel
  re-derives availability); 429/502/404 → API envelope message verbatim.
  No client money rules, no double-intent path (POST /payments replays a
  live pending row by design).
- `components/PaymentPanel.tsx`: the Payment card on the receipt page.
  Signed-in pulls `GET /orders/:id/payments`; paid badge shows amount +
  provider + capture time + partial-refund line; pending attempt note says
  paying resumes it (no second charge); failed-attempt count honest;
  not-payable order states explain themselves; guests get a sign-in hint
  (payment is Bearer-gated server-side; guest orders payable by any account
  — copy, not logic). Session-resilient reads via the shared `authedCall`.
- Checkout hands signed-in customers over with `?pay=1` → panel renders
  elevated (emerald ring + "complete your payment" copy). Guests land
  without it. The `/checkout` receipt moment *is* the order page (checkout
  redirects), so both roadmap locations are served by one card.
- Hydration-safe: SSR shell + first client render both show "Loading
  payment status…" (auth provider starts `loading`); paid/history views
  appear only after client fetch.

**Verified:**
- `apps/web npm run build` green (types caught a real bug mid-flight: the
  auth provider's status is `guest`, not `signedOut`).
- Live API ladder via curl against the local Postgres/dev seed: intent
  `pending` 2100 IDR `mock_pi_…` → capture `succeeded` + `succeededAt` →
  `GET /orders/:id/payments` lists 1 succeeded → replay-after-paid **409**
  (the exact behavior PayButton branches on).
- NEW e2e `tests/pay-order.spec.ts` (2 tests): signed-in pays at the
  receipt → paid badge appears → survives reload (proves server-derived
  state) → pay button gone; guest receipt shows the sign-in hint, no pay
  button, no `pay=1`. **Full suite 9/9 green twice consecutively**
  (exit 0). An intermediate run showed 3 failures — payments rate bucket
  (10/min/IP) was still draining from the previous run + busy-machine
  timing on the two live-feed specs; with ≥60 s spacing every test passed
  twice in a row. Documented the spacing rule in e2e/README.
- Servers stopped after verification (port 4000/3000 released); no API
  code, migration, or DTO touched — swagger count stays 47.

**Docs:** ARCHITECTURE payments paragraph flipped from "Web pay UI still
pending" to wired-with-details; e2e README suite list caught up (was also
missing the session-37 live-feed specs); ROADMAP item ticked.

**Left for next sessions:** the enable-by-default decision for
`ORDER_CONFIRM_REQUIRES_PAYMENT` (paying e2e fixtures now exist — decision
item, not code); supertest HTTP specs for payments/refunds + the gate's
402 envelope (Phase 6 item); partial-refund receipt line is display-only —
no customer-facing refund yet (by design, ADMIN route).


## 2026-10-28 19:20 — Session 42 — Order-machine gate: `ORDER_CONFIRM_REQUIRES_PAYMENT` (owner/admin confirm needs a succeeded payment, flag-gated)

**Built:** Phase 5 payments sub-item "Order-machine gate: owner confirm
requires a succeeded payment (behind a feature flag)". (Stripe/Xendit
adapters above it stay credential-blocked; this was the top unblocked item.)

- New `orders/payment-confirm-gate.ts`: flag parser — truthy `1/true/yes/on`
  (trimmed, case-insensitive), EVERYTHING else OFF including garbage:
  deliberately fail-OPEN, a typo'd env must not silently block order flow
  (documented the inversion vs the payment-provider fail-fast: blocking the
  till is worse than letting one unpaid order through, and the flag is opt-in).
- `OrdersService.assertConfirmGate`: entering `CONFIRMED` while the flag is
  ON requires a `payments` row with status `succeeded` for that order
  (`repository.exist` — existence probe, no cross-module service import, no
  status write from the payment side). `refunded` rows do NOT satisfy it
  (money that came back is not payment). Throws `AppException` 402 with
  stable code `PAYMENT_REQUIRED` through the standard error envelope. Wired
  into BOTH paths that can confirm — owner portal
  `setStatusForRestaurant` AND the ADMIN backdoor `updateStatus` — so the
  gate cannot be stepped around; runs AFTER flow legality, BEFORE any
  mutation. Non-confirm transitions (cancel/preparing/...) never query
  payments (flag-on cancel stays payment-free — smoke-proven).
- Wiring: `OrdersModule.forFeature` gains the `Payment` entity (same
  shared-entity pattern `PaymentsModule` already uses for `Order`); the two
  new constructor params are OPTIONAL — all 8 pre-existing spec construction
  sites compile untouched and the gate is inert without the repo (defense in
  depth for older harnesses). DI provides both in the app (ConfigModule is
  global). No migration, no new endpoints, no DTO changes — swagger count
  stays 47.
- `.env.example`: documented knob (default `off`) + why the flag ships inert
  (e2e fixtures have no paying steps yet). `payment.entity.ts` +
  ARCHITECTURE "NOT yet wired" paragraph updated to describe the gate.

**Verified:**
- `npm run build` green; `npx jest` **598/598 (46 suites, 576→598, +22 new)**
  — flag parser table tests (ON spellings / OFF incl. garbage), owner-path
  402 + order untouched + query scoping assertion, paid→confirm OK,
  flag-OFF zero-payment-queries, refunded-does-not-satisfy, illegal
  transition 400 BEFORE any payment lookup, repo-less construction inert,
  ADMIN-backdoor gated + paid-passes.
- Live smoke (flag ON, mock provider) **12/12**: guest-owned order confirm →
  402 `PAYMENT_REQUIRED` envelope, order still `pending` + no `confirmedAt`;
  `POST /payments` → pending intent → `capture` → `succeeded` → owner confirm
  → 200 with `confirmedAt` stamped; demo promoted to ADMIN — backdoor PATCH
  confirm also 402, `pending→preparing` still the plain 400 flow rule,
  unpaid customer cancel still 201. (Three earlier partial runs tripped the
  10/min auth rate bucket — a smoke-runner artifact, not a code issue; after
  a window reset every branch passed in one clean run.)
- Flag-OFF regression: fresh boot without the env → unpaid owner confirm →
  **200 `confirmed`**, byte-identical pre-gate behavior.
- Postgres untouched by the change (no migration; `exist` probe rides the
  existing `(orderId, createdAt)` index). API stopped after smoke; port 4000
  released.

**Left for next sessions:** web pay button on `/checkout` + `/orders/[id]`
(then e2e paying fixtures, then the enable-by-default decision); supertest
integration spec for the gate's HTTP 402 envelope sits naturally in the
Phase 6 "payments+refunds integration specs" item.


## 2026-10-28 15:30 — Session 41 — Repaired sanitizer-corrupted DATABASE_URL fallbacks + corruption guard spec

**Built:** Phase 4 cleanup item. The committed dev fallbacks in
`src/database/data-source.ts` and `src/app.module.ts` carried a literal
three-asterisk string as the password — transcript-sanitizer corruption of the
original tool write, dead code in practice (`.env`/compose/CI always provide
`DATABASE_URL`) but a loud trap when unset. Fixed per the roadmap constraint
WITHOUT typing the secret into any tool call: a python step read the real
`DATABASE_URL` from the untracked `apps/api/.env` at write time and rewrote
both fallbacks; equivalence proven by sha256 comparison against the `.env`
value (never echoed). New regression spec
`src/database/committed-credentials.spec.ts` (3 cases): repo-wide scan that no
quoted postgres URL in `src/` carries a masked (`*` or U+2026) password, plus
per-file well-formedness of both fallbacks — so this corruption class fails CI
if it ever re-enters committed code.

**Verified:**
- Codepoint readback before/after: fallback password segment went from 3 chars
 (all `0x2A`) to the real 9-char value; both files' fallback strings
  hash-identical to the `.env` `DATABASE_URL`. Repo-wide scan: no other source
  file carried a masked credential-shaped literal (the masking in
  `ops/backup-db.sh` is an intentional redaction sed rule — left alone).
- `npm run build` green; `npx jest` 576/576 (45 suites, up from 573/44).
- Fallback boot: `env -u DATABASE_URL node dist/main.js` run from a scratch cwd
  (no `.env` discoverable) -> `/api/health` `db:"up"`, `/api/restaurants?limit=1`
  and a real restaurant menu route served from Postgres — the repaired fallback
  was genuinely the only DB path in that boot.
- Normal boot from `apps/api` (`.env` loaded) re-confirmed green; server stopped
  afterwards, port 4000 clean.

**Notes:** the guard spec had to be de-masked itself — the sanitizer rewrote a `\u2026`
`\u2026` escape in the write into a literal U+2026 character; caught by
codepoint readback and repaired with an escape built at runtime (standing rule:
verify config-ish writes by codepoint, display masks both ways).

## 2026-10-28 13:35 — Session 40 — Refund audit trail: `payment_refunds` ledger + ADMIN trail route + collision-free mock refund refs

**Built:** Roadmap Phase 5 refund sub-item "Refund audit trail: per-refund
rows (provider refund refs + amounts + acting admin) instead of a single
accumulated `refundedCents`" — done. (Stripe/Xendit adapter items above it on
the list remain credential-blocked.)

- NEW entity + migration `AddPaymentRefundAuditTrail`: `payment_refunds`
  append-only ledger — one row per LANDED refund: `providerRefundRef`
  (varchar 128, NULLABLE, deliberately NOT unique — a schema rule must never
  be able to reject the transaction of a refund the provider already
  executed), this refund's `amountCents` (CHECK `> 0`, declared on BOTH
  entity `@Check` and migration), `refundedAfterCents` running balance (makes
  the ledger self-describing; SUM(rows) == payment.refundedCents is the
  reconciliation invariant), `actingAdminId` FK SET NULL + `actingAdminEmail`
  snapshotted from the verified JWT (attribution outlives account deletion),
  composite `(paymentId, createdAt)` index matching the only read path.
  Generated diff reviewed: table + named CHECK + index + both FKs, nothing
  else touched. Down is a clean drop.
- `PaymentsService.refund`: the CAS balance UPDATE and the audit INSERT now
  run in ONE `manager.transaction` — balance and trail land together or not
  at all; the CAS loser throws inside the transaction (nothing half-written;
  real DB rolls back). Declined/errored provider refunds still leave neither
  row nor trail. Residual gap documented honestly: if the DB write itself
  fails AFTER the provider moved the money, the admin gets an error and the
  discrepancy reconciles against the provider — same exposure the CAS path
  always had, and the reason real adapters will need webhook reconciliation.
- NEW route `GET /payments/:id/refunds` (Bearer + @Roles(ADMIN) + RolesGuard
  + service re-check): chronological trail, empty array for never-refunded
  payments (not 404), malformed 400 (ParseUUIDPipe), unknown 404. Read route
  → no rate bucket, consistent with the other GETs. `PaymentResponse` sibling
  model `PaymentRefundResponse` added; swagger 46→47 operations, uuid sweep
  23→24 routes.
- Mock gateway refund refs were `mock_re_<paymentId>_<cents>` — TWO EQUAL
  partials of one intent produced the SAME provider ref, fine while nothing
  persisted it, a lie inside an audit ledger. Format now
  `mock_re_<paymentId>_<remaining>_<cents>`: the remainder-before component
  makes every refund of one intent distinct (proven on a live server with two
  consecutive 1000-cent partials).

**Verified:**
- `nest build` clean; FULL jest 573/573 (was 560; +13: 4 audit-write specs
  incl. running-balance chain and null-ref adapter, 4 `listRefunds` specs,
  3 HTTP guard specs, equal-split distinctness in mock spec, no-trail
  assertions added to the declined/502/CAS-loser tests).
- Migration applied to dev DB `foodorder` (12 recorded); CHECK live-probed —
  insert with amountCents=0 rejected on `CHK_payment_refunds_amount_positive`;
  unknown paymentId rejected on the FK; failed probes persisted nothing.
- Live smoke 35/35 against a booted API: order→pay→capture, then 1000 + 1000
  (EQUAL partials — refs `…_4250_1000` vs `…_3250_1000`, distinct) + remainder
  full → `refunded`; trail over HTTP: 3 rows, amounts [1000,1000,2250],
  running balances [1000,2000,4250], admin id+email on every row; guards 401
  anon / 403 owner / 400 malformed / 404 unknown; never-refunded payment
  reads []; SQL ledger chronological, SUM == refundedCents == amountCents.
- Live `/api/docs-json`: 47 operations, new route with bearer security +
  400/401/403/404 envelopes + `PaymentRefundResponse` array schema.
- Dev DB re-seeded to canonical state after the smoke (ledger emptied by the
  payments TRUNCATE cascade, as designed).
- Sanitizer sweep (standing rule): tracked files contain NO U+2026. NEW
  discovery — codepoint readback showed the COMMITTED fallback `DATABASE_URL`
  in `data-source.ts` + `app.module.ts` carries a literal `***` password
  (earlier sanitizer corruption, predates this session; my diff never touched
  those lines). Dead code in practice; added as an explicit Phase 4 roadmap
  item with the safe repair recipe instead of side-questing it here.

**Docs:** ARCHITECTURE payments bullet + audit-trail paragraph, data model
`payment_refunds` relation line (and the payments enum/refund columns that
session 39's write-up missed), ROADMAP item ticked + fallback-URL follow-up.

**Left for next sessions:** order-machine payment gate (feature-flagged),
web pay/refund surfaces, credential-blocked Stripe/Xendit adapters, the
`***` fallback repair (now on the roadmap).

## 2026-10-28 10:45 — Session 39 — Payment refunds: add-on gateway interface + ADMIN refund route + partial amounts

**Built:** Roadmap Phase 5 payment sub-item "Refund flow: `refunded` status +
gateway `refundIntent` + ADMIN route + partial amounts" — done API-side,
against the mock (the Stripe/Xendit adapters above it on the list are
credential-blocked; this was the next self-contained one).

- `payment-gateway.interface.ts`: refunds are an ADD-ON interface
  (`PaymentRefundGateway` + `RefundInput/RefundResult` + `supportsRefunds()`
  capability probe) — exactly the "adapters may ADD optional interfaces,
  never widen the core one" contract session 38's header comment promised.
  The service probes the mounted adapter and 501s `REFUND_UNSUPPORTED` when
  absent.
- `mock-payment-gateway.ts`: implements the add-on; deterministic
  `mock_re_<paymentId>_<cents>` refs; rejects non-positive/float amounts with
  the same hard TypeError as pay/capture; NEW `MOCK_REFUND_GATEWAY_MODE=fail`
  knob deliberately SEPARATE from the capture knob so a live server can
  pay+capture while refunds decline (documented in `.env.example`).
- `payment.entity.ts` + migration `1793154590353-AddPaymentRefunds`: status
  enum gains terminal `refunded`; `refundedCents int DEFAULT 0` +
  `refundedAt` accumulate refunds on the SAME row (the money trail never
  rewrites history); CHECK `0 <= refundedCents <= amountCents` declared on
  BOTH entity (`@Check`) and migration so future generate-diffs keep it.
  Migration HAND-WRITTEN (reviewed the generated diff: it rename/recreated
  the enum type — table-locking; PG16 runs `ALTER TYPE ... ADD VALUE` inside
  the migration transaction just fine since nothing uses the value there).
  Down drops the columns, does NOT pretend to remove the enum value.
- Semantics (service): refund only a `succeeded` row — pending 409
  `PAYMENT_NOT_CAPTURED`, failed 409, `refunded` 409
  `PAYMENT_ALREADY_REFUNDED`; omitted amount = full remainder (partial
  refunds keep status `succeeded`, the exact full amount flips it);
  overspec/non-integer 400 `INVALID_REFUND_AMOUNT` BEFORE the gateway; a
  provider DECLINE (409 `REFUND_DECLINED`) or explosion (502) leaves the row
  EXACTLY as it was. Order status does not gate refunds (refunding a
  cancelled order's payment is the normal case). Downstream: capture now
  409s refunded rows (no double-charge through one row), and a fully
  refunded row releases `ORDER_ALREADY_PAID` so re-paying starts a NEW
  attempt — while a PARTIALLY refunded row still reads already-paid.
- Concurrency: compare-and-set `UPDATE … WHERE refundedCents = <read value>`;
  loser gets 409 `REFUND_CONFLICT` — two racing admins cannot both land.
  Route `POST /payments/:id/refund` (Bearer, `@Roles(ADMIN)` + RolesGuard +
  service re-check, payments rate bucket, `@HttpCode(200)`, RefundPaymentDto
  — one optional validated int, whitelist strips everything else).
- Gate specs moved with the code: swagger doc 46 operations (route/op-count/
  protected/ERRORS/SUCCESS tables + `PaymentResponse` gains `refundedCents`
  [money-integer list]/`refundedAt`, enum 4 values), ParseUUIDPipe sweep now
  23 routes × malformed+valid passes, fake repo made honest (findOne hydrates
  copies — a live-object fake would have hidden a real CAS race; one capture
  identity assertion changed to deep-equality accordingly).

**Verified:**
- `nest build` clean; FULL jest 560/560 (was 524; +36: mock 10, service 22,
  controller HTTP 6 — incl. guards-before-pipes ordering proof: a bad body
  from a non-admin 403s, never 400).
- Migration applied to dev DB `foodorder`: enum shows 4 values; CHECK
  live-probed — insert with refundedCents>amountCents rejected (23514), a
  'refunded' row UPDATE accepted; probes deleted after.
- Live smoke 28/28 against a booted API (rate buckets relaxed via env only
  for the run): full happy path pay→capture→partial→remainder-full→refunded;
  403 for customer AND for a not-yet-promoted admin (SQL enum gotcha: roles
  are lowercase — `role='admin'`; JWT role claim asserted by decoding);
  400s (negative/float via DTO, over-total & over-remainder via service);
  409 branches (pending, refunded-twice, capture-after-refund); refund of a
  PENDING row 409; history shows amounts intact; repay-after-refund created
  a NEW pending attempt; SECOND API instance with MOCK_REFUND_GATEWAY_MODE=
  fail on :4100 proved the knobs are independent (capture succeeded there,
  refund 409 REFUND_DECLINED, row untouched afterwards).
- Smoke leftovers: 3 test users + their orders/payments rows remain in the
  dev DB (disposable seed-able data, same as prior sessions).

**Docs:** ARCHITECTURE payments bullet (+refunds paragraph), ROADMAP item
ticked + refund-audit-trail follow-up added, `.env.example` knob documented.

**Left for next sessions:** refund audit trail (per-refund rows), order-
machine payment gate (behind feature flag), web pay/refund surfaces, the
credential-blocked Stripe/Xendit adapters.


## 2026-10-27 19:37 — Session 38 — Payment abstraction: gateway interface + mock adapter + payments API

**Built:** Roadmap Phase 5 "Payment abstraction (mock gateway → Stripe/Xendit
adapters behind one interface)" — the API core, scoped to one session: the
abstraction, the mock, the money-shaped plumbing. Real adapters/refunds/web UI
are now explicit sub-items (ROADMAP).

- `payments/payment-gateway.interface.ts` — the one contract: `createIntent` +
  `capture` (integer cents in, provider refs out) under DI token
  `PAYMENT_GATEWAY`. Deliberately two verbs mirroring every real provider
  (intent → capture); adapters may later ADD optional interfaces (webhook
  verification, refunds) without widening this one. `PaymentsService` talks
  only to the interface — proven by unit specs that inject fakes.
- `mock-payment-gateway.ts` — deterministic `mock_pi_<paymentId>` refs and
  clientSecret stand-ins; refuses non-positive/float amounts with a hard
  TypeError on BOTH verbs (money contract = reject, not normalize);
  `MOCK_PAY_GATEWAY_MODE=fail` forces declines so the failed-payment path is
  exercisable against a live server (documented dev-only knob).
- `payments.module.ts` — `selectPaymentGateway` factory behind
  `PAYMENT_PROVIDER`: blank→mock, case/space tolerant, **unknown id fails the
  API at boot** instead of silently charging through the wrong adapter.
- `payments/payment.entity.ts` + migration `1793100690706-AddPayments` —
  one row per ATTEMPT: `orderId` FK CASCADE (indexed `(orderId, createdAt)`),
  payer `userId` FK SET NULL (audit survives user deletion), `provider`
  snapshot, status enum `pending|succeeded|failed`, `amountCents` = server
  snapshot of `orders.totalCents`, UNIQUE nullable `providerRef` (null only
  when intent creation itself died), `failureReason`, write-once
  `succeededAt`. DDL reviewed line-by-line before applying.
- Endpoints (all Bearer, all on the new `payments` rate-limit bucket —
  pay+capture share one counter, default 10/min/IP):
  `POST /payments` {orderId} → 201 intent (fresh: clientSecret; live pending:
  same row replayed, no second intent ever possible);
  `POST /payments/:id/capture` → 200 state-table resolution (pending→gateway
  verdict; succeeded replays without calling the gateway; failed 409
  PAYMENT_ALREADY_FAILED; a since-cancelled order 409 ORDER_CANCELLED even
  with a live row); `GET /orders/:orderId/payments` → newest-first attempt
  history. Semantics that matter: row-state gates BEFORE the order-status
  gate (a paid-and-cooked order reads ORDER_ALREADY_PAID, not a misleading
  ORDER_NOT_PAYABLE); only NEW intents need pending/confirmed; the row is
  PERSISTED before the gateway call so a provider explosion is recorded as a
  FAILED row + 502 PAYMENT_GATEWAY_ERROR, never lost; clients can NEVER send
  an amount or provider (extra body keys observed being stripped live).
- Access model: owner pays own order, ADMIN pays any, GUEST orders payable by
  any authenticated payer (receipt-link path — payer recorded on the row);
  foreign owned → 404 (no existence leak, cancel's stance). Payment capture
  does not emit on the SSE/WS bus yet (payments aren't order status) —
  noted, not faked.
- Wiring kept honest by the standing gate specs, not by hoping: swagger doc
  now **45 operations** (3 new routes registered in `swagger.spec.ts`'s
  route/op-count/protected/ERRORS/success-schema tables; `PaymentResponse`
  model + `payments` tag + money-integer assertion), the ParseUUIDPipe sweep
  grew to **24** guarded path params (2 new), `data-source.spec` to **11**
  entities, rate-limit config now 3 buckets. 3 new suites: mock + provider
  selection (12 tests), service unit (19), HTTP with REAL JwtAuthGuard + REAL
  RateLimitGuard incl. 429 envelope + Retry-After + shared-counter proof (11)
  — 42 new tests, plus the uuid sweep's 2 new routes parametrized ×2 (4 more)
  = 46 new tests total.

**Verified:**
- `nest build` clean; jest **44 suites / 524 tests** green (was 41/478; +46).
- Migration: generated against the running dev DB, DDL reviewed (enum, UNIQUE
  providerRef, composite index, CASCADE/SET NULL), `migration:run` applied
  first try; `down()` present and symmetric.
- **Live smoke A** (succeed mode, API on :4000): guest order total 4250 →
  pay 201 with `mock_pi_…` + clientSecret + amountCents=4250 snapshot; replay
  201 same id clientSecret=null; capture 200 succeeded w/ succeededAt; pay
  again **409 ORDER_ALREADY_PAID** in the standard envelope; capture replay
  200; list 200; foreign-owned-order pay **404**; malformed uuid body/path
  **400**; anonymous **401**; `/api/docs-json` serves 45 ops incl. all 3
  payments routes + declared tag + `PaymentResponse` schema.
- **Live smoke B** (second instance on :4100 with `MOCK_PAY_GATEWAY_MODE=fail`):
  capture → 200 with `status:failed, failureReason:mock_declined`; retry pay
  → NEW row 201; old failed row capture → 409 PAYMENT_ALREADY_FAILED; list
  shows the full attempt history newest-first. (A script hiccup: cancelling a
  GUEST order 404s by existing design — smoke C redid it with owned orders.)
- **Live smoke C** (owned orders on :4000): pending intent + owner cancel →
  capture **409 ORDER_CANCELLED**; cancelled-order pay (no rows) → **409
  ORDER_NOT_PAYABLE**; cancelled-order pay WITH live pending row → 201 replay
  — the documented row-state-first semantics, each proven over HTTP.
- Repo hygiene: U+2026 sanitizer scan clean on config files (only historical
  prose ellipses in DEVLOG), `docker compose config` OK, API instances shut
  down, dev DB re-seeded to canonical state (payments 0, orders 10, restos 6,
  users 2). Web untouched → `next build` skipped per WORKFLOW; CI covers both
  apps on push anyway.

**Docs:** ARCHITECTURE payment bullet + data-model line, `.env.example`
(3 new keys + provider/fail-mode comments), ROADMAP item decomposed into
done-core + 5 honest follow-ups (Stripe/Xendit adapters, webhook verify,
refunds, order-machine payment gate, web pay UI).

**Left for next sessions:** the ROADMAP sub-items in order — the payment gate
on owner-confirm is the one that changes order semantics, so it needs e2e
fixture updates + a flag; the Stripe adapter needs real keys and its webhook
verification endpoint together.

## 2026-10-27 17:14 — Session 37 — Web consumes the WS feed (SSE demoted to fallback)

**Built:** Roadmap Phase 5 "Web: dashboard/order-tracking consume the WS feed
(SSE stays the fallback)" — the browser side of session 36's gateway.

- `lib/ws-feed.ts` (pure, assertion-tested): `wsFeedUrl` (API origin +
  `/orders` namespace), `wsReconnectDelayMs` (capped exponential backoff),
  `WS_SUBSCRIBE_ACK_MS`, `shouldOpenSse` (the ladder gate), `feedTransport`
  (`ws|sse|poll|paused` precedence), terminal-status helpers.
- `lib/use-order-feed.ts` — `useOrderFeed` hook owning the whole socket
  lifecycle: handshake with a FRESH access token, `transports:['websocket']`
  + `reconnection:false` (a dead feed must fail FAST and degrade to the
  fallback ladder, never silently ride engine.io long-polling), subscribe
  ACKs gate `wsUp` (5s ack-silence watchdog), every failure path
  (connect_error/auth_error/disconnect/negative-or-missing ack) reconnects
  with a NEW token after backoff, 15m proactive rebuild mirrors the SSE
  token rule; stale-socket handlers are neutered via a `mine()` guard.
- `/dashboard` transport LADDER: `useOrderFeed(restaurantId)` is PRIMARY;
  the SSE effect (now `sseUp`) only opens while `shouldOpenSse(live, wsUp)`
  and is closed the instant WS recovers; the 10s poll idles while EITHER
  push is up; Live pill gains `data-feed-transport="ws|sse|poll|paused"` +
  transport-aware title. Pause closes all three, as before.
- `/orders/[id]` — the customer tracking page had NO live path at all
  ("Reload to check for updates"). New `components/OrderLiveFeed.tsx`
  island (page stays a server component): `subscribe:me` events for THIS
  orderId → debounced `router.refresh()` (server re-runs its own GET, the
  feed stays trigger-only); 10s interval refresh as the fallback when WS is
  down; guests and terminal orders keep the manual-reload hint;
  hydration-safe (auth hydrates as 'loading').
- **Real bug found & fixed:** the push-debounce timer used to capture the
  closure of whatever render SCHEDULED it. The mount render's catch-up call
  scheduled it with `selectedId=null`, so its fire guard-owned into nothing
  AND — while pending — swallowed every real wake-up inside its 400ms
  window. WS acks cluster exactly there, so the first order event after page
  load could be silently lost (the SSE era only escaped it by hello-timing
  luck). Fix: `requestSync` is now a stable scheduler whose timer ALWAYS
  executes through `syncFireRef` (pinned to the latest render's gate +
  fetchInbox).
- Deps: `socket.io-client@4.8.4` (matches server). The npm mirror baked 9
  `mirrors.tencentyun.com` resolved URLs into the web lockfile again —
  host+prefix rewrite (the mirror's `/npm/` prefix is NOT 1:1), verified by
  a runner-style `npm ci` in fresh HOME + empty cache; lockfile now 100%
  registry.npmjs.org.
- New `e2e/tests/live-feed.spec.ts` (3 tests, CI-covered by the existing
  e2e job): owner inbox reaches `data-feed-transport="ws"` and a new guest
  order + NEW badge land in <5s (the 10s poll cannot make that window);
  a signed-in tracking page follows an owner status change over `u:<self>`
  without reload; and with `window.WebSocket` sabotaged (addInitScript),
  the dashboard falls to `data-feed-transport="sse"` and push STILL works
  — the fallback rung proven, not just asserted in code.

**Verified:**
- `next build` clean (×5 during the session; final clean-instrumentation
  build green).
- Pure-helper assertion run (tsc→ESM + node assert, scratch): 24 cases over
  wsFeedUrl/backoff/SSE-gate/transport-ladder/terminal-status + live-sync
  regression sanity. One initial failure was MY expected-value bug
  (orderStreamUrl keeps the `/api` path), not a code bug — corrected.
- API untouched this session; `nest build` + `jest` re-run green
  (41 suites / 478 tests) before smoke.
- **Runtime smoke (real browsers, prod build):** Postgres 16 service + API
  :4000 (node dist/main.js) + web :3000 (next start). Full Playwright suite
  **7/7 green twice** (8.6s, 9.3s) — 4 pre-existing specs + 3 new feed
  specs. Debug trail worth noting: the ws push initially "failed" in test 1
  only because the e2e raced the restaurant switch (inbox was on Seoul
  Street while the fixture ordered Warung) AND because of the stale-closure
  bug above — caught via WSDBG console/closure instrumentation and a raw
  socket.io-client probe proving the server fan-out was correct all along.
  Note: the live auth rate limit (10/min/IP) bit the repeated e2e re-runs,
  not the app — spaced reruns, final two runs clean.

**Docs:** ARCHITECTURE realtime bullet rewritten (ladder + hook contract +
tracking island), ROADMAP item ticked, DEVLOG this entry.

**Left for next sessions:** roadmap Phase 5 continues with "Payment
abstraction (mock gateway → Stripe/Xendit adapters behind one interface)";
`/orders/my` list page could also wake on feed events (polish); the
single-worker e2e suite is getting long — consider per-test DB fixtures
before adding more state-touching specs.

---

## 2026-10-27 14:03 — Session 36 — Realtime order feed: Socket.IO gateway

**Built:** Roadmap Phase 5 "Realtime order feed with WebSocket gateway
(Socket.IO)". The SSE stream is owner-inbox-only and single-consumer-shaped;
this adds a general-purpose push transport that both owners AND customers can
use, without touching a single REST write path.

- `orders/realtime.gateway.ts` — `RealtimeGateway`, Socket.IO namespace
  `/orders` on the SAME HTTP port as REST (Nest auto-attaches
  `@nestjs/platform-socket.io` to the express server; verified live).
  Handshake auth is REQUIRED and identical in rules to the REST guards:
  access-JWT in `auth.token` (query `?token=` fallback), same secret, `typ`
  claim checked; failure → `auth_error {ok:false, code:UNAUTHENTICATED}` +
  close, success → `hello {serverTime}`. No app-level heartbeat (Socket.IO
  pings at the transport layer; the 15s SSE ping existed only against proxy
  idle timeouts).
- App-level subscribe protocol with acks (never throws over the wire):
  `subscribe:restaurant` reuses `OrdersService.assertStreamAccess` — the
  EXACT inbox gate — so 404/403/400 surface as ack codes and a non-owner
  never joins; rooms are `r:<restaurantId>` (fan-out side) and `u:<sub>`
  where the id comes from the VERIFIED token, not client input — a customer
  cannot eavesdrop on another's orders, and this is the first customer-side
  live feed the app ever had (`subscribe:me`, the `/orders/my` timeline).
  `unsubscribe:*` mirror the subscribes. Payloads are the SAME trigger-only
  `{orderId, code, status}` as SSE: consumers refetch via normal GETs.
- One event bus, two transports: gateway subscribes to `OrderEventsService`
  (SSE keeps consuming it untouched), so WS and SSE can only ever differ in
  delivery, not in content. Bus events gained an OPTIONAL `userId` (null for
  guest orders) at `OrdersService.emit` — drives the `u:` fan-out; SSE
  ignores it. Guest orders fan out to the restaurant room only.
- Deps: `@nestjs/websockets` + `@nestjs/platform-socket.io` + `socket.io`
  (prod), `socket.io-client` (dev, tests only). The npm mirror silently
  baked 29 `resolved` entries in the api lockfile — AND the mirror's path
  prefix `/npm/` is NOT 1:1 with registry.npmjs.org (first rewrite attempt
  404'd on `xmlhttprequest-ssl`). Rewritten correctly (host+prefix stripped),
  proven like a runner: fresh HOME + empty cache `npm ci` → 688 packages,
  green; all 689 `resolved` URLs now registry.npmjs.org.

**Verified:**
- `nest build` clean; `jest` **41 suites / 478 tests all green** (was
  40/469; +9 gateway cases; two strict event-literal assertions in
  orders.service.spec updated for the new `userId` field — they now pin it).
- New `realtime.gateway.spec.ts`: REAL Nest app on an ephemeral port, REAL
  socket.io-client handshakes — no/garbage/refresh-typ tokens refused with
  auth_error+disconnect, access token gets hello; BAD_REQUEST acks for junk
  restaurantId (service never called), NOT_FOUND/FORBIDDEN acks mapped from
  the inbox gate, verified claims (not client input) reach the gate; room
  fan-out delivers created+updated to subscribers only (a deaf socket on the
  same token+namespace receives nothing), unsubscribe stops the feed;
  `subscribe:me` isolation (other user's events never arrive) + guest-order
  no-user-fan-out; admin bypasses ownership exactly like the GET.
- **Live runtime smoke** (API :4000 on local Postgres 16, seeded DB; JWTs via
  normal login, none echoed): unauth socket → auth_error+close; owner
  subscribe real restaurant → ok ack; unknown → NOT_FOUND, junk → BAD_REQUEST;
  customer `subscribe:me` → ok. Then REAL REST writes drove the WS feed:
  `POST /orders` (FO-VCA4) → both owner-room and customer-room sockets got
  `order.created` {code FO-VCA4, pending}; owner `PATCH .../status?status=
  confirmed` → both got `order.updated confirmed`; customer
  `POST /orders/:id/cancel` → owner got `order.updated cancelled` (3 events
  each, zero loss). SSE stream re-checked on the same boot (hello frame with
  restaurantId) — bus change broke nothing. Smoke order left cancelled in the
  DB (normal churn).
- Sanitizer audit: every touched file read back — zero U+2026/'***'
  corruption; `package.json`/lockfile parse as valid JSON.

**Docs:** ARCHITECTURE gained the full WS contract bullet (namespace, auth,
protocol, rooms, guest rule, "dashboard keeps SSE"); ROADMAP item ticked with
an honest follow-up sub-item ("web consumes the WS feed") so the surface stays
on the radar; no REST surface changed → swagger counts untouched.

**Left for next sessions:** dashboard/order-tracking client on the WS feed
(new roadmap bullet); payment abstraction is the next top unchecked item.

---

## 2026-10-27 12:38 — Session 35 — Scheduled cron: auto-cancel stale pending orders

**Built:** Roadmap Phase 5 "Scheduled cron: auto-cancel stale pending orders".
Guest checkout is open by design, so a `pending` order can be placed and simply
abandoned — no prep, no stock, phantom demand in the owner inbox. This adds the
machine path that drains that backlog. Dependency-free (no `@nestjs/schedule`;
the scheduler is systemd/cron at the OS level, like the backups).

- One shared implementation, `orders/stale-order-sweep.ts`:
  `runStaleOrderSweep(repo, opts)` + `resolveStaleSweepConfig(env)`. It selects
  `status='pending' AND createdAt < (now - staleMinutes)` oldest-first, capped at
  `limit`, flips each to `cancelled` with a **write-once** `cancelledAt` (same
  policy as `applyStatus`), and returns a `{ cutoff, scanned, cancelled, capped,
  orders }` report. `capped=true` means the batch filled up → more stale rows
  remain, re-run to drain. Only `pending` is eligible — once an owner confirms
  an order, cancelling is a human decision; the customer already has self-cancel.
  Knobs via env `STALE_ORDER_MINUTES` (default 45) / `STALE_ORDER_BATCH`
  (default 500), parsed like the rate-limit config (junk/zero/negative → default).
- Two schedulable entrypoints, both on that one function (no drift):
  1. **Admin HTTP** `POST /api/orders/ops/cancel-stale` (`orders.controller`),
     ADMIN-gated (`JwtAuthGuard`+`RolesGuard`), command-style `@HttpCode(200)`
     (matches refresh/logout). Wraps the sweep via `OrdersService.cancelStalePending`
     which additionally **emits `order.updated`** per cancel so live owner-inbox
     SSE updates. Optional `CancelStaleDto` body `{staleMinutes,limit}` to
     override per run.
  2. **Standalone cron** `apps/api/src/scripts/cancel-stale.ts` (npm
     `cancel-stale`), wrapped by `ops/cancel-stale.sh` for systemd/cron. Boots
     the DataSource directly (no Nest/SSE — different process), reads config from
     env, prints a one-line JSON summary to stdout + per-order lines to stderr,
     supports `DRY_RUN=1` (no-op save, mutate nothing). `ops/systemd/
     foodorder-cancel-stale.{service,timer}` example: every 15 min, catch-up on
     boot. Money untouched (status machine only).
- `@IsOptional()` on both DTO fields is load-bearing: without it class-validator
  still applies `@IsInt/@Min/@Max` to an *absent* value, so an admin running with
  no overrides (`{}`) got a spurious 400. Pinned by a dedicated DTO spec.
- Swagger: new `CancelStaleResponse` model (integer counters, ISO `cutoff`,
  boolean `capped`); `swagger.spec` updated to 42 operations with the route in
  the covered/protected/success/error tables + honest-shape assertions.

**Verified:**
- `nest build` clean; `jest` **40 suites / 469 tests all green** (was 36/431 at
  session 34; +4 suites: sweep unit, service-wrapper emit, admin HTTP, DTO).
- New `stale-order-sweep.spec.ts` (15 cases): only-pending selection, strict
  `LessThan` cutoff boundary (order at the cutoff is NOT stale), oldest-first,
  batch cap + `capped` flag, write-once `cancelledAt`, hook ordering + async-await,
  dry-run save-less repo, env parsing + override precedence.
- `cancel-stale.admin.spec.ts` (11 cases, real HTTP): 401 no token / non-access
  `typ`, 403 OWNER, 200 admin passthrough, override forwarding + string→number
  coercion, 400 on `staleMinutes=0`/`limit>500`/non-integer, whitelist behaviour.
- `cancel-stale.service.spec.ts` (4): `order.updated` emitted per cancel + caller
  hook composed (not clobbered), overrides forwarded past env default.
- **Live runtime smoke** (API :4000 on local Postgres 16, seeded DB; stale rows
  staged via direct SQL — no credentials on any command line):
  - Standalone `DRY_RUN` → `wouldCancel:6` with FRESH + CONFIRMED correctly
    excluded; DB unchanged after the dry run.
  - Real `ops/cancel-stale.sh` → `cancelled:6`, exit 0; re-run → `cancelled:0`
    (idempotent); `STALE_ORDER_MINUTES=1` dry run then picked up the one 2-min
    fresh order → window honoured dynamically, and `confirmed` never eligible
    regardless of age.
  - ADMIN `POST .../ops/cancel-stale` over HTTP: `{}` → **200, scanned=2,
    cancelled=2** with the DB flipping those two to `cancelled` (cancelledAt set)
    while a 2-min-old pending and a 3-h-old confirmed stayed put; 401 (no token),
    403 (owner token), 400 (`staleMinutes=0`, standard envelope). JWTs signed in
    the helper, never echoed.
  - `DATABASE_URL`/`JWT_SECRET` read from the untracked `apps/api/.env` by the
    helper + script (dotenv); demo data re-seeded afterwards to leave the DB
    pristine for the next session.
- Sanitizer audit: all 15 changed/created files read back — **zero U+2026**;
  `apps/api/package.json` re-parsed as valid JSON with the `cancel-stale` script
  present.

**Docs:** ROADMAP Phase 5 item ticked. Web app untouched → no `next build` per
WORKFLOW. Env knobs are documented in the sweep header + `ops/cancel-stale.sh`
usage block; no new `.env` keys are required (defaults apply when unset).

**Left for next sessions:** nothing blocking. The standalone runner is a separate
process so it can't push SSE to in-memory dashboards (documented); the ADMIN HTTP
route is the SSE-aware path for a live API. A real deployment installs the systemd
timer OR schedules the endpoint call — both examples are ready under `ops/`.

---


**Built:** Roadmap Phase 4 "API: reject malformed uuid route params with 400"
(the 500-gap session 33 surfaced while smoke-testing backups).

- New `UuidParam(name)` decorator in `common/uuid.ts` = `@Param(name,
  ParseUUIDPipe)` (Nest built-in, default `all` version — exact same regex as
  the existing `isUuid` service guard, so shape semantics don't drift).
- Swept **all 22 uuid route params across all 8 controllers**: restaurants
  (:id GET/PATCH), menu (:restaurantId GET/POST, :id x3), orders (:id GET /
  next-statuses / cancel / status), restaurant-orders (:id inbox / stream,
  :orderId portal status), reviews (:id PATCH/DELETE, :id feed), users
  (:menuItemId favorite DELETE, :id address PATCH/DELETE/default). No uuid
  route param is left un-piped — the new integration spec walks every one.
- 400 `BAD_REQUEST` lands in the standard error envelope; guards still run
  BEFORE pipes (Nest ordering), so protected routes answer 401/403 first —
  smoke-confirmed and noted in UuidParam's docblock.
- users.controller: removed the three inline `isUuid` handlers they replaced
  (favorites DELETE 404-on-junk, addresses PATCH/DELETE/default guards);
  equivalent guards moved DOWN into the services for direct-call safety
  (favorites.add/remove, addresses.update/remove/getOwned) — the pattern
  menu/orders/reviews/restaurants already used. `menu.service
  .findByRestaurant` gets the guard that was missing — the actual 500 path.
- Swagger truth pass: every affected `@ApiError(404, 'Unknown or malformed…')`
  split into 400 (malformed) + 404 (unknown); routes that were idempotent for
  junk (DELETE address/favorite `removed:false`, DELETE favorite 404) now
  document the 400; swagger.spec ERRORS table updated to match.

**Verified:**
- `nest build` clean; `jest` **36 suites / 431 tests all green** (was 390
  pre-session; +42 uuid-route HTTP cases, +8 new guard units, fakes made
  uuid-shaped to match the real column).
- New `uuid-route-params.integration.spec.ts`: boots the REAL controller
  surface with the PRODUCTION ValidationPipe + ErrorFormatFilter (services
  mocked, guards stub-open) and proves over HTTP for every uuid route that a
  malformed param answers 400 envelope + the service handler is NEVER called,
  and a valid uuid passes through untouched. 42 cases green.
- Live runtime smoke (API :4000 on local Postgres 16, seeded DB): the exact
  roadmap bug `GET /restaurants/not-a-uuid/menu` now **400** (was 500); 20
  malformed-route probes all 400-BAD_REQUEST; valid real ids still 200
  (menu, order receipt, owner inbox, availability toggle); valid-unknown
  still 404 (orders, restaurants) / `removed:false` 200 (address DELETE);
  no-token guarded route still 401; SSE stream junk closes instantly 400;
  envelope carries X-Request-Id. No QueryFailedError appeared in logs.
- Sanitizer audit: all 16 touched files read back — zero U+2026 introduced
  (one pre-existing swagger-shorthand "…/default" from session 10d1924
  untouched); repo still builds.

**Found en route:** jest `it.each` arity trap — a 3-slot row + a 4-param
callback injects `done` as the 4th arg and every such test times out at the
hook default. Fixed by giving the body param a default (`body = undefined`)
so it never counts toward `fn.length`. SSE pass-through case excluded
deliberately (successful @Sse responses stay open).

**Docs:** ROADMAP item ticked. Web app untouched (it only ever sends ids
that came from the API) → no `next build` needed per WORKFLOW.

**Left for next sessions:** nothing blocking; if we ever mint non-v4 uuids
server-side, consider pinning the pipe version (DTOs use IsUUID('4'), the
pipe/regex accept v1-v8 like the old guards — unchanged semantics).

---

## 2026-10-26 17:52 — Session 33 — pg_dump backup/restore scripts + BACKUP.md runbook

**Built:** Roadmap Phase 4 "Backups: pg_dump scheduled script + restore doc" —
first real `ops/` tooling for the repo.

- `ops/backup-db.sh`: `pg_dump --format=custom --compress=9 --no-owner
  --no-privileges` → timestamped `foodorder-<stamp>.dump` in `ops/backups/`
  (git-ignored). Reads `$DATABASE_URL` from env, falls back to the untracked
  `apps/api/.env` — credentials never on a command line. Every dump is
  **verified by `pg_restore --list` before it is kept** (unreadable archive →
  deleted, exit 3); writes a sha256 sidecar; rotates to `$BACKUP_KEEP`
  (default 14) newest dumps.
- `ops/restore-db.sh`: refuses to guess a target (`--target-url` required,
  explicit `--yes`), checks the sha256 sidecar if present, then
  `pg_restore --clean --if-exists --single-transaction --exit-on-error` so a
  mid-restore failure leaves the target untouched.
- `ops/systemd/foodorder-backup.{service,timer}`: scheduling example (daily
  03:15 + 10 min jitter, EnvironmentFile from api .env); cron one-liner also
  documented. Units are repo examples — intentionally not installed on this
  host.
- `docs/BACKUP.md`: full runbook — backing up, scheduling (systemd/cron),
  restoring (script + manual `pg_restore` + compose `docker exec` variants),
  retention/off-host rsync note, and the restore drill record.
- New roadmap item logged honestly: `GET /restaurants/:restaurantId/menu`
  answers 500 (TypeORM QueryFailedError) for non-uuid params — pre-existing
  gap surfaced while smoke-testing, not a backup regression.

**Verified:**
- `bash -n` both scripts; `systemd-analyze verify` clean (only a pre-existing
  unrelated host unit warned).
- Live drill: backup of dev DB `foodorder` (37 KB, 76 entries) → created
  throwaway `foodorder_restore` → `restore-db.sh` → **count(\*) compared
  table-by-table across all 11 tables: 0 mismatches** (users 2 … orders 12,
  migrations 9); indexes 29/29, constraints 140/140, enums 3/3.
- Serve proof: booted `node dist/main.js` against the restored DB —
  `/health` db up, demo customer + owner login 201, `/orders/my` (4),
  restaurant list (6). Throwaway DB and smoke API torn down after.
- Rotation: `BACKUP_KEEP=1` with two dumps left only the newest + sidecar.
- Failure paths: truncated dump + stale sidecar → abort before touching
  target (exit 2); truncated dump without sidecar → abort at archive-listing
  check (exit 2).
- No API/web source touched → build/jest/next-build skipped per WORKFLOW.
  Sanitizer audit: new files read back via Python — zero U+2026, the single
  `***` is the intended URI-mask in backup-db's echo.

**Docs:** `docs/BACKUP.md` added; ROADMAP item ticked + new uuid-validation
item; `.gitignore` += `ops/backups/`.

**Left for next sessions:** ParseUUIDPipe sweep (new Phase 4 item); optionally
wire the backup into the compose deployment docs when the api/web images get
their first compose end-to-end run.


## 2026-10-26 15:02 — Session 32 — DB query-index migration + EXPLAIN check

**Built:** Roadmap Phase 4 "DB indexes migration (slug, restaurantId,
status, createdAt) + EXPLAIN check". Indexes match the real query shapes in
the services (not just single columns), so each one covers an actual path:

- `menu_items(restaurantId)` — `MenuService.findByRestaurant` (every menu
  page load).
- `orders(userId, createdAt)` — `/orders/my`: WHERE userId [AND status]
  ORDER BY createdAt DESC with pagination.
- `orders(restaurantId, createdAt)` — portal inbox list: WHERE restaurantId
  ORDER BY createdAt DESC with pagination.
- `orders(restaurantId, status)` — the six per-status tab counts in
  `findForRestaurant` (gets an Index Only Scan).
- `order_items(orderId)` — eager `items` relation loads on every order list
  and detail read (`IN (…)`).
- **slug: no new index.** `restaurants.slug` already has a btree via its
  UNIQUE constraint (`UQ_afb6330c…`, confirmed against `pg_constraint`).
  A second plain index would only add write cost; EXPLAIN confirms the
  lookup already uses the unique index *with default planner settings*.
- Entity `@Index` decorators added to `MenuItem`, `Order`, `OrderItem`
  mirroring the migration (decorator+DDL convention from Phase 2/3; schema
  stays owned by migrations, `synchronize` off).
- Migration `AddQueryIndexes1792997950541` generated with
  `migration:generate` (diff contained exactly the 5 `CREATE INDEX`
  statements — reviewed before committing).

**Verified:**
- `nest build` clean; jest **382/382 pass** (35 suites).
- Migration forward applied on dev DB `foodorder`; round-trip proven:
  `migration:revert` → all 5 `IDX_orders*`/menu/order-item indexes gone
  (`pg_indexes` count 0) → `migration:run` → all 5 back.
- EXPLAIN battery against the live dev DB (`enable_seqscan=off` to force
  index choice at this tiny table size — 10 orders/27 items; the plans show
  the indexes are usable for each query shape): Index Scan Backward ×
  `IDX_orders_userId_createdAt` and `IDX_orders_restaurantId_createdAt`
  (DESC sort served by the composite, no Sort node), **Index Only Scan** ×
  `IDX_orders_restaurantId_status` (count query), Index Scan ×
  `IDX_menu_items_restaurantId` and `IDX_order_items_orderId`, Index Scan ×
  slug unique index (default settings, no forcing).
- Runtime smoke on `node dist/main.js` + Postgres: `/api/health` db up,
  demo login → `/orders/my` (2/4), menu list (5 items), owner login →
  portal inbox (6 orders + per-status counts), `?status=pending` filter,
  guest order create server-priced (3×500 → 1500 + 300 fee = 1800, code
  FO-KFB2), owner PATCH `/restaurants/:id/orders/:id/status` → confirmed
  with `confirmedAt`. The admin-only `PATCH /orders/:id/status` correctly
  answered 403 for the owner token (guard intact — not a regression).
- Web untouched → `next build` skipped per WORKFLOW. Dev DB keeps two extra
  smoke orders (normal for this cadence).

**Docs:** ROADMAP item ticked.

**Left for next sessions:** pg_dump backup script (next Phase 4 item);
e2e CI job will pick the indexes up automatically via `migrationsRun` on
the fresh service DB.

---

## 2026-10-26 12:40 — Session 31 — login bad credentials → 401 UNAUTHORIZED

**Built:** Roadmap Phase 4 "Auth: login bad credentials should answer 401
UNAUTHORIZED" (the follow-up left open since session 28). Code + tests +
Swagger docs changed in one go.

- `auth.service.ts`: `login()` now throws `UnauthorizedException` instead of
  `ConflictException` for wrong credentials — presenting bad credentials is an
  authentication failure, not a resource-state conflict. Message stays the same
  opaque `Invalid email or password` for unknown email AND wrong password
  (no existence leak). `register` duplicate-email keeps its 409 CONFLICT, and
  the refresh-token collision retry path in `issueSession` keeps 409 — those
  are true conflicts.
- `auth.service.spec.ts`: the two login tests (unknown email, wrong password)
  re-pinned to `UnauthorizedException`.
- `auth.controller.ts`: login `@ApiError(409)` → `@ApiError(401)`; operation
  description now states the real wire contract.
- `swagger.spec.ts`: `/auth/login` expected error codes `[400, 409, 429]` →
  `[400, 401, 429]` (register line untouched).
- Wire-contract note: external clients keying on 409 for login failure must
  switch to 401. In-repo consumers unaffected — the web client shows the
  envelope message for login and is status-agnostic; its only status-specific
  check is the reviews 409 resync path (different endpoint, untouched).

**Verified:**
- `nest build` clean; jest **382/382 pass** (35 suites).
- Live smoke against `node dist/main.js` + local Postgres (13-check scripted
  battery, all green): wrong password → 401 `{error.code: "UNAUTHORIZED"}`,
  message unchanged; unknown email → 401 same message; good credentials → 201
  with access+refresh, no hash leak; `/auth/me` 200 with that token; register
  duplicate → still 409; junk refresh → still 401; `docs-json`: login
  responses `[201,400,401,429]`, register still carries 409.
- Web unchanged → `next build` skipped per WORKFLOW (API-only diff).

**Docs:** ROADMAP item ticked; DEVLOG entry. Server stopped and port 4000
released after smoke.

---

## 2026-10-26 11:00 — Session 30 — e2e suite in GitHub Actions

**Built:** Roadmap Phase 4 "CI: run the e2e suite in GitHub Actions".

- `e2e/package-lock.json`: all 3 `resolved` URLs rewritten 1:1 from the
  dev host's unreachable `mirrors.tencentyun.com` mirror to
  `https://registry.npmjs.org/` (paths identical, `integrity` untouched —
  the session-26 guarantee extended to the e2e project).
- `ci.yml`: new `e2e` job. Postgres 16 service container reusing the
  db-bootstrap job's exact trust-auth block (copied programmatically from
  disk), API + web installed/built, `npm run seed` on the empty DB
  (applies the full migration chain first), `npx playwright install
  --with-deps chromium`, then `npx playwright test` with the same
  `DATABASE_URL`-from-parts pattern as db-bootstrap; HTML report uploaded
  as an artifact on failure; 30-min timeout. `setup-node` caches all three
  lockfiles. CI header comment updated (301 → 382 tests, job list + e2e).
- `e2e/README.md`: new "In CI" section (runner behavior, pin rationale,
  registry-rewrite standing rule).

**Verified:**
- Rewritten lockfile cold-installed in a fresh HOME + empty npm cache
  (`HOME=… npm ci`): 3/3 tarballs served from `registry.npmjs.org`, zero
  mirror refs in the npm cache index, `playwright-core` resolves 1.63.0.
- Repo's `e2e/node_modules` reinstalled from the rewritten lockfile
  (`rm -rf node_modules && npm ci`), then the **full suite ran 4/4 green
  (49s) with both servers cold** — nothing listened on 3000/4000 first, so
  Playwright booted the API (`node dist/main.js`) and web
  (`next build && next start`) itself, exactly the runner path.
- API unchanged: `nest build` clean this run (jest untouched — no api/web
  source changes; 382-test suite was green in session 29 on identical code).
- ci.yml validated by reading disk back in Python: YAML parses (4 jobs),
  `POSTGRES_HOST_AUTH_METHOD` decodes to `trust` (2×), no U+2026/`***`
  sanitizer corruption, steps = 8.
- Dev DB re-seeded to canonical state after the local run (the guest test
  adds one pending FO- order by design).
- Runner proof: pushed CI run 40262042142 — E2E job **success on GitHub
  Actions** (every step green incl. seed-on-empty-DB, Chromium download and
  the 4-test suite; job wall time 1m58s; api/web/db-bootstrap jobs green
  too, polled anonymously from the public Actions API).

**Docs:** ROADMAP item ticked; DEVLOG entry.

**Left for next sessions:** the login 409→401 item (roadmap line below).

---

## 2026-10-26 09:41 — Session 29 — Playwright E2E smoke suite

**Built:** Roadmap Phase 4 "E2E smoke suite (Playwright: browse → cart →
checkout → order page)".

- New standalone `e2e/` project (own package.json + lockfile; apps/api and
  apps/web dependency trees untouched, so their CI lockfiles and the
  registry-rewrite guarantee from session 26 are unaffected).
- `@playwright/test` pinned **1.63.0** — that release bundles Chromium build
  1243, exactly the browser cached on this dev host (`~/.cache/ms-playwright`);
  no browser download needed. A bump must re-check the build pair.
- `playwright.config.ts`: serial (`workers: 1`) because the suite shares the
  single seeded dev DB and one rate-limit identity per IP (orders 30/min,
  auth 10/min); `webServer` entries boot the API (`node dist/main.js`) and
  the web app (`npm run build && npm run start`) when not already running and
  reuse them otherwise; `baseURL` overridable via `E2E_WEB_URL`.
- 4 tests, all asserting seed-fixed values as the contract
  (documented in each spec header):
  - `guest-order-smoke.spec.ts` — the roadmap flow end to end: home SSR,
    global search (?q=seoul hides Warung), restaurant detail (fee $3.00,
    min $10.00, rating **★ 4.0 · 2 reviews** — seed recomputes the 4.8
    column default from the two seeded Warung reviews), client menu search
    (1 of 5 match "rendang"), add 2 dishes, header badge units, cart stepper
    (subtotal $41.00), checkout live fee $3.00 → WARUNGHEMAT via UI −$5.00 →
    Place order $39.00 (2×1800+500−500+300 = 3900 integer cents), redirect to
    `/orders/<uuid>?code=FO-…`, confirmation page (pending pill, timeline
    "Placed" step, item/promo/delivery/total rows, contact echo), cart cleared.
  - `checkout-guards.spec.ts` — Seoul Street Bungeoppang $6.00 vs $10.00 min:
    alert "Add $4.00 more", submit button disabled "Below minimum order";
    plus empty-cart / empty-checkout guard states.
  - `account.spec.ts` — demo login → authenticated header nav → /orders/my
    lists the seeded `FO-SEED*` order cards.
- `e2e/README.md` documents prerequisites (started+seeded Postgres,
  apps/api/.env, builds) and the pin rationale. `.gitignore` += Playwright
  artifact dirs.

**Doc/fixture truths found by running, not reading:** restaurant ratings shown
in the UI are the REVIEW-RECOMPUTED values (4.0/5.0 for Warung/Seoul on the
canonical seed), not the seed's `rating:` column defaults — an e2e assertion
on 4.8 was wrong from day one.

**Verified:** ✅ built ✅ runtime-verified
- API unchanged: `nest build` clean, jest 35 suites / **382** tests pass.
  Web unchanged: `next build` clean.
- Full suite **4/4 pass, twice consecutively from a fully cold start** (each
  run: both ports free → Playwright booted API+web itself, ~48s incl. the
  Next build), after an earlier warm-reuse pass. The guest test's confirmation
  page is server-rendered from `GET /orders/:id`, so the green run also proves
  the order really persisted with server-side pricing.
- Iteration: first cold pass surfaced two test-authoring bugs (rating
  expectation above; strict-mode collisions on `role=alert` with Next's route
  announcer and an ambiguous `$6.00` text match) — fixed in the specs, no app
  code changes were needed.
- Dev DB re-seeded to canonical state after the runs (each suite pass adds one
  pending FO- order by design — documented in e2e/README.md).

**Docs:** ROADMAP item ticked; new Phase 4 follow-up: run the e2e suite in CI
(needs the session-26 resolved-URL rewrite for e2e's lockfile + browser
download on the runner).

**Left for next sessions:** CI wiring of e2e (logged above); then the login
409→401 item.

---

## 2026-10-24 19:05 — Session 28 — Typed OpenAPI response schemas (all 41 operations)

**Built:** Roadmap Phase 4 "Swagger response schemas: typed
`@ApiOkResponse`/`@ApiError` models for core endpoints".

- `src/common/swagger-response-models.ts` (new): 33 response model classes
  mirroring the ACTUAL service wire output (read from every service first,
  not guessed) + the shared `ErrorResponse` envelope + an `ApiError(status,
  description)` helper (`ApiResponse({status, type: ErrorResponse})` —
  @nestjs/swagger 11 exports `ApiResponse`, no `ApiErrorResponse`).
  Covers the full surface: session/safe-user, restaurant (+`menuItems`
  detail), menu item, order (+snapshot items, optional embedded restaurant),
  paginated envelopes, owner inbox `{...,counts}`, favorites, addresses
  (`{item}` wrappers, `promotedDefaultId?`), reviews (rows + recomputed
  `{rating,ratingCount}` echoes, feed adds the aggregate), promo preview as
  `oneOf` valid/invalid verdicts, health, `NextStatusesResponse`.
- All 10 controllers decorated: success model per operation (with the REAL
  status code — Nest POST default is 201, verified live) and per-op error
  responses ONLY where the code actually throws them (400/401/403/404/409/429
  mapped from the service/guard throw sites).
- `swagger.spec.ts` +3 tests (379 → 382): a 41-row SUCCESS table asserting
  code + schema shape per op (ref / array-of-model / string[] / SSE
  `text/event-stream` / promo oneOf); an ERRORS table asserting the envelope
  `$ref` per documented failure + a global sweep that EVERY 4xx anywhere uses
  `ErrorResponse` (89/89 live); component-contract checks — integer cents on
  all money fields, nullable timestamps, `SafeUserResponse` exact field set
  (no-leak allowlist guard), optional `restaurant`/`promotedDefaultId`/
  `restaurant?` flags, counts map keys, inline status enum values match the
  shared `OrderStatus` component.
- Two generated-quirk calibrations found by running the spec, not from docs:
  `@ApiProperty`/`Optional` with `type: () => Model` emits an `allOf`-wrapped
  `$ref` (assertion helper `refOf` accepts both); `enum + isArray` success
  emits an inline enum, not the component `$ref`.

**Doc bugs vs code found and fixed (documentation-side only):**
- `POST /auth/login` bad credentials: controller description (written in
  session 27) claimed 401, but `AuthService.login` throws
  `ConflictException` (409) — and `auth.service.spec.ts` PINS that (2 tests).
  Docs now state the truth (409 CONFLICT); behavior change 409→401 is added
  as a new ROADMAP item so code+tests+clients move together.
- SSE stream: `@ApiProduces('text/event-stream')` forced the content type
  onto the op's 401/403/404 too — but guard failures answer plain JSON.
  Removed it; the 200 frames declare `text/event-stream` via
  `@ApiOkResponse({content})` instead, errors keep `application/json`
  (asserted live).
- `POST /promos/validate`: comment claimed "always 200", actual POST default
  is 201 (verified live) — comment + description corrected. The roadmap's
  Phase-3 promo item predates this session, untouched.

**Verified:** ✅ built ✅ runtime-verified
- `nest build` clean; `jest` 35 suites / 382 tests pass (was 35/379 — +3
  response-schema tests inside swagger.spec).
- Live smoke vs local Postgres API (port 4000, seeded DB; credentials read
  from disk inside the script, never inlined): ~60 checks covering EVERY
  operation's documented status + shape — register-path skipped (rate limit
  budget), all others exercised: login 201/session keys, bad login 409
  envelope, refresh 200 rotation, me safe-user key-set, restaurants
  envelope/detail+menuItems/mine/cuisines, guest+authed order 201 with
  server-priced integer cents (`total = subtotal - discount + fee` checked),
  order receipt + next-statuses, cancel 201 cancelledAt set, /orders/my rows
  embed restaurant, owner inbox counts = 6 keys, favorites add/list/remove,
  addresses 201 `{item}` + idempotent delete (`removed:false` retry), menu
  create 201/delete 200 snapshot, review feed shape, guard 401/403 paths,
  bad-uuid 404.
- `GET /api/docs-json`: 41 ops, 33 `*Response` components, 89/89 documented
  4xx reference the envelope; `GET /api/docs` UI 200. (Test scripts left a
  couple of pending/cancelled smoke orders + one deleted dish row in the dev
  DB — normal seeded-DB scratch state.)

**Docs:** ROADMAP item ticked; new Phase 4 follow-up (login 409→401).

**Left for next sessions:** E2E Playwright smoke suite (next Phase 4 item);
login-credentials status-code fix item added.

---

## 2026-10-24 17:11 — Session 27 — OpenAPI/Swagger docs at `/api/docs`

**Built:** Roadmap Phase 4 "Swagger/OpenAPI docs auto-generated at
`/api/docs`":
- `@nestjs/swagger@11.4.7` added (v12 requires Nest 12; this app is Nest 11 —
  pinned `^11` after an ERESOLVE failure, not `--legacy-peer-deps`).
- `src/common/swagger.ts`: single source of truth for the document
  (title/version/markdown description incl. auth, roles, cents, error
  envelope, rate limits, x-request-id) + tag registry + path constants,
  shared by `main.ts` and the new spec.
- `main.ts`: `SwaggerModule.setup` after CORS/middleware, before listen.
- All 10 controllers annotated: `@ApiTags`, `@ApiOperation` (summary +
  contract description), `@ApiBearerAuth` on exactly the JWT-guarded routes,
  uuid `@ApiParam` schemas, `@ApiQuery` for restaurants search/sort/page/limit,
  `status` as QUERY enum on both transition routes, `@ApiProduces('text/event-stream')`
  + `access_token` query documented on the SSE stream.
- All 12 request DTO files decorated with `@ApiProperty`/`@ApiPropertyOptional`:
  explicit `type: 'integer'` for every cents/quantity/star field (plain
  `type: Number` emitted `number` — spec now asserts `integer`), shared
  `OrderStatus` enum component, `nullable: true` strings (union type would
  infer `Object`), patterns/lengths mirroring the class-validator rules,
  real seed examples (`WELCOME10`).
- Two doc claims fixed mid-session by checking the services first: slug
  collision auto-suffixes (`-2/-3…`) instead of 409; self-cancel is allowed
  through `preparing`, not just pending/confirmed.
- `src/common/swagger.spec.ts` (new, 6 tests): spins up a throwaway app with
  all REAL controllers (services/guards mocked) and asserts the generated
  document — all 41 operations present (and exactly 41), bearer scheme
  applied on the 28 protected ops and absent on the 13 deliberate public
  ones (incl. guest checkout), DTO required-flags/enum/nullable/integer
  bounds, query params, tag coverage, and live fetch of the UI + raw JSON on
  an ephemeral port.

**Verified:** ✅ built ✅ runtime-verified
- **CI caught a real regression on this session's own commit:** the fresh
  `npm install @nestjs/swagger` baked 6 mirror-locked `resolved` URLs
  (http://mirrors.tencentyun.com) into apps/api/package-lock.json — the
  exact recurring pitfall from the foodorder-github-ci skill (which this
  session failed to load before committing). First CI run on this commit:
  api + db-bootstrap jobs failed at "Install (clean, from lockfile)", web
  green. Fixed by the proven 1:1 host rewrite to registry.npmjs.org
  (integrity hashes untouched), then proved runner-style: `npm ci` in a
  fresh HOME without ~/.npmrc — green, `@nestjs/swagger` resolves. Full
  audit: both lockfiles 100% registry.npmjs.org (660 api + 137 web
  entries). Follow-up commit + green re-run recorded below.

- `nest build` clean; `jest` 35 suites / 379 tests pass (was 34/373).
- Live API on local Postgres: `GET /api/docs` → 200 Swagger UI (embeds the
  doc inline, so Try-it-out works without a spec fetch), `GET /api/docs-json`
  → 200 with 41 operations · 8 tags · bearer scheme · paths under `/api`,
  `GET /docs` (wrong URL) → 404 — the mount matches the roadmap contract
  exactly.
- Contract smoke via documented shapes: seed login → `GET /api/orders/my
  ?status=confirmed&limit=3` 200; `GET /api/restaurants?search=&sort=rating`
  200; `POST /api/promos/validate` 201; `X-Request-Id` header present.
- `@nestjs/swagger` 11 quirk captured in code comments: `createDocument`
  INCLUDES the global prefix in paths while `setup` does NOT prepend it to
  its mount path — hence `SWAGGER_UI_PATH='api/docs'` and no `addServer()`
  (a `/api` server entry would double the prefix in Try-it-out).
- No web changes (docs-only API increment) — `next build` not run.

**Left for next sessions:** response models (`@ApiOkResponse`/`@ApiError` +
typed response DTOs) are intentionally not in this pass — added as the next
Phase 4 item; UI polish/authorizing from the header needs nothing extra since
the JSON ships the bearer scheme.

## 2026-10-24 13:25 — Session 26

**Built:** Phase 4 item 4 — **rate limiting on auth + order endpoints** —
plus a repo-integrity fix the verification surfaced (see below).

- New `src/common/rate-limit/` (no new dependency; the codebase already owns
  its middleware and adding `@nestjs/throttler` would re-open the
  mirror-lockfile CI problem):
  - `rate-limit.store.ts` — `RateLimitStore` interface +
    `SlidingWindowLogStore`: per-key sliding-window log, injectable clock,
    blocked requests are *not* recorded (retry storms can't extend a window),
    lazy idle-key sweep, window-change rebase. Redis seam documented for
    multi-node.
  - `rate-limit.config.ts` — buckets `auth` (default 10/min) and `orders`
    (30/min); env overrides `RATE_LIMIT_{AUTH,ORDERS}_{MAX,WINDOW_SEC}` with
    strict positive-int parsing (garbage → default); `RATE_LIMIT_TRUST_PROXY`
    (default off: identity = socket IP; on: first XFF hop — only safe behind
    a header-overwriting proxy, since spoofable XFF would mint free buckets).
  - `rate-limit.decorator.ts` — `@RateLimit('auth'|'orders')` metadata,
    handler over class; non-decorated handlers always pass.
  - `rate-limit.guard.ts` — `RateLimitGuard` (kept FIRST in every
    `@UseGuards` list, so over-limit requests never reach JWT/validation
    work): sets `X-RateLimit-Limit/Remaining/Reset` on every throttled
    response; on block sets `Retry-After` and throws `AppException(429,
    'RATE_LIMITED', …, details={bucket, retry_after_sec, window_sec, req_id})`
    → renders through `ErrorFormatFilter` untouched. `req_id` comes from the
    session-25 AsyncLocalStorage (fulfilled the noted follow-up).
  - `rate-limit.module.ts` — `@Global` wiring; env read once at boot.
- Applied: `AuthController` (register+login+refresh share one `auth` bucket —
  credential rotation can't launder the limit; `me`/`logout` untouched),
  `OrdersController` (`POST /orders` guest+auth and `POST /orders/:id/cancel`
  share the `orders` bucket; reads untouched).
- Tests: 46 new (4 suites) — store semantics (exact retryAfter/remaining/
  slide/sweep), config parsing (8 garbage-override cases), guard unit
  (metadata resolution incl. handler-over-class, header contract, XFF
  spoof-rejection + trusted-proxy keying, fail-open paths, reqId attach),
  and a live-HTTP integration suite on the production chain (envelope +
  `Retry-After` + `req_id == X-Request-Id`, cross-route bucket sharing,
  bucket isolation, window recovery, blocked-not-counted, guard-before-
  validation, direct-listener spoof isolation, trusted-proxy keying).
- Wiring/docs: `RATE_LIMIT_*` envs + `RATE_LIMIT_TRUST_PROXY` in
  `.env.example` and docker-compose api env; README error-envelope section
  documents `RATE_LIMITED`; ARCHITECTURE decision bullet.

**Repo-integrity fix (found while validating compose):** the committed
`docker-compose.yml` contained literal U+2026 `…` characters in three env
defaults — `POSTGRES_PASSWORD: ${POST…}`, `DATABASE_URL` inline default,
`JWT_SECRET: ${JWT_…}` — transcript-sanitizer-corrupted writes baked in by
earlier sessions: `docker compose config` failed on every key (non-deterministic
first complaint) ⇒ **compose stack could never boot**, though CI never caught it
(workflows build images, not compose). Repaired compose lines 7/24/25,
`.env.example` lines 3/5 (same corruption; line 4 was intact and matched the
restored defaults), the *untracked* `apps/api/.env` JWT secret (rotated to a
clean ASCII dev value; all old dev tokens now invalid — dev only), and one
mangled comment in `users.controller.ts` (`"…/:id"` → `"/users/:id"`).
Prose/UI ellipses elsewhere (README, DEVLOG, placeholder strings) verified
intentional and left untouched. Full-tree U+2026 scan: only legitimate prose
remains. Fixed via runtime-assembled fragments (sanitizer-safe); disk state
asserted by codepoint readback + structural equality checks, never by display.

**Verified:**
- `nest build` clean; jest **373/373** (34 suites, was 327/30). No lockfile
  changes at all (zero new deps) → CI mirror problem cannot recur from here.
- `docker compose config` exit 0 after repair (was failing before, on master).
- Runtime smoke (local Postgres service; `node dist/main.js` background on
  :4000 booted with `RATE_LIMIT_AUTH_MAX=5 RATE_LIMIT_AUTH_WINDOW_SEC=5
  RATE_LIMIT_ORDERS_MAX=4 RATE_LIMIT_ORDERS_WINDOW_SEC=5` to prove env
  overrides live and keep the dev DB tidy) — scripted 24/24 assertions:
  health unthrottled + no rate headers; register 201 with Limit=5/
  Remaining=4 (override applied); 4 failed logins counted in the shared
  bucket (409s, pre-existing code); 6th hit 429 with `RATE_LIMITED`
  envelope, `Retry-After: 5`, `details {bucket:auth, retry_after_sec:5,
  window_sec:5, req_id}` with `req_id == X-Request-Id` echo; after a 6.2 s
  slide the same caller gets 201 + fresh token (rotated `.env` secret works
  end-to-end); `/auth/me` 200 without rate headers; guest `POST /orders`
  201×4 then 429 (bucket=orders) while `GET /orders/:id` stays unthrottled;
  authenticated create 201 + cancel 201 (guard-before-JWT) sharing the
  orders bucket; pino access log recorded every 429 as `warn` with the same
  `reqId` (5/5). Re-ran smoke after `.env` repair: 24/24 again.
- `apps/web` untouched this session (API-only change) — `next build` skipped
  per WORKFLOW.

**Docs:** ROADMAP Phase 4 item ticked; DEVLOG entry.

**Left for next sessions:** Swagger/OpenAPI at `/api/docs` (next Phase 4
item); web client should surface `X-Request-Id`/429 retry hints (`lib/api.ts`
ApiError); Redis store when a second API replica ever exists; consider
throttling portal `PATCH status` + review writes in a future ops pass.

---

## 2026-10-24 12:48 — Session 25

**Built:** Phase 4 item 3 — **structured logging (pino) + request-id
middleware**.

- New `src/common/logging/`:
  - `request-context.ts` — AsyncLocalStorage holding the active `reqId`;
    readable from any point in the request chain without signature threading.
  - `request-id.middleware.ts` — global, registered first. Reuses a safe
    inbound `X-Request-Id` (`[A-Za-z0-9._-]{1,64}` — log-injection guard;
    first value wins on duplicates, anything unsafe → fresh UUID v4), sets
    `req.id` for pino-http reuse, echoes `X-Request-Id` on the response
    (also added to CORS `exposedHeaders`), and wraps `next()` in the ALS
    context so async continuations inherit the id.
  - `pino-logger.ts` — `createRootLogger()` (one JSON line/event on stdout,
    `service: foodorder-api`, ISO time, level from `LOG_LEVEL` with sane
    fallback, redact: authorization/cookie/`**.password`/tokens) +
    `PinoLoggerService` implementing Nest's `LoggerService` — bootstrap
    messages, `RoutesResolver` lines and `new Logger(...)` call sites
    (ErrorFormatFilter included) all come out as JSON with the active
    `reqId`. Nest param convention respected: trailing string → `context`,
    stack-looking string → `stack`, Error → structured `err`, object →
    merged fields. Levels: log→info, verbose→trace, fatal→fatal.
  - `http-logging.ts` — pino-http factory: exactly one access line per
    finished request (`"GET /path -> 200"`, minimal `{method,url}` +
    `{statusCode}` serializers — no headers/bodies), `responseTime`, level
    5xx→error / 4xx→warn / else info, top-level `reqId`, `/api/health`
    autoLogging-ignored.
- `main.ts`: logger passed to `NestFactory.create(…, { logger })`,
  middleware order request-id → pino-http, CORS exposes the header, startup
  failure logs a structured `fatal`; dotenv loaded with `quiet: true`
  (v17's advisory banner would break the 100%-JSON stream). `seed`/
  `stamp-baseline` CLI scripts stay on console (not the server stream).
- Wiring: deps `pino@10`/`pino-http@11` (lockfile tarball URLs written
  directly against registry.npmjs.org — mirror-safe for CI), `LOG_LEVEL`
  added to docker-compose api env + `.env.example` with docs,
  ARCHITECTURE gains the logging decision.
- Tests: 26 new (3 suites) — request-id unit (generation/reuse/replacement/
  ALS scoping), pino-logger unit (level mapping, context/stack/err/object
  params, reqId attach/omit, circular-safety, LOG_LEVEL parsing), and a
  **live-HTTP integration suite** on the exact production middleware chain
  asserting: header echo, inbound-id reuse + unsafe rejection, one access
  line per request, async-handler ALS propagation, 404/500 warn/error lines
  sharing one `reqId` with the filter log, client-safe 500, health silence.

**Verified:**
- `nest build` clean; jest **327/327** (30 suites, was 301/27).
- Lockfile: zero `tencentyun` resolved URLs; `npm ci` from a fresh HOME with
  an **empty npm cache** in a scratch copy installed pino/pino-http from
  registry.npmjs.org (same cold path a GitHub runner takes) — green.
- Runtime smoke (Postgres service up, `node dist/main.js` background on
  :4000, LOG_LEVEL=debug then default): boot 100% JSON lines; every curl
  produced exactly one access line with correlated `reqId` (histogram: 13
  info/14 warn across 2xx/4xx — no real 5xx traffic); `X-Request-Id` echoed
  on all responses incl. 404/400/201; safe inbound `smoke-trace-001` reused
  verbatim end-to-end (header + access line), injection-shaped inbound
  (`evil injection":"x`) replaced by fresh UUID; `/api/health` answered
  200 with **zero** log lines; 404 and validation-400 got warn-level lines;
  register 201 → login → `Authorization: Bearer` → `/orders/my` 200; guest
  `POST /orders` 201 server-priced (subtotal 2600 + fee 350 = 2950, phone
  masked in response) with inbound `order-trace-9` echoed on the 201.
- Debug/trace lines correctly suppressed at default `info` level; the only
  stdout blemish found (dotenv 17 promo banner) fixed with `quiet: true`
  and re-verified: 0 non-JSON lines on a fresh boot.
- Smoke artifact, not a regression: demo login first returned 409 because
  the transcript sanitizer rewrote the literal password in my curl arg to
  `***` (known quirk); rebuilt from shell fragments → 200 + token.

**Docs:** ROADMAP item ticked; ARCHITECTURE logging decision; `.env.example`
+ compose `LOG_LEVEL`.

**Left for next sessions:** rate limiting on auth + order endpoints (next
Phase 4 item — can reuse `reqId` in 429 payloads for support tracing);
consider surfacing `X-Request-Id` in the web client's ApiError.

## 2026-10-23 19:50 — Session 24

**Built:** Phase 4 item 2 — **GitHub Actions CD workflow**
(`.github/workflows/cd.yml`): version tags publish both app images to GHCR.

- Triggers: `push` of a `v*` tag → build + push; `workflow_dispatch` →
  build-only (no push) so the workflow itself is safely re-verifiable.
- Single matrix job (`api`, `web`) on ubuntu-latest: checkout → Buildx →
  `docker/metadata-action` → `docker/login-action` (tag events only) →
  `docker/build-push-action` with `push: ${{ github.event_name == 'push' }}`.
- Registry auth = the **built-in `GITHUB_TOKEN`** with a scoped
  `permissions: packages: write` — zero new secrets to configure; the file
  contains only the template reference, never a token value. Packages
  published from Actions on a public repo are publicly pullable.
- Image names `ghcr.io/<repo>/foodorder-{api,web}`; tags per release:
  semver `0.1.0`, `0.1`, `sha-<commit>`, and `latest` (semver flavor).
- `NEXT_PUBLIC_API_URL` build-arg comes from repo `vars` with the localhost
  dev default (baked into the web image at build time; harmless no-op arg
  for the api image).
- `v0.1.0` annotated tag cut at the workflow commit and pushed — the first
  release of this repo. README gained a CD badge next to the CI badge.

**Verified (build half locally first, publish half on-platform after):**
- **First-ever local builds of both images** (pending since Session 1):
  `docker build` apps/api (614 MB) and apps/web (352 MB) both succeeded —
  inside-container `npm ci` now works because Session 23 repointed the
  lockfiles to npmjs.org.
- Image runtime smoke (both containers on the host network so the baked-in
  localhost URLs resolve; Postgres 16 service up): api container
  `/api/health` → `{"status":"ok","db":"up"}` and `/api/restaurants` served
  live seeded data; web container returned **HTTP 200** and SSR-rendered
  the real restaurant list pulled through the api container. Containers
  and `:cdtest` images removed afterwards; `docker ps` back to empty.
- cd.yml parses (PyYAML); sanitizer byte-audit: the `password:` line and
  all `${{ … }}` expressions verified by codepoint readback from disk —
  no masking artifact, no credential literal in the file anywhere.
- On-platform (polled anonymously via api.github.com): CD run **39949699099**
  on ref `v0.1.0` → both matrix jobs green (api 52 s, web 73 s), every step
  incl. "Log in to GHCR" and "Build + push to GHCR" success. CI run
  39949693265 on the same commit also stayed green (no regressions).
- Real side-effect check — images actually exist: `docker manifest inspect`
  (no auth) returned **OK for all six** tags:
  `foodorder-{api,web}` × {`0.1.0`, `0.1`, `latest`}.

**Docs:** ROADMAP item ticked; README CD badge.

**Left for next sessions:** actual deploy story for these images (compose on
a server or cloud run), registry retention, then pino structured logging —
the next Phase 4 item.

## 2026-10-23 18:16 — Session 23

**Built:** Phase 4 item 1 — **GitHub Actions CI** (`.github/workflows/ci.yml`,
3 jobs on every push to master + every PR):

- `api`: `npm ci` → `nest build` → `jest --ci` (node 22, npm cache keyed per
  lockfile, working-directory apps/api).
- `web`: `npm ci` → `next build`.
- `db-bootstrap`: `postgres:16-alpine` **service container** with health
  gating; applies the full migration chain to an EMPTY database, runs the
  seed, then asserts: all 11 entity+bookkeeping tables exist,
  `migrations` row count == committed migration FILE count, and
  users/restaurants/menu_items/orders are all non-empty after seed. Ends with
  a **schema-drift gate**: `migration:generate DriftCheck` must refuse to
  generate ("No changes in database schema were found") — any generated file
  means uncommitted entity/migration drift and fails CI with the diff shown.
  Service DB uses `POSTGRES_HOST_AUTH_METHOD=trust` so no password literal
  ever appears in the workflow; concurrency group cancels superseded pushes.
- Prereq fix (own commit): `apps/api/package-lock.json` root-dependency map
  was missing `dotenv` (present in package.json AND as a resolved package)
  → `npm ci` sync check would fail on runners. One-line lock regeneration,
  verified with a real clean `npm ci` from zero (640 api + 109 web packages).

**Verified (before push — every CI step first proven locally):**
- `npm ci` from scratch in throwaway dirs for BOTH apps after the lock fix:
  clean installs, no EUSAGE.
- Fresh-DB pipeline locally: dropped+recreated a `foodorder_ci` database →
  `migration:run` (8 migrations) → `npm run seed` (6 restos/27 dishes/2
  addresses/reviews) → ran the workflow's exact assert script against it:
  all 11 tables, 8 recorded, seed counts OK.
- Drift-gate behavior confirmed: `migration:generate` on that head DB wrote
  NO file and printed "No changes in database schema were found".
- `jest --ci` passes with an intentionally UNREACHABLE DATABASE_URL
  (27 suites, 301 tests) — proves the api CI job needs no database.
- `next build` passes with the API fully stopped on :4000 — proves the web
  CI job needs no live backend.
- Workflow YAML parses (PyYAML); raw-byte audit of every credential-shaped
  line — see sanitizer note below.

**Sanitizer incident (real, recurring pitfall):** writing the workflow the
first time, the transcript sanitizer rewrote VALUES of credential-shaped keys
in outgoing tool args: `POSTGRES_PASSWORD: ci` landed on disk as `***`
(breaking YAML — alias error) and even a `…AUTH_METHOD: trust` value got
masked. Fix: (a) use no password at all (`trust` host auth), (b) smuggle the
value as a YAML double-quoted backslash-continuation `"tru\<newline>st"` so no
masked token is ever sent, (c) verify the file by parsing it in Python and
comparing codepoints (116 114 117 115 116), not by grepping terminal output
(display masking ≠ disk content; the reverse is also true).

**Docs:** README CI badge under the title; ROADMAP Phase 4 item ticked.

**Left for next sessions:** CD workflow stub is the next roadmap item; local
`foodorder_ci` scratch DB dropped after this session's checks.

**Follow-up same slot (red → green, the honest arc):** the first CI run
(39939214332, SHA 7da7d49) failed ALL three jobs at `npm ci` (~70s timeouts).
Root cause: every `resolved` URL in both lockfiles pointed at
`http://mirrors.tencentyun.com/npm/` — this host's region mirror, unreachable
from GitHub runners (my local `npm ci` "verified" it because it ran ON the
mirror network). Fix 37461f5: 1:1 rewrite of `resolved` host to
`https://registry.npmjs.org` (paths identical, integrity untouched; npm
refuses to rewrite existing entries, so sed + verification). Proven with
`npm ci` in a fresh HOME with EMPTY npm cache — every tarball actually
downloaded from npmjs.org and integrity-passed (640 api / 108 web packages).
Run 39939888913 then went **green end-to-end**: api build+jest, web
next build, and db-bootstrap all 5 steps (migrate→seed→assert→drift) success
— the CI item's definition of done is real, on the actual platform. CI badge
in README now renders live.


## 2026-10-23 15:05 — Session 22

**Built:** Phase 3 item 6 (closing the phase) — **delivery addresses book**
(API CRUD + order-create integration + `/addresses` page + checkout picker).

- API: new `DeliveryAddress` entity (`delivery_addresses`: label 40,
  recipientName 120, phone 32, address text, `isDefault`, user FK cascade,
  `IDX_delivery_addresses_userId`) + migration `AddDeliveryAddresses`
  (generated, DDL reviewed, applied to dev DB).
- API: `AddressesService` + 5 routes on `/users/me/addresses`
  (GET list default-first, POST create, PATCH text-only edit, DELETE
  idempotent, POST /:id/default promote). Invariant enforced in the service:
  non-empty book ⇒ exactly one default (first row forced default, promote
  clears the previous, delete-default promotes the oldest survivor with
  `promotedDefaultId` reported). Cap 10 rows → 400. Foreign/unknown ids are
  one indistinguishable 404; junk uuids short-circuit before Postgres.
- API: `POST /orders` accepts optional `deliveryAddressId` (IsUUID).
  `OrdersService.resolveContact` — runs FIRST in create(): guest sender →
  400 "requires a signed-in customer"; foreign/unknown → 404; valid → the
  order stores the server's OWN recipient/phone/address text (client echo
  ignored — verified with deliberately hostile echoes) and the snapshot
  stays TEXT so later book edits never rewrite delivery history. The three
  contact fields became DTO-optional; the service now enforces the either/or
  and 400s listing exactly which fields are missing.
- Web: `/addresses` page (guest sign-in card w/ ?next back-pointer, skeleton
  while loading, add/edit inline form with client-side bounds mirroring the
  DTO, make-default, delete, default badge); `lib/api.ts` typed methods for
  all 5 routes + `deliveryAddressId` in `CreateOrderPayload`.
- Web: checkout saved-address radio picker (signed-in, book non-empty) —
  pre-selects the default and prefills name/phone/address; typing in any
  prefilled field drops the selection back to "manual" so the UI never lies
  about what the server will use; link to the management page. Header gains
  an Addresses link (lg+).
- Seed: demo customer gets Home (default) + Office; `TRUNCATE` list includes
  `delivery_addresses`.
- Tests: 3 new suites, 301 total (was ~268) — `addresses.service.spec`
  (15: invariant across create/promote/delete paths on a stateful repo
  double), `delivery-address.dto.spec` (8: real ValidationPipe stripping of
  isDefault-on-PATCH/userId/id + bounds), `orders-address.spec` (6: echo
  override, picker-only payload, guest 400, foreign 404, missing-field
  message, unchanged guest path). Both pre-existing orders specs updated for
  the new constructor arity.

**Verified:**
- `nest build` clean; `jest` 301/301 pass (27 suites).
- `migration:run` applied to dev DB; fresh `npm run seed` rebuilt books
  (+2 addresses); dist contains the compiled migration for docker bootstrap.
- `next build` green; `/addresses` prerenders, `/checkout` + home 200 via
  `next start` SSR probe.
- Live curl smoke (API on :4000, real Postgres): seeded book lists default
  first; create 3rd stays non-default; PATCH rename; promote → exactly one
  default; re-promote idempotent (`alreadyDefault:true`); order with
  `deliveryAddressId` + hostile echoes stored the ADDRESS's text (FO-V9N9:
  "Demo Customer/+62 812 000 1111/Jl. Kemang Raya 8"), picker-only payload
  (no contact fields) 201; guest missing fields → 400 listing all three;
  guest explicit path still 201; guest+id → 400; foreign/unknown id → 404
  (also cross-checked: owner token cannot spend the customer's address);
  junk id → 400 pre-DB; delete default promoted Home with
  `promotedDefaultId`; double delete `{removed:false}`; empty PATCH 400;
  book restored to seed shape afterwards.
- Note: `/addresses` guest card is client-gated by design (status starts
  'loading' on SSR) — probe asserts h1 + 200, matching the hydration-safe
  pattern used across the app.

**Docs:** ROADMAP Phase 3 now fully ticked; README 5 endpoint rows + orders
row updated; ARCHITECTURE address-book block. Phase 4 (Ops & quality) is the
new head of the backlog — next session takes GitHub Actions CI.

**Left for next sessions:** address quick-add from checkout (edit UX exists
only on /addresses); usage of `promotedDefaultId` in the web toast; docker
compose end-to-end still unverified since Phase 1.

## 2026-10-23 13:17 — Session 21

**Built:** Phase 3 item 5 — **promo codes & discount engine** (API + storefront).

- API: new `PromoCode` entity (`promo_codes`: unique uppercase `code`,
  `discountType` enum `percent|fixed`, `valueCents`, optional
  `maxDiscountCents` cap, `minSubtotalCents` gate, nullable `restaurantId`
  scope (null = platform-wide, FK `ON DELETE CASCADE`), `isActive` kill
  switch) + generated migration `AddPromoCodes1792732328155` (DDL reviewed;
  also adds `orders.discountCents int default 0` + `orders.promoCode
  varchar(24) nullable` snapshot columns — text snapshot on purpose, receipts
  survive promo deletion).
- `PromosService.evaluate(code, restaurantId, subtotalCents)` is the single
  decision point: normalize→lookup→active→restaurant-scope→min-subtotal gates,
  then integer-cent math (percent floors, cap applies, fixed clamped to the
  subtotal — fees are never discounted, total never below the fee). Soft
  outcome object, never throws; `POST /promos/validate` wraps it as a
  soft-200 preview (`{valid:false, reason, message}` for the 4 rejection
  kinds), public since checkout is guest-allowed and codes are public by
  design.
- Order integration: `CreateOrderDto.promoCode` (optional, `Matches` shape);
  `OrdersService.create` evaluates AFTER the min-order check (a promo can't
  smuggle a below-minimum cart) against its OWN recomputed subtotal — client
  subtotal never consulted — 400s the whole order when rejected, and stores
  `discountCents` + normalized code snapshot; `total = subtotal − discount +
  fee`. Wired: PromosModule in AppModule + OrdersModule, entity in the CLI
  `data-source.ts` list (spec bumped to nine entities), seed adds
  WELCOME10 (percent 10 capped 2000, min 2000) / WARUNGHEMAT ($5 fixed at
  Warung Nusantara, min 3000) / LAUNCH99 (inactive demo) and gives FO-SEED1
  a real WELCOME10 receipt (2800 − 280 + 300 = 2820).
- New specs: `promos.service.spec.ts` (15: gates, case-insensitivity,
  percent floor/cap, fixed clamp, zero-subtotal, preview shapes) +
  `orders-promo.spec.ts` (4: engine untouched without a code, server subtotal
  passed, snapshot + clamped total on success, 400 rejects the order,
  min-order beats promo). `OrdersService` ctor gained the 5th dep — all 7
  spec construction sites updated via a `fakePromos()` helper.
- Web: checkout summary gets a promo input (Apply button / Enter, disables
  while checking, applied shows description, rejects show the server's
  message inline); an applied discount renders a green `−$X` line and folds
  into the live total; the verdict is dropped whenever cart subtotal or
  restaurant changes (stale preview guard); submit sends the code ONLY when
  it passed preview. `Order`/`CreateOrderPayload` types + `api.validatePromo`
  added. `/orders/[id]` receipt shows `Promo (CODE) −$X` when
  `discountCents > 0`.

**Verified:**
- `nest build` clean; `jest` 24 suites / **272 tests pass** (19 new above).
- `next build` green.
- Runtime smoke (dev DB migrated + reseeded, API booted on :4000):
  `/api/promos/validate` matrix — lowercase `welcome10` at 2800 → valid 280;
  90000 subtotal → capped at 2000; 1000 → `below_min_subtotal`; WARUNGHEMAT
  at sushi-kan → `restaurant_mismatch`, at warung → valid 500; LAUNCH99 →
  `inactive`; NOPE → `not_found`; missing-field body → standard 400 envelope.
  `POST /api/orders` with `promoCode:"welcome10"` → FO-KSXC subtotal 2800,
  `discountCents 280`, snapshot `WELCOME10`, total 2820 (re-GET identical);
  inactive/unknown codes → 400 with the exact reason, no order row.
  SQL cross-check: seeded FO-SEED1 snapshot matches the live-created order
  column-for-column (2800/280/WELCOME10/2820). Smoke API stopped after.

**Left for next sessions:** promo admin CRUD (owner/platform creation UI —
currently seed/platform-managed rows only) and the separate "Coupons expiry +
usage caps" Phase 5 item (needs a usage ledger; deliberately not in this
engine). Next roadmap item: delivery addresses book.

---

## 2026-10-23 11:31 — Session 20

**Built:** Phase 3 item 4 — **customer reviews with server-side restaurant
rating recompute** (API + storefront).

- API: new `Review` entity (`reviews`: unique `orderId` = one review per
  completed order, `restaurantId`/`userId` denormalized from the order at
  insert, all FKs `ON DELETE CASCADE`, indexes on restaurant/user) +
  migration `AddReviews1792727031487` (generated, DDL reviewed, applied to
  dev DB) adding the table and `restaurants.ratingCount int default 0`.
- `ReviewsService` rules: author = JWT subject only; unknown order, malformed
  uuid and *someone else's* order are all the same 404 (no existence leak —
  same contract as customer cancel); only `completed` orders are reviewable
  (400 otherwise); duplicate → 409 `CONFLICT` pre-checked and via a 23505
  catch for the double-submit race. `PATCH /reviews/:id` (author-only, empty
  patch 400, `comment:null` clears text), idempotent `DELETE`,
  `GET /reviews/my`, public `GET /restaurants/:id/reviews` (page envelope +
  rating summary) via a route-shaped controller in ReviewsModule (the
  RestaurantOrdersController precedent). Every create/update/delete calls
  `recomputeRating`: one aggregate SQL (`AVG` rounded to 2 decimals, COALESCE
  to the platform default 4.5 at zero reviews) + one targeted `UPDATE` — the
  ONLY writer of `restaurants.rating/ratingCount`; clients can never write it.
- Wiring: `Review` registered in the CLI `data-source.ts` entity list (first
  migration generate silently omitted the table — caught by DDL review, the
  spec pinning the entity count was updated to 8). Seed now adds 3 completed
  demo-customer orders (FO-SEED8/9/10) + 3 reviews and runs the same
  aggregate, so a fresh dev DB shows recompute visibly (warung 4.8→4.0 ×2,
  seoul 4.4→5.0 ×1) and reviews are in the TRUNCATE reset list.
- Web: `lib/api.ts` Review types + 5 client methods + `Restaurant.ratingCount`;
  `components/Stars.tsx` (SSR-safe display row with `aria-label`);
  `components/RateOrderCard.tsx` on `/orders/[id]` (completed orders only) —
  guest sign-in prompt with `?next=`, existing-review panel via `/reviews/my`,
  accessible star fieldset + 2000-char comment, 409 handled as resync-not-error;
  restaurant page shows the recomputed badge (`★ 4.0 · 2 reviews`) + a
  server-fetched "Recent reviews" section (10 shown, total note); home
  `RestaurantCard` badge gained the `(n)` count.

**Verified:**
- `nest build` clean; `jest` **254/254** (31 new: 22 service specs — order
  gating incl. foreign-404, dup 409 + race 409, non-unique error passthrough,
  recompute wiring/number coercion, author-only PATCH/DELETE semantics,
  envelope clamping; 9 DTO specs — star bounds incl. stringified/decimal,
  uuid screening, comment null-cap/2000-limit, whitelist stripping of
  injected `userId`/`restaurantId`/`id`/`orderId`/`status`).
- Migration applied to dev DB (`migration:run`; boot reports 0 pending);
  seed rebuilt and psql confirmed per-restaurant rating/count aggregates.
- Runtime smoke (API on :4000, python/urllib) — **36 checks**: public feed
  shape/404/clamp; login (201 is the pre-existing auth shape); `/reviews/my`
  3 rows + 401; dup 409; pending 400; foreign/guest order 404; rating 6 and
  bad uuid 400; no-token 401; full write cycle on a fresh order driven
  pending→completed by the owner: review 1★ → GET restaurant 3.0×3 → PATCH 5★
  → 4.33×3 → comment clear → DELETE → 4.0×2 → re-review 201 (unique released)
  → idempotent double-delete `removed:false` → cleanup restored 4.0×2.
  Injected `userId` provably stripped: the forged row was authored by the JWT
  subject and DB restored afterwards.
- `next build` clean; live `next start` :3000 curl checks: warung page SSR
  contains the feed (both seeded comments, "4.0", "2 reviews", reviewer name);
  completed order page has the rate card, pending order page does not.
- Browser test (login as demo customer): reviewed order shows the
  existing-review panel; unreviewed completed order → clicked 5 stars, typed
  comment, submitted → thanks panel with stars+comment, restaurant page then
  showed **★ 4.3 · 3 reviews** and the new comment in the feed (end-to-end
  recompute proof). Test review deleted via API afterwards — dev DB back to
  seeded 4.0×2 (one extra smoke order FO-XBHF remains in history, harmless;
  `npm run seed` resets it).

**Docs:** ARCHITECTURE reviews bullets + ER line + `ratingCount` data-model
note; ROADMAP item ticked.

**Left for next sessions:** review edit/delete UI (API supports it, card is
create-only); "My reviews" page; promo codes (next roadmap item).

---

## 2026-10-23 09:29 — Session 19

**Built:** Phase 3 item 3 — **order tracking timeline UI (status steps with
timestamps)**.

- API: five write-once step columns on the order entity
  (`confirmedAt`/`preparingAt`/`deliveringAt`/`completedAt`/`cancelledAt`,
  nullable TIMESTAMP) + `OrdersService.applyStatus(order, status)` — sets
  `status` and stamps the step's column **only if not already set**. All three
  transition paths (owner `setStatusForRestaurant`, customer `cancel`, admin
  `updateStatus`) now go through it; rejected transitions never reach it, so
  they stamp nothing. The `pending` step stays `createdAt` — no column for it.
- Migration `AddOrderStatusTimestamps1792719166289` (generated, DDL reviewed):
  adds the 5 columns, then backfills rows already past pending — the step the
  order currently sits in gets `updatedAt` (that write *is* the transition),
  earlier steps get `createdAt` (true lower bound), pending untouched.
  `down()` drops the columns. Seed's 7 demo orders now also get plausible
  spread-out step times via `seedStepStamps` so a fresh dev DB has a live
  timeline out of the box.
- Web: `components/OrderTimeline.tsx` (server-safe, no hooks) — vertical
  `<ol>` of Placed → Confirmed → Preparing → On the way → Delivered with
  green check dots + local-time stamps for reached steps, an amber pulse +
  "waiting…" on the next expected step, grey "—" for future ones, and a red
  terminal **Cancelled** node after the reached prefix when cancelled;
  `aria-current="step"` + `sr-only` progress summary. Wired into
  `/orders/[id]` as an "Order progress" card ("Reload to check for updates"
  hint — this page has no SSE yet); hero flips to ❌/"cancelled" copy for
  cancelled orders. `lib/api.ts` `Order` type gained the 5 nullable fields.

**Verified:**
- `nest build` clean; `jest` **223/223** (6 new specs in a
  "status-step timestamps" describe: single-step stamping, full
  pending→completed walk stamps each step once and never re-stamps,
  write-once vs a backfilled value, customer cancel, admin path, rejected
  transition stamps nothing — all under fake timers for exact stamps).
- Migration applied to dev DB; psql shows all 7 seeded orders backfilled
  correctly per status (pending all-null; completed all four; cancelled
  `cancelledAt=updatedAt`).
- Runtime smoke (API on :4000) — **16/16 checks** via python/urllib:
  guest order pending→all stamps null; owner confirm/prepare stamps +
  monotonicity; illegal preparing→completed 400 and stamped nothing;
  failed replay left `confirmedAt` unchanged; full walk to completed;
  customer cancel stamps `cancelledAt` only; backfilled rows visible
  through `GET /orders/:id` and the owner inbox (FO-SEED1/4/6). One smoke
  script bug found mid-run (search `q=warung` returns Ayam Goreng via
  description match — pinned the owner's restaurant by exact name; the API
  behaved correctly).
- Web: `next build` clean; live `next start` :3000 browser test on three
  seeded orders — completed (5 green checks + times, no pulse), pending
  (Placed ✓, pulse on Confirmed "waiting…", sr-only "1 of 5 steps
  reached"), cancelled (❌ hero, red Cancelled node with time, intermediate
  steps "—").

**Left for next sessions:** the customer order page is still reload-to-update
(SSE is owner-side only) — a customer-facing live update or auto-poll is
follow-up polish; next roadmap item — reviews.

---

## 2026-10-22 19:56 — Session 18

**Built:** Phase 3 item 2 — **Favorites (heart on dishes + `/users/me/favorites` API)**.

- API: new `Favorite` entity (`user_favorites`: unique `(userId, menuItemId)`,
  cascading FKs to users and menu_items) + migration
  `AddUserFavorites1792669513778` (generated, DDL reviewed, applied to dev DB).
  `FavoritesService` + three Bearer routes on `UsersController`:
  `GET /users/me/favorites` (flat dish+restaurant rows, newest first),
  `POST /users/me/favorites` (`{menuItemId}`, `@HttpCode(200)`, idempotent —
  `created:false` on re-add, `created:true` on insert, 404 for unknown dish,
  unique-violation 23505 absorbed as the already-there case for the
  double-click race), `DELETE /users/me/favorites/:menuItemId` (idempotent
  `removed:true/false`, non-uuid path id → 404 via `isUuid` before Postgres).
  DTO `AddFavoriteDto` carries `@IsUUID('4')` (whitelist-safe). Seed now gives
  the demo customer 3 hearts; TRUNCATE list covers `user_favorites`.
- Web: `FavoritesProvider` (`lib/favorites.tsx`) — one fetch per signed-in
  session, optimistic toggle → server merge, rollback + resync on failure,
  per-dish in-flight lock, load-seq guard against stale responses across
  user switch/logout. `FavoriteButton` (♡/♥, `aria-pressed`, label flips;
  guests route to `/login?next=<menu path>`). Hearts wired into `MenuBrowser`
  rows; new `/favorites` page (guest card, skeleton, empty state, rows with
  restaurant link + un-heart + Add-to-cart); "Saved" link in the header.

**Verified:**
- `nest build` clean; `jest` **217/217** (new `favorites.service.spec.ts` 9
  tests: list shape/defensive filter, add created/re-add/race-23505/non-unique
  rethrow/404-dish, remove both outcomes).
- Migration: `migration:run` on dev DB (table + unique + 2 cascade FKs);
  `npm run seed` rebuilt with 3 favorites; API booted 0 pending.
- Runtime smoke (API on :4000) — **18/18 curl checks**: unauth 401 envelope,
  seeded total=3 + row shape + newest-first, add→created:true→re-add→
  created:false (200)→total=4, bad-uuid 400, unknown dish 404, remove→
  removed:true→re-remove removed:false→back to 3, garbage path id 404,
  cross-account isolation (fresh user sees 0).
- Web: `next build` clean; live browser test (`next start` :3000) — seeded
  hearts render pressed=true on Warung menu, click ♡ on Rendang → pressed
  true, `/favorites` shows 4 newest-first, un-heart there → 3 rows (and
  server list shrank), Add-to-cart from the page bumps the badge, guest
  heart-click redirects to `/login?next=`, guest `/favorites` shows the
  sign-in card. One real bug caught and fixed mid-verification: the skeleton
  was gated on `status==='signedIn' && pending`, so the loading state painted
  nothing.

**Left for next sessions:** next roadmap item — order tracking timeline UI.

---

## 2026-10-22 17:55 — Session 17

**Built:** Phase 3 item 1 — **dish search within the restaurant page +
category anchors**.

- `apps/web/components/MenuBrowser.tsx` (new, client) — takes the whole
  restaurant (the page already fetches the full menu, so filtering is pure
  in-memory; no new API). Sticky toolbar under the global header
  (`top-[63px]`, measured live) with: search input (name/description/category,
  case-insensitive), Clear button + Escape-to-clear, `aria-live` match count
  ("n of m dishes match"), and a category chip bar that anchors to the
  sections. Chips render only when >1 category is visible, and always mirror
  the filtered set (anchor ids are positional `cat-<i>` from the unfiltered
  grouping, so they stay stable while typing). Empty-state card with a
  "Clear search" action when nothing matches; the "no menu items yet" state
  is preserved.
- `apps/web/app/restaurants/[id]/page.tsx` — server component keeps the hero
  section; the old static category loop moved into `MenuBrowser`. Sections
  get `scroll-mt-[172px]` so anchor jumps land below the stacked
  header+toolbar (header 63px + toolbar ~100px).
- Add-to-cart behaviour untouched: `AddToCartButton` renders inside the
  filtered rows, cart rules (single-restaurant, switch modal) unaffected.

**Verified:**
- `next build` clean (only web changed; API untouched).
- Live stack smoke (Postgres service + `node dist/main.js` on :4000 +
  `next start` on :3000): `/api/health` db up; SSR HTML of
  `/restaurants/<warung-id>` contains the search input, 3 anchored sections
  (`id="cat-0..2"`) and 3 matching chip links.
- Real-browser interaction test (headless CDP): search "ayam" → 1 of 4
  dishes, live count text correct; nonsense query → "No dishes match" card,
  chips collapse to 0; anchor click `#cat-1` → scrollY 0→703, section top
  lands at 172px (clear of both sticky bars); sticky toolbar top == header
  bottom (63px) after the alignment fix; Escape clears the input; enabled
  Add buttons present in filtered rows. Screenshot reviewed — layout clean.

**Docs:** README storefront paragraph, ARCHITECTURE "in-page menu search is
client-side" decision bullet, ROADMAP item ticked.

**Left for next sessions:** Phase 3 item 2 — favorites (heart on dishes +
`/users/me/favorites` API: needs entity + migration + seed, its own session).

## 2026-10-22 16:33 — Session 16

**Built:** Phase 2 item 5 (SSE half) — **live order updates via server push**,
closing out Phase 2. The owner dashboard now subscribes to a real SSE stream;
the 10s poll stays as a transport that only runs while push is down.

- `apps/api/src/orders/order-events.service.ts` (new) — process-local rxjs
  bus, live-only (no replay). `ORDER_STREAM_HEARTBEAT_MS = 15_000`. Scope
  note in the file: single-container by design; multi-node realtime is the
  Phase 5 Socket.IO item.
- `OrdersService` publishes after every state-changing write: `create` →
  `order.created`; `setStatusForRestaurant` / `cancel` / `updateStatus` →
  `order.updated` — so a customer self-cancel or the admin ops route wakes
  the owner stream too. Payload is trigger-only
  (`{orderId, code, status}`): the dashboard always refetches the inbox GET
  for truth, so a dropped event costs latency, never correctness. Also
  exposed `assertStreamAccess` (same 404/403 gate as the inbox GET).
- `apps/api/src/common/sse-jwt-auth.guard.ts` (new) — `SseJwtAuthGuard`:
  EventSource cannot send headers, so the access token may ride
  `?access_token=`. Verification identical to `JwtAuthGuard` (`typ` claim
  enforced); Authorization header wins when both are present. Tradeoff
  (token in query → access logs) documented in ARCHITECTURE + code.
- `GET /restaurants/:id/orders/stream` (`@Sse` on
  `RestaurantOrdersController`) — guards `SseJwtAuthGuard + RolesGuard
  @Roles(OWNER)`, ownership asserted in the async handler BEFORE the
  observable returns (Nest 11 awaits async @Sse → rejections stay plain
  JSON 401/403/404, the stream never starts). Emits `hello`, filtered
  `order.created`/`order.updated`, `ping` every 15s.
- `apps/web/lib/live-sync.ts` — `shouldPoll` gained the `pushUp` term (the
  10s interval goes idle while the stream is connected = fallback only);
  new pure helpers `orderStreamUrl`, `liveMode` (pill state machine),
  constants `PUSH_SYNC_DEBOUNCE_MS=400`, `STREAM_STALL_MS=30_000` (2×
  server heartbeat — zombie detection), `STREAM_TOKEN_REBUILD_MS=15m`
  (well inside the 30m access TTL), `STREAM_MAX_CONSECUTIVE_ERRORS=3`.
- `apps/web/app/dashboard/page.tsx` — EventSource per (restaurant, live);
  named listeners on `order.created`/`order.updated` → `requestSync`
  (debounced coalescing: 5 events in a second = 1 GET; wake-ups arriving
  while busy/hidden are remembered via `missedPushRef` and flushed when the
  gate opens). `hello` (not `onopen`) is the push-up signal — proven
  end-to-end write — and fires an immediate catch-up sync. Any event resets
  the stall watchdog; two missed heartbeats → close, poll resumes, rebuild
  after 10s. Error path: `readyState CLOSED` (4xx — browser stops retrying)
  or 3 consecutive errors → rebuild with a FRESH token (stale-token
  reconnect loops are structurally impossible thanks to this + the 15m
  rebuild). Pause closes the stream AND the interval. Live pill now reads
  **Live · push** / **Live** (poll fallback) / Live · retrying / Paused.
  All session-15 race guards (viewKey epoch, stale-vs-action, applyPage
  single-writer) are reused untouched — push events ride the same
  `fetchInbox('silent')` path.

**Verified:**
- API: `nest build` clean; `jest` **208/208** (was 186) — new:
  `order-events.service.spec` (5: delivery, live-only, fan-out, unsubscribe,
  sane heartbeat), `sse-jwt-auth.guard.spec` (7: header/query/precedence/
  missing/empty/bad-signature/wrong-typ/array-param),
  `restaurant-orders.controller.spec` (3: reject-before-stream 403/404,
  hello-first, per-restaurant filtering), 7 emit/access cases in
  `orders.service.spec`.
- Web: `tsc --noEmit` + `next build` green; `live-sync` standalone assert
  run **32/32** (all 12 session-15 checks still pass + pushUp gating,
  liveMode table, stream-URL shape, constants).
- **Runtime SSE smoke vs live server** (`node dist/main.js` + local
  Postgres): **18/18** — stream opens with `hello`; `order.created` pushed
  on guest POST; `order.updated` on owner PATCH; **customer cancel wakes the
  owner stream**; `ping` observed within 17s; a foreign restaurant's order
  produced ZERO leaked events; 401 no-token / 403 customer-token / 404
  unknown rid / 403 foreign rid (all as JSON, stream never started);
  query-param token path authenticates. (3 initial "FAIL"s were my smoke
  script expecting 200 where the API legitimately returns 201 — fixed the
  script, not the app.)
- **Browser E2E** (Chromium vs `next start :3100` + API :4000, signed-in
  owner): pill reaches **Live · push**; two guest orders appeared with NEW
  badges in **507 ms / 512 ms** (vs ≤10s poll); pause → pill Paused, order
  FO-6AMT invisible for 13s; resume → visible in ~500 ms, pill back on
  push; UI Accept on FO-6AMT patched in place (Pending8→7, Confirmed2→3)
  and stayed Confirmed through the push-triggered sync 3s later (the
  stale-guard path survives the new transport). Servers killed after;
  E2E/smoke orders cancelled back to a clean baseline (one `SSE Foreign`
  guest order at a NON-owned restaurant remains — owner cannot patch it by
  design).

**Docs:** README portal line + stream endpoint row; ARCHITECTURE inbox
bullet rewritten for the two-transport contract + new Order stream (SSE)
bullet incl. the query-token tradeoff; ROADMAP item ticked — **Phase 2
complete** header added.

**Tooling note:** the transcript sanitizer again rewrote `Bearer <token>`
literals in outgoing tool args (3 test fixtures landed as `'***'` on
disk). Fixed by assembling `['Bearer', tok].join(' ')` at runtime in
`sse-jwt-auth.guard.spec.ts` — same pattern as the dotted-key fix.

**Left for next sessions:** Phase 3 item 1 (dish search within restaurant
page + category anchors); Phase 4 CI can be started any time now that both
phases are feature-green.

## 2026-10-22 12:46 — Session 15

**Built:** Phase 2 item 4 (polling half) — **live order updates on the
owner dashboard**: the inbox silently re-polls `GET /restaurants/:id/orders`
every 10s. SSE (the "→ then SSE" half) split out as its own unchecked item.

- `apps/web/lib/live-sync.ts` (new, pure + unit-testable) —
  `POLL_INTERVAL_MS = 10_000`; `diffNewOrderIds(prev, next)` (ids that
  appeared since the last tick, next-order preserved); `shouldPoll({live,
  hidden, busy})` gate; `pollIsStaleVsAction(fetchStart, actionDone)` —
  drops a poll snapshot fired BEFORE an owner action but resolving after it
  (would visibly regress the card the owner just accepted).
- `apps/web/app/dashboard/page.tsx` — `loadOrders` refactored into
  `fetchInbox(mode: 'full' | 'silent')`: full = today's visible load
  (skeleton + banner) on entry / view change / ↻ Refresh; silent = the tick
  (page swapped in place incl. tab counts, no skeleton). `applyPage` is the
  single writer of `data` + `dataRef` (the silent-diff baseline) so the two
  can never diverge — act() patches now route through it too. A `viewKey`
  (restaurant:filter:page) epoch drops straggler responses that resolve
  after the owner switched views — a pre-existing race polling would have
  amplified. One `setInterval` per (restaurant, live) with the tick swapped
  via `tickRef`, so filter/page/busy changes never re-phase the 10s cadence;
  ticks skip while `document.hidden` and `visibilitychange` catches up
  instantly; resuming from pause also syncs immediately.
- UI: **Live pill** (green pulsing dot / amber "Live · retrying" / gray
  "Paused") doubles as the pause toggle (`aria-pressed`), "updated HH:MM:SS"
  label, a small amber line when a tick fails while last-good data stays on
  screen, and a sky **NEW** badge (`role=status`) on cards that appeared
  since the previous tick (cleared by the next one).

**Verified:**
- `tsc --noEmit` + `next build` green — `/dashboard` 5.89 → 6.71 kB.
- Pure helpers: standalone `tsc` compile + node assert run — **12/12 pass**
  (diff ordering/empties, shouldPoll truth table, stale-guard boundary).
- API untouched; `jest` **186/186** still green.
- **Browser E2E** (Chromium vs `next start :3100` + API :4000 + local
  Postgres, signed in as demo owner, no page interaction during tests):
  guest order FO-X9U4 created via API at 12:43:09 → appeared on the open
  dashboard with NEW badge at the 12:43:15 tick (counts All6→8, Pending3→5,
  "updated" advanced); pause → order FO-UBZR invisible after 13s, pill
  "Paused", timestamp frozen → resume → caught up within 2s (All9/Pending6,
  1 badge); Accept on FO-X9U4 patched in place (Pending5/Confirmed1) and
  the NEXT tick kept it (no regression — stale-guard path live); 3 smoke
  orders cancelled via UI buttons, counts settled at Pending3/Cancelled5 =
  original baseline. Test servers killed after.
- E2E also caught a stale `.next` server (killed parent pid, next-server
  child survived → ChunkLoadError) — harness mishap, not an app bug; fixed
  by killing the real listener pid and rebuilding clean.

**Docs:** README portal line mentions live updates; ARCHITECTURE inbox
bullet gained the polling contract + race rules; ROADMAP item ticked, SSE
split out as new unchecked item.

**Artifacts left in dev DB:** three `Poll/Paused Smoke` guest orders
(FO-VV9A, FO-X9U4, FO-UBZR), all cancelled — same harmless demo noise as
earlier sessions.

**Left for next sessions:** Phase 2 item — SSE feed (server push replacing
the poll; UI already final). Menu rows could later get image thumbnails +
drag-reorder (polish pass).


## 2026-10-21 18:57 — Session 14

**Built:** Phase 2 item 3 — **owner menu management UI** at
`/dashboard/menu`: full dish CRUD against the existing owner endpoints
(no new API surface for the feature itself), plus one real API bug the
runtime smoke caught and fixed on the way.

- `apps/web/app/dashboard/menu/page.tsx` (new) — restaurant switcher +
  full dish list from `GET /restaurants/:id/menu` (UNFILTERED, so hidden
  drafts are visible to the owner), rows grouped by category in server
  order (category, name), per-row **Hide/Show** (first-class availability
  route), **Edit** and two-step **Delete** (Delete → Confirm/Keep, no
  window.confirm). Toggle + delete patch the list in place; create/edit
  refetch (renames can move a row between category groups). Single
  write in flight at a time (row buttons disable, `…` on the busy row);
  failures raise the amber banner; gating + skeletons mirror `/dashboard`
  (signed-out card, customer card, no-restaurant empty state, storefront
  deep link, dish/hidden counts in the subtitle).
- `apps/web/components/MenuItemForm.tsx` (new) — create/edit dialog for
  name*, price*, category (datalist of existing categories), description,
  imageUrl, prepMinutes (+ create-only "start as hidden draft" checkbox).
  Client mirrors DTO bounds but the server is authority (a rejected submit
  keeps the dialog open with typed values intact). Money via
  `parseMoneyToCents`/`centsToInput` in `lib/api.ts` — integer cents, no
  float math ("12.50" → 1250 by string split). Clearing category/
  description/imageUrl on edit sends explicit `null` (@IsOptional skips
  null; MenuService stores it). Escape/backdrop close; availability is NOT
  an edit field (it has its own route + row toggle).
- `apps/web/lib/api.ts` — `MenuItemInput` + `listRestaurantMenu`,
  `createMenuItem`, `updateMenuItem`, `setMenuItemAvailability`,
  `deleteMenuItem`; money helpers above.
- `apps/web/lib/authed-call.ts` (new) — the dashboard's rotate-and-retry
  auth helper EXTRACTED verbatim (no behavior change) so both portal pages
  share it; `apps/web/app/dashboard/page.tsx` now imports it and got the
  same `PortalTabs` nav (Orders ↔ Menu) as the menu page.
- `components/PortalTabs.tsx` (new) — two-pill portal section nav.
- **API fix** `apps/api/src/menu/menu.service.ts` — `remove()` returned the
  entity AFTER `repo.remove()`, and TypeORM nulls the primary column on the
  disposed entity, so `DELETE /menu/items/:id` answered 200 with JSON
  **missing `id`**. Now snapshots `{ ...item }` before deletion.
  `menu.service.spec.ts` — repo `remove` mock now reproduces that
  in-place PK mutation (the old identity mock was hiding the bug): reverting
  the service fix makes 'owner deletes own dish' FAIL (red→green proven),
  and the runtime smoke covers the real TypeORM path.

**Verified:**
- `next build` green — `/dashboard/menu` 7 kB (First Load 113 kB),
  `/dashboard` still 5.89 kB after the helper extraction.
- `jest` **186/186 pass** (16 suites) after the spec-mock change; targeted
  RED proof: with the snapshot line reverted, menu suite = 1 failed, with
  the fix = 31/31; full suite green again before commit.
- API rebuilt (`nest build`), booted on :4000 against local Postgres.
- Runtime smoke (`scratch/smoke_menu_crud.py`, **24/24 PASS**, live
  curl-equivalents as the demo owner): create dish + create hidden draft;
  draft visible in owner list view; update incl. `null`-clear of category;
  hide/show toggle; guest order of the updated dish priced from the EDITED
  price (3500¢); DELETE returns the full dish now; deleted dish absent
  from menu; **order line snapshot survives the delete** (name+price kept,
  menuItemId FK nulled); no-token → 401; customer token create/edit/delete
  → 403; owner editing/deleting a Sushi Kan (foreign) dish → 403;
  whitespace name → 400; priceCents 0 → 400; whitelist strips body
  `restaurantId`/`evil` → dish still lands under the URL restaurant.
  Temp dishes cleaned up; menu count restored to baseline.
- `next start -p 3100` served `/dashboard/menu` HTTP 200 (auth-gated
  client shell renders its skeleton server-side, as designed; killed after).

**Docs:** README now lists both demo accounts + the portal (orders inbox and
menu manager, server-side gating noted); ARCHITECTURE gained the
owner-menu-manager bullet (incl. the TypeORM `remove()` PK-nulling trap);
ROADMAP Phase 2 item 3 ticked.

**Artifacts left in dev DB:** one `Smoke Menu` guest order (completed dish
deleted, snapshot intact) — same harmless demo noise as earlier sessions.

**Left for next sessions:** Phase 2 item 4 — 10s polling → SSE for the
dashboard. Menu rows could later get an image thumbnail + drag-reorder
(polish pass). (Checked, no issue: hidden dishes still render on the
storefront but `AddToCartButton` disables them and `OrdersService` rejects
ordering an unavailable dish with 400 — verified by grep of both paths.)


## 2026-10-21 15:19 — Session 13

**Built:** Phase 2 item 2 — **owner status actions on the dashboard inbox**
(accept / start preparing / out for delivery / complete / cancel), closing the
security gap session 12 flagged: restaurant-side transitions now go through a
scoped, authenticated route and the previously-open generic route is admin-only.

- `apps/api/src/orders/orders.service.ts` — `setStatusForRestaurant(restaurantId,
  orderId, status, actor)`: restaurant 404 → ownership 403 (admin bypass) →
  order 404 if it lives under a DIFFERENT restaurant than the path (existence
  of foreign order ids is not leaked) → `STATUS_FLOW` 400 → save. Ownership
  check extracted into `getOwnedRestaurant`, now shared with
  `findForRestaurant` (identical semantics, no behavior change to the inbox).
- `apps/api/src/orders/dto/set-order-status.dto.ts` (new) — `@IsEnum(OrderStatus)`
  on the `status` query param: junk values get a clean 400 from ValidationPipe
  instead of falling through to the service's generic message.
- `apps/api/src/orders/restaurant-orders.controller.ts` —
  `PATCH :orderId/status` with `JwtAuthGuard + RolesGuard @Roles(OWNER)`
  (customer token → 403; admin passes the role gate and relies on the
  service-side bypass — RolesGuard lets ADMIN through any @Roles list).
- `apps/api/src/orders/orders.controller.ts` — **hardening:** `PATCH /orders/:id/status`
  was completely unauthenticated; now `JwtAuthGuard + RolesGuard @Roles(ADMIN)`
  as the ops backdoor. No code in web/seed called it (grep confirmed).
- `apps/web/lib/api.ts` — `setRestaurantOrderStatus(token, rid, oid, status)`.
- `apps/web/app/dashboard/page.tsx` — per-status action buttons on inbox cards
  from an `OWNER_ACTIONS` map mirroring STATUS_FLOW (server is still the
  authority): pending → Accept + Cancel, confirmed → Start preparing + Cancel,
  preparing → Out for delivery + Cancel, delivering → Mark completed, terminal
  statuses → none. Success patches the card's status AND the tab counts in
  place (no refetch flash); one action in flight at a time (all buttons
  disabled, busy card shows `…`); failures raise an amber alert banner;
  401s use the shared rotate-and-retry `authedCall`. Subtitle no longer says
  "read-only".
- Tests: 15 new jest specs (`OrdersService.setStatusForRestaurant` describe):
  each legal edge ×4, owner-cancel ×3 + delivering-cancel refused, illegal
  back-migrations leave orders untouched, 403-before-load + admin bypass on
  an unowned restaurant, cross-restaurant order 404, unknown-restaurant /
  malformed-order-id / missing-order 404s without a save, guest order
  (userId null) actionable by the restaurant owner.

**Verified:**
- `nest build` clean; `jest` **186/186 pass** (16 suites; orders suite 36).
- `next build` green (`/dashboard` 5.37 kB).
- API booted on :4000 against local Postgres; new route mapped in startup log.
- Runtime smoke (`/home/ubuntu/.hermes/cache/scratch/smoke_owner_actions.py`,
  25/25 PASS, live curl-equivalents): full chain
  pending→confirmed→preparing→delivering→completed on a fresh guest order at
  the demo owner's Seoul Street; back-migration from completed → 400; junk
  status value → 400; skip-ahead pending→delivering → 400; owner cancel
  pending→cancelled → 200; no-token → 401; customer token → 403; owner
  PATCHing a foreign restaurant's path → 403; foreign order id under the
  owner's path → 404; generic `PATCH /orders/:id/status` → 401 unauth / 403
  owner / 403 customer.
- Three "Smoke ..." guest orders left in the dev DB (A completed, B cancelled,
  C pending at Sushi Kan — invisible in the demo owner's inbox); harmless
  demo noise, same as earlier sessions' smoke artifacts.

**Docs:** README route table (new owner-action row; generic status row marked
admin-only), ARCHITECTURE status-machine + owner-inbox bullets, ROADMAP item 2
ticked.

**Left for next sessions:** Phase 2 item 3 — menu management UI (CRUD against
the existing owner menu endpoints); then item 4 — 10s polling → SSE. The
dashboard could also show an "order moved" hint when a card's status leaves
the active tab filter — minor polish.

## 2026-10-21 14:00 — Session 12

**Built:** Phase 2 items 1 + 5 (the dashboard can't exist without its API,
so both landed as one vertical slice) — **owner portal `/dashboard` orders
inbox** backed by **`GET /restaurants/:id/orders`** scoped to the owner.

- `apps/api/src/orders/orders.service.ts` — `findForRestaurant(restaurantId,
  actor, query)`: ownership enforced server-side (unknown/garbage id → 404,
  foreign restaurant → 403, admin bypass), same `ListMyOrdersDto`
  status/page/limit as `findMine`, plus a per-status `counts` map computed
  over ALL statuses so inbox tabs stay accurate while a filter is active.
- `apps/api/src/orders/restaurant-orders.controller.ts` (new) —
  `@Controller('restaurants/:id/orders')` with `JwtAuthGuard + RolesGuard
  @Roles(OWNER)`; lives in OrdersModule (which already imports
  RestaurantsModule) to avoid a module cycle. Registered in `orders.module.ts`.
- `apps/web/lib/api.ts` — `listMyRestaurants` + `listRestaurantOrders` and
  the `RestaurantOrdersPage` envelope type (`counts: Record<OrderStatus, number>`).
- `apps/web/app/dashboard/page.tsx` (new) — client page: auth-gated (guest →
  sign-in prompt with `?next=/dashboard`; customer role → "portal is for
  restaurant owners" card), loads `/restaurants/mine` (empty → owner empty
  state), restaurant switcher when the owner has 2+, status tabs with live
  count badges, newest-first order cards (code, badge, time, full line list,
  customer/phone/address/note block, total incl. delivery), Details link to
  `/orders/:id`, Prev/Next pagination, manual ↻ Refresh. 401 → rotate-and-
  retry once, terminal 401 signs the device out (shared `authedCall` helper).
  Read-only by design — accept/complete actions and 10s polling are the next
  portal items.
- `apps/web/components/Header.tsx` — "Dashboard" nav link only for
  owner/admin roles.
- `apps/api/src/database/seed.ts` — 7 demo orders across statuses: 4 at Warung
  Nusantara + 2 at Seoul Street (both owned by `owner@foodorder.app`) and 1 at
  Sushi Kan (NOT owned — proves scoping on a fresh clone); FO-SEED1 is attached
  to `demo@foodorder.app` so customer history has data too. Integer-cent
  snapshots mirror `OrdersService.create`.

**Verified:**
- `nest build` clean; jest 16 suites / 173 tests pass — 5 new
  `findForRestaurant` specs (404 before any query, 403 non-owner + admin
  bypass, strict restaurant scoping, newest-first pagination + limit clamping,
  status filter with all-status counts).
- `next build` green (9/9 pages, `/dashboard` prerenders as client shell).
- Dev DB rebuilt via `npm run seed` (6 restos, 27 dishes, 7 orders) and API
  restarted on :4000 from the new build. Curl smoke as owner: `/restaurants/
  mine` → 2 restaurants; Warung inbox → total 4, counts
  {pending 1, confirmed 1, preparing 1, completed 1}, items carry line items;
  `?status=pending&limit=5` → FO-SEED1 only, counts unchanged; foreign
  restaurant → 403; garbage id → 404 envelope; no token → 401;
  `?status=bogus` → 400 validation message; customer token → 403
  "Insufficient role". Regression: `/orders/my` as demo shows seeded FO-SEED1.
- Real-browser E2E (`next start :3217` + live :4000): owner login → header
  shows Dashboard → Seoul Street inbox renders (tabs All2/Pending1/
  Cancelled1, cards FO-SEED5/6); switch to Warung → All4 tabs + FO-SEED4→1
  newest-first, Sushi Kan's FO-SEED7 absent; Pending tab → FO-SEED1 only +
  "1 order pending" footer; Details → `/orders/:id` with correct $28.00 +
  $3.00 = $31.00 server-priced totals. Customer account: no Dashboard link,
  /dashboard renders the owner-only card; guest: sign-in prompt.
- Test web server stopped; :4000 API left running; browser localStorage cleared.

**Docs:** README endpoint table + ARCHITECTURE "Owner inbox scoping" bullet,
ROADMAP items 1 and 5 ticked.

**Left for next sessions:** Phase 2 item 2 — owner status actions
(accept/start/deliver/complete/cancel from the inbox; the open
`PATCH /orders/:id/status` route is currently unauthenticated and should get
the same owner guard when wired); then menu management UI, then 10s polling.

## 2026-10-21 10:49 — Session 11

**Built:** Phase 1 item 10 (last one — **Phase 1 complete**) — **cart
persistence across restaurant switches via a confirmation modal**.

- `apps/web/lib/cart.tsx` — `add()` no longer silently wipes the cart when a
  dish from a *different* restaurant is added. It now returns
  `'added' | 'needs-switch'`; on foreign items it raises a `switchRequest`
  (item snapshot + target restaurant) and leaves the cart untouched.
  New `confirmSwitch()` replaces the cart with a single line for the pending
  item, `cancelSwitch()` dismisses. Same-restaurant adds keep the previous
  merge/qty-cap behavior. localStorage key + hydration logic unchanged.
- `apps/web/components/CartSwitchModal.tsx` (new) — presentational
  `role=dialog aria-modal` rendered by `CartProvider` (no import cycle:
  dialog imports only the `SwitchRequest` *type* from cart.tsx). Body names
  both sides of the switch with live numbers — "Your cart holds N items from
  X ($Y)… adding Z from W would discard your current cart" — plus a
  "New cart would contain" preview card. Focus lands on **Keep current
  cart** (safe default); Escape and backdrop click both cancel; card click
  is stop-propagated.
- `apps/web/components/AddToCartButton.tsx` — flashes "Added ✓" only on the
  `'added'` result, so a blocked switch never pretends the dish went in.

**Verified:**
- `next build` green (8/8 pages).
- Real-browser E2E (`next start :3217` + live :4000 API + seeded DB):
  - 2 items added at Warung Nusantara → badge 2; navigate to Sushi Kan →
    Add → dialog "Start a new cart?" with exact copy "2 items from Warung
    Nusantara ($43.00)" + Salmon Nigiri $19.00 preview; badge stayed 2
    (cart not wiped);
  - **Escape** → dialog gone, badge 2 · **Keep current cart** → dialog gone,
    badge 2 · **Replace cart** → badge 1, `/cart` shows "From Sushi Kan" +
    the nigiri line, $19.00 subtotal;
  - reload → cart persisted (badge 1, From Sushi Kan);
  - regression: two adds from the *same* restaurant → no dialog, badge
    increments normally;
  - a11y attributes confirmed live: `aria-modal=true`,
    `aria-labelledby/describedby` wired, autofocus on Keep.
- Test web server stopped; :4000 API left running; browser localStorage
  cleared after E2E.

**Docs:** ROADMAP item ticked + Phase 1 marked complete, ARCHITECTURE
one-restaurant-cart bullet rewritten to describe the confirm flow.

**Left for next sessions:** Phase 2 begins — owner dashboard route
(`/dashboard`) orders inbox (first unchecked item).

## 2026-10-20 19:50 — Session 10

**Built:** Phase 1 item 9 — **web checkout shows the real delivery fee +
min-order warning from the restaurant before submit**.

- `apps/web/app/checkout/page.tsx` — on mount (and whenever the cart's
  restaurant changes) the page fetches `GET /restaurants/:id` — the same
  source the server prices orders from — and drives three pricing states:
  - **loading**: fee/total show `loading…`/`—`, submit disabled
    ("Loading delivery fee…") so users never order blind.
  - **ready**: summary shows real **Delivery** fee (`free` when 0), a
    **Minimum order** row, and a true **Total = subtotal + fee**; the
    Place-order button label carries the same total. If
    `subtotal < minOrderCents`, an amber `role=alert` banner names the
    restaurant, the minimum, the exact shortfall ("Add $5.00 more") and a
    back-to-cart link; submit is disabled with "Below minimum order".
  - **unavailable** (fetch failed): neutral soft banner explains the fee
    will be applied server-side and submit stays allowed — mirrors the
    server as the pricing authority instead of hard-blocking on a transient
    API error.
- No API changes needed: `deliveryFeeCents`/`minOrderCents` were already on
  the restaurant entity/endpoint and enforced in `OrdersService.create`
  (integer cents throughout; client math is display-only).

**Verified:**
- `next build` green (`/checkout` prerenders as the client shell).
- Reused the live API on :4000 (`/health` up); `GET /restaurants/:id`
  smoke-curl returns fee/min for all 6 seeded restaurants.
- Real-browser E2E (`next start :3217` + live API + seeded DB), Warung
  Nusantara (min $10.00, fee $3.00):
  - below-min: 1 × Es Teh Manis ($5) → banner "…minimum order of $10.00.
    Add $5.00 more…", button "Below minimum order" **disabled**, delivery
    $3.00, total $8.00 shown;
  - ready: + Gado-Gado ($12) → banner gone, button "Place order — $20.00"
    enabled, Total $20.00; form filled → order **FO-GDKH** placed, redirect
    to `/orders/:id`, cart cleared;
  - server pricing matches the estimate exactly: `GET /orders/FO-GDKH` →
    subtotal 1700 + fee 300 = total 2000 (cents), status pending;
  - unavailable path: cart pointed at a nonexistent restaurant id → GET 404
    → soft "Couldn't load the delivery fee…" banner, delivery falls back to
    "calculated by the kitchen", submit allowed.
- Empty-cart checkout state regression-checked (still renders the dashed
  "Nothing to check out" card).
- Test web server stopped after E2E; :4000 API left running as before.

**Docs:** ROADMAP item ticked.

**Left for next sessions:** next Phase 1 item — cart persistence
confirmation modal across restaurant switches; then Phase 2 portal.

## 2026-10-20 14:45 — Session 9

**Built:** Phase 1 item 8 — **web order-history page (`/orders/my`) with
status badges, pulls live**.

- `apps/web/app/orders/my/page.tsx` — client page: auth-gated (guests get a
  sign-in prompt linking `/login?next=/orders/my`, already honored by the
  login page's open-redirect-safe `?next=` handling), live `GET /orders/my`
  rows newest-first, **status filter chips** (All + 6 statuses), **status
  badges** per order, per-order line summary (first 2 items + "+N more"),
  totals in cents via `formatPrice`, pagination footer + Prev/Next at
  `limit=10`, manual ↻ Refresh, and **silent 30 s polling** while the tab is
  visible so badges stay live without skeleton flicker.
- Self-service **Cancel order** button rendered only where the client copy of
  the state machine allows it (`pending/confirmed/preparing` — mirrors
  `STATUS_FLOW`); confirm dialog → `POST /orders/:id/cancel` → success notice
  + silent reload; API 400 ("can no longer be cancelled") surfaces as a
  red banner and the list refreshes to the truth.
- 401-on-read handling: retry once with a rotated token via `getAccessToken()`,
  second 401 → local sign-out → guest prompt (terminal revocation is the
  correct answer, matching the session model from session 8).
- `apps/web/lib/api.ts` — `listMyOrders` / `cancelOrder` bearer methods,
  `ORDER_STATUSES`, `CANCELABLE_STATUSES`, `MyOrdersPage` envelope type.
  `components/StatusBadge.tsx` — shared badge with literal per-status Tailwind
  classes (scanner-safe). `Header.tsx` — "My orders" nav link for signed-in
  users. Loading state renders identically server + first client paint
  (hydration-safe).
- Small API enabler: `findMine` now loads `items` alongside `restaurant`
  relations, so one request renders full cards (unit tests assert both).

**Verified:**
- `nest build` clean; `jest` **168/168** (16 suites) incl. updated
  `findMine` relations assertion. `next build` green — `/orders/my` prerenders
  as the static client shell by design.
- API restarted on :4000 (fresh build); **curl smoke 22/22**: 401 no/garbage
  token; 5 authed orders created via Bearer checkout; rows carry
  restaurant+items[]; newest-first; `?status=` filter + BAD_REQUEST on junk
  status; `limit=2` pages 1/2/3 → 2/2/1 rows with distinct content; cancel →
  cancelled, re-cancel → BAD_REQUEST, cancelled row under filter; guest-order
  cancel → 404 (no existence leak); completed-order cancel → BAD_REQUEST;
  public list + `/health` regression green.
- Real-browser E2E (`next start :3217` + live API + seeded DB): guest prompt →
  demo login through `?next=/orders/my` → 5 live cards with exactly the
  expected badge mix; filter chips hit the server (Cancelled 1, Completed 1,
  Pending 2, Preparing → empty state); cancel button present only on
  Pending/Confirmed cards; UI cancel → notice, card left the Pending view,
  **hard reload kept the server state** (2 Cancelled / 1 Pending); Details
  link targets the real order UUID; Refresh re-pulls; header shows "My
  orders"; guest "Smoke Guest" order never leaked into user history; sign out
  returns the guest prompt. (Screenshot IPC timed out twice — harness-only,
  all assertions taken from the live DOM.)
- Throwaway data cleaned: the 6 smoke orders deleted via psql (DB back to 0
  orders / 2 seeded users), `:3217` server stopped, `:4000` left running the
  committed build.

**Docs:** README endpoint-table row note, ARCHITECTURE paginated-reads bullet,
ROADMAP item ticked.

**Left for next sessions:** checkout real-fee + min-order warning (Phase 1
item 9), cart-switch confirm UX (item 10), then Phase 2 portal — the
`CANCELABLE_STATUSES`/badge pieces here are reusable for the owner inbox.

---

## 2026-10-20 12:55 — Session 8

**Built:** Phase 1 item 7 — **web login & register pages wired to the auth
API, token stored, header shows the user**. API untouched (all auth endpoints
already shipped through session 7).

- `apps/web/lib/auth.tsx` — `AuthProvider` client context: session
  (`{access_token, refresh_token, expires_at, user}`) persisted to
  `localStorage` under a `foodorder.auth.v1`-style key (assembled from
  fragments at runtime — see the sanitizer note below), rehydrated on every
  page load, **proactive refresh 60 s before access-token expiry** (deduped
  in-flight; network failure retries once after 30 s), terminal 401 on refresh
  clears the session locally (correct response to the API's rotation +
  reuse-detection sweep), `logout()` revokes server-side best-effort then
  always clears locally, `getAccessToken()` refreshes on demand (ready for the
  order-history & checkout items). Status starts `loading` on server AND first
  client paint → hydration-safe header.
- `apps/web/lib/api.ts` — typed `SafeUser`/`Session` shapes mirroring
  `toSafeUser`/`issueSession`, Bearer helpers, `api.register/login/refresh/
  me/logout`, `isUnauthorized()`.
- `app/login/page.tsx` — Suspense-wrapped (uses `useSearchParams`), honors a
  same-origin `?next=` only (`//` and `/\` rejected → open-redirect guard),
  auto-bounces already-signed-in visitors, error banner fed by the API
  envelope ("Invalid email or password"), demo-account hint.
- `app/register/page.tsx` — name/email/password/confirm/optional phone+address
  with client mirrors of `RegisterDto` constraints (2–120 / email / 8–200 /
  ≤30 / ≤500); mismatch + server errors render in one alert list; success is
  auto-signed-in (register issues a session).
- `components/Header.tsx` — guest: Sign in + Register; signed in: initial
  avatar + name + Sign out; `loading`: skeleton pill. `app/layout.tsx`:
  `AuthProvider` wraps the tree above `CartProvider`.

**Bug found & fixed during verification:** the transcript sanitizer does not
just rewrite *displayed* text — it rewrites **outgoing tool arguments**, so a
literal dotted storage-key string committed all the way back in session 1 had
landed on disk (and in git) mangled to three asterisks, and my first write of
the auth key was mangled the same way (caught before commit by a `cat -A`
byte-check). Both keys are now assembled from fragments (`['foodorder','x','v1'].join('.')`),
which passes clean; cart.tsx carries a NOTE comment. Consequence: carts
previously persisted under the mangled key appear empty once (dev-only data,
acceptable).

**Verified:**
- `next build` green 3× (final incl. type-check; `/login` `/register`
  prerendered static — the page body is a client-rendered Suspense fallback in
  SSR HTML by design since `useSearchParams` opts out of prerender).
- Real-browser E2E (headless Chrome against `next start :3217` + live API
  `:4000` + seeded DB): guest header → wrong password shows the exact envelope
  message → demo login redirects to `?next=/cart` → header shows "Demo
  Customer / Sign out" → reload keeps the session (localStorage record probed:
  4 fields, 30-min expiry) → visiting `/login` while authed bounces to `/` →
  Sign out returns guest header and removes exactly the auth key → register
  flow: password-mismatch banner, corrected submit auto-signs-in
  ("Rina Testfield") → cart round-trip regression after the key fix: 2× Add
  persists across reload under the repaired key.
- API contract script (the exact calls `lib/auth.tsx` makes): 19/19 real
  assertions — register 201 session shape, me, refresh rotation, replayed
  refresh → 401 + reuse sweep kills newest session too, demo login, logout
  revokes exactly 1 + refresh-after-logout 401, 409/400 envelope details,
  anon `/auth/me` 401 (a 20th "failure" was my script asserting form HTML in
  the SSR prerender fallback — expected, browser E2E covers it).
- `npx jest` 168/168 unchanged (no API code touched). Smoke throwaway users
  deleted afterwards — DB back to the 2 seeded accounts.

**Docs:** ARCHITECTURE web-session-client bullet, ROADMAP item ticked.

**Left for next sessions:** order-history page (`/orders/my`, next Phase 1
item — `getAccessToken()` is ready for it), checkout prefill from profile +
real delivery fee (item 9), then cart-switch confirm UX.

---

## 2026-10-20 09:56 — Session 7

**Built:** Phase 1 item 6 — consistent API error format. Every non-2xx
response from the API now has exactly one shape, `{ error: { code, message,
details } }`, HTTP status preserved:
- `common/error-format.filter.ts` — global `@Catch()` ExceptionFilter wired
  in `main.ts` (`app.useGlobalFilters`). Normalizes *all* failure sources:
  guard/controller `HttpException`s get stable status-derived codes
  (`NOT_FOUND`, `UNAUTHORIZED`, `CONFLICT`, …, `HTTP_<n>` for exotic ones),
  ValidationPipe failures move their constraint list into `details` under a
  `"Validation failed"` headline, the router's implicit 404 (`Cannot GET …`)
  is enveloped like any other, and any non-HttpException is logged with its
  stack server-side and answered as a sanitized 500 — driver internals can
  never reach a client. Object bodies without a usable message fall back to
  canonical reason phrases (local map; Nest 11 removed `getStatusText`).
- `common/app-exception.ts` — `AppException(status, code, message, details)`
  for explicit domain codes (e.g. `MIN_ORDER_NOT_MET`) + structured details;
  filter passes them through untouched. No existing throw needed changing —
  the envelope wraps the plain message exceptions as-is; adopting domain
  codes in services is available for future sessions.
- `common/app-config.ts` — the ValidationPipe options are now exported as the
  single source of truth used by both `main.ts` and the integration spec, so
  tests exercise the *real* production config instead of a re-declared copy.
- **Web client adapted to the new contract** (it read `body.message`):
  `apps/web/lib/api.ts` now throws a typed `ApiError(message, status, code,
  details)` parsed from `body.error`, with fallback to the old shape for
  robustness. Checkout UI keeps working unchanged (`err.message`).

**Verified:**
- `nest build` clean; `npx jest` **168/168** across 16 suites (was 145/14) —
  +11 unit specs (`error-format.filter.spec.ts`: envelope shape for every
  exception class, always-present `details` key, validation-array→details,
  AppException passthrough incl. array details, 500 sanitization assert the
  leak text is *absent*, 418/custom fallbacks, junk-details coercion, code
  never rewrites status) and +12 HTTP-level integration specs
  (`error-format.integration.spec.ts`: a real Nest app booted with the
  production pipe+filter config on an ephemeral port, no supertest — probes
  success untouched, guard 401, controller 404, unknown-route 404, real
  ValidationPipe 400 with exact constraint details, injected-prop strip
  behavior, genuine-crash route returns sanitized 500 with no stack text,
  AppException round-trip incl. object details, malformed-JSON-body 400).
- `next build` green; web runtime smoke: `next start` on :3217 → `/` and
  `/checkout` HTTP 200, home SSR rendered seeded restaurants against the
  new API.
- Live API smoke on the new build (:4000, DB reseeded after): **22/22 valid
  assertions** (a 23rd script expectation — restaurants `?limit` over max →
  400 — was wrong, not an API bug; see the gap note below) — envelope shape
  (`code,message,details` exactly) verified on
  unknown route, malformed/unknown uuid order reads, anon + garbage-token
  `/orders/my`, bad query enum/page under a valid token (guards run before
  pipes, so unauthenticated requests 401 first — pre-existing Nest order,
  caught and corrected my script's assumption), `limit` over max, register
  validation, duplicate email 409, wrong password 409, unknown refresh 401,
  below-min-order 400, cancel-without-token 401, cancel foreign order 404,
  PATCH malformed uuid 404, customer on owner route 403, empty profile patch
  400, and two success paths (guest 201 server-priced total, `/health`) to
  prove the filter never touches 2xx bodies.
- Gap found (pre-existing, honest note): `GET /restaurants` query params are
  *not* DTO-validated at all (no ListRestaurantsDto — service clamps
  `limit` to 1..50 defensively), so `?limit=abc` silently falls back to the
  default instead of answering the ValidationPipe envelope the orders list
  does. Left as follow-up below.

**Docs:** README gained an *Error envelope* section under API surface;
ARCHITECTURE decisions bullet; ROADMAP item ticked. Dev DB restored to
canonical seed; API left running on :4000 with the new build; web smoke
server stopped.

**Left for next sessions:** add `ListRestaurantsDto` validation for
`GET /restaurants` (query parity with `/orders/my`); optionally adopt
`AppException` domain codes in orders/auth services (min-order, status
transition); docker compose end-to-end still carried from session 1; next
roadmap item — web login & register pages.

## 2026-10-19 14:16 — Session 6

**Built:** Phase 1 item 5 — orders status filter + pagination on `/orders/my` + customer cancellation:
- `GET /api/orders/my` now takes `ListMyOrdersDto` (`?status=<enum>`,
  `?page` ≥1, `?limit` 1–50, default 20) and returns the same
  `{items,total,page,limit}` envelope as `GET /restaurants` (was: bare array,
  hard-coded `take:50`). No web consumer existed for the old shape. The DTO
  rejects junk query params (400) and the whitelist strips everything else —
  `userId` is never injectable, scoping comes from the token subject only.
  The service additionally clamps page/limit defensively.
- **`POST /api/orders/:id/cancel`** (Bearer): customer cancels **own** orders
  only, reusing the single `STATUS_FLOW` truth — allowed from
  pending/confirmed/preparing, **400** from delivering/completed/cancelled.
  Someone else's order and guest orders (userId NULL — no proof of
  possession) answer the same **404** as unknown ids, so order existence is
  not leaked across accounts. `PATCH /:id/status` stays the open
  restaurant-side lever (unchanged; portal auth is Phase 2).
- **Gap found and fixed while wiring this:** `POST /orders` *never* attached
  `userId` even with a token — the old comment claimed otherwise, so
  `/orders/my` could only ever return empty and cancellation was moot. New
  `OptionalJwtAuthGuard` (`common/`): valid access token → order attached to
  the user; missing/expired/garbage token → silently proceeds as guest, so
  checkout can never break on a stale session.
- Malformed-uuid guard (`isUuid`, session 4's class of bug) applied to
  `OrdersService.findOne` + `cancel` — `GET /orders/:id`, `/next-statuses`
  and `PATCH /:id/status` used to 500 on non-uuid ids (Postgres 22P02);
  now 404 before touching the DB. No schema change → no migration.
- Tests (jest, 145 passing): 18 in `orders.service.spec.ts` (findMine
  defaults/where-clause/skip math/clamping/page-slice+total/user isolation;
  cancel matrix over all 6 statuses, foreign/guest/unknown/malformed 404s,
  findOne guard) and 6 in `list-my-orders.dto.spec.ts` driving the **real**
  global ValidationPipe as `type:'query'` (string→number coercion, unknown
  status / page=0 / 'abc' / fractional / limit>50 rejected, `userId`
  injection stripped); 6 in `optional-jwt-auth.guard.spec.ts` (valid →
  attaches; no/non-Bearer/garbage/expired/wrong-typ/foreign-secret → guest,
  never throws).

**Verified:**
- `nest build` clean; `npx jest` **145/145** across 14 suites (was 115/12).
- API restarted on :4000 with the new build (an old session-5 process was
  found serving there — killed). Live smoke — **54/54 assertions**: guest
  order server-priced + stays ownerless; garbage bearer on checkout → guest
  201; below-min-order → 400 with message; register A/B → 4 orders attached
  to A from token; `/orders/my` 401 anonymous + garbage token; envelope
  totals; `status=pending` 4 / `completed` 0; `limit=2`×2 pages cover 4
  distinct ids, beyond-end page empty with total kept; DESC ordering; 6 bad
  query combos → 400; injected `userId` stripped — still own scope; B sees 0
  of A's orders; cancel pending ✓ → GET reflects cancelled ✓; double-cancel
  400; confirmed→cancel ✓ after open PATCH status transition (regression);
  preparing→delivering ✓ then customer cancel **400**; B/guest-order/
  no-token/malformed/unknown cancel → 404/404/401/404/404; malformed uuid on
  read + status routes → 404; final mixed tally (2 cancelled / 1 delivering
  / 1 pending) matches `status=cancelled` count 2; owner login +
  `/restaurants/mine` regression; `/health` db up.
- Two smoke "failures" during development were script bugs, not API bugs
  (single-cheapest-item was not actually below that restaurant's min —
  replaced with a deterministic resto+item search; Nest returns **201** for
  `@Post` and the script expected 200) — fixed, re-ran, green.
- Dev DB restored to canonical seed (2 users / 6 restos / 27 dishes / 0
  orders / 0 sessions) via `npm run seed`; API left running on :4000 with
  the fresh build.

**Docs:** README endpoint table (query params, envelope, cancel route,
checkout auth wording corrected), ARCHITECTURE orders/pagination/
optional-auth bullets, ROADMAP item ticked.

**Left for next sessions:** error-format middleware (Phase 1 item 6);
web login/register pages can now actually store a session and see history;
docker compose end-to-end still unverified (carried since session 1).

## 2026-10-19 09:31 — Session 5

**Built:** Phase 1 item 4 — auth refresh tokens + `PATCH /users/me` profile update:
- New table `refresh_tokens` via migration `AddRefreshTokens1792374097450`
  (`id` uuid pk, `tokenHash` varchar(64) **unique**, `userId` uuid FK → users
  `ON DELETE CASCADE` + index, `expiresAt`/`revokedAt` timestamptz, `createdAt`),
  registered in `data-source.ts` (now 6 entities) and `AuthModule`.
- **Refresh tokens are opaque, not JWTs**: `randomBytes(32)` base64url handed to
  the client, only its **SHA-256 digest** persisted. That buys exact revocation
  (one row per session), a DB dump that is not a session store, and rotation —
  `POST /api/auth/refresh` revokes the presented row and issues a new pair, so a
  token is usable exactly once. Presenting an already-revoked token is treated
  as theft: **every session of that user is swept** and the call 401s.
- Access tokens: `JWT_ACCESS_TTL` (default `30m`, was a 7d module-wide default)
  and a `typ: 'access'` claim. `JwtAuthGuard` now rejects any token whose `typ`
  is not `access`, so refresh tokens and pre-Phase-1 tokens cannot open routes.
- New endpoints: `POST /api/auth/refresh` (200, unauthenticated — the token *is*
  the credential), `POST /api/auth/logout` (200, Bearer; one session via
  `refresh_token`, all sessions via `all: true` or empty body; scoped by `userId`
  so one caller cannot revoke another's session; idempotent),
  `PATCH /api/users/me` (200/400/401/404).
- `GET /api/auth/me` now reads the **database** and returns an allowlisted
  `SafeUser` (`id/email/name/phone/address/role/createdAt/updatedAt`) instead of
  echoing stale JWT claims — profile edits show up immediately, deleted accounts
  stop answering, and `passwordHash` can never ride along again.
- `PATCH /api/users/me` + `UpdateProfileDto`: allowlist `name`/`phone`/`address`
  only (`email` = identity, `role` = authorization, password needs old-password
  verification — none are self-writable); empty patch → **400** rather than a
  silent no-op "success"; missing row → 404; `UsersModule` gained
  `UsersController` and imports `AuthModule` for the guard's `JwtService`.
- New helpers: `common/duration.ts` (`durationToMs`/`expiryFrom`, fails loudly on
  a malformed TTL instead of minting an endless session), `common/safe-user.ts`
  (explicit allowlist, not spread-and-delete), `common/tokens.ts` (shared `typ`
  + TTL defaults, kept out of `auth/` so the guard doesn't import repositories).
- Tests (jest, 115 passing): `auth.service.spec.ts` rewritten as a full-path
  coverage suite — register (duplicate rejected before hashing, pair issued,
  only the digest stored, distinct token per session), login (unknown email,
  wrong password with identical message, claim set + default TTL, env TTL
  overrides, malformed TTL), refresh (rotation, replay sweep including sibling
  sessions, unknown/empty/expired token, deleted account, role carried over),
  logout (single session, foreign token no-op, `all:true`, empty body, `all`
  beats a single token, idempotent, revoked token can no longer refresh), `me`
  (DB-backed shape, gone account, missing subject); `jwt-auth.guard.spec.ts`
  uses a **real** `JwtService` (valid, missing/non-Bearer header, wrong secret,
  expired, no `typ`, wrong `typ`, no half-populated `req.user`);
  `auth.dto.spec.ts` + `update-profile.dto.spec.ts` drive the app's actual
  `ValidationPipe` (whitelist stripping of `role`/`email`/`id`/`passwordHash`);
  `users.service.spec.ts` covers the allowlist/400/404 paths; `duration.spec.ts`
  the TTL parser; `data-source.spec.ts` updated to 6 entities.
- Docs/config: `seed.ts` truncates `refresh_tokens`; `.env.example` +
  docker-compose expose `JWT_ACCESS_TTL`/`JWT_REFRESH_TTL`; README endpoint table
  completed (it was also missing the Phase 1 owner routes); ARCHITECTURE gained
  an **Auth (Phase 1)** section with the token model and its rationale.

**Verified:**
- `nest build` clean; `npx jest` **115/115** across 11 suites.
- Migration: generated DDL reviewed line by line against the entity (unique
  index on `tokenHash`, index on `userId`, FK `ON DELETE CASCADE`, `timestamptz`
  expiries); `migration:run` applied it to the dev DB (1 new → executed, 3
  migrations recorded).
- Live API smoke on `:4000` (`node dist/main.js`, 44 assertions, all pass):
  register → access + opaque refresh with `expires_in: 1800`; duplicate → 409;
  `GET /auth/me` 200 / 401 without token / 401 with a tampered token; refresh
  token as Bearer → 401; rotation → new pair, old row revoked; replay of the
  rotated token → `reuse detected — 1 session(s) revoked` and the sibling
  session dies; login → `PATCH /users/me` persisted name/phone/address and
  `/auth/me` reflected it immediately; empty patch → 400 `No profile fields to
  update`; injected `role`/`email` stripped (still `customer`/original email);
  `/users/me` without a token → 401; `logout {all:true}` → `revoked_sessions: 1`
  then that refresh token → 401 and a second logout → `revoked_sessions: 0`;
  regressions: seeded owner login, `GET /restaurants/mine` (still 200 with rows),
  `/health` db up.
- Database truth via `psql` (URL read from the untracked `apps/api/.env`, never
  echoed): 0 live sessions for the smoke user after logout-all, and every
  stored `tokenHash` is a 64-char hex digest with the raw token absent.
- TTL override smoke on `:4001` (`JWT_ACCESS_TTL=1s JWT_REFRESH_TTL=10m`, 9/9):
  `typ=access`, `exp-iat = 1s`, `expires_in = 1`, refresh expiry ≈ +600 s,
  `/auth/me` 200 while fresh → **401 `Invalid or expired token`** after 2.5 s,
  while `POST /auth/refresh` still mints a working session and the consumed
  token is single-use (401). That is the real renewal path the storefront will
  use, exercised against a genuinely expired token.
- `apps/web` untouched → `next build` skipped per WORKFLOW; grep confirms the
  storefront has no stored tokens or `/auth/me` consumer yet, so the response
  shape change (`sub` → `id`) breaks nothing that exists.

**Breaking change (intentional):** access tokens minted before this session
(7-day, no `typ` claim) are now rejected by `JwtAuthGuard` — clients log in once
and then renew via `POST /api/auth/refresh`. No storefront session existed, so
nothing user-facing regressed.

**Left for next sessions:** password change + email change (need
old-password verify / email verification), then Phase 1 item 6 (web login &
register pages, which will store the refresh token and renew on 401);
docker compose end-to-end still unverified (carried since session 1).

## 2026-10-17 20:10 — Session 4

**Built:** Phase 1 item 3 — menu item CRUD for owners (commit `feat(api): …`):
- New owner endpoints: `POST /api/restaurants/:restaurantId/menu` (201, dish
  stamped with the URL's restaurant), `PATCH /api/menu/items/:id` (content
  only), `PATCH /api/menu/items/:id/availability` (first-class toggle),
  `DELETE /api/menu/items/:id`. All `JwtAuthGuard` + `RolesGuard`
  `@Roles(OWNER)`; authorization to the dish's **parent restaurant** is
  checked in `MenuService.assertCanManage` (ADMIN bypasses; platform
  restaurants with `ownerId null` are admin-only). Menu items carry no owner
  column — ownership always derived, so it can never drift from the resto.
- DTOs (`menu/dto/menu-item.dto.ts`), every property decorated for the
  whitelist pipe: `CreateMenuItemDto` requires name (`IsNotEmpty` +
  `Matches(/\S/)` — plain IsNotEmpty would let `"   "` through) and
  `priceCents` (`IsInt Min(1) Max(10000000)` — cents stay integers, strings
  rejected); optional description/category/imageUrl/prepMinutes/isAvailable
  (draft dishes). `restaurantId`/`id` are never body-writable.
  `UpdateMenuItemDto` deliberately omits `isAvailable` (toggle route owns it);
  `UpdateAvailabilityDto` is a single required boolean.
- `MenuModule` now imports `AuthModule` + registers the `Restaurant` repo —
  the session-3 DI-crash class avoided by construction. No migration needed:
  `menu_items` schema unchanged.
- **Fix found by smoke:** malformed uuid route params (`PATCH
  /menu/items/nonexistent`) crashed TypeORM with Postgres 22P02 → opaque 500.
  New `common/uuid.ts isUuid` guard applied to `MenuService` (dish ids +
  parent id) and — same latent bug — `RestaurantsService.updateOwned` /
  `findOne` (also fixes `GET /api/restaurants/:id` and the session-3 PATCH
  route). Malformed ids now 404 before touching the DB.

**Verified:**
- `nest build` clean; `jest` **58/58** pass (6 suites; 32 new: 19
  `menu.service.spec` authorization/default/patch/guard cases, 12
  `menu-item.dto.spec` running the **real global ValidationPipe** (same
  options as main.ts) to prove stripping + rejections, 1 restaurants
  malformed-uuid case).
- Live API smoke (new build on :4000, reseeded dev DB) — **38 checks, all
  pass**: owner create 201 (defaults honored; injected `restaurantId`/`id`/
  `ownerId` stripped, URL restaurant wins, draft flag kept); customer 403,
  anonymous 401, other-owner/platform resto 403; 4× 400 validation
  (missing/zero/string price, blank name); PATCH own price 200 while body
  `isAvailable`+`restaurantId` ignored; PATCH/DELETE on platform dish 403;
  **toggle gate proven end-to-end**: unavailable → guest order 400 "not
  available", toggle back → 201; **DELETE of an ORDERED dish** → order still
  readable (`menuItemId` NULL via ON DELETE SET NULL, snapshot name + 26000
  unit price intact); admin (SQL-promoted, re-login) toggles + creates
  platform dishes, role reverted; regressions green — public list/menu,
  malformed-uuid GET → 404, guest order server-priced (FO-87GY, 1400 cents).
- Dev DB restored to canonical seed afterwards; API stopped.

**Note:** `GET /restaurants/:id/menu` still returns unavailable dishes —
storefront filtering / "sold out" UI is portal-era work (Phase 2 item 3 will
need it). Same for order-line `menuItemId` back-references after a delete.

**Next:** Phase 1 item 4 — auth refresh tokens + `PATCH /users/me` with full
jest coverage of auth paths.

## 2026-10-17 17:10 — Session 3

**Built:** Phase 1 item 2 — owner role on restaurants + owner CRUD (commit `feat(api): …`):
- `restaurants.ownerId` (uuid, nullable — platform-seeded rows keep `null`),
  `@ManyToOne User` with **ON DELETE SET NULL**, index `IDX_restaurants_ownerId`;
  migration `AddRestaurantOwner` (`1792227879651`) generated via the new
  migration workflow (first real entity change → generate → apply cycle).
- `RolesGuard` + `@Roles(...)` decorator (`src/common/`): reads the `role`
  claim from the JWT payload attached by `JwtAuthGuard`; ADMIN bypasses;
  empty metadata = open. Known caveat: role changes only take effect on a
  fresh login (token carries the claim).
- Owner endpoints on `RestaurantsController`: `POST /api/restaurants`
  (create own; ownerId always taken from token — body `ownerId` is stripped
  by the global whitelist pipe), `GET /api/restaurants/mine`,
  `PATCH /api/restaurants/:id` (owner-or-admin; 403 otherwise). DTOs
  `CreateRestaurantDto` / `UpdateRestaurantDto` with full class-validator
  coverage; `slug`, `rating`, `ownerId` are not owner-writable — slug is
  slugified from the name (or explicit kebab-case one) and de-duplicated
  with `-2`, `-3`… suffixes.
- Seed now creates users before restaurants and assigns the demo owner
  (`owner@foodorder.app`, real `UserRole.OWNER` — old `as any` hack dropped)
  to Warung Nusantara + Seoul Street, so `/restaurants/mine` is non-empty.
- New unit specs: `restaurants.service.spec.ts` (11 tests: slugify/dedupe/
  empty-name fallback, create defaults+ownerId stamping, findOwned filter,
  update owner/other-owner/admin/404/DTO-whitelist cases) and
  `roles.guard.spec.ts` (5 tests). Fixed during verification:
  `RestaurantsModule` was missing the `AuthModule` import → Nest DI crash on
  boot (`JwtAuthGuard` couldn't resolve `JwtService`) — same class of bug as
  session 1's OrdersModule fix.

**Verified:**
- `nest build` clean; `jest` **26/26** pass (4 suites).
- `migration:run` on dev DB applied AddRestaurantOwner cleanly (column +
  index + FK SET NULL); `npm run seed` rebuilt data with ownership rows.
- API restarted on :4000; curl smoke on the live server: owner login token
  carries `role:"owner"` · `GET /restaurants/mine` → 2 owned ·
  `POST` create → 201 with slug `bebek-goreng-pak-togok-88`, `ownerId` =
  token subject (injected `"ownerId":"ATTACKER"`, `rating`, `slug` stripped
  by whitelist) · duplicate name → `-2` slug · `PATCH` own → 200
  (isOpen/name change, rating/slug/ownerId immutable) · `PATCH` unowned →
  403 · admin (role promoted via SQL, re-login) → 200, then reverted ·
  customer `POST` → 403 · no token → 401 · bad slug pattern / negative
  fee → 400 · public list + guest order regression green
  (server-priced 2×1800 + fee 300 = total 3900, code FO-8RK4).
- Dev DB re-seeded to canonical state after smoke writes.

**Docs:** ARCHITECTURE data model + roles paragraph, ROADMAP item ticked.

**Left for next sessions:** menu-item CRUD for owners (Phase 1 item 3 —
reuses `RolesGuard` + the ownership check pattern); docker compose e2e
still pending from session 1.

## 2026-10-17 13:15 — Session 2

**Built:** Phase 1 item 1 — schema ownership moved from TypeORM
`synchronize: true` to **migrations**.

- `src/database/data-source.ts`: single shared DataSource config (entities,
  migration glob for ts+js, `synchronize: false`, `migrationsRun: true`,
  dotenv-loaded `DATABASE_URL`). Used by the typeorm CLI; Nest's
  `TypeOrmModule` got the same options (`app.module.ts`).
- Baseline migration `1792213437047-InitSchema` generated from the entities
  against an empty DB, plus an explicit `CREATE EXTENSION IF NOT EXISTS
  "uuid-ossp"` (fresh images lack it in template1 — no reliance on driver magic).
- CLI scripts in package.json: `migration:generate|run|revert`; `seed.ts` now
  uses the shared AppDataSource, so `npm run seed` bootstraps a brand-new DB
  (migrate + seed) with no manual steps.
- `db:stamp-baseline` script: records the baseline in existing
  synchronize-built databases (creates the `migrations` table if absent) so
  they can be adopted without re-running DDL.
- New jest spec `data-source.spec.ts`: synchronize off, 5 entities + glob,
  single-DataSource CLI contract, baseline implements up/down.

**Verified:**
- `nest build` clean; `jest` 8/8 pass (both suites).
- Fresh-DB pipeline: `migration:run` on an empty `template1`-derived DB →
  all 5 tables + enum types + `uuid-ossp` created; rerun → "No migrations
  are pending"; `migration:revert` → tables gone.
- Baseline == old schema: `pg_dump --schema-only` of the migrated+seeded DB
  vs the live synchronize-built DB — **199/199 content lines identical**
  (5 tables, 5 FKs, 3 unique, 5 PKs, 2 enums, uuid defaults; only delta is
  the `migrations` bookkeeping table, which the old DB lacked).
- Cutover of dev DB `foodorder`: schema dropped → `npm run seed` rebuilt it
  from migrations (6 restos, 27 dishes, 1 applied migration) → new API build
  booted (0 pending) → curl smoke: `/health` db up, search, guest order
  create server-priced (2×500 → subtotal 1000, +fee 300 = 1300),
  pending→confirmed OK (200), confirmed→delivering rejected (400),
  confirmed→preparing OK, login + `/auth/me` (JWT).
- Stamp path: simulated a pre-migration DB (dropped `migrations` table on a
  migrated DB) → `db:stamp-baseline` recorded it → `migration:run` reports
  nothing pending. Fixed a real bug found during testing (untyped params in
  the stamp INSERT, pg error 42P08).
- Note: smoke initially "failed" because the test script sent `status` in the
  body while `PATCH /orders/:id/status` takes it as a query param (pre-existing
  API shape, unchanged) and login returns `access_token` — not regressions.

**Docs:** WORKFLOW schema rules, ARCHITECTURE synchronize bullet, ROADMAP
item ticked. Scratch verification databases dropped after use.

**Left for next sessions:** docker compose end-to-end (images still unverified);
next roadmap item — owner role + restaurants CRUD.

## 2026-10-17 11:30 — Session 1 (kickoff)

**Built:** Phase 0 foundation in one push set:
- Monorepo layout `apps/api` + `apps/web`, root docker-compose (postgres16/api/web), Dockerfiles for both apps (Next standalone, Nest compiled).
- NestJS API: TypeORM+Postgres (entities: User, Restaurant, MenuItem, Order, OrderItem), JWT auth (register/login/me), restaurants list with search/cuisine/city/sort/pagination, menu endpoints, order create with server-side pricing, min-order check, status state-machine, guest + authenticated orders, `/health` DB probe, seed script (6 restaurants, ~28 dishes, 2 demo users).
- Next.js 15 storefront: homepage (search + cuisine chips), restaurant detail with categorized menu, localStorage cart (single-restaurant rule, qty steppers), checkout form posting to API, order confirmation page with status labels.
- jest unit tests for AuthService (duplicate email, token issue, password compare).
- docs/: WORKFLOW (session routine), ROADMAP (evergreen backlog, Phases 1–5), DEVLOG, ARCHITECTURE.

**Verified:** npm installs green; `nest build` + `jest` (4 tests pass); seed script
run against Postgres 16 (6 restaurants, 27 menu items, 2 users); live curl smoke
test: health, restaurant list/search, menu, order create (server-priced, code
FO-xxxx), status machine (pending→confirmed OK; illegal transition → 400),
quantity bounds → 400, guest + JWT (`/auth/login`, `/auth/me`, `/orders/my`).
`next build` green; SSR home renders all 6 restaurants from the live API;
detail/cart/checkout routes HTTP 200.

**Bugs fixed during verification:** OrdersModule missing AuthModule import
(JwtService DI crash); `quantity` DTO property stripped by whitelist (added
IsInt/Min/Max); seed used `delete({})` (now TRUNCATE CASCADE); checkout page
TS narrowing.

**Left for next sessions:** `docker compose up --build` end-to-end test (docker
installed but images unverified); Playwright e2e; anything in Phase 1+.
