/**
 * Session 250 (Phase 37 #4) — late-surface empty/loading/error parity.
 * The session-91 honesty audit predates the surfaces that shipped after it;
 * this spec pins the contract on all three, mirroring portal-states.spec.ts:
 *
 *  - `/driver/[orderId]` (shipped session 225/226 — the CODE already split,
 *    nothing pinned it): a dead read answers the `api-offline` card and
 *    NEVER the not-found card; a 4xx answers `portal-load-failed`; Try
 *    again recovers the real job row;
 *  - `/dashboard/reviews` (session 102): the auth→list window now rides a
 *    skeleton (`reviews-loading` — it used to paint a bare header); a dead
 *    feed answers the offline card EN + ID, NEVER the "No reviews yet"
 *    claim; and — the real bug fixed here — a FAILED LOAD MORE keeps the
 *    already-loaded rows on screen with the amber `rv-more-failed` strip
 *    instead of hiding the whole list behind a page-level card;
 *  - the OrderAgain island (session 107): both rungs dead renders the
 *    COMPACT `api-offline` card inside the history card (kind split +
 *    retry button now ride the shared furniture); a 4xx renders the
 *    compact `portal-load-failed` with the API's own message; releasing
 *    the interception and clicking Try again runs the real ladder.
 *
 * Read-only by design: every failure state is forged with `page.route`;
 * the real-API steps are reads (or the ephemeral-context cart the receipt
 * specs already use). FO-SEED3 stays untouched for the later zz-* specs;
 * no registrations, no payments, no mutations. File sorts BEFORE the zz-*
 * tail and before portal-states' siblings that consume state.
 */
import { expect, type Page, test } from '@playwright/test';
import { API, bearer, loginToken, signInUi } from '../helpers/fixtures';

const DEMO = 'demo@foodorder.app';
const OWNER = 'owner@foodorder.app';
const DRIVER = 'driver@foodorder.app';

const DETAIL_PATTERN = '**/api/driver/orders';
const REVIEWS_FEED = '**/api/restaurants/*/reviews**';

function errorBody(code: string, message: string) {
  return JSON.stringify({ error: { code, message, details: null } });
}

/** Hold a route's response for `ms` (the loading-skeletons idiom), then let
 *  the REAL request continue — no data is forged for this leg. */
async function delayContinue(page: Page, pattern: string, ms: number) {
  await page.route(pattern, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
}

async function driverSeed3Id(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const token = await loginToken(request, DRIVER);
  const res = await request.get(`${API}/driver/orders`, { headers: bearer(token) });
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { items: Array<{ id: string; code: string }> };
  const seed3 = body.items.find((item) => item.code === 'FO-SEED3');
  expect(seed3, 'the seed must keep FO-SEED3 assigned to the driver').toBeTruthy();
  return seed3!.id;
}

/** One synthetic reviews page: 50 well-formed rows, 60 claimed total. */
function syntheticFeed(page: number) {
  const items = Array.from({ length: 50 }, (_, index) => ({
    id: `0f0f0f0f-0f0f-4f0f-8f0f-${String(index + page * 100).padStart(12, '0')}`,
    orderId: '0e0e0e0e-0e0e-4e0e-8e0e-0e0e0e0e0e0e',
    orderCode: `FO-SYN${String(index + page * 100)}`,
    restaurantId: '0c0c0c0c-0c0c-4c0c-8c0c-0c0c0c0c0c0c',
    restaurantName: 'Synthetic Kitchen',
    restaurantSlug: 'synthetic-kitchen',
    reviewerName: `Reviewer ${index}`,
    rating: 4,
    comment: null,
    reply: null,
    repliedAt: null,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
  }));
  return JSON.stringify({ items, total: 60, page, limit: 50, rating: 4.2, ratingCount: 60 });
}

test('driver detail: a dead read answers the offline card, NEVER the not-found card; Try again recovers', async ({
  page,
  request,
}) => {
  const id = await driverSeed3Id(request);
  // /driver while signed OUT renders the gate card (no #email form) — the
  // login surface is /login, like portal-states does it.
  await signInUi(page, DRIVER, { goto: '/login' });
  await page.route(`${DETAIL_PATTERN}/${id}`, (route) => route.abort());
  await page.goto(`/driver/${id}`);

  await expect(page.getByTestId('api-offline')).toBeVisible();
  // THE LIE PIN: a 404-shaped not-found card over a mere transport failure
  // would tell the courier the job vanished when nothing says that.
  await expect(page.getByTestId('driver-detail-notfound')).toHaveCount(0);
  await expect(page.getByTestId('driver-detail-code')).toHaveCount(0);

  // Release + in-page retry: the real assigned row paints.
  await page.unroute(`${DETAIL_PATTERN}/${id}`);
  await page.getByTestId('api-offline').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('driver-detail-code')).toHaveText('Delivery FO-SEED3');
  await expect(page.getByTestId('api-offline')).toHaveCount(0);
});

test('driver detail: a 4xx failure is the plain retry card, not the offline card', async ({
  page,
  request,
}) => {
  const id = await driverSeed3Id(request);
  await signInUi(page, DRIVER, { goto: '/login' });
  await page.route(`${DETAIL_PATTERN}/${id}`, (route) =>
    route.fulfill({
      status: 418,
      contentType: 'application/json',
      body: errorBody('TEAPOT', 'no view for you'),
    }),
  );
  await page.goto(`/driver/${id}`);

  await expect(page.getByTestId('portal-load-failed')).toBeVisible();
  await expect(page.getByTestId('portal-load-failed')).toContainText('no view for you');
  await expect(page.getByTestId('api-offline')).toHaveCount(0);
  await expect(page.getByTestId('driver-detail-notfound')).toHaveCount(0);
  await page.unroute(`${DETAIL_PATTERN}/${id}`);
});

test('reviews: the first paint rides a skeleton, never a bare header, then the picker', async ({
  page,
}) => {
  await signInUi(page, OWNER, { goto: '/login' });
  await delayContinue(page, '**/api/restaurants/mine', 900);
  await page.goto('/dashboard/reviews');

  // In-flight window: the skeleton owns the content area.
  const skeleton = page.getByTestId('reviews-loading');
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByTestId('api-offline')).toHaveCount(0);
  await expect(page.getByTestId('portal-load-failed')).toHaveCount(0);
  await expect(page.getByTestId('review-rating-line')).toHaveCount(0);

  // The real list lands: switcher + rows, skeleton gone.
  await expect(page.locator('label select')).toBeVisible();
  await expect(skeleton).toHaveCount(0);
  await page.unroute('**/api/restaurants/mine');
});

test('reviews: a dead feed answers the offline card (EN + ID), NEVER the "No reviews yet" claim', async ({
  page,
}) => {
  await signInUi(page, OWNER, { goto: '/login' });
  await page.route(REVIEWS_FEED, (route) => route.abort());
  await page.goto('/dashboard/reviews');

  await expect(page.getByTestId('api-offline')).toBeVisible();
  // THE LIE PIN: the empty claim (and the honest rating line) may only
  // render over a SUCCESSFUL load (rows is a real array).
  await expect(page.getByTestId('review-rating-line')).toHaveCount(0);
  await expect(page.getByText('No reviews yet')).toHaveCount(0);

  // Retry releases the interception: the real seeded feed lands.
  await page.unroute(REVIEWS_FEED);
  await page.getByTestId('api-offline').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('api-offline')).toHaveCount(0);
  await expect(page.getByTestId('review-rating-line')).toBeVisible();

  // ID locale: the same card speaks Indonesian (existing PortalStates keys).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: 'http://localhost:3000' }]);
  await page.route(REVIEWS_FEED, (route) => route.abort());
  await page.reload();
  await expect(page.getByTestId('api-offline')).toContainText(
    'Server kami sedang tidak dapat dijangkau',
  );
  await page.unroute(REVIEWS_FEED);
});

test('reviews: a failed Load more keeps the loaded rows + strip, never the page-level card', async ({
  page,
}) => {
  await signInUi(page, OWNER, { goto: '/login' });
  await page.route(REVIEWS_FEED, (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('page') === '2') {
      return route.fulfill({
        status: 418,
        contentType: 'application/json',
        body: errorBody('TEAPOT', 'page two refused'),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: syntheticFeed(1) });
  });
  await page.goto('/dashboard/reviews');

  await expect(page.getByTestId('owner-review-row')).toHaveCount(50);
  await expect(page.getByTestId('rv-load-more')).toBeVisible();
  await page.getByTestId('rv-load-more').click();

  // THE BUG PIN (session 250): the append failure used to flip the
  // page-level failure state and HIDE these 50 successfully loaded rows.
  await expect(page.getByTestId('rv-more-failed')).toBeVisible();
  await expect(page.getByTestId('rv-more-failed')).toContainText('page two refused');
  await expect(page.getByTestId('owner-review-row')).toHaveCount(50);
  await expect(page.getByTestId('portal-load-failed')).toHaveCount(0);
  await expect(page.getByTestId('api-offline')).toHaveCount(0);
  // The Load more button IS the retry affordance — still on screen, enabled.
  await expect(page.getByTestId('rv-load-more')).toBeEnabled();
  await page.unroute(REVIEWS_FEED);
});

test('order again: a fully dead ladder renders the compact offline card inside the history card', async ({
  page,
}) => {
  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  await page.locator('#orders-tab-completed').click();
  const card = page.locator('[data-testid="order-card-FO-SEED8"]');
  await expect(card).toBeVisible();

  // Both rungs down: the server plan read AND the public restaurant fallback.
  await page.route('**/buy-again-plan**', (route) => route.abort());
  await page.route('**/api/restaurants/*', (route) => route.abort());
  await card.locator('[data-testid="order-again-FO-SEED8"]').click();

  const anchor = card.getByTestId('order-again-error-FO-SEED8');
  await expect(anchor.getByTestId('api-offline')).toBeVisible();
  await expect(anchor.getByTestId('portal-load-failed')).toHaveCount(0);
  await expect(page.locator('[data-testid="order-again-result-FO-SEED8"]')).toHaveCount(0);
  await expect(page).toHaveURL(/\/orders\/my/);
  await page.unroute('**/buy-again-plan**');
  await page.unroute('**/api/restaurants/*');
});

test('order again: a 4xx renders the compact load-failed card with the API message; retry runs the real ladder', async ({
  page,
}) => {
  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  await page.locator('#orders-tab-completed').click();
  const card = page.locator('[data-testid="order-card-FO-SEED8"]');
  await expect(card).toBeVisible();

  await page.route('**/buy-again-plan**', (route) =>
    route.fulfill({ status: 418, contentType: 'application/json', body: errorBody('TEAPOT', 'menu closed') }),
  );
  await page.route('**/api/restaurants/*', (route) =>
    route.fulfill({ status: 418, contentType: 'application/json', body: errorBody('TEAPOT', 'menu closed') }),
  );
  await card.locator('[data-testid="order-again-FO-SEED8"]').click();

  const anchor = card.getByTestId('order-again-error-FO-SEED8');
  await expect(anchor.getByTestId('portal-load-failed')).toBeVisible();
  await expect(anchor.getByTestId('portal-load-failed')).toContainText('menu closed');
  await expect(anchor.getByTestId('api-offline')).toHaveCount(0);

  // Try again with the interception released: the REAL ladder runs and the
  // clean FO-SEED8 plan auto-routes to the restaurant (session-107
  // contract; the cart lives in this ephemeral context only).
  await page.unroute('**/buy-again-plan**');
  await page.unroute('**/api/restaurants/*');
  await anchor.getByTestId('portal-load-failed').getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/restaurants\/[0-9a-f-]+/, { timeout: 15_000 });
});
