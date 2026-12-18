import { expect, test } from '@playwright/test';

import { createOrder, loginToken, signInUi, warungFixture } from '../helpers/fixtures';
import { lazyChunksCarrying, lazyFeedChunks, blockFeedChunks, routeEntryCarriesLiteral } from '../helpers/feed-chunks';

/**
 * Phase 27 #3 (session 207) — island-boundary parity for the receipt.
 * Session 197 made the receipt's OrderLiveFeed island lazy (and session 193
 * the RateOrderCard island), but left them WITHOUT the session-204 boundary:
 * a ChunkLoadError after the document loaded fell to the App Router default
 * error screen and blanked a receipt whose data was already painted. Both
 * arms now ride LazyFeedBoundary — these specs are the runtime contract:
 *
 *  - with the lazy feed chunks unreachable, the receipt still PAINTS: h1,
 *    Order progress, Items — and the island's own DOM (pill + polite live
 *    region) is ABSENT, the boundary having swallowed the reject. That is the
 *    designed degraded shape: it equals the offline-restore render, which
 *    gates the island off entirely (ReceiptBody's `offline` prop).
 *  - old tree (unguarded) fails these legs: the reject replaced the whole
 *    route, so the post-settle paint assertions go red — the RED-first proof
 *    ran against HEAD before the wrap landed.
 *  - the ratchet legs pin the LAZINESS itself on the receipt entry: no
 *    feed-stack literal and no RateOrderCard anchor may appear in
 *    /orders/[id]/page's manifest chunks (re-staticizing either island moves
 *    its bytes into the page entry, flips this pin, AND empties the abort
 *    target — both halves fail loudly, session-106 dead-gate doctrine).
 *
 * No runtime leg for the completed-state RateOrderCard abort: reaching a
 * completed fixture means driving a full status ladder whose sub-second
 * timestamps would poison the owner ETA median every tail spec asserts
 * (session-198 sample-noise class). The rate arm rides the SAME boundary
 * component the feed arm runtime-proves, and its laziness is pinned here.
 *
 * zz-* naming + own fixtures (unique emails, fixture restaurant): creates two
 * PENDING orders only — never completed, so no ETA samples; sorts after the
 * seed-absolute specs.
 */

const GUEST_EMAIL = 'receipt-island-guest@example.com';

test('receipt entry keeps the feed stack AND the rating anchor out of its page chunks (ratchet)', () => {
  const feed = lazyFeedChunks();
  expect(
    feed.length,
    'the socket machinery must live in lazy-only chunks (shared with the portals)',
  ).toBeGreaterThan(0);
  // The rating island's own lazy chunk exists (testid anchor lives solely in
  // RateOrderCard.tsx) — proof the session-193 split still holds.
  expect(lazyChunksCarrying(['rate-submit']).length).toBeGreaterThan(0);
  // ...and none of the three anchors rides the receipt route's static graph.
  for (const lit of ['engine.io', 'subscribe:restaurant', 'rate-submit']) {
    expect(
      routeEntryCarriesLiteral('/orders/[id]/page', lit),
      `receipt page chunk must not carry '${lit}' (island re-staticized?)`,
    ).toBe(false);
  }
});

test('signed-in live receipt paints with the feed island unreachable (boundary absorbs)', async ({
  page,
  request,
}) => {
  const token = await loginToken(request, 'demo@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token, contactEmail: 'demo@foodorder.app' });

  await blockFeedChunks(page);
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto(`/orders/${order.id}`);
  const h1 = page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` });
  await expect(h1).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Order progress' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();

  // The island imported -> rejected -> the boundary rendered null: every DOM
  // node the island owns (SSR pill + polite live region) is gone.
  await expect(page.locator('[data-feed-transport]')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('order-status-live')).toHaveCount(0);

  // ChunkLoadError timing: give the dynamic import time to reject, then prove
  // the boundary HELD — the receipt tree is still there (the App Router
  // default screen would have replaced it, the old-tree behavior).
  await page.waitForTimeout(1_500);
  await expect(h1).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();
  await expect(page.locator('[data-feed-transport]')).toHaveCount(0);
});

test('guest proof receipt paints with the feed island unreachable (reloadHint rung)', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    customerName: 'Island Boundary Guest',
    contactEmail: GUEST_EMAIL,
  });

  await blockFeedChunks(page);
  // Guest opens the receipt straight from the proof link — the arm the
  // offline shell gates off, now boundary-guarded for the live-but-dead-chunk
  // window instead.
  await page.goto(`/orders/${order.id}?email=${encodeURIComponent(GUEST_EMAIL)}`);
  const h1 = page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` });
  await expect(h1).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 2, name: 'Items' })).toBeVisible();

  // The guest island's SSR state is the reloadHint pill ('none' rung) — with
  // the boundary it unmounts exactly like the signed-in arm.
  await expect(page.locator('[data-feed-transport]')).toHaveCount(0, { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(h1).toBeVisible();
});
