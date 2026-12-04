import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
  timed,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Phase 21 UX audit (session 173): loading/empty-state pass on the tracking
 * page's delivery embed. Session 119 shipped the card (driver first name +
 * honest countdown); this suite pins the three shapes the roadmap item names
 * plus the ONE real gap the audit found:
 *
 *  1. THE FLIP FRAME, LIVE. The card appears the moment an order moves to
 *     `delivering` — via the WS feed's router.refresh. The swap is an ATOMIC
 *     RSC commit (the card has no client fetch of its own, so no skeleton
 *     window exists or is wanted); what must be true in that frame is: the
 *     polite region announced the transition, the card cross-checks against
 *     the API payload, and the ETA revalidation tick becomes ARMED. This was
 *     only ever pinned by fresh-goto reads (session 119) — test 1 walks the
 *     in-place flip under the push transport.
 *
 *  2. THE STALE-COUNTDOWN GAP (the audit finding + fix): while the WS is up,
 *     a delivering order emits NO further events until it completes, so the
 *     server-derived minute number silently aged upward forever. OrderLiveFeed
 *     now revalidates a signed-in, visible, delivering page on a slow 60s
 *     tick regardless of transport (`ETA_REFRESH_INTERVAL_MS`, exposed as
 *     `data-eta-tick-sec` on the feed pill). Test 4 pins the ARM
 *     structurally (present iff live+delivering, absent while preparing) and
 *     executes the timer under a frozen Playwright clock: zero page
 *     revalidations while frozen (the subscribe-ack debounce is itself
 *     frozen — proof the clock has the wheel), >=1 after a 65s jump, <=2
 *     (tick + at most one coalesced event debounce — the 10s poll fallback
 *     never runs while wsUp, so a poll storm would blow the ceiling and this
 *     pin would say so).
 *
 *  3. THE ETA-NULL AND SOON SHAPES. `etaSource: null` (aggregate read failed)
 *     and `remainingMinutes: 0` are not producible through the live API
 *     (the degrade path needs a broken aggregate read; the 0 floor needs a
 *     back-dated anchor), so test 3 pins the full copy ladder through the
 *     session-141 FULLY-OFFLINE restore: crafted localStorage entries in the
 *     EXACT degraded shapes the API can emit, rendered by the same
 *     ReceiptBody behind the honest "saved copy" banner.
 *
 *  4. DRIVER-UNASSIGNED. `delivering` is legal with no driver (STATUS_FLOW
 *     has no assignment guard), so test 2 drives the real ladder WITHOUT the
 *     assign PATCH and pins: the wire carries `driverFirstName: null`, the
 *     card renders ONE line, no driver name is fabricated, and the observed
 *     tooltip only rides an actually-observed basis.
 *
 * Doctrine: every fixture order is this file's own (unique proof emails, no
 * FO-SEED* consumption, nothing completed); values are cross-checked against
 * the API payload the test itself fetched (session-85 shape), never absolute
 * minutes (earlier specs move the Warung median; the one-minute ceil-jitter
 * between the two reads is allowed symmetrically). File sorts between
 * zz-cancel-reason and zz-driver-portal; its legs ride direct-API `timed()`
 * only, so the fixture-timing ceiling covers them per convention.
 */

const FLIP_PROOF = 'ds-flip@example.com';
const UNASSIGNED_PROOF = 'ds-unassigned@example.com';
const TICK_PROOF = 'ds-tick@example.com';

const CACHE_KEY = ['foodorder', 'receipts', 'v1'].join('.');
const SW_CACHE = 'foodorder-storefront-v2';

// Synthetic ids the seed never creates — the offline restore guard only
// requires shape + id-key agreement (lib/order-cache), and the crafted
// `delivery` sub-objects are byte-shapes the real API emits on the read-
// failure degrade, so the render path exercised here is a real one.
const ORDER_DEGRADED = 'd5de1f00-0000-4000-8000-0000000000a1';
const ORDER_NO_DRIVER = 'd5de1f00-0000-4000-8000-0000000000b2';
const ORDER_SOON = 'd5de1f00-0000-4000-8000-0000000000c3';

function tokenSub(token: string): string {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
}

/** Own-API delivery ladder (create -> pay -> confirmed -> preparing). */
async function driveToPreparing(
  request: APIRequestContext,
  fx: { restaurantId: string; menuItemId: string },
  customerToken: string,
  ownerToken: string,
  opts: { proof: string; name: string; phone: string; address: string },
) {
  const order = await createOrder(request, fx, {
    token: customerToken,
    customerName: opts.name,
    contactPhone: opts.phone,
    contactEmail: opts.proof,
    deliveryAddress: opts.address,
  });
  // shipped default: pending->confirmed requires a succeeded payment.
  await payOrder(request, customerToken, order.id);
  for (const status of ['confirmed', 'preparing']) {
    const moved = await timed(`drive-${status}`, () =>
      request.patch(
        `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=${status}`,
        { headers: bearer(ownerToken) },
      ),
    );
    expect(moved.status(), await moved.text()).toBe(200);
  }
  return order;
}

async function moveDelivering(
  request: APIRequestContext,
  fx: { restaurantId: string },
  ownerToken: string,
  orderId: string,
) {
  const moved = await timed('drive-delivering', () =>
    request.patch(
      `${API}/restaurants/${fx.restaurantId}/orders/${orderId}/status?status=delivering`,
      { headers: bearer(ownerToken) },
    ),
  );
  expect(moved.status(), await moved.text()).toBe(200);
}

/** Copy-ladder classifier shared by tests 1+2: shape must be one of the
 *  three honest renderings, matched against the payload's own branch. */
function assertEtaCopy(etaText: string, view: Record<string, unknown>) {
  if (etaText === 'Timing estimate unavailable') {
    expect(view.etaSource === null || view.remainingMinutes === null, 'no-estimate copy over a countable view').toBe(true);
  } else if (etaText === 'Arriving any moment now') {
    expect(view.remainingMinutes, 'soon copy only at the zero floor').toBe(0);
  } else {
    const m = etaText.match(/^Usually ~(\d+) min left$/);
    expect(m, `unexpected eta copy: ${JSON.stringify(etaText)}`).toBeTruthy();
    const n = Number(m![1]);
    expect(n, 'minute copy only when a countdown exists').toBeGreaterThan(0);
    // the payload read and the page render are separate server reads: the
    // page was rendered FIRST, so at most one ceil-minute of elapsed jitter.
    expect(n === view.remainingMinutes || n === (view.remainingMinutes as number) - 1).toBe(true);
  }
}

/** A cached receipt row in the shape lib/order-cache stores — complete
 *  enough for the WHOLE ReceiptBody tree to render offline. */
function cachedDeliveryOrder(id: string, code: string, delivery: Record<string, unknown>) {
  return {
    id,
    code,
    status: 'delivering',
    subtotalCents: 1800,
    deliveryFeeCents: 200,
    discountCents: 0,
    totalCents: 2000,
    promoCode: null,
    note: null,
    deliveryAddress: '12 Saved Copy Way, Jakarta',
    customerName: 'Saved Copy Tester',
    contactPhone: '081200001730',
    createdAt: '2026-12-04T08:00:00.000Z',
    confirmedAt: '2026-12-04T08:05:00.000Z',
    preparingAt: '2026-12-04T08:10:00.000Z',
    deliveringAt: '2026-12-04T08:20:00.000Z',
    completedAt: null,
    cancelledAt: null,
    items: [{ id: `${id.slice(0, 13)}i-0001`, name: 'Rendang Offline Pin', quantity: 1, unitPriceCents: 1800 }],
    restaurant: null,
    delivery,
  };
}

test.describe('tracking-page delivery states', () => {
  test('the WS flip to delivering pops the card in live: announce, payload-true countdown, tick armed', async ({
    request,
    page,
  }) => {
    const fx = await warungFixture(request);
    const customerToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const order = await driveToPreparing(request, fx, customerToken, ownerToken, {
      proof: FLIP_PROOF,
      name: 'Delivery Flip Tester',
      phone: '081200001731',
      address: '1 Flip Lane, Jakarta',
    });
    const assigned = await timed('assign-driver', () =>
      request.patch(`${API}/restaurants/${fx.restaurantId}/orders/${order.id}/driver`, {
        data: { driverId: tokenSub(driverToken) },
        headers: bearer(ownerToken),
      }),
    );
    expect(assigned.status(), await assigned.text()).toBe(200);

    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto(`/orders/${order.id}`);
    await expect(page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` })).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });

    // PREPARING shape: no card, and no ETA tick armed (a card-less page must
    // not spend revalidations on it).
    await expect(page.getByTestId('tracking-delivery')).toHaveCount(0);
    await expect(page.locator('[data-eta-tick-sec]')).toHaveCount(0);

    // THE FLIP — no reload, no navigation: only the owner's API PATCH moves
    // the state; the WS event must surface the card in place.
    await moveDelivering(request, fx, ownerToken, order.id);
    await expect(page.getByTestId('tracking-delivery')).toBeVisible({ timeout: 5_000 });

    // The atomic swap IS announced: the always-mounted polite region carries
    // the transition (screen readers never miss the pop-in).
    await expect(page.getByTestId('order-status-live')).toContainText(
      'Order status changed from preparing to delivering.',
    );
    await expect(page.getByTestId('tracking-delivery-driver')).toContainText('Demo');

    // Armed post-flip: live + delivering now revalidates the countdown.
    await expect(pill).toHaveAttribute('data-eta-tick-sec', '60');

    // Cross-check the rendered countdown against the payload THIS test reads.
    const api = await (await request.get(`${API}/orders/${order.id}?contactEmail=${FLIP_PROOF}`)).json();
    expect(api.delivery, 'delivering receipt must embed delivery').toBeTruthy();
    const etaText = (await page.getByTestId('tracking-delivery-eta').textContent()) ?? '';
    assertEtaCopy(etaText, api.delivery);
  });

  test('driver-less delivering: one honest line, no fabricated name, tooltip only on an observed basis', async ({
    request,
    page,
  }) => {
    const fx = await warungFixture(request);
    const customerToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const order = await driveToPreparing(request, fx, customerToken, ownerToken, {
      proof: UNASSIGNED_PROOF,
      name: 'No Driver Tester',
      phone: '081200001732',
      address: '2 Unassigned St, Jakarta',
    });
    // NOTE: deliberately NO driver-assign leg — `delivering` is legal
    // without one (STATUS_FLOW carries no assignment guard).
    await moveDelivering(request, fx, ownerToken, order.id);

    const api = await (await request.get(`${API}/orders/${order.id}?contactEmail=${UNASSIGNED_PROOF}`)).json();
    expect(api.status).toBe('delivering');
    expect(api.delivery, 'delivering must still embed delivery').toBeTruthy();
    expect(api.delivery.driverFirstName, 'unassigned order names no driver').toBeNull();

    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto(`/orders/${order.id}`);
    const card = page.getByTestId('tracking-delivery');
    await expect(card).toBeVisible();
    // THE SHAPE: the driver line is ABSENT, never an empty label or a
    // fabricated name.
    await expect(card.getByTestId('tracking-delivery-driver')).toHaveCount(0);
    const eta = card.getByTestId('tracking-delivery-eta');
    assertEtaCopy((await eta.textContent()) ?? '', api.delivery);
    if (api.delivery.etaSource === 'observed') {
      await expect(eta).toHaveAttribute('title', /^Based on \d+ recent completed deliveries$/);
    } else {
      await expect(eta).not.toHaveAttribute('title');
    }
    // The tick arms for the countdown, not the name — still armed here.
    await expect(page.locator('[data-eta-tick-sec]')).toHaveCount(1);
  });

  test('ETA tick: armed iff live+delivering; frozen clock revalidates nothing, a 65s jump fires the tick', async ({
    request,
    page,
  }) => {
    test.setTimeout(120_000);
    const fx = await warungFixture(request);
    const customerToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const order = await driveToPreparing(request, fx, customerToken, ownerToken, {
      proof: TICK_PROOF,
      name: 'Tick Tester',
      phone: '081200001733',
      address: '3 Cadence Ave, Jakarta',
    });
    await moveDelivering(request, fx, ownerToken, order.id);
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });

    // Count ONLY page revalidations (router.refresh RSC fetches for THIS
    // order's route). EXACT pathname: the header's /orders/my nav link
    // prefetches its own _rsc payload right after hydration and would be
    // counted by a prefix matcher (first burn: frozen-window FAIL on a
    // phantom revalidation). The document load and static assets never
    // carry _rsc.
    let rsc = 0;
    page.on('request', (req) => {
      const u = new URL(req.url());
      if (u.pathname === `/orders/${order.id}` && u.searchParams.has('_rsc')) rsc += 1;
    });

    // Freeze the page clock BEFORE the receipt boots: every timer the island
    // arms (the 60s ETA tick, the subscribe-ack debounce, any reconnect
    // retry) then runs on the fake timeline only. The proof rung via
    // ?email= skips the OrderVerify unlock navigation — a clean single-boot.
    await page.clock.install();
    await page.goto(`/orders/${order.id}?email=${encodeURIComponent(TICK_PROOF)}`);
    await expect(page.getByTestId('tracking-delivery')).toBeVisible(); // SSR paint — zero timers
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
    await expect(pill).toHaveAttribute('data-eta-tick-sec', '60');

    // Frozen window: NOTHING spontaneously revalidates. The subscribe ack
    // DID schedule a 400ms debounce refresh — its silence is itself proof
    // the fake clock has the wheel (after `clock.install`, the page clock
    // advances ONLY through explicit clock.* jumps — a real-time sleep moves
    // nothing; that freeze is measured, not assumed). With wsUp there is no
    // 10s poll either.
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect(rsc, 'no page revalidation may fire while the clock is frozen').toBe(0);
    }

    // 65 fake seconds (fastForward takes NUMBER ms or 'mm:ss' — the '65s'
    // shorthand THROWS "Clock only understands numbers"; first burn): the
    // debounce lands at +400ms and the tick at +60s — the tick re-arms its
    // own 400ms debounce INSIDE the remaining window, and fastForward fires
    // timers scheduled mid-jump, so this lands 1..2 revalidations. A stray
    // poll interval would add ~6 more across the jump and blow the ceiling.
    // A mid-jump engine ping-timeout only arms a reconnect RETRY, which
    // stays pending until the next explicit advance — it cannot inflate.
    await page.clock.fastForward(65000);
    await expect.poll(() => rsc, { timeout: 5_000 }).toBeGreaterThan(0);
    expect(rsc, 'only the armed ETA machinery revalidated — never a poll storm').toBeLessThanOrEqual(2);
  });

  test('saved-copy restore renders every degraded shape honestly: no-estimate text, absent driver line, soon floor', async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);

    // Session-141 warm-up: the worker must be CONTROLLING and the /offline
    // shell slot primed online before severing (the restore island's chunks
    // ride the shell's cached asset graph).
    await page.goto('/');
    await expect
      .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 15_000 })
      .toBe(true);
    await page.goto('/offline');
    await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
    await expect
      .poll(
        async () =>
          page.evaluate(async (name) => {
            const cache = await caches.open(name);
            return (await cache.match('/offline')) !== undefined;
          }, SW_CACHE),
        { timeout: 10_000 },
      )
      .toBe(true);

    await page.evaluate(
      ({ key, rows }) => {
        const store = JSON.parse(localStorage.getItem(key) ?? '{}');
        for (const row of rows) store[row.id] = { order: row.order, savedAt: '2026-12-04T08:25:00.000Z' };
        localStorage.setItem(key, JSON.stringify(store));
      },
      {
        key: CACHE_KEY,
        rows: [
          { id: ORDER_DEGRADED, order: cachedDeliveryOrder(ORDER_DEGRADED, 'DSDEGR', { driverFirstName: 'Dwi', etaSource: null, sampleCount: 0, remainingMinutes: null }) },
          { id: ORDER_NO_DRIVER, order: cachedDeliveryOrder(ORDER_NO_DRIVER, 'DSNODE', { driverFirstName: null, etaSource: 'estimate', sampleCount: 0, remainingMinutes: 12 }) },
          { id: ORDER_SOON, order: cachedDeliveryOrder(ORDER_SOON, 'DSSOON', { driverFirstName: 'Rina', etaSource: 'observed', sampleCount: 7, remainingMinutes: 0 }) },
        ],
      },
    );

    await context.setOffline(true);
    try {
      // (a) THE ETA-NULL DEGRADE: read-failure shape renders the honest
      // no-estimate text and the driver line SURVIVES (session 119 rule:
      // sub-read failures kill the countdown, never the whole card).
      await page.goto(`/orders/${ORDER_DEGRADED}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('receipt-cached-banner')).toBeVisible();
      await expect(page.getByText('Showing a saved copy')).toBeVisible();
      const cardA = page.getByTestId('tracking-delivery');
      await expect(cardA).toBeVisible();
      await expect(cardA.getByTestId('tracking-delivery-eta')).toHaveText('Timing estimate unavailable');
      await expect(cardA.getByTestId('tracking-delivery-driver')).toHaveText('Delivering with Dwi');
      // A static restore fabricates no live furniture (session-137 gate).
      await expect(page.getByTestId('payment-panel')).toHaveCount(0);
      await expect(page.getByTestId('order-status-live')).toHaveCount(0);

      // (b) DRIVER-UNASSIGNED + estimate branch: ONE line, no tooltip
      // (the curated fallback is never dressed up as observed truth).
      await page.goto(`/orders/${ORDER_NO_DRIVER}`, { waitUntil: 'domcontentloaded' });
      const cardB = page.getByTestId('tracking-delivery');
      await expect(cardB).toBeVisible();
      await expect(cardB.getByTestId('tracking-delivery-driver')).toHaveCount(0);
      await expect(cardB.getByTestId('tracking-delivery-eta')).toHaveText('Usually ~12 min left');
      await expect(cardB.getByTestId('tracking-delivery-eta')).not.toHaveAttribute('title');

      // (c) THE ZERO FLOOR: past-due never renders negative — the copy is
      // the arriving-soon sentence.
      await page.goto(`/orders/${ORDER_SOON}`, { waitUntil: 'domcontentloaded' });
      const cardC = page.getByTestId('tracking-delivery');
      await expect(cardC.getByTestId('tracking-delivery-eta')).toHaveText('Arriving any moment now');
      await expect(cardC.getByTestId('tracking-delivery-driver')).toHaveText('Delivering with Rina');
      await expect(cardC.getByTestId('tracking-delivery-eta')).toHaveAttribute(
        'title',
        'Based on 7 recent completed deliveries',
      );
    } finally {
      await context.setOffline(false);
    }
  });
});
