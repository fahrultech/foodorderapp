import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsISO8601, Max, Min } from 'class-validator';

/**
 * ADMIN close-period body (Phase 19 payout ledger, session 156). Both bounds
 * are required: a payout window with a hidden default would let a careless
 * click close "everything to now" forever (the overlap guard then locks the
 * restaurant out of finer periods). The service additionally refuses
 * periodEnd <= periodStart and periodEnd in the future — an open period
 * cannot be paid out against a still-moving target.
 */
export class ClosePayoutPeriodDto {
  @ApiProperty({
    type: 'string',
    format: 'date-time',
    example: '2026-11-01T00:00:00.000Z',
    description: 'Inclusive window start over orders.completedAt.',
  })
  @IsISO8601({}, { message: 'periodStart must be an ISO 8601 date-time' })
  periodStart: string;

  @ApiProperty({
    type: 'string',
    format: 'date-time',
    example: '2026-11-30T23:59:59.000Z',
    description: 'Exclusive window end over orders.completedAt.',
  })
  @IsISO8601({}, { message: 'periodEnd must be an ISO 8601 date-time' })
  periodEnd: string;
}

/**
 * ADMIN commission-config body. Integer BASIS POINTS, 0..3000 (0%..30%) —
 * the same bounds as the DB CHECK, so a bypassed validation can never store
 * nonsense. Deliberately ADMIN-only (a separate route from updateOwned,
 * which owners CAN call): an owner must never be able to zero their own
 * commission.
 */
export class SetCommissionDto {
  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: 3000,
    example: 250,
    description: 'Commission in integer basis points (250 = 2.5%).',
  })
  @IsInt({ message: 'commissionBps must be an integer' })
  @Min(0)
  @Max(3000)
  commissionBps: number;
}
