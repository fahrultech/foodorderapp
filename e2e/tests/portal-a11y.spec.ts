import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API, bearer, createOrder, holdRoute, loginToken, payOrder, signInUi, warungFixture } from '../helpers/fixtures';

/** Owner route for a status move (portal-a11y fixtures walk this ladder). */
async function patchStatus(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  status: string,
) {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
    { headers: bearer(ownerToken) },
  );
  expect(res.status(), await res.text()).toBe(200);
}

/**
 * Phase 6 a11y pass on checkout + owner portal (session 78), extended by
 * session 168's pass #3 on the remaining portal surfaces (driver ladder
 * keyboard flow, kitchen 44px targets + names, menu dialog descriptions):
 *
 *  - EVERY checkout field has a programmatic <label for> association and the
 *    email help text is wired as the field's accessible description;
 *  - the dashboard status tabs implement the ARIA tabs pattern: roving
 *    tabindex, Arrow/Home/End move+select, an aria-controls-wired tabpanel;
 *  - live inbox changes (new order, owner accept) are mirrored into a
 *    polite aria-live region — a silent push repaint is otherwise invisible
 *    to assistive tech; the DRIVER ladder mirrors its Enter-activated
 *    status moves (and feed repaints) into its own polite region (168);
 *  - the dish dialog keeps keyboard focus inside (Tab trap) and hands focus
 *    back to its opener when it closes; its hint texts are wired as
 *    accessible descriptions in both create and edit modes (168);
 *  - tracking announces ORDER STATUS transitions over the live feed;
 *  - portal touch targets honour the session-83 44px contract and every
 *    ladder/lane action carries its order code in the accessible name (168).
 *
 * Named to sort AFTER admin/owner-analytics (those assert seed-absolute
 * counts; this file creates orders). Fixtures mirror live-feed.spec:
 * owner@foodorder.app / demo@foodorder.app (pw demo1234), Warung Nusantara.
 * Orders are paid first — the confirm gate is ON by default.
 */

async function addOneNasiGoreng(page: Page) {
  await page.goto('/');
  await page.getByRole('link', { name: /Warung Nusantara/ }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Warung Nusantara' })).toBeVisible();
  const row = page
    .locator('div.divide-y > div', {
      has: page.getByRole('heading', { level: 3, name: 'Nasi Goreng Spesial' }),
    })
    .first();
  await row.getByRole('button', { name: 'Add', exact: true }).click();
}

test('every checkout field is programmatically labelled (and the email hint is a description)', async ({
  page,
}) => {
  await addOneNasiGoreng(page);
  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByRole('link', { name: /Checkout/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Checkout' })).toBeVisible();

  // Each label must ASSOCIATE, not merely sit nearby: getByLabel only finds
  // controls with a real label relationship (before this session none did).
  for (const name of [
    'Your name',
    'Phone',
    'Contact email',
    'Delivery address',
    'Note for the restaurant',
    'Promo code',
  ]) {
    await expect(page.getByLabel(name)).toBeVisible();
  }
  await expect(page.getByLabel('Your name')).toBeEditable();
  await page.getByLabel('Your name').fill('Labelled Checkout');

  // Accessible description from the aria-describedby help paragraph.
  await expect(
    page.getByRole('textbox', {
      name: 'Contact email',
      description: /link alone no longer shows anything/,
    }),
  ).toBeVisible();
});

test('dashboard status tabs: roving tabindex + arrow keys drive the tabpanel', async ({
  page,
}) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  await expect(page.getByRole('heading', { level: 1, name: 'Restaurant dashboard' })).toBeVisible();

  const tablist = page.getByRole('tablist', { name: 'Filter orders by status' });
  await expect(tablist).toBeVisible();
  const all = page.getByRole('tab', { name: /^All/ });
  const pending = page.getByRole('tab', { name: /^Pending/ });

  // Roving tabindex: exactly ONE tab is in the tab order at a time.
  await expect(tablist.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(all).toHaveAttribute('aria-selected', 'true');
  await expect(all).toHaveAttribute('tabindex', '0');
  await expect(pending).toHaveAttribute('tabindex', '-1');

  // Arrow moves AND selects (auto-activation), focus follows the selection.
  await all.focus();
  await all.press('ArrowRight');
  await expect(pending).toHaveAttribute('aria-selected', 'true');
  await expect(pending).toBeFocused();
  await expect(all).toHaveAttribute('aria-selected', 'false');

  // The tabs' aria-controls target is a real tabpanel labeled by the active tab.
  const panel = page.getByRole('tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', 'status-tab-pending');

  // End jumps to the last tab (Cancelled), wrap-around from there returns to All.
  await pending.focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: /^Cancelled/ })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute('aria-selected', 'true');
});

test('live inbox announces new orders and owner status actions via aria-live', async ({
  page,
  request,
}) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  await expect(page.getByRole('heading', { level: 1, name: 'Restaurant dashboard' })).toBeVisible();

  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });

  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, order.id);

  const region = page.getByTestId('dashboard-live-region');
  // The same push sync that reveals the card must feed the polite region.
  await expect(region).toContainText(`${order.code} is a new order, currently pending`, {
    timeout: 10_000,
  });

  // Owner accept from the card: the in-place patch announces the transition.
  const card = page.locator(`[data-testid="inbox-card-${order.code}"]`);
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('aria-label', `Order ${order.code}, pending`);
  await card.getByRole('button', { name: '✓ Accept' }).click();
  await expect(region).toContainText(`${order.code} moved from pending to confirmed`, {
    timeout: 10_000,
  });
});

test('dish dialog traps Tab and returns focus to its opener on Escape', async ({ page }) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await expect(page.getByRole('heading', { level: 1, name: 'Menu manager' })).toBeVisible();

  const addBtn = page.getByRole('button', { name: '+ Add dish' });
  await expect(addBtn).toBeEnabled({ timeout: 10_000 });
  await addBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Add a dish' });
  await expect(dialog).toBeVisible();

  // autoFocus lands on Name; Shift+Tab from the first stop must WRAP inside
  // the dialog, not leak to the browser chrome / background page.
  await expect(page.locator('#mi-name')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  const insideDialog = await page.evaluate(() =>
    Boolean(document.activeElement?.closest('[role="dialog"]')),
  );
  expect(insideDialog).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(addBtn).toBeFocused();
});

test('tracking page announces order status transitions over the live feed', async ({
  page,
  request,
}) => {
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, order.id);

  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto(`/orders/${order.id}`);
  await expect(
    page.getByRole('heading', { level: 1, name: `Order ${order.code} placed!` }),
  ).toBeVisible();
  const live = page.getByTestId('order-status-live');
  await expect(live).toBeAttached();
  await expect(page.locator('[data-feed-transport]')).toHaveAttribute(
    'data-feed-transport',
    'ws',
    { timeout: 10_000 },
  );

  const patch = async (status: string) => {
    const res = await request.patch(
      `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=${status}`,
      { headers: bearer(ownerToken) },
    );
    expect(res.status(), await res.text()).toBe(200);
  };

  await patch('confirmed');
  await expect(live).toContainText('Order status changed from pending to confirmed', {
    timeout: 10_000,
  });
  await patch('preparing');
  await expect(live).toContainText('Order status changed from confirmed to preparing', {
    timeout: 10_000,
  });
});

// ---------------------------------------------------------------------------
// Session 168 a11y pass #3 — driver status ladder (keyboard flow), kitchen
// board (session-83 44px contract), menu dialog label wiring. Same file by
// design: these ARE the portal-a11y pins, extended (the sort-after-
// seed-absolute contract and the shared fixtures ride along).
// ---------------------------------------------------------------------------

test('kitchen board hits the 44px contract and names every lane action by order', async ({
  page,
  request,
}) => {
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, order.id);
  await patchStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');

  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/kitchen' });
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen display' })).toBeVisible();
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });

  const card = page.getByTestId(`kitchen-card-${order.code}`);
  await expect(card).toBeVisible({ timeout: 10_000 });
  // The card is a labelled group, mirroring the dashboard inbox idiom.
  await expect(card).toHaveAttribute('aria-label', `Order ${order.code}, confirmed`);
  // Accessible name disambiguates the button across lanes AND still carries
  // the pre-pass label as a substring, so the older getByRole pins hold.
  const action = card.getByRole('button', {
    name: `Start preparing for order ${order.code}`,
  });
  await expect(action).toBeVisible();

  // WCAG 2.5.5 / session-83 contract, measured on real boxes: every primary
  // board control is at least 44x44 CSS px.
  const targets: Array<[string, ReturnType<Page['locator']>]> = [
    ['live pill', page.locator('[data-feed-transport]')],
    ['refresh', page.getByTestId('kitchen-refresh')],
    ['restaurant switcher', switcher],
    ['lane action', action],
    ['kitchen tab', page.getByRole('link', { name: /Kitchen/ }).first()],
  ];
  for (const [label, loc] of targets) {
    const box = await loc.boundingBox();
    expect(box, `control rendered: ${label}`).toBeTruthy();
    expect(box!.height, `height >= 44px: ${label}`).toBeGreaterThanOrEqual(44);
  }
});

test('driver status ladder is keyboard-driven: named actions, group labels, Enter advances, live region announces', async ({
  page,
  request,
}) => {
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const driverToken = await loginToken(request, 'driver@foodorder.app');
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, order.id);
  await patchStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');
  await patchStatus(request, ownerToken, fx.restaurantId, order.id, 'preparing');
  // Owner assigns the courier through the documented PATCH (driver id rides
  // the JWT the fixtures helper minted — no admin surface needed).
  const driverId = JSON.parse(
    Buffer.from(driverToken.split('.')[1], 'base64url').toString(),
  ).sub as string;
  expect(driverId).toBeTruthy();
  const assign = await request.patch(
    `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/driver`,
    { data: { driverId }, headers: bearer(ownerToken) },
  );
  expect(assign.status(), await assign.text()).toBe(200);

  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();
  // The newest job sorts first (findForDriver: createdAt DESC).
  const card = page.getByTestId(`driver-order-${order.code}`);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card).toHaveAttribute('aria-label', `Order ${order.code}, preparing`);

  const live = page.getByTestId('driver-live-region');
  await expect(live).toBeAttached();
  await expect(live).toHaveAttribute('aria-live', 'polite');

  // Real keyboard flow: focus the rung, press ENTER (not click).
  const rung = card.getByRole('button', { name: `Start delivery for order ${order.code}` });
  await expect(rung).toBeVisible();
  await rung.focus();
  await page.keyboard.press('Enter');
  await expect(live).toContainText(`${order.code} moved from preparing to delivering.`, {
    timeout: 10_000,
  });
  await expect(card).toHaveAttribute('aria-label', `Order ${order.code}, delivering`);
  // Focus SURVIVED the in-place repaint: the same DOM node is now the next
  // rung, so a keyboard courier can keep walking the ladder without tabbing
  // the whole page again.
  const next = card.getByRole('button', { name: `Mark delivered for order ${order.code}` });
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(live).toContainText(`${order.code} moved from delivering to completed.`, {
    timeout: 10_000,
  });
  await expect(card.getByRole('button')).toHaveCount(0);
});

test('menu dish dialog wires hints as accessible descriptions in both modes', async ({ page }) => {
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await expect(page.getByRole('heading', { level: 1, name: 'Menu manager' })).toBeVisible();
  const addBtn = page.getByRole('button', { name: '+ Add dish' });
  await expect(addBtn).toBeEnabled({ timeout: 10_000 });
  await addBtn.click();
  const dialog = page.getByRole('dialog', { name: 'Add a dish' });
  await expect(dialog).toBeVisible();

  // Every field label ASSOCIATES (getByLabel only sees real relationships).
  for (const name of ['Name *', 'Price (USD) *', 'Prep min', 'Category', 'Description', 'Image URL']) {
    await expect(dialog.getByLabel(name, { exact: true })).toBeVisible();
  }
  // Create mode: the URL field is described by the save-first hint.
  await expect(
    dialog.getByRole('textbox', { name: 'Image URL', description: /Save the dish first/ }),
  ).toBeVisible();
  // Stock units field is described by the toggle hint once the tracker is on.
  await dialog.locator('label', { hasText: 'Limit sellable units' }).click();
  await expect(
    dialog.getByRole('textbox', { name: 'Units left', description: /off = unlimited/ }),
  ).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  // Edit mode: the file picker carries the format hint, and the URL field
  // drops the now-absent save-first description (no dangling reference).
  const row = page.locator('[data-testid^="menu-row-"]').first();
  await row.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog');
  await expect(edit).toBeVisible();
  await expect(edit.getByLabel('Image file')).toHaveAttribute('aria-describedby', 'mi-image-file-hint');
  await expect(edit.getByLabel('Image file')).toHaveAccessibleDescription(/JPEG, PNG, WebP or AVIF/);
  await expect(edit.getByLabel('Image URL')).not.toHaveAttribute('aria-describedby', /.+/);
  await page.keyboard.press('Escape');
  await expect(edit).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// Session 184 — busy-disabled -> aria-disabled conversion (Phase 23 #3).
// The session-168 focus-killer class, closed on the remaining surfaces:
// dashboard inbox actions (+ the shared cancel composer), dashboard menu
// rows, the dish-dialog footer. Every leg widens the busy window with
// holdRoute so the MID-FLIGHT focus assert is deterministic, then releases a
// 400: the state never moves (zero mutations, seed-safe) and the SAME button
// is still focused after the repaint — which native `disabled` structurally
// cannot pass (focus falls to <body> the moment Enter fires).
// ---------------------------------------------------------------------------

test('dashboard inbox: Enter across the busy repaint keeps focus (held 400, EN + composer + ID)', async ({
  page,
  request,
}) => {
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const fx = await warungFixture(request);
  const orderA = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, orderA.id);
  const orderB = await createOrder(request, fx, { token: demoToken });
  await payOrder(request, demoToken, orderB.id);

  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  await expect(page.getByRole('heading', { level: 1, name: 'Restaurant dashboard' })).toBeVisible();
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });

  const cardA = page.locator(`[data-testid="inbox-card-${orderA.code}"]`);
  await expect(cardA).toBeVisible({ timeout: 10_000 });

  // EN leg — Accept held at 400. BOTH action buttons of the busy card carry
  // aria-busy=true; Accept (the Enter target) is the DOM-first one.
  const holdAccept = holdRoute(
    page,
    (u) => u.pathname === `/api/restaurants/${fx.restaurantId}/orders/${orderA.id}/status`,
  );
  const accept = cardA.getByRole('button', { name: '✓ Accept' });
  await accept.focus();
  await page.keyboard.press('Enter');
  await expect(cardA.locator('button[aria-busy="true"]').first()).toBeFocused();
  holdAccept.release(400, { error: { code: 'VALIDATION_FAILED', message: 'accept-held-400' } });
  await expect(page.getByText('"✓ Accept" failed: accept-held-400')).toBeVisible();
  await expect(accept).toBeFocused();
  await expect(cardA).toHaveAttribute('aria-label', `Order ${orderA.code}, pending`);

  // Composer leg — the dashboard cancel action opens the shared
  // CancelReasonDialog (converted in the same pass); its confirm button must
  // ride the held PATCH with focus intact. The composer closes when the call
  // settles (pre-existing contract), so the post-release pin is the banner +
  // untouched card, not focus on an unmounted node.
  const holdCancel = holdRoute(
    page,
    (u) => u.pathname === `/api/restaurants/${fx.restaurantId}/orders/${orderA.id}/status`,
  );
  await cardA.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await expect(accept).not.toBeFocused();
  await page.keyboard.press('Enter');
  const composer = page.getByTestId('cancel-reason-dialog');
  await expect(composer).toBeVisible();
  const confirmBtn = page.getByTestId('cancel-reason-confirm');
  await confirmBtn.focus();
  await page.keyboard.press('Enter');
  await expect(confirmBtn).toBeFocused();
  holdCancel.release(400, { error: { code: 'VALIDATION_FAILED', message: 'cancel-held-400' } });
  await expect(page.getByText('"Cancel" failed: cancel-held-400')).toBeVisible();
  await expect(composer).toHaveCount(0);
  await expect(cardA).toHaveAttribute('aria-label', `Order ${orderA.code}, pending`);

  // ID leg — same contract on the localized chrome (orderB keeps this rung's
  // fresh hold so the busy window is widened, not raced).
  await page.context().addCookies([
    { name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' },
  ]);
  await page.goto('/dashboard');
  const switcherId = page.locator('label:has-text("Restoran") select');
  await expect(switcherId).toBeVisible({ timeout: 10_000 });
  await switcherId.selectOption({ label: 'Warung Nusantara' });
  const cardB = page.locator(`[data-testid="inbox-card-${orderB.code}"]`);
  await expect(cardB).toBeVisible({ timeout: 10_000 });
  const holdTerima = holdRoute(
    page,
    (u) => u.pathname === `/api/restaurants/${fx.restaurantId}/orders/${orderB.id}/status`,
  );
  const terima = cardB.getByRole('button', { name: '✓ Terima' });
  await terima.focus();
  await page.keyboard.press('Enter');
  await expect(cardB.locator('button[aria-busy="true"]').first()).toBeFocused();
  holdTerima.release(400, { error: { code: 'VALIDATION_FAILED', message: 'terima-held-400' } });
  await expect(page.getByText('"✓ Terima" gagal: terima-held-400')).toBeVisible();
  await expect(terima).toBeFocused();
});

test('menu rows: held availability toggle keeps focus; the dimmed Edit rung stays inert', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await expect(page.getByRole('heading', { level: 1, name: 'Menu manager' })).toBeVisible();
  // The menu page defaults to the owner's FIRST restaurant (Seoul Street) —
  // switch to Warung like the dashboard tests do.
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  const row = page.getByTestId(`menu-row-${fx.menuItemId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });

  const hold = holdRoute(
    page,
    (u) => u.pathname === `/api/menu/items/${fx.menuItemId}/availability`,
  );
  // The toggle is the row's ONLY aria-busy button (unique strict anchor —
  // the mid-flight label itself is the busy-ellipsis glyph, never pinned by
  // text here to keep added lines mask-scan-safe).
  await row.getByRole('button', { name: 'Hide', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(row.locator('button[aria-busy="true"]')).toBeFocused();

  // Cross-button rung: Edit is aria-disabled mid-flight. Enter there must do
  // NOTHING (dialog stays closed, no second request) and must NOT move the
  // keyboard place — the old native disabled dropped it to <body> instead.
  const edit = row.getByRole('button', { name: 'Edit', exact: true });
  await edit.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(edit).toBeFocused();

  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'toggle-held-400' } });
  await expect(page.getByText('toggle-held-400')).toBeVisible();
  await expect(row.locator('button[aria-busy="true"]')).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Hide', exact: true })).toBeVisible();
  await expect(edit).toBeFocused();

  // Delete/Keep rung (no network): the branch swap still round-trips with
  // plain clicks now that both buttons sit in the tab order while inert.
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row.getByRole('button', { name: 'Confirm delete' })).toBeVisible();
  await row.getByRole('button', { name: 'Keep' }).click();
  await expect(row.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
});

test('dish dialog: Save across a held PATCH keeps focus and stays open on rejection; Cancel closes when idle', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await expect(page.getByRole('heading', { level: 1, name: 'Menu manager' })).toBeVisible();
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  const row = page.getByTestId(`menu-row-${fx.menuItemId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const hold = holdRoute(page, (u) => u.pathname === `/api/menu/items/${fx.menuItemId}`);
  const save = dialog.getByRole('button', { name: 'Save changes' });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('button[type="submit"][aria-busy="true"]')).toBeFocused();
  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 'save-held-400' } });
  // Rejection: the dialog stays open, the typed draft is intact, and the
  // SAME node is focused again — the keyboard user never lost their place.
  await expect(dialog.getByText('save-held-400')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeFocused();
  await expect(dialog.getByLabel('Name *')).not.toHaveValue('');

  // Idle Cancel still dismisses (the guard only refuses in-flight) and the
  // opener-focus contract from session 168 rides the unmount effect.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
});

// ---------------------------------------------------------------------------
// Session 199 — Phase 25 #4 VERDICT for the MenuItemForm busy-window FIELD
// locks: KEEP native, measured not declared. A scratch probe on the old tree
// indicted exactly one thing: Enter-in-field (implicit submit, the dialog's
// own autoFocus target is the keyboard user's start) dropped mid-flight
// focus to <body> when the lock repaint landed — the session-168 signature,
// with the user stranded at body after a 400 release. The fix is a focus
// HAND-OFF to the submit rung (session-184's aria-disabled button holds
// focus across the window), NOT an unlock: converting the inputs would let
// the user type into fields whose contents the in-flight request (payload
// snapshotted at submit) will never carry, and success discards those edits
// — the aria form renders a lie the native freeze honestly refuses. These
// legs run RED against the stashed tree on the mid-flight focus + idle
// aria-absence asserts (the old tree focused BODY and shipped
// aria-busy="false" at idle). Held legs release 400s — nothing writes.
// ---------------------------------------------------------------------------

function patchCounter(page: Page, pathname: string): { n: number } {
  const box = { n: 0 };
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === pathname) box.n += 1;
  });
  return box;
}

test('dish dialog: Enter in a FIELD hands focus to the submit rung mid-window; the native field freeze is KEPT (held 400)', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await expect(page.getByRole('heading', { level: 1, name: 'Menu manager' })).toBeVisible();
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  const row = page.getByTestId(`menu-row-${fx.menuItemId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole('button', { name: 'Edit', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const submit = dialog.locator('button[type="submit"]');
  // Idle rung: NO aria attributes at all (the session-191 app-wide absent-
  // when-idle form — this footer used to ship aria-busy="false" clean).
  await expect(submit).not.toHaveAttribute('aria-disabled');
  await expect(submit).not.toHaveAttribute('aria-busy');

  const hold = holdRoute(page, (u) => u.pathname === `/api/menu/items/${fx.menuItemId}`);
  const patches = patchCounter(page, `/api/menu/items/${fx.menuItemId}`);

  // Implicit submission FROM the name field — the indicted path.
  await dialog.locator('#mi-name').focus();
  await page.keyboard.press('Enter');

  // MID-FLIGHT: focus rides the submit rung (old tree: activeElement was
  // BODY), and the fields stay NATIVELY disabled — the KEEP verdict as an
  // executable pin, so a future "finish the sweep" conversion trips here.
  await expect(submit).toHaveAttribute('aria-busy', 'true');
  await expect(submit).toBeFocused();
  await expect(dialog.locator('#mi-name')).toBeDisabled();
  await expect(dialog.locator('#mi-price')).toBeDisabled();
  await expect(dialog.locator('#mi-desc')).toBeDisabled();

  // A re-Enter mid-flight reaches the handler (keyboard legs never hit
  // Playwright's actionability gate, session-191 (a)) and the submit()
  // guard refuses — still exactly one request.
  await page.keyboard.press('Enter');
  expect(patches.n, 'the in-flight guard must refuse the second Enter').toBe(1);

  // The Tab trap shrinks to the aria-disabled BUTTON RUNGS mid-flight (the
  // locked fields are not tab stops; in edit mode the trio is Upload image
  // / Cancel / Save) — and the keyboard place never leaves the dialog:
  // forward Tab wraps to the first rung, Shift+Tab wraps back to the last.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Upload image' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(submit).toBeFocused();

  // Release the rejection: dialog stays open, error shown, the SAME submit
  // node still focused (old tree: stranded at body), fields re-enabled and
  // the draft byte-intact — ready for an honest retry or edit.
  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 's199-held-400' } });
  await expect(dialog.getByText('s199-held-400')).toBeVisible();
  await expect(submit).toBeFocused();
  await expect(submit).not.toHaveAttribute('aria-busy');
  await expect(dialog.locator('#mi-name')).toBeEnabled();
  await expect(dialog.locator('#mi-name')).toHaveValue('Nasi Goreng Spesial');

  // Idle Escape dismisses again (the busy Escape block was window-only),
  // and the opener contract rides the unmount effect.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(row.getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
});

test('dish dialog ID: the field-lock focus anchor is locale-free across the held PATCH', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
  await page
    .context()
    .addCookies([
      { name: 'locale', value: 'id', url: process.env.E2E_WEB_URL || 'http://localhost:3000' },
    ]);
  await page.goto('/dashboard/menu');
  // The switcher is the page's ONLY label-wrapped select (restaurant scope)
  // — locale-free structural anchor.
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  const row = page.getByTestId(`menu-row-${fx.menuItemId}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole('button', { name: 'Ubah', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  const submit = dialog.locator('button[type="submit"]');
  const hold = holdRoute(page, (u) => u.pathname === `/api/menu/items/${fx.menuItemId}`);
  await dialog.locator('#mi-name').focus();
  await page.keyboard.press('Enter');
  // Text anchoring is BANNED mid-flight (the label swaps to the localized
  // busy copy) — the aria anchor is what survives, EN or ID.
  await expect(submit).toHaveAttribute('aria-busy', 'true');
  await expect(submit).toBeFocused();
  await expect(dialog.locator('#mi-name')).toBeDisabled();
  hold.release(400, { error: { code: 'VALIDATION_FAILED', message: 's199-id-held-400' } });
  await expect(dialog.getByText('s199-id-held-400')).toBeVisible();
  await expect(submit).toBeFocused();
});

test('dish dialog: Enter in a field completes the save and hands focus back to the opener (live 200, throwaway dish)', async ({
  page,
  request,
}) => {
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const fx = await warungFixture(request);
  const created = await request.post(`${API}/restaurants/${fx.restaurantId}/menu`, {
    headers: bearer(ownerToken),
    data: { name: 'S199 Probe Dish', priceCents: 1200 },
  });
  expect(created.status(), await created.text()).toBe(201);
  const dishId = ((await created.json()) as { id: string }).id;
  try {
    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/menu' });
    const switcher = page.locator('label:has-text("Restaurant") select');
    await expect(switcher).toBeVisible({ timeout: 10_000 });
    await switcher.selectOption({ label: 'Warung Nusantara' });
    const row = page.getByTestId(`menu-row-${dishId}`);
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    // Type, then Enter IN THE FIELD — the success half of the indicted
    // path (no hold): the real PATCH lands, the dialog unmounts.
    await dialog.locator('#mi-name').fill('S199 Probe Dish v2');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    // Focus hands back to the OPENER (session-168 contract rides the
    // unmount effect) and the refetched row shows the committed name.
    await expect(row.getByRole('button', { name: 'Edit', exact: true })).toBeFocused();
    await expect(row).toContainText('S199 Probe Dish v2');
  } finally {
    const del = await request.delete(`${API}/menu/items/${dishId}`, {
      headers: bearer(ownerToken),
    });
    expect(del.status(), await del.text()).toBe(200);
  }
});
