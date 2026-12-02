import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  WEB,
  createOrder,
  loginToken,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Tracking-page route map (Phase 19 UX, session 159): the receipt gets a
 * compact read-only Leaflet pin for the kitchen + an honest drop-off line.
 *
 * Pins proven by DOM shape (session-70 idiom: CircleMarker renders an SVG
 * `path.leaflet-interactive`), never by tile pixels — tiles are external.
 * The client-only split is asserted BOTH ways: raw SSR HTML must not carry
 * the mounted container (Leaflet never runs server-side), and the hydrated
 * page must mount exactly one pin for one restaurant.
 *
 * Empty branch (states audit): Bowl House is the seeded OFF-map restaurant
 * (null/null pin columns) — its receipt must show the honest note, no
 * container, and never the offline-restore card (a data gap is not a
 * network lie). Like order-access.spec these tests create their OWN guest
 * orders — no seed mutation; the file sorts alphabetically after the
 * seed-absolute counting specs (admin, owner-*).
 */

async function bowlHouseFixture(request: APIRequestContext) {
  const list = await (await request.get(`${API}/restaurants?search=Bowl`)).json();
  const bowl = list.items.find((r: { name: string }) => r.name === 'Bowl House');
  expect(bowl, 'seed fixture: Bowl House').toBeTruthy();
  const detail = await (await request.get(`${API}/restaurants/${bowl.id}`)).json();
  const dish = detail.menuItems.find(
    (m: { name: string }) => m.name === 'Teriyaki Chicken Bowl',
  );
  expect(dish, 'seed fixture: Teriyaki Chicken Bowl').toBeTruthy();
  return { restaurantId: bowl.id as string, menuItemId: dish.id as string };
}

test('pinned restaurant: SSR ships no map, hydration mounts exactly one pin + drop-off text', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { contactEmail: 'route-map@example.com' });
  const url = `/orders/${order.id}?email=route-map%40example.com`;

  // Server pass: the dynamic ssr:false boundary means the mounted Leaflet
  // DOM cannot exist in the static HTML (session-70 doctrine, asserted).
  const ssr = await (await request.get(`${WEB}${url}`)).text();
  expect(ssr).not.toContain('leaflet-interactive');
  expect(ssr).not.toContain('tile.openstreetmap');
  // The card itself IS server-rendered (header + badge + skeleton).
  expect(ssr).toContain('route-map');

  await page.goto(url);
  await expect(
    page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` }),
  ).toBeVisible();
  const card = page.getByTestId('route-map');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('.leaflet-container')).toHaveCount(1);
  await expect(card.locator('path.leaflet-interactive')).toHaveCount(1);
  // No image markers (CircleMarker idiom) and no second pin.
  await expect(card.locator('.leaflet-marker-icon')).toHaveCount(0);
  // Drop-off is a TEXT line, never a fabricated pin of its own.
  await expect(page.getByTestId('route-map-dropoff')).toContainText(
    '8 Accessibility Ave, Jakarta',
  );
  // Badge = the short timeline word (EN 'Placed' for pending), not the pill.
  await expect(page.getByTestId('route-map-badge')).toHaveText('Placed');
  // Empty branch + offline card must be absent on this healthy render.
  await expect(page.getByTestId('route-map-empty')).toHaveCount(0);
  await expect(page.getByTestId('receipt-cached-banner')).toHaveCount(0);
});

test('off-map restaurant: honest note, zero Leaflet mounts, never the offline card', async ({
  page,
  request,
}) => {
  const fx = await bowlHouseFixture(request);
  const order = await createOrder(request, fx, {
    contactEmail: 'offmap-route@example.com',
    deliveryAddress: '12 No Pin Street, Bandung',
  });

  await page.goto(`/orders/${order.id}?email=offmap-route%40example.com`);
  await expect(
    page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` }),
  ).toBeVisible();
  await expect(page.getByTestId('route-map-empty')).toContainText('Bowl House');
  await expect(page.locator('.leaflet-container')).toHaveCount(0);
  await expect(page.getByTestId('route-map')).toHaveCount(0);
  await expect(page.getByTestId('receipt-cached-banner')).toHaveCount(0);
});

test('ID chrome: route card localizes the heading, legend and badge', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { contactEmail: 'rute-id@example.com' });

  // Cookie BEFORE the visit so the SSR pass itself renders ID chrome
  // (login page is English-only; guest receipts carry no login).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto(`/orders/${order.id}?email=rute-id%40example.com`);
  await expect(
    page.getByRole('heading', { level: 2, name: 'Rute' }),
  ).toBeVisible();
  await expect(page.getByTestId('route-map-badge')).toHaveText('Dibuat');
  const card = page.getByTestId('route-map');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.locator('path.leaflet-interactive')).toHaveCount(1);
  await expect(card.getByText('Dari Warung Nusantara')).toBeVisible();
  // The card label is its OWN string ('Diantar ke lokasi:') — the items
  // card keeps 'Diantar ke:' for the shared strict locators (session 159).
  await expect(page.getByTestId('route-map-dropoff')).toContainText('Diantar ke lokasi:');
  await expect(page.getByText('Diantar ke:')).toHaveCount(1);
});

/**
 * TWO-PIN render (session 160): the demo book's seeded Home row carries a
 * WGS84 pair, so an order created through the picker snapshots it server-
 * side (`deliveryAddressId` copies address + coordinates, the client sends
 * no contact fields at all). The receipt must then plot BOTH CircleMarkers
 * and fit them — the drop-off legend line joins the kitchen legend. The
 * same order re-read under the ID cookie proves the localized legend.
 *
 * Uses its OWN demo order (no seed mutation, like every spec here): the
 * seeded Home/Office rows are read-only inputs, and one extra order in the
 * demo history is inert for the alphabetically-prior counting specs
 * (admin/owner-*) and rides the status-filter tabs in the later zz-* ones.
 */
test('saved-address pair: receipt plots kitchen + drop-off pins, EN and ID', async ({
  page,
  request,
}) => {
  const tok = await loginToken(request, 'demo@foodorder.app');
  const book = await (
    await request.get(`${API}/users/me/addresses`, {
      headers: { authorization: `Bearer ${tok}` },
    })
  ).json();
  const home = book.items.find((a: { label: string }) => a.label === 'Home');
  // Seed passthrough: the pair rides the address wire untouched.
  expect(home.latitude).toBe(-6.2088);
  expect(home.longitude).toBe(106.8456);

  const fx = await warungFixture(request);
  const res = await request.post(`${API}/orders`, {
    data: {
      restaurantId: fx.restaurantId,
      items: [{ menuItemId: fx.menuItemId, quantity: 1 }],
      deliveryAddressId: home.id,
      contactEmail: 'two-pin@example.com',
    },
    headers: { authorization: `Bearer ${tok}` },
  });
  expect(res.status(), await res.text()).toBe(201);
  const order = (await res.json()) as { id: string; code: string };
  // Snapshot contract on the create response itself.
  expect(order.dropoffLatitude).toBe(-6.2088);
  expect(order.dropoffLongitude).toBe(106.8456);

  await page.goto(`/orders/${order.id}?email=two-pin%40example.com`);
  await expect(
    page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` }),
  ).toBeVisible();
  const card = page.getByTestId('route-map');
  await expect(card).toBeVisible({ timeout: 15_000 });
  // BOTH pins mount (kitchen emerald + drop-off sky), one container.
  await expect(card.locator('.leaflet-container')).toHaveCount(1);
  await expect(card.locator('path.leaflet-interactive')).toHaveCount(2);
  await expect(page.getByTestId('route-map-dropoff-pin')).toContainText(
    'To the drop-off pin',
  );
  // The TEXT line still names the stored address (snapshot, not echo).
  await expect(page.getByTestId('route-map-dropoff')).toContainText(
    'Jl. Sudirman No. 1, Jakarta',
  );
  await expect(page.getByTestId('route-map-empty')).toHaveCount(0);

  // ID chrome for the same order (cookie BEFORE the reload; the receipt
  // page is read-only so no login is needed for the guest-proof email).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto(`/orders/${order.id}?email=two-pin%40example.com`);
  await expect(page.getByTestId('route-map-dropoff-pin')).toContainText('Ke pin titik kirim');
  await expect(card.locator('path.leaflet-interactive')).toHaveCount(2);
});

/**
 * Client-side partner rule on the book form (session 160): entering ONE
 * coordinate blocks the submit with the pair error and NEVER reaches the
 * API (no row is created). Read-only proof: the form never saves, so the
 * demo book keeps its seeded two rows for the rest of the suite.
 */
test('address form: half coordinate pair blocks the save client-side', async ({ page }) => {
  await signInUi(page, 'demo@foodorder.app', { goto: '/login?next=%2Faddresses' });
  await page.waitForURL(/\/addresses$/);
  await page.getByRole('button', { name: /^(Add address|Tambah alamat)$/ }).click();
  await page.locator('#address-label').fill('Half Pin');
  await page.locator('#address-recipient').fill('Demo Customer');
  await page.locator('#address-phone').fill('+62 812 0000 1111');
  await page.locator('#address-street').fill('Jl. Setengah 1');
  await page.locator('#address-latitude').fill('-6.5');
  await page.getByRole('button', { name: /^(Save address|Simpan alamat)$/ }).click();
  // role=alert filter: App Router always ships an EMPTY route-announcer
  // alert div, so a bare getByRole('alert') is never strict (session 81).
  await expect(
    page.getByRole('alert').filter({ hasText: /both latitude and longitude|lintang dan bujur keduanya/i }),
  ).toBeVisible();
  // The blocked create never hit the API: no 'Half Pin' row exists.
  await expect(page.getByText('Half Pin')).toHaveCount(0);
});
