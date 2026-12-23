/**
 * Session 227 (Phase 32 #2) — the second-courier e2e twin of the driver
 * detail ladder.
 *
 * Session 225 shipped `GET /driver/orders/:id` and pinned the three 404
 * classes (unknown id / foreign assignment / unassigned) BYTE-IDENTICAL in
 * jest and the live smoke. This spec closes the roadmap's remaining claim
 * END TO END THROUGH THE REAL GUARD CHAIN:
 *
 * 1. UI no-oracle: driver A opening courier B's order id renders the SAME
 *    not-found card as an unknown uuid (byte-equal card text, zero detail
 *    anchors either way) — while A's OWN assignment renders the full cards
 *    (non-vacuity control: the 404 verdict comes from the scoping, not from
 *    a dead surface);
 * 2. the wire pair is byte-identical too: foreign 404 body === unknown-uuid
 *    404 body through the live JWT + exact-role guard chain;
 * 3. the cue NEVER fires on the other courier's arrival: driver A's inbox,
 *    WS rung proven, snapshot committed, observer armed — assigning a fresh
 *    order to B inserts ZERO cues (this is the room-scoping witness: a
 *    broadcast regression would cue A on foreign work); B really holds the
 *    order (API witness) so the negative cannot be vacuous. A's OWN
 *    assignment cues (rig-fires control in the same observer window), a
 *    swap-IN from B to A cues legitimately (next-driver wake), and the
 *    subsequent unassign (known order) inserts nothing.
 *
 * How the second courier exists: the app deliberately ships NO role-
 * promotion route, so the fixture uses the session-213 spec-side psql rig
 * (resolution = process DATABASE_URL first, apps/api/.env fallback — the
 * CI step exports the URL for the Playwright line). The row is entirely
 * test-owned: register via the public ladder, flip `role` to the enum's
 * literal, and DELETE it in finally (every user FK is CASCADE/SET NULL, so
 * the removal is total). Pre-clean makes the email idempotent across runs.
 *
 * State honesty: every order CANCELLED in finally ([200,409] family
 * contract); FO-SEED3 NEVER touched; 0 payments (assignment scoping makes
 * the detail/inbox reads payment-irrelevant — session-222 rule); admin.spec
 * '4'-users + '1 drivers' pins run BEFORE this zz-sorted file (session-131)
 * and the throwaway row is deleted in finally, so nothing later in the run
 * ever counts it. Sorts zz-driver-foreign AFTER both detail specs and
 * BEFORE new-job-cue/portal — self-contained + cleaned, no shared state.
 * Fixture costs: 4 order creates, 6 driver assigns, 2 registrations
 * (+2 psql flips, +3 psql deletes), 5 direct-API logins, 2 UI logins.
 */
import { expect, test, type APIRequestContext } from '@playwright/test';
import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import {
  API,
  DEMO_PASS,
  armCueObserver,
  bearer,
  createOrder,
  cueInserts,
  loginToken,
  signInUi,
  warungFixture,
} from '../helpers/fixtures';

const CUE_SELECTOR = '[data-testid="driver-new-job-cue"]';
const UNKNOWN_UUID = '00000000-0000-4000-8000-000000000404';
const COURIER_EMAIL = 'zz-second-courier@example.com';

// --- session-213 spec-side psql rig (resolution precedence + URL via env,
// SQL via stdin: no credential ever reaches a cmdline snapshot). ---------
function dbUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const envFile = path.resolve(process.cwd(), '..', 'apps/api/.env');
  if (!existsSync(envFile)) {
    throw new Error(
      'foreign-404 fixture: no DATABASE_URL in env and no apps/api/.env fallback',
    );
  }
  const match = /^DATABASE_URL=(.*)$/m.exec(readFileSync(envFile, 'utf8'));
  if (!match) throw new Error('foreign-404 fixture: apps/api/.env carries no DATABASE_URL');
  return match[1].trim().replace(/^["']|["']$/g, '');
}

function psql(sql: string): string {
  // -t (tuples-only) on top of session-213's -q -A: the bare -A shape
  // prints a SELECT's column header and its "(N rows)" footer, which would
  // ride into the flip witness below. -q keeps DML tags off.
  return execSync('psql -X -q -t -A -f - "$FOOD_DB_URL"', {
    input: sql,
    encoding: 'utf8',
    env: { ...process.env, FOOD_DB_URL: dbUrl() },
  }).trim();
}

// --- family API legs -----------------------------------------------------

async function assignDriver(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
  driverId: string | null,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/driver`,
    { headers: bearer(ownerToken), data: { driverId } },
  );
  expect(res.status(), await res.text()).toBe(200);
}

async function cancelOrder(
  request: APIRequestContext,
  ownerToken: string,
  restaurantId: string,
  orderId: string,
): Promise<void> {
  const res = await request.patch(
    `${API}/restaurants/${restaurantId}/orders/${orderId}/status?status=cancelled`,
    { headers: bearer(ownerToken), data: {} },
  );
  expect([200, 409]).toContain(res.status());
}

/** Token subject uuid (/auth/me answers id — session-220 idiom). */
async function accountOf(request: APIRequestContext, token: string): Promise<string> {
  const res = await request.get(`${API}/auth/me`, { headers: bearer(token) });
  expect(res.status(), await res.text()).toBe(200);
  const id = (await res.json()).id as string;
  expect(id).toBeTruthy();
  return id;
}

/** Register the throwaway courier through the PUBLIC ladder, flip the role
 *  on the DB row (no promotion route exists BY DESIGN), then log in fresh —
 *  the role rides the JWT issued AFTER the flip. Returns its token + id. */
async function registerCourier(request: APIRequestContext): Promise<{ token: string; id: string }> {
  // Idempotent pre-clean: an aborted earlier run could leave the row.
  psql(`DELETE FROM users WHERE email = '${COURIER_EMAIL}';`);
  const reg = await request.post(`${API}/auth/register`, {
    data: { name: 'Second Courier', email: COURIER_EMAIL, password: DEMO_PASS },
  });
  expect(reg.status(), await reg.text()).toBe(201);
  const flipped = psql(
    `UPDATE users SET role = 'driver' WHERE email = '${COURIER_EMAIL}'; ` +
      `SELECT role FROM users WHERE email = '${COURIER_EMAIL}';`,
  );
  expect(flipped).toBe('driver');
  const token = await loginToken(request, COURIER_EMAIL);
  const id = await accountOf(request, token);
  return { token, id };
}

/** The detail read for a token — status + raw body (byte-compare witness). */
async function detailRead(
  request: APIRequestContext,
  token: string,
  orderId: string,
): Promise<{ status: number; body: string }> {
  const res = await request.get(`${API}/driver/orders/${orderId}`, {
    headers: bearer(token),
  });
  return { status: res.status(), body: await res.text() };
}

test.describe('second-courier foreign-404 twin (session 227)', () => {
  test('courier B\'s order answers A with the SAME card as an unknown uuid, A\'s own renders (no-oracle end to end)', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const driverA = await accountOf(request, driverToken);
    const courierB = await registerCourier(request);
    const fx = await warungFixture(request);

    const mine = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Foreign Courier A',
      contactEmail: 'foreign-courier-a@example.com',
    });
    const foreign = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Foreign Courier B',
      contactEmail: 'foreign-courier-b@example.com',
    });
    try {
      await assignDriver(request, ownerToken, fx.restaurantId, mine.id, driverA);
      await assignDriver(request, ownerToken, fx.restaurantId, foreign.id, courierB.id);

      // Witness the foreign assignment is REAL (else the 404 twin could be
      // a vacuous "nobody owns this" pass): B reads its own detail 200.
      const bOwn = await detailRead(request, courierB.token, foreign.id);
      expect(bOwn.status, bOwn.body).toBe(200);
      expect(JSON.parse(bOwn.body).code).toBe(foreign.code);

      // A's ladder: own 200, foreign 404, unknown 404 — foreign and unknown
      // bodies byte-identical (the no-oracle pair through the live guards).
      const aOwn = await detailRead(request, driverToken, mine.id);
      expect(aOwn.status, aOwn.body).toBe(200);
      expect(JSON.parse(aOwn.body).code).toBe(mine.code);
      const aForeign = await detailRead(request, driverToken, foreign.id);
      expect(aForeign.status).toBe(404);
      expect(JSON.parse(aForeign.body).error.code).toBe('NOT_FOUND');
      const aUnknown = await detailRead(request, driverToken, UNKNOWN_UUID);
      expect(aUnknown.status).toBe(404);
      expect(aUnknown.body).toBe(aForeign.body);

      // UI: A's OWN detail renders the full cards (non-vacuity control —
      // the not-found verdict below comes from scoping, not a dead page).
      await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
      await page.goto(`/driver/${mine.id}`);
      await expect(page.getByTestId('driver-detail-code')).toContainText(mine.code, {
        timeout: 15_000,
      });

      // UI: B's id answers A with the honest not-found card...
      await page.goto(`/driver/${foreign.id}`);
      const notfound = page.getByTestId('driver-detail-notfound');
      await expect(notfound).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('driver-detail-code')).toHaveCount(0);
      const foreignCard = (await notfound.innerText()).trim();

      // ...the unknown uuid answers with the IDENTICAL card (a UI cannot
      // render a distinction the API deliberately hides).
      await page.goto(`/driver/${UNKNOWN_UUID}`);
      await expect(notfound).toBeVisible({ timeout: 15_000 });
      expect((await notfound.innerText()).trim()).toBe(foreignCard);
      await expect(page.getByTestId('driver-detail-code')).toHaveCount(0);
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, mine.id);
      await cancelOrder(request, ownerToken, fx.restaurantId, foreign.id);
      psql(`DELETE FROM users WHERE email = '${COURIER_EMAIL}';`);
    }
  });

  test('B\'s arrival cues NOTHING on A\'s armed inbox; A\'s own arrival cues the same rig (room scoping)', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const demoToken = await loginToken(request, 'demo@foodorder.app');
    const ownerToken = await loginToken(request, 'owner@foodorder.app');
    const driverToken = await loginToken(request, 'driver@foodorder.app');
    const driverA = await accountOf(request, driverToken);
    const courierB = await registerCourier(request);
    const fx = await warungFixture(request);

    await signInUi(page, 'driver@foodorder.app', { goto: '/login?next=/driver' });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Driver deliveries' }),
    ).toBeVisible();
    const pill = page.locator('[data-feed-transport]');
    await expect(pill).toHaveAttribute('data-feed-transport', 'ws', { timeout: 10_000 });
    // Snapshot-committed anchor (session-220): the cue gate needs a LOADED
    // inbox page before any first-appearance verdict is honest.
    await expect(page.getByTestId('driver-order-FO-SEED3')).toBeVisible({ timeout: 10_000 });
    await armCueObserver(page, CUE_SELECTOR);

    const toB = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Cue Foreign Tester',
      contactEmail: 'cue-foreign@example.com',
    });
    const toA = await createOrder(request, fx, {
      token: demoToken,
      customerName: 'Cue Own Tester',
      contactEmail: 'cue-own@example.com',
    });
    try {
      // created-unassigned sends NOTHING to any driver room.
      await page.waitForTimeout(1_500);
      expect(await page.getByTestId('driver-new-job-cue').count()).toBe(0);
      expect(await cueInserts(page)).toBe(0);

      // FOREIGN arrival: zero cue inserts on A's page (the room-scoping
      // witness — a broadcast regression would insert here).
      await assignDriver(request, ownerToken, fx.restaurantId, toB.id, courierB.id);
      await page.waitForTimeout(2_000);
      expect(await page.getByTestId('driver-new-job-cue').count()).toBe(0);
      expect(await cueInserts(page)).toBe(0);
      // ...and B really holds it (negatives above are not vacuous).
      const bHolds = await detailRead(request, courierB.token, toB.id);
      expect(bHolds.status, bHolds.body).toBe(200);

      // RIG-FIRES CONTROL in the same window: A's own arrival cues.
      await assignDriver(request, ownerToken, fx.restaurantId, toA.id, driverA);
      const cue = page.getByTestId('driver-new-job-cue');
      await expect(cue).toBeVisible({ timeout: 5_000 });
      await expect(cue).toHaveAttribute('data-order-code', toA.code);
      expect(await cueInserts(page)).toBe(1);

      // Swap-IN (B -> A): the next-driver wake IS for an order absent from
      // A's snapshot — a legitimate arrival, cue re-arms to it (session-220
      // contract: replace, never stack).
      await assignDriver(request, ownerToken, fx.restaurantId, toB.id, driverA);
      await expect(cue).toHaveAttribute('data-order-code', toB.code, { timeout: 5_000 });
      expect(await page.getByTestId(`driver-order-${toB.code}`)).toBeVisible({ timeout: 5_000 });

      // Known-order unassign NEVER cues: drain the advertised window first
      // (so a still-visible row cannot confuse the instant snapshots), then
      // the observer delta must stay frozen across the wake A receives.
      const dismissMs = Number(await cue.getAttribute('data-dismiss-ms'));
      expect(Number.isFinite(dismissMs)).toBeTruthy();
      await expect(cue).toBeHidden({ timeout: dismissMs + 3_000 });
      const before = await cueInserts(page);
      await assignDriver(request, ownerToken, fx.restaurantId, toB.id, null);
      await expect(page.getByTestId(`driver-order-${toB.code}`)).toBeHidden({ timeout: 5_000 });
      await page.waitForTimeout(1_500);
      expect(await cueInserts(page)).toBe(before);
      expect(await page.getByTestId('driver-new-job-cue').count()).toBe(0);
    } finally {
      await cancelOrder(request, ownerToken, fx.restaurantId, toA.id);
      await cancelOrder(request, ownerToken, fx.restaurantId, toB.id);
      psql(`DELETE FROM users WHERE email = '${COURIER_EMAIL}';`);
    }
  });
});
