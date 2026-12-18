import { expect, test } from '@playwright/test';

import { createOrder, signInUi, warungFixture } from '../helpers/fixtures';
import {
  blockChunks,
  lazyAlertsChunks,
  lazyMapChunks,
  lazyTrafficChunks,
  routeEntryCarriesLiteral,
} from '../helpers/feed-chunks';

/**
 * Phase 27 #5 (session 208) — the unified island-boundary rule reaches its
 * LAST five lazy render sites: the TrafficPanels on /admin and
 * /dashboard/analytics, the AlertsHistoryPanel on /admin, and the two
 * ssr:false Leaflet islands (OrderRouteMapView in the receipt,
 * RestaurantMapView on /map). Every one is a next/dynamic island inside an
 * already-painting route whose chunk fetch rides a data-present gate: an
 * unguarded ChunkLoadError fell to the App Router default screen and blanked
 * a route whose payload was ALREADY on screen (the session-204 class,
 * through a narrower window). Each arm now rides LazyFeedBoundary; the
 * degraded shapes are designed:
 *
 *  - receipt: the route-map CARD FRAME (title, badge, legend, drop-off text)
 *    is static page DOM — only the mounted Leaflet box unmounts, exactly the
 *    offline-restore render minus the map, while timeline/items/totals stay.
 *  - /map: h1, pinned count, and the restaurant LIST (server DOM) stay; the
 *    map box + legend (lazy-chunk DOM) unmount.
 *  - panels: the page's own cards/tables (static DOM) stay; only the lazy
 *    panel disappears. Blocking the traffic chunks must NOT take the alerts
 *    panel with it (scope discipline, session-204 rule) — pinned by the
 *    cross-live admin legs.
 *
 * Old tree (unguarded) fails the paint legs exactly at the post-reject
 * window: the default screen replaces the route. The RED-first proof ran
 * against HEAD before the wraps landed; the ratchet legs pass both sides.
 *
 * Own fixtures only (one pending guest order, no status ladder — the
 * session-198 ETA-sample class is never touched); zz-* sorts after the
 * seed-absolute specs.
 */

const GUEST_EMAIL = 'lazy-arm-guest@example.com';

test('map + panel islands are lazy-only and stay out of their four host page entries (ratchet)', () => {
  const map = lazyMapChunks();
  const traffic = lazyTrafficChunks();
  const alerts = lazyAlertsChunks();
  expect(map.length, 'leaflet islands must live in lazy-only chunks').toBeGreaterThan(0);
  expect(traffic.length, 'TrafficPanel must live in a lazy-only chunk').toBeGreaterThan(0);
  expect(alerts.length, 'AlertsHistoryPanel must live in a lazy-only chunk').toBeGreaterThan(0);
  // No anchor literal may ride the manifest entry of a page that renders the
  // island: re-staticizing moves the bytes into the page entry, flips these
  // pins, AND empties the abort target (dead-gate doctrine).
  const pins: Array<[string, string[]]> = [
    ['/map/page', ['tile.openstreetmap.org']],
    ['/orders/[id]/page', ['tile.openstreetmap.org']],
    ['/admin/page', ['traffic-cards', 'alerts-history-panel']],
    ['/dashboard/analytics/page', ['traffic-cards']],
  ];
  for (const [route, literals] of pins) {
    for (const lit of literals) {
      expect(
        routeEntryCarriesLiteral(route, lit),
        `${route} static chunks must not carry '${lit}' (island re-staticized?)`,
      ).toBe(false);
    }
  }
});

test('receipt route map still paints with the leaflet chunks unreachable (boundary absorbs)', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    customerName: 'Lazy Arm Guest',
    contactEmail: GUEST_EMAIL,
  });

  await blockChunks(page, lazyMapChunks(), 'leaflet islands');
  await page.goto(`/orders/${order.id}?email=${encodeURIComponent(GUEST_EMAIL)}`);
  const h1 = page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` });
  await expect(h1).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();

  // The card frame is STATIC page DOM (tracking-map.spec pins the same
  // anchors on healthy renders) — it stays; only the lazy mount goes.
  const card = page.getByTestId('route-map');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('route-map-badge')).toBeVisible();

  // Chunk rejected -> boundary null: never a Leaflet mount, and the loading
  // skeleton does not linger either.
  await expect(page.locator('.leaflet-container')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('route-map-skeleton')).toHaveCount(0);
  await page.waitForTimeout(1_500);
  await expect(h1).toBeVisible();
  await expect(card).toBeVisible();
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
});

test('/map keeps heading, count and list with the leaflet chunks unreachable', async ({ page }) => {
  await blockChunks(page, lazyMapChunks(), 'leaflet islands');
  await page.goto('/map');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Restaurants on the map' }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/pinned on the map/)).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Pinned restaurants' })).toBeVisible();

  await expect(page.locator('.leaflet-container')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Restaurants on the map' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Warung Nusantara/ }).first()).toBeVisible();
});

test('/admin paints its static core with the traffic chunks unreachable — alerts panel survives (scope discipline)', async ({
  page,
}) => {
  await blockChunks(page, lazyTrafficChunks(), 'TrafficPanel chunks');
  await signInUi(page, 'admin@foodorder.app', { goto: '/login' });
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/admin');

  // Static page core paints (counts + tables ride the admin page chunk).
  await expect(page.getByTestId('admin-count-users')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('admin-count-orders')).toBeVisible();

  // The traffic panel absorbed its reject — and the alerts panel, sharing
  // neither the chunk nor the boundary, still renders (its own fetch of
  // /admin/alerts/history is untouched by this arm).
  await expect(page.getByTestId('traffic-cards')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('traffic-load-error')).toHaveCount(0);
  await expect(page.getByTestId('traffic-panel-loading')).toHaveCount(0);
  await expect(page.getByTestId('alerts-history-panel')).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('admin-count-orders')).toBeVisible();
});

test('/admin keeps the traffic panel with the alerts chunks unreachable (inverse scope leg)', async ({
  page,
}) => {
  await blockChunks(page, lazyAlertsChunks(), 'AlertsHistoryPanel chunks');
  await signInUi(page, 'admin@foodorder.app', { goto: '/login' });
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-count-users')).toBeVisible({ timeout: 15_000 });

  await expect(page.getByTestId('traffic-cards')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('alerts-history-panel')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('alerts-history-load-error')).toHaveCount(0);
  await expect(page.getByTestId('alerts-panel-loading')).toHaveCount(0);
  await page.waitForTimeout(1_500);
  await expect(page.getByTestId('traffic-cards')).toBeVisible();
});
