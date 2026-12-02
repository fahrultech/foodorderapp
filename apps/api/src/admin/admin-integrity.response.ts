import { ApiProperty } from '@nestjs/swagger';

/**
 * Response contract for GET /admin/integrity. The shapes mirror
 * IntegrityAuditReport / IntegrityInvariantResult in src/ops/integrity.ts
 * EXACTLY — the admin.controller HTTP spec pins a fixture round-trip (the
 * REAL runIntegrityAudit over a stub runner) so a field renamed on one side
 * without the other fails a test (same contract style as
 * admin-alerts.response.ts, session 80).
 */

export class IntegrityInvariantResultResponse {
  @ApiProperty({
    type: 'string',
    description:
      'Invariant id (stable machine key; the cron exit-code report and the e2e pins reference these).',
  })
  id: string;

  @ApiProperty({
    type: 'string',
    description: 'Human-readable cross-table rule this probe checks.',
  })
  description: string;

  @ApiProperty({
    type: 'number',
    nullable: true,
    description:
      'Violating rows found. NULL when the PROBE ITSELF failed — a broken detector never reports a healthy count.',
  })
  count: number | null;

  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: { type: 'string' } },
    description:
      'Up to config.sampleCap violating rows (PK always in the `id` field; each row also carries its own code/status/amount columns for triage). Empty when count is 0 or null. Heterogeneous per invariant — note pg delivers bigint aggregates (e.g. subtotal_mismatch linesCents) as STRINGS in sample rows.',
  })
  samples: Array<Record<string, unknown>>;

  @ApiProperty({
    type: 'string',
    nullable: true,
    description: 'Probe failure message; null on a healthy probe.',
  })
  error: string | null;
}

export class IntegrityConfigResponse {
  @ApiProperty({
    type: 'integer',
    description:
      'Overdue window (minutes) for the restock_backlog_overdue probe — INTEGRITY_RESTOCK_GRACE_MINUTES, default 120, deliberately above the repair timer grace.',
  })
  restockGraceMinutes: number;

  @ApiProperty({
    type: 'integer',
    description:
      'Per-invariant cap on returned violating ids — INTEGRITY_SAMPLE_CAP, default 10, clamped to 100.',
  })
  sampleCap: number;
}

export class AdminIntegrityReportResponse {
  @ApiProperty({ type: 'string', description: 'ISO timestamp of the scan.' })
  generatedAt: string;

  @ApiProperty({
    type: 'string',
    enum: ['clean', 'violations', 'broken'],
    description:
      'clean = every probe readable, zero violations · violations = at least one cross-table breach found · broken = at least one probe errored (its count is null; the healthy probes still report). Maps 1:1 to the cron exit-code ladder 0/1/2.',
  })
  status: string;

  @ApiProperty({
    type: 'boolean',
    description: 'Convenience mirror of status === "clean".',
  })
  ok: boolean;

  @ApiProperty({
    type: 'integer',
    description:
      'Sum of readable violation counts across the invariants (a broken probe contributes 0 — status carries the break instead).',
  })
  totalViolations: number;

  @ApiProperty({ type: IntegrityConfigResponse })
  config: IntegrityConfigResponse;

  @ApiProperty({
    type: IntegrityInvariantResultResponse,
    isArray: true,
    description: 'One entry per invariant, registry order.',
  })
  invariants: IntegrityInvariantResultResponse[];
}
