import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  IntegrityAuditReport,
  resolveIntegrityConfig,
  runIntegrityAudit,
} from '../ops/integrity';

/**
 * GET /admin/integrity supplier (Phase 20 Ops item, session 163).
 *
 * Thin Nest wrapper around the PURE `runIntegrityAudit` in src/ops/integrity.ts
 * — the exact shape of the health controller's DataSource injection. The
 * scheduled path (`ops/integrity-audit.sh` -> src/scripts/integrity-audit.ts)
 * calls the same function against the same DATABASE_URL, so an on-demand
 * browser read and a nightly cron can never disagree about what the schema
 * looks like.
 *
 * All probes are SELECT-only; the route is safe to hit repeatedly. A probe
 * that errors downgrades the report to status 'broken' (HTTP stays 200 —
 * the REPORT is the product; a scanner miss must not masquerade as a 5xx
 * while still being loud enough for the exit-code ladder on the cron side).
 */
@Injectable()
export class IntegrityService {
  constructor(private readonly dataSource: DataSource) {}

  audit(): Promise<IntegrityAuditReport> {
    return runIntegrityAudit(this.dataSource, resolveIntegrityConfig());
  }
}
