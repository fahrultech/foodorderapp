import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  API,
  bearer,
  loginToken,
  signInUi,
  timed,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Phase 19 payout ledger e2e (session 156) — the "one e2e owner card" rung.
 * Named zz-* so it runs AFTER the seed-absolute specs (it is the suite's
 * only writer to restaurant_payouts, and the FIRST test here pins the
 * ledger in its freshly-seeded EMPTY state — the once-per-seed contract:
 * re-seed before a repeat run, like admin/owner-analytics/zz-driver-portal).
 *
 * Money is computed LIVE from the analytics read (never hardcoded): by the
 * time zz-* runs, zz-driver-portal has legitimately completed another Warung
 * order, so the all-time gross is the only honest window baseline.
 */

const BPS = 250;

function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

async function closeWindow(): Promise<{ periodStart: string; periodEnd: string }> {
  const now = Date.now();
  return {
    periodStart: new Date(now - 48 * 3600_000).toISOString(),
    periodEnd: new Date(now - 2000).toISOString(),
  };
}

test.describe.serial('payout ledger (owner card + admin gates)', () => {
  let adminToken: string;
  let restaurantId: string;

  test.beforeEach(async ({ request }) => {
    adminToken = await loginToken(request, 'admin@foodorder.app');
    const fixture = await warungFixture(request);
    restaurantId = fixture.restaurantId;
  });

  test('gates: owner reads an honest empty ledger, only ADMIN closes, junk windows 400', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const custToken = await loginToken(request, 'demo@foodorder.app');

    // OWNER read of the freshly-seeded ledger: honest empty, not 404.
    const empty = await timed(
      'payouts-empty-read',
      () => request.get(`${API}/restaurants/${restaurantId}/payouts`, { headers: bearer(ownerToken) }),
    );
    expect(empty.status(), await empty.text()).toBe(200);
    expect(await empty.json()).toEqual({ items: [], total: 0 });

    // Anonymous 401, customer 403 on the read.
    const anon = await request.get(`${API}/restaurants/${restaurantId}/payouts`);
    expect(anon.status()).toBe(401);
    const cust = await request.get(`${API}/restaurants/${restaurantId}/payouts`, { headers: bearer(custToken) });
    expect(cust.status()).toBe(403);

    // CLOSE and COMMISSION are ADMIN-exclusive: owner and customer both 403.
    const window = await closeWindow();
    for (const token of [ownerToken, custToken]) {
      const res = await request.post(`${API}/restaurants/${restaurantId}/payouts/close`, {
        headers: bearer(token), data: window,
      });
      expect(res.status()).toBe(403);
      const bad = await request.patch(`${API}/restaurants/${restaurantId}/payouts/commission`, {
        headers: bearer(token), data: { commissionBps: 0 },
      });
      expect(bad.status()).toBe(403);
    }

    // Admin-side junk windows all 400 (and write nothing).
    for (const body of [
      { periodStart: window.periodStart }, // missing bound
      { periodStart: 'yesterday', periodEnd: window.periodEnd }, // non-ISO
      { periodStart: window.periodEnd, periodEnd: window.periodStart }, // inverted
      { periodStart: new Date().toISOString(), periodEnd: new Date(Date.now() + 60_000).toISOString() }, // future
    ]) {
      const res = await request.post(`${API}/restaurants/${restaurantId}/payouts/close`, {
        headers: bearer(adminToken), data: body,
      });
      expect(res.status(), `${JSON.stringify(body)} -> ${res.status()}`).toBe(400);
      const ledger = await request.get(`${API}/restaurants/${restaurantId}/payouts`, { headers: bearer(ownerToken) });
      expect(((await ledger.json()) as { total: number }).total).toBe(0);
    }

    // Commission DTO fence: 3001 bps is over the CHECK ceiling; 'x' is not an int.
    for (const body of [{ commissionBps: 3001 }, { commissionBps: 'x' }, {}]) {
      const res = await request.patch(`${API}/restaurants/${restaurantId}/payouts/commission`, {
        headers: bearer(adminToken), data: body,
      });
      expect(res.status()).toBe(400);
    }

    // UI: the owner sees the honest-empty card (NOT the offline/error card).
    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/analytics' });
    await expect(page.getByRole('heading', { level: 1, name: 'Restaurant analytics' })).toBeVisible();
    await page.getByLabel('Restaurant').selectOption({ label: 'Warung Nusantara' });
    const card = page.getByTestId('payouts-card');
    await expect(card).toBeVisible();
    await expect(card.getByText('Payout ledger')).toBeVisible();
    await expect(page.getByTestId('payouts-empty')).toBeVisible();
    await expect(page.getByTestId('payouts-row')).toHaveCount(0);
    await expect(page.getByTestId('payouts-load-error')).toHaveCount(0);
  });

  test('admin closes the period; the owner card shows the frozen money triangle', async ({
    page,
    request,
  }) => {
    const ownerToken = await loginToken(request, 'owner@foodorder.app');

    // LIVE baseline: all-time completed gross (zz-driver-portal may have
    // completed orders earlier in this run; the seeded-only number is stale).
    const analytics = await request.get(`${API}/restaurants/${restaurantId}/orders/analytics`, {
      headers: bearer(adminToken),
    });
    expect(analytics.status(), await analytics.text()).toBe(200);
    const gross = ((await analytics.json()) as { grossRevenueCents: number }).grossRevenueCents;
    expect(gross).toBeGreaterThan(0);

    const commission = Math.round((gross * BPS) / 10000);
    const net = gross - commission;

    const set = await request.patch(`${API}/restaurants/${restaurantId}/payouts/commission`, {
      headers: bearer(adminToken), data: { commissionBps: BPS },
    });
    expect(set.status(), await set.text()).toBe(200);
    expect(await set.json()).toEqual({ restaurantId, commissionBps: BPS });

    const window = await closeWindow();
    const closed = await timed(
      'payouts-close',
      () => request.post(`${API}/restaurants/${restaurantId}/payouts/close`, {
        headers: bearer(adminToken), data: window,
      }),
    );
    expect(closed.status(), await closed.text()).toBe(201);
    const row = (await closed.json()) as Record<string, unknown>;
    expect(row.grossCents).toBe(gross);
    expect(row.commissionCents).toBe(commission);
    expect(row.netCents).toBe(net);
    expect((row.orderIds as string[]).length).toBe(Number(row.orderCount));
    expect(typeof row.id).toBe('string');

    // Re-close the SAME window: 409 double-count refusal over live HTTP.
    const again = await request.post(`${API}/restaurants/${restaurantId}/payouts/close`, {
      headers: bearer(adminToken), data: window,
    });
    expect(again.status()).toBe(409);
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe('CONFLICT');

    // Owner ledger read mirrors exactly one row (the admin close).
    const ledger = await request.get(`${API}/restaurants/${restaurantId}/payouts`, {
      headers: bearer(ownerToken),
    });
    expect(ledger.status()).toBe(200);
    const body = (await ledger.json()) as { items: Array<Record<string, unknown>>; total: number };
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({ grossCents: gross, commissionCents: commission, netCents: net });

    // UI: the owner card renders the frozen triangle through formatPrice.
    await signInUi(page, 'owner@foodorder.app', { goto: '/login?next=/dashboard/analytics' });
    await page.getByLabel('Restaurant').selectOption({ label: 'Warung Nusantara' });
    const card = page.getByTestId('payouts-card');
    await expect(card).toBeVisible();
    const rowUi = page.getByTestId('payouts-row');
    await expect(rowUi).toHaveCount(1);
    await expect(rowUi).toContainText(usd(gross));
    await expect(rowUi).toContainText(usd(commission));
    await expect(rowUi).toContainText(usd(net));
    await expect(page.getByTestId('payouts-empty')).toHaveCount(0);
  });
});
