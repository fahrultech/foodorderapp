import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateOrderDto, ORDER_NOTE_MAX_LENGTH } from './create-order.dto';

/**
 * DTO-level guards for the kitchen-note length cap (roadmap Phase 22 #4,
 * session 179). The `note` field shipped in session ~162 with trim +
 * codepoint stripping but NO width limit — only the transport-level ~100KB
 * body cap bounded it. Same no-Nest no-DB harness idiom as
 * cancel-reason.dto.spec.ts — production pipe options (whitelist +
 * forbidUnknownValues, see common/app-config.ts) so the matrix mirrors
 * the wire. The DB rung (varchar via CapOrderNote) carries the SAME width.
 */
const uuidA = '6f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
const uuidB = '7a0b1c2d-3e4f-4051-9b8c-1d2e3f4a5b6c';

const baseBody = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  restaurantId: uuidA,
  items: [{ menuItemId: uuidB, quantity: 1 }],
  customerName: 'Ada',
  contactPhone: '+62 812-3456-7890',
  deliveryAddress: 'Jl. Test 1',
  ...over,
});

const check = (data: Record<string, unknown>) =>
  validateSync(plainToInstance(CreateOrderDto, data), {
    whitelist: true,
    forbidUnknownValues: true,
  });

const noteErrors = (errors: ReturnType<typeof check>) =>
  errors.filter((e) => e.property === 'note');

describe('CreateOrderDto note cap (Phase 22 #4)', () => {
  it('the shared width is 500 (entity column + migration + web textarea ride it)', () => {
    expect(ORDER_NOTE_MAX_LENGTH).toBe(500);
  });

  it('accepts absent, empty, short and EXACTLY-at-cap notes', () => {
    expect(noteErrors(check(baseBody()))).toEqual([]);
    expect(noteErrors(check(baseBody({ note: '' })))).toEqual([]);
    expect(noteErrors(check(baseBody({ note: 'no chili please' })))).toEqual([]);
    expect(
      noteErrors(check(baseBody({ note: 'x'.repeat(ORDER_NOTE_MAX_LENGTH) }))),
    ).toEqual([]);
  });

  it('rejects one char over the cap, with the pinned message (whitelist must not mask it)', () => {
    const errors = noteErrors(
      check(baseBody({ note: 'x'.repeat(ORDER_NOTE_MAX_LENGTH + 1) })),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0].constraints).toEqual({
      maxLength: `note must not be longer than ${ORDER_NOTE_MAX_LENGTH} characters`,
    });
  });

  it('the cap counts the WIRE value pre-trim: 500 + padding rejects, never silently shortens', () => {
    const padded = ' '.repeat(2) + 'x'.repeat(ORDER_NOTE_MAX_LENGTH) + '\n';
    expect(padded.length).toBeGreaterThan(ORDER_NOTE_MAX_LENGTH);
    expect(noteErrors(check(baseBody({ note: padded })))).toHaveLength(1);
  });

  it('non-strings reject on IsString; null reads as ABSENT (the @IsOptional rung, session-130 fact)', () => {
    expect(noteErrors(check(baseBody({ note: 42 })))).toHaveLength(1);
    expect(noteErrors(check(baseBody({ note: { nested: true } })))).toHaveLength(1);
    expect(noteErrors(check(baseBody({ note: null })))).toEqual([]);
  });

  it('a stripped/unknown key next to a valid note never smuggles through (whitelist rung)', () => {
    const inst = plainToInstance(
      CreateOrderDto,
      baseBody({ note: 'extra sambal', totalCents: 1, status: 'completed' }),
    );
    expect(validateSync(inst, { whitelist: true, forbidUnknownValues: true })).toEqual([]);
    const raw = inst as unknown as Record<string, unknown>;
    expect(raw.totalCents).toBeUndefined();
    expect(raw.status).toBeUndefined();
    expect(inst.note).toBe('extra sambal');
  });
});
