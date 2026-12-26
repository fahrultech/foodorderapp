import { expect, test } from '@playwright/test';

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
