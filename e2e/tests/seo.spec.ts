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
