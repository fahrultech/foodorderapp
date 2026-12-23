/**
 * Session 226 (Phase 32 #1) — the driver DETAIL surface rides the live feed.
 *
 * `/driver/[orderId]` shipped point-in-time in session 225: a status move
 * (or an unassign) while the courier parked there was silently stale. This
 * spec pins the fix, i.e. the whole contract the roadmap named:
 *
 * 1. HEALTHY push leg: a real status move for the ORDER UNDER VIEW
 *    (owner confirm of a paid order) repaints the status pill + announces
 *    into the polite live region WELL INSIDE the 10s poll window — only the
 *    WS rung can answer that fast (400ms debounce + one GET), so the
 *    timing bound itself is the push proof;
 * 2. the lost-assignment drop: an unassign mid-view wakes the re-read, the
 *    API ladder answers the SAME canonical 404, and the page honestly
 *    falls to the not-found card (never paints a job it no longer owns);
 * 3. the FOREIGN-job negative: the driver room fans every move of EVERY
 *    assignment — an event for a DIFFERENT order must not even re-fetch
 *    the viewed one (request-counter oracle, stricter than a DOM assert:
 *    an optimistic-patch or unfiltered-refetch implementation is caught
 *    on leg one);
 * 4. the POLL rung (sabotage-healthy pair): with the WS constructor
 *    blocked the status move STILL lands, inside one full 10s tick +
 *    slack, and the live region announces the same way — the freshness
 *    promise does not depend on the transport that happens to be up.
 *
 * REFETCH-ONLY honesty is by construction: the payload is never rendered
 * (the pill text comes from the re-read row), so legs 1/4 pin the row, not
 * a client-side echo of the event's status field.
 *
 * State honesty: every order is CANCELLED in finally ([200,409] state-honest
 * contract); FO-SEED3 is never touched; no user registrations (the
 * admin.spec count pins ride safe, session-131 rule); exactly ONE payment
 * across the file (the confirm-gate needs it) — the payments bucket is
 * config-raised and payOrder is the 429-tolerant helper. zz-sorted: after
 * admin/owner-analytics; `detail-live` sorts BEFORE the other zz-driver
 * files, and its orders all end cancelled+unassigned so the later specs'
 * snapshot baselines (cue observer, inbox count) ride untouched.
 * Fixture costs: 4 order creates + 5 assign/unassigns, 1 payment,
 * 3 UI logins, 0 registrations.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  sabotageFeedWs,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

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

async function ownerStatus(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  status: string,
): Promise<number> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
    { headers: bearer(ownerToken), data: {} },
  );
  expect(res.status(), await res.text()).toBe(200);
  return res.status();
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

test.describe('driver detail live feed (session 226)', () => {
  test('a pushed status move repaints the viewed job + announces; a mid-view unassign drops to the not-found card', async ({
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
    await payOrder(request, demoToken, order.id);
    await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
    try {
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await page.goto(`/driver/${order.id}`);
      await expect(page.getByTestId('driver-detail-code')).toContainText(order.code, {
        timeout: 15_000,
      });
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Pending');
      // Let the lazy island mount, connect and ack (onReady catch-up sync
      // rides the ack) before the mutation — the push leg needs a live room.
      await page.waitForTimeout(2_500);

      // (1) HEALTHY push: 6s is comfortably inside one full 10s poll tick,
      // so this ONLY passes through the WS rung + the 400ms debounced
      // re-read. The paid order confirms cleanly (gate is on by default).
      await ownerStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Confirmed', {
        timeout: 6_000,
      });
      await expect(page.getByTestId('driver-detail-live-region')).toContainText(
        `${order.code} moved from pending to confirmed.`,
      );

      // (2) lost assignment: the unassign event wakes the re-read, the
      // re-read answers the canonical 404, the honest card replaces the job.
      await assignDriver(request, ownerToken, fx.restaurantId, order.id, null);
      await expect(page.getByTestId('driver-detail-notfound')).toBeVisible({ timeout: 6_000 });
      await expect(page.getByTestId('driver-detail-code')).toHaveCount(0);
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
    }
  });

  test('an event for a DIFFERENT job never re-fetches (or repaints) the viewed one', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const fx = await warungFixture(request);
    const drvId = await driverId(request, driverToken);
    const viewed = await createOrder(request, fx, { token: demoToken });
    const foreign = await createOrder(request, fx, { token: demoToken });
    await assignDriver(request, ownerToken, fx.restaurantId, viewed.id, drvId);
    await assignDriver(request, ownerToken, fx.restaurantId, foreign.id, drvId);
    try {
      let detailGets = 0;
      page.on('request', (req) => {
        if (req.method() === 'GET' && req.url().includes(`/driver/orders/${viewed.id}`)) {
          detailGets += 1;
        }
      });
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await page.goto(`/driver/${viewed.id}`);
      await expect(page.getByTestId('driver-detail-code')).toContainText(viewed.code, {
        timeout: 15_000,
      });
      // Quiesce: initial read + the island's onReady catch-up sync settle.
      await page.waitForTimeout(3_000);
      const settled = detailGets;
      expect(settled).toBeGreaterThanOrEqual(1);

      // The foreign order's unassign fans an order.updated into THIS
      // courier's room (session-220 wire truth). 3s > fan-out + debounce,
      // and no poll tick can sneak inside even if the island never came up.
      await assignDriver(request, ownerToken, fx.restaurantId, foreign.id, null);
      await page.waitForTimeout(3_000);
      expect(detailGets).toBe(settled);
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Pending');
      await expect(page.getByTestId('driver-detail-notfound')).toHaveCount(0);
      await expect(page.getByTestId('driver-detail-live-region')).toHaveText('');
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, viewed.id);
      await cancelOrder(request, ownerToken, fx.restaurantId, foreign.id);
    }
  });

  test('with the WebSocket constructor sabotaged the detail page still refreshes on the poll rung', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const ctx = await sabotageFeedWs(browser);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const fx = await warungFixture(request);
    const drvId = await driverId(request, driverToken);
    const order = await createOrder(request, fx, { token: demoToken });
    await assignDriver(request, ownerToken, fx.restaurantId, order.id, drvId);
    const page = await ctx.newPage();
    // The test body's own mutation IS the cancel: re-firing the finally
    // cancel on an ALREADY-cancelled order answers the state machine's 400
    // illegal-transition (live-measured, session 226), outside the family's
    // [200,409] tolerance. So the finally cancel runs ONLY when the body
    // died before reaching its own cancel — first-run lesson, session 226.
    let cancelledByBody = false;
    try {
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await page.goto(`/driver/${order.id}`);
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Pending', {
        timeout: 15_000,
      });
      // Island-really-tried witness (session 209 doctrine): two blocked
      // constructions = the feed IS enabled and failing, not merely absent.
      await expect
        .poll(
          () =>
            page.evaluate(
              () => (window as unknown as { __feedWsAttempts?: number }).__feedWsAttempts ?? 0,
            ),
          { timeout: 15_000 },
        )
        .toBeGreaterThanOrEqual(2);

      // Pending -> cancelled needs NO payment and is the same order.updated
      // fan-out; with the room dead only the 10s interval re-read can carry
      // it — the 16s window is one full tick + the session-219 slack.
      await ownerStatus(request, ownerToken, fx.restaurantId, order.id, 'cancelled');
      cancelledByBody = true;
      await expect(page.getByTestId('driver-detail-status')).toHaveText('Cancelled', {
        timeout: 16_000,
      });
      // The announce machinery rides the ROW DIFF, not the transport: the
      // poll rung keeps the same a11y contract as the push leg.
      await expect(page.getByTestId('driver-detail-live-region')).toContainText(
        `${order.code} moved from pending to cancelled.`,
      );
    } finally {
      if (!cancelledByBody) await cancelOrder(request, ownerToken, fx.restaurantId, order.id);
      await ctx.close();
    }
  });
});
