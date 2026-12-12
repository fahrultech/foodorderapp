import { DataSource } from 'typeorm';
import { PendingBacklogObserver } from './pending-backlog.observer';
import { DEFAULT_ALERT_THRESHOLDS } from '../../ops/alerts';

/**
 * The Phase-26 (session 202) observation supplier: ONE whole-table
 * aged-pending count, never throwing. These specs pin the same three
 * honesty properties the restock observer carries: a successful read
 * carries the count + the resolved age floor, ANY read failure degrades to
 * `backlog: null + storeError: true` (never a fabricated zero, never a
 * rethrow into the caller's request path), and the cutoff handed to the
 * sweep-twin predicate is exactly "now minus the configured age floor" —
 * the number the alert detail names IS the number the count used.
 */

const envRestore: Record<string, string | undefined> = {};
function setEnv(key: string, value: string | undefined) {
  envRestore[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}
afterEach(() => {
  for (const [k, v] of Object.entries(envRestore)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function fake(query: jest.Mock) {
  const dataSource = { manager: { query } } as unknown as DataSource;
  return { observer: new PendingBacklogObserver(dataSource), query };
}

describe('PendingBacklogObserver', () => {
  it('healthy read: carries count + age floor, cutoff = now - ageMinutes (tolerance window)', async () => {
    setEnv('ALERT_PENDING_AGE_MINUTES', '15');
    const before = Date.now();
    const { observer, query } = fake(jest.fn(async () => [[{ n: 2 }], 1]));
    const input = await observer.input();
    expect(input).toEqual({ backlog: 2, ageMinutes: 15 });
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    const cutoff = params[1] as Date;
    const window = before - cutoff.getTime();
    expect(window).toBeGreaterThanOrEqual(14 * 60_000);
    expect(window).toBeLessThanOrEqual(16 * 60_000);
  });

  it('garbage/blank/0 age falls back to the shipped default (never a typo-driven cutoff)', async () => {
    for (const raw of ['ten', '', '0', '-4']) {
      setEnv('ALERT_PENDING_AGE_MINUTES', raw);
      const { observer } = fake(jest.fn(async () => [[{ n: 0 }], 1]));
      const input = await observer.input();
      expect(input).toEqual({
        backlog: 0,
        ageMinutes: DEFAULT_ALERT_THRESHOLDS.pendingAgeMinutes,
      });
    }
  });

  it('a FAILING count degrades to storeError, NEVER throws into the caller', async () => {
    setEnv('ALERT_PENDING_AGE_MINUTES', undefined);
    const { observer } = fake(jest.fn(async () => {
      throw new Error('relation orders missing');
    }));
    await expect(observer.input()).resolves.toEqual({
      backlog: null,
      ageMinutes: DEFAULT_ALERT_THRESHOLDS.pendingAgeMinutes,
      storeError: true,
    });
  });
});
