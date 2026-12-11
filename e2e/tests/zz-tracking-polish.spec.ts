import { expect, test } from '@playwright/test';
import {
  API,
  WEB,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  timed,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Tracking-page delivery polish (Phase 12 product item, session 119).
 *
 * Contract under test: GET /orders/:id embeds `delivery` ONLY while the
 * order is `delivering` — the SSR receipt page renders the assigned
 * driver's FIRST name plus the "usually ~N min left" countdown derived
 * from session 113's per-restaurant ETA; every other status ships no card.
 *
 * Doctrine notes:
 * - The minute value is NEVER an absolute pin: earlier suite specs may
 *   have completed more Warung orders, shifting the 20-row median, and the
 *   countdown shrinks second by second. Session 198 (Phase 25 #1) replaced
 *   the old strict DOM==pre-render-API equality — a windowed race, since
 *   `remainingMinutes` is a pure function of wall-clock now — with a
 *   BRACKETING contract: the render-time value must lie between two API
 *   reads taken around it. Window-free by construction at any runner speed.
 * - The fixture order is created and driven entirely via API with its OWN
 *   proof email, so nothing shared (FO-SEED*) is consumed.
 * - File name sorts after every other zz-* spec: it is the LAST state
 *   consumer in the suite.
 */

const PROOF = 'tracking-polish@example.com';

function tokenSub(token: string): string {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
}

async function driveToDelivering(
  request: any,
  fx: { restaurantId: string; menuItemId: string },
  customerToken: string,
  ownerToken: string,
  driverToken: string,
) {
  const order = await createOrder(request, fx, {
    token: customerToken,
    customerName: 'Tracking Polish Tester',
    contactPhone: '081200001190',
    contactEmail: PROOF,
    deliveryAddress: '1 Countdown Lane, Jakarta',
  });
  // shipped default: pending->confirmed requires a succeeded payment.
  await payOrder(request, customerToken, order.id);
  for (const status of ['confirmed', 'preparing']) {
    const moved = await request.patch(
      `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=${status}`,
      { headers: bearer(ownerToken) },
    );
    expect(moved.status(), await moved.text()).toBe(200);
  }
  const assigned = await timed('assign-driver', async () =>
    request.patch(`${API}/restaurants/${fx.restaurantId}/orders/${order.id}/driver`, {
      data: { driverId: tokenSub(driverToken) },
      headers: bearer(ownerToken),
    }),
  );
  expect(assigned.status(), await assigned.text()).toBe(200);
  return order;
}

async function moveDelivering(request: any, fx: any, ownerToken: string, orderId: string) {
  const moved = await request.patch(
    `${API}/restaurants/${fx.restaurantId}/orders/${orderId}/status?status=delivering`,
    { headers: bearer(ownerToken) },
  );
  expect(moved.status(), await moved.text()).toBe(200);
}

test.describe('tracking-page delivery polish', () => {
  test('preparing ships no card; after the delivering flip the card names the driver and counts down', async ({
    request,
    page,
  }) => {
    const fx = await warungFixture(request);
    const customerToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const order = await driveToDelivering(request, fx, customerToken, ownerToken, driverToken);

    // NEGATIVE GATE (read-only proof first): still `preparing` — the
    // receipt renders, the card does NOT exist, and the API carries no key.
    const apiBefore = await (
      await request.get(`${API}/orders/${order.id}?contactEmail=${PROOF}`)
    ).json();
    expect(apiBefore.status).toBe('preparing');
    expect('delivery' in apiBefore, 'non-delivering receipt must not carry delivery').toBe(false);
    await page.goto(`${WEB}/orders/${order.id}?email=${PROOF}`);
    await expect(page.getByTestId('tracking-delivery')).toHaveCount(0);

    // The flip under test.
    await moveDelivering(request, fx, ownerToken, order.id);

    const api = await (await request.get(`${API}/orders/${order.id}?contactEmail=${PROOF}`)).json();
    const view = api.delivery;
    expect(view, 'delivering receipt must embed delivery').not.toBeNull();
    expect(view.driverFirstName, 'seeded driver "Demo Driver" -> first token').toBe('Demo');
    expect(['observed', 'estimate']).toContain(view.etaSource);
    expect(Number.isInteger(view.sampleCount)).toBe(true);
    if (view.etaSource === 'observed') {
      expect(view.sampleCount).toBeGreaterThanOrEqual(5);
    } else {
      expect(view.sampleCount).toBeLessThan(5);
    }
    expect(Number.isInteger(view.remainingMinutes)).toBe(true);
    expect(view.remainingMinutes).toBeGreaterThanOrEqual(0);

    await page.goto(`${WEB}/orders/${order.id}?email=${PROOF}`);
    const card = page.getByTestId('tracking-delivery');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('tracking-delivery-driver')).toContainText('Demo');
    const etaText = (await page.getByTestId('tracking-delivery-eta').textContent()) ?? '';
    // WINDOW-FREE BRACKET (session 198): read the derivation again AFTER
    // the DOM read. remainingMinutes = max(0, ceil((eta - elapsed)/60)) is
    // strictly non-increasing in wall-clock time, so the two reads sandwich
    // whatever minute the render (or the feed tick) displayed - the
    // assertion cannot lose a ceil boundary the way the old toBe could.
    const apiAfter = await (
      await request.get(`${API}/orders/${order.id}?contactEmail=${PROOF}`)
    ).json();
    const after = apiAfter.delivery;
    expect(after, 'post-render read must still embed delivery').not.toBeNull();
    expect(Number.isInteger(after.remainingMinutes)).toBe(true);
    expect(after.remainingMinutes).toBeLessThanOrEqual(view.remainingMinutes);
    // Copy ladder: real minutes OR the honest floor — never garbage.
    const soon = etaText === 'Arriving any moment now';
    const m = etaText.match(/^Usually ~(\d+) min left$/);
    expect(soon || m, `unexpected eta copy: ${JSON.stringify(etaText)}`).toBeTruthy();
    if (m) {
      const n = Number(m[1]);
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(view.remainingMinutes);
      expect(n).toBeGreaterThanOrEqual(after.remainingMinutes);
    } else {
      // The floor copy renders ONLY for remainingMinutes === 0, and the
      // countdown never rises back - a later read must still say zero.
      expect(after.remainingMinutes, 'soon copy without a zero bracket').toBe(0);
    }
  });

  test('ID locale renders the localized driver line and countdown', async ({
    request,
    page,
  }) => {
    const fx = await warungFixture(request);
    const customerToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const order = await driveToDelivering(request, fx, customerToken, ownerToken, driverToken);
    await moveDelivering(request, fx, ownerToken, order.id);

    await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
    await page.goto(`${WEB}/orders/${order.id}?email=${PROOF}`);
    await expect(page.getByTestId('tracking-delivery')).toBeVisible();
    await expect(page.getByTestId('tracking-delivery-driver')).toContainText('Demo');
    const etaText = (await page.getByTestId('tracking-delivery-eta').textContent()) ?? '';
    expect(
      etaText === 'Tiba sebentar lagi' || /^Biasanya sisa ~\d+ mnt$/.test(etaText),
      `unexpected ID eta copy: ${JSON.stringify(etaText)}`,
    ).toBeTruthy();
  });
});
