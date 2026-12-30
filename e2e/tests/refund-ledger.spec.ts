import { expect, test, type Page } from '@playwright/test';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  API,
  bearer,
  createOrder,
  loginToken,
  payOrder,
  signInUi,
  WEB,
  warungFixture,
} from '../helpers/fixtures';
import { issueReceiptToken } from '../helpers/receipt-token';

/**
 * Phase 38 #4 — the customer-side refund ledger on the receipt.
 *
 * The append-only payment_refunds trail (session 40) was ADMIN-only; the
 * receipt ladder (owner bearer / guest-order bearer / contactEmail / rt)
 * now unlocks it too, and the panel lists per-refund amounts + dates under
 * the existing accumulated-refund note. Pinned here:
 *  - signed-in customer: partial refund → note ($5.00) + ONE ledger entry;
 *  - the ID-locale rendering of the same entry (byte-stable substrings);
 *  - EMPTY LEDGER RENDERS NOTHING: the audit rows are deleted straight from
 *    the DB (test-owned payment id — session 213 spec-side psql rig), the
 *    accumulated note stays, the ledger disappears — no empty-state lie;
 *  - guest rt leg: the trail rides the same magic-link capability the
 *    panel already pays with (GUEST order tier).
 *
 * Orders/amounts ride the Warung fixture: one Nasi Goreng = $21.00 total,
 * a 500c refund leaves $16.00 captured. Money POSTs stay few (the payments
 * bucket is raised to 100/min by the e2e boot env).
 */

function dbUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.resolve(process.cwd(), '..', 'apps/api/.env');
  if (!existsSync(envFile)) {
    throw new Error('refund-ledger fixture: no DATABASE_URL in env and no apps/api/.env fallback');
  }
  const match = /^DATABASE_URL=(.*)$/m.exec(readFileSync(envFile, 'utf8'));
  if (!match) throw new Error('refund-ledger fixture: apps/api/.env carries no DATABASE_URL');
  return match[1].trim().replace(/^["']|["']$/g, '');
}

function psql(sql: string): string {
  // URL via env, SQL via stdin — no credential reaches a cmdline snapshot.
  // -t (tuples-only, session-227): bare -q -A wraps value witnesses in a
  // column header + "(1 row)" footer, so toBe('0') would die on 'count'.
  return execSync('psql -X -q -t -A -f - "$FOOD_DB_URL"', {
    input: sql,
    encoding: 'utf8',
    env: { ...process.env, FOOD_DB_URL: dbUrl() },
  }).trim();
}

async function refundAdmin(
  request: Parameters<typeof payOrder>[0],
  adminToken: string,
  paymentId: string,
  amountCents: number,
) {
  const res = await request.post(`${API}/payments/${paymentId}/refund`, {
    data: { amountCents },
    headers: bearer(adminToken),
  });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as { refundedCents: number; status: string };
}

async function succeededPaymentId(
  request: Parameters<typeof payOrder>[0],
  token: string,
  orderId: string,
): Promise<string> {
  const res = await request.get(`${API}/orders/${orderId}/payments`, {
    headers: bearer(token),
  });
  expect(res.status(), await res.text()).toBe(200);
  const rows = (await res.json()) as Array<{ id: string; status: string }>;
  const paid = rows.find((r) => r.status === 'succeeded');
  expect(paid, 'fixture: a succeeded payment row').toBeTruthy();
  return paid!.id;
}

test('signed-in customer sees the refund ledger under the accumulated note — and NOTHING when the trail is empty', async ({
  page,
  request,
}) => {
  const fx = await warungFixture(request);
  const demo = await loginToken(request, 'demo@foodorder.app');
  // DEMO-OWNED order (bearer-created): the signed-in receipt view needs a
  // rung the panel actually has — an anonymous guest order stays
  // invisible to a signed-in non-owner (the session-76 receipt ladder).
  const order = await createOrder(request, fx, {
    contactEmail: 'refund-e2e@example.com',
    token: demo,
  });
  await payOrder(request, demo, order.id);
  const paymentId = await succeededPaymentId(request, demo, order.id);
  const admin = await loginToken(request, 'admin@foodorder.app');
  const after = await refundAdmin(request, admin, paymentId, 500);
  expect(after).toMatchObject({ refundedCents: 500, status: 'succeeded' });

  await signInUi(page, 'demo@foodorder.app', { goto: '/login' });
  await page.goto(`${WEB}/orders/${order.id}`);

  await test.step('note + one ledger entry (EN)', async () => {
    await expect(page.getByTestId('payment-paid')).toBeVisible();
    await expect(page.getByTestId('payment-partial-refund')).toContainText('$5.00');
    await expect(page.getByTestId('payment-refund-ledger')).toBeVisible();
    const entries = page.getByTestId('payment-refund-entry');
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toContainText('$5.00');
    // The accumulated note above the ledger is the SAME number — the trail
    // explains the total, it never contradicts it.
    await expect(entries.first()).toContainText('refunded on');
  });

  await test.step('ID locale renders the same entry', async () => {
    await page.context().addCookies([{ name: 'locale', value: 'id', url: WEB }]);
    await page.reload();
    await expect(page.getByTestId('payment-refund-entry')).toHaveCount(1);
    await expect(page.getByTestId('payment-refund-entry').first()).toContainText('$5.00');
    await expect(page.getByTestId('payment-refund-entry').first()).toContainText('dikembalikan pada');
    await page.context().addCookies([{ name: 'locale', value: 'en', url: WEB }]);
  });

  await test.step('EMPTY ledger renders NOTHING (note stays, no empty-state lie)', async () => {
    // Test-owned payment id only — legacy rows would look like refunds with
    // no trail; deleting OUR trail row proves the render gate exactly.
    psql(`DELETE FROM payment_refunds WHERE "paymentId" = '${paymentId}';`);
    expect(psql(`SELECT count(*) FROM payment_refunds WHERE "paymentId" = '${paymentId}';`)).toBe('0');
    await page.reload();
    await expect(page.getByTestId('payment-partial-refund')).toBeVisible();
    await expect(page.getByTestId('payment-refund-ledger')).toHaveCount(0);
    await expect(page.getByTestId('payment-refund-entry')).toHaveCount(0);
  });
});

test('guest receipt via rt lists the trail on its own capability', async ({ page, request }) => {
  const fx = await warungFixture(request);
  const order = await createOrder(request, fx, {
    contactEmail: 'refund-rt-e2e@example.com',
  });
  const rt = issueReceiptToken(order.id);
  // The panel pays this guest order on the rt rung — mirror it over the API.
  const intent = await request.post(`${API}/payments?rt=${encodeURIComponent(rt)}`, {
    data: { orderId: order.id },
  });
  expect(intent.status(), await intent.text()).toBe(201);
  const { id: paymentId } = (await intent.json()) as { id: string };
  const cap = await request.post(`${API}/payments/${paymentId}/capture?rt=${encodeURIComponent(rt)}`);
  expect(cap.status()).toBe(200);
  const admin = await loginToken(request, 'admin@foodorder.app');
  await refundAdmin(request, admin, paymentId, 300);

  await page.goto(`${WEB}/orders/${order.id}?rt=${encodeURIComponent(rt)}`);
  await expect(page.getByTestId('payment-paid')).toBeVisible();
  await expect(page.getByTestId('payment-refund-ledger')).toBeVisible();
  await expect(page.getByTestId('payment-refund-entry')).toHaveCount(1);
  await expect(page.getByTestId('payment-refund-entry').first()).toContainText('$3.00');
});
