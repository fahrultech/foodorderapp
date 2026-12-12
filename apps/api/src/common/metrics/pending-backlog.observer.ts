import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PendingBacklogInput, resolveAlertThresholds } from '../../ops/alerts';
import { countStalePending } from '../../orders/stale-order-sweep';

/**
 * The DB-backed observation supplier for the `pending_backlog` alert rule
 * (Phase 26, session 202), mirroring the session-109/14/164 doctrine
 * verbatim: the engine in ops/alerts.ts stays DI-free and takes the
 * observation from the caller. This tiny provider owns the ONE read — a
 * whole-table count over `countStalePending`, the alert twin of the
 * stale-sweep's own candidate predicate — so the page names exactly the
 * orders the 45min sweep is about to cancel, and the two numbers can never
 * drift. The age floor comes from the SAME resolved thresholds the rule
 * compares against (resolveAlertThresholds reads the env once per call,
 * the restock observer's resolveRestockRepairConfig() pattern).
 *
 * Never throws: a failed count lands as `backlog: null + storeError: true`,
 * which the evaluator reports honestly as "unreadable" — a broken read is
 * never a false fire and never a fabricated zero.
 */
@Injectable()
export class PendingBacklogObserver {
  private readonly logger = new Logger(PendingBacklogObserver.name);

  constructor(private readonly dataSource: DataSource) {}

  async input(): Promise<PendingBacklogInput> {
    const { pendingAgeMinutes } = resolveAlertThresholds();
    const cutoff = new Date(Date.now() - pendingAgeMinutes * 60_000);
    try {
      const backlog = await countStalePending(this.dataSource.manager, cutoff);
      return { backlog, ageMinutes: pendingAgeMinutes };
    } catch (err) {
      this.logger.warn(
        `pending backlog count read failed: ${(err as Error)?.message ?? 'unknown error'}`,
      );
      return { backlog: null, ageMinutes: pendingAgeMinutes, storeError: true };
    }
  }
}
