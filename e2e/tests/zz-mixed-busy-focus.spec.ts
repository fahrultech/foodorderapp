import { expect, test, type APIRequestContext, type Page, type Request } from '@playwright/test';
import {
  API,
  bearer,
  createOrder,
  holdRoute,
  loginToken,
  payOrder,
  signInUi,
  timed,
  warungFixture,
} from '../helpers/fixtures';
import {
  PUSH_PUBLIC_KEY,
  installSignedInPushBrowser,
} from '../helpers/push-fake';

/**
 * Session 192 — Phase 24 #4 (slice 3, final): the MIXED validity+busy sites
 * reach the condition-SPLIT shape — checkout promo Apply + both submit
 * handles, RateOrderCard, OrderAgainButton, LocaleSwitcher, the account
 * export button, the reply composer SUBMIT, and the header bell.
 *
 * The rule this slice lives or dies by: the BUSY half rides
 * aria-disabled + aria-busy (mirror of the in-handler guard — several
 * handlers gained their first guard here: applyPromo, submit, onExport,
 * OrderAgain onClick, the bell, LocaleSwitcher), while the VALIDITY half
 * stays native wherever a tab-order contract is pinned (session-180's
 * "empty promo input -> disabled -> NO stop" ladder — untouched, and the
 * Apply button deliberately carries NO testid because the walk names it
 * `button` by tag). LocaleSwitcher is the documented exception: its
 * validity half flips under the user's own focus at completion, so a
 * native disabled there would be the session-184 killer itself — the
 * whole expression rides aria and the leg pins focus ACROSS the flip.
 *
 * Every held leg releases a 400 (or a valid:false preview), so NOTHING
 * reaches the database: no order, no review, no reply overwrite, no
 * cart write, no subscription. Wire re-reads pin that.
 */

const WEB = process.env.E2E_WEB_URL || 'http://localhost:3000';

function countReq(page: Page, pred: (req: Request) => boolean) {
  const state = { n: 0 };
  page.on('request', (req) => {
    if (pred(req)) state.n += 1;
  });
  return state;
}

/** Session-180's own cart recipe (4300 cents at Warung: clears the min). */
async function addFourThreeHundredCart(page: Page) {
  const dishRow = (name: string) =>
    page
      .locator('div.divide-y > div', { has: page.getByRole('heading', { level: 3, name }) })
      .first();
  await dishRow('Nasi Goreng Spesial').getByRole('button', { name: /^Add( |$)/ }).click();
  const nasi = dishRow('Nasi Goreng Spesial');
  await nasi.getByRole('button', { name: /Extra egg/ }).click();
  await nasi.getByRole('button', { name: /^Add( |$)/ }).click();
  await dishRow('Es Teh Manis').getByRole('button', { name: /^Add( |$)/ }).click();
}

/** Signed-in demo on /checkout with the 4300 cart, mobile viewport (the
 *  sticky CTA is the second handle the legs must see), pricing settled. */
async function checkoutWithCart(page: Page) {
  await page.setViewportSize({ width: 360, height: 800 });
  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible();
  await addFourThreeHundredCart(page);
  await page.goto('/checkout');
  await expect(page.getByTestId('checkout-address-picker')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('checkout-total')).not.toHaveText('—');
}

// ---------------------------------------------------------------------------
// 1. Checkout promo Apply — split with the tab-order half left NATIVE
// ---------------------------------------------------------------------------
test('promo Apply: the empty-input rung stays a native disabled stop; the checking window rides aria', async ({
  page,
}) => {
  await checkoutWithCart(page);
  // NO testid here by design: session-180's focus walk names this stop
  // `button`, so adding one would rewrite a pinned sequence.
  const apply = page.locator('[data-testid="checkout-promo-input"] + button');
  const input = page.getByTestId('checkout-promo-input');

  // Validity half untouched: empty input => native disabled (the pinned
  // "no tab stop" rung of session 180 survives the conversion).
  await expect(apply).toHaveAttribute('disabled', '');
  await expect(apply).not.toHaveAttribute('aria-disabled');

  await input.fill('WARUNGHEMAT');
  await expect(apply).not.toHaveAttribute('disabled');
  await expect(apply).not.toHaveAttribute('aria-disabled');
  await expect(apply).not.toHaveAttribute('aria-busy');

  const posts = countReq(
    page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/promos/validate',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/promos/validate');
  await apply.focus();
  await page.keyboard.press('Enter');
  await expect(apply).toHaveAttribute('aria-busy', 'true');
  await expect(apply).toHaveAttribute('aria-disabled', 'true');
  await expect(apply).toBeFocused();
  await expect(apply).not.toHaveAttribute('disabled');

  // Mid-flight re-activation: keyboard Enter is the real-user twin; the
  // in-handler guard refuses (Playwright's own click would ride force,
  // session-191 truth, but the Enter leg is enough here).
  await page.keyboard.press('Enter');
  await expect(apply).toBeFocused();

  // A valid:false preview release (the route's honest rejection arm)
  // lands the held message; the button re-enables for a retry.
  hold.release(200, { valid: false, message: 'promo-held-reject' });
  await expect(page.getByTestId('checkout-promo-error')).toContainText('promo-held-reject');
  await expect(apply).not.toHaveAttribute('aria-disabled');
  await expect(apply).not.toHaveAttribute('aria-busy');
  await expect(apply).toBeFocused();
  await expect(page).toHaveURL(/\/checkout/);
  await page.waitForTimeout(300);
  expect(posts.n, 'the promoChecking guard must refuse the second Enter').toBe(1);
});

// ---------------------------------------------------------------------------
// 2. Checkout submit — BOTH handles, implicit-submit rung, order-count wire
// ---------------------------------------------------------------------------
test('checkout submit: both handles ride aria; Enter-in-field mid-flight is refused; no order lands', async ({
  page,
  request,
}) => {
  const token = await loginToken(request, 'demo@foodorder.app');
  const before = await (await request.get(`${API}/orders/my?limit=1`, { headers: bearer(token) })).json();

  await checkoutWithCart(page);
  const submitBtn = page.getByTestId('checkout-submit');
  const sticky = page.getByTestId('mobile-submit-cta');
  await expect(submitBtn).not.toHaveAttribute('aria-disabled');
  await expect(submitBtn).not.toHaveAttribute('aria-busy');
  await expect(sticky).not.toHaveAttribute('aria-disabled');

  const posts = countReq(
    page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/orders',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/orders');
  await submitBtn.focus();
  await page.keyboard.press('Enter');

  // Mid-flight: SHARED submitting state flags both handles; the native
  // attribute is gone from both (its presence was also blocking implicit
  // submission — the submit() guard is the refusal now, session-191 (e)).
  await expect(submitBtn).toHaveAttribute('aria-busy', 'true');
  await expect(submitBtn).toHaveAttribute('aria-disabled', 'true');
  await expect(sticky).toHaveAttribute('aria-disabled', 'true');
  await expect(sticky).toHaveAttribute('aria-busy', 'true');
  await expect(submitBtn).toBeFocused();
  await expect(submitBtn).not.toHaveAttribute('disabled');

  // The newly-opened rung: Enter in a FORM field mid-flight submits.
  await page.locator('#checkout-email').focus();
  await page.keyboard.press('Enter');
  // Second Enter on the button too.
  await submitBtn.focus();
  await page.keyboard.press('Enter');
  await expect(submitBtn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'submit-held-400' } });
  await expect(page.getByRole('alert').filter({ hasText: 'submit-held-400' })).toBeVisible();
  await expect(submitBtn).not.toHaveAttribute('aria-disabled');
  await expect(submitBtn).not.toHaveAttribute('aria-busy');
  await expect(sticky).not.toHaveAttribute('aria-disabled');
  await expect(page).toHaveURL(/\/checkout/);
  await page.waitForTimeout(300);
  expect(posts.n, 'one Enter reaches the wire; the rest are guard refusals').toBe(1);

  // Wire truth: the held submit wrote NOTHING.
  const after = await (await request.get(`${API}/orders/my?limit=1`, { headers: bearer(token) })).json();
  expect(after.total, 'the held POST never created an order').toBe(before.total);
});

// ---------------------------------------------------------------------------
// 3. RateOrderCard — the receipt money-of-opinion rung
// ---------------------------------------------------------------------------
/** zz-forms-a11y fixture ladder: a completed, RATER-OWNED order without a
 *  review is the only state the card ships in. The held leg writes nothing. */
async function drivenUnratedOrder(request: APIRequestContext) {
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, order.id);
  await timed('ownerAdvance(mixed-busy)', async () => {
    for (const status of ['confirmed', 'preparing', 'delivering', 'completed']) {
      const res = await request.patch(
        `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=${status}`,
        { headers: bearer(ownerToken) },
      );
      expect(res.status(), await res.text()).toBe(200);
    }
  });
  return { fx, order };
}

test('rate submit: aria mirrors the busy guard across the repaint; the held POST writes nothing', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const { fx, order } = await drivenUnratedOrder(request);
  await signInUi(page, 'demo@foodorder.app', { goto: `/login?next=/orders/${order.id}` });
  await expect(page.getByRole('heading', { level: 2, name: 'Rate your order' })).toBeVisible({
    timeout: 15_000,
  });

  const btn = page.getByTestId('rate-submit');
  // No rating picked: the validity half is a NATIVE disabled rung.
  await expect(btn).toHaveAttribute('disabled', '');
  await btn.focus();
  await expect(btn).not.toBeFocused();

  // The sr-only radio's WRAPPING LABEL is the click target (session 81).
  const four = page.getByRole('radio', { name: '4 stars' });
  await page.locator('label', { has: four }).click();
  await expect(btn).not.toHaveAttribute('disabled');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');

  const posts = countReq(
    page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/reviews',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/reviews');
  // Delta baseline, not a seed absolute: zz-forms-a11y ships a REAL review
  // at Warung earlier in the suite, so the feed count at leg start is the
  // honest zero-write anchor (session-192 full-run lesson — the suite is
  // green once per seed, and zz-* specs legitimately sort after the writers).
  const feedBefore = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'rate-held-400' } });
  await expect(page.getByRole('alert').filter({ hasText: 'rate-held-400' })).toBeVisible();
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  await page.waitForTimeout(300);
  expect(posts.n, 'the submit() guard must refuse the second Enter').toBe(1);

  // Wire truth: the held POST wrote NOTHING.
  const feed = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  expect(feed.items.length, 'the held review wrote nothing').toBe(feedBefore.items.length);
});

// ---------------------------------------------------------------------------
// 4+5. OrderAgainButton — EN + ID twins on the seeded completed card
// ---------------------------------------------------------------------------
async function orderAgainLeg(page: Page): Promise<{ btn: ReturnType<Page['getByTestId']> }> {
  await signInUi(page, 'demo@foodorder.app', { goto: '/login?next=/orders/my' });
  await expect(page.locator('#orders-tab-completed')).toBeVisible({ timeout: 10_000 });
  await page.locator('#orders-tab-completed').click();
  const btn = page.getByTestId('order-again-FO-SEED8');
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveAttribute('disabled');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  return { btn };
}

async function holdBothPlanRungs(page: Page) {
  // Server rung + the client fallback rung share ONE held verdict: the
  // release 400s the plan, the catch then 400s the restaurant read, and
  // the outer catch is the honest failure card. Zero cart writes by
  // construction (applyAndSettle is never reached).
  const hold = holdRoute(
    page,
    (u) =>
      u.pathname.endsWith('/buy-again-plan') ||
      /^\/api\/restaurants\/[0-9a-f-]{36}$/.test(u.pathname),
  );
  const plans = countReq(
    page,
    (r) => r.method() === 'GET' && new URL(r.url()).pathname.endsWith('/buy-again-plan'),
  );
  return { hold, plans };
}

test('order again (EN): a held plan keeps focus, refuses the second Enter, and never touches the cart', async ({
  page,
}) => {
  const cartKey = ['foodorder', 'cart', 'v1'].join('.');
  const { btn } = await orderAgainLeg(page);
  // Cart baseline: idle demo context on the history page (fresh context,
  // read from the LIVE origin, not about:blank).
  const cartIdle = await page.evaluate((k) => localStorage.getItem(k), cartKey);

  const { hold, plans } = await holdBothPlanRungs(page);
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'NOT_FOUND', message: 'again-held-400' } });
  await expect(page.getByTestId('order-again-error-FO-SEED8')).toContainText('again-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(page).toHaveURL(/\/orders\/my/);
  await page.waitForTimeout(300);
  expect(plans.n, 'the working/routed guard must refuse the second Enter').toBe(1);

  // No navigation, no cart write: the localStorage cart is byte-stable.
  const cartAfter = await page.evaluate((k) => localStorage.getItem(k), cartKey);
  expect(cartAfter, 'the failed plan wrote no cart lines').toBe(cartIdle);
});

test('order again (ID): the same focus contract rides the localized card', async ({ page }) => {
  await page
    .context()
    .addCookies([{ name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || WEB }]);
  const { btn } = await orderAgainLeg(page);
  const { hold, plans } = await holdBothPlanRungs(page);
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();
  hold.release(400, { error: { code: 'NOT_FOUND', message: 'lagi-held-400' } });
  await expect(page.getByTestId('order-again-error-FO-SEED8')).toContainText('lagi-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await page.waitForTimeout(300);
  expect(plans.n, 'the ID rung refuses identically').toBe(1);
});

// ---------------------------------------------------------------------------
// 6. LocaleSwitcher — the all-aria site: focus must SURVIVE the completion
//    flip of the current-locale rung (a native disabled would steal it)
// ---------------------------------------------------------------------------
test('locale switch: pending flags BOTH buttons; the completion flip keeps focus on the pressed button', async ({
  page,
}) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'en');
  const en = page.getByTestId('locale-switch-en');
  const id = page.getByTestId('locale-switch-id');

  // Idle: the CURRENT rung carries aria-disabled (no native attribute —
  // that is the conversion), NO busy flag; the other button is clean.
  await expect(en).toHaveAttribute('aria-disabled', 'true');
  await expect(en).not.toHaveAttribute('disabled');
  await expect(en).not.toHaveAttribute('aria-busy');
  await expect(id).not.toHaveAttribute('aria-disabled');
  await expect(id).not.toHaveAttribute('aria-busy');

  const actions = countReq(
    page,
    (r) => r.method() === 'POST' && r.headers()['next-action'] !== undefined,
  );
  // Server action: no holdable JSON route. Widen honestly (session-191
  // idiom) — the POST still RUNS, so completion is proven for real.
  await page.route((u) => u.pathname === '/', async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise((res) => setTimeout(res, 600));
    }
    await route.continue();
  });

  await id.focus();
  await page.keyboard.press('Enter');
  await expect(id).toHaveAttribute('aria-busy', 'true');
  await expect(id).toHaveAttribute('aria-disabled', 'true');
  await expect(en).toHaveAttribute('aria-disabled', 'true');
  await expect(id).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(id).toBeFocused();

  // REAL completion: locale flips, BOTH buttons retire the busy flag, the
  // CURRENT rung moves to the ID button — and focus STAYS there. The old
  // tree would dump it to body when the native disabled lands on the
  // pressed button (session-184 class, arriving at COMPLETION time here).
  await expect(html).toHaveAttribute('lang', 'id', { timeout: 15_000 });
  await expect(id).toHaveAttribute('aria-disabled', 'true');
  await expect(id).not.toHaveAttribute('disabled');
  await expect(en).not.toHaveAttribute('aria-disabled');
  await expect(id).not.toHaveAttribute('aria-busy');
  await expect(id).toBeFocused();
  expect(actions.n, 'the pending guard must refuse the second Enter').toBe(1);
});

// ---------------------------------------------------------------------------
// 7. Account export — signedIn validity native, exporting busy on aria
// ---------------------------------------------------------------------------
test('account export: aria mirrors the exporting guard; a held read writes nothing and the card names the failure', async ({
  page,
}) => {
  await signInUi(page, 'demo@foodorder.app', { goto: '/login?next=/account' });
  const btn = page.getByTestId('account-export-button');
  await expect(btn).toBeVisible({ timeout: 10_000 });
  // Idle: NO aria attributes at all (the old tree rendered aria-busy="false"
  // — the app-wide absent-when-idle form is pinned here too).
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).not.toHaveAttribute('disabled');

  const gets = countReq(
    page,
    (r) => r.method() === 'GET' && new URL(r.url()).pathname === '/api/users/me/export',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/users/me/export');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'export-held-400' } });
  await expect(page.getByTestId('account-export-error')).toContainText('export-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  await page.waitForTimeout(300);
  expect(gets.n, 'the exporting guard must refuse the second Enter').toBe(1);
});

// ---------------------------------------------------------------------------
// 8. ReviewReplyComposer SUBMIT — the saving window on an edited thread
// ---------------------------------------------------------------------------
async function openOwnerReviewsAtWarung(page: Page) {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/reviews' });
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
}

async function seededRepliedId(request: APIRequestContext) {
  const fx = await warungFixture(request);
  const feed = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  const replied = (feed.items as { reply: string | null; id: string }[]).find((row) => row.reply);
  expect(replied, 'seed ships one replied review').toBeTruthy();
  return replied!.id;
}

test('composer submit: the edit rung rides aria through the save; the seeded thread survives byte-identical', async ({
  page,
  request,
}) => {
  const replyId = await seededRepliedId(request);
  await openOwnerReviewsAtWarung(page);
  const row = page.getByTestId('owner-review-row').filter({ hasText: 'insulated boxes' });
  await expect(row.getByTestId('existing-reply')).toBeVisible({ timeout: 10_000 });
  await row.getByRole('button', { name: 'Edit reply' }).click();
  // NEW harness truth (session 192): hasText matching rides the textarea's
  // VALUE too — the seeded reply text is what made the row match, and once
  // the draft is edited the row LEAVES the filter's scope. Every composer
  // locator after the click must therefore be PAGE-scoped (the ids/testids
  // are unique: exactly one composer edits at a time).
  const box = page.locator(`#reply-${replyId}`);
  await expect(box).toBeFocused(); // the composer's own autofocus (session 184 split)
  await box.fill('Held-edit: thanks for the patience!');

  const btn = page.getByTestId('reply-save-button');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('disabled');

  const patches = countReq(
    page,
    (r) => r.method() === 'PATCH' && new URL(r.url()).pathname === `/api/reviews/${replyId}/reply`,
  );
  const hold = holdRoute(page, (u) => u.pathname === `/api/reviews/${replyId}/reply`);
  await btn.focus();
  await page.keyboard.press('Enter');
  // Mid-flight the label swaps to the saving copy — only the testid anchors.
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'composer-held-400' } });
  await expect(page.getByTestId('reply-feedback')).toContainText('composer-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  // The draft is NOT stomped by the failed save (editing stays open).
  await expect(box).toHaveValue('Held-edit: thanks for the patience!');
  await page.waitForTimeout(300);
  expect(patches.n, 'the submit() busy arm must refuse the second Enter').toBe(1);

  const fx = await warungFixture(request);
  const after = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  expect(
    (after.items as { id: string; reply: string | null }[]).find((r2) => r2.id === replyId)?.reply,
    'the seeded reply is byte-intact for every downstream spec',
  ).toContain('insulated boxes');
});

// ---------------------------------------------------------------------------
// 9+10. Header bell — busy window on aria; state-ineligibility stays NATIVE
// ---------------------------------------------------------------------------
async function fakePushRoutes(page: Page, opts: { enabled: boolean; holdSubscribe?: () => Promise<void> }) {
  await page.route(`${API}/users/me/favorites`, (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route(`${API}/notifications/push/**`, async (route) => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (pathname.endsWith('/config')) {
      await route.fulfill({
        json: { enabled: opts.enabled, publicKey: opts.enabled ? PUSH_PUBLIC_KEY : null },
      });
      return;
    }
    if (pathname.endsWith('/subscriptions') && req.method() === 'POST' && opts.holdSubscribe) {
      await opts.holdSubscribe();
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'VALIDATION_FAILED', message: 'push-held-400' } }),
      });
      return;
    }
    await route.fulfill({ json: { subscribed: true } });
  });
}

test('bell: a held subscribe keeps focus and the second activation is a no-op', async ({ page }) => {
  await installSignedInPushBrowser(page);
  let releaseHold = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  await fakePushRoutes(page, { enabled: true, holdSubscribe: () => gate });
  await page.goto('/');
  await expect(page.getByText('Push Customer')).toBeVisible();
  const btn = page.getByTestId('push-bell');
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('disabled');

  const posts = countReq(
    page,
    (r) =>
      r.method() === 'POST' &&
      new URL(r.url()).pathname === '/api/notifications/push/subscriptions',
  );
  await btn.click(); // idle rung is fully enabled — the real gesture
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  // Second Enter on the focused bell while 'working' — refused by the
  // onClick guard (the permission fake has already run exactly once).
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  releaseHold();
  await expect(btn).not.toHaveAttribute('aria-busy', { timeout: 10_000 });
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await page.waitForTimeout(300);
  expect(posts.n, 'the busy guard must refuse the second activation').toBe(1);
  const calls = await page.evaluate(() => (window as any).__pushCalls);
  expect(calls.permission, 'one permission gesture per user click').toBe(1);
});

test('bell: an unavailable server config stays a NATIVE disabled rung', async ({ page }) => {
  await installSignedInPushBrowser(page);
  await fakePushRoutes(page, { enabled: false });
  await page.goto('/');
  await expect(page.getByText('Push Customer')).toBeVisible();
  const btn = page.getByTestId('push-bell');
  await expect(btn).toBeVisible({ timeout: 10_000 });
  // State-eligibility is genuine validity: native disabled, no aria flags.
  await expect(btn).toHaveAttribute('disabled', '');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
});
