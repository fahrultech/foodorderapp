import { expect, test } from '@playwright/test';

import { signInUi } from '../helpers/fixtures';
// Session 207: the chunk scan + context-abort rig moved to
// e2e/helpers/feed-chunks.ts so the receipt-side legs (Phase 27 #3) ride the
// SAME lazy-chunk truth instead of re-inlining it (one-source doctrine).
import { blockFeedChunks } from '../helpers/feed-chunks';

/**
 * Session 204 (UX: portal socket-stack hydration verdict) — the RUNTIME half
 * of the KEEP-or-CONVERT verdict: all three portal surfaces (owner dashboard,
 * kitchen display, driver board) load their WS feed as a LAZY island now
 * (components/PortalWsIsland.tsx). This spec proves the split introduced no
 * new crash surface and no paint dependency:
 *
 *  - with the lazy feed chunks unreachable (the dynamic import rejects on a
 *    route-level abort), every portal must still PAINT its heading, its
 *    REST-driven data area, and its action chrome — the data path is normal
 *    authenticated GETs living in the statically-loaded page chunks;
 *  - `LazyFeedBoundary` must absorb the ChunkLoadError: the pill reports the
 *    fallback rung (`sse` on the dashboard, which opens EventSource the
 *    moment wsUp is false; `poll` on kitchen/driver) and the page NEVER
 *    falls to the App Router default error screen;
 *  - the chunk scan is the SILENT-REVERT ratchet: if someone static-imports
 *    useOrderFeed back into any portal page, the socket chunks reappear in
 *    that route's app-build-manifest entry, the lazy-only scan finds
 *    nothing to abort, and the first test fails loudly instead of pinning
 *    behavior that no longer exists (session-106 dead-gate doctrine).
 *
 * Chunks are identified by CONTENT, not by hashed name: any emitted chunk
 * carrying the useOrderFeed emit literals or the engine.io stack that appears
 * in NO app-build-manifest page entry (session 197: lazy chunks are invisible
 * to the manifest; the union over all entries marks the static graph). The
 * receipt page's own lazy OrderLiveFeed island shares these chunks — every
 * route handler here is page-scoped, so other specs never see the aborts.
 *
 * Read-only: creates no orders, registers no users — seed-absolute specs
 * sorting earlier keep their ledgers.
 */

test('owner dashboard paints on the SSE fallback with the feed chunk unreachable', async ({
  page,
}) => {
  await blockFeedChunks(page);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard' });
  const heading = page.getByRole('heading', { level: 1, name: 'Restaurant dashboard' });
  await expect(heading).toBeVisible();
  await expect(page.locator('label:has-text("Restaurant") select')).toBeVisible({ timeout: 10_000 });
  // The pill must land on the SSE rung (EventSource code is page-static) and
  // must NEVER read 'ws' — no socket machinery was ever fetched.
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'sse', { timeout: 10_000 });
  // ChunkLoadError timing: give the dynamic import time to reject, then prove
  // the boundary held — heading + pill are still there (the default error
  // screen would have replaced the entire tree).
  await page.waitForTimeout(1_500);
  await expect(heading).toBeVisible();
  await expect(pill).toHaveAttribute('data-feed-transport', 'sse');
});

test('kitchen display paints its board with the feed chunk unreachable (poll rung)', async ({
  page,
}) => {
  await blockFeedChunks(page);
  await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/kitchen' });
  await expect(page.getByRole('heading', { level: 1, name: 'Kitchen display' })).toBeVisible();
  // Data truth rides the authenticated GET: the lane grid renders without the
  // WS code (kitchen-board is the unconditional board container; the all-clear
  // banner coexists with it, so a combined selector would hit strict mode).
  await expect(page.getByTestId('kitchen-board')).toBeVisible({ timeout: 10_000 });
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'poll', { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(pill).toHaveAttribute('data-feed-transport', 'poll');
});

test('driver board paints its summary with the feed chunk unreachable (poll rung)', async ({
  page,
}) => {
  await blockFeedChunks(page);
  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();
  await expect(page.getByTestId('driver-summary')).toBeVisible({ timeout: 10_000 });
  const pill = page.locator('[data-feed-transport]');
  await expect(pill).toHaveAttribute('data-feed-transport', 'poll', { timeout: 10_000 });
  await page.waitForTimeout(1_500);
  await expect(pill).toHaveAttribute('data-feed-transport', 'poll');
});
