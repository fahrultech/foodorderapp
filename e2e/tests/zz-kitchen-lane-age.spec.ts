/**
 * Session 213 (Phase 28 #4) — kitchen lane-aging badge.
 *
 * Contract pinned (apps/web/app/dashboard/kitchen/page.tsx):
 * - The badge counts MINUTES IN THE CURRENT LANE from the lane's own stamp
 *   (confirmedAt / preparingAt / deliveringAt — write-once per step), NOT
 *   from `updatedAt`: the legs below stamp `updatedAt` to the current second
 *   while backdating the lane stamp, so an implementation reading
 *   updatedAt would render ~0m and every minute/level pin goes red.
 * - NOT from `createdAt` either: the optimistic advance leg starts from a
 *   row whose createdAt+confirmedAt were backdated 10 minutes, then clicks
 *   the lane action — the card must relight in the next lane at 0m.
 * - NULL lane stamp falls back to createdAt (the legacy-row branch, pinned
 *   by the preparingAt-NULL leg: the badge follows the backdated createdAt).
 * - Bands ride data-age-level (ok < 30m <= slow < 90m <= late) so the pins
 *   never match localized class strings or copy; EN vs ID copy is pinned
 *   once each (session-159 collision grep was run: the ETA-pill mnt pins
 *   are all anchored (^Biasanya / contains 'biasanya ~') and cannot hit
 *   the bare "45 mnt" pill text).
 *
 * DB fixtures: psql runs against the API's own DATABASE_URL (process env
 * first — CI exports it for the e2e step; the dev-host fallback parses
 * apps/api/.env; a CI-shape run with neither fails LOUDLY, session-133
 * precedence). Wire-time honesty (session 156): every fixture uses
 * now()-relative intervals on the same-host server/session/node timezone,
 * so the naive timestamp columns round-trip the intended INSTANTs; the
 * page-side math reads UTC-ISO instants off the API and is tz-invariant.
 *
 * State honesty: the spec only backdates ITS OWN freshly created order
 * rows (captured originals restored in a finally), never a seeded fixture.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import {
  API,
  WEB,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

function dbUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.resolve(process.cwd(), '..', 'apps/api/.env');
  if (!existsSync(envFile)) {
    throw new Error('lane-age fixture: no DATABASE_URL in env and no apps/api/.env fallback');
  }
  const match = /^DATABASE_URL=(.*)$/m.exec(readFileSync(envFile, 'utf8'));
  if (!match) throw new Error('lane-age fixture: apps/api/.env carries no DATABASE_URL');
  return match[1].trim().replace(/^["']|["']$/g, '');
}

function psql(sql: string): string {
  // URL travels via env so the connection string never reaches a cmdline
  // snapshot; stdin keeps the SQL out of the process table too.
  return execSync('psql -X -q -A -f - "$FOOD_DB_URL"', {
    input: sql,
    encoding: 'utf8',
    env: { ...process.env, FOOD_DB_URL: dbUrl() },
  }).trim();
}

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

async function inboxRow(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  code: string,
  status: string,
) {
  const res = await request.get(
    `${API}/restaurants/${restaurantId}/orders?status=${status}&page=1&limit=50`,
    { headers: bearer(ownerToken) },
  );
  expect(res.status()).toBe(200);
  const page = (await res.json()) as { items: Record<string, string | null>[] };
  const row = page.items.find((item) => item.code === code);
  expect(row, `inbox row ${code}`).toBeTruthy();
  return row!;
}

/** Created-at minutes floor measured by the TEST clock (same host as the
 *  page, so the badge can differ by at most one minute-boundary tick). */
function minutesSince(iso: string | null): number {
  return Math.floor((Date.now() - Date.parse(iso ?? '2000-01-01T00:00:00Z')) / 60_000);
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
}

test.describe('kitchen lane-aging badge (session 213)', () => {
  test('badge follows the LANE STAMP (not updatedAt, not createdAt), bands, and falls back', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const order = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Lane Age Tester',
      contactEmail: 'lane-age@example.com',
    });
    await payOrder(request, demoToken, order.id);
    await patchStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');

    // Capture pristine stamps to restore (row is test-owned anyway; the
    // restore keeps lane membership byte-identical for every later spec).
    const before = await inboxRow(request, ownerToken, fx.restaurantId, order.code, 'confirmed');
    const orig = {
      createdAt: before.createdAt as string,
      confirmedAt: before.confirmedAt as string,
      updatedAt: before.updatedAt as string,
    };

    try {
      // Age the row 10 minutes on the lane-relevant clocks (createdAt +
      // confirmedAt move together; preparingAt must not exist yet).
      psql(
        `UPDATE orders SET "createdAt" = "createdAt" - interval '10 minutes',` +
          ` "confirmedAt" = "confirmedAt" - interval '10 minutes' WHERE id = '${order.id}';`,
      );

      await openWarungKitchen(page, 'owner@foodorder.app');
      const card = page.getByTestId(`kitchen-card-${order.code}`);
      await expect(card).toBeVisible({ timeout: 10_000 });
      const badge = page.getByTestId(`kitchen-age-${order.code}`);
      await page.getByTestId('kitchen-refresh').click();
      await expect(badge).toHaveText(/^(10|11)m$/);
      await expect(badge).toHaveAttribute('data-age-level', 'ok');

      // OPTIMISTIC ADVANCE: click moves the card with the FRESH preparingAt
      // off the wire — the badge must relight at 0m even though
      // createdAt/confirmedAt say 10+ minutes. This pins stamp-vs-createdAt
      // AND the PATCH response embedding the new stamp.
      await card.getByRole('button', { name: /^Start preparing/ }).click();
      await expect(page.getByTestId(`kitchen-lane-preparing`)).toContainText(order.code, {
        timeout: 5_000,
      });
      await expect(badge).toHaveText(/^0m$/);
      await expect(badge).toHaveAttribute('data-age-level', 'ok');

      // BACKDATE the lane stamp to 45 minutes while writing updatedAt to the
      // CURRENT second: an updatedAt-based clock would show 0m here.
      psql(
        `UPDATE orders SET "preparingAt" = now() - interval '45 minutes',` +
          ` "updatedAt" = now() WHERE id = '${order.id}';`,
      );
      await page.getByTestId('kitchen-refresh').click();
      await expect(badge).toHaveText(/^(45|46)m$/);
      await expect(badge).toHaveAttribute('data-age-level', 'slow');
      // Programmatic discriminator: the ROW's own updatedAt is seconds old
      // while the badge insists on 45+.
      const row45 = await inboxRow(request, ownerToken, fx.restaurantId, order.code, 'preparing');
      expect(minutesSince(row45.updatedAt)).toBeLessThanOrEqual(1);
      expect(minutesSince(row45.preparingAt)).toBeGreaterThanOrEqual(45);

      // LATE band.
      psql(
        `UPDATE orders SET "preparingAt" = now() - interval '95 minutes' WHERE id = '${order.id}';`,
      );
      await page.getByTestId('kitchen-refresh').click();
      await expect(badge).toHaveText(/^(95|96)m$/);
      await expect(badge).toHaveAttribute('data-age-level', 'late');

      // FALLBACK branch: NULL lane stamp (legacy row shape) rides createdAt.
      psql(
        `UPDATE orders SET "preparingAt" = NULL,` +
          ` "createdAt" = now() - interval '200 minutes' WHERE id = '${order.id}';`,
      );
      await page.getByTestId('kitchen-refresh').click();
      await expect(badge).toHaveText(/^(200|201)m$/);
      await expect(badge).toHaveAttribute('data-age-level', 'late');

      // The aria carries the spelled-out minutes for AT users (EN copy).
      await expect(badge).toHaveAttribute('aria-label', /^In lane \d+ min$/);
    } finally {
      psql(
        `UPDATE orders SET status = 'confirmed', "preparingAt" = NULL,` +
          ` "deliveringAt" = NULL, "createdAt" = '${orig.createdAt}',` +
          ` "confirmedAt" = '${orig.confirmedAt}', "updatedAt" = '${orig.updatedAt}'` +
          ` WHERE id = '${order.id}';`,
      );
    }
  });

  test('badge copy localizes under the ID cookie', async ({ page, request }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const fx = await warungFixture(request);
    const order = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Lane Age ID Tester',
      contactEmail: 'lane-age-id@example.com',
    });
    await payOrder(request, demoToken, order.id);
    await patchStatus(request, ownerToken, fx.restaurantId, order.id, 'confirmed');
    const before = await inboxRow(request, ownerToken, fx.restaurantId, order.code, 'confirmed');

    try {
      // Backdate ONLY confirmedAt: createdAt stays fresh, so the 45m badge
      // can only come from the lane stamp (a createdAt clock shows 0m).
      psql(
        `UPDATE orders SET "confirmedAt" = now() - interval '45 minutes',` +
          ` "updatedAt" = now() WHERE id = '${order.id}';`,
      );
      await signInUi(page, 'owner@foodorder.app', { goto: '/login' });
      await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
      await page.goto(`${WEB}/dashboard/kitchen`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Tampilan dapur' }),
      ).toBeVisible();
      const switcher = page.locator('label select');
      await expect(switcher).toBeVisible({ timeout: 10_000 });
      await switcher.selectOption({ label: 'Warung Nusantara' });
      const badge = page.getByTestId(`kitchen-age-${order.code}`);
      await expect(badge).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('kitchen-refresh').click();
      await expect(badge).toHaveText(/^(45|46) mnt$/);
      await expect(badge).toHaveAttribute('aria-label', /^Sudah \d+ menit di tahap ini$/);
      await expect(badge).toHaveAttribute('data-age-level', 'slow');
    } finally {
      psql(
        `UPDATE orders SET "confirmedAt" = '${before.confirmedAt}',` +
          ` "updatedAt" = '${before.updatedAt}' WHERE id = '${order.id}';`,
      );
    }
  });
});
