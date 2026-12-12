import {
  DEFAULT_CANCEL_ROLLUP_DAYS,
  MAX_CANCEL_ROLLUP_DAYS,
  MIN_CANCEL_ROLLUP_DAYS,
  resolveCancelRollupDays,
  rollupCancelReasons,
  shapeCancelRollup,
} from './cancel-reason-rollup';
import type { Repository } from 'typeorm';
import type { Order } from './order.entity';

/**
 * Unit pins for the shared DI-free cancel-reason rollup helper
 * (roadmap Phase 26 #1). The QB fake records EVERY call, so "one batched
 * statement, join-free" is an executable claim, not a comment. The live
 * wire (real driver row shapes, window arithmetic against now()) is proven
 * by the session's live smoke; the eager-items opt-out rule is why a
 * QueryBuilder — never repo.find/count — is the only read here.
 */

const D1 = new Date('2026-12-11T09:00:00.000Z');
const D2 = new Date('2026-12-10T08:00:00.000Z');

function fakeQb(rows: unknown[]) {
  const calls: string[] = [];
  const qb: any = {
    select: jest.fn((...a: unknown[]) => {
      calls.push(`select:${JSON.stringify(a)}`);
      return qb;
    }),
    addSelect: jest.fn((...a: unknown[]) => {
      calls.push(`addSelect:${JSON.stringify(a)}`);
      return qb;
    }),
    where: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push(`where:${sql}`);
      (qb as any).__params = { ...((qb as any).__params ?? {}), ...(params ?? {}) };
      return qb;
    }),
    andWhere: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push(`andWhere:${sql}`);
      (qb as any).__params = { ...((qb as any).__params ?? {}), ...(params ?? {}) };
      return qb;
    }),
    groupBy: jest.fn((expr: string) => {
      calls.push(`groupBy:${expr}`);
      return qb;
    }),
    getRawMany: jest.fn(async () => rows),
  };
  return { qb, calls };
}

function fakeRepo(rows: unknown[]) {
  const { qb, calls } = fakeQb(rows);
  const repo = { createQueryBuilder: jest.fn(() => qb) };
  return { repo: repo as unknown as Repository<Order>, qb, calls };
}

describe('resolveCancelRollupDays (closed-range guard for direct callers)', () => {
  it('maps every unset shape to the 30-day default', () => {
    expect(resolveCancelRollupDays(undefined)).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(null)).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays('')).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays('   ')).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    // Junk never reaches an unbounded scan: NaN/Infinity/booleans fall back.
    expect(resolveCancelRollupDays('abc')).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(Number.NaN)).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(Number.POSITIVE_INFINITY)).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(true)).toBe(DEFAULT_CANCEL_ROLLUP_DAYS);
  });

  it('clamps into [1, 365] and rounds fractionals toward the nearer bound', () => {
    expect(resolveCancelRollupDays('14')).toBe(14);
    expect(resolveCancelRollupDays(2.7)).toBe(3);
    expect(resolveCancelRollupDays(0)).toBe(MIN_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(-5)).toBe(MIN_CANCEL_ROLLUP_DAYS);
    expect(resolveCancelRollupDays(9999)).toBe(MAX_CANCEL_ROLLUP_DAYS);
    // The clamp range mirrors the DTO bounds exactly.
    expect(MIN_CANCEL_ROLLUP_DAYS).toBe(1);
    expect(MAX_CANCEL_ROLLUP_DAYS).toBe(365);
  });
});

describe('shapeCancelRollup (pure row normalizer)', () => {
  it('honestly empties: no rows -> total 0, items [], echoed window', () => {
    expect(shapeCancelRollup([], 30)).toEqual({
      windowDays: 30,
      cancelledTotal: 0,
      items: [],
    });
  });

  it('normalizes bigint counts, Date instants, and keeps the NULL bucket', () => {
    const shaped = shapeCancelRollup(
      [
        { code: null, cnt: '1', latest: D2 },
        { code: 'out_of_stock', cnt: '2', latest: D1 },
        { code: 'customer_request', cnt: '1', latest: D2 },
      ],
      60,
    );
    expect(shaped.windowDays).toBe(60);
    // SUM(items) === cancelledTotal — the NULL bucket is counted too.
    expect(shaped.cancelledTotal).toBe(4);
    expect(shaped.items).toEqual([
      { code: 'out_of_stock', count: 2, lastCancelledAt: D1.toISOString() },
      // count tie: code ASC, the NULL bucket last among equals.
      { code: 'customer_request', count: 1, lastCancelledAt: D2.toISOString() },
      { code: null, count: 1, lastCancelledAt: D2.toISOString() },
    ]);
  });

  it('count is the PRIMARY order key: a bigger NULL bucket leads', () => {
    const shaped = shapeCancelRollup(
      [
        { code: 'other', cnt: '3', latest: D1 },
        { code: null, cnt: '7', latest: D2 },
      ],
      30,
    );
    expect(shaped.items.map((i) => i.code)).toEqual([null, 'other']);
  });

  it('accepts string instants from the driver and never fabricates an absent one', () => {
    const shaped = shapeCancelRollup(
      [
        { code: 'other', cnt: 1, latest: '2026-12-01T00:00:00.000Z' },
        { code: 'other', cnt: 1, latest: null },
      ],
      30,
    );
    expect(shaped.items[0].lastCancelledAt).toBe('2026-12-01T00:00:00.000Z');
    // Live SQL cannot yield this row (the window predicate excludes NULL
    // cancelledAt) — the helper stays honest instead of inventing a value.
    expect(shaped.items[1].lastCancelledAt).toBeNull();
  });
});

describe('rollupCancelReasons (ONE batched join-free GROUP BY)', () => {
  it('scoped (owner rung): single getRawMany, restaurant WHERE, closed params', async () => {
    const { repo, qb, calls } = fakeRepo([
      { code: 'out_of_stock', cnt: '2', latest: D1 },
      { code: null, cnt: '1', latest: D2 },
    ]);
    const rollup = await rollupCancelReasons(repo, {
      days: 14,
      restaurantId: 'r-1',
    });
    // One statement total — no N+1 can hide behind the response.
    expect(qb.getRawMany).toHaveBeenCalledTimes(1);
    expect(repo.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      'select:["o.cancelReasonCode","code"]',
      'addSelect:["COUNT(1)","cnt"]',
      'addSelect:["MAX(o.cancelledAt)","latest"]',
      'where:o.status = :cancelled',
      'andWhere:o.cancelledAt >= now() - make_interval(days => :days)',
      'andWhere:o.restaurantId = :restaurantId',
      'groupBy:o.cancelReasonCode',
    ]);
    // Only bound values: the resolved int, the enum literal, the id.
    expect((qb as any).__params).toEqual({
      cancelled: 'cancelled',
      days: 14,
      restaurantId: 'r-1',
    });
    expect(rollup).toEqual({
      windowDays: 14,
      cancelledTotal: 3,
      items: [
        { code: 'out_of_stock', count: 2, lastCancelledAt: D1.toISOString() },
        { code: null, count: 1, lastCancelledAt: D2.toISOString() },
      ],
    });
  });

  it('unscoped (ADMIN rung): the restaurantId predicate is NEVER added', async () => {
    const { repo, calls } = fakeRepo([]);
    const rollup = await rollupCancelReasons(repo, { days: 30 });
    expect(calls.some((c) => c.includes('restaurantId'))).toBe(false);
    expect(rollup).toEqual({ windowDays: 30, cancelledTotal: 0, items: [] });
  });
});
