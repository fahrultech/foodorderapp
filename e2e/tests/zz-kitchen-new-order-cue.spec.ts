/**
 * Session 217 (Phase 29 #4) — kitchen new-order cue.
 *
 * Contract pinned (apps/web/app/dashboard/kitchen/page.tsx):
 * - `order.created` pushed over the WS feed while the board is OPEN lands a
 *   transient alert row anchored by data-testid=kitchen-new-order-cue with
 *   the order code on data-order-code — the testid/attribute pair is THE
 *   anchor (session-159: never localized copy; collision grep run: "Just in"
 *   and "Baru masuk" occur in no other catalog value or spec).
 * - `order.updated` NEVER cues, even when the payload still reads
 *   status=pending (the event-KIND gate through lib/use-order-feed.ts; a
 *   driver assignment on a pending order proves status is not the oracle).
 * - Auto-dismiss: the window rides data-dismiss-ms so the pin follows the
 *   constant. A second created RE-ARMS the same single row (strict-count 1
 *   under back-to-back events — no stacking).
 * - Busy-order guard: an event arriving while a status action is in flight
 *   (and while the tab is hidden — same window the silent refetch defers in,
 *   the missedSyncRef discipline) is QUEUED, not inserted, and flushes the
 *   moment the action settles.
 * - The cue clears on restaurant switch and is scoped to the watched room:
 *   the WS room is r:<selectedId>, so events can only arrive for it.
 *
 * State honesty: every order created here is CANCELLED in finally (pending
 * orders never join a prep lane; cancels restore stock through the
 * restock-on-cancel ledger, so later specs see the seed shape). The spec
 * sorts zz-* — after the seed-absolute admin/owner-analytics pins.
 * Fixture costs: 1 payment (bucket-shared tail), 1 UI login per test.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  WEB,
  bearer,
  createOrder,
  holdRoute,
  loginToken,
  payOrder,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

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

/** Full Order row for the optimistic-advance release body (same endpoint
 *  the board refetches, so the shape is exactly what advance() consumes). */
async function orderRow(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
): Promise<Record<string, unknown>> {
  const res = await request.get(
    `${API}/restaurants/${restaurantId}/orders?page=1&limit=50`,
    { headers: bearer(ownerToken) },
  );
  expect(res.status()).toBe(200);
  const page = (await res.json()) as { items: Record<string, unknown>[] };
  const row = page.items.find((item) => item.id === orderId);
  expect(row, `row ${orderId}`).toBeTruthy();
  return row!;
}

async function openWarungKitchen(page: import('@playwright/test').Page, ownerEmail: string) {
  await signInUi(page, ownerEmail, { goto: '/login?next=/dashboard/kitchen' });
  await expect(
    page.getByRole('heading', { level: 1, name: /^(Kitchen display|Tampilan dapur)$/ }),
  ).toBeVisible();
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  await expect(page.getByTestId('kitchen-board')).toBeVisible();
  // The cue is a PUSH feature: prove the WS rung is actually connected
  // (live-feed.spec idiom) so no leg ever rests on the 10s poll.
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
}

test.describe('kitchen new-order cue (session 217)', () => {
  test('created cues + auto-dismisses + re-arms; updated never cues; busy window queues then flushes', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const cue = page.getByTestId('kitchen-new-order-cue');
    const created: string[] = [];
    await openWarungKitchen(page, 'owner@foodorder.app');

    try {
      // --- created leg: cue appears pinned by testid + attribute + code.
      const o1 = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Kitchen Cue Tester',
        contactEmail: 'kitchen-cue-1@example.com',
      });
      created.push(o1.id);
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', o1.code);
      await expect(cue).toContainText(o1.code);

      // --- auto-dismiss: wait the page-advertised window + grace.
      const dismissMs = Number(await cue.getAttribute('data-dismiss-ms'));
      expect(Number.isFinite(dismissMs)).toBeTruthy();
      await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });

      // --- updated leg: pay + confirm O1 over the API (order.updated
      // reaches the room; the card must relight in the confirmed lane
      // WITHOUT any cue).
      await payOrder(request, demoToken, o1.id);
      await patchStatus(request, ownerToken, fx.restaurantId, o1.id, 'confirmed');
      await expect(page.getByTestId('kitchen-lane-confirmed')).toContainText(o1.code, {
        timeout: 5_000,
      });
      await page.waitForTimeout(1_000);
      await expect(cue).toBeHidden();

      // --- busy leg: hold the PATCH so the action stays in flight.
      const row = await orderRow(request, ownerToken, fx.restaurantId, o1.id);
      const hold = holdRoute(
        page,
        (url) => url.pathname.includes(`/orders/${o1.id}/status`),
      );
      const card = page.getByTestId(`kitchen-card-${o1.code}`);
      await card.getByRole('button', { name: /^Start preparing/ }).click();
      // Busy anchor rides the aria-busy attribute (session-168 rule: never
      // the busy label text).
      await expect(
        card.getByRole('button', { name: /^Start preparing/ }),
      ).toHaveAttribute('aria-busy', 'true');

      const o2 = await createOrder(request, fx, {
        customerName: 'Kitchen Cue Busy Tester',
        contactEmail: 'kitchen-cue-2@example.com',
      });
      created.push(o2.id);
      // Push latency is well under a second (live-feed proof); a real wait
      // makes the negative honest, then the release flushes the held cue.
      await page.waitForTimeout(1_800);
      await expect(cue).toBeHidden();

      hold.release(200, { ...row, status: 'preparing' });
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', o2.code);

      // --- re-arm leg: a second created REPLACES the row (count stays 1).
      const o3 = await createOrder(request, fx, {
        customerName: 'Kitchen Cue Re-arm Tester',
        contactEmail: 'kitchen-cue-3@example.com',
      });
      created.push(o3.id);
      await expect(cue).toHaveAttribute('data-order-code', o3.code, { timeout: 5_000 });
      await expect(cue).toHaveCount(1);
    } finally {
      for (const id of created) {
        const res = await request.patch(
          `${API}/restaurants/${fx.restaurantId}/orders/${id}/status?status=cancelled`,
          { headers: bearer(ownerToken), data: {} },
        );
        expect([200, 409]).toContain(res.status());
      }
    }
  });

  test('cue copy localizes under the ID cookie', async ({ page, request }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const fx = await warungFixture(request);
    await signInUi(page, 'owner@foodorder.app', { goto: '/login' });
    await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
    await page.goto(`${WEB}/dashboard/kitchen`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tampilan dapur' }),
    ).toBeVisible();
    const switcher = page.locator('label select');
    await expect(switcher).toBeVisible({ timeout: 10_000 });
    await switcher.selectOption({ label: 'Warung Nusantara' });
    await expect(page.getByTestId('kitchen-board')).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });

    const cue = page.getByTestId('kitchen-new-order-cue');
    const order = await createOrder(request, fx, {
      customerName: 'Kitchen Cue ID Tester',
      contactEmail: 'kitchen-cue-id@example.com',
    });
    try {
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toContainText('Baru masuk');
      await expect(cue).toContainText(order.code);
      await expect(cue).toHaveAttribute('data-order-code', order.code);
    } finally {
      const res = await request.patch(
        `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=cancelled`,
        { headers: bearer(ownerToken), data: {} },
      );
      expect([200, 409]).toContain(res.status());
    }
  });
});
