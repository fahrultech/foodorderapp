/**
 * Session 258 (Phase 39 #2) — driver DETAIL surface mobile parity at 360x800.
 *
 * Session 256/257 proved the driver BOARD and the kitchen board at phone
 * width; this file mirrors the same pin shapes onto `/driver/[orderId]`,
 * the cue deep link a courier lands on mid-scroll (session 225/226):
 *   1. no horizontal scroll on the gates and the loaded job card,
 *   2. 44px tap targets (WCAG 2.5.5) on every interactive control:
 *      the signed-out gate CTA, the non-driver card CTA, the back link,
 *      the call link, the "Open in Maps" pickup CTA, the route card's
 *      Leaflet zoom anchors (session 263), and the sticky
 *      footer CTA,
 *   3. a compact-only sticky footer owning the VIEWED job's ladder rung
 *      (session-256 idiom: matchMedia render gate, sticky bottom,
 *      safe-area padding, same compiled class set, zero new message
 *      keys), with the action-error strip landing INSIDE the footer, in
 *      the thumb zone, above the CTA,
 *   4. the footer tracks the LIVE FEED: no rung at `confirmed` (renders
 *      NOTHING, never an empty-state lie), appears once a feed-driven
 *      re-read relights `preparing`, and the SAME handle then flips
 *      Start delivery -> Mark delivered after the real move — the
 *      sticky ladder never outlives the rung the server says exists,
 *   5. the footer NEVER renders on desktop viewports (session-83 rule:
 *      absent, not hidden — the desktop detail specs' strict locators
 *      rely on exactly one handle per label).
 *
 * State honesty (suite contract): FO-SEED3 is read-only here (the desktop
 * leg only LOADS it — focus-skip-a11y's tab walk and the board's
 * derivation still own that row). The live leg drives its OWN order
 * (create -> pay -> owner-confirm -> assign), watches the footer appear
 * from `confirmed` (no rung -> silent re-read -> rung), performs ONE
 * real preparing->delivering move from the footer CTA, and UNASSIGNS the
 * driver in finally (delivering is not terminal -> legal; same cleanup
 * contract as zz-driver-mobile-parity, so the seeded inbox shape is
 * restored and the later foreign-404/new-job-cue/portal specs ride
 * untouched baselines). Fixture costs: 1 payment (429-tolerant helper),
 * 3 API logins + 2 UI logins, 0 registrations.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000404';

async function expectNoHorizontalScroll(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      { message: 'document must not scroll horizontally at 360px' },
    )
    .toBeLessThanOrEqual(1);
}

async function expectTapTarget(locator: Locator, min = 44) {
  const box = await locator.boundingBox();
  expect(box, 'control must have a bounding box').not.toBeNull();
  expect(box!.width, `tap target width ${box!.width} < ${min}`).toBeGreaterThanOrEqual(min);
  expect(box!.height, `tap target height ${box!.height} < ${min}`).toBeGreaterThanOrEqual(min);
}

/** Viewport-pinned: the footer's bottom edge sits at the viewport bottom. */
async function expectPinnedToBottom(bar: Locator) {
  const box = await bar.boundingBox();
  expect(box, 'sticky footer must have a bounding box').not.toBeNull();
  expect(box!.y + box!.height).toBeGreaterThanOrEqual(796);
  expect(box!.y + box!.height).toBeLessThanOrEqual(801);
}

async function patchOwnerStatus(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  status: string,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
    { headers: bearer(ownerToken), data: {} },
  );
  expect(res.status(), await res.text()).toBe(200);
}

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

test.describe('driver job detail at 360x800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('signed-out gate and non-driver card fit 360px with 44px CTAs', async ({ page }) => {
    // The gate renders before any assignment matters, so an unknown uuid
    // is a legal deep-link target for this leg (the cards below never read).
    await page.goto(`/driver/${UNKNOWN_UUID}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign in to view deliveries' }),
    ).toBeVisible({ timeout: 15_000 });
    await expectNoHorizontalScroll(page);
    // The gate CTA is scoped by href — the shared header carries its own
    // localized Sign in link on the same page (session-256 idiom).
    await expectTapTarget(page.locator('a[href="/login?next=/driver"]'));
    // No sticky footer on a gate card: there is no job to reach.
    await expect(page.getByTestId('mobile-driver-detail-footer')).toHaveCount(0);

    // A signed-in NON-driver gets the access card — same geometry contract.
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto(`/driver/${UNKNOWN_UUID}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Driver access required' }),
    ).toBeVisible({ timeout: 15_000 });
    await expectNoHorizontalScroll(page);
    await expectTapTarget(page.getByTestId('driver-access-cta'));
    await expect(page.getByTestId('mobile-driver-detail-footer')).toHaveCount(0);
  });

  test('own job: footer tracks the live rung and the CTA drives the ladder', async ({
    page,
    request,
  }) => {
    test.setTimeout(150_000);
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const fx = await warungFixture(request);
    const order = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Driver Detail Mobile E2E',
      contactEmail: 'driver-detail-mobile-e2e@example.com',
    });
    await payOrder(request, demoToken, order.id);
    await patchOwnerStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');

    const me = await request.get(`${API}/auth/me`, { headers: bearer(driverToken) });
    expect(me.status()).toBe(200);
    const driverId = (await me.json()).id as string;
    await assignDriver(request, ownerToken, fx.restaurantId, order.id, driverId);

    try {
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await page.goto(`/driver/${order.id}`);
      await expect(page.getByTestId('driver-detail-code')).toHaveText(`Delivery ${order.code}`, {
        timeout: 15_000,
      });

      await expectNoHorizontalScroll(page);

      // Every existing handle meets the tap-target floor.
      await expectTapTarget(page.getByTestId('driver-detail-back'));
      await expectTapTarget(page.getByTestId('driver-detail-call'));
      await expectTapTarget(page.getByTestId('driver-detail-pickup-maps'));

      // Session 263 (Phase 40 #2): the in-app route card's Leaflet zoom
      // anchors ride the same floor now — ONE globals rule widened both
      // 30px anchors to 44; the card DOM (and the desktop walk specs'
      // tab-stop tail) is unchanged.
      await expect(
        page.getByTestId('driver-detail-route-map').locator('.leaflet-container'),
      ).toBeVisible({ timeout: 15_000 });
      await expectTapTarget(page.locator('.leaflet-control-zoom-in'));
      await expectTapTarget(page.locator('.leaflet-control-zoom-out'));

      // `confirmed` carries NO driver rung: the sticky footer renders
      // NOTHING (session-256 rule — never an empty-state lie).
      const footer = page.getByTestId('mobile-driver-detail-footer');
      await expect(footer).toHaveCount(0);
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Confirmed');

      // The owner moves the row to `preparing`; the feed-driven silent
      // re-read relights the pill AND grows the rung (the ladder only
      // ever mirrors what the SERVER row says).
      await patchOwnerStatus(request, ownerToken, fx.restaurantId, order.id, 'preparing');
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Ready for pickup', {
        timeout: 15_000,
      });
      await expect(footer).toBeVisible({ timeout: 15_000 });
      expect(await footer.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
      await expect(footer).toContainText(order.code);
      const cta = footer.getByRole('button');
      expect(await footer.getByRole('button').count()).toBe(1);
      await expect(cta).toHaveText('Start delivery');
      await expectTapTarget(cta);

      // The page scrolls, the footer stays pinned at the viewport bottom.
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight))
        .toBe(true);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectPinnedToBottom(footer);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(footer).toBeInViewport();
      await expectNoHorizontalScroll(page);

      // The footer CTA IS the ladder: a real preparing->delivering move on
      // MY order — the pill repaints, the polite region announces, and the
      // same handle flips to the NEXT rung (the server row mirrored).
      await cta.click();
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Delivering', {
        timeout: 10_000,
      });
      await expect(page.getByTestId('driver-detail-live-region')).toContainText(order.code, {
        timeout: 10_000,
      });
      await expect(cta).toHaveText('Mark delivered');
      await expectTapTarget(cta);
      await expectNoHorizontalScroll(page);
    } finally {
      // Unassign (legal from delivering — not terminal) so the seeded
      // inbox shape is restored for the specs sorting later (board-parity
      // cleanup contract).
      const res = await request
        .patch(`${API}/restaurants/${fx.restaurantId}/orders/${order.id}/driver`, {
          headers: bearer(ownerToken),
          data: { driverId: null },
        })
        .catch(() => null);
      expect(res ? [200, 409].includes(res.status()) : false).toBe(true);
    }
  });
});

test.describe('driver detail on desktop keeps ONE handle', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('no compact footer in the DOM at all on desktop', async ({ page, request }) => {
    // Read-only pin on FO-SEED3 (never advanced here): the desktop detail
    // view must not carry ANY compact footer node — matchMedia-gated,
    // absent not hidden (session-83 rule).
    const token = await loginToken(request, 'driver@foodorder.app');
    const res = await request.get(`${API}/driver/orders`, { headers: bearer(token) });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { items: Array<{ id: string; code: string }> };
    const seed3 = body.items.find((item) => item.code === 'FO-SEED3');
    expect(seed3, 'the seed must keep FO-SEED3 assigned to the driver').toBeTruthy();

    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await page.goto(`/driver/${seed3!.id}`);
    await expect(page.getByTestId('driver-detail-code')).toContainText('FO-SEED3', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('mobile-driver-detail-footer')).toHaveCount(0);
  });
});
