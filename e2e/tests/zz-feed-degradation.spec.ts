import { expect, test, type APIRequestContext } from '@playwright/test';

import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Phase 27 #4 (Test coverage: feed-degradation arms for kitchen + driver) —
 * the session-37 WebSocket-constructor sabotage recipe (live-feed.spec.ts
 * 'dashboard falls back to the SSE stream when the WebSocket feed is down')
 * now runs on the two portals whose
 * fallback rung is POLL, and each leg also proves the ladder CLIMBS BACK:
 * ws never arrives under sabotage -> `poll`; repair the constructor and re-arm
 * the island through its own `enabled` gate (the Live toggle) -> `ws`.
 *
 * Phase 28 #3 adds the THIRD portal leg on the dashboard, whose fall rung is
 * SSE, not poll: sabotage -> `sse` (session-37 proved the FALL landing only);
 * repair + Live-toggle re-arm -> `ws`. The dashboard honors its own toggle
 * semantics: `shouldOpenSse({live, wsUp})` closes the EventSource while
 * paused, so the intermediate pin is honestly `paused` (NEVER `sse`), and the
 * post-resume `ws` therefore proves BOTH the constructor repair and the
 * re-arm — on a poll-rung portal a stale island could only show `poll`, here
 * an unrepaired socket would relight `sse` instead.
 *
 * Why a gated Proxy instead of the dashboard arm's plain replacement:
 * engine.io-client 6.6.7 captures the constructor ONCE at lazy-chunk module
 * scope (`const WebSocketCtor = globalThisShim.WebSocket || MozWebSocket`), so
 * a later
 * `window.WebSocket = original` reassignment would never reach the already
 * imported feed chunk and the re-arm leg could not exist. The Proxy is what
 * the module keeps; the `__feedWsBlocked` flag decides PER CONSTRUCTION, so
 * the same page can fail, be repaired, and reconnect without a reload (a
 * reload would re-run the init script and re-sabotage).
 *
 * The throw lands at BaseWS's try/catch around `createSocket` (verified in
 * the dependency source) -> transport 'error' -> socket.io 'connect_error' ->
 * the hook's scheduleRetry ladder — so a blocked arm degrades to polling
 * instead of crashing the island (LazyFeedBoundary never even fires here:
 * the chunk loads fine, only the connection is poisoned).
 *
 * The `__feedWsAttempts` counter is the "the island was ENABLED and really
 * tried" witness — the steady `poll` attribute alone is also what an idle
 * (disabled) island would show, so pinning ≥2 attempts (initial + 1.5s backoff
 * retry) is what makes the flip honest. The board/summary REST renders prove
 * the data path is untouched while the feed is down.
 *
 * Legs 1-3 (sessions 209/212): read-only (no orders, no registrations),
 * three UI logins riding the config's raised auth bucket. Leg 4 (session
 * 219, Phase 30 #2) is deliberately the file's first state-consuming arm:
 * pinning the cue's push-only contract REQUIRES a real `order.created`
 * broadcast against a dead socket; it pays, accepts, then cancels its
 * single order in finally (cue-spec state-honesty idiom).
 * The zz-* prefix keeps these behind the seed-absolute specs. Distinct failure
 * class from zz-portal-feed-split: there the chunk NEVER loads (boundary +
 * fallback rung); here the chunk loads, the hook runs, and the socket itself
 * is unreachable — the two arms together cover both ends of the ladder.
 */

// Playwright serializes the init-script source; it must reference only globals.
async function sabotageContext(browser: import('@playwright/test').Browser) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => {
    const state = window as unknown as {
      __feedWsBlocked?: boolean;
      __feedWsAttempts?: number;
    };
    state.__feedWsBlocked = true;
    state.__feedWsAttempts = 0;
    const Original = window.WebSocket;
    const Broken = new Proxy(Original, {
      construct(target, args) {
        state.__feedWsAttempts = (state.__feedWsAttempts ?? 0) + 1;
        if (state.__feedWsBlocked) {
          throw new Error('WebSocket blocked by test');
        }
        return new (target as typeof WebSocket)(
          ...(args as [string] | [string, string | string[]]),
        );
      },
    });
    window.WebSocket = Broken as unknown as typeof WebSocket;
  });
  return ctx;
}

// One flip-leg body shared by all three portals: sabotage -> degraded rung
// (+attempts witness), repair -> paused (island disabled by design) -> ws
// (fresh effect reconnects). `degraded` is the portal's own fallback rung:
// kitchen/driver poll; the dashboard opens the SSE stream instead (and the
// Live toggle closes it — shouldOpenSse gates on `live`, session-37 wiring).
async function runFlipLeg(
  ctx: import('@playwright/test').BrowserContext,
  email: string,
  goto: string,
  opts: {
    heading: string;
    dataAnchor: { testid?: string; text?: string };
    degraded?: 'poll' | 'sse';
  },
): Promise<void> {
  const degraded = opts.degraded ?? 'poll';
  const page = await ctx.newPage();
  try {
    await signInUi(page, email, { goto });
    await expect(page.getByRole('heading', { level: 1, name: opts.heading })).toBeVisible();
    if (opts.dataAnchor.testid) {
      await expect(page.getByTestId(opts.dataAnchor.testid)).toBeVisible({ timeout: 10_000 });
    }
    if (opts.dataAnchor.text) {
      await expect(page.getByText(opts.dataAnchor.text)).toBeVisible({ timeout: 10_000 });
    }

    const pill = page.locator('[data-feed-transport]');
    // SSE needs a real EventSource open on top of the (already-false) wsUp,
    // so the dashboard arm rides the session-37 arm's 15s window.
    await expect(pill).toHaveAttribute('data-feed-transport', degraded, {
      timeout: degraded === 'sse' ? 15_000 : 10_000,
    });

    // ≥2 constructions: the first connect plus at least one backoff retry.
    // Without this witness the degraded pin could be a merely-idle island.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __feedWsAttempts?: number }).__feedWsAttempts ?? 0), {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(2);
    await expect(pill).toHaveAttribute('data-feed-transport', degraded);

    // Repair, then re-arm through the island's own gate (the pill IS the
    // Live toggle on every portal — single [data-feed-transport] holder).
    await page.evaluate(() => {
      (window as unknown as { __feedWsBlocked: boolean }).__feedWsBlocked = false;
    });
    await pill.click(); // pause: enabled=false tears the socket down
    await expect(pill).toHaveAttribute('data-feed-transport', 'paused');
    await pill.click(); // resume: fresh effect connects over the repaired ctor
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
    // The climbed-back socket must STICK (a bogus optimistic 'ws' would not).
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws');
  } finally {
    await ctx.close();
  }
}

test('kitchen display rides the poll rung while the WebSocket constructor is sabotaged, and re-arms to ws after repair', async ({
  browser,
}) => {
  const ctx = await sabotageContext(browser);
  await runFlipLeg(ctx, 'owner@foodorder.app', '/login?next=/dashboard/kitchen', {
    heading: 'Kitchen display',
    // The lane grid is the unconditional board container (the all-clear
    // banner coexists with it — session-204 DOM truth); REST data rides on.
    dataAnchor: { testid: 'kitchen-board' },
  });
});

test('driver board rides the poll rung while the WebSocket constructor is sabotaged, and re-arms to ws after repair', async ({
  browser,
}) => {
  const ctx = await sabotageContext(browser);
  await runFlipLeg(ctx, 'driver@foodorder.app', '/login?next=/driver', {
    heading: 'Driver deliveries',
    dataAnchor: { testid: 'driver-summary' },
  });
});

test('owner dashboard rides the SSE rung while the WebSocket constructor is sabotaged, and re-arms to ws after repair', async ({
  browser,
}) => {
  const ctx = await sabotageContext(browser);
  await runFlipLeg(ctx, 'owner@foodorder.app', '/login?next=/dashboard', {
    heading: 'Restaurant dashboard',
    // The inbox live-region is the REST data anchor (session-37 surfaces):
    // the SSE stream is an EventSource, untouched by the WS sabotage.
    dataAnchor: { testid: 'dashboard-live-region' },
    // Dashboard-specific fall rung: the SSE fallback push stream, not poll.
    degraded: 'sse',
  });
});

/**
 * Session 219 (Phase 30 #2) — the kitchen cue's DEGRADATION contract.
 *
 * ARCHITECTURE records the rule: "The cue is push-only by contract: the
 * polling fallback has no event stream, and lane membership never learns of
 * an unaccepted order." Nothing machine-enforced it — a future session
 * "fixing" the gap by cueing on poll diffs would break the contract while
 * every existing leg stayed green (the cue specs all prove the ws rung;
 * runFlipLeg proves the fall but creates no orders). This leg pins both
 * halves of the honest degraded behavior:
 *
 * - the board DOES stay live on the poll rung: an order created + paid +
 *   accepted server-side materializes its confirmed-lane card purely via
 *   the 10s interval fetch (config boots HTTP_CACHE_TTL_SEC=0, so a tick
 *   after the PATCH must see it — bounded 16s window ≈ one full tick +
 *   slack, the card arriving early only means the rig booted a tick sooner);
 * - the cue NEVER appears: a MutationObserver armed before the order
 *   counts EVERY insertion of `kitchen-new-order-cue` for the whole leg —
 *   the transient cue-on-diff row auto-dismisses (8s), so a polling
 *   toHaveCount(0) can RETRY its way over a violation (live-proven: the
 *   first RED-control run went green exactly that way). The observer
 *   witness stays 0, backed by instantaneous `count()` snapshots at every
 *   checkpoint (a push cue would be mid-window at each) and the inner
 *   `kitchen-cue-open` CTA count at the end, plus the pill still reads
 *   `poll` (a poll refresh never fakes the push rung).
 *
 * The `__feedWsAttempts` >= 2 witness is load-bearing exactly as in
 * runFlipLeg: without it this whole arm could be a merely-idle island.
 * Fixture cost: 2 API logins + 1 UI login + 1 order + 1 payment (bucket
 * already raised by the config), order cancelled in finally — the same
 * state-honesty contract as the cue spec. Money path mirrors the cue
 * spec's updated leg (pay BEFORE the confirm PATCH: the
 * ORDER_CONFIRM_REQUIRES_PAYMENT gate is ON for the suite boot).
 */
async function advanceStatus(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  status: string,
): Promise<number> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
    { headers: bearer(ownerToken), data: {} },
  );
  return res.status();
}

test('kitchen poll rung refreshes the board while the WS sabotage keeps the cue silent', async ({
  browser,
  request,
}) => {
  const ctx = await sabotageContext(browser);
  const ownerToken = await loginToken(request, 'owner@foodorder.app');
  const demoToken = await loginToken(request, 'demo@foodorder.app');
  const fx = await warungFixture(request);
  const page = await ctx.newPage();
  let createdId: string | null = null;
  try {
    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/kitchen' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Kitchen display' }),
    ).toBeVisible();
    const switcher = page.locator('label select');
    await expect(switcher).toBeVisible({ timeout: 10_000 });
    await switcher.selectOption({ label: 'Warung Nusantara' });
    await expect(page.getByTestId('kitchen-board')).toBeVisible();

    // Degraded-rung landing + island-really-tried witness (session-209
    // doctrine): a bare `poll` would also be an idle island's answer.
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'poll', { timeout: 10_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as unknown as { __feedWsAttempts?: number }).__feedWsAttempts ?? 0,
          ),
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(2);

    const cue = page.getByTestId('kitchen-new-order-cue');

    // Never-appears witness: count cue ROW INSERTIONS for the whole leg.
    // (A transient cue would auto-dismiss inside a polling assertion's own
    // retry window — see the header note — so this observer is the pin.)
    await page.evaluate(() => {
      const state = window as unknown as { __cueInserts?: number };
      state.__cueInserts = 0;
      const isCue = (n: Node) =>
        n instanceof Element &&
        (n.matches('[data-testid="kitchen-new-order-cue"]') ||
          n.querySelector('[data-testid="kitchen-new-order-cue"]') !== null);
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of Array.from(record.addedNodes)) {
            if (isCue(node)) state.__cueInserts = (state.__cueInserts ?? 0) + 1;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });

    // --- order.created fires while the push rung is dead.
    const order = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Kitchen Degradation Tester',
      contactEmail: 'kitchen-degraded@example.com',
    });
    createdId = order.id;
    // A real window: the healthy feed cues in <1s (session-217 legs), so
    // silence here is the contract, not timing luck.
    await page.waitForTimeout(1_800);
    expect(await cue.count()).toBe(0);

    // --- lane-visible transition (pay then accept): the card may ONLY
    // arrive through the 10s poll tick while the feed is sabotaged.
    await payOrder(request, demoToken, order.id);
    expect(
      await advanceStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed'),
    ).toBe(200);
    await expect(page.getByTestId(`kitchen-card-${order.code}`)).toBeVisible({
      timeout: 16_000,
    });

    // --- cue-on-poll-diff veto: the row just MATERIALIZED via a silent
    // fetchBoard tick; a contract-violating diff-cue would be INSERTED
    // (observer) and still mid-window here (instant count).
    await page.waitForTimeout(1_500);
    expect(await cue.count()).toBe(0);
    expect(await page.getByTestId('kitchen-cue-open').count()).toBe(0);
    expect(
      await page.evaluate(() => (window as unknown as { __cueInserts?: number }).__cueInserts ?? -1),
    ).toBe(0);
    // The refresh never fakes the push rung.
    await expect(pill).toHaveAttribute('data-feed-transport', 'poll');
  } finally {
    if (createdId) {
      expect([200, 409]).toContain(
        await advanceStatus(request, ownerToken, fx.restaurantId, createdId, 'cancelled'),
      );
    }
    await ctx.close();
  }
});
