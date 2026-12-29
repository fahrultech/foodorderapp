import { expect, test } from '@playwright/test';
import { execSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bearer, loginToken, timed } from '../helpers/fixtures';

const SITE_ORIGIN = 'http://localhost:3000';
const API_ORIGIN = 'http://localhost:4000/api';

test('publishes crawl controls, a restaurant sitemap, and restaurant-specific metadata', async ({
  page,
  request,
}) => {
  const listResponse = await request.get(`${API_ORIGIN}/restaurants`);
  expect(listResponse.ok()).toBeTruthy();
  const list = (await listResponse.json()) as {
    items: Array<{
      id: string;
      name: string;
      description: string | null;
      imageUrl: string | null;
    }>;
  };
  expect(list.items.length).toBeGreaterThan(0);

  const robotsResponse = await request.get('/robots.txt');
  expect(robotsResponse.ok()).toBeTruthy();
  const robots = await robotsResponse.text();
  expect(robots).toContain('User-Agent: *');
  expect(robots).toContain('Allow: /');
  expect(robots).toContain('Disallow: /dashboard');
  expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);

  const sitemapResponse = await request.get('/sitemap.xml');
  expect(sitemapResponse.ok()).toBeTruthy();
  const sitemap = await sitemapResponse.text();
  expect(sitemap).toContain(`<loc>${SITE_ORIGIN}/</loc>`);
  for (const restaurant of list.items) {
    expect(sitemap).toContain(
      `<loc>${SITE_ORIGIN}/restaurants/${restaurant.id}</loc>`,
    );
  }

  const restaurant = list.items[0];
  const restaurantUrl = `/restaurants/${restaurant.id}`;
  await page.goto(restaurantUrl);

  await expect(page).toHaveTitle(new RegExp(`^${restaurant.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} (?:—|\\|) FoodOrder$`));
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    restaurant.description || /.+/,
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${SITE_ORIGIN}${restaurantUrl}`,
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    new RegExp(restaurant.name),
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    'content',
    `${SITE_ORIGIN}${restaurantUrl}`,
  );
  if (restaurant.imageUrl) {
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      restaurant.imageUrl,
    );
  }
});

/**
 * SERVED crawl-guard (session 229, Phase 32 #4): `/driver/[orderId]`
 * (session 225) is a dynamic-shaped route living under the robots-disallowed
 * `/driver` prefix. This leg proves the coverage against the SERVED
 * robots.txt / sitemap.xml over HTTP — file reads prove nothing about what
 * crawlers actually receive (the item's explicit ground rule).
 *
 * Three guard layers plus the session-230 header layer, so a future private
 * surface cannot hide:
 * 1. the served Disallow set must EQUAL the exact prefix list robots.ts
 *    ships — adding a disallow (unreviewed) or dropping one (a silent
 *    exposure) fails here until this list moves consciously with it;
 * 2. every shipped private route SHAPE (incl. the dynamic `/driver/<uuid>`)
 *    must fall under a served prefix, and the public crawl surface must NOT
 *    (negative controls — a `/restaurants` creep fails both layers);
 * 3. the cross-surface invariant: no served sitemap <loc> may sit under any
 *    disallowed prefix — a page simultaneously advertised and disallowed
 *    contradicts itself, and the contradiction fails HERE, not in review;
 * 4. (session 230, Phase 33 #1) robots.txt is only ADVISORY — the same
 *    served prefixes must also answer the server-enforced `X-Robots-Tag:
 *    noindex, nofollow` header on the actual response (see layer 4 below).
 */
test('robots disallows the EXACT shipped prefix list and no disallowed shape leaks into the sitemap', async ({
  request,
}) => {
  const robotsResponse = await request.get('/robots.txt');
  expect(robotsResponse.ok()).toBeTruthy();
  const robots = await robotsResponse.text();

  // The SERVED Disallow: values — the wire's, not the file's.
  const disallows = robots
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^disallow:/i.test(line))
    .map((line) => line.slice('disallow:'.length).trim());

  // The EXACT prefix list apps/web/app/robots.ts ships. (Served order is
  // Next's own; the compare is order-insensitive.)
  expect([...disallows].sort()).toEqual([
    '/account',
    '/addresses',
    '/admin',
    '/checkout',
    '/dashboard',
    '/driver',
    '/favorites',
    '/login',
    '/orders',
    '/register',
  ]);
  expect(new Set(disallows).size).toBe(disallows.length); // no duplicates

  // Path-boundary prefix coverage: '/driver' covers '/driver/x', never a
  // hypothetical '/driverx'.
  const coveredBy = (path: string): string | undefined =>
    disallows.find(
      (prefix) =>
        path === prefix ||
        path.startsWith(`${prefix.replace(/\/$/, '')}/`),
    );

  const UNKNOWN_UUID = '00000000-0000-0000-0000-000000000000';
  // The increment's subject first, then every shipped private shape.
  for (const shape of [
    `/driver/${UNKNOWN_UUID}`, // session-225 detail — the item's subject
    '/account',
    '/addresses',
    '/admin',
    '/checkout',
    '/dashboard',
    '/dashboard/menu',
    '/favorites',
    '/login',
    '/orders/my',
    `/orders/${UNKNOWN_UUID}`,
    '/register',
  ]) {
    expect(coveredBy(shape), `served robots must disallow ${shape}`).toBeDefined();
  }

  // Negative controls: the public crawl surface must stay un-disallowed.
  for (const publicShape of [
    '/',
    '/map',
    `/restaurants/${UNKNOWN_UUID}`,
  ]) {
    expect(coveredBy(publicShape), `${publicShape} must stay crawlable`).toBeUndefined();
  }

  // Cross-surface invariant — the "cannot hide" half: every served
  // sitemap <loc> lives OUTSIDE every disallowed prefix.
  const sitemapResponse = await request.get('/sitemap.xml');
  expect(sitemapResponse.ok()).toBeTruthy();
  const sitemap = await sitemapResponse.text();
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (match) => match[1],
  );
  expect(locs.length).toBeGreaterThan(0); // vacuity veto: the feed is real
  for (const loc of locs) {
    const { pathname } = new URL(loc);
    expect(
      coveredBy(pathname),
      `sitemap <loc> ${loc} leaks a disallowed prefix`,
    ).toBeUndefined();
  }

  // Layer 4 (session 230, Phase 33 #1): the header half of the crawl guard.
  // The probe set RIDES the served disallow list parsed above — NOT a second
  // literal — so a prefix robots.ts ships without a matching next.config.mjs
  // headers() rule fails HERE on the wire, whatever the config file says.
  // (Both sides single-source app/../lib/private-routes.mjs, so the missing
  // -header shape is itself sabotage-caught only this way — which is the
  // point: this layer proves it REACHES THE WIRE, not that two files agree.)
  for (const probe of [
    ...disallows,
    // Sub-shapes prove the ':path*' suffix matching, not just the bare
    // prefix — the session-225 detail route is the whole reason.
    `/driver/${UNKNOWN_UUID}`,
    '/dashboard/menu',
    '/orders/my',
    `/orders/${UNKNOWN_UUID}`,
  ]) {
    const probeResponse = await request.get(probe);
    expect(
      probeResponse.headers()['x-robots-tag'],
      `served ${probe} must carry the noindex header`,
    ).toBe('noindex, nofollow');
  }
  // Creep veto: the public crawl surface must NOT carry the header — a
  // headers() source that accidentally shadows `/` or `/restaurants` would
  // noindex the storefront itself.
  for (const publicShape of ['/', '/map', `/restaurants/${UNKNOWN_UUID}`]) {
    const probeResponse = await request.get(publicShape);
    expect(
      probeResponse.headers()['x-robots-tag'],
      `${publicShape} must stay crawlable — no robots-header creep`,
    ).toBeUndefined(); // headers() map yields undefined for absent keys
  }
});

/**
 * Crawl-surface ORIGIN contract (session 233, Phase 33 #4).
 *
 * DECISION: `Host: http://localhost:3000` is a SUPPORTED contract, not
 * test-environment leakage. It is the documented fallback of siteUrl()
 * (apps/web/lib/site.ts: NEXT_PUBLIC_SITE_URL -> its URL origin; the
 * fallback answers for unset/empty/garbage/non-http values), the same
 * literal .env.example ships, and the same origin every pre-existing pin
 * in this spec has always ridden (Sitemap: line, <loc>, canonical,
 * og:url). The CI e2e job and the Playwright webServer set the env key
 * NOWHERE, so the suite's single provided origin IS that fallback —
 * pinned mechanically by e2e/site-origin.test.mjs on the CI
 * ops-selftests line.
 *
 * Derivation wire truth (session-233 three-arm live probes on this repo;
 * the bake asymmetry they caught was CLOSED by session 234 — robots.ts
 * now declares force-dynamic, the sitemap's own precedent, so the build
 * marks `ƒ /robots.txt` and no crawl URL bakes at build time anymore):
 *  - EVERY absolute crawl URL — the robots Host:/Sitemap: lines, the
 *    sitemap <loc> entries, the page canonical/og:url — derives from
 *    siteUrl() at REQUEST time; a runtime-only NEXT_PUBLIC_SITE_URL
 *    override moves all surfaces together (re-proven live on the
 *    flipped build: a :3100 boot carrying ONLY the runtime env served
 *    robots.txt AND sitemap.xml on the override origin);
 *  - a garbage value (`"not a url"`) falls back silently to the
 *    documented origin with HTTP 200 — no crash, no leak (guards in
 *    lib/site.ts, now evaluated per request and pinned mechanically in
 *    e2e/site-origin.test.mjs);
 *  - PRE-FLIP HAZARD, kept on record: while robots was a STATIC
 *    metadata route (`○ /robots.txt`, prerendered body under
 *    .next/server/app), a build-clean + runtime-only override answered
 *    robots.txt on the fallback while sitemap <loc> followed the
 *    runtime value — split-brained surfaces. The deploy contract was
 *    "set NEXT_PUBLIC_SITE_URL at BUILD time"; that moment is now
 *    unified and the contract relaxed.
 *
 * So the leg pins BOTH halves:
 *  1. the literal fallback origin the test env runs on (loud red if the
 *     suite ever gains an override or a second origin without a decision);
 *  2. the env-agnostic cross-surface invariant a crawler actually depends
 *     on: exactly one origin-clean Host: line; its Sitemap: URL names this
 *     origin's /sitemap.xml; every served <loc> and the restaurant-page
 *     canonical/og:url share that same origin. A future origin flip that
 *     moves ALL surfaces together keeps passing; the first surface left
 *     behind fails HERE.
 */
test('robots Host:/Sitemap: lines and every served absolute crawl URL share the one supported origin', async ({
  request,
}) => {
  const robotsResponse = await request.get('/robots.txt');
  expect(robotsResponse.ok()).toBeTruthy();
  const robots = await robotsResponse.text();

  const directiveValues = (directive: string): string[] =>
    robots
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) =>
        line.toLowerCase().startsWith(`${directive.toLowerCase()}:`),
      )
      .map((line) => line.slice(directive.length + 1).trim());

  // (1) EXACTLY one Host: and one Sitemap: line — the toContain pins of
  // the older legs could not see a duplicate; the shape rides here.
  const hosts = directiveValues('Host');
  const sitemaps = directiveValues('Sitemap');
  expect(hosts.length, 'served robots.txt must carry exactly one Host: line').toBe(1);
  expect(sitemaps.length, 'served robots.txt must carry exactly one Sitemap: line').toBe(1);
  const host = hosts[0];

  // (2) The test/CI env answers the documented fallback origin.
  expect(host).toBe(SITE_ORIGIN);

  // (3) The value is an ORIGIN: parses, http(s), path-free —
  // origin-equality vetoes a trailing slash or leaked path in one move.
  const hostUrl = new URL(host);
  expect(['http:', 'https:']).toContain(hostUrl.protocol);
  expect(hostUrl.origin, 'Host: must be origin-clean (scheme://host[:port])').toBe(host);

  // (4) The Sitemap: URL rides the same origin and names the real route.
  const sitemapLine = new URL(sitemaps[0]);
  expect(sitemapLine.origin).toBe(host);
  expect(sitemapLine.pathname).toBe('/sitemap.xml');

  // (5) Cross-surface invariant: every served sitemap <loc> lives on the
  // Host: origin — both now request-time derived (robots flipped
  // force-dynamic in session 234; pre-flip this pair was the split-brain
  // detector, baked-vs-live values).
  const sitemapResponse = await request.get('/sitemap.xml');
  expect(sitemapResponse.ok()).toBeTruthy();
  const locs = [
    ...(await sitemapResponse.text()).matchAll(/<loc>([^<]+)<\/loc>/g),
  ].map((match) => match[1]);
  expect(locs.length).toBeGreaterThan(0); // vacuity veto: the feed is real
  for (const loc of locs) {
    expect(
      new URL(loc).origin,
      `<loc> ${loc} leaves the robots Host: origin`,
    ).toBe(host);
  }

  // (6) The page-metadata side of the same derivation: a restaurant
  // page's canonical + og:url (request-derived, sitemap's class) must sit
  // on the advertised origin too. Raw HTML here — the first leg already
  // pins their DOM attribute VALUES against the literal SITE_ORIGIN.
  const listResponse = await request.get(`${API_ORIGIN}/restaurants`);
  expect(listResponse.ok()).toBeTruthy();
  const list = (await listResponse.json()) as { items: Array<{ id: string }> };
  expect(list.items.length).toBeGreaterThan(0);
  const restaurantPath = `/restaurants/${list.items[0].id}`;
  const html = await (await request.get(restaurantPath)).text();
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  const ogUrl = html.match(/<meta property="og:url" content="([^"]+)"/)?.[1];
  expect(canonical, 'restaurant page must ship a canonical link').toBeTruthy();
  expect(ogUrl, 'restaurant page must ship og:url').toBeTruthy();
  expect(
    new URL(canonical as string).origin,
    `canonical ${canonical} leaves the Host: origin`,
  ).toBe(host);
  expect(new URL(canonical as string).pathname).toBe(restaurantPath);
  expect(
    new URL(ogUrl as string).origin,
    `og:url ${ogUrl} leaves the Host: origin`,
  ).toBe(host);
});

/**
 * SERVED sitemap lastmod (session 235, Phase 34 #2).
 *
 * Crawlers weigh <lastmod> above changefreq hints, and session 233's probe
 * dump proved the feed shipped NONE anywhere. DECISION: restaurant entries
 * carry their own row stamp (the list payload always ships `updatedAt`, and
 * Next's serializer passes a string through VERBATIM — so the wire ISO is
 * byte-identical to what the API answered); the two static entries
 * (`/`, `/map`) ship NO lastmod — their content moves with deploys, not row
 * writes, so a fabricated constant or a max-of-rows proxy would over-claim
 * freshness, and none beats wrong.
 *
 * Harness doctrine: workers=1 + both reads back-to-back inside this test,
 * so no other spec can mutate a restaurant row between them (a review POST
 * bumps the row stamp — every such spec sorts BEFORE or AFTER, never
 * between). Values are PAIRED against the live API payload, never literals:
 * `updatedAt` drifts with any mutation, and a literal pin would encode
 * seed state into the suite.
 *
 * Session 237 adds an in-process snapshot to the sitemap fetch — INERT IN
 * THIS SUITE BY CONSTRUCTION: the web boot sets SITEMAP_TTL_SEC=0
 * (playwright.config.ts, pinned by boot-env-contract.test.mjs), so every
 * served feed here is a live page walk. The snapshot/outage arms live in the
 * session-237 live smoke (scratch boots with real TTLs, incl. the recovery
 * re-store and the stale-SERVED rung).
 */
test('served sitemap pairs every restaurant <loc> with its row stamp and ships none on the static entries', async ({
  request,
}) => {
  const listResponse = await request.get(`${API_ORIGIN}/restaurants`);
  expect(listResponse.ok()).toBeTruthy();
  const list = (await listResponse.json()) as {
    items: Array<{ id: string; updatedAt: string }>;
  };
  expect(list.items.length).toBeGreaterThan(0);

  const sitemapResponse = await request.get('/sitemap.xml');
  expect(sitemapResponse.ok()).toBeTruthy();
  const sitemap = await sitemapResponse.text();

  const blocks = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(
    (match) => match[1],
  );
  expect(blocks.length, 'sitemap ships url blocks').toBeGreaterThan(0);

  const tag = (block: string, name: string): string | undefined =>
    block.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];

  const lastmods = new Map<string, string | undefined>();
  let lastmodCount = 0;
  for (const block of blocks) {
    const loc = tag(block, 'loc');
    expect(loc, 'every <url> block carries a <loc>').toBeTruthy();
    const { pathname } = new URL(loc as string);
    expect(lastmods.has(pathname), `duplicate <loc> ${loc}`).toBe(false);
    const lastmod = tag(block, 'lastmod');
    if (lastmod !== undefined) {
      lastmodCount += 1;
      // Shape pin: ISO-8601 UTC with milliseconds — the serializer's
      // verbatim pass-through of the API's JSON date string.
      expect(
        lastmod,
        `<lastmod> on ${loc} is not an ISO-8601 UTC stamp`,
      ).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    }
    lastmods.set(pathname, lastmod);
  }

  // Vacuity veto: the feature must reach the wire at all, and it must
  // reach EVERY restaurant row — a silently-dropped field or a partial
  // map would otherwise pass the pairing loop unnoticed.
  expect(lastmodCount, 'sitemap must ship <lastmod> entries').toBeGreaterThan(0);
  expect(lastmodCount).toBe(list.items.length);

  // The pairing itself, against the payload read above — never a literal.
  for (const item of list.items) {
    const pathname = `/restaurants/${item.id}`;
    expect(
      lastmods.get(pathname),
      `<lastmod> for ${pathname} must equal the row's updatedAt`,
    ).toBe(item.updatedAt);
  }

  // Decision pin: the static entries carry nothing (their <url> blocks
  // exist — proven by the pairing's loc coverage elsewhere — just no stamp).
  expect(lastmods.has('/'), 'home entry present').toBe(true);
  expect(lastmods.get('/'), 'home entry must NOT carry <lastmod>').toBeUndefined();
  expect(lastmods.has('/map'), 'map entry present').toBe(true);
  expect(lastmods.get('/map'), 'map entry must NOT carry <lastmod>').toBeUndefined();
});

/**
 * BIDIRECTIONAL crawl-surface coverage (Phase 36 #5, session 246).
 *
 * The pre-existing legs pin SERVED SHAPES (disallow set equality, origin
 * cleanliness, no-leak cross-surface invariant, lastmod pairing) — but none
 * of them ENUMERATES: nothing caught "a new public page silently absent
 * from the feed" or "a feed entry advertising a page that is not public".
 * This test closes both directions, driven from two independent sources of
 * route truth plus the served feed:
 *
 *  1. STATIC SCAN of apps/web/app (dynamic-guard style): every `page.tsx`
 *     segment-walks to a route shape; every robots/sitemap/manifest metadata
 *     file maps to its URL. Route-modifier dirs (groups, private, intercept
 *     routes) LOUDLY refuse the naive scan instead of silently dropping.
 *  2. RUNTIME route list from the e2e webServer's own build output
 *     (.next/app-path-routes-manifest.json — the exact table `next start`
 *     serves; NEXT_DIST_DIR honored like next.config.mjs). Parity between
 *     the two halves is pinned first: a page present in source but not
 *     built (or vice versa) is a broken gate, not a crawl decision.
 *     (/_not-found is Next's internal injection — exempt, documented.)
 *  3. The SERVED /sitemap.xml — compared bidirectionally against the
 *     classification of the scan:
 *       forward: every public-feed page appears (statics literally, the
 *         restaurant detail shape once per LIVE API row, set-equal so a
 *         stale/extra advertisement fails too);
 *       reverse: every served <loc> matches a public-feed shape — a loc
 *         under any served Disallow prefix or naming a shell page is the
 *         "advertise what must not be" direction (session 229's no-leak
 *         invariant kept as the served-truth half, re-derived here from
 *         the CLASSIFICATION instead of a hand-listed shape set).
 *
 * CLASSIFICATION REGISTRY (the ratchet — every scanned page must fall in
 * exactly one bucket; a new unclassified page fails CI until it is placed,
 * and a stale registry entry whose page is gone fails too):
 *  - PUBLIC_FEED_PAGES / PUBLIC_FEED_DYNAMIC: genuinely public content —
 *    the home + map pages and every restaurant detail row. Must be
 *    advertised in the sitemap.
 *  - CRAWLABLE_SHELLS: /cart + /offline. DECISION (recorded, unchanged
 *    behavior): public URLs whose content is visitor-state or the PWA
 *    fallback — nothing a crawler should index and nothing it may
 *    discover, so they ride NEITHER the feed NOR the Disallow set. The
 *    shells stay crawlable on purpose (no robots change shipped here);
 *    the gate only pins that they are never advertised.
 *  - private: covered by a prefix in the SERVED robots.txt Disallow set
 *    (derived from the wire, not a literal, so robots.ts <-> private-routes
 *    drift cannot hide behind this half either).
 */
test('crawl coverage is bidirectional: every app-router page is classified and the served sitemap matches exactly', async ({
  request,
}) => {
  // ---- (1) static scan of the app router directory ----
  const webDir = resolve(__dirname, '../../apps/web');
  const appDir = join(webDir, 'app');
  const scannedPages = new Set<string>();
  const scannedMeta = new Set<string>();
  const walk = (dir: string, seg: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        // App Router modifiers change URL shape; the naive segment walk is
        // only valid without them. Refuse loudly instead of miscounting.
        expect(
          /^(?:\(.*\)|@.*|\..*)$/.test(entry.name),
          `route-modifier directory '${entry.name}' breaks this scan — extend it consciously`,
        ).toBe(false);
        walk(join(dir, entry.name), `${seg}/${entry.name}`);
        continue;
      }
      if (/^page\.[jt]sx$/.test(entry.name)) {
        scannedPages.add(seg === '' ? '/' : seg);
      } else if (/^robots\.[jt]s$/.test(entry.name)) {
        scannedMeta.add('/robots.txt');
      } else if (/^sitemap\.[jt]s$/.test(entry.name)) {
        scannedMeta.add('/sitemap.xml');
      } else if (/^manifest\.[jt]s$/.test(entry.name)) {
        scannedMeta.add('/manifest.webmanifest');
      }
    }
  };
  walk(appDir, '');
  expect(scannedPages.size, 'vacuity veto: the app scan found pages').toBeGreaterThan(0);

  // ---- (2) the runtime route table the webServer actually serves ----
  const distDir = join(webDir, process.env.NEXT_DIST_DIR || '.next');
  const manifestPath = join(distDir, 'app-path-routes-manifest.json');
  expect(
    existsSync(manifestPath),
    `dead gate: ${manifestPath} missing — the e2e webServer build output is not visible`,
  ).toBe(true);
  const routeManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, string>;
  const builtPages = new Set<string>();
  const builtMeta = new Set<string>();
  for (const [entry, route] of Object.entries(routeManifest)) {
    // Next injects a /_not-found page with no app-source counterpart.
    if (entry.endsWith('/page') && route !== '/_not-found') builtPages.add(route);
    if (entry.endsWith('/route')) builtMeta.add(route);
  }
  expect([...builtPages].sort(), 'runtime page routes == app-router static scan').toEqual(
    [...scannedPages].sort(),
  );
  expect([...builtMeta].sort(), 'runtime metadata routes == app-metadata static scan').toEqual(
    [...scannedMeta].sort(),
  );

  // ---- (3) classification registry (the ratchet) ----
  const PUBLIC_FEED_PAGES = new Set(['/', '/map']);
  const PUBLIC_FEED_DYNAMIC = new Set(['/restaurants/[id]']);
  const CRAWLABLE_SHELLS = new Set(['/cart', '/offline']);
  for (const stale of [...PUBLIC_FEED_PAGES, ...PUBLIC_FEED_DYNAMIC, ...CRAWLABLE_SHELLS]) {
    expect(scannedPages.has(stale), `registry entry '${stale}' has no page.tsx anymore`).toBe(true);
  }

  const robotsResponse = await request.get('/robots.txt');
  expect(robotsResponse.ok()).toBeTruthy();
  const disallows = (await robotsResponse.text())
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^disallow:/i.test(line))
    .map((line) => line.slice('disallow:'.length).trim());
  expect(disallows.length, 'vacuity veto: served robots ships Disallow lines').toBeGreaterThan(0);

  // Path-boundary prefix coverage (same matcher doctrine as session 229).
  const coveredBy = (path: string): string | undefined =>
    disallows.find(
      (prefix) =>
        path === prefix || path.startsWith(`${prefix.replace(/\/$/, '')}/`),
    );

  const classify = (route: string): string => {
    if (PUBLIC_FEED_PAGES.has(route)) return 'public-feed static';
    if (PUBLIC_FEED_DYNAMIC.has(route)) return 'public-feed dynamic';
    if (CRAWLABLE_SHELLS.has(route)) return 'crawlable shell';
    if (coveredBy(route)) return 'private';
    return 'UNCLASSIFIED';
  };
  for (const route of scannedPages) {
    expect(
      classify(route),
      `page '${route}' is UNCLASSIFIED: add it to PUBLIC_FEED_PAGES / PUBLIC_FEED_DYNAMIC / ` +
        'CRAWLABLE_SHELLS in this spec, or to lib/private-routes.mjs (Disallow + noindex)',
    ).not.toBe('UNCLASSIFIED');
    // No bucket may double-claim a route (shell registered but also
    // disallowed = one of the two lists moved without the other).
    const claims = [
      PUBLIC_FEED_PAGES.has(route),
      PUBLIC_FEED_DYNAMIC.has(route),
      CRAWLABLE_SHELLS.has(route),
      Boolean(coveredBy(route) && !PUBLIC_FEED_PAGES.has(route) && !PUBLIC_FEED_DYNAMIC.has(route) && !CRAWLABLE_SHELLS.has(route)),
    ].filter(Boolean).length;
    expect(claims, `page '${route}' is claimed by ${claims} buckets — one list is stale`).toBe(1);
  }

  // ---- (4) forward direction: every public-feed page is advertised ----
  const sitemapResponse = await request.get('/sitemap.xml');
  expect(sitemapResponse.ok()).toBeTruthy();
  const servedSitemap = await sitemapResponse.text();
  const locPaths = [...servedSitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (match) => new URL(match[1]).pathname,
  );
  expect(locPaths.length, 'vacuity veto: the served feed is real').toBeGreaterThan(0);

  for (const page of PUBLIC_FEED_PAGES) {
    expect(locPaths, `public page '${page}' missing from the served sitemap`).toContain(page);
  }

  const listResponse = await request.get(`${API_ORIGIN}/restaurants?limit=100`);
  expect(listResponse.ok()).toBeTruthy();
  const list = (await listResponse.json()) as { items: Array<{ id: string }>; total: number };
  expect(
    list.items.length,
    `probe limit exhausted (total ${list.total}) — raise the leg consciously, the feed's own ` +
      'walk is capped at MAX_PAGES x PAGE_LIMIT (SITEMAP_LIST_TRUNCATED sentinel)',
  ).toBe(list.total);
  const rowPaths = new Set(list.items.map((item) => `/restaurants/${item.id}`));
  const advertisedRestaurants = locPaths.filter((path) => path.startsWith('/restaurants/'));
  expect(
    [...new Set(advertisedRestaurants)].sort(),
    'sitemap restaurant <loc> set must EQUAL the live row set (no stale or extra ads)',
  ).toEqual([...rowPaths].sort());

  // ---- (5) reverse direction: every served loc matches a public-feed shape ----
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  for (const path of locPaths) {
    const detail = path.match(/^\/restaurants\/([^/]+)$/);
    const isPublicAd =
      PUBLIC_FEED_PAGES.has(path) || Boolean(detail && UUID_RE.test(detail[1]));
    expect(
      isPublicAd,
      `sitemap advertises '${path}' — matches no classified-public page shape ` +
        '(private/noindex leak, stale row, or a new page not yet classified)',
    ).toBe(true);
  }
  // Named shells + every scanned private page may never appear (the loops
  // above already veto this structurally; these messages document intent).
  for (const shell of CRAWLABLE_SHELLS) {
    expect(locPaths, `crawlable shell '${shell}' must stay un-advertised`).not.toContain(shell);
  }

  // ---- (6) served half of the shell decision: reachable, never noindexed
  // by the robots header (they are public URLs; adding a prefix later must
  // move this registry, not silently hide them from crawlers). ----
  for (const shell of CRAWLABLE_SHELLS) {
    const shellResponse = await request.get(shell);
    expect(shellResponse.status(), `shell '${shell}' must serve 200`).toBe(200);
    expect(
      shellResponse.headers()['x-robots-tag'],
      `shell '${shell}' carries an enforced noindex — reclassify it as private in ` +
        'lib/private-routes.mjs AND this registry (the feed half may not move alone)',
    ).toBeUndefined();
  }
});

/**
 * JSON-LD structured data (Phase 37 #1, session 247). The restaurant SSR
 * detail page embeds exactly ONE schema.org LocalBusiness/Restaurant node
 * built from the SAME GET /restaurants/:id payload the page renders
 * (server-only lib apps/web/lib/json-ld.ts). Every pin here cross-checks
 * the served script against a LIVE API read, never fixture literals, so it
 * survives seed edits and proves the wire rather than a re-implementation.
 * Decisions the pins enforce: JSON-LD mirrors raw DB rows (byte-identical
 * under EN/ID chrome), dead/outage pages ship no markup, and only
 * isAvailable dishes are listed.
 */

/** Mirrors apps/web/lib/json-ld.ts compareMenuDishes: (category, name, id)
 * ascending, null category first. Duplicated ON PURPOSE - the spec runs
 * outside the app module graph and must not import product code to test it. */
function sortedAvailable(items: any[]): any[] {
  return items
    .filter((m) => m.isAvailable)
    .sort((a, b) => {
      const ca = a.category ?? '';
      const cb = b.category ?? '';
      if (ca !== cb) return ca < cb ? -1 : 1;
      if (a.name !== b.name) return a.name < b.name ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    });
}

test('restaurant SSR HTML embeds one schema.org JSON-LD node mirroring the live payload', async ({
  page,
  request,
}) => {
  const listResponse = await request.get(`${API_ORIGIN}/restaurants`);
  expect(listResponse.ok()).toBeTruthy();
  const list = (await listResponse.json()) as { items: Array<{ id: string }> };
  expect(list.items.length).toBeGreaterThan(0);
  const row = list.items[0];

  const detailResponse = await request.get(`${API_ORIGIN}/restaurants/${row.id}`);
  expect(detailResponse.ok()).toBeTruthy();
  const detail = (await detailResponse.json()) as any;
  expect(
    sortedAvailable(detail.menuItems).length,
    'seed contract: the picked restaurant ships available dishes',
  ).toBeGreaterThan(0);

  const gotoResponse = await page.goto(`/restaurants/${row.id}`);
  expect(gotoResponse?.ok()).toBeTruthy();
  const scripts = page.locator('script[type="application/ld+json"]');
  await expect(scripts).toHaveCount(1);
  const scriptText = await scripts.first().innerHTML();
  const ld = JSON.parse(scriptText) as any;

  // ---- the LocalBusiness identity, payload-mirrored ----
  const canonicalUrl = `${SITE_ORIGIN}/restaurants/${row.id}`;
  expect(ld['@context']).toBe('https://schema.org');
  expect(ld['@type']).toEqual(['LocalBusiness', 'Restaurant']);
  expect(ld['@id']).toBe(`${canonicalUrl}#restaurant`);
  expect(ld.url).toBe(canonicalUrl);
  expect(ld.name).toBe(detail.name);
  for (const [field, value] of [
    ['description', detail.description],
    ['image', detail.imageUrl],
    ['servesCuisine', detail.cuisine],
  ] as Array<[string, string | null]>) {
    if (value) {
      expect(ld[field], `${field} must mirror the payload`).toBe(value);
    } else {
      expect(ld, `${field} must be ABSENT for a null payload value`).not.toHaveProperty(field);
    }
  }
  if (detail.address || detail.city) {
    expect(ld.address).toEqual({
      '@type': 'PostalAddress',
      ...(detail.address ? { streetAddress: detail.address } : {}),
      ...(detail.city ? { addressLocality: detail.city } : {}),
    });
  } else {
    expect(ld).not.toHaveProperty('address');
  }
  if (detail.latitude != null && detail.longitude != null) {
    expect(ld.geo).toEqual({
      '@type': 'GeoCoordinates',
      latitude: detail.latitude,
      longitude: detail.longitude,
    });
  } else {
    expect(ld).not.toHaveProperty('geo');
  }
  if (detail.ratingCount > 0) {
    expect(ld.aggregateRating).toEqual({
      '@type': 'AggregateRating',
      ratingValue: detail.rating,
      reviewCount: detail.ratingCount,
    });
  } else {
    expect(
      ld,
      'no aggregateRating without reviews - the page itself says "no reviews yet"',
    ).not.toHaveProperty('aggregateRating');
  }

  // ---- servesMenu: available dishes only, builder-deterministic order ----
  const expected = sortedAvailable(detail.menuItems);
  expect(ld.servesMenu['@type']).toBe('Menu');
  expect(ld.servesMenu['@id']).toBe(`${canonicalUrl}#menu`);
  const entries = ld.servesMenu.hasMenuItem as any[];
  expect(entries.map((e) => e.name)).toEqual(expected.map((m) => m.name));
  entries.forEach((entry, i) => {
    const src = expected[i];
    expect(entry['@type']).toBe('MenuItem');
    if (src.description) expect(entry.description).toBe(src.description);
    else expect(entry).not.toHaveProperty('description');
    if (src.imageUrl) expect(entry.image).toBe(src.imageUrl);
    // Integer cents FORMATTED to a decimal string - never re-derived.
    expect(entry.offers, `offer price must format cents exactly, dish ${src.name}`).toEqual({
      '@type': 'Offer',
      price: (src.priceCents / 100).toFixed(2),
      priceCurrency: 'USD',
    });
  });

  // ---- locale irrelevance (recorded decision) ----
  await page.context().addCookies([{ name: 'locale', value: 'id', url: SITE_ORIGIN }]);
  await page.goto(`/restaurants/${row.id}`);
  await expect(scripts).toHaveCount(1);
  expect(
    await scripts.first().innerHTML(),
    'JSON-LD mirrors raw rows, not the message catalog: it must be byte-identical under ID chrome',
  ).toBe(scriptText);
});

test('JSON-LD ships zero markup on dead pages and tracks availability plus hostile dish text live', async ({
  page,
  request,
}) => {
  // (1) DEAD branch: API-confirmed unknown uuid answers a HARD 404 (zero
  // loading.tsx boundaries, session 77) with NO ld+json bait. The outage
  // half of the same rule is structural (both failure paths return before
  // the script is built) and was proven live by the dedicated SSR curl
  // smoke recorded in DEVLOG session 247.
  const deadId = '7f3a1c55-0d0e-4a1b-9c2d-3e4f5a6b7c8d';
  const apiProbe = await request.get(`${API_ORIGIN}/restaurants/${deadId}`);
  expect(apiProbe.status(), 'fixture must be an API-confirmed DEAD id (404, not an outage)').toBe(404);
  const deadResponse = await page.goto(`/restaurants/${deadId}`);
  expect(deadResponse, 'goto must return a response').toBeTruthy();
  expect(deadResponse!.status()).toBe(404);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);

  // (2) AVAILABLE-only, live: sell one dish out through the owner route and
  // the served list drops exactly it. Restored in finally so no later
  // seed-absolute spec ever sees the mutation.
  const owner = await loginToken(request, 'owner@foodorder.app');
  const list = (await (await request.get(`${API_ORIGIN}/restaurants`)).json()) as {
    items: Array<{ id: string; name: string }>;
  };
  const row = list.items.find((r) => r.name === 'Seoul Street');
  expect(row, 'seed contract: Seoul Street ships and belongs to owner@foodorder.app').toBeTruthy();
  const readDetail = async (): Promise<any> =>
    (await (await request.get(`${API_ORIGIN}/restaurants/${row!.id}`)).json()) as any;
  const dish = (await readDetail()).menuItems.find((m: any) => m.isAvailable);
  expect(dish, 'seed contract: Seoul Street has an available dish to sell out').toBeTruthy();

  const patchAvailability = (isAvailable: boolean) =>
    request.patch(`${API_ORIGIN}/menu/items/${dish.id}/availability`, {
      headers: bearer(owner),
      data: { isAvailable },
    });
  let soldOut = false;
  try {
    const sellOut = await timed('seo.jsonLd.sellOut', () => patchAvailability(false));
    expect(sellOut.ok(), await sellOut.text()).toBe(true);
    soldOut = true;

    const after = await readDetail();
    expect(after.menuItems.find((m: any) => m.id === dish.id).isAvailable).toBe(false);

    await page.goto(`/restaurants/${row!.id}`);
    const served = JSON.parse(
      await page.locator('script[type="application/ld+json"]').first().innerHTML(),
    ) as any;
    const names = (served.servesMenu.hasMenuItem as any[]).map((e) => e.name);
    // Exact set + order against the LIVE post-toggle payload: a builder
    // without the isAvailable filter would list the sold-out dish here.
    expect(names).toEqual(sortedAvailable(after.menuItems).map((m) => m.name));
  } finally {
    if (soldOut) {
      const restore = await timed('seo.jsonLd.restore', () => patchAvailability(true));
      expect(restore.ok(), 'availability restore failed (seed hygiene)').toBe(true);
    }
  }

  // (3) HOSTILE owner text reaches the script escaped-but-verbatim: the tag
  // cannot be broken out of, JSON.parse still reads the exact name back, and
  // no injected element materialises in the DOM.
  const hostile = 'Zz <x> </scr' + 'ipt><img alt=ld-probe>';
  const rename = (name: string) =>
    request.patch(`${API_ORIGIN}/menu/items/${dish.id}`, {
      headers: bearer(owner),
      data: { name },
    });
  const originalName = dish.name;
  let renamed = false;
  try {
    const renameResponse = await timed('seo.jsonLd.renameHostile', () => rename(hostile));
    expect(renameResponse.ok(), await renameResponse.text()).toBe(true);
    renamed = true;

    await page.goto(`/restaurants/${row!.id}`);
    const script = page.locator('script[type="application/ld+json"]').first();
    await expect(script).toHaveCount(1);
    const raw = await script.innerHTML();
    expect(
      raw,
      'the literal closing-script sequence may never reach the wire inside the JSON text',
    ).not.toContain('</scr' + 'ipt>');
    const served = JSON.parse(raw) as any; // a broken escape would THROW here
    expect((served.servesMenu.hasMenuItem as any[]).map((e) => e.name)).toContain(hostile);
    await expect(page.locator('img[alt="ld-probe"]')).toHaveCount(0);
  } finally {
    if (renamed) {
      const revert = await timed('seo.jsonLd.revertName', () => rename(originalName));
      expect(revert.ok(), 'dish name revert failed (seed hygiene)').toBe(true);
    }
  }
});

/**
 * Phase 37 #3: the transient-outage split, PINNED FROM THE SERVED SIDE.
 * `generateMetadata` has two catch arms - dead (4xx API answer, noindex)
 * and outage (isApiDown, indexable) - and until now neither claim was
 * proven against real HTML. The live-curl discovery baked into these pins:
 * the SSR head of a `notFound()` answer is owned by Next's BUILT-IN
 * not-found page - the no-JS crawler sees exactly ONE plain `noindex` tag
 * (root title, page metadata superseded); once client metadata applies the
 * catch branch's "noindex, nofollow" rides as an ADDITIONAL tag, so every
 * robots tag in every crawler view is a noindex one (all shapes checked
 * live, session 249). The contract that matters for crawlers is what this
 * pins: dead page = 404 + noindex in every served robots tag + zero
 * `application/ld+json` anywhere; API-DOWN page = 200 + ZERO robots markup
 * (the outage metadata ships a title only). Token greps are catalog-safe
 * per session 137: `application/ld+json` and `api-offline` are not
 * message-catalog strings.
 */
test('served noindex split: dead uuid ships noindex+404+bait-free, an API outage ships NO robots at all', async ({
  page,
  request,
}) => {
  test.setTimeout(150_000); // the kill + cold-restart legs dominate (receipt-offline shape)
  const apiUp = async (): Promise<boolean> => {
    try {
      return (await request.get(`${API_ORIGIN}/health`)).ok();
    } catch {
      return false;
    }
  };
  const deadId = '7f3a1c55-0d0e-4a1b-9c2d-3e4f5a6b7c8d';

  // --- 0. the fixture is an API-CONFIRMED dead id (404, not an outage)
  const apiProbe = await request.get(`${API_ORIGIN}/restaurants/${deadId}`);
  expect(apiProbe.status(), 'fixture must be a live-API-confirmed DEAD id').toBe(404);

  // --- 1. DEAD leg, raw served HTML (no JS - exactly what a crawler sees)
  const deadRaw = await request.get(`${SITE_ORIGIN}/restaurants/${deadId}`);
  expect(deadRaw.status(), 'dead restaurant answers a HARD 404 (zero loading boundaries)').toBe(404);
  const deadHtml = await deadRaw.text();
  const deadRobots = [...deadHtml.matchAll(/<meta name="robots" content="([^"]*)"/g)];
  expect(deadRobots, 'the served head must carry EXACTLY one meta-robots tag').toHaveLength(1);
  expect(deadRobots[0][1], 'the one served robots tag must noindex a dead page').toContain('noindex');
  expect(
    deadHtml,
    'a dead page ships no JSON-LD crawl bait at all (real tag OR payload echo)',
  ).not.toContain('application/ld+json');

  // ...and the hydrated DOM stays honest: session 249's first probe saw
  // only the built-in tag, but once client metadata applies, Next adds the
  // catch branch's "noindex, nofollow" as a SECOND meta[name=robots] - so a
  // JS-running crawler reads BOTH and neither ever invites indexing. The
  // pin is the semantic contract (>=1 tag, every tag noindex), not Next's
  // exact tag count, which is framework-internal.
  await page.goto(`${SITE_ORIGIN}/restaurants/${deadId}`);
  const domMetas = await page
    .locator('meta[name="robots"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('content')));
  expect(
    domMetas.length,
    'hydrated DOM keeps at least one noindex tag for JS-running crawlers',
  ).toBeGreaterThanOrEqual(1);
  for (const content of domMetas) {
    expect(content, 'NO served robots tag on a dead page may drop the noindex').toContain(
      'noindex',
    );
  }
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);

  // --- 2. OUTAGE leg: a REAL drop (SSR fetches run inside the Next
  // process - page.route is blind to them, session 247), same served-HTML
  // lens, now on a LIVE restaurant row.
  const list = (await (await request.get(`${API_ORIGIN}/restaurants`)).json()) as {
    items: Array<{ id: string }>;
  };
  expect(list.items.length, 'seed contract: at least one live restaurant').toBeGreaterThan(0);
  const liveId = list.items[0].id;

  await timed('seo.noindex.killApi', async () => {
    execSync('pkill -f "node dist/main[.]js" || true');
    await expect.poll(async () => !(await apiUp()), { timeout: 20_000 }).toBe(true);
  });

  try {
    const outageRaw = await request.get(`${SITE_ORIGIN}/restaurants/${liveId}`);
    expect(outageRaw.status(), 'an outage is not an absence - the page stays 200').toBe(200);
    const outageHtml = await outageRaw.text();
    expect(
      outageHtml,
      'the API-DOWN detail page must carry ZERO robots markup anywhere (head AND payload) - noindex is for dead pages only',
    ).not.toContain('name="robots"');
    expect(outageHtml, 'an outage ships no JSON-LD either (the builder never ran)').not.toContain(
      'application/ld+json',
    );
    expect(outageHtml, 'the served body is the honest offline card').toContain(
      'data-testid="api-offline"',
    );
    expect(outageHtml, 'the outage branch titles honestly, never "not found"').toContain(
      '<title>Restaurant temporarily unavailable',
    );
  } finally {
    // --- 3. bring the API back. THIRD boot site of the webServer env
    // contract (session 167 doctrine): byte-equal to the config command
    // AND the zz-receipt-offline re-spawn - pinned mechanically by
    // e2e/boot-env-contract.test.mjs, which now covers all three sites.
    await timed('seo.noindex.restartApi', async () => {
      const child = spawn('node', ['dist/main.js'], {
        cwd: join(__dirname, '..', '..', 'apps', 'api'),
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          RATE_LIMIT_AUTH_MAX: '100',
          RATE_LIMIT_ORDERS_MAX: '100',
          RATE_LIMIT_PAYMENTS_MAX: '100',
          HTTP_CACHE_TTL_SEC: '0',
        },
      });
      child.unref();
      await expect
        .poll(async () => await apiUp(), { timeout: 40_000, interval: 500 })
        .toBe(true);
    });
  }

  // --- 4. live again: the success page is FULLY crawlable (robots absent
  // anywhere) and serves its JSON-LD node - proving the suite recovered
  // for every spec that sorts after this one.
  const backRaw = await request.get(`${SITE_ORIGIN}/restaurants/${liveId}`);
  expect(backRaw.status()).toBe(200);
  const backHtml = await backRaw.text();
  expect(backHtml, 'a live restaurant page must NOT be noindexed').not.toContain('name="robots"');
  expect(
    backHtml.split('application/ld+json').length - 1,
    'the live page serves its JSON-LD again (tag + payload echo)',
  ).toBeGreaterThanOrEqual(1);
});
