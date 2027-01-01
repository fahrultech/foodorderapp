import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CrawlCoverageInput } from '../../ops/alerts';
import { rowsOfQueryResult } from '../../orders/stock-restock';

/**
 * The DB-backed observation supplier for the `crawl_coverage` alert rule
 * (Phase 39 #4), mirroring the session-109/14/164/202 doctrine verbatim:
 * the engine in ops/alerts.ts stays DI-free and takes the observation from
 * the caller. This tiny provider owns the ONE read — a whole-table count of
 * restaurants through the SAME unfiltered predicate the admin overview
 * embeds as `sitemap.totalRestaurants` (session 254 `this.restaurants.count()`)
 * — so the /admin coverage card, the live alert verdict and the persisted
 * series can never disagree about the fleet size they are judging.
 *
 * Never throws: a failed count lands as `totalRestaurants: null +
 * storeError: true`, which the evaluator reports honestly as "unreadable"
 * — a broken read is never a false fire and never a fabricated zero.
 *
 * There is deliberately NO knob pair to boot-check here (unlike the Phase-27
 * pending pair): the default ceiling IS the mirrored walk bound, derived at
 * import time from admin/sitemap-coverage.ts, and the mirror itself is
 * pinned against apps/web/lib/sitemap-snapshot.ts by
 * ops/load-test.contract.test.mjs — drift on either side REDS a test, so a
 * misconfiguration class exists for the operator only as an intentional
 * ALERT_CRAWL_COVERAGE_MAX tightening, never as a silent inversion.
 */
@Injectable()
export class CrawlCoverageObserver {
  private readonly logger = new Logger(CrawlCoverageObserver.name);

  constructor(private readonly dataSource: DataSource) {}

  async input(): Promise<CrawlCoverageInput> {
    try {
      // em.query SELECT shape is normalized through the shared tuple guard
      // (session 71) exactly like countStalePending does.
      const rows = rowsOfQueryResult(
        await this.dataSource.manager.query(`SELECT count(*)::int AS n FROM "restaurants"`),
      );
      return { totalRestaurants: Number(rows[0]?.n ?? 0) };
    } catch (err) {
      this.logger.warn(
        `crawl coverage restaurant count read failed: ${(err as Error)?.message ?? 'unknown error'}`,
      );
      return { totalRestaurants: null, storeError: true };
    }
  }
}
