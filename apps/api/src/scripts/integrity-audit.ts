import 'reflect-metadata';
import { AppDataSource } from '../database/data-source';
import {
  integrityExitCode,
  resolveIntegrityConfig,
  runIntegrityAudit,
} from '../ops/integrity';

/**
 * Standalone nightly integrity AUDIT — the cron/systemd counterpart of
 * GET /admin/integrity (Phase 20 Ops item). Boots the TypeORM DataSource
 * directly (migrationsRun applies any pending schema first — same contract
 * as restock-repair) and runs the SAME shared `runIntegrityAudit` the admin
 * route uses: one implementation, no drift between scheduled and on-demand
 * reads.
 *
 * Every probe is SELECT-only, so firing this on top of a live API is safe.
 *
 * Config via the environment (never inline secrets — dotenv loads the
 * untracked apps/api/.env; the systemd unit points EnvironmentFile at it):
 *   DATABASE_URL                        connection string
 *   INTEGRITY_RESTOCK_GRACE_MINUTES     overdue window for a pending restock
 *                                       orphan (default 120; deliberately
 *                                       above the repair timer's own grace)
 *   INTEGRITY_SAMPLE_CAP                violating ids per invariant in the
 *                                       report (default 10, clamped to 100)
 *
 * Exit codes (the alert-scan contract, session 86):
 *   0 = clean        — every invariant readable, zero violations
 *   1 = findings     — at least one violation; the JSON report names them
 *   2 = scan broken  — connect failed, a probe errored, or the run threw.
 *                       "the smoke detector is broken" pages differently
 *                       from "the building is on fire", and a broken probe
 *                       must never read as healthy.
 *
 * stdout: ONE machine-parsable JSON line (log scrapers). stderr: the
 * human summary lines (same split as cancel-stale / restock-repair).
 */

async function main(): Promise<void> {
  const config = resolveIntegrityConfig();
  await AppDataSource.initialize();
  const report = await runIntegrityAudit(AppDataSource, config);

  for (const inv of report.invariants) {
    if (inv.count === null) {
      console.error(`integrity ${inv.id}: SCAN ERROR - ${inv.error}`);
    } else if (inv.count > 0) {
      const ids = inv.samples
        .map((s) => String(s.code ?? s.id))
        .join(', ');
      console.error(
        `integrity ${inv.id}: ${inv.count} violation(s)${inv.count > inv.samples.length ? ` (showing ${inv.samples.length})` : ''} - ${ids}`,
      );
    }
  }
  console.error(
    `integrity-audit: ${report.status} · totalViolations=${report.totalViolations} · grace=${config.restockGraceMinutes}min cap=${config.sampleCap}`,
  );
  console.log(JSON.stringify(report));
  process.exitCode = integrityExitCode(report);
}

main()
  .catch((err) => {
    console.error(
      'integrity-audit: SCAN FAILED -',
      err instanceof Error ? err.message : err,
    );
    process.exitCode = 2;
  })
  .finally(() => {
    // Always tear the connection down so a scheduled process exits cleanly.
    if (AppDataSource.isInitialized) void AppDataSource.destroy();
  });
