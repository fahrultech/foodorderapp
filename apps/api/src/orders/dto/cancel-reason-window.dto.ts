import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  DEFAULT_CANCEL_ROLLUP_DAYS,
  MAX_CANCEL_ROLLUP_DAYS,
  MIN_CANCEL_ROLLUP_DAYS,
} from '../cancel-reason-rollup';

/**
 * Query DTO for the cancel-reason rollup routes (Phase 26 #1):
 *   GET /restaurants/:id/orders/cancel-reasons   (OWNER, admins bypass)
 *   GET /admin/cancel-reasons                    (ADMIN)
 *
 * Every property carries a class-validator decorator — the global
 * ValidationPipe (whitelist: true) strips undecorated ones. The single
 * bound mirrors the AlertsHistoryQueryDto doctrine (session 87 wire truth
 * made explicit): the pipe Number()-coerces the annotated param, so a
 * present-but-empty `?days=` can reach validation as `''` OR as `0`.
 * BOTH blank shapes mean "unset -> default": 0 is below the legal minimum
 * anyway, so mapping it to undefined never hides a valid value. Junk
 * (`abc` -> NaN fails @IsInt), fractions and out-of-range values stay a
 * LOUD 400 — a caller typo is never silently clamped over on the wire.
 * The shared DI-free resolver re-clamps for direct service callers
 * (defense in depth, pinned in query-surface-audit).
 */
const blankOrZeroToUndefined = ({ value }: { value: unknown }): unknown => {
  if (typeof value === 'string') {
    const s = value.trim();
    return s === '' || s === '0' ? undefined : value;
  }
  return value === 0 ? undefined : value;
};

export class CancelReasonWindowDto {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: MIN_CANCEL_ROLLUP_DAYS,
    maximum: MAX_CANCEL_ROLLUP_DAYS,
    default: DEFAULT_CANCEL_ROLLUP_DAYS,
    description: `Rollback window in days, ending now (default ${DEFAULT_CANCEL_ROLLUP_DAYS}; ${MIN_CANCEL_ROLLUP_DAYS}..${MAX_CANCEL_ROLLUP_DAYS}). Empty or 0 = default.`,
  })
  @Transform(blankOrZeroToUndefined)
  @IsOptional()
  @IsInt()
  @Min(MIN_CANCEL_ROLLUP_DAYS)
  @Max(MAX_CANCEL_ROLLUP_DAYS)
  @Type(() => Number)
  days?: number;
}
