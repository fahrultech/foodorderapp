/**
 * Session 257 (Phase 39 #1) — kitchen display mobile parity at 360x800.
 *
 * Mirrors the session-256 zz-driver-mobile-parity pin shapes onto the
 * kitchen board (apps/web/app/dashboard/kitchen/page.tsx):
 *   1. no horizontal scroll on the gates and the loaded board,
 *   2. 44px tap targets (WCAG 2.5.5) on every interactive control:
 *      the signed-out gate CTA, the non-owner card CTA, live pill,
 *      Refresh, the restaurant select, the card ladder button, the cue
 *      row's link, and the sticky footer CTA,
 *   3. a compact-only sticky footer owning the MOST URGENT open ticket
 *      (LANES order x oldestFirst = the first lane card on phones),
 *      pinned to the viewport bottom while the board scrolls, plus the
 *      new-order cue landing in the thumb zone (inside the footer)
 *      instead of the header zone,
 *   4. the footer NEVER renders on desktop viewports (session-83 rule:
 *      absent, not hidden) and renders NOTHING while a quiet board has
 *      no cue (never an empty-state lie),
 *   5. the footer CTA drives the SAME ladder as the card button (real
 *      confirmed->preparing move, card relit in the next lane).
 *
 * State honesty (suite contract): this file never advances a seeded row.
 * The loaded-board mirror is DERIVED FROM THE DOM (residue from earlier
 * tail specs is legitimate, same lesson as session 256 run 1); the live
 * leg runs on SEOUL STREET, whose active lanes are seed-empty (FO-SEED5
 * is pending, FO-SEED6 cancelled) and which no earlier zz-* spec leaves
 * orders on - so a quiet board is a real precondition, asserted via the
 * honest kitchen-board-empty card, and the own-job footer move is safe.
 * The order is CANCELLED from `preparing` in finally (legal edge), so
 * Seoul goes back to seed-quiet for the specs sorting later. Fixture
 * costs: 1 payment (429-tolerant helper), 2 API logins + 4 UI logins.
 * No user registrations (admin user-count pins safe).
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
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

async function openKitchen(page: Page, ownerEmail: string, restaurantName: string) {
  await signInUi(page, ownerEmail, { goto: '/login?next=/dashboard/kitchen' });
  await expect(
    page.getByRole('heading', { level: 1, name: /^(Kitchen display|Tampilan dapur)$/ }),
  ).toBeVisible();
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: restaurantName });
  await expect(page.getByTestId('kitchen-board')).toBeVisible();
}

/** Seed fixture: Seoul Street + Tteokbokki ids (1500 clears the 1000 min). */
async function seoulFixture(request: APIRequestContext) {
  const list = await (await request.get(`${API}/restaurants?search=Seoul`)).json();
  const seoul = list.items.find((r: { name: string }) => r.name === 'Seoul Street');
  expect(seoul, 'seed fixture: Seoul Street').toBeTruthy();
  const detail = await (await request.get(`${API}/restaurants/${seoul.id}`)).json();
  const dish = detail.menuItems.find((m: { name: string }) => m.name === 'Tteokbokki');
  expect(dish, 'seed fixture: Tteokbokki').toBeTruthy();
  return { restaurantId: seoul.id as string, menuItemId: dish.id as string };
}

async function patchStatus(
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

test.describe('kitchen board at 360x800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('signed-out gate and non-owner card fit 360px with 44px CTAs', async ({ page }) => {
    await page.goto('/dashboard/kitchen');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign in to open the kitchen display' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
    // Scoped by href - the shared header carries its own localized Sign in
    // link on the same page (session-256 idiom).
    await expectTapTarget(page.locator('a[href="/login?next=/dashboard/kitchen"]'));
    // No sticky footer on a gate card: there is no job to reach.
    await expect(page.getByTestId('mobile-kitchen-footer')).toHaveCount(0);

    // A signed-in NON-owner gets the team card - same geometry contract.
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto('/dashboard/kitchen');
    await expect(
      page.getByRole('heading', { level: 1, name: 'This display is for restaurant teams' }),
    ).toBeVisible();
    await expectNoHorizontalScroll(page);
    // Scoped by href + main - the shared header also carries an
    // a[href="/orders/my"] "My orders" link on a signed-in page.
    await expectTapTarget(page.locator('main a[href="/orders/my"]'));
    await expect(page.getByTestId('mobile-kitchen-footer')).toHaveCount(0);
  });

  test('loaded board: sticky job footer, 44px ladder, no sideways scroll', async ({ page }) => {
    test.setTimeout(90_000);
    await openKitchen(page, 'owner@foodorder.app', 'Warung Nusantara');

    await expectNoHorizontalScroll(page);

    // Every control meets the tap-target floor.
    await expectTapTarget(page.locator('[data-feed-transport]'));
    await expectTapTarget(page.getByTestId('kitchen-refresh'));
    await expectTapTarget(page.locator('label select'));
    const footer = page.getByTestId('mobile-kitchen-footer');
    await expect(footer).toBeVisible();

    // The footer mirrors the FIRST actionable card - DERIVED from the DOM,
    // never seed-absolute (session-256 run-1 lesson: earlier tail specs
    // legitimately leave residue rows, and the board's first actionable
    // ticket is whatever DOM order says).
    const cards = page.locator('article[data-testid^="kitchen-card-"]');
    let firstCode: string | null = null;
    let firstLabel: string | null = null;
    const cardCount = await cards.count();
    for (let i = 0; i < cardCount; i += 1) {
      const card = cards.nth(i);
      const button = card.locator('button').first();
      if ((await button.count()) > 0) {
        const testid = await card.getAttribute('data-testid');
        firstCode = (testid ?? '').replace('kitchen-card-', '');
        firstLabel = await button.textContent();
        break;
      }
    }
    expect(firstCode, 'board must expose at least one actionable job').not.toBeNull();
    await expect(footer).toContainText(firstCode!);
    const cta = footer.getByRole('button');
    await expect(cta).toHaveText(firstLabel!);
    await expectTapTarget(cta);
    // The mirrored card's own button carries the same aria name - ONE job,
    // two handles, never a third (footer button count is exactly 1).
    expect(await footer.getByRole('button').count()).toBe(1);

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
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const seoul = await seoulFixture(request);
    let order: { id: string; code: string } | null = null;

    try {
      await openKitchen(page, 'owner@foodorder.app', 'Seoul Street');
      // Honest-quiet precondition: Seoul's active lanes are seed-empty, so
      // the board ships its quiet card AND NO FOOTER (no cue, no job ->
      // renders NOTHING, never an empty-state lie).
      await expect(page.getByTestId('kitchen-board-empty')).toBeVisible();
      await expect(page.getByTestId('mobile-kitchen-footer')).toHaveCount(0);
      // The cue is a PUSH feature: pin the WS rung before trusting a cue.
      await expect(page.locator('[data-feed-transport]')).toHaveAttribute(
        'data-feed-transport',
        'ws',
        { timeout: 10_000 },
      );

      const orderCreated = await createOrder(request, seoul, {
        token: demoToken,
        customerName: 'Kitchen Mobile E2E',
        contactEmail: 'kitchen-mobile-e2e@example.com',
      });
      order = orderCreated;

      // (1) The cue lands in the THUMB ZONE: inside the sticky footer, in
      // viewport WITHOUT scrolling, anchored by code (never localized copy).
      const cue = page.getByTestId('kitchen-new-order-cue');
      await expect(cue).toBeVisible({ timeout: 10_000 });
      await expect(cue).toHaveAttribute('data-order-code', order.code);
      const footer = page.getByTestId('mobile-kitchen-footer');
      await expect(footer.getByTestId('kitchen-new-order-cue')).toBeVisible();
      await expect(cue).toBeInViewport();
      const cueBox = await cue.boundingBox();
      expect(cueBox, 'cue row must have a bounding box').not.toBeNull();
      expect(cueBox!.y + cueBox!.height).toBeGreaterThanOrEqual(700);
      await expectTapTarget(page.getByTestId('kitchen-cue-open'));
      // Cue-only on a quiet board: NO ghost CTA until a job exists.
      expect(await footer.getByRole('button').count()).toBe(0);

      // (2) Pay + accept: the debounced silent sync inserts the card in the
      // confirmed lane and the footer starts mirroring it (the ONLY open
      // ticket on this room -> first actionable by construction).
      await payOrder(request, demoToken, order.id);
      await patchStatus(request, ownerToken, seoul.restaurantId, order.id, 'confirmed');
      const mine = page.getByTestId(`kitchen-card-${order.code}`);
      await expect(page.getByTestId('kitchen-lane-confirmed')).toContainText(order.code, {
        timeout: 15_000,
      });
      const cta = footer.getByRole('button', {
        name: `Start preparing for order ${order.code}`,
      });
      await expect(cta).toBeVisible({ timeout: 15_000 });
      await expectTapTarget(cta);

      // (3) The footer CTA IS the ladder: a real confirmed->preparing move
      // on MY order, mirrored into the lanes.
      await cta.click();
      await expect(page.getByTestId('kitchen-lane-preparing')).toContainText(order.code, {
        timeout: 10_000,
      });
      await expect(page.getByTestId('kitchen-lane-confirmed')).not.toContainText(order.code);
    } finally {
      // Cancel from preparing (legal edge) so Seoul returns to seed-quiet.
      if (order) {
        const res = await request
          .patch(`${API}/restaurants/${seoul.restaurantId}/orders/${order.id}/status?status=cancelled`,
            { headers: bearer(ownerToken), data: {} })
          .catch(() => null);
        expect(res ? [200, 409].includes(res.status()) : false).toBe(true);
      }
    }
  });
});

test.describe('kitchen board on desktop keeps ONE handle', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('no compact footer in the DOM at all on desktop', async ({ page }) => {
    await openKitchen(page, 'owner@foodorder.app', 'Warung Nusantara');
    await expect(page.getByTestId('kitchen-card-FO-SEED2')).toBeVisible();
    // matchMedia-gated: absent, not hidden (session-83 rule).
    await expect(page.getByTestId('mobile-kitchen-footer')).toHaveCount(0);
  });
});
