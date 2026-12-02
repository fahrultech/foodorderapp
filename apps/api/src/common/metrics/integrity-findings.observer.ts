import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IntegrityFindingsInput } from '../../ops/alerts';
import {
  INTEGRITY_INVARIANTS,
  resolveIntegrityConfig,
  runIntegrityAudit,
} from '../../ops/integrity';

/**
 * The DB-backed observation supplier for the `integrity_findings` alert
 * rule (Phase 20, session 164), mirroring the session-109/14 doctrine
 * verbatim: the engine in ops/alerts.ts stays DI-free and takes the
 * observation from the caller. This tiny provider owns the ONE read —
 * the SHARED session-163 `runIntegrityAudit` over its own
 * `resolveIntegrityConfig()` — so the alert number and the nightly
 * `ops/integrity-audit.sh` cron number are computed by the same ten
 * probes against the same predicates and can never drift.
 *
 * Failure posture stays honest on BOTH levels: a per-probe error rides
 * the produced report as `brokenProbes > 0` (the scanner already refuses
 * to call a broken probe clean — the engine turns that into the veto
 * class), while a THROW of the whole audit (DB unreachable mid-call)
 * lands as `violations: null`, which the rule reports as UNREADABLE —
 * never a false fire, never a fabricated zero. The observer itself
 * NEVER throws: a broken side-read must not take the alerts route down.
 */
@Injectable()
export class IntegrityFindingsObserver {
  private readonly logger = new Logger(IntegrityFindingsObserver.name);

  constructor(private readonly dataSource: DataSource) {}

  async input(): Promise<IntegrityFindingsInput> {
    try {
      const report = await runIntegrityAudit(this.dataSource, resolveIntegrityConfig());
      return {
        violations: report.totalViolations,
        brokenProbes: report.invariants.filter((inv) => inv.count === null).length,
        probeCount: report.invariants.length,
      };
    } catch (err) {
      this.logger.warn(
        `integrity scan failed: ${(err as Error)?.message ?? 'unknown error'}`,
      );
      return {
        violations: null,
        brokenProbes: 0,
        probeCount: INTEGRITY_INVARIANTS.length,
        scanError: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
