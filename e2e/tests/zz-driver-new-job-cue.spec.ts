/**
 * Session 220 (Phase 30 #3) — driver-portal new-assignment cue.
 *
 * The driver-surface mirror of the session-217 kitchen cue, with the honest
 * oracle recorded in apps/web/app/driver/page.tsx: on this room the event
 * KIND cannot split an assignment-wake (created NEVER fans to a driver room)
 * and a driverIds payload cannot either (changeDriver sends the IDENTICAL
 * order.updated to both previous and next driver) — the discriminator is
 * the client inbox snapshot: an event for an order NOT in the loaded page
 * is exactly "work arrived".
 *
 * Contract pinned:
 * - An order created for the restaurant (no driver yet) sends NOTHING to
 *   the driver room and cues NOTHING (observer).
 * - Assigning a fresh order to this driver cues a transient row anchored by
 *   data-testid=driver-new-job-cue + data-order-code (never localized copy;
 *   collision grep ran FIRST: "Assigned to you" / "Ditugaskan" occur nowhere
 *   else in the catalogs or specs).
 * - Auto-dismiss follows the page-advertised data-dismiss-ms.
 * - Status updates on a KNOWN assigned order (pay→confirm→preparing) relight
 *   the card but NEVER insert a cue; unassignment likewise (the previous
 *   driver's wake-up event is for an order still in the snapshot).
 * - Busy guard: an assignment event arriving while the driver's own status
 *   action is held in flight is QUEUED, not inserted, and flushes on release.
 * - Re-arm: a second assignment while a cue is alive REPLACES the row
 *   (count stays 1 — no stacking).
 *
 * State honesty: every order created here is CANCELLED in finally; FO-SEED3
 * (the seeded driver fixture that zz-driver-portal completes) is NEVER
 * touched — the busy leg holds the driver PATCH on the page's OWN order and
 * releases 200 with a fabricated body, so the server keeps its state. The
 * file sorts zz-* — after the seed-absolute admin/owner-analytics pins and
 * before zz-driver-portal ('n' < 'p' — no shared state either way).
 * Fixture costs: 1 payment (bucket-shared tail), 2 UI logins.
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

const CUE_SELECTOR = '[data-testid="driver-new-job-cue"]';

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

/** Full Order row (the inbox read the driver page rides) for the
 *  optimistic-advance release body. */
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

/** Driver's own uuid — the assign body needs it; /auth/me answers id. */
async function driverId(request: APIRequestContext, token: string): Promise<string> {
  const res = await request.get(`${API}/auth/me`, { headers: bearer(token) });
  expect(res.status(), await res.text()).toBe(200);
  const id = (await res.json()).id as string;
  expect(id).toBeTruthy();
  return id;
}

/** Never-appears witness (session-219 class): count cue ROW INSERTIONS for
 *  the whole leg — a polling toHaveCount(0) RETRIES over an auto-dismissing
 *  transient cue and eats the violation. Backed by instantaneous count()
 *  snapshots at each checkpoint. */
async function armCueObserver(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate((sel) => {
    const state = window as unknown as { __cueInserts?: number };
    state.__cueInserts = 0;
    const isCue = (n: Node) =>
      n instanceof Element && (n.matches(sel) || n.querySelector(sel) !== null);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (isCue(node)) state.__cueInserts = (state.__cueInserts ?? 0) + 1;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }, CUE_SELECTOR);
}

async function cueInserts(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as { __cueInserts?: number }).__cueInserts ?? -1,
  );
}

async function openDriverPage(page: import('@playwright/test').Page) {
  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await expect(
    page.getByRole('heading', { level: 1, name: 'Driver deliveries' }),
  ).toBeVisible();
  // The cue is a PUSH feature: prove the WS rung is connected so no leg
  // ever rests on the 10s poll.
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
  // Snapshot-committed anchor: the seeded assignment card proves pageRef has
  // a LOADED page (the first-appearance gate skips cues before that — this
  // pin makes every later "known order" verdict test against a real list).
  await expect(page.getByTestId('driver-order-FO-SEED3')).toBeVisible({ timeout: 10_000 });
}

test.describe('driver new-assignment cue (session 220)', () => {
  test('assigned cues + auto-dismisses; created, known-order updates, unassign and busy window never insert a cue', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const driver = await driverId(request, driverToken);
    const fx = await warungFixture(request);
    const cue = page.getByTestId('driver-new-job-cue');
    const created: string[] = [];

    await openDriverPage(page);
    await armCueObserver(page);

    try {
      // --- created-unassigned leg: the driver room receives NOTHING for a
      // fresh order (created fans only to the restaurant room — no driverId
      // exists yet), so the cue never fires for pre-assignment activity.
      const orderA = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Driver Cue Tester',
        contactEmail: 'driver-cue-a@example.com',
      });
      created.push(orderA.id);
      await page.waitForTimeout(1_500);
      expect(await cue.count()).toBe(0);
      expect(await cueInserts(page)).toBe(0);

      // --- assignment leg: the order.updated wake for an order NOT in the
      // snapshot cues, pinned by testid + attribute (never copy).
      await assignDriver(request, ownerToken, fx.restaurantId, orderA.id, driver);
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', orderA.code);
      await expect(cue).toContainText(orderA.code);
      const cardA = page.getByTestId(`driver-order-${orderA.code}`);
      await expect(cardA).toBeVisible({ timeout: 5_000 });

      // --- auto-dismiss: the window rides data-dismiss-ms.
      const dismissMs = Number(await cue.getAttribute('data-dismiss-ms'));
      expect(Number.isFinite(dismissMs)).toBeTruthy();
      await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });
      expect(await cueInserts(page)).toBe(1); // re-arms never re-insert

      // --- known-order updates NEVER cue (two events back-to-back):
      // pay + confirm + preparing all ride the same snapshot membership.
      await payOrder(request, demoToken, orderA.id);
      await patchStatus(request, ownerToken, fx.restaurantId, orderA.id, 'confirmed');
      await expect(cardA).toContainText('Confirmed', { timeout: 5_000 });
      await patchStatus(request, ownerToken, fx.restaurantId, orderA.id, 'preparing');
      await expect(cardA).toContainText('Ready for pickup', { timeout: 5_000 });
      await page.waitForTimeout(1_500);
      expect(await cue.count()).toBe(0);
      expect(await cueInserts(page)).toBe(1);

      // --- busy leg: hold the driver's OWN status PATCH so busyOrderId
      // stays in flight; an assignment arriving now QUEUES, not inserts.
      const rowA = await orderRow(request, ownerToken, fx.restaurantId, orderA.id);
      const hold = holdRoute(
        page,
        (url) => url.pathname.includes(`/driver/orders/${orderA.id}/status`),
      );
      await cardA.getByRole('button', { name: /^Start delivery/ }).click();
      // Busy anchor rides the aria-busy attribute (session-168 rule).
      await expect(
        cardA.getByRole('button', { name: /^Start delivery/ }),
      ).toHaveAttribute('aria-busy', 'true');

      const orderB = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Driver Cue Busy Tester',
        contactEmail: 'driver-cue-b@example.com',
      });
      created.push(orderB.id);
      await assignDriver(request, ownerToken, fx.restaurantId, orderB.id, driver);
      // A real wait makes the negative honest (push latency is <1s).
      await page.waitForTimeout(1_800);
      expect(await cue.count()).toBe(0);
      expect(await cueInserts(page)).toBe(1);

      // Release: the held cue flushes the moment the action settles.
      hold.release(200, { ...rowA, status: 'delivering' });
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', orderB.code);
      expect(await cueInserts(page)).toBe(2);

      // --- re-arm leg: a second assignment while the row is ALIVE replaces
      // it (count stays 1 — no stacking).
      const orderC = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Driver Cue Re-arm Tester',
        contactEmail: 'driver-cue-c@example.com',
      });
      created.push(orderC.id);
      await assignDriver(request, ownerToken, fx.restaurantId, orderC.id, driver);
      await expect(cue).toHaveAttribute('data-order-code', orderC.code, { timeout: 5_000 });
      await expect(cue).toHaveCount(1);

      // --- unassign leg: the PREVIOUS-driver wake for a KNOWN order is
      // exactly the not-new case — observer delta stays frozen.
      const before = await cueInserts(page);
      await assignDriver(request, ownerToken, fx.restaurantId, orderA.id, null);
      await expect(cardA).toBeHidden({ timeout: 5_000 });
      await page.waitForTimeout(1_500);
      expect(await cueInserts(page)).toBe(before);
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
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const driver = await driverId(request, driverToken);
    const fx = await warungFixture(request);
    await signInUi(page, 'driver@foodorder.app', { goto: '/login' });
    await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
    await page.goto(`${WEB}/driver`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Antaran kurir' }),
    ).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
    await expect(page.getByTestId('driver-order-FO-SEED3')).toBeVisible({ timeout: 10_000 });

    const cue = page.getByTestId('driver-new-job-cue');
    // Guest order (no token) — like the kitchen busy leg: assignment is what
    // the driver room must see, ownership of the cart is irrelevant.
    const order = await createOrder(request, fx, {
      customerName: 'Driver Cue ID Tester',
      contactEmail: 'driver-cue-id@example.com',
    });
    try {
      await assignDriver(request, ownerToken, fx.restaurantId, order.id, driver);
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toContainText('Ditugaskan');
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
