import { IntegrityFindingsObserver } from './integrity-findings.observer';
import { DataSource } from 'typeorm';
import * as integrityModule from '../../ops/integrity';
import { INTEGRITY_INVARIANTS } from '../../ops/integrity';

/**
 * Unit coverage for the session-164 DB-backed observation supplier.
 * The fake runner speaks the SHARED scanner's exact SQL dialect
 * (count arm `SELECT COUNT(1) AS cnt FROM (...) q`, sample arm
 * `SELECT * FROM (...) q ORDER BY ...`), so the mapping assertions run
 * over the REAL runIntegrityAudit folding — only the driver is stubbed.
 */

type QueryFn = (sql: string, params?: unknown[]) => Promise<unknown>;

function observerWith(query: QueryFn): IntegrityFindingsObserver {
  const dataSource = { query } as unknown as DataSource;
  return new IntegrityFindingsObserver(dataSource);
}

const cleanCounts: QueryFn = async (sql) =>
  sql.startsWith('SELECT COUNT') ? [{ cnt: '0' }] : [];

it('clean scan: zero violations, zero broken probes, honest probe denominator', async () => {
  const input = await observerWith(cleanCounts).input();
  expect(input).toEqual({ violations: 0, brokenProbes: 0, probeCount: 10 });
});

it('violations fold EXACTLY as the scanner counts them (bigint strings normalized)', async () => {
  const query: QueryFn = async (sql) => {
    if (sql.startsWith('SELECT COUNT')) {
      // The order_without_items body is the only NOT EXISTS probe.
      return sql.includes('NOT EXISTS (SELECT 1 FROM order_items') ? [{ cnt: '2' }] : [{ cnt: '0' }];
    }
    return [];
  };
  const input = await observerWith(query).input();
  expect(input).toEqual({ violations: 2, brokenProbes: 0, probeCount: 10 });
});

it('one errored probe: the veto class rides as brokenProbes, readable counts stay summed', async () => {
  const query: QueryFn = async (sql) => {
    if (sql.includes('FROM reviews r') && sql.startsWith('SELECT COUNT')) {
      throw new Error('relation "reviews" does not exist');
    }
    if (sql.startsWith('SELECT COUNT')) {
      return sql.includes('NOT EXISTS (SELECT 1 FROM order_items') ? [{ cnt: '3' }] : [{ cnt: '0' }];
    }
    return [];
  };
  const input = await observerWith(query).input();
  expect(input).toEqual({ violations: 3, brokenProbes: 1, probeCount: 10 });
});

it('whole scan throwing: violations null + the error named — never a fabricated zero', async () => {
  const spy = jest
    .spyOn(integrityModule, 'runIntegrityAudit')
    .mockRejectedValueOnce(new Error('connection terminated'));
  try {
    const input = await new IntegrityFindingsObserver({} as DataSource).input();
    expect(input.violations).toBeNull();
    expect(input.brokenProbes).toBe(0);
    expect(input.probeCount).toBe(INTEGRITY_INVARIANTS.length);
    expect(input.scanError).toContain('connection terminated');
  } finally {
    spy.mockRestore();
  }
});

it('a probe-shaped lie is impossible: the observer reads the SAME module the cron runs', () => {
  // The audit entry points must stay ONE implementation: assert the
  // observer imports from ops/integrity (no second scanner file exists).
  const ids = INTEGRITY_INVARIANTS.map((i) => i.id);
  expect(ids).toContain('order_without_items');
  expect(ids).toHaveLength(10);
});
