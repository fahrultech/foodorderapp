import { expect, test } from '@playwright/test';

import { signInUi } from '../helpers/fixtures';

/**
 * Phase 27 #4 (Test coverage: feed-degradation arms for kitchen + driver) —
 * the session-37 WebSocket-constructor sabotage recipe (live-feed.spec.ts
 * 'dashboard falls back to the SSE stream when the WebSocket feed is down')
 * now runs on the two portals whose
 * fallback rung is POLL, and each leg also proves the ladder CLIMBS BACK:
 * ws never arrives under sabotage -> `poll`; repair the constructor and re-arm
 * the island through its own `enabled` gate (the Live toggle) -> `ws`.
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
 * Zero new fixtures per the roadmap directive: read-only legs (no orders, no
 * registrations), two UI logins riding the config's raised auth bucket. The
 * zz-* prefix keeps these behind the seed-absolute specs. Distinct failure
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

// One flip-leg body shared by both portals: sabotage -> poll (+attempts),
// repair -> paused (island disabled by design) -> ws (fresh effect reconnects).
async function runFlipLeg(
  ctx: import('@playwright/test').BrowserContext,
  email: string,
  goto: string,
  opts: {
    heading: string;
    dataAnchor: { testid?: string; text?: string };
  },
): Promise<void> {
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
    await expect(pill).toHaveAttribute('data-feed-transport', 'poll');

    // ≥2 constructions: the first connect plus at least one backoff retry.
    // Without this witness the 'poll' pin could be a merely-idle island.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __feedWsAttempts?: number }).__feedWsAttempts ?? 0), {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(2);
    await expect(pill).toHaveAttribute('data-feed-transport', 'poll');

    // Repair, then re-arm through the island's own gate (the pill IS the
    // Live toggle on both portals — single [data-feed-transport] holder).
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
