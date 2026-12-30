import {
  SITEMAP_PAGE_LIMIT,
  SITEMAP_MAX_PAGES,
  SITEMAP_WALK_CEILING,
  computeSitemapCoverage,
} from './sitemap-coverage';

describe('computeSitemapCoverage (Phase 38 #3)', () => {
  it('derives the ceiling from the two mirrors, never a third literal', () => {
    expect(SITEMAP_WALK_CEILING).toBe(SITEMAP_PAGE_LIMIT * SITEMAP_MAX_PAGES);
    expect(SITEMAP_WALK_CEILING).toBe(2000);
  });

  it('reads full coverage below the ceiling', () => {
    expect(computeSitemapCoverage(6)).toEqual({
      totalRestaurants: 6,
      crawlableRestaurants: 6,
      crawlCeiling: 2000,
      truncated: false,
    });
  });

  it('is full coverage EXACTLY at the ceiling (2000 is not yet blind)', () => {
    const at = computeSitemapCoverage(SITEMAP_WALK_CEILING);
    expect(at.crawlableRestaurants).toBe(SITEMAP_WALK_CEILING);
    expect(at.truncated).toBe(false);
  });

  it('clips above the ceiling and flags the blind tail (2006 = run-1 corpus shape)', () => {
    expect(computeSitemapCoverage(2006)).toEqual({
      totalRestaurants: 2006,
      crawlableRestaurants: 2000,
      crawlCeiling: 2000,
      truncated: true,
    });
  });

  it('treats an empty platform as 100% covered, never a division by zero', () => {
    const empty = computeSitemapCoverage(0);
    expect(empty).toEqual({
      totalRestaurants: 0,
      crawlableRestaurants: 0,
      crawlCeiling: 2000,
      truncated: false,
    });
  });

  it('is defensive against junk counts without crashing', () => {
    for (const junk of [NaN, -3, undefined as unknown as number, Infinity]) {
      expect(computeSitemapCoverage(junk).totalRestaurants).toBe(0);
      expect(computeSitemapCoverage(junk).truncated).toBe(false);
    }
    expect(computeSitemapCoverage(7.9).totalRestaurants).toBe(7);
  });
});
