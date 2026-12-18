import { DataSource } from 'typeorm';
import { Logger } from '@nestjs/common';
import {
  PendingBacklogObserver,
  pendingBacklogKnobPairWarning,
} from './pending-backlog.observer';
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

/**
 * Phase 27 #2 (session-202 leftover): the age floor only delivers an EARLY
 * warning while it sits STRICTLY BELOW the stale-sweep horizon — at or above
 * it, every order the rule counts is already cancellable, degrading the
 * page into a post-mortem. The pair is compared through the exact resolvers
 * both consumers use per evaluation, so garbage folds to defaults BEFORE the
 * check and the WARN can only name numbers the app evaluates with. The boot
 * hook logs EXACTLY ONE structured warn on a bad pair and NOTHING on a
 * healthy one (zero-or-one is itself the contract).
 */
describe('pendingBacklogKnobPairWarning', () => {
  it('the shipped default pair is quiet (20 < 45) and so is any legal ordering', () => {
    expect(pendingBacklogKnobPairWarning({})).toBeNull();
    expect(
      pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '44', STALE_ORDER_MINUTES: '45' }),
    ).toBeNull();
    expect(pendingBacklogKnobPairWarning({ STALE_ORDER_MINUTES: '90' })).toBeNull();
  });

  it('equality fires: a floor AT the horizon is already a post-mortem', () => {
    const warn = pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '45' });
    expect(warn).toContain('ALERT_PENDING_AGE_MINUTES=45');
    expect(warn).toContain('STALE_ORDER_MINUTES=45');
  });

  it('a fully inverted pair warns naming BOTH resolved numbers', () => {
    const warn = pendingBacklogKnobPairWarning({
      ALERT_PENDING_AGE_MINUTES: '60',
      STALE_ORDER_MINUTES: '15',
    });
    expect(warn).toContain('ALERT_PENDING_AGE_MINUTES=60');
    expect(warn).toContain('STALE_ORDER_MINUTES=15');
  });

  it('each knob alone can break the pair: raising the floor to 45 or tightening the sweep to 15', () => {
    expect(pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '45' })).not.toBeNull();
    const warn = pendingBacklogKnobPairWarning({ STALE_ORDER_MINUTES: '15' });
    expect(warn).toContain('ALERT_PENDING_AGE_MINUTES=20');
    expect(warn).toContain('STALE_ORDER_MINUTES=15');
  });

  it('garbage folds to defaults BEFORE the comparison (only resolved values trip the pair)', () => {
    // both garbage -> defaults 20 < 45 -> quiet
    expect(
      pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: 'ten', STALE_ORDER_MINUTES: 'abc' }),
    ).toBeNull();
    // sweep garbage (-> 45 default) vs explicit floor 60 -> fires naming the RESOLVED 45
    expect(pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '60', STALE_ORDER_MINUTES: '-3' })).toContain(
      'STALE_ORDER_MINUTES=45',
    );
    // age garbage/0 (-> 20 default) vs tight sweep 15 -> fires naming the RESOLVED 20
    expect(pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '0', STALE_ORDER_MINUTES: '15' })).toContain(
      'ALERT_PENDING_AGE_MINUTES=20',
    );
  });

  it('the parser asymmetry is honored: the ALERT floor floors fractions, the SWEEP knob rejects them', () => {
    // 44.7 -> floor() 44 on the alert side, 45 stays integer-default on the sweep side: 44 < 45 quiet
    expect(
      pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '44.7', STALE_ORDER_MINUTES: '45' }),
    ).toBeNull();
    // '44.7' is NOT an integer for the sweep's positiveInt -> resolves to 45; alert 45 -> equality fires
    expect(
      pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '45', STALE_ORDER_MINUTES: '44.7' }),
    ).toContain('STALE_ORDER_MINUTES=45');
  });

  it('names the default pair explicitly in the remedy clause', () => {
    expect(pendingBacklogKnobPairWarning({ ALERT_PENDING_AGE_MINUTES: '99' })).toContain(
      'defaults: 20 < 45',
    );
  });
});

describe('PendingBacklogObserver.onApplicationBootstrap', () => {
  it('an inverted pair logs EXACTLY ONE structured warn naming both values', () => {
    const spy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      setEnv('ALERT_PENDING_AGE_MINUTES', '60');
      setEnv('STALE_ORDER_MINUTES', '15');
      const { observer } = fake(jest.fn(async () => [[{ n: 0 }], 1]));
      observer.onApplicationBootstrap();
      expect(spy).toHaveBeenCalledTimes(1);
      const [msg, fields] = spy.mock.calls[0] as [string, { event?: string }];
      expect(msg).toContain('knob pair INVERTED');
      expect(msg).toContain('ALERT_PENDING_AGE_MINUTES=60');
      expect(msg).toContain('STALE_ORDER_MINUTES=15');
      expect(fields?.event).toBe('pending_backlog_knob_pair_inverted');
    } finally {
      spy.mockRestore();
    }
  });

  it('a healthy pair logs NOTHING (zero-or-one, never a noisy boot)', () => {
    const spy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      setEnv('ALERT_PENDING_AGE_MINUTES', '10');
      setEnv('STALE_ORDER_MINUTES', '90');
      const { observer } = fake(jest.fn(async () => [[{ n: 0 }], 1]));
      observer.onApplicationBootstrap();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
