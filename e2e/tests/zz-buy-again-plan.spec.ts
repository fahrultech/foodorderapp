import { expect, test } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  signInUi,
  timed,
  warungFixture,
} from '../helpers/fixtures';
import { issueReceiptToken } from '../helpers/receipt-token';

/**
 * "Buy again" SERVER-side revalidation (Phase 17, session 149): the button's
 * primary source is now `GET /orders/:id/buy-again-plan` — the receipt ladder
 * revalidated against the CURRENT menu, including the price-drift rung the
 * client ladder never reported. This spec pins the three rungs that matter:
 *
 *  1. LIVE drift: an owner price raise after the order froze surfaces as a
 *     per-line price row and BLOCKS the auto-route (report-keeps-the-shopper);
 *  2. FALLBACK: with the plan route aborted, the session-107 client ladder
 *     still rebuilds the cart and routes a clean plan (never a dead button);
 *  3. the receipt-ladder contract on the wire: owner bearer 200 with CURRENT
 *     prices, denied proofs answer the byte-identical canonical 404, a junk
 *     uuid 400s, and the whole read writes NOTHING back;
 *  4. ID chrome: the drift section renders localized (fulfilled plan keeps
 *     it deterministic);
 *  5. Phase 23 #5 — the rt MAGIC-LINK rung on the bare-URL GUEST receipt:
 *     the capability that unlocked the view rides the plan read too (wire
 *     carries `rt=`, NOT a fabricated `contactEmail=`), so an email-less
 *     owned order viewed by an anonymous magic-link guest still gets the
 *     SERVER rung (price-drift panel + option fold), not the client fallback.
 *
 * Test 1 mutates the live menu (Nasi Goreng +150) and restores it in finally
 * (same contract as zz-order-again test 3). The order it creates is CANCELLED
 * afterwards, so no spec asserting live order state is poisoned; zz-* naming
 * keeps it out of the way of the seed-absolute specs. The rt tests likewise
 * cancel their orders and are email-less (no contactEmail), so they never
 * collide with the proof/email rungs pinned elsewhere.
 */

const DEMO = 'demo@foodorder.app';
const OWNER = 'owner@foodorder.app';

test('live price drift rides the plan: reported per line, auto-route blocked', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const order = await createOrder(request, fx, {
    token: demoToken,
    customerName: 'Buy Again Plan Tester',
    contactEmail: DEMO,
  });
  // Freeze the order, then bump the CURRENT price by +$1.50. The receipt
  // island (block variant) must report the drift, not silently fold it.
  const cancel = await request.post(`${API}/orders/${order.id}/cancel`, {
    headers: bearer(demoToken),
  });
  expect(cancel.status(), await cancel.text()).toBe(201);
  const ownerToken = await loginToken(request, OWNER);
  await timed('buyAgainPlan.raisePrice', async () => {
    const res = await request.patch(`${API}/menu/items/${fx.menuItemId}`, {
      data: { priceCents: 1950 },
      headers: bearer(ownerToken),
    });
    expect(res.status(), await res.text()).toBe(200);
  });
  try {
    await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
    await page.goto(`/orders/${order.id}?email=${encodeURIComponent(DEMO)}`);
    await page.locator(`[data-testid="order-again-${order.code}"]`).click();
    const panel = page.locator(`[data-testid="order-again-result-${order.code}"]`);
    await expect(panel).toBeVisible({ timeout: 15_000 });
    const price = panel.getByTestId('order-again-price');
    await expect(price).toHaveCount(1);
    await expect(price).toContainText('Nasi Goreng Spesial: +$1.50 since you ordered');
    // Drift is a report: no auto-route, the continue CTA owns the navigation.
    await expect(page).toHaveURL(new RegExp(`/orders/${order.id}`));
    // The line still FOLDS at today's price (drift never blocks the ride).
    await page.goto('/cart');
    const nasiLine = page
      .locator('div.divide-y > div', { has: page.getByText('Nasi Goreng Spesial') })
      .first();
    await expect(nasiLine.getByText('$19.50 each')).toBeVisible();
  } finally {
    await timed('buyAgainPlan.restorePrice', async () => {
      const res = await request.patch(`${API}/menu/items/${fx.menuItemId}`, {
        data: { priceCents: 1800 },
        headers: bearer(ownerToken),
      });
      expect(res.status()).toBe(200);
    });
  }
});

test('aborted plan route falls back to the client ladder: clean plan still routes', async ({
  page,
}) => {
  await page.route('**/buy-again-plan**', (route) => route.abort());
  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  // FO-SEED8 is a clean CLIENT plan too (live prices, over the min) — the
  // fallback ladder must route identically when the server rung is dead.
  await page.locator('#orders-tab-completed').click();
  const card = page.locator('[data-testid="order-card-FO-SEED8"]');
  await expect(card).toBeVisible();
  await card.locator('[data-testid="order-again-FO-SEED8"]').click();
  await expect(page).toHaveURL(/\/restaurants\/[0-9a-f-]+/, { timeout: 15_000 });
  await expect(page.locator('header a[href="/cart"] span')).toHaveText('1');
});

test('wire contract: owner 200 at CURRENT prices; denials are the byte-identical 404; nothing is written', async ({
  request,
}) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const mine = await (
    await request.get(`${API}/orders/my?status=completed&limit=50`, { headers: bearer(demoToken) })
  ).json();
  const seed8 = mine.items.find((o: { code: string }) => o.code === 'FO-SEED8');
  expect(seed8, 'seed contract: demo owns a completed FO-SEED8').toBeTruthy();
  const detail = await (await request.get(`${API}/restaurants/${fx.restaurantId}`)).json();
  const nasi = detail.menuItems.find((m: { name: string }) => m.name === 'Nasi Goreng Spesial');

  const ok = await request.get(`${API}/orders/${seed8.id}/buy-again-plan`, {
    headers: bearer(demoToken),
  });
  expect(ok.status(), await ok.text()).toBe(200);
  const plan = await ok.json();
  expect(plan.orderCode).toBe('FO-SEED8');
  expect(plan.restaurant).toMatchObject({ id: fx.restaurantId, minOrderCents: 1000 });
  expect(plan.lines).toHaveLength(1);
  expect(plan.lines[0]).toMatchObject({
    quantity: 1,
    currentUnitPriceCents: nasi.priceCents, // CURRENT, whatever it is right now
    priceDeltaCents: 0,
    dish: { id: fx.menuItemId, isAvailable: true },
  });
  expect(plan.skipped).toEqual([]);
  expect(plan.priceDriftCents).toBe(0);

  // Denials are indistinguishable, byte for byte (no existence oracle).
  const unknown = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0';
  const foreignProof = await request.get(
    `${API}/orders/${seed8.id}/buy-again-plan?contactEmail=nobody@nowhere.test`,
  );
  expect(foreignProof.status()).toBe(404);
  const unknownId = await request.get(
    `${API}/orders/${unknown}/buy-again-plan?contactEmail=nobody@nowhere.test`,
  );
  expect(unknownId.status()).toBe(404);
  expect(await foreignProof.json()).toEqual(await unknownId.json());

  const junk = await request.get(`${API}/orders/not-a-uuid/buy-again-plan`);
  expect(junk.status()).toBe(400);
  expect((await junk.json()).error.code).toBe('BAD_REQUEST');

  // Zero writes: the receipt read and the ORDER COUNTS both stand where they
  // were (same bearer, same filters -> same page after the plan calls).
  const mineAfter = await (
    await request.get(`${API}/orders/my?status=completed&limit=50`, { headers: bearer(demoToken) })
  ).json();
  expect(mineAfter.total).toBe(mine.total);
  const after = await (await request.get(`${API}/orders/${seed8.id}`, { headers: bearer(demoToken) })).json();
  expect(after.status).toBe('completed');
});

test('ID chrome: the drift section renders localized', async ({ page, request }) => {
  const fx = await warungFixture(request);
  const detail = await (await request.get(`${API}/restaurants/${fx.restaurantId}`)).json();
  const nasi = detail.menuItems.find((m: { name: string }) => m.name === 'Nasi Goreng Spesial');
  const crafted = {
    orderId: '00000000-0000-4000-8000-000000000000',
    orderCode: 'FO-SEED8',
    restaurant: { id: fx.restaurantId, name: 'Warung Nusantara', minOrderCents: 1000 },
    lines: [
      {
        dish: nasi,
        options: [],
        quantity: 1,
        requestedQuantity: 1,
        snapshotUnitPriceCents: 1800,
        currentUnitPriceCents: 1950,
        priceDeltaCents: 150,
      },
    ],
    skipped: [],
    clamped: [],
    addedUnits: 1,
    plannedSubtotalCents: 1950,
    snapshotSubtotalCents: 1800,
    priceDriftCents: 150,
  };
  await page.route('**/buy-again-plan**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(crafted) }),
  );
  await page.context().addCookies([{ name: 'locale', value: 'id', url: 'http://localhost:3000' }]);
  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  await page.locator('#orders-tab-completed').click();
  const card = page.locator('[data-testid="order-card-FO-SEED8"]');
  await expect(card).toBeVisible();
  await card.locator('[data-testid="order-again-FO-SEED8"]').click();
  const panel = page.locator(`[data-testid="order-again-result-FO-SEED8"]`);
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel).toContainText('Harga berubah sejak Anda memesan');
  await expect(panel.getByTestId('order-again-price')).toContainText('naik');
  await expect(page).toHaveURL(/\/orders\/my/); // drift kept the shopper on the panel
});

/**
 * Phase 23 #5 — the rt rung on the BARE-URL GUEST receipt, end to end.
 * The order is OWNED but email-less (contactEmail is API-optional — the
 * storefront always collects it, the DTO does not require it), so no
 * proof/email rung can unlock anything: the receipt view AND the plan read
 * must both ride the magic-link capability in an ANONYMOUS browser. The
 * pre-wiring tree fails both new pins honestly: the plan request carries no
 * `rt=` (the button never saw the capability), the 404 drops it to the
 * session-107 client ladder, and the ladder never reports price drift —
 * so this leg's drift panel is the SERVER-rung proof, not a fallback.
 */
test('magic-link guest receipt: the rt capability rides the plan read (server drift, anonymous browser)', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const ownerToken = await loginToken(request, OWNER);
  const detail = await (await request.get(`${API}/restaurants/${fx.restaurantId}`)).json();
  const nasi = detail.menuItems.find((m: { name: string }) => m.name === 'Nasi Goreng Spesial');
  const eggId = nasi.optionGroups[0].choices.find((c: { name: string }) => c.name === 'Extra egg').id;

  // 2x Nasi Goreng + Extra egg, NO contactEmail on the wire body at all.
  const created = await request.post(`${API}/orders`, {
    data: {
      restaurantId: fx.restaurantId,
      items: [{ menuItemId: fx.menuItemId, quantity: 2, optionChoiceIds: [eggId] }],
      customerName: 'RT Reorder Tester',
      contactPhone: '081200007855',
      deliveryAddress: '9 Magic Link Lane, Jakarta',
    },
    headers: bearer(demoToken),
  });
  expect(created.status(), await created.text()).toBe(201);
  const order = (await created.json()) as { id: string; code: string };
  const cancel = await request.post(`${API}/orders/${order.id}/cancel`, {
    headers: bearer(demoToken),
  });
  expect(cancel.status(), await cancel.text()).toBe(201); // test-1's no-reason self-cancel

  // Drift AFTER the freeze: +$1.50 on the base, restored in finally.
  await timed('buyAgainPlan.raisePrice', async () => {
    const res = await request.patch(`${API}/menu/items/${fx.menuItemId}`, {
      data: { priceCents: 1950 },
      headers: bearer(ownerToken),
    });
    expect(res.status(), await res.text()).toBe(200);
  });
  const rt = issueReceiptToken(order.id);
  try {
    await page.goto(`/orders/${order.id}?rt=${encodeURIComponent(rt)}`);
    // rt rung rendered the receipt (pay-magic-link h1 pin; cancelled title).
    await expect(page.locator('h1')).toContainText(order.code);
    const block = page.locator(`[data-testid="order-again-${order.code}"]`);
    await expect(block).toBeVisible();

    const planReq = page.waitForRequest((r) => r.url().includes('/buy-again-plan'));
    await block.click();
    const req = await planReq;
    // THE wiring pin: the capability that unlocked the receipt IS the proof
    // on the plan read, and the client fabricates no email proof it does not
    // have (this order has none on the wire).
    expect(req.url()).toContain(`rt=${encodeURIComponent(rt)}`);
    expect(req.url()).not.toContain('contactEmail=');

    // SERVER rung, not the fallback: the drift row + report-keeps-the-shopper.
    const panel = page.locator(`[data-testid="order-again-result-${order.code}"]`);
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByTestId('order-again-price')).toHaveCount(1);
    await expect(panel.getByTestId('order-again-price')).toContainText(
      'Nasi Goreng Spesial: +$1.50 since you ordered',
    );
    await expect(page).toHaveURL(new RegExp(`/orders/${order.id}`));
    await panel.getByTestId('order-again-continue').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible({
      timeout: 15_000,
    });

    // The frozen OPTION selection rides at CURRENT integer cents
    // (1950 base + 200 egg), two units on one line.
    await page.goto('/cart');
    const nasiLine = page
      .locator('div.divide-y > div', { has: page.getByText('Add-ons: Extra egg') })
      .first();
    await expect(nasiLine).toBeVisible();
    await expect(nasiLine.getByText('$21.50 each')).toBeVisible();
    await expect(page.locator('header a[href="/cart"] span')).toHaveText('2');
  } finally {
    await timed('buyAgainPlan.restorePrice', async () => {
      const res = await request.patch(`${API}/menu/items/${fx.menuItemId}`, {
        data: { priceCents: 1800 },
        headers: bearer(ownerToken),
      });
      expect(res.status(), await res.text()).toBe(200);
    });
  }
});

test('ID chrome on the magic-link receipt: the same rt rung speaks Indonesian', async ({
  page,
  request,
}) => {
  // Clean plan (no price mutation — test 1's restore and this run's order
  // both sit at 1800), 1x nasi over the $10.00 min -> auto-route contract.
  const demoToken = await loginToken(request, DEMO);
  const fx = await warungFixture(request);
  const created = await request.post(`${API}/orders`, {
    data: {
      restaurantId: fx.restaurantId,
      items: [{ menuItemId: fx.menuItemId, quantity: 1 }],
      customerName: 'RT Reorder Tester ID',
      contactPhone: '081200007856',
      deliveryAddress: '9 Tautan Ajaib Street, Jakarta',
    },
    headers: bearer(demoToken),
  });
  expect(created.status(), await created.text()).toBe(201);
  const order = (await created.json()) as { id: string; code: string };
  const cancel = await request.post(`${API}/orders/${order.id}/cancel`, {
    headers: bearer(demoToken),
  });
  expect(cancel.status(), await cancel.text()).toBe(201);
  const rt = issueReceiptToken(order.id);

  await page.context().addCookies([{ name: 'locale', value: 'id', url: 'http://localhost:3000' }]);
  await page.goto(`/orders/${order.id}?rt=${encodeURIComponent(rt)}`);
  const block = page.locator(`[data-testid="order-again-${order.code}"]`);
  await expect(block).toHaveText('Pesan lagi');
  const planReq = page.waitForRequest((r) => r.url().includes('/buy-again-plan'));
  await block.click();
  expect((await planReq).url()).toContain(`rt=${encodeURIComponent(rt)}`);
  await expect(page).toHaveURL(/\/restaurants\//, { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible();
  await expect(page.locator('header a[href="/cart"] span')).toHaveText('1');
});
