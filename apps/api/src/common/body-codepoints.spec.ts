import { ArgumentMetadata } from '@nestjs/common';
import { BodyCodepointsPipe, sanitizeBodyCodepoints } from './body-codepoints';
import { hasIllegalQueryChars } from './query-sanitizer';
import { HOSTILE_TEXT } from './fuzz/fuzz-harness';

/**
 * Session 162 write-side unit sweep: the pipe must delete EXACTLY the
 * session-84 set from every string at any depth, keep everything legal
 * byte-identical (same instances for clean traffic), collapse under the
 * depth cap, and stay body-scoped. The HTTP half lives in
 * body-codepoints.http.spec.ts; the driver half in the live smoke
 * (DEVLOG session 162 — pre-fix 500 reproduced, post-fix zero).
 */

describe('sanitizeBodyCodepoints — corpus contract', () => {
  it('every hostile string emerges with zero illegal codepoints', () => {
    for (const s of HOSTILE_TEXT) {
      const out = sanitizeBodyCodepoints({ v: s }) as { v: string };
      expect(hasIllegalQueryChars(out.v)).toBe(false);
    }
  });

  it('keeps the legal members of the corpus byte-identical', () => {
    for (const s of HOSTILE_TEXT) {
      if (hasIllegalQueryChars(s)) continue;
      const out = sanitizeBodyCodepoints({ v: s }) as { v: string };
      expect(out.v).toBe(s);
      expect(out.v).toBe(s); // no re-encoding, no case fold, no trim
    }
  });

  it('deletes (never replaces): NUL between words collapses them', () => {
    const out = sanitizeBodyCodepoints({ n: 'no chili\u0000please' }) as { n: string };
    expect(out.n).toBe('no chiliplease');
  });

  it('keeps \t and \n (multi-line notes survive); \r is stripped with the rest of C0 — the EXACT session-84 set, shared regex', () => {
    const out = sanitizeBodyCodepoints({ a: 'ring bell\nleave\tat door', b: 'x\ry' }) as Record<string, string>;
    expect(out.a).toBe('ring bell\nleave\tat door');
    expect(out.b).toBe('xy');
  });

  it('keeps valid surrogate pairs (emoji) and every legal BMP/SMP char', () => {
    const clean = '\u{1F35C} ramen \u00e9 \u4e2d\u6587';
    const out = sanitizeBodyCodepoints({ n: clean }) as { n: string };
    expect(out.n).toBe(clean);
  });

  it('strips lone surrogates of BOTH halves and DEL + FFFD', () => {
    const out = sanitizeBodyCodepoints({
      a: 'sate\udc00',
      b: '\ud800sate',
      c: 'a\u007fb',
      d: 'bakso\ufffd',
    }) as Record<string, string>;
    expect(out).toEqual({ a: 'sate', b: 'sate', c: 'ab', d: 'bakso' });
  });

  it('is idempotent', () => {
    const once = sanitizeBodyCodepoints({ v: 'x\u0000\udd00y' }) as { v: string };
    const twice = sanitizeBodyCodepoints({ v: once.v }) as { v: string };
    expect(twice.v).toBe(once.v);
  });
});

describe('sanitizeBodyCodepoints — walk shape', () => {
  it('descends arrays and objects at every depth', () => {
    const body = {
      items: [{ note: 'a\u0000b', tags: ['x\u007f', 'ok'] }],
      deep: { nest: [{ txt: 'c\udb00d' }] },
    };
    expect(sanitizeBodyCodepoints(body)).toBe(body); // same instance, in place
    expect(body.items[0].note).toBe('ab');
    expect(body.items[0].tags).toEqual(['x', 'ok']);
    expect(body.deep.nest[0].txt).toBe('cd');
  });

  it('never touches non-string values (numbers, booleans, null)', () => {
    const body = { a: 7, b: true, c: null, d: [1, false, null], e: 12.5 };
    sanitizeBodyCodepoints(body);
    expect(body).toEqual({ a: 7, b: true, c: null, d: [1, false, null], e: 12.5 });
  });

  it('clean traffic pays nothing: same string instances survive', () => {
    const s = 'plain kitchen note';
    const body = { note: s };
    sanitizeBodyCodepoints(body);
    expect(body.note).toBe(s); // reference-identical — no re-encode allocation
  });

  it('updates an own __proto__ STRING key in place — never a prototype write', () => {
    // JSON.parse makes "__proto__" a plain own data property; the walk
    // only ever assigns EXISTING string values, so it cannot turn the key
    // into a prototype assignment or plant an object anywhere.
    const body = JSON.parse('{"__proto__":"a\\u0000b","k":"c\\u0000d"}');
    sanitizeBodyCodepoints(body);
    expect(Object.prototype.hasOwnProperty.call(body, '__proto__')).toBe(true);
    expect((body as any).k).toBe('cd');
    expect(Object.getPrototypeOf(body)).toBe(Object.prototype);
    expect(({} as any).a).toBeUndefined(); // global prototype untouched
  });

  it('stops at the depth cap without throwing (no stack-overflow 500)', () => {
    const leaf = { note: 'x\u0000y' };
    let root: any = leaf;
    for (let i = 0; i < 100; i++) root = { c: root };
    expect(() => sanitizeBodyCodepoints(root)).not.toThrow();
    expect(leaf.note).toBe('x\u0000y'); // deeper than the cap: untouched, harmless
  });

  it('tolerates empty/nullish bodies', () => {
    expect(sanitizeBodyCodepoints(undefined)).toBeUndefined();
    expect(sanitizeBodyCodepoints(null)).toBeNull();
    expect(sanitizeBodyCodepoints({})).toEqual({});
    expect(sanitizeBodyCodepoints([])).toEqual([]);
  });
});

describe('BodyCodepointsPipe — argument scoping', () => {
  const pipe = new BodyCodepointsPipe();
  const body: ArgumentMetadata = { type: 'body', metatype: undefined };

  it('returns the SAME instance on body (in-place mutation, next pipe sees it)', () => {
    const value = { q: 'a\u0000b' };
    expect(pipe.transform(value, body)).toBe(value);
    expect(value.q).toBe('ab');
  });

  it('leaves query/param/custom metadata STRICTLY untouched', () => {
    // The session-84/87 read-side per-site gates (and their pinned oracles:
    // receipt-proof sweep, magic-link sweep) observe RAW query values.
    const value = { q: 'a\u0000b' };
    for (const t of ['query', 'param', 'custom'] as const) {
      expect(pipe.transform(value, { type: t })).toBe(value);
    }
    expect(value.q).toBe('a\u0000b');
  });
});
