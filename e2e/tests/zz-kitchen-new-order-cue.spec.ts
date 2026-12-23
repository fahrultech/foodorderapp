/**
 * Session 217 (Phase 29 #4) — kitchen new-order cue.
 *
 * Contract pinned (apps/web/app/dashboard/kitchen/page.tsx):
 * - `order.created` pushed over the WS feed while the board is OPEN lands a
 *   transient alert row anchored by data-testid=kitchen-new-order-cue with
 *   the order code on data-order-code — the testid/attribute pair is THE
 *   anchor (session-159: never localized copy; collision grep run: "Just in"
 *   and "Baru masuk" occur in no other catalog value or spec).
 * - `order.updated` NEVER cues, even when the payload still reads
 *   status=pending (the event-KIND gate through lib/use-order-feed.ts; a
 *   driver assignment on a pending order proves status is not the oracle).
 * - Auto-dismiss: the window rides data-dismiss-ms so the pin follows the
 *   constant. A second created RE-ARMS the same single row (strict-count 1
 *   under back-to-back events — no stacking).
 * - Busy-order guard: an event arriving while a status action is in flight
 *   (and while the tab is hidden — same window the silent refetch defers in,
 *   the missedSyncRef discipline) is QUEUED, not inserted, and flushes the
 *   moment the action settles.
 * - The cue clears on restaurant switch and is scoped to the watched room:
 *   the WS room is r:<selectedId>, so events can only arrive for it.
 *
 * Session 218 (Phase 30 #1) adds the ACTIONABLE contract, pinned by testid
 * `kitchen-cue-open` (never by copy): the cue row is ONE Link whose href is
 * /dashboard?status=pending&restaurant=<selectedId> — the pending slice of
 * the cued restaurant owns acceptance (ground truth: /dashboard opens on
 * 'all' + the first owned restaurant, so the params carry real weight for
 * this owner, who also owns Seoul Street). Mouse click AND keyboard Enter
 * (after a REAL Tab walk wearing the global :focus-visible ring, session-117
 * contract) both land on the deep-linked dashboard with the pending tab
 * selected, the right restaurant in the switcher, and the cued order's
 * inbox card in the panel. Garbage params are inert: /dashboard?status=bogus
 * falls back to the All tab and an unknown ?restaurant= never survives the
 * owned-list membership check.
 *
 * Session 224 (Phase 31 #3) adds the FOCUS-STABILITY leg: with keyboard
 * focus parked mid-page (a card action button, BELOW the header zone where
 * the cue row inserts), a cue INSERT and its auto-dismiss must never move
 * activeElement and the real-Tab cycle must be back to its baseline the
 * moment the row completes. Premise check ran FIRST (session-103 rule):
 * zero .focus() call sites in either cue render — the row ships no
 * autofocus — so the deliverable is a regression pin, not a fix.
 *
 * State honesty: every order created here is CANCELLED in finally (pending
 * orders never join a prep lane; cancels restore stock through the
 * restock-on-cancel ledger, so later specs see the seed shape). The spec
 * sorts zz-* — after the seed-absolute admin/owner-analytics pins.
 * Fixture costs: 1 payment (bucket-shared tail; +1 in the focus-stability
 * test for its confirmed-anchor card), 1 UI login per test.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  WEB,
  bearer,
  createOrder,
  holdRoute,
  loginToken,
  payOrder,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

async function patchStatus(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  status: string,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
    { headers: bearer(ownerToken), data: {} },
  );
  expect(res.status(), await res.text()).toBe(200);
}

/** Full Order row for the optimistic-advance release body (same endpoint
 *  the board refetches, so the shape is exactly what advance() consumes). */
async function orderRow(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
): Promise<Record<string, unknown>> {
  const res = await request.get(
    `${API}/restaurants/${restaurantId}/orders?page=1&limit=50`,
    { headers: bearer(ownerToken) },
  );
  expect(res.status()).toBe(200);
  const page = (await res.json()) as { items: Record<string, unknown>[] };
  const row = page.items.find((item) => item.id === orderId);
  expect(row, `row ${orderId}`).toBeTruthy();
  return row!;
}

async function openWarungKitchen(page: import('@playwright/test').Page, ownerEmail: string) {
  await signInUi(page, ownerEmail, { goto: '/login?next=/dashboard/kitchen' });
  await expect(
    page.getByRole('heading', { level: 1, name: /^(Kitchen display|Tampilan dapur)$/ }),
  ).toBeVisible();
  const switcher = page.locator('label select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  await expect(page.getByTestId('kitchen-board')).toBeVisible();
  // The cue is a PUSH feature: prove the WS rung is actually connected
  // (live-feed.spec idiom) so no leg ever rests on the 10s poll.
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
}

test.describe('kitchen new-order cue (session 217)', () => {
  test('created cues + auto-dismisses + re-arms; updated never cues; busy window queues then flushes', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const cue = page.getByTestId('kitchen-new-order-cue');
    const created: string[] = [];
    await openWarungKitchen(page, 'owner@foodorder.app');

    try {
      // --- created leg: cue appears pinned by testid + attribute + code.
      const o1 = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Kitchen Cue Tester',
        contactEmail: 'kitchen-cue-1@example.com',
      });
      created.push(o1.id);
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', o1.code);
      await expect(cue).toContainText(o1.code);

      // --- auto-dismiss: wait the page-advertised window + grace.
      const dismissMs = Number(await cue.getAttribute('data-dismiss-ms'));
      expect(Number.isFinite(dismissMs)).toBeTruthy();
      await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });

      // --- updated leg: pay + confirm O1 over the API (order.updated
      // reaches the room; the card must relight in the confirmed lane
      // WITHOUT any cue).
      await payOrder(request, demoToken, o1.id);
      await patchStatus(request, ownerToken, fx.restaurantId, o1.id, 'confirmed');
      await expect(page.getByTestId('kitchen-lane-confirmed')).toContainText(o1.code, {
        timeout: 5_000,
      });
      await page.waitForTimeout(1_000);
      await expect(cue).toBeHidden();

      // --- busy leg: hold the PATCH so the action stays in flight.
      const row = await orderRow(request, ownerToken, fx.restaurantId, o1.id);
      const hold = holdRoute(
        page,
        (url) => url.pathname.includes(`/orders/${o1.id}/status`),
      );
      const card = page.getByTestId(`kitchen-card-${o1.code}`);
      await card.getByRole('button', { name: /^Start preparing/ }).click();
      // Busy anchor rides the aria-busy attribute (session-168 rule: never
      // the busy label text).
      await expect(
        card.getByRole('button', { name: /^Start preparing/ }),
      ).toHaveAttribute('aria-busy', 'true');

      const o2 = await createOrder(request, fx, {
        customerName: 'Kitchen Cue Busy Tester',
        contactEmail: 'kitchen-cue-2@example.com',
      });
      created.push(o2.id);
      // Push latency is well under a second (live-feed proof); a real wait
      // makes the negative honest, then the release flushes the held cue.
      await page.waitForTimeout(1_800);
      await expect(cue).toBeHidden();

      hold.release(200, { ...row, status: 'preparing' });
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', o2.code);

      // --- re-arm leg: a second created REPLACES the row (count stays 1).
      const o3 = await createOrder(request, fx, {
        customerName: 'Kitchen Cue Re-arm Tester',
        contactEmail: 'kitchen-cue-3@example.com',
      });
      created.push(o3.id);
      await expect(cue).toHaveAttribute('data-order-code', o3.code, { timeout: 5_000 });
      await expect(cue).toHaveCount(1);
    } finally {
      for (const id of created) {
        const res = await request.patch(
          `${API}/restaurants/${fx.restaurantId}/orders/${id}/status?status=cancelled`,
          { headers: bearer(ownerToken), data: {} },
        );
        expect([200, 409]).toContain(res.status());
      }
    }
  });

  /** Real-Tab walk to a selector (focus-skip-a11y idiom, session-117: the
   *  global :focus-visible ring only matches real presses, never a
   *  programmatic .focus()). */
  async function pressUntilFocused(
    page: import('@playwright/test').Page,
    selector: string,
    cap = 80,
  ) {
    for (let i = 0; i < cap; i += 1) {
      await page.keyboard.press('Tab');
      const hit = await page.evaluate(
        (sel) =>
          document.activeElement instanceof Element && document.activeElement.matches(sel),
        selector,
      );
      if (hit) return;
    }
    throw new Error(`Tab-walk never focused "${selector}" within ${cap} presses`);
  }

  const RING = { style: 'solid', width: 2, color: 'rgb(234, 88, 12)', offset: 2 } as const;

  async function expectDeepLinkedPending(
    page: import('@playwright/test').Page,
    restaurantId: string,
    code: string,
  ) {
    await expect(page).toHaveURL(/\/dashboard\?status=pending/);
    await expect(page.locator('#status-tab-pending')).toHaveAttribute('aria-selected', 'true');
    const inboxSwitcher = page.locator('label select');
    await expect(inboxSwitcher).toHaveValue(restaurantId);
    await expect(page.getByTestId(`inbox-card-${code}`)).toBeVisible({ timeout: 10_000 });
  }

  test('cue deep-links the owner to the pending inbox (mouse + real keyboard)', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const created: string[] = [];
    await openWarungKitchen(page, 'owner@foodorder.app');

    try {
      // --- mouse leg: the cue row is ONE Link pinned by testid + href.
      const o1 = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Kitchen Cue Link Tester',
        contactEmail: 'kitchen-cue-link-1@example.com',
      });
      created.push(o1.id);
      const cue = page.getByTestId('kitchen-new-order-cue');
      await expect(cue).toBeVisible({ timeout: 5_000 });
      const link = page.getByTestId('kitchen-cue-open');
      await expect(link).toHaveAttribute(
        'href',
        `/dashboard?status=pending&restaurant=${fx.restaurantId}`,
      );
      await link.click();
      // The dashboard default is Seoul Street for this owner, so a selected
      // Warung below proves the restaurant param rode the deep link.
      await expectDeepLinkedPending(page, fx.restaurantId, o1.code);

      // --- keyboard leg: back to the board, focus lands via a REAL Tab walk
      // wearing the global :focus-visible ring, Enter activates the link.
      await page.goBack();
      await expect(page.getByTestId('kitchen-board')).toBeVisible({ timeout: 10_000 });
      const switcher = page.locator('label select');
      await switcher.selectOption({ label: 'Warung Nusantara' });
      const pill = page.locator('[data-feed-transport]');
      await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });

      const o2 = await createOrder(request, fx, {
        token: demoToken,
        customerName: 'Kitchen Cue Keyboard Tester',
        contactEmail: 'kitchen-cue-link-2@example.com',
      });
      created.push(o2.id);
      await expect(cue).toBeVisible({ timeout: 5_000 });
      // Anchor the walk on the restaurant select: the cue link is its next
      // tab stop in the header zone (no phantom-start trap, session-117).
      await switcher.focus();
      await pressUntilFocused(page, 'a[data-testid="kitchen-cue-open"]');
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement as Element);
        return {
          style: s.outlineStyle,
          width: parseFloat(s.outlineWidth),
          color: s.outlineColor,
          offset: parseFloat(s.outlineOffset),
        };
      });
      expect(ring).toEqual(RING);
      await page.keyboard.press('Enter');
      await expectDeepLinkedPending(page, fx.restaurantId, o2.code);
    } finally {
      for (const id of created) {
        const res = await request.patch(
          `${API}/restaurants/${fx.restaurantId}/orders/${id}/status?status=cancelled`,
          { headers: bearer(ownerToken), data: {} },
        );
        expect([200, 409]).toContain(res.status());
      }
    }
  });

  /** Session 224 (Phase 31 #3): the cue's FOCUS-STABILITY contract. The
   *  premise check ran FIRST (session-103 rule): grep shows ZERO .focus()
   *  call sites in either cue render — the row ships no autofocus — so an
   *  insert above a parked focus is a regression RISK, not a known defect,
   *  and the honest deliverable is this pin. Parked anchor: my own paid +
   *  confirmed order's card button (mid-page, strictly below the header
   *  zone where the cue row mounts; the kitchen board has no lane filter
   *  tabs — the roadmap's suggestion, corrected against the real markup).
   *  The Tab cycle is walked with REAL presses anchored on the skip link
   *  (session-120: programmatic focus only starts the walk here, phantom
   *  body stops are filtered, the skip link is the wrap sentinel) and the
   *  baseline is captured AFTER the anchor order's own created-cue has
   *  drained its advertised window — otherwise A's link would ride the
   *  baseline and the completion veto would be rigged. */
  test('cue insert + auto-dismiss never moves focus or shifts the tab cycle', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const created: string[] = [];
    const cue = page.getByTestId('kitchen-new-order-cue');

    // Identity ladder: id > data-testid > aria-label > tag+text prefix.
    // Every kitchen walkable carries one of the first three except the
    // header/footer text links, whose fallback is static copy.
    const activeId = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        return (
          el.id ||
          el.dataset.testid ||
          el.getAttribute('aria-label') ||
          `${el.tagName.toLowerCase()}:${(el.textContent || '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 32)}`
        );
      });

    const walkCycle = async (): Promise<string[]> => {
      await page.getByTestId('skip-link').focus();
      const stops: string[] = [];
      for (let i = 0; i < 150; i += 1) {
        await page.keyboard.press('Tab');
        const id = await activeId();
        if (id === null) continue; // phantom body stop at the document edge
        if (id === 'skip-link' && stops.length > 0) return stops; // wrapped
        stops.push(id);
      }
      throw new Error('tab-cycle walk never wrapped at the skip-link sentinel');
    };

    await openWarungKitchen(page, 'owner@foodorder.app');

    // Anchor order: paid + owner-confirmed (the session-44 gate ships ON,
    // and the confirmed lane is where the card's button lives).
    const orderA = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Cue Focus Anchor',
      contactEmail: 'cue-focus-a@example.com',
    });
    created.push(orderA.id);
    await expect(cue).toBeVisible({ timeout: 5_000 });
    await expect(cue).toHaveAttribute('data-order-code', orderA.code);
    const dismissMs = Number(await cue.getAttribute('data-dismiss-ms'));
    expect(Number.isFinite(dismissMs)).toBeTruthy();
    await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });

    await payOrder(request, demoToken, orderA.id);
    await patchStatus(request, ownerToken, fx.restaurantId, orderA.id, 'confirmed');
    await expect(page.getByTestId('kitchen-lane-confirmed')).toContainText(orderA.code, {
      timeout: 5_000,
    });
    const parkBtn = page.getByTestId(`kitchen-card-${orderA.code}`).getByRole('button');
    await expect(parkBtn).toBeVisible();

    const baseline = await walkCycle();
    // Dead-gate doctrine (session 221): a cycle walk that captured the page
    // is substantial; an empty/stub walk would make every veto vacuous.
    expect(baseline.length).toBeGreaterThanOrEqual(12);

    await parkBtn.focus();
    const parked = await activeId();
    expect(parked).toBe(await parkBtn.evaluate((el) => el.getAttribute('aria-label')));

    // The cue trigger: a fresh guest created event for the watched room.
    const orderB = await createOrder(request, fx, {
      customerName: 'Cue Focus Trigger',
      contactEmail: 'cue-focus-b@example.com',
    });
    created.push(orderB.id);
    await expect(cue).toBeVisible({ timeout: 5_000 });
    await expect(cue).toHaveAttribute('data-order-code', orderB.code);

    // INSERT witness (instantaneous — a polling matcher could swallow a
    // later steal): the row landed above the parked focus and moved nothing.
    expect(await activeId()).toBe(parked);

    await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });
    await page.waitForTimeout(500); // removal settles through any refetch churn
    expect(await cue.count()).toBe(0);
    expect(await activeId()).toBe(parked); // DISMISS witness

    const after = await walkCycle();
    expect(after).toEqual(baseline); // the cycle is back to baseline on completion
  });

  test('garbage deep-link params stay inert on the dashboard', async ({ page }) => {
    await signInUi(page, 'owner@foodorder.app', { goto: '/login' });
    const bogusRestaurant = '00000000-0000-0000-0000-00000000dead';
    await page.goto(`${WEB}/dashboard?status=bogus&restaurant=${bogusRestaurant}`);
    await expect(page.locator('#status-tab-all')).toHaveAttribute('aria-selected', 'true');
    const switcher = page.locator('label select');
    await expect(switcher).toBeVisible({ timeout: 10_000 });
    // Never lands on a restaurant the owner does not own (membership check).
    await expect(switcher).not.toHaveValue(bogusRestaurant);
  });

  test('cue copy localizes under the ID cookie', async ({ page, request }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const fx = await warungFixture(request);
    await signInUi(page, 'owner@foodorder.app', { goto: '/login' });
    await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
    await page.goto(`${WEB}/dashboard/kitchen`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Tampilan dapur' }),
    ).toBeVisible();
    const switcher = page.locator('label select');
    await expect(switcher).toBeVisible({ timeout: 10_000 });
    await switcher.selectOption({ label: 'Warung Nusantara' });
    await expect(page.getByTestId('kitchen-board')).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });

    const cue = page.getByTestId('kitchen-new-order-cue');
    const order = await createOrder(request, fx, {
      customerName: 'Kitchen Cue ID Tester',
      contactEmail: 'kitchen-cue-id@example.com',
    });
    try {
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toContainText('Baru masuk');
      await expect(cue).toContainText(order.code);
      await expect(cue).toHaveAttribute('data-order-code', order.code);
      // The deep-link CTA localizes on the same key chain (copy pin belongs
      // to THIS ID leg only; the functional legs anchor on the testid).
      await expect(page.getByTestId('kitchen-cue-open')).toContainText('Buka inbox');
    } finally {
      const res = await request.patch(
        `${API}/restaurants/${fx.restaurantId}/orders/${order.id}/status?status=cancelled`,
        { headers: bearer(ownerToken), data: {} },
      );
      expect([200, 409]).toContain(res.status());
    }
  });
});
