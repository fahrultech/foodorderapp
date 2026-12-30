import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { OrdersController } from './orders.controller';
import { OrdersService, normalizeContactEmail } from './orders.service';
import { OrderEventsService } from './order-events.service';
import {
  OrderPaymentsController,
  PaymentsController,
} from '../payments/payments.controller';
import { PaymentsService } from '../payments/payments.service';
import { Payment } from '../payments/payment.entity';
import { PaymentRefund } from '../payments/payment-refund.entity';
import { PAYMENT_GATEWAY, PaymentGateway } from '../payments/payment-gateway.interface';
import { issueReceiptAccessToken, verifyReceiptAccessToken } from './receipt-access';
import { isUuid } from '../common/uuid';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/optional-jwt-auth.guard';
import { PaymentAccessGuard } from '../common/payment-access.guard';
import { RefundLedgerAccessGuard } from '../common/payment-access.guard';
import { RolesGuard } from '../common/roles.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_CONFIG } from '../common/rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from '../common/rate-limit/rate-limit.store';
import { Order, OrderStatus } from './order.entity';
import { makeRng } from '../common/fuzz/fuzz-harness';

/**
 * Receipt-family error-envelope completeness sweep (Phase 21 #6).
 *
 * Sessions 132/133/135/136 pinned canonical envelopes per SURFACE (the
 * typed-proof ladder, the magic-link rung, the money POSTs). This spec
 * sweeps the family AS A FAMILY over one shared app: the four GET surfaces
 * the receipt page touches —
 *   R1 GET /orders/:id                (OptionalJwtAuthGuard + full ladder)
 *   R2 GET /orders/:id/buy-again-plan (same ladder)
 *   R3 GET /orders/:id/next-statuses  (NO guard, public)
 *   R4 GET /orders/:orderId/payments  (PaymentAccessGuard + rt tier)
 * plus the money-rung 429, asserting:
 *   1. every malformed-uuid answer is the byte-identical ParseUUIDPipe 400
 *      on every route, and every order denial the byte-identical
 *      'Order not found' 404 — ONE envelope per class family-wide;
 *   2. the GUARD-VS-PIPE precedence crosses (guards run before param
 *      pipes): on R4 an anonymous caller learns NOTHING about id shape —
 *      every id (malformed or valid) answers the same 401 bytes; a garbage
 *      bearer (an auth ATTEMPT) likewise beats the pipe with its own 401
 *      (session-136 doctrine extended to the read rung). On R1/R2/R3 the
 *      pipe answers 400 for malformed ids in EVERY credential context —
 *      a valid rt cannot outrank the shape;
 *   3. a seeded malformed-uuid sweep AGREES with the pure oracle isUuid()
 *      (ParseUUIDPipe default `all` version is the SAME regex — nil, v1
 *      and free-variant nibbles are shape-VALID and answer 404, never 400);
 *   4. a seeded rt-mutation sweep AGREES with verifyReceiptAccessToken on
 *      R1/R2/R4 (session-135 doctrine at the family level — the
 *      equivalent-encoding class is deterministic here: a trailing '='
 *      pad and a last-sig-char flip inside the ignored low 2 bits unlock;
 *      every DENIAL is the canonical 404 and never 5xx). Plus the
 *      case-cross: uuid equality rides the ROW (fake lookup mirrors
 *      Postgres case folding) while the rt rung binds the exact id STRING;
 *   5. the family's 429 answers the canonical RATE_LIMITED envelope with
 *      bucket-first guard precedence, the GET surfaces never throttle, and
 *      reads never refill the drained money bucket.
 * Real controllers + real guards + real UuidParam pipes + real global
 * ValidationPipe + real ErrorFormatFilter over live sockets; fake
 * persistence only (the receipt-proof-sweep harness shape, extended).
 *
 * PART 2 (Phase 23 #4, session 185): the two "left for next sessions"
 * gaps from session 175 close below — the R2 bearer x proof x rt LADDER
 * CROSS (60 credential combos per fixture, agreement with the pure
 * OR-ladder oracle, denial runs ZERO menu reads, the 200 plan body is
 * byte-identical whichever rung unlocked it, and the case-flip arms now
 * ride R2 too), and the R3 NO-GUARD cross (malformed/unknown/resolved in
 * every credential context answer byte-identically — credentials are
 * inert on the public route — pinned side-by-side against R4's
 * guard-before-pipe precedence).
 */

const JWT_TEST = 'receipt-envelope-sweep-auth-secret';
const RECEIPT_TEST = 'receipt-envelope-sweep-receipt-secret';

const OWNED = '9d9d9d9d-9d9d-4d9d-8d9d-9d9d9d9d9d9d';
const GUEST = '1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a';
const UNKNOWN = '7e7e7e7e-7e7e-4e7e-8e7e-7e7e7e7e7e7e';
const OWNER_ID = '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b';
const OTHER_ID = '3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c';
const ADMIN_ID = '9f9f9f9f-9f9f-4f9f-8f9f-9f9f9f9f9f9f';
const REST_ID = '4d4d4d4d-4d4d-4d4d-8d4d-4d4d4d4d4d4d';

// Runtime-assembled em dash (the shipped 429 message carries U+2014; the
// source stays pure ASCII per the sanitizer-era rule).
const EM_DASH = String.fromCodePoint(0x2014);

const C_404 = JSON.stringify({
  error: { code: 'NOT_FOUND', message: 'Order not found', details: null },
});
const C_400_UUID = JSON.stringify({
  error: {
    code: 'BAD_REQUEST',
    message: 'Validation failed (uuid is expected)',
    details: null,
  },
});
const C_401_MISSING = JSON.stringify({
  error: { code: 'UNAUTHORIZED', message: 'Missing bearer token', details: null },
});
const C_401_INVALID = JSON.stringify({
  error: { code: 'UNAUTHORIZED', message: 'Invalid or expired token', details: null },
});

const PROOF = 'proof@example.com';

type Res = { status: number; raw: string; json: any; headers: http.IncomingHttpHeaders };

async function boot(opts: { paymentsLimit?: number } = {}) {
  // Case-insensitive map: Postgres uuid equality normalizes case, so a
  // case-flipped VALID-SHAPE presentation hits the same row on the real
  // driver. A naive exact-key fake would fabricate 404s the driver never
  // answers — the lookup folds case on purpose.
  const orders = new Map<string, Partial<Order>>();
  const put = (id: string, f: Partial<Order>) => orders.set(id.toLowerCase(), f);
  put(OWNED, {
    id: OWNED,
    code: 'FO-ENVA',
    status: OrderStatus.PENDING,
    userId: OWNER_ID,
    contactEmail: PROOF,
    restaurantId: REST_ID,
    items: [],
  });
  put(GUEST, {
    id: GUEST,
    code: 'FO-ENVB',
    status: OrderStatus.PENDING,
    userId: null,
    contactEmail: 'guest@example.com',
    restaurantId: REST_ID,
    totalCents: 1900,
    items: [],
  });
  const lookup = (id: unknown) =>
    typeof id === 'string' ? orders.get(id.toLowerCase()) ?? null : null;
  const resolves = (shape: string) => {
    const s = typeof shape === 'string' ? shape.toLowerCase() : '';
    return s === OWNED || s === GUEST;
  };

  const ordersRepo = {
    findOne: jest.fn(async (q: any) => lookup(q?.where?.id)),
    // Session-169 receipt QB read: fresh chain per createQueryBuilder, the
    // bound WHERE id resolved at getOne time. Session 183 extended it: the
    // folded payments LIST join is gated by the join TARGET so the receipt
    // legs keep their exact pre-fold hydrate (no payments leak into the
    // receipt JSON), and the case-folded lookup rides both.
    createQueryBuilder: jest.fn(() => {
      let boundId: any;
      let paymentsJoin = false;
      const qb: any = {
        leftJoinAndSelect: jest.fn((path: string) => {
          if (typeof path === 'string' && path.endsWith('.payments')) {
            paymentsJoin = true;
          }
          return qb;
        }),
        where: jest.fn((_c: string, p: any) => {
          boundId = p?.id;
          return qb;
        }),
        orderBy: jest.fn(() => qb),
        getOne: jest.fn(async () => {
          const row = lookup(boundId);
          if (!row || !paymentsJoin) return row;
          const key = typeof boundId === 'string' ? boundId.toLowerCase() : '';
          return {
            ...row,
            payments: payRows.filter(
              (r) => String(r.orderId).toLowerCase() === key,
            ),
          };
        }),
      };
      return qb;
    }),
  } as unknown as Repository<Order>;

  const payRows: Payment[] = [];
  const paymentsRepo = {
    create: jest.fn((x: any) => ({ ...x })),
    save: jest.fn(async (x: any) => {
      if (!x.id) {
        x.id = `pay-${payRows.length + 1}`;
        payRows.push(x);
      } else {
        const hit = payRows.find((r) => r.id === x.id);
        if (hit) Object.assign(hit, x);
      }
      return x;
    }),
    find: jest.fn(async (q: any) =>
      payRows.filter((r) => r.orderId === q?.where?.orderId),
    ),
    findOne: jest.fn(async (q: any) => {
      const hit = payRows.find((r) => r.id === q?.where?.id);
      return hit ? { ...hit } : null;
    }),
  } as unknown as Repository<Payment>;
  const refundsRepo = {
    find: jest.fn(async () => []),
  } as unknown as Repository<PaymentRefund>;

  const gateway = {
    id: 'mock',
    createIntent: jest.fn(async () => ({
      providerRef: 'mock_pi_env',
      clientSecret: 'mock_secret_env',
    })),
    capture: jest.fn(async () => ({ succeeded: true })),
  } as unknown as PaymentGateway;

  const config = {
    get: (key: string) => (key === 'JWT_SECRET' ? RECEIPT_TEST : undefined),
  };
  // Part 2 (session 185): the buy-again menu read is a SPY so "denied
  // rungs read NOTHING past the order row" is an executed count, not a
  // comment. Unlocked rungs must call it EXACTLY once.
  const menuReads = jest.fn(async (_ids?: string[]) => [] as any[]);
  const ordersSvc = new OrdersService(
    ordersRepo,
    { findExistingByIds: menuReads } as any, // buy-again menu read
    {} as any,
    new OrderEventsService(),
    {} as any,
    {} as any,
    undefined, // payments repo (confirm gate inert on these reads)
    config as any,
  );
  const paymentsSvc = new PaymentsService(
    paymentsRepo,
    ordersRepo,
    gateway,
    refundsRepo,
    config as any,
  );

  const store =
    opts.paymentsLimit === undefined
      ? ({} as SlidingWindowLogStore)
      : new SlidingWindowLogStore();
  const limitConfig =
    opts.paymentsLimit === undefined
      ? { rules: {} }
      : {
          rules: {
            auth: { limit: 1000, windowMs: 60_000 },
            orders: { limit: 1000, windowMs: 60_000 },
            payments: { limit: opts.paymentsLimit, windowMs: 60_000 },
          },
        };

  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({ secret: JWT_TEST })],
    controllers: [OrdersController, OrderPaymentsController, PaymentsController],
    providers: [
      JwtAuthGuard,
      OptionalJwtAuthGuard,
      PaymentAccessGuard,
      RefundLedgerAccessGuard,
      RolesGuard,
      RateLimitGuard,
      Reflector,
      { provide: OrdersService, useValue: ordersSvc },
      { provide: PaymentsService, useValue: paymentsSvc },
      { provide: PAYMENT_GATEWAY, useValue: gateway },
      { provide: SlidingWindowLogStore, useValue: store },
      { provide: RATE_LIMIT_CONFIG, useValue: limitConfig },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  registerGlobalPipes(app);
  app.useGlobalFilters(new ErrorFormatFilter());
  await app.listen(0);

  const jwt = app.get(JwtService);
  const tokens = {
    owner: await jwt.signAsync({ sub: OWNER_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS }),
    other: await jwt.signAsync({ sub: OTHER_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS }),
    admin: await jwt.signAsync({ sub: ADMIN_ID, role: UserRole.ADMIN, typ: TOKEN_TYPE_ACCESS }),
  };
  return { app, tokens, resolves, menuReads };
}

function call(
  app: INestApplication,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
    let payload: string | undefined;
    if (opts.body !== undefined) {
      payload = JSON.stringify(opts.body);
      headers['content-type'] = 'application/json';
    }
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json: any;
          try { json = JSON.parse(raw); } catch { json = undefined; }
          resolve({ status: res.statusCode!, raw, json, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** ONE source for the four GET family surfaces; the id goes in
 * percent-encoded — express decodes the param BEFORE ParseUUIDPipe runs,
 * which is exactly what the pure oracle classifies. */
const seg = (s: string) => encodeURIComponent(s);
const ROUTES = {
  receipt: (id: string) => `/api/orders/${seg(id)}`,
  buyAgain: (id: string) => `/api/orders/${seg(id)}/buy-again-plan`,
  next: (id: string) => `/api/orders/${seg(id)}/next-statuses`,
  payments: (id: string) => `/api/orders/${seg(id)}/payments`,
} as const;
type RouteKey = keyof typeof ROUTES;
const ALL_ROUTES = Object.keys(ROUTES) as RouteKey[];

const mint = (id: string, ttl = 60, now = Date.now()) =>
  issueReceiptAccessToken(id, RECEIPT_TEST, ttl, now);

const attempt = async (ctx: string, fn: () => Promise<void>) => {
  try {
    await fn();
  } catch (e: any) {
    throw new Error(`${ctx}\n  -> ${e?.message ?? e}`);
  }
};

// Module-scoped corpora (session 185 / Phase 23 #2 lift): part 1's class
// sweep AND part 2's credential-cross arms must classify THE SAME shapes —
// duplicating the lists is how a silent no-op `.replace()` corpus drifts.
const malformed = [
  'nope',
  '9d9d9d9d', // truncated head
  UNKNOWN.slice(0, 35), // one short
  `${UNKNOWN}f`, // one long
  UNKNOWN.replace(/-/g, ''), // dashes removed (valid hex, invalid SHAPE)
  UNKNOWN.replace('e7e7', 'z7z7'), // non-hex letters
  ` ${UNKNOWN}`, // leading space (%20 — decodes BEFORE the pipe runs)
  `${UNKNOWN} `, // trailing space
  UNKNOWN.replace('-8e7e', '-8e-7'), // dash shift inside a group (6 segments)
  'x'.repeat(4096), // oversize junk segment
];
const validUnknown = [
  UNKNOWN,
  UNKNOWN.toUpperCase(), // ParseUUIDPipe AND isUuid are case-insensitive
  '00000000-0000-0000-0000-000000000000', // nil uuid is shape-VALID
  'e3b0c442-98fc-1c14-9afb-4c8996c6a0fb', // v1 nibble — 'all' accepts
  UNKNOWN.replace('-8e7e', '-ce7e'), // variant nibble c — 'all' accepts
];

describe('receipt family — one canonical envelope per class, every route', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };

  beforeAll(async () => {
    ({ app, tokens } = await boot());
  });
  afterAll(async () => { await app.close(); });

  // Liveness controls: every route really answers 200 on its authorized
  // rung, so an "all denials canonical" pass can never ride dead routing.
  it('controls: the four GET surfaces are LIVE and 200 on their rungs', async () => {
    const r1 = await call(app, 'GET', ROUTES.receipt(OWNED), { token: tokens.owner });
    expect([r1.status, r1.json.id]).toEqual([200, OWNED]);
    const r2 = await call(app, 'GET', ROUTES.buyAgain(OWNED), { token: tokens.owner });
    expect([r2.status, r2.json.orderId]).toEqual([200, OWNED]);
    const r3 = await call(app, 'GET', ROUTES.next(OWNED));
    expect([r3.status, r3.json.next]).toEqual([200, ['confirmed', 'cancelled']]);
    const r4 = await call(app, 'GET', ROUTES.payments(OWNED), { token: tokens.owner });
    expect([r4.status, Array.isArray(r4.json)]).toEqual([200, true]);
  });

  // Corpus SELF-CHECK: a silent no-op `.replace()` is exactly what burned
  // the first run here (two "malformed" entries were secretly the valid
  // UNKNOWN, then honestly 404'd). The classifications must be proven.
  it('corpus self-check: every malformed entry is !isUuid, every valid entry is isUuid', () => {
    for (const s of malformed) expect(isUuid(s)).toBe(false);
    for (const s of validUnknown) expect(isUuid(s)).toBe(true);
  });

  for (const shape of malformed) {
    for (const route of ALL_ROUTES) {
      const shown = JSON.stringify(shape.length > 18 ? `${shape.slice(0, 18)}..` : shape);
      it(`malformed ${shown} on ${route}: guard-vs-pipe precedence, then the ONE 400 (or 401 pre-auth)`, async () => {
        const ownerCtx = await call(app, 'GET', ROUTES[route](shape), { token: tokens.owner });
        // Bearer admitted (or the route is unguarded): the pipe answers.
        expect([ownerCtx.status, ownerCtx.raw]).toEqual([400, C_400_UUID]);
        // rt presentation admits PaymentAccessGuard but NEVER outranks the
        // shape pipe; on the ladder routes it changes nothing either.
        const rtCtx = await call(app, 'GET', `${ROUTES[route](shape)}?rt=${seg('junk.junk')}`);
        expect([rtCtx.status, rtCtx.raw]).toEqual([400, C_400_UUID]);
        // Optional/no-guard routes degrade a garbage bearer silently; R4
        // treats a bearer ATTEMPT strictly — its 401 wins over the pipe.
        const junk = await call(app, 'GET', ROUTES[route](shape), { token: 'not.a.jwt' });
        if (route === 'payments') {
          expect([junk.status, junk.raw]).toEqual([401, C_401_INVALID]);
        } else {
          expect([junk.status, junk.raw]).toEqual([400, C_400_UUID]);
        }
        if (route === 'payments') {
          const anon = await call(app, 'GET', ROUTES.payments(shape));
          // Guard BEFORE pipe: an anonymous caller learns NOTHING about id
          // shape — malformed and valid ids answer the same 401 bytes.
          expect([anon.status, anon.raw]).toEqual([401, C_401_MISSING]);
        }
      });
    }
  }

  for (const shape of validUnknown) {
    it(`shape-valid unknown id ${shape.slice(0, 8)}.. answers the ONE 404 on every route`, async () => {
      for (const route of ALL_ROUTES) {
        const res = await call(app, 'GET', ROUTES[route](shape), { token: tokens.owner });
        expect(res.status).toBe(404);
        expect(res.raw).toBe(C_404);
      }
    });
  }

  it('the router-404 class is a DIFFERENT shape — a path echo, never a resource oracle', async () => {
    // Empty/double segments and unknown children never reach the family
    // routes: express answers its own NotFound. Pin that this envelope is
    // NOT the canonical order 404 and leaks only the requested path (which
    // the client already knew) — no order identity either way. The
    // boundary the malformed sweep deliberately excludes.
    const a = await call(app, 'GET', '/api/orders//next-statuses');
    expect(a.status).toBe(404);
    expect(a.raw).not.toBe(C_404);
    expect(a.json.error.code).toBe('NOT_FOUND');
    expect(a.json.error.message).toBe('Cannot GET /api/orders//next-statuses');
    expect(a.json.error.details).toBeNull();
    const b = await call(app, 'GET', `/api/orders/${seg(UNKNOWN)}/no-such-child`);
    expect(b.status).toBe(404);
    expect(b.json.error.message).toBe(`Cannot GET /api/orders/${UNKNOWN}/no-such-child`);
    // Same path answers identically whether the id resolves or not: the
    // router class CANNOT be an existence probe.
    const c = await call(app, 'GET', `/api/orders/${seg(GUEST)}/no-such-child`);
    expect(c.status).toBe(404);
    expect(c.json.error.code).toBe('NOT_FOUND');
    expect(c.json.error.message).toBe(`Cannot GET /api/orders/${GUEST}/no-such-child`);
  });

  it('R4 accepts ONLY bearer/rt: the RIGHT contactEmail is not a payment rung', async () => {
    const res = await call(app, 'GET', `${ROUTES.payments(OWNED)}?contactEmail=${seg(PROOF)}`);
    expect([res.status, res.raw]).toEqual([401, C_401_MISSING]);
  });

  it('rt transport junk crosses: array collapses to 404, bracket keys cannot impersonate a capability', async () => {
    // Repeated key = array admitted by presence, String()-coerced by the
    // pipe, denied by the verifier (session-132 wire truth at the family
    // level): the canonical 404 everywhere, never 500.
    for (const route of ['receipt', 'buyAgain', 'payments'] as RouteKey[]) {
      const arr = await call(app, 'GET', `${ROUTES[route](GUEST)}?rt=a&rt=b`);
      expect([arr.status, arr.raw]).toEqual([404, C_404]);
    }
    // express-5 simple query parser keeps 'rt[x]' a LITERAL top-level key:
    // req.query.rt stays undefined — PaymentAccessGuard sees NO capability
    // (the pre-auth 401), while the optional-guard routes answer the
    // ordinary ladder 404. Bracket syntax cannot forge admission.
    const bracket = `rt${encodeURIComponent('[x]')}=y`;
    const onReceipt = await call(app, 'GET', `${ROUTES.receipt(GUEST)}?${bracket}`);
    expect([onReceipt.status, onReceipt.raw]).toEqual([404, C_404]);
    const onPayments = await call(app, 'GET', `${ROUTES.payments(GUEST)}?${bracket}`);
    expect([onPayments.status, onPayments.raw]).toEqual([401, C_401_MISSING]);
  });

  it('empty-valued rt= IS a presentation (admits R4) yet always denies canonical', async () => {
    // Guard presence check is `!= null` — an empty string passes presence,
    // the verifier denies: 404 on the guest order, never 401, never 500.
    const onGuest = await call(app, 'GET', `${ROUTES.payments(GUEST)}?rt=`);
    expect([onGuest.status, onGuest.raw]).toEqual([404, C_404]);
    const onOwned = await call(app, 'GET', `${ROUTES.payments(OWNED)}?rt=`);
    expect([onOwned.status, onOwned.raw]).toEqual([404, C_404]); // rt on an OWNED order: tier denial
  });
});

describe('receipt family — case flips ride the ROW but not the rt rung', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };

  beforeAll(async () => {
    ({ app, tokens } = await boot());
  });
  afterAll(async () => { await app.close(); });

  const UPPER = OWNED.toUpperCase();

  it('bearer and typed-proof rungs fold case (uuid equality + email normalizer)', async () => {
    const bearer = await call(app, 'GET', ROUTES.receipt(UPPER), { token: tokens.owner });
    expect(bearer.status).toBe(200);
    expect(bearer.json.id).toBe(OWNED); // the stored lowercase is what serializes
    const proof = await call(app, 'GET', `${ROUTES.receipt(UPPER)}?contactEmail=${seg(PROOF)}`);
    expect(proof.status).toBe(200);
  });

  it('the rt rung binds the EXACT id string: a case-flipped path denies as the canonical 404', async () => {
    // verifyReceiptAccessToken compares boundOrderId !== orderId BYTE-WISE.
    // Postgres would hit the row either way, so the ladder — not the read —
    // is what denies. Tokens ride only the stored-case presentation
    // (emails ship exactly that); this bites hand-edited links.
    const token = mint(OWNED);
    expect(verifyReceiptAccessToken(token, UPPER, RECEIPT_TEST)).toBe(false);
    const flip = await call(app, 'GET', `${ROUTES.receipt(UPPER)}?rt=${seg(token)}`);
    expect([flip.status, flip.raw]).toEqual([404, C_404]);
    const flipPay = await call(app, 'GET', `${ROUTES.payments(UPPER)}?rt=${seg(token)}`);
    expect([flipPay.status, flipPay.raw]).toEqual([404, C_404]);
    // The exact-case presentation unlocks (the control).
    const exact = await call(app, 'GET', `${ROUTES.receipt(OWNED)}?rt=${seg(token)}`);
    expect(exact.status).toBe(200);
  });

  it('next-statuses is PUBLIC by design: existence rides it, tokens do not', async () => {
    // R3 has no ladder — pin the shipped contract (it exposes only the
    // STATUS-FLOW shape, never order content).
    const res = await call(app, 'GET', `${ROUTES.next(OWNED)}?rt=${seg(mint(GUEST))}&contactEmail=${seg(PROOF)}`);
    expect([res.status, res.json.next]).toEqual([200, ['confirmed', 'cancelled']]);
    const gone = await call(app, 'GET', ROUTES.next(UNKNOWN));
    expect([gone.status, gone.raw]).toEqual([404, C_404]);
  });
});

describe('receipt family — seeded property sweeps (agreement with the pure oracles)', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };
  let resolves: (s: string) => boolean;

  beforeAll(async () => {
    ({ app, tokens, resolves } = await boot());
  });
  afterAll(async () => { await app.close(); });

  /**
   * 80 generated shapes over three representative contexts; per shape the
   * prediction is pure-function:
   *   !isUuid(shape)                     -> 400 C_400_UUID on all three
   *   isUuid, not resolving (anonymous R1) -> 404 C_404
   *   isUuid, R3 (public)                -> 200 iff the row resolves
   *   isUuid, R4 foreign bearer          -> 200 iff shape == GUEST (guest
   *                                        orders are listable by any
   *                                        authenticated caller), else 404
   * Zero 5xx everywhere; both classes MUST appear (anti-vacuity).
   */
  it('80 generated uuid shapes: HTTP class == isUuid(shape), bytes canonical, zero 5xx', async () => {
    const rng = makeRng(0xe717);
    const POOL = 'abcdefgzyG !-0123456789+.~'.split('');
    let invalid = 0;
    let valid = 0;
    for (let n = 0; n < 80; n++) {
      const base = n % 5 === 0 ? GUEST : UNKNOWN;
      const b = [...base];
      const op = rng.int(4);
      if (op === 0) b[rng.int(b.length)] = rng.pick(POOL);
      else if (op === 1) b.splice(rng.int(b.length), 1);
      else if (op === 2) b.splice(rng.int(b.length), 0, rng.pick(POOL));
      else b.length = rng.int(36); // truncation (may empty the segment)
      if (n % 7 === 3 && b.includes('-')) b.splice(b.indexOf('-'), 1);
      const shape = b.join('');
      if (!shape) continue; // empty segment = route-mismatch class, pinned separately
      const shapeOk = isUuid(shape);
      if (shapeOk) valid++; else invalid++;
      const isGuestShape = shape.toLowerCase() === GUEST;
      await attempt(
        `shape seed=0xe717 n=${n} ok=${shapeOk} shape=${JSON.stringify(shape.slice(0, 40))}`,
        async () => {
          const r1 = await call(app, 'GET', ROUTES.receipt(shape)); // anonymous
          const r3 = await call(app, 'GET', ROUTES.next(shape)); // public
          const r4 = await call(app, 'GET', ROUTES.payments(shape), { token: tokens.other });
          for (const res of [r1, r3, r4]) {
            expect(res.status).toBeLessThan(500);
            expect(res.status).not.toBe(429);
          }
          if (!shapeOk) {
            expect([r1.status, r1.raw]).toEqual([400, C_400_UUID]);
            expect([r3.status, r3.raw]).toEqual([400, C_400_UUID]);
            expect([r4.status, r4.raw]).toEqual([400, C_400_UUID]);
          } else {
            // anonymous on R1 has no rung: valid shape always 404s.
            expect([r1.status, r1.raw]).toEqual([404, C_404]);
            if (resolves(shape)) {
              expect(r3.status).toBe(200);
              if (isGuestShape) expect(r4.status).toBe(200);
              else expect([r4.status, r4.raw]).toEqual([404, C_404]);
            } else {
              expect([r3.status, r3.raw]).toEqual([404, C_404]);
              expect([r4.status, r4.raw]).toEqual([404, C_404]);
            }
          }
        },
      );
    }
    expect(invalid).toBeGreaterThan(10);
    expect(valid).toBeGreaterThan(0);
  }, 90_000);

  /** Deterministic sig mutations of a real token (session-135 doctrine:
   * agreement with the pure verifier, NOT a blanket "every mutation 404s"). */
  function mutateToken(base: string, rng: ReturnType<typeof makeRng>, n: number): string {
    const dot = base.lastIndexOf('.');
    const payload = base.slice(0, dot);
    const sig = base.slice(dot + 1);
    switch (n % 6) {
      case 0: // trailing '=' pad — Node's base64url skips it: EQUIVALENT, unlocks
        return `${payload}.${sig}=`;
      case 1: { // last sig char flipped INSIDE the 2 ignored low bits: unlocks
        const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        const last = sig[sig.length - 1];
        const v = ALPHA.indexOf(last);
        const group = v - (v % 4); // same top-4 bits, next char in the group of 4
        const alt = ALPHA[group + ((v % 4) + 1) % 4];
        return `${payload}.${sig.slice(0, -1)}${alt}`;
      }
      case 2: { // payload mutation — HMAC covers the raw string: never unlocks
        const i = rng.int(payload.length);
        return `${payload.slice(0, i)}${payload[i] === 'a' ? 'b' : 'a'}${payload.slice(i + 1)}.${sig}`;
      }
      case 3:
        return `${payload}.`; // empty sig
      case 4:
        return `${sig}.${payload}`; // segment swap
      default:
        return 'junk'; // structurally dead
    }
  }

  it('60 rt mutations on the guest order: HTTP == verifyReceiptAccessToken on receipt/buy/pay-list', async () => {
    const rng = makeRng(0xbeef17);
    const real = mint(GUEST);
    let unlock = 0;
    let deny = 0;
    for (let n = 0; n < 60; n++) {
      const t = mutateToken(real, rng, n);
      const ok = verifyReceiptAccessToken(t, GUEST, RECEIPT_TEST);
      if (ok) unlock++; else deny++;
      const qs = `?rt=${seg(t)}`;
      await attempt(`rt seed=0xbeef17 n=${n} ok=${ok} tok=${JSON.stringify(t.slice(0, 40))}`, async () => {
        for (const route of ['receipt', 'buyAgain', 'payments'] as RouteKey[]) {
          const res = await call(app, 'GET', ROUTES[route](GUEST) + qs);
          expect(res.status).toBeLessThan(500);
          if (ok) {
            expect(res.status).toBe(200);
          } else {
            expect([res.status, res.raw]).toEqual([404, C_404]);
          }
        }
        // Cross: a malformed id + the SAME valid token is still the pipe's
        // 400 — the capability never outranks the shape.
        if (ok) {
          const cross = await call(app, 'GET', `${ROUTES.receipt('nope')}${qs}`);
          expect([cross.status, cross.raw]).toEqual([400, C_400_UUID]);
        }
      });
    }
    expect(unlock).toBeGreaterThan(0); // the equivalent-encoding class is REAL
    expect(deny).toBeGreaterThan(10);
  }, 90_000);

  it('a valid rt NEVER unlocks an owned order on the payment LIST rung (tier = 404 canonical)', async () => {
    // Capability tier (session 136): read-or-list of an ACCOUNTED order
    // always needs the bearer — mailbox access never becomes money access.
    const token = mint(OWNED);
    expect(verifyReceiptAccessToken(token, OWNED, RECEIPT_TEST)).toBe(true);
    const list = await call(app, 'GET', `${ROUTES.payments(OWNED)}?rt=${seg(token)}`);
    expect([list.status, list.raw]).toEqual([404, C_404]);
    // ...while the SAME token READS the receipt (rung 4 has no tier):
    const view = await call(app, 'GET', `${ROUTES.receipt(OWNED)}?rt=${seg(token)}`);
    expect(view.status).toBe(200);
  });
});

describe('receipt family — the 429 class (money rung canonical; GET surfaces never throttle)', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };

  beforeAll(async () => {
    ({ app, tokens } = await boot({ paymentsLimit: 2 }));
  });
  afterAll(async () => { await app.close(); });

  const strip429Dynamics = (raw: string) =>
    raw.replace(/"retry_after_sec":\d+/, '"retry_after_sec":~');

  it('POST /payments drains the bucket, then answers the ONE 429 envelope', async () => {
    const body = { orderId: GUEST }; // guest order: any authenticated payer
    const r1 = await call(app, 'POST', '/api/payments', { body, token: tokens.other });
    expect(r1.status).toBe(201);
    const r2 = await call(app, 'POST', '/api/payments', { body, token: tokens.other });
    expect(r2.status).toBe(201); // replay of the live pending attempt
    const r3 = await call(app, 'POST', '/api/payments', { body, token: tokens.other });
    expect(r3.status).toBe(429);
    expect(r3.json.error.code).toBe('RATE_LIMITED');
    expect(r3.json.error.message).toBe(`Too many requests ${EM_DASH} please retry shortly`);
    expect(r3.json.error.details.bucket).toBe('payments');
    expect(r3.json.error.details.window_sec).toBe(60);
    expect(r3.json.error.details.req_id).toBeNull();
    expect(r3.json.error.details.retry_after_sec).toBeGreaterThanOrEqual(1);
    expect(r3.json.error.details.retry_after_sec).toBeLessThanOrEqual(60);
    expect(r3.headers['retry-after']).toBe(String(r3.json.error.details.retry_after_sec));
    expect(r3.headers['x-ratelimit-limit']).toBe('2');
    expect(r3.headers['x-ratelimit-remaining']).toBe('0');
    const r4 = await call(app, 'POST', '/api/payments', { body, token: tokens.other });
    expect(r4.status).toBe(429);
    // Byte identity across throttle responses once the dynamic countdown is
    // masked — the ONLY thing that moves between throttled answers.
    expect(strip429Dynamics(r4.raw)).toBe(strip429Dynamics(r3.raw));
  });

  it('while drained, the 429 BEATS the 401 and the 400 (guard order is the contract)', async () => {
    // anonymous + empty body: @UseGuards(RateLimitGuard, PaymentAccessGuard)
    // — the throttle answer wins, never an auth oracle.
    const anon = await call(app, 'POST', '/api/payments', { body: {} });
    expect(anon.status).toBe(429);
    expect(anon.json.error.code).toBe('RATE_LIMITED');
    // malformed payment id: guards precede pipes, so even the pipe class
    // loses to the drained bucket.
    const mal = await call(app, 'POST', '/api/payments/nope/capture', { token: tokens.other });
    expect(mal.status).toBe(429);
    expect(mal.json.error.code).toBe('RATE_LIMITED');
  });

  it('GET surfaces never throttle: 25-deep floods ride their own ladder classes', async () => {
    const seen = new Set<number>();
    for (let i = 0; i < 25; i++) {
      const a = await call(app, 'GET', ROUTES.receipt(GUEST)); // 404 (no proof)
      const b = await call(app, 'GET', ROUTES.next(GUEST)); // 200 public
      const c = await call(app, 'GET', ROUTES.payments(GUEST)); // 401 (no capability)
      const d = await call(app, 'GET', ROUTES.receipt('nope'), { token: tokens.owner }); // 400
      for (const res of [a, b, c, d]) {
        seen.add(res.status);
        expect(res.status).not.toBe(429);
      }
      expect([a.status, a.raw]).toEqual([404, C_404]);
      expect(b.status).toBe(200);
      expect([c.status, c.raw]).toEqual([401, C_401_MISSING]);
      expect([d.status, d.raw]).toEqual([400, C_400_UUID]);
    }
    // Reads never refill the money bucket: the POST still sheds after 100
    // family GETs.
    const still = await call(app, 'POST', '/api/payments', { body: { orderId: GUEST }, token: tokens.other });
    expect(still.status).toBe(429);
    expect([...seen].sort((x, y) => x - y)).toEqual([200, 400, 401, 404]);
  }, 60_000);

  it('the refunds route sits OUTSIDE the payments bucket: drained money never 429s its 401', async () => {
    const res = await call(app, 'GET', `/api/payments/${seg(UNKNOWN)}/refunds`);
    expect([res.status, res.raw]).toEqual([401, C_401_MISSING]);
  });
});

// ===========================================================================
// PART 2 (Phase 23 #4) — the ladder CROSS itself over the same harness.
// Session 175 swept R2/R3 at the envelope-CLASS level (uuid shape, rt
// mutations); its "Left for next sessions" kept two truths open: the
// buy-again case-cross was only swept at the shape class, and NO arm
// crossed credentials against each other. These blocks extend the family
// doctrine to the ladder:
//   A) R2 x (5 bearer contexts x 3 proof arms x 4 rt arms) x 2 fixtures:
//      the HTTP answer AGREES with the pure OR-ladder oracle per combo;
//      every denial is the byte-identical C_404, serializes ONLY the
//      error key, and runs ZERO menu reads (the ladder denies BEFORE the
//      plan is computed — no oracle widened through the body);
//   B) a 200 plan is byte-identical whichever rung unlocked it — the
//      credential class is invisible in the payload;
//   C) R3 (public, no guard): malformed/unknown/resolved answer the
//      pipe/ladder classes IDENTICALLY in every credential context —
//      credentials are inert there — pinned side-by-side against R4's
//      guard-before-pipe precedence (the same anonymous malformed id is
//      a 400 on R3 and a 401 on R4: the guard inventory IS the wire).
// ===========================================================================

type BearerKey = 'owner' | 'other' | 'admin' | 'junk';

const FIXTURES: Array<{ id: string; userId: string | null; contactEmail: string }> = [
  { id: OWNED, userId: OWNER_ID, contactEmail: PROOF },
  { id: GUEST, userId: null, contactEmail: 'guest@example.com' },
];

/** Mirrors the viewer shape the OptionalJwtAuthGuard hands the service.
 * A garbage bearer DEGRADES to anonymous (pinned class in part 1), so it
 * shares the null viewer — that equivalence is itself the contract. */
const viewerFor = (bearer?: BearerKey) =>
  bearer === 'owner'
    ? { sub: OWNER_ID, role: UserRole.CUSTOMER }
    : bearer === 'other'
      ? { sub: OTHER_ID, role: UserRole.CUSTOMER }
      : bearer === 'admin'
        ? { sub: ADMIN_ID, role: UserRole.ADMIN }
        : null;

/** The pure OR-ladder, one-for-one against findOneForViewer's predicate:
 * admin OR owner-bearer (only for userId-stamped rows) OR exact-normalized
 * typed proof OR a valid rt bound to the EXACT presented id string. */
const unlockPredicted = (
  f: { id: string; userId: string | null; contactEmail: string },
  bearer: BearerKey | undefined,
  proofRaw: string | undefined,
  rt: string | undefined,
): boolean => {
  const v = viewerFor(bearer);
  const proof = normalizeContactEmail(proofRaw);
  return (
    v?.role === UserRole.ADMIN ||
    (v != null && f.userId != null && f.userId === v.sub) ||
    (proof != null && proof === f.contactEmail) ||
    verifyReceiptAccessToken(rt, f.id, RECEIPT_TEST)
  );
};

describe('R2 buy-again-plan — bearer x proof x rt ladder cross (oracle agreement, zero menu reads on denial)', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };
  let menuReads: jest.Mock;

  beforeAll(async () => {
    ({ app, tokens, menuReads } = await boot());
  });
  afterAll(async () => {
    await app.close();
  });

  const bearerToken = (b?: BearerKey) =>
    b === undefined || b === 'junk' ? undefined : tokens[b];

  for (const f of FIXTURES) {
    it(`R2 x ${f.userId === null ? 'GUEST row (userId NULL)' : 'OWNED row'}: 60 credential combos == the pure OR-ladder, denials read no menu row`, async () => {
      let unlocks = 0;
      let denials = 0;
      for (const bearer of [undefined, 'owner', 'other', 'admin', 'junk'] as Array<
        BearerKey | undefined
      >) {
        for (const proofRaw of [undefined, f.contactEmail, 'nope@example.com']) {
          // rt arms: valid (exact id), expired, foreign (valid signature,
          // bound to the OTHER fixture's id), absent.
          for (const rtKind of [undefined, 'valid', 'expired', 'foreign'] as const) {
            const rt =
              rtKind === undefined
                ? undefined
                : rtKind === 'valid'
                  ? mint(f.id)
                  : rtKind === 'expired'
                    ? mint(f.id, 1, Date.now() - 60_000)
                    : mint(f.id === OWNED ? GUEST : OWNED);
            const parts: string[] = [];
            if (rtKind !== undefined) parts.push(`rt=${seg(rt!)}`);
            if (proofRaw !== undefined) parts.push(`contactEmail=${seg(proofRaw)}`);
            const qs = parts.length ? `?${parts.join('&')}` : '';
            const predicted = unlockPredicted(f, bearer, proofRaw, rt);
            const before = menuReads.mock.calls.length;
            const res = await call(app, 'GET', ROUTES.buyAgain(f.id) + qs, {
              token: bearer === 'junk' ? 'not.a.jwt' : bearerToken(bearer),
            });
            const delta = menuReads.mock.calls.length - before;
            await attempt(
              `combo bearer=${bearer ?? 'anon'} proof=${
                proofRaw === undefined ? 'none' : proofRaw === f.contactEmail ? 'right' : 'wrong'
              } rt=${rtKind ?? 'none'}`,
              async () => {
                expect(res.status).toBeLessThan(500);
                if (predicted) {
                  unlocks++;
                  expect([res.status, delta]).toEqual([200, 1]);
                } else {
                  denials++;
                  expect([res.status, res.raw, delta]).toEqual([404, C_404, 0]);
                  // The envelope is the ONLY key — no plan fragment, no
                  // orderId/orderCode/lines even null-shelled.
                  expect(Object.keys(res.json)).toEqual(['error']);
                }
              },
            );
          }
        }
      }
      // Anti-vacuity BOTH ways. Per-fixture arithmetic (60 combos =
      // 5 bearer x 3 proof x 4 rt): a no-advantage bearer context unlocks
      // in 6 of its 12 (proof-right x 4 rt arms + rt-valid x 2 non-right
      // proofs). OWNED: admin(12)+owner(12)+3 plain contexts(18) = 42
      // unlocks / 18 denials; GUEST (owner rung inert): 12+24 = 36 / 24.
      expect(unlocks).toBeGreaterThan(30);
      expect(denials).toBeGreaterThan(10);
    }, 90_000);
  }

  it('R2: the SAME rt capability READS an owned order but is tier-denied on R4 (read != money)', async () => {
    const token = mint(OWNED);
    const plan = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?rt=${seg(token)}`);
    expect(plan.status).toBe(200); // rung 4 has no tier on the read family
    const list = await call(app, 'GET', `${ROUTES.payments(OWNED)}?rt=${seg(token)}`);
    expect([list.status, list.raw]).toEqual([404, C_404]); // session-136 tier
  });

  it('R2: plan bytes are identical whichever rung unlocked (no rung fingerprint in the body)', async () => {
    const viaBearer = await call(app, 'GET', ROUTES.buyAgain(OWNED), { token: tokens.owner });
    const viaAdmin = await call(app, 'GET', ROUTES.buyAgain(OWNED), { token: tokens.admin });
    const viaProof = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?contactEmail=${seg(PROOF)}`);
    const viaRt = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?rt=${seg(mint(OWNED))}`);
    for (const res of [viaBearer, viaAdmin, viaProof, viaRt]) expect(res.status).toBe(200);
    expect(viaAdmin.raw).toBe(viaBearer.raw);
    expect(viaProof.raw).toBe(viaBearer.raw);
    expect(viaRt.raw).toBe(viaBearer.raw);
    // ...while the guest row unlocked by its own proof differs ONLY by
    // order identity — the SHAPE (key set) is rung-agnostic.
    const guestViaProof = await call(app, 'GET', `${ROUTES.buyAgain(GUEST)}?contactEmail=${seg('guest@example.com')}`);
    const guestViaRt = await call(app, 'GET', `${ROUTES.buyAgain(GUEST)}?rt=${seg(mint(GUEST))}`);
    expect(guestViaProof.raw).toBe(guestViaRt.raw);
    expect(Object.keys(guestViaProof.json).sort()).toEqual(Object.keys(viaBearer.json).sort());
  });

  it('R2 case flips ride the ROW on bearer/proof; the rt rung binds the exact id string and denies BEFORE the menu read', async () => {
    // Session 175 left this arm to part 2: on the fake map the row rides
    // ANY case (Postgres uuid equality — the live smoke re-proves it on
    // the real driver); the rt rung's BYTE comparison denies the flipped
    // presentation. The menuReads delta is the sharp end: a hypothetical
    // implementation that computed the plan FIRST would read the menu on
    // the flip too — zero reads proves the ladder denied, not the read.
    const UPPER = OWNED.toUpperCase();
    const token = mint(OWNED);
    const before = menuReads.mock.calls.length;
    const bearer = await call(app, 'GET', ROUTES.buyAgain(UPPER), { token: tokens.owner });
    expect([bearer.status, bearer.json.orderId, menuReads.mock.calls.length - before]).toEqual([
      200,
      OWNED, // stored lowercase serializes — the path case is invisible
      1,
    ]);
    const proof = await call(app, 'GET', `${ROUTES.buyAgain(UPPER)}?contactEmail=${seg(PROOF)}`);
    expect(proof.status).toBe(200);
    const beforeFlip = menuReads.mock.calls.length;
    const flip = await call(app, 'GET', `${ROUTES.buyAgain(UPPER)}?rt=${seg(token)}`, {});
    expect([flip.status, flip.raw, menuReads.mock.calls.length - beforeFlip]).toEqual([404, C_404, 0]);
    const exact = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?rt=${seg(token)}`);
    expect(exact.status).toBe(200);
  });

  it('R2: the contact-email normalizer rides the ladder (trim + case-fold unlock; the near-miss does not)', async () => {
    for (const variant of ['  proof@EXAMPLE.com  ', 'PROOF@example.com', 'proof@example.com']) {
      const res = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?contactEmail=${seg(variant)}`);
      expect([res.status, res.json.orderId]).toEqual([200, OWNED]);
    }
    const nearMiss = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?contactEmail=${seg('proof@example.comx')}`);
    expect([nearMiss.status, nearMiss.raw]).toEqual([404, C_404]);
    const empty = await call(app, 'GET', `${ROUTES.buyAgain(OWNED)}?contactEmail=${seg('   ')}`);
    expect([empty.status, empty.raw]).toEqual([404, C_404]); // whitespace normalizes to NULL, not to a proof
  });

  it('R2 vs R1 denials are ONE 404 FAMILY: the same failing combos answer byte-identically on both', async () => {
    for (const combo of [
      { qs: '', token: tokens.other },
      { qs: `?contactEmail=${seg('nope@example.com')}`, token: tokens.other },
      { qs: `?rt=${seg(mint(GUEST))}`, token: undefined }, // foreign rt on OWNED
      { qs: `?rt=${seg(mint(OWNED, 1, Date.now() - 60_000))}`, token: undefined }, // expired
    ] as Array<{ qs: string; token: string | undefined }>) {
      const onReceipt = await call(app, 'GET', ROUTES.receipt(OWNED) + combo.qs, { token: combo.token });
      const onBuyAgain = await call(app, 'GET', ROUTES.buyAgain(OWNED) + combo.qs, { token: combo.token });
      expect([onReceipt.status, onReceipt.raw]).toEqual([404, C_404]);
      expect(onBuyAgain.raw).toBe(onReceipt.raw);
    }
  });
});

describe('R3 next-statuses — the no-guard route: credentials are inert, the pipe answers first', () => {
  let app: INestApplication;
  let tokens: { owner: string; other: string; admin: string };

  beforeAll(async () => {
    ({ app, tokens } = await boot());
  });
  afterAll(async () => {
    await app.close();
  });

  const credContexts = () =>
    [
      { label: 'anonymous', opts: {} as { token?: string }, qs: '' },
      { label: 'owner-bearer', opts: { token: tokens.owner }, qs: '' },
      { label: 'foreign-bearer', opts: { token: tokens.other }, qs: '' },
      { label: 'admin-bearer', opts: { token: tokens.admin }, qs: '' },
      { label: 'garbage-bearer', opts: { token: 'not.a.jwt' }, qs: '' },
      { label: 'right-proof', opts: {}, qs: `?contactEmail=${seg(PROOF)}` },
      { label: 'wrong-proof', opts: {}, qs: `?contactEmail=${seg('nope@example.com')}` },
      { label: 'valid-rt', opts: {}, qs: `?rt=${seg(mint(OWNED))}` },
    ] as const;

  it('malformed ids: the pipe answers the ONE 400 in EVERY credential context — no guard pre-empts it', async () => {
    for (const shape of malformed) {
      const shown = JSON.stringify(shape.length > 18 ? `${shape.slice(0, 18)}..` : shape);
      for (const ctx of credContexts()) {
        const res = await call(app, 'GET', ROUTES.next(shape) + ctx.qs, ctx.opts);
        await attempt(`R3 malformed ${shown} ctx=${ctx.label}`, async () => {
          expect([res.status, res.raw]).toEqual([400, C_400_UUID]);
        });
      }
    }
  }, 90_000);

  it('shape-valid unknown ids: the ONE 404 in every context — not even an ADMIN bearer probes existence', async () => {
    for (const shape of validUnknown) {
      for (const ctx of credContexts()) {
        const res = await call(app, 'GET', ROUTES.next(shape) + ctx.qs, ctx.opts);
        await attempt(`R3 unknown ${shape.slice(0, 8)}.. ctx=${ctx.label}`, async () => {
          expect([res.status, res.raw]).toEqual([404, C_404]);
        });
      }
    }
  });

  it('resolved ids: byte-identical 200 in EVERY context — the status flow is public BY DESIGN, credentials change nothing', async () => {
    const C_200 = '{"next":["confirmed","cancelled"]}';
    for (const id of [OWNED, GUEST]) {
      for (const ctx of credContexts()) {
        const res = await call(app, 'GET', ROUTES.next(id) + ctx.qs, ctx.opts);
        await attempt(`R3 id=${id.slice(0, 8)}.. ctx=${ctx.label}`, async () => {
          expect([res.status, res.raw]).toEqual([200, C_200]);
        });
      }
    }
  });

  it('the guard inventory IS the wire: the SAME anonymous requests split R3 (pipe) from R4 (guard-first)', async () => {
    const r3mal = await call(app, 'GET', ROUTES.next('nope'));
    const r4mal = await call(app, 'GET', ROUTES.payments('nope'));
    expect([r3mal.status, r3mal.raw]).toEqual([400, C_400_UUID]);
    expect([r4mal.status, r4mal.raw]).toEqual([401, C_401_MISSING]);
    const r3unk = await call(app, 'GET', ROUTES.next(UNKNOWN));
    const r4unk = await call(app, 'GET', ROUTES.payments(UNKNOWN));
    expect([r3unk.status, r3unk.raw]).toEqual([404, C_404]);
    expect([r4unk.status, r4unk.raw]).toEqual([401, C_401_MISSING]);
    // A garbage bearer on a RESOLVED id: R3 serves its 200 (no guard
    // consumes the header at all), R4 answers its strict 401.
    const r3junk = await call(app, 'GET', ROUTES.next(OWNED), { token: 'not.a.jwt' });
    expect([r3junk.status, r3junk.raw]).toEqual([200, '{"next":["confirmed","cancelled"]}']);
    const r4junk = await call(app, 'GET', ROUTES.payments(OWNED), { token: 'not.a.jwt' });
    expect([r4junk.status, r4junk.raw]).toEqual([401, C_401_INVALID]);
  });
});
