import { expect, test } from '@playwright/test';
import {
  PUSH_ENDPOINT,
  PUSH_PUBLIC_KEY,
  installSignedInPushBrowser,
} from '../helpers/push-fake';

// Session 192: the fake-push browser harness + tokens moved to
// e2e/helpers/push-fake.ts (ONE source) so the zz-mixed-busy-focus bell
// legs ride the identical stub. ENDPOINT/PUBLIC_KEY are re-exported from
// there; the route interception below keeps its original shape.
const API_ORIGIN = 'http://localhost:4000';
const ENDPOINT = PUSH_ENDPOINT;
const PUBLIC_KEY = PUSH_PUBLIC_KEY;

test('signed-in user opts in and out of browser notifications from a gesture', async ({ page }) => {
  await installSignedInPushBrowser(page);

  const writes: Array<{ method: string; body: any }> = [];
  await page.route(`${API_ORIGIN}/api/users/me/favorites`, (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route(`${API_ORIGIN}/api/notifications/push/**`, async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname.endsWith('/config')) {
      await route.fulfill({ json: { enabled: true, publicKey: PUBLIC_KEY } });
      return;
    }
    writes.push({ method: request.method(), body: request.postDataJSON() });
    await route.fulfill({ json: request.method() === 'DELETE' ? { removed: true } : { subscribed: true } });
  });

  await page.goto('/');
  await expect(page.getByText('Push Customer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enable notifications' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__pushCalls.permission)).toBe(0);

  await page.getByRole('button', { name: 'Enable notifications' }).click();
  await expect(page.getByRole('button', { name: 'Disable notifications' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__pushCalls.permission)).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as any).__pushCalls.subscribe)).toBe(1);
  expect(writes).toEqual([
    {
      method: 'POST',
      body: { endpoint: ENDPOINT, keys: { p256dh: 'p256dh-e2e', auth: 'auth-e2e' } },
    },
  ]);

  await page.getByRole('button', { name: 'Disable notifications' }).click();
  await expect(page.getByRole('button', { name: 'Enable notifications' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__pushCalls.unsubscribe)).toBe(1);
  expect(writes.at(-1)).toEqual({ method: 'DELETE', body: { endpoint: ENDPOINT } });

  await page.getByRole('button', { name: 'Enable notifications' }).click();
  await expect(page.getByRole('button', { name: 'Disable notifications' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__pushCalls.unsubscribe)).toBe(2);
  expect(writes.at(-1)).toEqual({ method: 'DELETE', body: { endpoint: ENDPOINT } });
});
