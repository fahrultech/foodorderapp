import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CancelReasonWindowDto } from './cancel-reason-window.dto';
import {
  DEFAULT_CANCEL_ROLLUP_DAYS,
  MAX_CANCEL_ROLLUP_DAYS,
  MIN_CANCEL_ROLLUP_DAYS,
} from '../cancel-reason-rollup';

/**
 * DTO-level guards for GET /restaurants/:id/orders/cancel-reasons and
 * GET /admin/cancel-reasons (Phase 26 #1). Validates with the PRODUCTION
 * pipe options (whitelist + forbidUnknownValues, see common/app-config.ts)
 * so the matrix here mirrors the wire — same harness idiom as
 * cancel-reason.dto.spec.ts.
 */
const check = (data: Record<string, unknown>) => {
  const inst = plainToInstance(CancelReasonWindowDto, data);
  return { errors: validateSync(inst, { whitelist: true, forbidUnknownValues: true }), inst };
};

describe('CancelReasonWindowDto', () => {
  it('accepts absent days and every integer inside the closed range', () => {
    expect(check({}).errors).toEqual([]);
    expect(check({ days: '1' }).errors).toEqual([]);
    expect(check({ days: String(DEFAULT_CANCEL_ROLLUP_DAYS) }).inst.days).toBe(
      DEFAULT_CANCEL_ROLLUP_DAYS,
    );
    expect(check({ days: '14' }).inst.days).toBe(14);
    expect(check({ days: String(MAX_CANCEL_ROLLUP_DAYS) }).errors).toEqual([]);
    expect(check({ days: 7 }).inst.days).toBe(7);
  });

  it('treats every blank/zero wire shape as UNSET (session-87 coercion truth)', () => {
    for (const raw of ['', '   ', 0, '0'] as const) {
      const { errors, inst } = check({ days: raw });
      expect(errors).toEqual([]);
      expect(inst.days).toBeUndefined();
    }
  });

  it('answers a LOUD 400 for junk, fractions and out-of-range — never a silent clamp on the wire', () => {
    for (const raw of ['abc', '2.5', 2.5, '-3', '999', String(MAX_CANCEL_ROLLUP_DAYS + 1), '1e9']) {
      expect(check({ days: raw }).errors.length).toBeGreaterThan(0);
    }
  });

  it('bounds mirror the shared resolver constants', () => {
    expect(MIN_CANCEL_ROLLUP_DAYS).toBe(1);
    expect(MAX_CANCEL_ROLLUP_DAYS).toBe(365);
  });

  it('strips unknown keys without erroring (whitelist contract)', () => {
    const { errors, inst } = check({ days: '7', restaurantId: 'smuggled' });
    expect(errors).toEqual([]);
    expect((inst as Record<string, unknown>).restaurantId).toBeUndefined();
    expect(inst.days).toBe(7);
  });
});
