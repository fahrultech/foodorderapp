import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PendingBacklogInput, resolveAlertThresholds } from '../../ops/alerts';
import {
  countStalePending,
  resolveStaleSweepConfig,
} from '../../orders/stale-order-sweep';

/**
 * Boot-time sanity check of the `pending_backlog` knob pair (Phase 27 #2).
 * The age floor is an EARLY warning only while it sits STRICTLY BELOW the
 * sweep horizon: the stale-sweep cancels every `pending` order older than
 * STALE_ORDER_MINUTES, so a floor at or above that horizon can at best page
 * a post-mortem of orders the machine already gave up on (defaults 20 < 45
 * stay quiet by construction). The comparison runs through the exact
 * per-call parsers BOTH consumers use — resolveAlertThresholds and
 * resolveStaleSweepConfig — so garbage on either knob folds to its shipped
 * default BEFORE the pair check, and the WARN can only ever name numbers
 * the app actually evaluates with. Pure: returns the message or null; the
 * caller owns the logging.
 */
export function pendingBacklogKnobPairWarning(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const { pendingAgeMinutes } = resolveAlertThresholds(env);
  const { staleMinutes } = resolveStaleSweepConfig(env);
  if (pendingAgeMinutes < staleMinutes) return null;
  return (
    `pending_backlog knob pair INVERTED: ALERT_PENDING_AGE_MINUTES=${pendingAgeMinutes} is not ` +
    `below STALE_ORDER_MINUTES=${staleMinutes} — the stale sweep cancels aged pending orders at ` +
    `the horizon, so the early-warning rule can only fire as a post-mortem. Keep the age floor ` +
    `STRICTLY BELOW the sweep horizon (defaults: 20 < 45) so the page stays actionable.`
  );
}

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
 *
 * As the rule's owner it also hosts the Phase-27 boot-time sanity WARN on
 * the knob pair: the provider instantiates eagerly, so `onApplicationBootstrap`
 * runs on every API boot and a mispairing can no longer start silently.
 */
@Injectable()
export class PendingBacklogObserver implements OnApplicationBootstrap {
  private readonly logger = new Logger(PendingBacklogObserver.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * ONE loud startup WARN when the knob pair is inverted (Phase 27 #2):
   * otherwise the mismatch is invisible until the rule silently degrades
   * into post-mortem pages. A healthy pair logs NOTHING — the boot line
   * count for this event is exactly zero-or-one, never more.
   */
  onApplicationBootstrap(): void {
    const warning = pendingBacklogKnobPairWarning();
    if (warning) this.logger.warn(warning, { event: 'pending_backlog_knob_pair_inverted' });
  }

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
