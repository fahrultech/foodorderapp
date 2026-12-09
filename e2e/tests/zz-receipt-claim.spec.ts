import { expect, test } from '@playwright/test';
import { API, createOrder, timed, warungFixture } from '../helpers/fixtures';

/**
 * Receipt claim — register-time adoption of guest orders (Phase 24 #1,
 * session 187). A guest checkout stores its contactEmail as the receipt
 * proof; registering with THAT email adopts the orphaned order into the new
 * account (auth.service register transaction -> orders/receipt-claim.ts),
 * and the guest receipt page shows the save rung that links here.
 *
 * Legs:
 *  1. HAPPY: guest receipt (proof rung) shows the claim card, the CTA carries
 *     the exact email, /register prefills it, and after signup the order is
 *     in the account's history (order-card testid) and the receipt no longer
 *     offers a claim (userId set).
 *  2. DENIAL: a DIFFERENT registration email claims NOTHING — the stranger's
 *     history never shows the order, and the still-adoptable receipt hides
 *     the card for a signed-in viewer (the rung speaks to guests only).
 *
 * zz-* naming: both tests register users and must sort after the
 * seed-absolute specs (session-131 users-count contract). Orders here are
 * plain pending rows never touched by status-walking specs (unique emails,
 * unique fixture names).
 */

const CLAIM_EMAIL = 'receipt-claim-owner@example.com';
const STRANGER_EMAIL = 'receipt-claim-stranger@example.com';
const PW = 'claimpass123';

test('claim card -> prefilled register -> order adopted into history', async ({ page, request }) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    customerName: 'Receipt Claim Owner',
    contactEmail: CLAIM_EMAIL,
  });

  // Guest receipt on the proof rung: the card appears after hydration
  // (SSR ships none) and names the exact email that can claim it.
  await page.goto(
    `/orders/${order.id}?email=${encodeURIComponent(CLAIM_EMAIL)}&code=${order.code}`,
  );
  await expect(page.getByRole('heading', { level: 1, name: /FO-/ })).toBeVisible();
  const card = page.getByTestId('receipt-claim');
  await expect(card).toBeVisible();
  await expect(card).toContainText(CLAIM_EMAIL);
  // href carries the proof email URL-encoded (@ -> %40 in the Next Link
  // serialization) — assert via PARSED search params, never a raw regex.
  const href = await page.getByTestId('receipt-claim-cta').getAttribute('href');
  expect(href).not.toBeNull();
  const target = new URL(href as string, 'http://localhost:3000');
  expect(target.pathname).toBe('/register');
  expect(target.searchParams.get('email')).toBe(CLAIM_EMAIL);

  // The CTA lands on /register with the proof email PREFILLED (typed-by-hand
  // works identically — the claim is server-side on the exact email).
  await page.getByTestId('receipt-claim-cta').click();
  await expect(page).toHaveURL(/\/register\?email=/);
  await expect(page.locator('#email')).toHaveValue(CLAIM_EMAIL);
  await page.getByLabel('Name', { exact: true }).fill('Receipt Claim Owner');
  await page.getByLabel('Password', { exact: true }).fill(PW);
  await page.getByLabel('Confirm password', { exact: true }).fill(PW);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // History parity: the adopted order rides /orders/my like a native one.
  await page.goto('/orders/my');
  await expect(page.getByTestId(`order-card-${order.code}`)).toBeVisible();

  // The receipt stops offering the rung once owned — and still reads on the
  // proof rung untouched (the ladder's rung 3 is not the claim).
  await page.goto(`/orders/${order.id}?email=${encodeURIComponent(CLAIM_EMAIL)}`);
  await expect(page.getByRole('heading', { level: 1, name: /FO-/ })).toBeVisible();
  await expect(page.getByTestId('receipt-claim')).toHaveCount(0);
});

test('a stranger registration claims NOTHING; signed-in viewers never see the rung', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    customerName: 'Receipt Claim Denied',
    contactEmail: 'receipt-claim-denied@example.com',
  });

  await timed('claim-stranger-register', async () => {
    await page.goto('/register');
    await page.getByLabel('Name', { exact: true }).fill('Receipt Claim Stranger');
    await page.getByLabel('Email', { exact: true }).fill(STRANGER_EMAIL);
    await page.getByLabel('Password', { exact: true }).fill(PW);
    await page.getByLabel('Confirm password', { exact: true }).fill(PW);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL('/');
  });

  // The stranger's history is empty of the victim's order.
  await page.goto('/orders/my');
  await expect(page.getByTestId(`order-card-${order.code}`)).toHaveCount(0);

  // The victim's receipt is STILL adoptable-by-proof (card visible while
  // signed OUT) — but a signed-in viewer never sees the rung: the claim
  // already happened-or-cannot for them; no misleading CTA.
  await page.goto(
    `/orders/${order.id}?email=receipt-claim-denied@example.com`,
  );
  await expect(page.getByTestId('receipt-claim')).toHaveCount(0);

  // Log out deterministically: drop the ONE storage key lib/auth hydrates
  // from (foodorder.auth.v1) and reload — the card must then be visible,
  // proving the row is genuinely UNCLAIMED, not just gated by auth state.
  await page.evaluate(() => {
    localStorage.removeItem(['foodorder', 'auth', 'v1'].join('.'));
  });
  await page.reload();
  await expect(page.getByTestId('receipt-claim')).toBeVisible();
});
