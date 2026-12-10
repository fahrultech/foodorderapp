import type { Page } from '@playwright/test';

/**
 * Shared fake-push browser harness (lives here since session 192 — the
 * busy-focused bell legs needed the same signed-in stub the functional
 * push spec ships; that spec is the source of truth for the shape).
 *
 * Installs a localStorage auth stub plus window.PushManager /
 * Notification / navigator.serviceWorker fakes, and counts the three
 * browser-side call sites on `window.__pushCalls` so legs can assert
 * "one permission gesture, one subscribe" independently of the network.
 */

export const PUSH_AUTH_KEY = ['foodorder', 'auth', 'v1'].join('.');
export const PUSH_ENDPOINT = 'https://push.example.test/e2e-browser';
export const PUSH_PUBLIC_KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa40HI80E4K4mYHhVYZZFQTmGqZ6M2r9vKAjwR5_jkn7hqE8w7LJ3W6xG0w8oE';

export async function installSignedInPushBrowser(page: Page): Promise<void> {
  await page.addInitScript(
    ({ authKey, endpoint }) => {
      localStorage.setItem(
        authKey,
        JSON.stringify({
          access_token: 'e2e-access',
          refresh_token: 'e2e-refresh',
          expires_at: Date.now() + 60 * 60 * 1000,
          user: {
            id: '00000000-0000-4000-8000-000000000001',
            email: 'push@foodorder.test',
            name: 'Push Customer',
            phone: null,
            address: null,
            role: 'customer',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      );

      let subscription: any = null;
      const calls = { permission: 0, subscribe: 0, unsubscribe: 0 };
      const makeSubscription = () => ({
        endpoint,
        toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-e2e', auth: 'auth-e2e' } }),
        unsubscribe: async () => {
          calls.unsubscribe += 1;
          subscription = null;
          return true;
        },
      });
      const registration = {
        pushManager: {
          getSubscription: async () => subscription,
          subscribe: async () => {
            calls.subscribe += 1;
            subscription = makeSubscription();
            return subscription;
          },
        },
      };

      Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
      Object.defineProperty(window, 'Notification', {
        configurable: true,
        value: {
          permission: 'default',
          requestPermission: async () => {
            calls.permission += 1;
            return 'granted';
          },
        },
      });
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          register: async () => registration,
          getRegistration: async () => registration,
          ready: Promise.resolve(registration),
        },
      });
      (window as any).__pushCalls = calls;
    },
    { authKey: PUSH_AUTH_KEY, endpoint: PUSH_ENDPOINT },
  );
}
