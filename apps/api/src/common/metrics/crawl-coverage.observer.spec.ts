import { DataSource } from 'typeorm';
import { Logger } from '@nestjs/common';
import { CrawlCoverageObserver } from './crawl-coverage.observer';

/**
 * The Phase-39 #4 observation supplier: ONE whole-table restaurant count,
 * never throwing. These specs pin the same three honesty properties the
 * pending/restock observers carry: a successful read carries the count,
 * ANY read failure degrades to `totalRestaurants: null + storeError: true`
 * (never a fabricated zero, never a rethrow into the caller's request
 * path), and the SQL is the SAME unfiltered predicate the admin overview
 * uses for `sitemap.totalRestaurants` (session 254) — so the /admin card
 * and the alert verdict count identical rows by construction.
 */

function fake(query: jest.Mock) {
  const dataSource = { manager: { query } } as unknown as DataSource;
  return { observer: new CrawlCoverageObserver(dataSource), query };
}

describe('CrawlCoverageObserver', () => {
  it('healthy read: carries the count and queries the unfiltered restaurants table', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { observer, query } = fake(jest.fn(async () => [[{ n: 6 }], 1]));
    const input = await observer.input();
    expect(input).toEqual({ totalRestaurants: 6 });
    const [sql, params] = query.mock.calls[0] as [string, unknown[] | undefined];
    // Unfiltered (no WHERE) — the exact session-254 overview predicate.
    expect(sql).toBe(`SELECT count(*)::int AS n FROM "restaurants"`);
    expect(params ?? []).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('tuple-shape tolerance: a bare rows array reads the same number', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { observer } = fake(jest.fn(async () => [{ n: 2001 }]));
    await expect(observer.input()).resolves.toEqual({ totalRestaurants: 2001 });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a FAILING count degrades to storeError, NEVER throws into the caller', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { observer } = fake(jest.fn(async () => {
      throw new Error('relation restaurants missing');
    }));
    await expect(observer.input()).resolves.toEqual({
      totalRestaurants: null,
      storeError: true,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
