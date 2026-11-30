import { expect, test } from '@playwright/test';
import { API, WEB, bearer, loginToken, signInUi, timed } from '../helpers/fixtures';

/**
 * Driver daily summary strip (Phase 18 Product item, session 151).
 *
 * READ-ONLY by design: it consumes NOTHING from the once-per-seed suite
 * state — the only driver-completing spec stays zz-driver-portal (FO-SEED3),
 * and this file sorts before it (and before every other state consumer that
 * touches driver orders).
 *
 * Seed absolutes are fair at this sort position: a fresh seed has exactly
 * ONE delivered job for driver@foodorder.app — FO-SEED4, totalCents 4400
 * (2x1800 Nasi Goreng + 500 Es Teh + 300 fee, no promo) and a frozen
 * deliveringAt->completedAt delta of exactly 20 minutes (seedStepStamps:
 * ago(25) -> ago(5) from ONE seed-time now).
 */

function localYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

test('driver summary API + card agree on today, count, cents and lead', async ({
  page,
  request,
}) => {
  const token = await loginToken(request, 'driver@foodorder.app');
  const res = await timed('driver-summary-api', () =>
    request.get(`${API}/driver/summary`, { headers: bearer(token) }),
  );
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body).toEqual({
    date: localYmd(new Date()),
    deliveredJobs: 1,
    revenueCents: 4400,
    avgLeadSec: 1200,
  });
  // Money is integer cents on the wire — never a float.
  expect(Number.isInteger(body.revenueCents)).toBe(true);

  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  await expect(page.getByRole('heading', { level: 1, name: 'Driver deliveries' })).toBeVisible();

  const strip = page.getByTestId('driver-summary');
  await expect(strip).toBeVisible();
  await expect(page.getByTestId('driver-summary-jobs')).toHaveText('1');
  await expect(page.getByTestId('driver-summary-revenue')).toHaveText('$44.00');
  await expect(page.getByTestId('driver-summary-lead')).toHaveText('20 min');
});

test('ADMIN token answers 403 on the summary route (DriverOnly, no bypass)', async ({
  request,
}) => {
  const adminToken = await loginToken(request, 'admin@foodorder.app');
  const res = await request.get(`${API}/driver/summary`, { headers: bearer(adminToken) });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('FORBIDDEN');
});

test('ID locale renders the localized summary strip', async ({ page, request }) => {
  await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
  // Login page is English chrome — set the locale cookie AFTER sign-in, then
  // remount the portal page (session-91 recipe).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto(`${WEB}/driver`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Antaran kurir' }),
  ).toBeVisible();
  await expect(page.getByTestId('driver-summary')).toBeVisible();
  await expect(page.getByTestId('driver-summary-jobs')).toHaveText('1');
  await expect(page.getByTestId('driver-summary-lead')).toHaveText('20 menit');
  await expect(page.getByText('Pekerjaan selesai', { exact: true })).toBeVisible();
});
