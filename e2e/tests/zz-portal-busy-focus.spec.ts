import { expect, test } from '@playwright/test';
import {
  API,
  DEMO_PASS,
  bearer,
  createOrder,
  holdRoute,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Session 189 — Phase 24 #3 closes: the busy-disabled -> aria-disabled
 * conversion on the LAST two sites named in the session-184 inventory:
 * the `/orders/my` per-card Cancel button and the `/addresses` row buttons.
 *
 * Same recipe as the five session-184 surfaces (aria-disabled + aria-busy
 * mid-flight anchor + in-handler busy guard). Every leg widens the busy
 * window with holdRoute, presses ENTER on the real keyboard path, and pins
 * that focus SURVIVES the busy repaint — the exact signature the old native
 * `disabled` structurally cannot pass (the moment Enter flips the button to
 * disabled, Chromium drops the focus to <body>; a programmatic .focus() on a
 * native-disabled button is a no-op). All holds release 400s: the row state
 * never moves on the focus legs (verified by re-reading the order over the
 * API), so the suite's seed-absolute contracts downstream stay untouched.
 *
 * Fixture discipline: a THROWAWAY registered user owns every order/address
 * this file creates (user-registering specs sort zz-*, after admin.spec's
 * 'Users' count pin — session-131 contract). The addresses success legs run
 * BEFORE any holdRoute is armed: a released route handler still fulfils
 * later same-path requests with its settled verdict, so live writes on a
 * previously-held path would never reach the API (session-184 harness truth).
 */

let email = '';
let token = '';
let orderA: { id: string; code: string };
let orderB: { id: string; code: string };

/** Unwrap a fixture POST: status assert + new row id (module-local so the
 *  beforeAll/test bodies read linearly). */
async function createAddr(request: import('@playwright/test').APIRequestContext, label: string) {
  const res = await request.post(`${API}/users/me/addresses`, {
    data: {
      label,
      recipientName: 'Sinta Fokus',
      phone: '081234567890',
      address: `Jl. Fokus ${label}`,
    },
    headers: bearer(token),
  });
  expect(res.status(), await res.text()).toBe(201);
  return ((await res.json()) as { item: { id: string } }).item.id;
}

test.beforeAll(async ({ request }) => {
  email = `busy-focus-${Date.now()}@example.com`;
  const reg = await request.post(`${API}/auth/register`, {
    data: { name: 'Busy Focus', email, password: DEMO_PASS },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  token = ((await reg.json()) as { access_token: string }).access_token;
  const fx = await warungFixture(request);
  // Two unpaid (pending) orders — pending is inside CANCELABLE_STATUSES, so
  // both cards render the cancel rung.
  orderA = await createOrder(request, fx, { token });
  orderB = await createOrder(request, fx, { token });
});

test('orders/my EN: a held cancel keeps focus on the card button across the busy repaint', async ({
  page,
  request,
}) => {
  await signInUi(page, email, { goto: '/login?next=/orders/my', password: DEMO_PASS });
  const cardA = page.getByTestId(`order-card-${orderA.code}`);
  await expect(cardA).toBeVisible({ timeout: 10_000 });
  const cancelBtn = cardA.getByTestId(`hist-cancel-${orderA.code}`);
  await expect(cancelBtn).toBeVisible();
  // Idle rung: the converted button carries NO aria-disabled.
  await expect(cancelBtn).not.toHaveAttribute('aria-disabled');

  const hold = holdRoute(page, (u) => u.pathname === `/api/orders/${orderA.id}/cancel`);
  await cancelBtn.click();
  const dialog = page.getByTestId('cancel-reason-dialog');
  await expect(dialog).toBeVisible();
  const confirmBtn = page.getByTestId('cancel-reason-confirm');
  await confirmBtn.focus();
  await page.keyboard.press('Enter');

  // Mid-flight: the card button is the busy anchor (aria-busy=true, dimmed
  // via aria-disabled — both attributes are ABSENT on the old native-disabled
  // tree, and the focus assert below is the session-168 RED signature).
  await expect(cancelBtn).toHaveAttribute('aria-busy', 'true');
  await expect(cancelBtn).toHaveAttribute('aria-disabled', 'true');
  await cancelBtn.focus();
  await expect(cancelBtn).toBeFocused();
  // Enter there is the openCancel guard's silent no-op: the composer stays
  // open, focus does not move.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(cancelBtn).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'cancel-held-400' } });
  // Rejection: composer closes, the banner names the held message, and the
  // SAME button is STILL the keyboard's place after the unmount + repaint.
  await expect(page.getByText('cancel-held-400')).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(cancelBtn).toBeFocused();
  await expect(cancelBtn).not.toHaveAttribute('aria-disabled');
  await expect(cancelBtn).toHaveAttribute('aria-busy', 'false');
  // Zero-mutation truth straight from the wire.
  const reread = await request.get(`${API}/orders/${orderA.id}`, { headers: bearer(token) });
  expect(reread.status(), await reread.text()).toBe(200);
  expect(((await reread.json()) as { status: string }).status).toBe('pending');
});

test('orders/my ID: the same focus contract rides the localized card', async ({ page }) => {
  await page
    .context()
    .addCookies([{ name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' }]);
  await signInUi(page, email, { goto: '/login?next=/orders/my', password: DEMO_PASS });
  const cardB = page.getByTestId(`order-card-${orderB.code}`);
  await expect(cardB).toBeVisible({ timeout: 10_000 });
  const cancelBtn = cardB.getByTestId(`hist-cancel-${orderB.code}`);
  // Locale-agnostic anchor: the idle label is 'Batalkan pesanan' and the
  // in-flight label swaps to the busy glyph copy — never pinned by text.
  const hold = holdRoute(page, (u) => u.pathname === `/api/orders/${orderB.id}/cancel`);
  await cancelBtn.click();
  const confirmBtn = page.getByTestId('cancel-reason-confirm');
  await expect(confirmBtn).toBeVisible();
  await confirmBtn.focus();
  await page.keyboard.press('Enter');
  await expect(cancelBtn).toHaveAttribute('aria-busy', 'true');
  await cancelBtn.focus();
  await expect(cancelBtn).toBeFocused();
  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'batal-held-400-id' } });
  await expect(page.getByText('batal-held-400-id')).toBeVisible();
  await expect(cancelBtn).toBeFocused();
});

test('addresses EN: live promote/delete rungs, then held 400s keep focus on every row rung', async ({
  page,
  request,
}) => {
  // A auto-defaults (first row), B stays a plain row.
  const addrA = await createAddr(request, 'Busy A');
  const addrB = await createAddr(request, 'Busy B');
  await signInUi(page, email, { goto: '/login?next=/addresses', password: DEMO_PASS });
  const rowA = page.getByTestId(`address-row-${addrA}`);
  const rowB = page.getByTestId(`address-row-${addrB}`);
  await expect(rowA).toBeVisible({ timeout: 10_000 });
  await expect(rowB).toBeVisible();

  // ---- LIVE SUCCESS RUNGS FIRST (before any route is armed, see the
  // header note): plain clicks still work — the guard only refuses
  // IN-FLIGHT — and the post-write refresh moves the badge/rows.
  await expect(rowA.getByText('Default', { exact: true })).toBeVisible();
  const promoteB = rowB.getByRole('button', { name: 'Make default', exact: true });
  await expect(promoteB).toBeVisible();
  await promoteB.click();
  await expect(rowB.getByText('Default', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(rowA.getByText('Default', { exact: true })).toHaveCount(0);
  // Deleting the default promotes the oldest survivor (A).
  await rowB.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rowB).toHaveCount(0);
  await expect(rowA.getByText('Default', { exact: true })).toBeVisible({ timeout: 10_000 });

  // Add a second row so the cross-row inert rung has a busy/idle pair again.
  const addrC = await createAddr(request, 'Busy C');
  await page.reload();
  const rowC = page.getByTestId(`address-row-${addrC}`);
  await expect(rowC).toBeVisible({ timeout: 10_000 });

  // ---- DELETE held at 400: focus rides the repaint.
  const holdDelete = holdRoute(page, (u) => u.pathname === `/api/users/me/addresses/${addrC}`);
  const deleteC = rowC.getByRole('button', { name: 'Delete', exact: true });
  await deleteC.focus();
  await page.keyboard.press('Enter');
  await expect(deleteC).toHaveAttribute('aria-busy', 'true');
  await expect(deleteC).toBeFocused();
  // Cross-row inert rung: row A's delete is aria-disabled while C is busy —
  // Enter is the guard's silent no-op and must NOT move the keyboard place.
  // On the old tree this button stayed natively ENABLED and the click raced
  // a second live DELETE (the act() guard is part of this session).
  const deleteA = rowA.getByRole('button', { name: 'Delete', exact: true });
  await deleteA.focus();
  await expect(deleteA).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(deleteA).toBeFocused();
  holdDelete.release(400, { error: { code: 'VALIDATION_FAILED', message: 'delete-held-400' } });
  await expect(page.getByTestId('addresses-error')).toContainText('delete-held-400');
  await expect(rowC).toBeVisible();
  await expect(rowA).toBeVisible();
  await expect(deleteA).toBeFocused();
  await expect(deleteA).not.toHaveAttribute('aria-disabled');

  // ---- PROMOTE held at 400: same contract on the brand-600 rung.
  const holdDefault = holdRoute(page, (u) => u.pathname === `/api/users/me/addresses/${addrC}/default`);
  const promoteC = rowC.getByRole('button', { name: 'Make default', exact: true });
  await promoteC.focus();
  await page.keyboard.press('Enter');
  await expect(promoteC).toHaveAttribute('aria-busy', 'true');
  await expect(promoteC).toBeFocused();
  holdDefault.release(400, { error: { code: 'VALIDATION_FAILED', message: 'promote-held-400' } });
  await expect(page.getByTestId('addresses-error')).toContainText('promote-held-400');
  // A keeps the badge; C is still a plain row.
  await expect(rowA.getByText('Default', { exact: true })).toBeVisible();
  await expect(promoteC).toBeVisible();

  // Cleanup: the throwaway user's book goes back to empty (API context —
  // page.route handlers never intercept it).
  for (const id of [addrA, addrC]) {
    const del = await request.delete(`${API}/users/me/addresses/${id}`, { headers: bearer(token) });
    expect(del.status(), await del.text()).toBe(200);
  }
});

test('addresses ID: the held Hapus rung keeps focus under the localized chrome', async ({
  page,
  request,
}) => {
  const addrD = await createAddr(request, 'Fokus D');
  await page
    .context()
    .addCookies([{ name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' }]);
  await signInUi(page, email, { goto: '/login?next=/addresses', password: DEMO_PASS });
  const rowD = page.getByTestId(`address-row-${addrD}`);
  await expect(rowD).toBeVisible({ timeout: 10_000 });

  const hold = holdRoute(page, (u) => u.pathname === `/api/users/me/addresses/${addrD}`);
  const hapus = rowD.getByRole('button', { name: 'Hapus', exact: true });
  await hapus.focus();
  await page.keyboard.press('Enter');
  await expect(hapus).toHaveAttribute('aria-busy', 'true');
  await expect(hapus).toHaveAttribute('aria-disabled', 'true');
  await expect(hapus).toBeFocused();
  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'hapus-held-400' } });
  await expect(page.getByTestId('addresses-error')).toContainText('hapus-held-400');
  await expect(rowD).toBeVisible();

  const del = await request.delete(`${API}/users/me/addresses/${addrD}`, { headers: bearer(token) });
  expect(del.status(), await del.text()).toBe(200);
});
