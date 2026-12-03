import { expect, test } from '@playwright/test';
import {
  API,
  WEB,
  bearer,
  createOrder,
  loginToken,
  signInUi,
  timed,
  warungFixture,
} from '../helpers/fixtures';

/**
 * Cancel-reason composer (roadmap Phase 20 web follow-up, session 166).
 * Session 165 made the API accept `{reasonCode?, reasonText?}` on every
 * human cancel route; this spec pins the two UI surfaces that finally SEND
 * it: the owner dashboard card (PATCH status=cancelled) and the customer
 * history card (POST /orders/:id/cancel).
 *
 * Fresh-seed-safe by construction: every test creates and acts on its OWN
 * order (pinned by code via data-testid); no seeded order is touched, so the
 * seed-absolute specs (admin, owner-analytics, zz-driver-portal, FO-SEED3)
 * are unaffected. File sorts before zz-driver-portal/zz-order-again and its
 * cancelled orders land BELOW their own pinned cards on history page 1
 * (newest-first), so their page-1 assertions stay deterministic.
 *
 * The composer's own copy is byte-unique (session-159 rule): heading
 * 'Cancel reason for {code}' contains neither the pinned 'Cancel order'
 * card button nor any other spec-pinned string, and all pins ride the
 * data-testids the component ships.
 */

const DEMO = 'demo@foodorder.app';
const OWNER = 'owner@foodorder.app';

test('history card: composer sends code + note and the API stores them', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const order = await createOrder(request, fx, {
    token: demoToken,
    customerName: 'Reason History',
    contactEmail: DEMO,
  });

  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  const card = page.locator(`[data-testid="order-card-${order.code}"]`);
  await expect(card).toBeVisible();

  await card.getByRole('button', { name: 'Cancel order' }).click();
  const dialog = page.getByTestId('cancel-reason-dialog');
  await expect(dialog).toBeVisible();
  // The heading names the card that opened it.
  await expect(page.getByTestId('cancel-reason-dialog').locator('h2')).toContainText(
    order.code,
  );
  await page.getByTestId('cancel-reason-code').selectOption('payment_failed');
  await page.getByTestId('cancel-reason-text').fill('  Card declined twice  ');
  await page.getByTestId('cancel-reason-confirm').click();

  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Order ${order.code} was cancelled.`)).toBeVisible();
  await expect(card.getByText('Cancelled')).toBeVisible();

  // Wire cross-check: the body actually rode the POST and the API TRIMMED
  // the note (the composer sends it as typed; normalizeCancelReason owns
  // the blank-collapse contract).
  const read = await timed('cancelReason.historyReadBack', async () => {
    const res = await request.get(`${API}/orders/${order.id}`, {
      headers: bearer(demoToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as {
      status: string;
      cancelReasonCode: string | null;
      cancelReasonText: string | null;
    };
  });
  expect(read.status).toBe('cancelled');
  expect(read.cancelReasonCode).toBe('payment_failed');
  expect(read.cancelReasonText).toBe('Card declined twice');
});

test('history card: dismissing the composer writes NOTHING', async ({ page, request }) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const order = await createOrder(request, fx, {
    token: demoToken,
    customerName: 'Reason Dismiss',
    contactEmail: DEMO,
  });

  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  const card = page.locator(`[data-testid="order-card-${order.code}"]`);
  await expect(card).toBeVisible();

  await card.getByRole('button', { name: 'Cancel order' }).click();
  const dialog = page.getByTestId('cancel-reason-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('cancel-reason-code').selectOption('customer_request');
  await page.getByTestId('cancel-reason-dismiss').click();
  await expect(dialog).toBeHidden();

  // The order is untouched: still pending, reason NULL (a dismissed
  // composer never reaches the network).
  const read = await timed('cancelReason.dismissReadBack', async () => {
    const res = await request.get(`${API}/orders/${order.id}`, {
      headers: bearer(demoToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as {
      status: string;
      cancelReasonCode: string | null;
      cancelReasonText: string | null;
    };
  });
  expect(read.status).toBe('pending');
  expect(read.cancelReasonCode).toBe(null);
  expect(read.cancelReasonText).toBe(null);
});

test('dashboard card: owner cancel records the reason on a guest order', async ({
  page,
  request,
}) => {
  const GUEST_EMAIL = 'reason-guest@example.com';
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    customerName: 'Reason Guest',
    contactEmail: GUEST_EMAIL,
  });

  await signInUi(page, OWNER, { goto: '/login?next=/dashboard' });
  const switcher = page.locator('label:has-text("Restaurant") select');
  await expect(switcher).toBeVisible({ timeout: 10_000 });
  await switcher.selectOption({ label: 'Warung Nusantara' });
  await expect(page.getByText('Incoming orders for Warung Nusantara')).toBeVisible();

  const card = page.locator(`[data-testid="inbox-card-${order.code}"]`);
  await expect(card).toBeVisible({ timeout: 12_000 });
  // exact:true: the composer's confirm button is 'Confirm cancellation',
  // never a substring collision with the card's own 'Cancel' action.
  await card.getByRole('button', { name: 'Cancel', exact: true }).click();
  const dialog = page.getByTestId('cancel-reason-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('cancel-reason-code').selectOption('out_of_stock');
  await page.getByTestId('cancel-reason-confirm').click();
  await expect(dialog).toBeHidden();

  // The in-place patch moved the card (badges + the Cancelled pill).
  await expect(card.getByText('Cancelled')).toBeVisible();
  // Wire cross-check on the guest proof rung (session-76 ladder): the
  // reason body rode the PATCH query-param status route unchanged.
  const read = await timed('cancelReason.ownerReadBack', async () => {
    const res = await request.get(
      `${API}/orders/${order.id}?contactEmail=${GUEST_EMAIL}`,
    );
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as {
      status: string;
      cancelReasonCode: string | null;
    };
  });
  expect(read.status).toBe('cancelled');
  expect(read.cancelReasonCode).toBe('out_of_stock');
});

test('ID chrome: localized composer; untouched defaults stay a BARE cancel', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const demoToken = await loginToken(request, DEMO);
  const order = await createOrder(request, fx, {
    token: demoToken,
    customerName: 'Reason Locale',
    contactEmail: DEMO,
  });

  await signInUi(page, DEMO, { goto: '/login?next=/orders/my' });
  // Locale AFTER sign-in: the login page is English chrome (session-92 note).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
  await page.goto('/orders/my');

  const card = page.locator(`[data-testid="order-card-${order.code}"]`);
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Batalkan pesanan' }).click();
  const dialog = page.getByTestId('cancel-reason-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('h2')).toContainText('Alasan pembatalan');
  await expect(dialog.locator('h2')).toContainText(order.code);
  // The pick list renders the FULL 8-code domain with localized labels.
  // NOTE: <option> nodes report `hidden` in headless Chromium while the
  // select is closed — assert their text/value, never visibility.
  const select = dialog.getByTestId('cancel-reason-code');
  await expect(select.getByRole('option')).toHaveCount(9); // 8 codes + none
  const codeLabels = await select.locator('option').allInnerTexts();
  expect(codeLabels).toEqual([
    'Tanpa alasan',
    'Permintaan pelanggan',
    'Stok habis',
    'Restoran tutup',
    'Pembayaran gagal',
    'Masalah pengiriman',
    'Dugaan penipuan',
    'Terlalu lama tidak diproses',
    'Lainnya',
  ]);
  // The bare-cancel option is the default (no code pre-selected).
  await expect(select).toHaveValue('');

  // Confirm WITHOUT touching the defaults: the API must record NULL/NULL —
  // the exact bare-cancel wire the feature left legal (session-165 contract).
  await page.getByTestId('cancel-reason-confirm').click();
  await expect(dialog).toBeHidden();

  const read = await timed('cancelReason.bareReadBack', async () => {
    const res = await request.get(`${API}/orders/${order.id}`, {
      headers: bearer(demoToken),
    });
    expect(res.status(), await res.text()).toBe(200);
    return (await res.json()) as {
      status: string;
      cancelReasonCode: string | null;
      cancelReasonText: string | null;
    };
  });
  expect(read.status).toBe('cancelled');
  expect(read.cancelReasonCode).toBe(null);
  expect(read.cancelReasonText).toBe(null);
});
