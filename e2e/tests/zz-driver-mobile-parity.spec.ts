/**
 * Session 256 (Phase 38 #5) — driver portal mobile parity.
 *
 * Session 83 proved the storefront at 360x800; this file mirrors its pins
 * onto the driver live board (session 58) + ladder:
 *   1. no horizontal scroll on the gate and the loaded board,
 *   2. 44px tap targets (WCAG 2.5.5) on every interactive control:
 *      gate CTA, live pill, Refresh, the code deep link, the card ladder
 *      button, the cue row's link, and the sticky footer CTA,
 *   3. a compact-only sticky footer (session-83 matchMedia idiom) owning
 *      the FIRST actionable job's rung, pinned to the viewport bottom while
 *      the board scrolls, plus the new-assignment cue landing in the thumb
 *      zone (inside the footer) instead of the header zone,
 *   4. the footer NEVER renders on desktop viewports (the desktop specs'
 *      strict locators rely on exactly one handle per label),
 *   5. the footer CTA drives the SAME ladder as the card button (real
 *      preparing->delivering move, announced in the polite region).
 *
 * State honesty (suite contract): FO-SEED3 is read-only here — it is still
 * `preparing` at this file's sort slot (zz-driver-detail/detail-live never
 * touch it; zz-driver-portal, which consumes it, sorts later: 'm' < 'p').
 * The live leg drives its OWN order (create -> pay -> confirm -> preparing
 * -> assign), advances it from the footer CTA, and unassigns the driver in
 * finally (delivering is not terminal, so the unassign is legal and the
 * inbox goes back to the seed shape). Fixture costs: 1 payment
 * (429-tolerant helper), 3 API logins + 3 UI logins. No user registrations.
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

test.describe('driver board at 360x800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('signed-out gate and non-driver card fit 360px with 44px CTA', async ({ page }) => {
    await page.goto('/driver');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign in to view deliveries' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
    // The gate CTA is scoped by href — the shared header carries its own
    // localized Sign in link on the same page.
    await expectTapTarget(page.locator('a[href="/login?next=/driver"]'));

    // A signed-in NON-driver gets the access card — same geometry contract.
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto('/driver');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Driver access required' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
    // No sticky footer on a gate card: there is no job to reach.
    await expect(page.getByTestId('mobile-driver-footer')).toHaveCount(0);
  });

  test('loaded board: sticky job footer, 44px ladder, no sideways scroll', async ({ page }) => {
    test.setTimeout(90_000);
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();
    const card = page.getByTestId('driver-order-FO-SEED3');
    await expect(card).toBeVisible();

    await expectNoHorizontalScroll(page);

    // Every control meets the tap-target floor.
    await expectTapTarget(page.locator('[data-feed-transport]'));
    await expectTapTarget(page.getByTestId('driver-refresh'));
    await expectTapTarget(page.getByTestId('driver-order-open-FO-SEED3'));
    await expectTapTarget(card.getByRole('button', { name: 'Start delivery' }));

    // The compact footer exists, is sticky, and mirrors the FIRST
    // actionable card — DERIVED from the DOM, never seed-absolute: earlier
    // tail specs (the foreign-404 second-courier family) legitimately
    // leave DELIVERING orders assigned to the seeded courier (a delivering
    // row cannot be cancelled — 409 cleanup is their pinned contract), so
    // the newest actionable job is not necessarily FO-SEED3 mid-suite.
    const footer = page.getByTestId('mobile-driver-footer');
    await expect(footer).toBeVisible();
    const cards = page.locator('article[data-testid^="driver-order-"]');
    let firstCode: string | null = null;
    let firstLabel: string | null = null;
    const cardCount = await cards.count();
    for (let i = 0; i < cardCount; i += 1) {
      const card = cards.nth(i);
      const button = card.locator('button').first();
      if ((await button.count()) > 0) {
        const testid = await card.getAttribute('data-testid');
        firstCode = (testid ?? '').replace('driver-order-', '');
        firstLabel = await button.textContent();
        break;
      }
    }
    expect(firstCode, 'board must expose at least one actionable job').not.toBeNull();
    await expect(footer).toContainText(firstCode!);
    const cta = footer.getByRole('button');
    await expect(cta).toHaveText(firstLabel!);
    await expectTapTarget(cta);

    // The board scrolls and the footer stays pinned at the viewport bottom
    // (position sticky, not just somewhere below the fold).
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight))
      .toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await footer.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    await expectPinnedToBottom(footer);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(footer).toBeInViewport();
    await expectNoHorizontalScroll(page);
  });

  test('live job: cue lands in the thumb zone and the footer CTA moves the ladder', async ({
    page,
    request,
  }) => {
    test.setTimeout(150_000);
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const order = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Mobile Driver E2E',
      contactEmail: 'mobile-driver-e2e@example.com',
    });
    await payOrder(request, demoToken, order.id);
    await patchOwnerStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');
    await patchOwnerStatus(request, ownerToken, fx.restaurantId, order.id, 'preparing');

    const me = await request.get(`${API}/auth/me`, { headers: bearer(driverToken) });
    expect(me.status()).toBe(200);
    const driverId = (await me.json()).id as string;

    try {
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();
      const card = page.getByTestId('driver-order-FO-SEED3');
      await expect(card).toBeVisible(); // snapshot loaded — my order cannot cue yet
      // The cue only fires over the WS room — prove the feed is on it,
      // exactly like zz-driver-portal does.
      await expect(page.locator('[data-feed-transport]')).toHaveAttribute(
        'data-feed-transport',
        'ws',
        { timeout: 10_000 },
      );

      await assignDriver(request, ownerToken, fx.restaurantId, order.id, driverId);

      // (1) The cue lands in the THUMB ZONE: inside the sticky footer, in
      // viewport WITHOUT scrolling, anchored by code (never localized copy).
      const cue = page.getByTestId('driver-new-job-cue');
      await expect(cue).toBeVisible({ timeout: 10_000 });
      await expect(cue).toHaveAttribute('data-order-code', order.code);
      await expect(cue).toBeInViewport();
      const cueBox = await cue.boundingBox();
      expect(cueBox, 'cue row must have a bounding box').not.toBeNull();
      expect(cueBox!.y + cueBox!.height).toBeGreaterThanOrEqual(700);
      await expectTapTarget(page.getByTestId('driver-cue-open'));

      // (2) The debounced silent sync inserts the card; the freshest job
      // (createdAt DESC) becomes the footer's mirrored job.
      const mine = page.getByTestId(`driver-order-${order.code}`);
      await expect(mine).toBeVisible({ timeout: 15_000 });
      const footer = page.getByTestId('mobile-driver-footer');
      await expect(footer).toContainText(order.code);

      // (3) The footer CTA IS the ladder: a real preparing->delivering move
      // on MY order, mirrored into the card and the polite region.
      const cta = footer.getByRole('button');
      await expect(cta).toHaveText('Start delivery');
      await cta.click();
      await expect(mine).toContainText('Delivering', { timeout: 10_000 });
      await expect(page.getByTestId('driver-live-region')).toContainText(order.code, {
        timeout: 10_000,
      });
      // The seed fixture survived untouched: still preparing with its rung.
      await expect(card).toContainText('Ready for pickup');
    } finally {
      // Unassign (legal from delivering — not terminal) so the driver
      // inbox returns to the seed shape for later specs.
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

test.describe('driver board on desktop keeps ONE handle', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('no compact footer in the DOM at all on desktop', async ({ page }) => {
    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();
    await expect(page.getByTestId('driver-order-FO-SEED3')).toBeVisible();
    // matchMedia-gated: absent, not hidden (session-83 rule).
    await expect(page.getByTestId('mobile-driver-footer')).toHaveCount(0);
  });
});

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
