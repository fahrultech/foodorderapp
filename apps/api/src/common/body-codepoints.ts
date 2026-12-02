import { ArgumentMetadata, Injectable, PipeTransform } from '@nestjs/common';
import {
  hasIllegalQueryChars,
  stripIllegalQueryChars,
} from './query-sanitizer';

/**
 * WRITE-SIDE twin of the session-84 read-side sanitizer (roadmap Phase 20,
 * session 162). The read contract — "the public surface must answer
 * 2xx/4xx only" — was gated on QUERY parameters only; every request BODY
 * string still travelled raw to the driver. Live-proven pre-fix on HEAD
 * dist (scratch DB): `note: "no chili" + NUL` (and `customerName: NUL`,
 * NUL/VT-only notes) on `POST /orders` reached the INSERT and Postgres
 * answered `invalid byte sequence for encoding "UTF8": 0x00` — a 500 on a
 * public write, complete with a QueryFailedError stack in the log and an
 * error-budget hit. A lone surrogate in a body string does NOT error: this
 * driver path encodes it as U+FFFD and silently CORRUPTS the stored text
 * (pre-fix probe: 201 + replacement char in the row) — the same class the
 * read-side doc calls out, arriving as a lie instead of a 500.
 *
 * Policy, deliberately identical to the read side:
 *   - DELETE illegal codepoints, never replace with visible characters;
 *   - one shared regex (`ILLEGAL_CHARS_RE` exported from query-sanitizer)
 *     keeps both sides byte-identical by construction;
 *   - the EXACT shared set: C0 controls except \t and \n (\r is stripped
 *     with them — a documented consequence of byte-identity with the
 *     read side), DEL, U+FFFD and unpaired surrogates;
 *   - clean traffic pays nothing: strings are only reassigned when the
 *     stateless `hasIllegalQueryChars` probe says something would change,
 *     so untouched values keep their exact instances.
 *
 * Scope discipline: BODY ONLY (`metadata.type !== 'body'` returns
 * immediately). The query surface keeps its per-site session-84/87 gates
 * untouched — several pinned contracts (receipt-proof sweep, magic-link
 * oracle, fuzz HTTP shape pins) observe raw query values, and a global
 * pre-strip would silently rewrite what those oracles compare against.
 *
 * Why a global pipe instead of per-DTO transforms: 19 harness call sites
 * plus main.ts share ONE factory (`registerGlobalPipes`), so the pipe is
 * the choke point for every present AND future body, including DTO-less
 * `@Body()` routes (the reviews-reply sibling class). ValidationPipe runs
 * AFTER it, so `@IsNotEmpty`/`@MinLength` see the stripped value — a body
 * that is entirely illegal collapses into the ordinary blank-field 400,
 * never a silent empty-string write past the validators.
 */

/**
 * Hard depth cap for the walk. No real DTO nests deeper than ~3, and the
 * cap keeps a pathological deep-nesting payload from turning this
 * recursive walk into a stack overflow (which would be exactly the 500
 * class we are here to delete). Deeper than the cap, values simply are
 * not reachable by the whitelist anyway.
 */
const MAX_WALK_DEPTH = 32;

/**
 * Deep, IN-PLACE strip of illegal codepoints through JSON-parsed values.
 * Only string values are ever assigned (never keys, never structure), so
 * an own `__proto__` string key — which JSON.parse produces as a plain
 * data property — is updated in place and cannot become a prototype
 * write. Containers come from JSON.parse, so there are no cycles; the
 * Only string VALUES are ever reassigned. A top-level primitive body
 * cannot reach a route anyway (body-parser strict mode accepts only
 * objects/arrays), so the pipe's in-place mutation covers every shape
 * the real transport can deliver. Returns the same top-level instance.
 */
export function sanitizeBodyCodepoints(value: unknown): unknown {
  if (typeof value === 'string') {
    return hasIllegalQueryChars(value) ? stripIllegalQueryChars(value) : value;
  }
  walk(value, 0);
  return value;
}

function walk(container: unknown, depth: number): void {
  if (depth > MAX_WALK_DEPTH || container === null) return;
  if (typeof container !== 'object') return;
  if (Array.isArray(container)) {
    for (let i = 0; i < container.length; i++) {
      const v = container[i];
      if (typeof v === 'string') {
        if (hasIllegalQueryChars(v)) container[i] = stripIllegalQueryChars(v);
      } else if (v !== null && typeof v === 'object') {
        walk(v, depth + 1);
      }
    }
    return;
  }
  const obj = container as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (typeof v === 'string') {
      if (hasIllegalQueryChars(v)) obj[key] = stripIllegalQueryChars(v);
    } else if (v !== null && typeof v === 'object') {
      walk(v, depth + 1);
    }
  }
}

@Injectable()
export class BodyCodepointsPipe implements PipeTransform {
  /**
   * The pipe MUST RETURN the value. Nest 11.2.7 `PipesConsumer.applyPipes`
   * replaces the running argument with whatever each pipe returns — there
   * is NO "undefined keeps the original" fallback in the composition
   * (live-proven: returning undefined delivered `undefined` to the
   * controller and turned every body into a 400). The mutation is
   * in-place, so the SAME instance is handed to ValidationPipe next; the
   * only case where the reference changes is a hypothetical top-level
   * string body (unreachable through body-parser strict mode, but the
   * sanitizer returns the stripped copy for completeness).
   */
  transform(value: unknown, metadata: ArgumentMetadata): unknown {
    if (metadata.type !== 'body') return value;
    return sanitizeBodyCodepoints(value);
  }
}
