/**
 * Session 225 (Phase 31 #4) — the per-assignment driver DETAIL surface.
 *
 * `/driver/[orderId]` is the deep link the cue family has been waiting for
 * (session 220 named the precondition): a read view of ONE assigned order —
 * pickup (restaurant name/address/pin), drop-off (customer, address, phone,
 * pin), the frozen item rows with option snapshots and the money block —
 * scoped to the JWT subject by the API (`GET /driver/orders/:id`: unknown id
 * and foreign assignment answer the SAME canonical 404, no existence
 * oracle). This spec pins:
 *
 * 1. the inbox card heads its code as a LINK into the detail page (the
 *    `driver-order-open-<code>` anchor), and a direct URL load renders the
 *    same cards: code, pickup, drop-off, items, money;
 * 2. an UNKNOWN uuid renders the honest not-found card — one card for both
 *    404 classes, mirroring the wire;
 * 3. the API ladder live: 200 for the assigned courier, 404 NOT_FOUND for a
 *    random uuid, 403 for a customer token (ADMIN bypass refusal is jest-
 *    pinned; this leg proves the LIVE guard chain);
 * 4. the cue row is ACTIONABLE (session-218 mirror for this surface): a push
 *    assignment cues `driver-cue-open` whose href targets the detail route,
 *    and clicking it lands there;
 * 5. the ID locale renders the localized chrome (byte strings, plus the
 *    not-found copy) on a direct load;
 * 6. the in-app route card (Phase 33 #2, session 231): Warung is seeded
 *    on-map so a fixture order WITHOUT a drop-off snapshot plots EXACTLY
 *    one pin + no drop-off legend (never fabricated, session-160 rule); a
 *    saved-address order plots BOTH pins, fits them, and keeps both external
 *    "Open in Maps" CTAs; an off-map restaurant (Bowl House) renders no
 *    card at all; and with the Leaflet chunks unreachable the boundary
 *    absorbs — card frame + job data keep painting (session-208 shape,
 *    choke-point wrap inside OrderRouteMapView).
 *
 * State honesty: every order is CANCELLED in finally ([200,409] state-honest
 * contract, session-220 idiom); FO-SEED3 is NEVER touched; no user
 * registrations (admin-count pins safe); no payments — the detail read is
 * assignment-scoped, payment state is irrelevant to it, keeping the shared
 * payments bucket untouched. zz-sorted: after admin/owner-analytics, and
 * `detail` sorts BEFORE `new-job-cue` — the cue leg here creates+assigns+
 * cancels its OWN order, so the later cue spec's snapshot baselines ride
 * untouched (the cancelled order leaves the active inbox anyway).
 * Fixture costs: 6 order creates + 6 assigns, 5 UI logins, 0 payments.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  armCueObserver,
  bearer,
  createOrder,
  loginToken,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';
import { blockChunks, lazyMapChunks } from '../helpers/feed-chunks';

const CUE_SELECTOR = '[data-testid=\"driver-new-job-cue\"]';
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000404';

async function assignDriver(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  driverId: string | null,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/driver`,
    { headers: bearer(ownerToken), data: { driverId } },
  );
  expect(res.status(), await res.text()).toBe(200);
}

async function cancelOrder(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=cancelled`,
    { headers: bearer(ownerToken), data: {} },
  );
  expect([200, 409]).toContain(res.status());
}

/** Driver's own uuid (the assign body needs it; /auth/me answers id). */
async function driverId(request: APIRequestContext, token: string): Promise<string> {
  const res = await request.get(`${API}/auth/me`, { headers: bearer(token) });
  expect(res.status(), await res.text()).toBe(200);
  const id = (await res.json()).id as string;
  expect(id).toBeTruthy();
  return id;
}

test.describe('driver assignment detail (session 225)', () => {
  test('card link + direct URL render the full job card; unknown id answers the honest not-found card; live ladder 200/404/403', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const fx = await warungFixture(request);
    const drvId = await driverId(request, driverToken);
    const order = await createOrder(request, fx, { token: demoToken });
    await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
    try {
      // (3) LIVE ladder first — pure API legs, no page state.
      const own = await request.get(`${API}/driver/orders/${order.id}`, {
        headers: bearer(driverToken),
      });
      expect(own.status(), await own.text()).toBe(200);
      const row = await own.json();
      expect(row.code).toBe(order.code);
      expect(row.restaurant?.name).toBeTruthy(); // pickup embed rides the row
      expect(Array.isArray(row.items) && row.items.length).toBe(1);
      expect(row.delivery).toBeUndefined(); // the countdown embed is receipt-only
      const gone = await request.get(`${API}/driver/orders/${UNKNOWN_UUID}`, {
        headers: bearer(driverToken),
      });
      expect(gone.status()).toBe(404);
      expect((await gone.json()).error.code).toBe('NOT_FOUND');
      const stranger = await request.get(`${API}/driver/orders/${order.id}`, {
        headers: bearer(demoToken),
      });
      expect(stranger.status()).toBe(403);
      expect((await stranger.json()).error.code).toBe('FORBIDDEN');

      // (1) inbox card → detail through the code link.
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      const card = page.getByTestId(`driver-order-${order.code}`);
      await expect(card).toBeVisible({ timeout: 10_000 });
      await page.getByTestId(`driver-order-open-${order.code}`).click();
      await expect(page).toHaveURL(new RegExp(`/driver/${order.id}$`), { timeout: 15_000 });
      await expect(page.getByTestId('driver-detail-code')).toContainText(order.code);
      // The job cards, EN chrome (testid anchors; copy checks EN-page safe):
      await expect(page.getByTestId('driver-detail-pickup')).toContainText('Warung Nusantara');
      await expect(page.getByTestId('driver-detail-dropoff')).toContainText('8 Accessibility Ave');
      await expect(page.getByTestId('driver-detail-dropoff')).toContainText('081200007800');
      await expect(page.getByTestId('driver-detail-items')).toContainText('1 × Nasi Goreng Spesial');
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Pending');
      // Money block mirrors the receipt ladder's lines (Common namespace).
      await expect(page.getByTestId('driver-detail-items')).toContainText('Subtotal');
      await expect(page.getByTestId('driver-detail-items')).toContainText('Total');
      // No coords on the fixture order (guest free-text identity is
      // overridden by the helper but the address carries no pin): the maps
      // anchors must be ABSENT, never fabricated (session-160 pin rule).
      await expect(page.getByTestId('driver-detail-dropoff-maps')).toHaveCount(0);
      // Session 231 (Phase 33 #2): Warung IS seeded on-map, so the in-app
      // route card renders with EXACTLY one CircleMarker and no drop-off
      // legend — the map never fabricates a pin the row does not hold.
      const routeCard = page.getByTestId('driver-detail-route-map');
      await expect(routeCard).toBeVisible({ timeout: 15_000 });
      await expect(routeCard.locator('.leaflet-container')).toHaveCount(1);
      await expect(routeCard.locator('path.leaflet-interactive')).toHaveCount(1);
      await expect(page.getByTestId('driver-detail-route-dropoff-legend')).toHaveCount(0);

      // (1b) direct URL load renders the same cards (deep link works standalone).
      await page.goto(`/driver/${order.id}`);
      await expect(page.getByTestId('driver-detail-code')).toContainText(order.code);

      // (2) unknown uuid: the honest single card (no oracle either way).
      await page.goto(`/driver/${UNKNOWN_UUID}`);
      await expect(page.getByTestId('driver-detail-notfound')).toBeVisible();
      await expect(page.getByTestId('driver-detail-code')).toHaveCount(0);
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
    }
  });

  test('the assignment cue is actionable: the Open link targets the detail route and navigating lands there', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const fx = await warungFixture(request);
    const drvId = await driverId(request, driverToken);
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Driver deliveries' }),
    ).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
    // Snapshot-committed anchor (session-220 idiom): the cue gate needs a
    // LOADED inbox page.
    await expect(page.getByTestId('driver-order-FO-SEED3')).toBeVisible({ timeout: 10_000 });
    await armCueObserver(page, CUE_SELECTOR);

    const order = await createOrder(request, fx, { token: demoToken });
    try {
      await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
      const cue = page.getByTestId('driver-new-job-cue');
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', order.code);
      // Actionable contract (session-218 mirror): the Open anchor exists and
      // its href IS the detail route for THIS order.
      const open = page.getByTestId('driver-cue-open');
      await expect(open).toHaveAttribute('href', `/driver/${order.id}`);
      await open.click();
      await expect(page).toHaveURL(new RegExp(`/driver/${order.id}$`), { timeout: 15_000 });
      await expect(page.getByTestId('driver-detail-code')).toContainText(order.code);
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
    }
  });
});

test('the detail surface renders localized chrome (ID) for the assigned courier', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const driverToken = await loginToken(request, 'driver@foodorder.app');
  const fx = await warungFixture(request);
  const drvId = await driverId(request, driverToken);
  const order = await createOrder(request, fx, { token: demoToken });
  await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
  try {
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await page.context().addCookies([
      { name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' },
    ]);
    await page.goto(`/driver/${order.id}`);
    // Byte pins: heading prefix, pickup label, drop-off label (existing key),
    // back link and the status word — the whole chrome rides the catalog.
    await expect(page.getByTestId('driver-detail-code')).toContainText('Antaran');
    await expect(page.getByTestId('driver-detail-pickup')).toContainText('Penjemputan');
    await expect(page.getByTestId('driver-detail-dropoff')).toContainText('Tujuan');
    await expect(page.getByTestId('driver-detail-back')).toContainText('Kembali ke antaran');
    await expect(page.getByTestId('driver-detail-status')).toHaveText('Menunggu');
    // The not-found card localizes too (same single card for both 404s).
    await page.goto('/driver/00000000-0000-4000-8000-000000000404');
    await expect(page.getByTestId('driver-detail-notfound')).toContainText('tidak ada di daftar');
  } finally {
    await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
  }
});

/**
 * Session 231 (Phase 33 #2) — the in-app route card on the driver detail.
 *
 * The receipt's OrderRouteMapView adoption, pinned from BOTH sides of the
 * coordinate gate: the demo book's seeded Home row carries a real WGS84
 * pair (the tracking-map spec reads the same snapshot), so an order created
 * through the picker (`deliveryAddressId` copies address + coordinates
 * server-side) must plot kitchen + drop-off pins in ONE fitted container
 * while the external Google Maps CTAs stay as the navigation exit. Bowl
 * House (the seeded OFF-map restaurant) must render NO card and no pickup
 * CTA — a data gap is never a fabricated pin (session-160 doctrine).
 *
 * Orders: 2 created + 2 assigned (own fixtures, both CANCELLED in finally);
 * no payments.
 */
test('route card: saved-address pair plots two pins and keeps the external CTAs; off-map renders no card', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const driverToken = await loginToken(request, 'driver@foodorder.app');
  // Bowl House ships NO owner in the seed, so its assign/cancel legs ride
  // the ADMIN bypass of the shared getOwnedRestaurant gate (service-proven).
  const adminToken = await loginToken(request, 'admin@foodorder.app');
  const fx = await warungFixture(request);
  const drvId = await driverId(request, driverToken);

  // Two-pin arm: the seeded Home row's real pair rides the create snapshot.
  const book = await (
    await request.get(`${API}/users/me/addresses`, { headers: bearer(demoToken) })
  ).json();
  const home = book.items.find((a: { label: string }) => a.label === 'Home');
  expect(home.latitude, 'seed fixture: Home carries a WGS84 pair').toBe(-6.2088);
  const twoRes = await request.post(`${API}/orders`, {
    data: {
      restaurantId: fx.restaurantId,
      items: [{ menuItemId: fx.menuItemId, quantity: 1 }],
      deliveryAddressId: home.id,
      contactEmail: 'driver-two-pin@example.com',
    },
    headers: bearer(demoToken),
  });
  expect(twoRes.status(), await twoRes.text()).toBe(201);
  const twoPin = await twoRes.json();
  expect(twoPin.dropoffLatitude).toBe(-6.2088);
  await assignDriver(request, ownerToken, fx.restaurantId, twoPin.id, drvId);

  // Off-map arm: Bowl House keeps the seeded null/null pin columns.
  const list = await (await request.get(`${API}/restaurants?search=Bowl`)).json();
  const bowl = list.items.find((r: { name: string }) => r.name === 'Bowl House');
  expect(bowl, 'seed fixture: Bowl House').toBeTruthy();
  const bowlDetail = await (await request.get(`${API}/restaurants/${bowl.id}`)).json();
  const bowlDish = bowlDetail.menuItems.find(
    (m: { name: string }) => m.name === 'Teriyaki Chicken Bowl',
  );
  expect(bowlDish, 'seed fixture: Teriyaki Chicken Bowl').toBeTruthy();
  const offRes = await request.post(`${API}/orders`, {
    data: {
      restaurantId: bowl.id,
      items: [{ menuItemId: bowlDish.id, quantity: 1 }],
      customerName: 'Off Map Tester',
      contactPhone: '081200007800',
      contactEmail: 'driver-offmap@example.com',
      deliveryAddress: '12 No Pin Street, Bandung',
    },
    headers: bearer(demoToken),
  });
  expect(offRes.status(), await offRes.text()).toBe(201);
  const offOrder = await offRes.json();
  await assignDriver(request, adminToken, bowl.id, offOrder.id, drvId);

  try {
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });

    await page.goto(`/driver/${twoPin.id}`);
    await expect(page.getByTestId('driver-detail-code')).toContainText(twoPin.code);
    const card = page.getByTestId('driver-detail-route-map');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.locator('.leaflet-container')).toHaveCount(1);
    // BOTH CircleMarkers mount in the single fitted container (session-160
    // receipt proof mirrored: SVG paths, never tile pixels — tiles are external).
    await expect(card.locator('path.leaflet-interactive')).toHaveCount(2);
    await expect(page.getByTestId('driver-detail-route-dropoff-legend')).toContainText(
      'To the drop-off pin',
    );
    // The external ladder survives the adoption: one CTA per real pair, and
    // the drop-off href carries the SNAPSHOT coordinates, not echoed text.
    await expect(page.getByTestId('driver-detail-pickup-maps')).toHaveCount(1);
    await expect(page.getByTestId('driver-detail-dropoff-maps')).toHaveAttribute(
      'href',
      /query=-6\.2088/,
    );

    // Off-map job: zero map DOM, zero pickup CTA — the text cards carry.
    await page.goto(`/driver/${offOrder.id}`);
    await expect(page.getByTestId('driver-detail-code')).toContainText(offOrder.code);
    await expect(page.getByTestId('driver-detail-route-map')).toHaveCount(0);
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
    await expect(page.getByTestId('driver-detail-pickup-maps')).toHaveCount(0);
    await expect(page.getByTestId('driver-detail-dropoff')).toContainText('Off Map Tester');
  } finally {
    await cancelOrder(request, ownerToken, fx.restaurantId, twoPin.id);
    await cancelOrder(request, adminToken, bowl.id, offOrder.id);
  }
});

/**
 * Session 231 (Phase 33 #2) — boundary parity for the NEW mount site.
 * The dynamic() + LazyFeedBoundary wrap lives INSIDE OrderRouteMapView at
 * its choke point (session-208), so every present+future consumer inherits
 * the absorb — this leg proves it for the driver detail specifically: with
 * the Leaflet chunks unreachable the card FRAME (static page DOM) and the
 * whole job read keep painting; neither the loading skeleton nor a Leaflet
 * mount lingers, and no error screen swallows the route.
 */
test('unfetchable Leaflet chunks absorb to the card frame — the job data keeps painting', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const driverToken = await loginToken(request, 'driver@foodorder.app');
  const fx = await warungFixture(request);
  const drvId = await driverId(request, driverToken);
  const order = await createOrder(request, fx, { token: demoToken });
  await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
  try {
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await blockChunks(page, lazyMapChunks(), 'Leaflet islands');
    await page.goto(`/driver/${order.id}`);
    await expect(page.getByTestId('driver-detail-code')).toContainText(order.code, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('driver-detail-pickup')).toContainText('Warung Nusantara');
    await expect(page.getByTestId('driver-detail-items')).toContainText('1 × Nasi Goreng Spesial');
    // Static frame stays; lazy mount and skeleton both go.
    await expect(page.getByTestId('driver-detail-route-map')).toBeVisible();
    await expect(page.locator('.leaflet-container')).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId('route-map-skeleton')).toHaveCount(0);
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId('driver-detail-code')).toContainText(order.code);
    await expect(page.locator('.leaflet-container')).toHaveCount(0);
  } finally {
    await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
  }
});
