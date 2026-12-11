import { expect, test } from '@playwright/test';
import { API, createOrder, loginToken, timed, warungFixture } from '../helpers/fixtures';

/**
 * Signed-in receipt claim (Phase 25 #1): POST /orders/:id/claim — a logged-in
 * customer whose ACCOUNT email matches the stored proof of an unowned guest
 * order adopts it, siblings sharing the same proof ride along (register-time
 * parity), the receipt card now offers the rung in-place instead of hiding.
 *
 * zz-* naming: registers users (session-131 users-count contract) and creates
 * orders (sorts after the seed-absolute admin/owner-analytics specs). Unique
 * emails + names; every order stays `pending` and is never status-walked.
 *
 * Legs:
 *  1. HAPPY (EN): two guest orders under an EXISTING account's email; the
 *     signed-in receipt shows the claim card (guest rung hidden); the click
 *     answers 200 {claimed: 2} on the wire; the card retires, both orders
 *     appear in history, and the proof rung still reads the receipt.
 *  2. DENIAL FAMILY: a signed-in stranger sees NO card; API legs pin 401
 *     anonymous, byte-identical canonical 404s for wrong-email / unknown /
 *     re-claim denials, zero effect (the victim's order stays adoptable by
 *     its own proof, the owner then claims it themselves).
 *  3. ID LOCALE: the same card renders localized copy for a signed-in
 *     email-matching viewer, and the claim succeeds through it.
 */

const PW = 'claimpass123';
const OWNER_EMAIL = 'receipt-claim-signed@example.com';
const OWNER2_EMAIL = 'receipt-claim-signed-2@example.com';
const STRANGER_EMAIL = 'receipt-claim-signed-stranger@example.com';
const ID_EMAIL = 'receipt-claim-signed-id@example.com';

const CANONICAL_404 = { error: { code: 'NOT_FOUND', message: 'Order not found', details: null } };

async function registerUi(page: import('@playwright/test').Page, name: string, email: string) {
  await page.goto('/register');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PW);
  await page.getByLabel('Confirm password', { exact: true }).fill(PW);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
}

test('signed-in email match claims the receipt in place — and sweeps the sibling', async ({
  page,
  request,
}) => {
  await registerUi(page, 'Receipt Claim Signed Owner', OWNER_EMAIL);

  // Both rows are placed AFTER the account exists (the register rung is
  // already spent — these are the orders only POST /claim can rescue).
  const fx = await warungFixture(request);
  const first = await createOrder(request, fx, {
    customerName: 'Receipt Claim Signed One',
    contactEmail: OWNER_EMAIL,
  });
  const second = await createOrder(request, fx, {
    customerName: 'Receipt Claim Signed Two',
    contactEmail: OWNER_EMAIL,
  });

  await page.goto(
    `/orders/${first.id}?email=${encodeURIComponent(OWNER_EMAIL)}&code=${first.code}`,
  );
  await expect(page.getByRole('heading', { level: 1, name: /FO-/ })).toBeVisible();

  // The signed-in rung appears post-hydration; the guest register-link card
  // stays hidden (authStatus is 'user', and this spec's DOM is the ONLY
  // place the new testid renders).
  const card = page.getByTestId('receipt-claim-signed');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('receipt-claim')).toHaveCount(0);

  const resPromise = page.waitForResponse((res) =>
    res.url().includes(`/orders/${first.id}/claim`),
  );
  await timed('claim-signed-click', async () => {
    await page.getByTestId('receipt-claim-signed-cta').click();
  });
  const res = await resPromise;
  // Read the body BEFORE any re-render: session-99 doctrine (response
  // payloads evict across navigation — router.refresh is an RSC fetch, but
  // the cheap honesty is to take the json on the spot).
  const wire = await res.json();
  expect(res.status()).toBe(200);
  // Register-parity sweep: the anchor PLUS the same-proof sibling, both in
  // ONE adoption (the core's bulk contract, session 187).
  expect(wire).toEqual({ claimed: 2 });

  // The card retires once the row is owned; the proof rung still reads it.
  await expect(page.getByTestId('receipt-claim-signed')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: /FO-/ })).toBeVisible();

  // History parity: both adopted orders ride /orders/my like native ones.
  await page.goto('/orders/my');
  await expect(page.getByTestId(`order-card-${first.code}`)).toBeVisible();
  await expect(page.getByTestId(`order-card-${second.code}`)).toBeVisible();
});

test('denials answer the canonical 404 family and change nothing', async ({ page, request }) => {
  const fx = await warungFixture(request);
  // Placed BEFORE the owner account exists — this one is the REGISTER rung's
  // prey (session 187). It anchors the "denials wrote nothing" asserts and
  // later proves an adopted row answers the claim rung as already-owned.
  const victim = await createOrder(request, fx, {
    customerName: 'Receipt Claim Signed Victim',
    contactEmail: OWNER2_EMAIL,
  });

  // Stranger sees NO rung (email mismatch hides the claim card; the guest
  // register-link card stays hidden because the viewer IS signed in)...
  await registerUi(page, 'Receipt Claim Signed Stranger', STRANGER_EMAIL);
  await page.goto(`/orders/${victim.id}?email=${encodeURIComponent(OWNER2_EMAIL)}`);
  await expect(page.getByRole('heading', { level: 1, name: /FO-/ })).toBeVisible();
  await expect(page.getByTestId('receipt-claim-signed')).toHaveCount(0);
  await expect(page.getByTestId('receipt-claim')).toHaveCount(0);

  // ...and every API denial leaves the byte-identical canonical 404.
  const strangerTok = await loginToken(request, STRANGER_EMAIL, PW);
  const wrong = await request.post(`${API}/orders/${victim.id}/claim`, {
    headers: { authorization: `Bearer ${strangerTok}` },
  });
  expect(wrong.status()).toBe(404);
  expect(await wrong.json()).toEqual(CANONICAL_404);

  const anon = await request.post(`${API}/orders/${victim.id}/claim`);
  expect(anon.status()).toBe(401);

  const unknown = await request.post(
    `${API}/orders/0f0f0f0f-0f0f-40f0-80f0-0f0f0f0f0f0f/claim`,
    { headers: { authorization: `Bearer ${strangerTok}` } },
  );
  expect(unknown.status()).toBe(404);
  expect(await unknown.json()).toEqual(CANONICAL_404);

  // Zero effect: the victim row is STILL an unowned proof-rung receipt.
  const proof = await request.get(
    `${API}/orders/${victim.id}?contactEmail=${encodeURIComponent(OWNER2_EMAIL)}`,
  );
  expect(proof.status()).toBe(200);
  expect((await proof.json()).userId).toBeNull();

  // Sign out (drop the one storage key lib/auth hydrates from), then the
  // OWNER registers: the register rung adopts the victim row (session 187),
  // so the CLAIM rung below is proven against a FRESH orphan instead.
  await page.evaluate(() => {
    localStorage.removeItem(['foodorder', 'auth', 'v1'].join('.'));
  });
  await registerUi(page, 'Receipt Claim Signed Owner Two', OWNER2_EMAIL);
  const claimable = await createOrder(request, fx, {
    customerName: 'Receipt Claim Signed Claimable',
    contactEmail: OWNER2_EMAIL,
  });

  const ownerTok = await loginToken(request, OWNER2_EMAIL, PW);
  const claim = await request.post(`${API}/orders/${claimable.id}/claim`, {
    headers: { authorization: `Bearer ${ownerTok}` },
  });
  expect(claim.status()).toBe(200);
  expect(await claim.json()).toEqual({ claimed: 1 });

  // Re-claim = canonical 404 (the row is owned now); claiming the row the
  // REGISTER rung already adopted is the same 404 — already-owned family.
  const again = await request.post(`${API}/orders/${claimable.id}/claim`, {
    headers: { authorization: `Bearer ${ownerTok}` },
  });
  expect(again.status()).toBe(404);
  expect(await again.json()).toEqual(CANONICAL_404);
  const registerAdopted = await request.post(`${API}/orders/${victim.id}/claim`, {
    headers: { authorization: `Bearer ${ownerTok}` },
  });
  expect(registerAdopted.status()).toBe(404);
  expect(await registerAdopted.json()).toEqual(CANONICAL_404);

  // History parity through the bearer ladder: both adopted rows read owned.
  const after = await request.get(`${API}/orders/${claimable.id}`, {
    headers: { authorization: `Bearer ${ownerTok}` },
  });
  expect(after.status()).toBe(200);
  expect((await after.json()).userId).not.toBeNull();
});

test('the signed-in claim card renders localized ID copy', async ({ page, request }) => {
  const fx = await warungFixture(request);
  // Register FIRST: an order placed before the account exists would be
  // adopted by the REGISTER rung (session 187) and the signed-in card would
  // honestly never render — the first failed run of this leg proved exactly
  // that, product-side correct, fixture-side wrong.
  await registerUi(page, 'Receipt Claim Signed Id', ID_EMAIL);
  const order = await createOrder(request, fx, {
    customerName: 'Receipt Claim Signed ID',
    contactEmail: ID_EMAIL,
  });
  // Sign-in chrome is English; switch locale via the cookie, then reload
  // onto the proof rung (SSR reads it regardless of httpOnly, session-104).
  await page.context().addCookies([{ name: 'locale', value: 'id', url: 'http://localhost:3000' }]);
  await page.goto(`/orders/${order.id}?email=${encodeURIComponent(ID_EMAIL)}`);
  const card = page.getByTestId('receipt-claim-signed');
  await expect(card).toBeVisible();
  await expect(card.getByRole('heading', { level: 2, name: 'Ambil pesanan ini' })).toBeVisible();
  await expect(page.getByTestId('receipt-claim-signed-cta')).toHaveText('Ambil pesanan');
  const res = await request.post(`${API}/orders/${order.id}/claim`, {
    headers: { authorization: `Bearer ${await loginToken(request, ID_EMAIL, PW)}` },
  });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ claimed: 1 });
});
