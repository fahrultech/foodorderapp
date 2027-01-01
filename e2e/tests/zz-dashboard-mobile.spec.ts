/**
 * Session 264 (Phase 40 #3) — owner inbox + kitchen board 360x800 audit
 * pass #4. Session 257 wrapped PortalTabs and moved the kitchen cue, and
 * sessions 261/262/263 swept the customer surfaces, the header chrome and
 * the Leaflet zoom pair — but the OWNER surfaces' handles were never
 * floor-MEASURED at 360. The live BEFORE audit (scratch/dashboard-audit-
 * 264-before.log) found on /dashboard: gate CTAs 40h, the feed pill 28h,
 * Refresh 38h, the restaurant switcher 37h, the seven status tabs 34h,
 * the inbox card action buttons 28-30h, the Details link 28h, pagination
 * 34h (and a 54h wrap anomaly) — 56 sub-44 rows total. The kitchen board
 * itself already met the floor (session 257 shipped min-h-11/12 there);
 * its per-ticket CTA was only ever pinned for the FIRST card + the footer.
 *
 * Every /dashboard fix rides the ALREADY-compiled token set — `inline-flex
 * min-h-11 items-center` and the kitchen/history verbatim strings (all 37
 * tokens pre-exist in HEAD per the codepoint/token check) — so the CSS
 * chunk is byte-identical between the A/B arms. Zero new message keys,
 * zero compact-only DOM, zero JS behavior change.
 *
 * Suite-state contract (session 261/180): the suite grows the owner lists,
 * so NO seed code is pinned at a page-1 position — the card handles are
 * derived from the same API reads the page itself uses (mine[0] + the
 * pending page, exactly the page's restaurant-default rule), with a
 * bounded fallback to the 'all' tab's first row. Everything here is
 * READ-ONLY: the composer is opened and ESCAPED, no button is ever clicked.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { API, bearer, loginToken, signInUi } from '../helpers/fixtures';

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

/** The five PortalTabs pills, scoped to the page's own <nav> (the header
 *  sits OUTSIDE <main>; the tab strip's buttons are role=tab, not links). */
async function expectPortalTabPills(page: Page) {
  const pills = page.locator('main nav[aria-label] a[href^="/dashboard"]');
  await expect(pills).toHaveCount(5);
  for (let i = 0; i < 5; i += 1) await expectTapTarget(pills.nth(i));
}

test.describe('owner inbox + kitchen lanes at 360x800', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('dashboard: gate, chrome matrix, tabs, derived card handles, composer and pagination meet 44px', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);

    // GATE (signed out): the sign-in CTA rides the kitchen 517 verbatim idiom.
    await page.goto('/dashboard');
    const gateCta = page.locator('main a[href="/login?next=/dashboard"]');
    await expect(gateCta).toBeVisible({ timeout: 15_000 });
    await expectTapTarget(gateCta);
    await expectNoHorizontalScroll(page);

    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
    await expect(
      page.getByRole('heading', { level: 1, name: /^(Restaurant dashboard|Dasbor restoran)$/ }),
    ).toBeVisible();
    await expect(page.locator('#status-tab-all')).toBeVisible({ timeout: 15_000 });

    // PortalTabs pills (the shared component, measured on this surface —
    // BOTH axes, the session-261 `All` lesson: area floor, not just height).
    await expectPortalTabPills(page);

    // Chrome matrix: pill, Refresh, restaurant switcher.
    await expectTapTarget(page.locator('main [data-feed-transport]'));
    await expectTapTarget(page.getByRole('button', { name: /Refresh|Muat ulang/ }));
    await expectTapTarget(page.locator('label select'));

    // The seven APG status tabs by id (ids exist since session 78).
    for (const s of ['all', 'pending', 'confirmed', 'preparing', 'delivering', 'completed', 'cancelled']) {
      await expectTapTarget(page.locator(`#status-tab-${s}`));
    }
    await expectNoHorizontalScroll(page);

    // DERIVED card (session-261 contract): the page opens on its own
    // mine[0] restaurant — reproduce that exact derivation through the same
    // API reads, prefer a PENDING row (full action set + the composer),
    // fall back to the 'all' tab's first row if the suite evicted pendings.
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const mine = await (
      await request.get(`${API}/restaurants/mine`, { headers: bearer(ownerToken) })
    ).json();
    const rid = (mine as Array<{ id: string }>)[0].id;
    const pending = await request.get(
      `${API}/restaurants/${rid}/orders?status=pending&limit=10`,
      { headers: bearer(ownerToken) },
    );
    expect(pending.status(), await pending.text()).toBe(200);
    const pitems = (await pending.json()).items as Array<{ code: string }>;
    let card: Locator;
    if (pitems.length > 0) {
      await page.locator('#status-tab-pending').click();
      card = page.getByTestId(`inbox-card-${pitems[0].code}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
    } else {
      const all = await request.get(
        `${API}/restaurants/${rid}/orders?limit=10`,
        { headers: bearer(ownerToken) },
      );
      const aitems = (await all.json()).items as Array<{ code: string }>;
      expect(aitems.length, 'dashboard needs at least one inbox card').toBeGreaterThan(0);
      card = page.getByTestId(`inbox-card-${aitems[0].code}`);
      await expect(card).toBeVisible({ timeout: 15_000 });
    }

    // EVERY handle inside the derived card: action buttons (primary +
    // danger) and the Details link all ride the history 481/488 idioms.
    const handles = card.locator('button, a[href]');
    const n = await handles.count();
    expect(n, 'card exposes its action handles').toBeGreaterThanOrEqual(2);
    for (let i = 0; i < n; i += 1) await expectTapTarget(handles.nth(i));

    // Cancel composer (shared with history, widened in session 261): open,
    // pin, ESCAPE — the same-handle-still-there read-only proof.
    const cancel = card.getByRole('button', { name: /^(Cancel|Batalkan)$/ });
    if ((await cancel.count()) > 0) {
      await cancel.click();
      const dialog = page.getByTestId('cancel-reason-dialog');
      await expect(dialog).toBeVisible();
      await expectTapTarget(page.locator('#cancel-reason-code'));
      await expectTapTarget(page.getByTestId('cancel-reason-dismiss'));
      await expectTapTarget(page.getByTestId('cancel-reason-confirm'));
      await expectNoHorizontalScroll(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(card.getByRole('button', { name: /^(Cancel|Batalkan)$/ })).toBeVisible();
    } else {
      // Fallback leg only: pending cards always carry Cancel, so this
      // branch means the suite drained pendings — composer internals stay
      // pinned by zz-orders-mobile (session 261) on the history surface.
      expect(pitems.length, 'pending leg guarantees the composer').toBe(0);
    }

    // Pagination: the widened pair (native `disabled` at page bounds is
    // validity-driven BY DESIGN — session-184 — the BOX is still pinned).
    await expectTapTarget(page.getByRole('button', { name: /^← (Prev|Sebelumnya)$/ }));
    await expectTapTarget(page.getByRole('button', { name: /^(Next|Lanjut) →$/ }));
    await expectNoHorizontalScroll(page);
  });

  test('kitchen lanes: PortalTabs and EVERY ticket CTA meet 44px', async ({ page }) => {
    test.setTimeout(120_000);
    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/kitchen' });
    await expect(
      page.getByRole('heading', { level: 1, name: /^(Kitchen display|Tampilan dapur)$/ }),
    ).toBeVisible();
    await expect(page.getByTestId('kitchen-board')).toBeVisible({ timeout: 15_000 });

    // Warung carries the seeded active board (the same fixture
    // zz-kitchen-mobile-parity relies on mid-suite).
    await page.locator('label select').selectOption({ label: 'Warung Nusantara' });
    await expect(page.getByTestId('kitchen-board')).toBeVisible();

    // PortalTabs on the kitchen surface (shared component, second host).
    await expectPortalTabPills(page);

    // Every VISIBLE lane card's CTA (session 257 only ever pinned the
    // first actionable one + the footer mirror; the roadmap named the
    // lanes' own buttons). Cards are `article[data-testid=kitchen-card-CODE]`.
    const cards = page.locator('article[data-testid^="kitchen-card-"]');
    const count = await cards.count();
    expect(count, 'Warung board exposes tickets').toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const buttons = cards.nth(i).locator('button');
      const bn = await buttons.count();
      for (let j = 0; j < bn; j += 1) await expectTapTarget(buttons.nth(j));
    }

    // The compact footer mirror exists while open jobs do (session 257) —
    // its single CTA rides the same floor.
    const footer = page.getByTestId('mobile-kitchen-footer');
    await expect(footer).toBeVisible();
    await expectTapTarget(footer.getByRole('button'));
    await expectNoHorizontalScroll(page);
  });
});
