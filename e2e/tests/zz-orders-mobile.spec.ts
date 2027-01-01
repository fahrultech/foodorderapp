/**
 * Session 261 (Phase 39 #5) — mobile parity pass #3: order HISTORY
 * (`/orders/my`) and RECEIPT (`/orders/[id]`) at 360x800.
 *
 * Session 83 covered cart/checkout, 256/257/258 the driver boards and the
 * detail surface; these two customer surfaces never had viewport coverage.
 * The live 360x800 audit (full table in the DEVLOG entry) found ZERO
 * horizontal-scroll defects (the tab strip and cards already wrap) but a
 * full family of sub-44px handles: the gate/empty-state CTAs (40), the
 * status tabs (34), the date-range chips (24), the card Details/Cancel
 * links (28-30), pagination (34), the cancel composer (select 37, buttons
 * 40-42), the pay CTA (40), the rating stars (the label boxes were the
 * glyph width), the rate submit (36), the proof-gate input/Unlock (36-38),
 * the claim CTA (36) and the order-again pill/block (30/40). Every fix
 * rides the session-256/258 idiom — `inline-flex min-h-11 items-center`
 * from the ALREADY-compiled token set (zero new Tailwind utilities), no
 * new message keys, no compact-only DOM: the audit verdict is that NO
 * sticky footer earns its bytes here (the receipt's money CTA already sits
 * inside the first viewport under the header card; history has no single
 * page-level action to mirror — session-83's matchMedia rule keeps the DOM
 * honest). Session 262 (Phase 40 #1) closed the header half of that carry-
 * over; session 263 (Phase 40 #2) closed the Leaflet zoom pair — both are
 * pinned below.
 *
 * Suite-state contract (the session-180 lesson, burned first-run): earlier
 * specs legitimately grow demo's history and Warung's owner list, so NO
 * seed code is pinned at a page-1 position. Card handles are DERIVED from
 * the rendered panel (first actionable card), the paid receipt is opened
 * by API-resolved uuid, and the unrated FO-SEED4 lookup walks the owner's
 * completed pages instead of assuming page 1.
 *
 * Session 262 (Phase 40 #1) extended this file with the SHARED HEADER pass:
 * the root-layout chrome (brand, nav links, Sign in/Register/Cart/Sign out,
 * theme + locale + bell boxes) was every handle sub-44 at 360x800 — the new
 * guest/signed-in leg pins the whole row 44x44 on BOTH axes, and the desktop
 * describe now guards the chrome against future compact furniture too.
 *
 * Everything here is READ-ONLY: the cancel composer is opened and ESCAPED
 * (never confirmed), FO-SEED4 is never rated, the pay CTA is never
 * clicked. Fixture cost: 3 API logins + 4 UI logins, 0 orders created,
 * 0 payments.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { API, bearer, loginToken, signInUi } from '../helpers/fixtures';

const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000404';

async function expectNoHorizontalScroll(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      { message: 'document must not scroll horizontally at 360px' },
    )
    .toBeLessThanOrEqual(1);
}

async function expectTapTarget(locator: Locator, min = 44) {
  const box = await locator.boundingBox();
  expect(box, 'control must have a bounding box').not.toBeNull();
  expect(box!.width, `tap target width ${box!.width} < ${min}`).toBeGreaterThanOrEqual(min);
  expect(box!.height, `tap target height ${box!.height} < ${min}`).toBeGreaterThanOrEqual(min);
}

/** The seeded COMPLETED, unrated, UNOWNED guest order FO-SEED4 (Warung) —
 *  the claim-card + rating-form fixture. Owner list reads are page-1
 *  limited and the suite grows them, so walk the completed pages instead
 *  of trusting any seed row's position (session-180 contract). */
async function seed4Receipt(request: APIRequestContext): Promise<string> {
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const wl = await (await request.get(`${API}/restaurants?search=Warung`)).json();
  const warung = wl.items.find((r: { name: string }) => r.name === 'Warung Nusantara');
  expect(warung, 'seed fixture: Warung Nusantara').toBeTruthy();
  for (let page = 1; page <= 4; page++) {
    const res = await request.get(
      `${API}/restaurants/${warung.id}/orders?status=completed&limit=50&page=${page}`,
      { headers: bearer(ownerToken) },
    );
    expect(res.status(), await res.text()).toBe(200);
    const found = ((await res.json()).items as Array<{ code: string; id: string }>).find(
      (o) => o.code === 'FO-SEED4',
    );
    if (found) return found.id;
  }
  throw new Error('seed fixture: completed FO-SEED4 not on the first four owner pages');
}

test.describe('order history + receipt at 360x800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('history: gate CTA, tabs, chips, card handles, composer and pagination are thumb-sized', async ({
    page,
    request,
  }) => {
    // Signed-out gate card first (the header duplicates 'Sign in' — the
    // gate CTA is pinned by href, the session-256 idiom).
    await page.goto('/orders/my');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sign in to see your orders' }),
    ).toBeVisible({ timeout: 15_000 });
    await expectNoHorizontalScroll(page);
    await expectTapTarget(page.locator('a[href="/login?next=/orders/my"]'));

    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });

    // The card handles ride the PENDING tab and are DERIVED from the panel
    // (the newest pending is page 1 of the filtered view no matter how many
    // orders earlier specs left behind; the fresh seed answers with
    // FO-SEED1). The API read names the expected code so the pin is not
    // just "some card exists".
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const pending = await request.get(`${API}/orders/my?status=pending&limit=10`, {
      headers: bearer(demoToken),
    });
    expect(pending.status()).toBe(200);
    const firstPending = (await pending.json()).items[0] as { code: string; id: string };
    expect(firstPending, 'demo history keeps at least one pending order (paid-but-unconfirmed fixtures)').toBeTruthy();

    await page.goto('/orders/my');
    await expect(page.getByRole('tab', { selected: true })).toHaveAttribute('id', 'orders-tab-all');
    await expectNoHorizontalScroll(page);

    // Header furniture + the whole filter chrome (present in every state).
    await expectTapTarget(page.getByRole('button', { name: '↻ Refresh' }));
    for (const tab of [
      'all',
      'pending',
      'confirmed',
      'preparing',
      'delivering',
      'completed',
      'cancelled',
    ]) {
      await expectTapTarget(page.locator(`#orders-tab-${tab}`));
    }
    for (const key of ['all', '7d', '30d', '90d']) {
      await expectTapTarget(page.getByTestId(`hist-range-${key}`));
    }
    await expectTapTarget(page.getByRole('button', { name: '← Prev' }));
    await expectTapTarget(page.getByRole('button', { name: 'Next →' }));

    // Pending tab -> the derived card's Cancel + Details handles.
    await page.locator('#orders-tab-pending').click();
    const card = page.getByTestId(`order-card-${firstPending.code}`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.getByTestId(`hist-cancel-${firstPending.code}`));
    await expectTapTarget(card.getByRole('link', { name: 'Details' }));
    await expectNoHorizontalScroll(page);

    // Cancel composer (shared with the dashboard): every control 44, then
    // ESCAPE — the read-only contract, the order must stay pending.
    await page.getByTestId(`hist-cancel-${firstPending.code}`).click();
    const dialog = page.getByTestId('cancel-reason-dialog');
    await expect(dialog).toBeVisible();
    await expectTapTarget(page.locator('#cancel-reason-code'));
    await expectTapTarget(page.getByTestId('cancel-reason-dismiss'));
    await expectTapTarget(page.getByTestId('cancel-reason-confirm'));
    await expectNoHorizontalScroll(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId(`hist-cancel-${firstPending.code}`)).toBeVisible();

    // Completed tab -> the order-again pill (derive the same way).
    const completed = await request.get(`${API}/orders/my?status=completed&limit=10`, {
      headers: bearer(demoToken),
    });
    const firstCompleted = (await completed.json()).items[0] as { code: string };
    await page.locator('#orders-tab-completed').click();
    await expect(page.getByTestId(`order-card-${firstCompleted.code}`)).toBeVisible({
      timeout: 15_000,
    });
    await expectTapTarget(page.getByTestId(`order-again-${firstCompleted.code}`));

    // The widened chips still filter for real (geometry changed, the
    // aria-pressed contract did not).
    await page.getByTestId('hist-range-7d').click();
    await expect(page.getByTestId('hist-range-7d')).toHaveAttribute('aria-pressed', 'true');
    await expectNoHorizontalScroll(page);
    await page.getByTestId('hist-range-all').click();
    await expect(page.getByTestId('hist-range-all')).toHaveAttribute('aria-pressed', 'true');
  });

  test('receipts: claim CTA, pay button, rating stars, order-again and the proof form meet 44px', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const seed4 = await seed4Receipt(request);

    // GUEST + proof on the completed, unrated, unowned seed receipt: the
    // claim card renders (Phase 24 #1) and its CTA is thumb-sized.
    await page.goto(`/orders/${seed4}?email=sinta.dewi@example.com`);
    await expect(page.getByTestId('receipt-claim')).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.getByTestId('receipt-claim-cta'));
    // The Leaflet zoom pair inside the shared route card (session 263,
    // Phase 40 #2): the survivor the 258/261/262 audits named at 30x30 now
    // rides the same floor — ONE globals rule beats BOTH of Leaflet's
    // shapes on specificity; the DOM is unchanged, so the focus-skip-a11y
    // walk tail and the ring offsets stay exactly as pinned.
    await expect(
      page.locator('[data-testid="route-map"] .leaflet-container'),
    ).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.locator('.leaflet-control-zoom-in'));
    await expectTapTarget(page.locator('.leaflet-control-zoom-out'));
    await expectNoHorizontalScroll(page);

    // Signed-in viewer of the SAME receipt: the rating FORM renders (lazy
    // island; the star LABELS are the tap targets — the sr-only radios
    // stay 1px by design). Measured only, never rated.
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto(`/orders/${seed4}?email=sinta.dewi@example.com`);
    const stars = page.locator('fieldset label');
    await expect(stars).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expectTapTarget(stars.nth(i));
    await expectTapTarget(page.getByTestId('rate-submit'));
    await expect(page.getByTestId('order-again-FO-SEED4')).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.getByTestId('order-again-FO-SEED4'));
    await expectNoHorizontalScroll(page);

    // The demo-owned PENDING receipt: the pay CTA is the surface's money
    // action (uuid from the API — never clicked; FO-SEED1 stays unpaid).
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const pending = await request.get(`${API}/orders/my?status=pending&limit=10`, {
      headers: bearer(demoToken),
    });
    expect(pending.status()).toBe(200);
    const seed1 = ((await pending.json()).items as Array<{ code: string; id: string; contactEmail?: string }>).find(
      (o) => o.code === 'FO-SEED1',
    );
    expect(seed1, 'FO-SEED1 stays pending + demo-owned through the suite').toBeTruthy();
    await page.goto(`/orders/${seed1!.id}?email=${encodeURIComponent(seed1!.contactEmail ?? 'demo@foodorder.app')}`);
    await expect(page.getByTestId('payment-panel')).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.getByTestId('pay-button'));
    await expectTapTarget(page.getByRole('link', { name: '← Order more food' }));
    await expectNoHorizontalScroll(page);

    // Bare-uuid read of an UNKNOWN order: the not-found card carries the
    // proof-gate form (input + Unlock) — both widened this pass.
    await page.goto(`/orders/${UNKNOWN_UUID}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Order not found' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('#order-verify-email')).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(page.locator('#order-verify-email'));
    await expectTapTarget(page.getByRole('button', { name: 'Unlock' }));
    await expectNoHorizontalScroll(page);
  });

  test('shared header chrome is thumb-sized at 360x800 (guest AND signed-in)', async ({ page }) => {
    // Session 262 (Phase 40 #1): the root-layout thumb-zone pass the earlier
    // audits deferred by NAME. Guest leg first, then the demo signed-in row —
    // every interactive handle in <header> gets the 44x44 box check (the
    // session-261 contract: BOTH axes; `Map` was 44x27 until the px-3 leg).
    const header = page.locator('header');
    await page.goto('/');
    // Auth status resolves asynchronously; wait for the guest arm to paint
    // (the loading skeleton is aria-hidden furniture, not a handle).
    await expect(header.locator('a[href="/login"]')).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(header.getByRole('link', { name: 'FoodOrder' }));
    await expectTapTarget(header.getByRole('link', { name: 'Restaurants' }));
    await expectTapTarget(header.getByRole('link', { name: 'Map' }));
    await expectTapTarget(header.locator('a[href="/login"]'));
    await expectTapTarget(header.locator('a[href="/register"]'));
    await expectTapTarget(header.locator('a[href="/cart"]'));
    await expectTapTarget(page.getByTestId('theme-toggle'));
    await expectTapTarget(page.getByTestId('locale-switch-en'));
    await expectTapTarget(page.getByTestId('locale-switch-id'));
    await expectNoHorizontalScroll(page);

    // Signed-in row: the role links plus Sign out / bell / cart. The
    // Addresses/Account links are display:none below lg — not phone handles.
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto('/');
    await expect(header.locator('a[href="/orders/my"]')).toBeVisible({ timeout: 15_000 });
    for (const href of ['/', '/map', '/favorites', '/orders/my', '/cart']) {
      await expectTapTarget(header.locator(`a[href="${href}"]`).first());
    }
    await expectTapTarget(header.getByRole('button', { name: 'Sign out' }));
    await expectTapTarget(page.getByTestId('theme-toggle'));
    await expectTapTarget(page.getByTestId('locale-switch-en'));
    await expectTapTarget(page.getByTestId('locale-switch-id'));
    // The bell is disabled-by-validity on this server (push not configured)
    // and the current-locale button likewise — boxes are still pinned 44x44
    // so the row cannot jump when a probe answers (session-192 shape).
    await expectTapTarget(page.getByTestId('push-bell'));
    await expectNoHorizontalScroll(page);
  });
});

test.describe('desktop keeps the same handles — and NO compact furniture', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('history renders the identical control set with no mobile-* nodes', async ({ page }) => {
    // The pass widened classes unconditionally (no matchMedia split was
    // earned), so the desktop DOM must carry NO compact-only furniture —
    // the session-83 rule, guarded here against a future footer creeping
    // onto these two routes. Card handles are derived, never page-1-pinned
    // (suite-state contract).
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto('/orders/my');
    await expect(page.locator('[data-testid^="order-card-"]').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator('#orders-tab-completed')).toBeVisible();
    await expect(page.locator('[data-testid^="hist-cancel-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="mobile-"]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });

  test('the shared header ships no compact furniture (session 262 extension)', async ({ page }) => {
    // The header pass widened its handles UNCONDITIONALLY (root-layout
    // uniform class — no matchMedia split was earned, same verdict as the
    // session-261 surfaces), so the signed-in header row must add ZERO
    // mobile-* nodes on desktop. A future sticky header mirror creeps red
    // here first (the session-83 rule extended to the chrome itself).
    await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
    await page.goto('/');
    const header = page.locator('header');
    await expect(header.getByRole('button', { name: 'Sign out' })).toBeVisible({
      timeout: 15_000,
    });
    // The responsive chrome is still honest: Addresses shows at lg and
    // Account at xl (1280 is exactly the xl edge).
    await expect(header.locator('a[href="/addresses"]')).toBeVisible();
    await expect(header.locator('a[href="/account"]')).toBeVisible();
    await expect(page.locator('[data-testid^="mobile-"]')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
});
