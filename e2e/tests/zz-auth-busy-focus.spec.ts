import { expect, test } from '@playwright/test';
import {
  API,
  DEMO_PASS,
  bearer,
  holdRoute,
  signInUi,
} from '../helpers/fixtures';

/**
 * Session 190 — Phase 24 #4 (first slice): the busy-disabled -> aria-disabled
 * conversion on the FOUR pure busy-driven submit buttons the session-189
 * repo-wide grep found beyond the session-184 inventory:
 *   /login submit, /register submit, and the two /addresses form Save rungs
 *   (edit-row + new-form share one handler and one testid — the two forms
 *   are mutually exclusive on the page, so the anchor is never ambiguous).
 *
 * Same recipe as session 168/184/189: aria-disabled mirrors an IN-HANDLER busy
 * guard (none of these three handlers had one — the native `disabled` attribute
 * WAS the guard; it is now added in each), aria-busy is the mid-flight anchor
 * (labels swap to the busy copy, so text anchoring is banned), and ONLY the
 * already-compiled `aria-disabled:cursor-wait` / `aria-disabled:opacity-50`
 * Tailwind combos are used (session-184 uniform-class rule — the retired
 * `disabled:bg-stone-300` stays compiled for checkout/PayButton/Add-to-cart,
 * so no shared-CSS deletion either).
 *
 * Why these four are pure: no validity half rides their `disabled` expression
 * (unlike checkout Apply, the cart, OrderAgain, RateOrderCard, the switchers —
 * the condition-split caveat stays open for the remaining sites).
 *
 * Focus legs press ENTER on the REAL keyboard path against a held route; the
 * RED signature on the old tree is the session-168 one — the moment Enter
 * flips the button to native `disabled`, Chromium drops the focus to <body>.
 * All holds release 400s: the register leg never creates a user, the address
 * legs never write — except the LIVE SUCCESS edit that runs BEFORE any hold is
 * armed (a released handler persists, session-184 truth) and is undone by the
 * API-context cleanup, keeping every seed-absolute contract downstream intact.
 */

let email = '';
let token = '';
let addrBase = '';

test.beforeAll(async ({ request }) => {
  email = `busy-auth-${Date.now()}@example.com`;
  const reg = await request.post(`${API}/auth/register`, {
    data: { name: 'Busy Auth', email, password: DEMO_PASS },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  token = ((await reg.json()) as { access_token: string }).access_token;
  const addr = await request.post(`${API}/users/me/addresses`, {
    data: {
      label: 'Busy Base',
      recipientName: 'Sinta Fokus',
      phone: '081234567890',
      address: 'Jl. Fokus Base',
    },
    headers: bearer(token),
  });
  expect(addr.status(), await addr.text()).toBe(201);
  addrBase = ((await addr.json()) as { item: { id: string } }).item.id;
});

test.afterAll(async ({ request }) => {
  if (addrBase) {
    await request.delete(`${API}/users/me/addresses/${addrBase}`, {
      headers: bearer(token),
    });
  }
});

/** Count browser POSTs to one API pathname (the busy no-op rung evidence:
 *  with the handler guard a second Enter must fire ZERO extra requests). */
function countPosts(page: import('@playwright/test').Page, pathname: string) {
  const state = { n: 0 };
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === pathname) state.n += 1;
  });
  return state;
}

test('login EN: a held sign-in keeps focus on the submit button across the busy repaint', async ({
  page,
}) => {
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(DEMO_PASS);
  const btn = page.getByTestId('login-submit');
  await expect(btn).toBeVisible();
  // Idle rung: the converted button carries NO aria-disabled / aria-busy.
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');

  const posts = countPosts(page, '/api/auth/login');
  const hold = holdRoute(page, (u) => u.pathname === '/api/auth/login');
  await btn.focus();
  await page.keyboard.press('Enter');

  // Mid-flight: aria-busy + aria-disabled mirror the handler state, and the
  // button KEEPS the keyboard place (native disabled would have dumped it).
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();

  // Enter again: the in-handler guard is the refusal — focus does not move,
  // no error surfaces, and a SECOND request never fires.
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();
  await expect(page.getByText('login-held-400')).toHaveCount(0);

  hold.release(400, { error: { code: 'UNAUTHORIZED', message: 'login-held-400' } });
  await expect(page.getByText('login-held-400')).toBeVisible();
  // Rejection: still on /login, the button is ENABLED again (both busy attrs
  // retire) and the SAME node is still the keyboard's place.
  await expect(page).toHaveURL(/\/login/);
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(btn).toBeFocused();
  await page.waitForTimeout(300);
  expect(posts.n, 'the busy guard must refuse the second Enter outright').toBe(1);
});

test('register EN: a held signup keeps focus, and the mid-flight Enter skips validate entirely', async ({
  page,
}) => {
  await page.goto('/register');
  await page.locator('#name').fill('Busy Held');
  await page.locator('#email').fill(`reg-held-${Date.now()}@example.com`);
  await page.locator('#password').fill(DEMO_PASS);
  await page.locator('#confirm').fill(DEMO_PASS);
  const btn = page.getByTestId('register-submit');
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveAttribute('aria-disabled');

  const posts = countPosts(page, '/api/auth/register');
  const hold = holdRoute(page, (u) => u.pathname === '/api/auth/register');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();

  // The guard sits BEFORE validate: a mid-flight Enter is a TOTAL no-op, it
  // must not re-run the validation choreography. Break a field WHILE the
  // request is in flight, return the keyboard place to the button, then press
  // Enter there: without the pre-validate guard, validate would set the name
  // error and YANK focus to #name (focus-first-invalid); with it, focus stays.
  await page.locator('#name').fill('');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toBeFocused();
  await expect(page.locator('[role="alert"]').filter({ hasText: /./ })).toHaveCount(0);

  // This held signup answers a 409-style envelope: the rung stays honest.
  hold.release(409, { error: { code: 'CONFLICT', message: 'register-held-409' } });
  await expect(page.locator('#server-error')).toContainText('register-held-409');
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('aria-disabled');
  await expect(btn).not.toHaveAttribute('aria-busy');
  await expect(page).toHaveURL(/\/register/);
  await page.waitForTimeout(300);
  expect(posts.n, 'only the first Enter may reach the wire').toBe(1);
});

test('addresses EN: live save succeeds, then held edit/create saves keep focus on the form Save rung', async ({
  page,
  request,
}) => {
  await signInUi(page, email, { goto: '/login?next=/addresses', password: DEMO_PASS });
  const rowBase = page.getByTestId(`address-row-${addrBase}`);
  await expect(rowBase).toBeVisible({ timeout: 10_000 });

  // ---- LIVE SUCCESS edit FIRST (before any route is armed): the converted
  // button still fulfils real saves — the guard only refuses IN-FLIGHT.
  await rowBase.getByRole('button', { name: 'Edit', exact: true }).click();
  const saveBtn = page.getByTestId('address-form-save');
  await expect(saveBtn).toBeVisible();
  await expect(saveBtn).not.toHaveAttribute('aria-disabled');
  await page.locator('#address-label').fill('Busy Base 2');
  await saveBtn.click();
  await expect(saveBtn).toHaveCount(0); // form closed on success
  await expect(rowBase.getByText('Busy Base 2')).toBeVisible({ timeout: 10_000 });

  // ---- EDIT held at 400: focus rides the busy repaint; second Enter no-ops.
  const holdEdit = holdRoute(page, (u) => u.pathname === `/api/users/me/addresses/${addrBase}`);
  await rowBase.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(saveBtn).toBeVisible();
  await saveBtn.focus();
  await page.keyboard.press('Enter');
  await expect(saveBtn).toHaveAttribute('aria-busy', 'true');
  await expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
  await expect(saveBtn).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(saveBtn).toBeFocused();
  holdEdit.release(400, { error: { code: 'VALIDATION_FAILED', message: 'save-held-400' } });
  await expect(page.locator('[role="alert"]').filter({ hasText: 'save-held-400' })).toBeVisible();
  await expect(saveBtn).toBeFocused();
  await expect(saveBtn).not.toHaveAttribute('aria-disabled');
  // The form stays open for a retry; close it.
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(saveBtn).toHaveCount(0);

  // ---- NEW-form held at 400: same contract on the create rung.
  const holdCreate = holdRoute(page, (u) => u.pathname === '/api/users/me/addresses');
  await page.getByRole('button', { name: 'Add address', exact: true }).click();
  await page.locator('#address-label').fill('Busy Held');
  await page.locator('#address-recipient').fill('Sinta Fokus');
  await page.locator('#address-phone').fill('081234567890');
  await page.locator('#address-street').fill('Jl. Held 1');
  await saveBtn.focus();
  await page.keyboard.press('Enter');
  await expect(saveBtn).toHaveAttribute('aria-busy', 'true');
  await expect(saveBtn).toHaveAttribute('aria-disabled', 'true');
  await expect(saveBtn).toBeFocused();
  holdCreate.release(400, { error: { code: 'VALIDATION_FAILED', message: 'create-held-400' } });
  await expect(page.locator('[role="alert"]').filter({ hasText: 'create-held-400' })).toBeVisible();
  await expect(saveBtn).toBeFocused();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Wire truth: the held legs wrote NOTHING — the book still holds exactly
  // the one renamed row (cleanup below removes it).
  const rows = await request.get(`${API}/users/me/addresses`, { headers: bearer(token) });
  expect(((await rows.json()) as { items: unknown[] }).items).toHaveLength(1);
});

test('login ID: the same focus contract rides the localized form', async ({ page }) => {
  await page
    .context()
    .addCookies([
      { name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' },
    ]);
  await page.goto('/login');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(DEMO_PASS);
  // Locale-agnostic anchor: the idle label is 'Masuk' and the in-flight copy
  // swaps — both are never pinned by text (session-184 rule).
  const btn = page.getByTestId('login-submit');
  await expect(btn).toBeVisible();

  const hold = holdRoute(page, (u) => u.pathname === '/api/auth/login');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(btn).toHaveAttribute('aria-busy', 'true');
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await expect(btn).toBeFocused();
  hold.release(400, { error: { code: 'UNAUTHORIZED', message: 'masuk-held-400' } });
  await expect(page.getByText('masuk-held-400')).toBeVisible();
  await expect(btn).toBeFocused();
  await expect(btn).not.toHaveAttribute('aria-disabled');
});
