import { expect, test, type Page, type Request } from '@playwright/test';
import {
  API,
  DEMO_PASS,
  bearer,
  createOrder,
  holdRoute,
  loginToken,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Session 191 — Phase 24 #4 (slice 2): the busy-disabled -> aria-disabled
 * conversion reaches the REMAINING PURE-busy rungs named by the session-190
 * repo-wide grep:
 *   PayButton (stage !== 'idle'), ThemeSwitcher (pending), the /dashboard/
 *   reviews Load-more (feedLoading), the /account notify checkboxes +
 *   delete submit (notifyBusy / deleting), and ReviewReplyComposer's
 *   clear-thread button (busy !== 'idle').
 *
 * Same recipe as sessions 168/184/189/190: aria-disabled mirrors an
 * IN-HANDLER busy guard (PayButton, loadMore and onDelete had none — the
 * native attribute WAS the guard; ThemeSwitcher gained its first one),
 * aria-busy is the mid-flight anchor, and ONLY the already-compiled
 * `aria-disabled:cursor-wait` / `aria-disabled:opacity-50` Tailwind combos
 * are used. The export button and the composer submit stay MIXED (validity +
 * busy) — condition-splitting is the next sub-item, deliberately untouched.
 *
 * ThemeSwitcher's busy window is a SERVER ACTION (no holdable JSON route):
 * the leg DELAYS the action POST 600ms via route.continue — the response
 * stays genuine (the theme really flips, proving the converted button still
 * fulfils real work; each test runs in a fresh context so the cookie dies
 * with the test).
 *
 * Every held leg releases a 400, so nothing reaches the database: the pay
 * intent never hits /api/payments, the clear/delete/notify writes honestly
 * fail, and the seeded reply thread survives the run byte-identical.
 */

const WEB = process.env.E2E_WEB_URL || 'http://localhost:3000';

/** Count browser requests matching a predicate (busy no-op rung evidence:
 *  with the in-handler guard a second Enter must fire ZERO extra requests). */
function countReq(page: Page, pred: (req: Request) => boolean) {
  const state = { n: 0 };
  page.on('request', (req) => {
    if (pred(req)) state.n += 1;
  });
  return state;
}

let acctEmail = '';
let acctToken = '';

test.beforeAll(async ({ request }) => {
  acctEmail = `busy-misc-${Date.now()}@example.com`;
  const reg = await request.post(`${API}/auth/register`, {
    data: { name: 'Busy Misc', email: acctEmail, password: DEMO_PASS },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  acctToken = ((await reg.json()) as { access_token: string }).access_token;
});

// ---------------------------------------------------------------------------
// 1. PayButton — the money rung
// ---------------------------------------------------------------------------
test('pay button: a held intent keeps focus; the stage guard refuses the second Enter', async ({
  page,
  request,
}) => {
  const token = await loginToken(request, 'demo@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token });

  await signInUi(page, 'demo@foodorder.app', { goto: `/login?next=/orders/${order.id}` });
  await expect(page.getByTestId('payment-unpaid')).toBeVisible({ timeout: 10_000 });
  const btn = page.getByTestId('pay-button');
  // Idle rung: the converted button carries NO aria attributes.
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');

  const intents = countReq(
    page,
    (r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/payments',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/payments');
  await btn.focus();
  await page.keyboard.press('Enter');

  // Mid-flight: aria mirrors the stage, focus is RETAINED, and the native
  // attribute is gone (its presence is the session-168 focus-steal signature).
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();
  await expect(page.getByTestId('pay-error')).toHaveCount(0);

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'pay-held-400' } });
  await expect(page.getByTestId('pay-error')).toContainText('pay-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  await page.waitForTimeout(300);
  expect(intents.n, 'the stage guard must refuse the second Enter outright').toBe(1);

  // Wire truth: the held intent never reached the server — no payment row.
  const rows = await request.get(`${API}/orders/${order.id}/payments`, {
    headers: bearer(token),
  });
  expect(rows.status(), await rows.text()).toBe(200);
  expect(await rows.json()).toHaveLength(0);
});

// ---------------------------------------------------------------------------
// 2. ThemeSwitcher — the server-action pending window
// ---------------------------------------------------------------------------
test('theme toggle: the pending window keeps focus and fires exactly one action', async ({
  page,
}) => {
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  const btn = page.getByTestId('theme-toggle');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');

  const actions = countReq(
    page,
    (r) => r.method() === 'POST' && r.headers()['next-action'] !== undefined,
  );
  // Widen the transition honestly: the action still RUNS (delayed continue),
  // so the re-enable + real theme flip are proven on the live response.
  await page.route((u) => u.pathname === '/', async (route) => {
    if (route.request().method() === 'POST') {
      await new Promise((res) => setTimeout(res, 600));
    }
    await route.continue();
  });

  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  // The action lands (real response): theme flipped, attrs retired, focus
  // never moved across either repaint.
  await expect(html).toHaveAttribute('data-theme', 'dark', { timeout: 15_000 });
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  expect(actions.n, 'the pending guard must refuse the second Enter').toBe(1);
});

// ---------------------------------------------------------------------------
// 3. /dashboard/reviews Load-more — feedLoading
// ---------------------------------------------------------------------------
function fakeReviewRow(id: string) {
  return {
    id,
    orderId: '00000000-0000-4000-8000-000000000000',
    orderCode: `FO-${id}`,
    restaurantId: '00000000-0000-4000-8000-000000000000',
    restaurantName: 'Held Warung',
    restaurantSlug: 'held-warung',
    reviewerName: 'Held Reviewer',
    rating: 5,
    comment: `held row ${id}`,
    reply: null,
    repliedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
}

test('reviews Load-more: a held next page keeps focus; the guard refuses a second Enter', async ({
  page,
}) => {
  // Serve an INTERCEPTED page 1 (2 of total 5 -> the button renders) so the
  // leg needs no >FEED_LIMIT review fixtures (portal-states doctrine).
  await page.route(
    (u) =>
      u.pathname.startsWith('/api/restaurants/') &&
      u.pathname.endsWith('/reviews') &&
      u.searchParams.get('page') !== '2',
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [fakeReviewRow('zzheld1'), fakeReviewRow('zzheld2')],
          total: 5,
          page: 1,
          limit: 10,
          rating: 4.6,
          ratingCount: 5,
        }),
      }),
  );
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/reviews' });
  const btn = page.getByTestId('rv-load-more');
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await expect(btn).not.toHaveAttribute('aria-disabled');

  const page2s = countReq(
    page,
    (r) =>
      r.method() === 'GET' &&
      new URL(r.url()).pathname.startsWith('/api/restaurants/') &&
      new URL(r.url()).pathname.endsWith('/reviews') &&
      new URL(r.url()).searchParams.get('page') === '2',
  );
  const hold = holdRoute(
    page,
    (u) => u.pathname.endsWith('/reviews') && u.searchParams.get('page') === '2',
  );
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'more-held-400' } });
  // Session 250 contract (Phase 37 #4): an APPEND failure is a STRIP over
  // last-good rows — the held message names the failure, the two intercepted
  // rows keep their place, and the Load-more button STAYS as the retry
  // affordance. It used to flip the page-level failure card and HIDE the
  // successfully loaded rows (retired lie; the initial-load card contract is
  // unchanged and pinned in late-surface-states.spec.ts).
  await expect(page.getByTestId('rv-more-failed')).toContainText('more-held-400');
  await expect(page.getByTestId('owner-review-row')).toHaveCount(2);
  await expect(page.getByTestId('portal-load-failed')).toHaveCount(0);
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await page.waitForTimeout(300);
  expect(page2s.n, 'the feedLoading guard must refuse the second Enter').toBe(1);
});

// ---------------------------------------------------------------------------
// 4. /account notify checkboxes — notifyBusy mirrors across BOTH boxes
// ---------------------------------------------------------------------------
test('account notify toggles: aria-disabled mirrors the busy guard across the repaint', async ({
  page,
  request,
}) => {
  await signInUi(page, acctEmail, { goto: '/login?next=/account' });
  const emailBox = page.getByTestId('account-notify-email');
  const pushBox = page.getByTestId('account-notify-push');
  await expect(emailBox).toBeVisible({ timeout: 10_000 });
  await expect(emailBox).not.toHaveAttribute('aria-disabled');
  await expect(emailBox).not.toHaveAttribute('aria-busy');

  const patches = countReq(
    page,
    (r) =>
      r.method() === 'PATCH' &&
      new URL(r.url()).pathname === '/api/users/me/notification-settings',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/users/me/notification-settings');
  await emailBox.click();
  await expect(emailBox).toHaveAttribute('aria-busy', 'true');
  await expect(emailBox).toHaveAttribute('aria-disabled', 'true');
  // Cross-box inertness: the sibling toggle mirrors the same busy window.
  await expect(pushBox).toHaveAttribute('aria-disabled', 'true');
  await expect(emailBox).toBeFocused();

  // A REAL user can still click an aria-disabled control (the browser never
  // blocks it — the in-handler guard is the refusal). Playwright's
  // actionability gate DOES treat aria-disabled form controls as not-enabled
  // (live-caught this session), so the harness-side twin of that real click
  // is force:true.
  await emailBox.click({ force: true });
  await expect(emailBox).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'notify-held-400' } });
  await expect(page.getByTestId('account-notify-save-error')).toContainText('notify-held-400');
  await expect(emailBox).not.toHaveAttribute('aria-disabled');
  await expect(emailBox).not.toHaveAttribute('aria-busy');
  // Controlled + no optimistic write: the rejected flip self-reverted.
  await expect(emailBox).toBeChecked();
  await expect(pushBox).toBeChecked();
  await page.waitForTimeout(200);
  expect(patches.n, 'the busy guard must refuse the second click').toBe(1);

  const wire = await (
    await request.get(`${API}/users/me/notification-settings`, { headers: bearer(acctToken) })
  ).json();
  expect(wire, 'the held PATCH wrote nothing').toEqual({ orderEmail: true, orderPush: true });
});

// ---------------------------------------------------------------------------
// 5. /account delete submit — the implicit-submit rung the conversion opens
// ---------------------------------------------------------------------------
test('account delete: aria-disabled + the form guard refuse double-fire', async ({
  page,
  request,
}) => {
  await signInUi(page, acctEmail, { goto: '/login?next=/account' });
  await expect(page.getByTestId('account-delete-form')).toBeVisible({ timeout: 10_000 });
  await page.locator('#delete-password').fill(DEMO_PASS);
  await page.locator('#delete-confirmation').fill('DELETE');
  const btn = page.getByTestId('account-delete-button');
  await expect(btn).not.toHaveAttribute('aria-disabled');

  const deletes = countReq(
    page,
    (r) => r.method() === 'DELETE' && new URL(r.url()).pathname === '/api/users/me',
  );
  const hold = holdRoute(page, (u) => u.pathname === '/api/users/me');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('disabled');

  // Second Enter ON the button: guarded no-op.
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  // The rung the conversion NEWLY opens: Enter in the confirmation field
  // while the delete is in flight reaches the FORM (no native block) — the
  // onDelete guard must refuse it.
  await page.locator('#delete-confirmation').focus();
  await page.keyboard.press('Enter');

  hold.release(400, { error: { code: 'UNAUTHORIZED', message: 'delete-held-400' } });
  await expect(page.getByTestId('account-delete-error')).toContainText('delete-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  // Focus was NOT yanked by the failed submit: still on the field.
  await expect(page.locator('#delete-confirmation')).toBeFocused();
  await page.waitForTimeout(300);
  expect(deletes.n, 'one Enter reaches the wire; the rest are guard refusals').toBe(1);

  // The account is alive: re-login works with the same credentials.
  const relogin = await request.post(`${API}/auth/login`, {
    data: { email: acctEmail, password: DEMO_PASS },
  });
  expect(relogin.ok(), 'the held DELETE never reached the server').toBe(true);
});

// ---------------------------------------------------------------------------
// 6+7. ReviewReplyComposer clear-thread — EN + ID twins on the seeded thread
// ---------------------------------------------------------------------------
async function seededRepliedId(request: import('@playwright/test').APIRequestContext) {
  const fx = await warungFixture(request);
  const feed = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  const replied = (feed.items as { reply: string | null; id: string }[]).find((row) => row.reply);
  expect(replied, 'seed ships one replied review').toBeTruthy();
  return replied!.id;
}

/** Open /dashboard/reviews pinned to Warung (the session-102 switcher idiom:
 *  `label select` is the only label-wrapped select; getByLabel is not strict). */
async function openOwnerReviewsAtWarung(page: Page) {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/reviews' });
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
}

test('reply clear (EN): a held delete keeps focus and the seeded thread survives', async ({
  page,
  request,
}) => {
  const replyId = await seededRepliedId(request);
  await openOwnerReviewsAtWarung(page);
  const row = page.getByTestId('owner-review-row').filter({ hasText: 'insulated boxes' });
  await expect(row.getByTestId('existing-reply')).toBeVisible({ timeout: 10_000 });
  const btn = row.getByTestId('reply-clear-button');
  await expect(btn).not.toHaveAttribute('aria-disabled');

  const dels = countReq(
    page,
    (r) => r.method() === 'DELETE' && new URL(r.url()).pathname === `/api/reviews/${replyId}/reply`,
  );
  const hold = holdRoute(page, (u) => u.pathname === `/api/reviews/${replyId}/reply`);
  await btn.focus();
  await page.keyboard.press('Enter');
  // Mid-flight the label swaps to the deleting copy — only the testid anchors.
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();

  hold.release(400, { error: { code: 'CONFLICT', message: 'clear-held-400' } });
  await expect(row.getByTestId('reply-feedback')).toContainText('clear-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  await page.waitForTimeout(300);
  expect(dels.n, 'the clearThread guard must refuse the second Enter').toBe(1);

  // The seeded thread is byte-intact for every downstream spec.
  const fx = await warungFixture(request);
  const after = await (await request.get(`${API}/restaurants/${fx.restaurantId}/reviews`)).json();
  expect(
    (after.items as { id: string; reply: string | null }[]).find((row2) => row2.id === replyId)
      ?.reply,
  ).toContain('insulated boxes');
});

test('reply clear (ID): the same focus contract rides the localized composer', async ({
  page,
}) => {
  await page
    .context()
    .addCookies([{ name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || WEB }]);
  await openOwnerReviewsAtWarung(page);
  const row = page.getByTestId('owner-review-row').filter({ hasText: 'insulated boxes' });
  await expect(row.getByTestId('existing-reply')).toBeVisible({ timeout: 10_000 });
  const btn = row.getByTestId('reply-clear-button');
  await expect(btn).not.toHaveAttribute('aria-disabled');

  const hold = holdRoute(page, (u) => u.pathname.endsWith('/reply'));
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();
  hold.release(400, { error: { code: 'CONFLICT', message: 'hapus-held-400' } });
  await expect(row.getByTestId('reply-feedback')).toContainText('hapus-held-400');
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(row.getByTestId('existing-reply')).toContainText('insulated boxes');
});
