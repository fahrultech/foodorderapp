import { expect, test } from '@playwright/test';
import { signInUi } from '../helpers/fixtures';

/** Read-only admin oversight: role-gated nav plus users/restaurants/orders data. */
test('admin can open the platform overview', async ({ page }) => {
  await signInUi(page, 'admin@foodorder.app', { goto: '/login' });

  await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
  // Session-93 race note, now structural: signInUi only returns once the
  // post-login redirect has COMMITTED (session 100/106 contract).
  await page.getByRole('link', { name: 'Admin' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Admin overview' })).toBeVisible();
  await expect(page.getByTestId('admin-count-users')).toContainText('4');
  await expect(page.getByTestId('admin-count-users')).toContainText('1 drivers');
  await expect(page.getByTestId('admin-count-restaurants')).toContainText('6');
  await expect(page.getByTestId('admin-count-orders')).toContainText('10');
  // Phase 38 #3 (session 254): crawl-coverage card. The seeded fleet (6) is
  // far below the 2000-row walk ceiling -> 100% and the non-blind detail.
  await expect(page.getByTestId('admin-crawl-coverage')).toContainText('100%');
  await expect(page.getByTestId('admin-crawl-coverage')).toContainText('6 of 6 in the sitemap');
  await expect(page.getByRole('heading', { level: 2, name: 'Recent users' })).toBeVisible();
  await expect(page.getByText('admin@foodorder.app')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Recent restaurants' })).toBeVisible();
  await expect(page.getByText('Warung Nusantara', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Recent orders' })).toBeVisible();
  await expect(page.getByText(/FO-SEED/).first()).toBeVisible();
});

/**
 * Cancel reason on the admin order row (roadmap Phase 20, session 165):
 * seeded FO-SEED6 is the one cancelled order that carries a recorded reason.
 * The enum token renders RAW (data, like the role column — not chrome).
 */
test('cancelled orders expose their recorded cancel reason', async ({ page }) => {
  await signInUi(page, 'admin@foodorder.app', { goto: '/login' });
  await page.goto('/admin');

  const reason = page.getByTestId('admin-order-cancel-reason');
  await expect(reason).toHaveCount(1); // only the reasoned seeded cancel
  await expect(reason).toHaveText('out_of_stock');
  await expect(reason).toHaveAttribute('title', 'Sold out of the gochujang rice cakes - closed early.');
});

/**
 * Cancel-reason rollup card (roadmap Phase 26 #1, web half): the admin page
 * consumes GET /admin/cancel-reasons (server default 30-day window). On a
 * fresh seed exactly one cancelled order exists — FO-SEED6's out_of_stock
 * cancel stamped ~10 minutes ago — and the only spec that cancels orders
 * (zz-cancel-reason) sorts after this file, so the absolute pins are fair
 * per the once-per-seed suite contract. The DOM is cross-checked against
 * the payload the page itself received (session-85 admin-traffic recipe),
 * so the row-shape pins stay honest even if an earlier spec grows state.
 */
test('admin cancel-reason rollup card shows the seeded pattern', async ({ page }) => {
  await signInUi(page, 'admin@foodorder.app', { goto: '/login' });
  const [response] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/admin/cancel-reasons') && res.status() === 200),
    page.goto('/admin'),
  ]);
  const payload = await response.json();
  expect(payload.windowDays).toBe(30);
  expect(payload.cancelledTotal).toBe(1);
  expect(payload.items).toHaveLength(1);
  expect(payload.items[0].code).toBe('out_of_stock');
  expect(payload.items[0].count).toBe(1);
  expect(typeof payload.items[0].lastCancelledAt).toBe('string');

  const card = page.getByTestId('cancel-rollup-card');
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { level: 2, name: 'Cancellation patterns' })).toBeVisible();
  await expect(card.getByTestId('cancel-rollup-summary')).toContainText('1 cancelled order');
  await expect(card.getByTestId('cancel-rollup-row')).toHaveCount(1);
  await expect(card.getByTestId('cancel-rollup-row')).toContainText('Out of stock');
  await expect(card.getByTestId('cancel-rollup-count')).toHaveText('1');
  await expect(card.getByTestId('cancel-rollup-empty')).toHaveCount(0);
  await expect(page.getByTestId('cancel-rollup-load-error')).toHaveCount(0);
  // The last-cancel cell is the server instant rendered by the browser's
  // own Intl formatter (same engine as the page — deterministic, locale-
  // and timezone-honest).
  const expected = await page.evaluate(
    (iso) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
    payload.items[0].lastCancelledAt,
  );
  await expect(card.getByTestId('cancel-rollup-row')).toContainText(expected);

  // Window picker (Phase 27 #1, admin rung): the SAME trio + payload
  // cross-check rides the platform route. The seeded FO-SEED6 cancel is
  // minutes old, so days=7 keeps it visible; clicking 7 proves the wire
  // (days=7), the echo (windowDays=7) and the server-truth highlight in
  // one leg, then back to 30 leaves the file's state as found.
  const [win7res] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/admin/cancel-reasons') && res.status() === 200),
    card.getByTestId('cancel-rollup-window-7').click(),
  ]);
  const win7 = await win7res.json();
  expect(new URL(win7res.url()).searchParams.get('days')).toBe('7');
  expect(win7.windowDays).toBe(7);
  expect(win7.cancelledTotal).toBe(1);
  await expect(card.getByTestId('cancel-rollup-window-7')).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByTestId('cancel-rollup-window-30')).toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByTestId('cancel-rollup-summary')).toContainText('within the last 7 days');
  // Return to the default window so nothing after this leg can see drift.
  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/admin/cancel-reasons') && res.status() === 200),
    card.getByTestId('cancel-rollup-window-30').click(),
  ]);
  await expect(card.getByTestId('cancel-rollup-window-30')).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByTestId('cancel-rollup-summary')).toContainText('within the last 30 days');
});

test('non-admin accounts do not get an admin navigation entry', async ({ page }) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login' });

  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1, name: 'Admin access required' })).toBeVisible();
});
