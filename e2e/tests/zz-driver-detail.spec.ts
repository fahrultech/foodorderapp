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
 *    not-found copy) on a direct load.
 *
 * State honesty: every order is CANCELLED in finally ([200,409] state-honest
 * contract, session-220 idiom); FO-SEED3 is NEVER touched; no user
 * registrations (admin-count pins safe); no payments — the detail read is
 * assignment-scoped, payment state is irrelevant to it, keeping the shared
 * payments bucket untouched. zz-sorted: after admin/owner-analytics, and
 * `detail` sorts BEFORE `new-job-cue` — the cue leg here creates+assigns+
 * cancels its OWN order, so the later cue spec's snapshot baselines ride
 * untouched (the cancelled order leaves the active inbox anyway).
 * Fixture costs: 3 order creates + 3 assigns, 3 UI logins, 0 payments.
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
