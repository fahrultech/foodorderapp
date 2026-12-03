import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CancelReasonDto } from './cancel-reason.dto';
import { OrderCancelReason } from '../order.entity';

/**
 * DTO-level guards for the optional cancel-reason body (roadmap Phase 20).
 * Same no-Nest no-DB harness idiom as cancel-stale.dto.spec.ts — validates
 * with the PRODUCTION pipe options (whitelist + forbidUnknownValues, see
 * common/app-config.ts) so the matrix here mirrors the wire.
 */
const check = (data: Record<string, unknown>) =>
  validateSync(plainToInstance(CancelReasonDto, data), {
    whitelist: true,
    forbidUnknownValues: true,
  });

describe('CancelReasonDto', () => {
  it('accepts an empty body and a lone reasonCode', () => {
    expect(check({})).toEqual([]);
    expect(check({ reasonCode: OrderCancelReason.OUT_OF_STOCK })).toEqual([]);
    expect(check({ reasonText: 'Courier van broke down' })).toEqual([]);
  });

  it('accepts every enum value (the DB CHECK shares this domain)', () => {
    for (const code of Object.values(OrderCancelReason)) {
      expect(check({ reasonCode: code })).toEqual([]);
    }
  });

  it('rejects a junk / mis-cased reasonCode; null reads as ABSENT (the @IsOptional rung, session-130 fact)', () => {
    expect(check({ reasonCode: 'NOT_A_CODE' }).length).toBeGreaterThan(0);
    expect(check({ reasonCode: 'OUT_OF_STOCK' }).length).toBeGreaterThan(0); // domain is lowercase
    expect(check({ reasonCode: 42 }).length).toBeGreaterThan(0);
    expect(check({ reasonCode: null })).toEqual([]); // skipped by @IsOptional -> normalized to no-code
    expect(check({ reasonText: null })).toEqual([]); // same absent semantics
  });

  it('rejects a non-string or over-long reasonText, keeps the 255 boundary', () => {
    expect(check({ reasonText: 42 }).length).toBeGreaterThan(0);
    expect(check({ reasonText: 'x'.repeat(256) }).length).toBeGreaterThan(0);
    expect(check({ reasonText: 'x'.repeat(255) })).toEqual([]);
    expect(check({ reasonText: '   ' })).toEqual([]); // blank collapse is the SERVICE rung (normalizeCancelReason)
  });

  it('strips unknown keys without erroring (session-145 inert-body contract)', () => {
    expect(check({ status: 'completed', userId: 'someone-else' })).toEqual([]);
    const inst = plainToInstance(CancelReasonDto, { reasonCode: 'other', status: 'completed' });
    expect(validateSync(inst, { whitelist: true, forbidUnknownValues: true })).toEqual([]);
    // validateSync's whitelist:true STRIPS the undecorated key off the
    // instance — that is what makes the smuggle inert before the service.
    expect((inst as Record<string, unknown>).status).toBeUndefined();
    expect(inst.reasonCode).toBe(OrderCancelReason.OTHER);
  });
});
