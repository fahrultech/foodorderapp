import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { RestaurantMetricsController } from './restaurant-metrics.controller';
import { PayoutsController } from './payouts.controller';
import { RestaurantsService } from './restaurants.service';
import { PayoutsService } from './payouts.service';
import { Restaurant } from './restaurant.entity';
import { RestaurantPayout } from './restaurant-payout.entity';
import { RequestMetricsService } from '../common/metrics/request-metrics.service';
import { MetricsPersistenceService } from '../common/metrics/metrics-persistence.service';
import { isUuid } from '../common/uuid';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { makeRng } from '../common/fuzz/fuzz-harness';

/**
 * Portal-rung error-envelope parity sweep (Phase 22 #1) — the session-175
 * canonical-envelope doctrine extended to the OWNER-scoped restaurant
 * surfaces:
 *   P1 GET /api/restaurants/:id/metrics  (JwtAuthGuard + RolesGuard OWNER)
 *   P2 GET /api/restaurants/:id/payouts  (same guard ladder)
 * Unlike the receipt family (optional/soft guards), both routes stand
 * behind a HARD auth guard AND a role guard, so the sweep adds a class
 * the family never saw: the ROLE denial beats the shape pipe — a valid
 * CUSTOMER/DRIVER token learns NOTHING about id shape (malformed and
 * valid ids answer the SAME 403 bytes), exactly the session-175
 * pre-auth-no-oracle doctrine one rung further in. Asserts:
 *   1. ONE byte-identical envelope per class across both routes: the
 *      ParseUUIDPipe 400 (admitted OWNER/ADMIN callers only), the 401
 *      missing/invalid pair, the 403 role denial, the 403 foreign-owner
 *      denial, and the 404 'Restaurant not found';
 *   2. guard-before-pipe precedence at BOTH rungs: anonymous -> 401,
 *      auth-attempt-with-junk-bearer -> 401, wrong role -> 403, and only
 *      then the pipe's 400 — every denial class byte-stable over the
 *      malformed/valid cross;
 *   3. the OWNER vs ADMIN crosses over the REAL getOwned ladder (admins
 *      bypass ownership, never shape/role guards): admin + foreign -> 200,
 *      admin + unknown -> 404 (bypass does not mint an oracle);
 *   4. a seeded malformed-shape sweep AGREES with the pure oracle isUuid()
 *      (ParseUUIDPipe 'all' is the same regex; nil/v1/variant-c are
 *      shape-VALID -> 404, never 400), zero 5xx, both classes present;
 *   5. case flips ride the ROW: the fake restaurant/payout lookups
 *      case-fold to model Postgres uuid equality (the live smoke proves
 *      that modeling claim on the real driver), and the metrics snapshot
 *      CANONICALIZES the echo — restaurantSnapshot lowercases, so an
 *      upper-case presentation rides the same bucket and serializes the
 *      stored lowercase id (the read is identity-normalized, unlike the
 *      receipt rt rung which binds the exact string);
 *   6. the session-85 scoped-payload rule MECHANICALLY on the owner rung:
 *      exact key sets, no `throttled`, no `stored`, and the serialized
 *      body never contains a foreign restaurant id or a foreign payout
 *      row's identity/amounts — with the global snapshot cross-checked
 *      LARGER (anti-vacuity: the counter is alive).
 * Real controllers + real guards + real UuidParam pipes + real global
 * pipes + real ErrorFormatFilter + REAL RestaurantsService/PayoutsService
 * over live sockets; fake persistence + stubbed durability store only
 * (its arithmetic is pinned in metrics-persistence.spec; the controller
 * passthrough is what this sweep exercises — the session-98 precedent).
 */

const JWT_TEST = 'portal-envelope-sweep-auth-secret';

const RID = '11111111-1111-4111-8111-111111111111';
const FOREIGN_RID = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '7e7e7e7e-7e7e-4e7e-8e7e-7e7e7e7e7e7e';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_OWNER_ID = 'abababab-abab-4bab-8bab-abababababab';
const ADMIN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CUST_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DRIVER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const C_404 = JSON.stringify({
  error: { code: 'NOT_FOUND', message: 'Restaurant not found', details: null },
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
const C_403_ROLE = JSON.stringify({
  error: { code: 'FORBIDDEN', message: 'Insufficient role', details: null },
});
const C_403_FOREIGN = JSON.stringify({
  error: { code: 'FORBIDDEN', message: 'You do not own this restaurant', details: null },
});

type Res = { status: number; raw: string; json: any; headers: http.IncomingHttpHeaders };

async function boot() {
  // Case-folded map: Postgres uuid equality normalizes case, so a
  // case-flipped VALID-SHAPE presentation hits the same row on the real
  // driver. An exact-key fake would fabricate 404s the driver never
  // answers — the lookup folds on purpose and the LIVE smoke arm proves
  // the modeling claim (session-175 precedent).
  const restaurants = new Map<string, Partial<Restaurant>>();
  const put = (id: string, f: Partial<Restaurant>) => restaurants.set(id.toLowerCase(), f);
  put(RID, { id: RID, ownerId: OWNER_ID, name: 'Warung Sweep' });
  put(FOREIGN_RID, { id: FOREIGN_RID, ownerId: OTHER_OWNER_ID, name: 'Sushi Foreign' });
  const restaurantRepo = {
    findOne: jest.fn(async (q: any) => {
      const id = q?.where?.id;
      return typeof id === 'string' ? restaurants.get(id.toLowerCase()) ?? null : null;
    }),
  } as unknown as Repository<Restaurant>;

  // Append-only ledger fixture: two closed periods for RID (distinct
  // amounts/ids so a leak probe is byte-searchable) and one for FOREIGN.
  const payoutRows: Array<Partial<RestaurantPayout>> = [
    {
      id: 'pay-r2',
      restaurantId: RID,
      periodStart: new Date('2026-11-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-01T00:00:00.000Z'),
      grossCents: 41000,
      commissionCents: 1025,
      netCents: 39975,
      orderCount: 2,
      orderIds: ['33333333-3333-4333-8333-333333333333'],
      closedById: ADMIN_ID,
      createdAt: new Date('2026-12-01T09:00:00.000Z'),
    },
    {
      id: 'pay-r1',
      restaurantId: RID,
      periodStart: new Date('2026-10-01T00:00:00.000Z'),
      periodEnd: new Date('2026-11-01T00:00:00.000Z'),
      grossCents: 15000,
      commissionCents: 375,
      netCents: 14625,
      orderCount: 1,
      orderIds: ['44444444-4444-4444-8444-444444444444'],
      closedById: ADMIN_ID,
      createdAt: new Date('2026-11-01T09:00:00.000Z'),
    },
    {
      id: 'pay-f',
      restaurantId: FOREIGN_RID,
      periodStart: new Date('2026-10-01T00:00:00.000Z'),
      periodEnd: new Date('2026-11-01T00:00:00.000Z'),
      grossCents: 999900,
      commissionCents: 24998,
      netCents: 974902,
      orderCount: 3,
      orderIds: ['9b9b9b9b-9b9b-4b9b-8b9b-9b9b9b9b9b9b'],
      closedById: ADMIN_ID,
      createdAt: new Date('2026-11-02T00:00:00.000Z'),
    },
  ];
  const payoutsRepo = {
    createQueryBuilder: jest.fn(() => {
      let boundId: any;
      const qb: any = {
        where: jest.fn((_c: string, p: any) => {
          boundId = p?.id;
          return qb;
        }),
        orderBy: jest.fn(() => qb),
        getMany: jest.fn(async () => {
          const want = typeof boundId === 'string' ? boundId.toLowerCase() : '';
          return payoutRows
            .filter((r) => String(r.restaurantId).toLowerCase() === want)
            .sort((a, b) => (a.periodEnd! < b.periodEnd! ? 1 : -1));
        }),
      };
      return qb;
    }),
  } as unknown as Repository<RestaurantPayout>;

  // REAL ownership ladder (getOwned) — the OWNER-vs-ADMIN bypass, the
  // foreign 403 and the 404 all run as product code here, not mocks.
  const restaurantsSvc = new RestaurantsService(restaurantRepo, {} as any);
  const payoutsSvc = new PayoutsService(
    payoutsRepo,
    {} as any,
    restaurantsSvc,
    {} as any,
  );

  // REAL metrics registry (interval 0: no fold timer) so the served
  // payload is real registry arithmetic over injected samples.
  const metrics = new RequestMetricsService({
    get: (key: string) => (key === 'METRICS_LOG_INTERVAL_SEC' ? '0' : undefined),
  } as any);
  metrics.registry.reset();

  const durabilityStub = {
    enabled: false,
    snapshotIntervalSec: 0,
    retentionSec: 0,
    bootStartedAt: new Date(0).toISOString(),
    lastCapturedAt: null,
    bootAligned: null,
    restaurantsPersisted: false,
    mintedAfterBaseline: false,
    error: false,
    window: null,
  };
  const persistence = {
    describeRestaurant: jest.fn(async () => ({ ...durabilityStub })),
  } as unknown as MetricsPersistenceService;

  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({ secret: JWT_TEST })],
    controllers: [RestaurantMetricsController, PayoutsController],
    providers: [
      JwtAuthGuard,
      RolesGuard,
      Reflector,
      { provide: RestaurantsService, useValue: restaurantsSvc },
      { provide: PayoutsService, useValue: payoutsSvc },
      { provide: RequestMetricsService, useValue: metrics },
      { provide: MetricsPersistenceService, useValue: persistence },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  registerGlobalPipes(app);
  app.useGlobalFilters(new ErrorFormatFilter());
  await app.listen(0);

  const jwt = app.get(JwtService);
  const tokens = {
    owner: await jwt.signAsync({ sub: OWNER_ID, role: UserRole.OWNER, typ: TOKEN_TYPE_ACCESS }),
    otherOwner: await jwt.signAsync({ sub: OTHER_OWNER_ID, role: UserRole.OWNER, typ: TOKEN_TYPE_ACCESS }),
    admin: await jwt.signAsync({ sub: ADMIN_ID, role: UserRole.ADMIN, typ: TOKEN_TYPE_ACCESS }),
    cust: await jwt.signAsync({ sub: CUST_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS }),
    driver: await jwt.signAsync({ sub: DRIVER_ID, role: UserRole.DRIVER, typ: TOKEN_TYPE_ACCESS }),
  };
  return { app, tokens, metrics, persistence, durabilityStub };
}

function call(
  app: INestApplication,
  method: string,
  path: string,
  opts: { token?: string } = {},
): Promise<Res> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const headers: Record<string, string> = {};
    if (opts.token) headers.authorization = `Bearer ${opts.token}`;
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
    req.end();
  });
}

/** ONE source for the two portal GET rungs; the id goes percent-encoded —
 * express decodes the param BEFORE ParseUUIDPipe runs, which is exactly
 * what the pure oracle classifies. */
const seg = (s: string) => encodeURIComponent(s);
const ROUTES = {
  metrics: (id: string) => `/api/restaurants/${seg(id)}/metrics`,
  payouts: (id: string) => `/api/restaurants/${seg(id)}/payouts`,
} as const;
type RouteKey = keyof typeof ROUTES;
const ALL_ROUTES = Object.keys(ROUTES) as RouteKey[];

const attempt = async (ctx: string, fn: () => Promise<void>) => {
  try {
    await fn();
  } catch (e: any) {
    throw new Error(`${ctx}\n  -> ${e?.message ?? e}`);
  }
};

const malformed = [
  'nope',
  '11111111', // truncated head
  RID.slice(0, 35), // one short
  `${RID}f`, // one long
  RID.replace(/-/g, ''), // dashes removed (valid hex, invalid SHAPE)
  RID.replace('1111', 'z1z1'), // non-hex letters
  ` ${RID}`, // leading space (%20 — decodes BEFORE the pipe runs)
  `${RID} `, // trailing space
  RID.replace('-8111', '-81-1'), // dash shift inside a group (6 segments)
  'x'.repeat(4096), // oversize junk segment
];
const validUnknown = [
  UNKNOWN,
  UNKNOWN.toUpperCase(), // ParseUUIDPipe AND isUuid are case-insensitive
  '00000000-0000-0000-0000-000000000000', // nil uuid is shape-VALID
  'e3b0c442-98fc-1c14-9afb-4c8996c6a0fb', // v1 nibble — 'all' accepts
  UNKNOWN.replace('-8e7e', '-ce7e'), // variant nibble c — 'all' accepts
];

describe('portal rungs — controls and corpus self-check', () => {
  let app: INestApplication;
  let tokens: Awaited<ReturnType<typeof boot>>['tokens'];
  let metrics: Awaited<ReturnType<typeof boot>>['metrics'];

  beforeAll(async () => {
    ({ app, tokens, metrics } = await boot());
    // A RID-attributed 2xx so the metrics control read answers nonzero.
    metrics.registry.record('GET /api/restaurants/:id', 200, 5, RID);
  });
  afterAll(async () => { await app.close(); });

  // Liveness controls: both rungs really answer 200 on their authorized
  // rung, so an "all denials canonical" pass can never ride dead routing.
  it('controls: owner 200 on both rungs; payouts newest-period-first', async () => {
    const m = await call(app, 'GET', ROUTES.metrics(RID), { token: tokens.owner });
    expect([m.status, m.json.restaurantId, m.json.totals.requests]).toEqual([200, RID, 1]);
    const p = await call(app, 'GET', ROUTES.payouts(RID), { token: tokens.owner });
    expect(p.status).toBe(200);
    expect(p.json.items.map((r: any) => r.id)).toEqual(['pay-r2', 'pay-r1']);
    expect(p.json.total).toBe(2);
  });

  it('control: ADMIN bypass rides the REAL ladder — foreign restaurant 200 on both rungs', async () => {
    const m = await call(app, 'GET', ROUTES.metrics(FOREIGN_RID), { token: tokens.admin });
    expect([m.status, m.json.restaurantId]).toEqual([200, FOREIGN_RID]);
    const p = await call(app, 'GET', ROUTES.payouts(FOREIGN_RID), { token: tokens.admin });
    expect([p.status, p.json.items.map((r: any) => r.id)]).toEqual([200, ['pay-f']]);
  });

  it('corpus self-check: every malformed entry is !isUuid, every valid entry is isUuid', () => {
    for (const s of malformed) expect(isUuid(s)).toBe(false);
    for (const s of validUnknown) expect(isUuid(s)).toBe(true);
  });
});

describe('portal rungs — one canonical envelope per class, both routes', () => {
  let app: INestApplication;
  let tokens: Awaited<ReturnType<typeof boot>>['tokens'];

  beforeAll(async () => {
    ({ app, tokens } = await boot());
  });
  afterAll(async () => { await app.close(); });

  for (const shape of malformed) {
    for (const route of ALL_ROUTES) {
      const shown = JSON.stringify(shape.length > 18 ? `${shape.slice(0, 18)}..` : shape);
      it(`malformed ${shown} on ${route}: guards first, then the ONE 400`, async () => {
        // Admitted callers (OWNER/ADMIN pass the role guard): the pipe answers.
        const ownerCtx = await call(app, 'GET', ROUTES[route](shape), { token: tokens.owner });
        expect([ownerCtx.status, ownerCtx.raw]).toEqual([400, C_400_UUID]);
        const adminCtx = await call(app, 'GET', ROUTES[route](shape), { token: tokens.admin });
        expect([adminCtx.status, adminCtx.raw]).toEqual([400, C_400_UUID]);
        // Auth rung beats both the role rung and the shape pipe.
        const anon = await call(app, 'GET', ROUTES[route](shape));
        expect([anon.status, anon.raw]).toEqual([401, C_401_MISSING]);
        const junk = await call(app, 'GET', ROUTES[route](shape), { token: 'not.a.jwt' });
        expect([junk.status, junk.raw]).toEqual([401, C_401_INVALID]);
        // ROLE rung beats the pipe: a wrong-role caller NEVER learns shape.
        const cust = await call(app, 'GET', ROUTES[route](shape), { token: tokens.cust });
        expect([cust.status, cust.raw]).toEqual([403, C_403_ROLE]);
      });
    }
  }

  it('the role denial is id-agnostic: same 403 bytes for malformed, valid-unknown AND the real RID', async () => {
    // The portal sibling of session-175's pre-auth no-oracle: CUSTOMER and
    // DRIVER tokens answer C_403_ROLE for EVERY id shape on BOTH routes —
    // including the existing owned restaurant. A non-owner is not an
    // existence oracle, a shape oracle, or an ownership oracle.
    for (const token of [tokens.cust, tokens.driver]) {
      for (const route of ALL_ROUTES) {
        for (const shape of [RID, FOREIGN_RID, UNKNOWN, 'nope', validUnknown[2]]) {
          const res = await call(app, 'GET', ROUTES[route](shape), { token });
          expect(res.status).toBe(403);
          expect(res.raw).toBe(C_403_ROLE);
        }
      }
    }
  });

  it('anonymous and junk-bearer answers are id-agnostic too: 401 beats everything', async () => {
    for (const route of ALL_ROUTES) {
      for (const shape of [RID, 'nope', UNKNOWN]) {
        const anon = await call(app, 'GET', ROUTES[route](shape));
        expect([anon.status, anon.raw]).toEqual([401, C_401_MISSING]);
        const junk = await call(app, 'GET', ROUTES[route](shape), { token: 'x.y.z' });
        expect([junk.status, junk.raw]).toEqual([401, C_401_INVALID]);
      }
    }
  });

  for (const shape of validUnknown) {
    it(`shape-valid unknown id ${shape.slice(0, 8)}.. answers the ONE 404 on both routes (OWNER and ADMIN)`, async () => {
      for (const route of ALL_ROUTES) {
        const owner = await call(app, 'GET', ROUTES[route](shape), { token: tokens.owner });
        expect([owner.status, owner.raw]).toEqual([404, C_404]);
        // The admin bypass does NOT mint an existence oracle: unknown is
        // unknown for every admitted role, byte-identically.
        const admin = await call(app, 'GET', ROUTES[route](shape), { token: tokens.admin });
        expect([admin.status, admin.raw]).toEqual([404, C_404]);
      }
    });
  }

  it('foreign owner: the ONE 403 bytes on both routes; the OTHER owner keeps their own 200 rung', async () => {
    for (const route of ALL_ROUTES) {
      const foreign = await call(app, 'GET', ROUTES[route](FOREIGN_RID), { token: tokens.owner });
      expect([foreign.status, foreign.raw]).toEqual([403, C_403_FOREIGN]);
      const own = await call(app, 'GET', ROUTES[route](FOREIGN_RID), { token: tokens.otherOwner });
      expect(own.status).toBe(200);
      // A foreign caller facing the malformed pipe: role passes (OWNER),
      // the pipe denies — proving the foreign rung is not a 403-everything.
      const junk = await call(app, 'GET', ROUTES[route]('nope'), { token: tokens.otherOwner });
      expect([junk.status, junk.raw]).toEqual([400, C_400_UUID]);
    }
  });

  it('the foreign 403 and the role 403 are DIFFERENT canonical bytes (codes identical, messages distinct)', async () => {
    const role = await call(app, 'GET', ROUTES.payouts(RID), { token: tokens.cust });
    const foreign = await call(app, 'GET', ROUTES.payouts(FOREIGN_RID), { token: tokens.owner });
    expect([role.status, foreign.status]).toEqual([403, 403]);
    expect(role.raw).not.toBe(foreign.raw);
    expect(role.json.error.code).toBe('FORBIDDEN');
    expect(foreign.json.error.code).toBe('FORBIDDEN');
  });
});

describe('portal rungs — case flips ride the ROW and canonicalize the echo', () => {
  let app: INestApplication;
  let tokens: Awaited<ReturnType<typeof boot>>['tokens'];
  let metrics: Awaited<ReturnType<typeof boot>>['metrics'];

  beforeAll(async () => {
    ({ app, tokens, metrics } = await boot());
    metrics.registry.record('GET /api/restaurants/:id', 200, 5, RID);
  });
  afterAll(async () => { await app.close(); });

  const UPPER = RID.toUpperCase();

  it('upper-case path rides the row (uuid equality) and the metrics snapshot lowercases the echo', async () => {
    const res = await call(app, 'GET', ROUTES.metrics(UPPER), { token: tokens.owner });
    expect(res.status).toBe(200);
    // restaurantSnapshot canonicalizes: the SAME bucket, the stored-case
    // (lowercase) id echo — the presentation case never round-trips.
    expect(res.json.restaurantId).toBe(RID);
    expect(res.json.totals.requests).toBe(1);
  });

  it('upper-case path rides the payout ROWS too; rows serialize their stored ids', async () => {
    const res = await call(app, 'GET', ROUTES.payouts(UPPER), { token: tokens.owner });
    expect(res.status).toBe(200);
    expect(res.json.items.map((r: any) => r.id)).toEqual(['pay-r2', 'pay-r1']);
    for (const row of res.json.items) expect(row.restaurantId).toBe(RID);
  });

  it('upper-case FOREIGN presentation still DENIES with the ONE 403 (equality rides the row, ownership does not)', async () => {
    const res = await call(app, 'GET', ROUTES.payouts(FOREIGN_RID.toUpperCase()), { token: tokens.owner });
    expect([res.status, res.raw]).toEqual([403, C_403_FOREIGN]);
  });
});

describe('owner payloads NEVER carry a global field (session-85 rule, mechanically)', () => {
  let app: INestApplication;
  let tokens: Awaited<ReturnType<typeof boot>>['tokens'];
  let metrics: Awaited<ReturnType<typeof boot>>['metrics'];

  beforeAll(async () => {
    ({ app, tokens, metrics } = await boot());
    const reg = metrics.registry;
    // RID bucket: two 2xx, one 4xx, one guard-marked 429.
    reg.record('GET /api/restaurants/:id', 200, 4, RID);
    reg.record('GET /api/restaurants/:restaurantId/menu', 200, 2, RID);
    reg.record('GET /api/restaurants/:id', 500, 30, RID);
    reg.record('GET /api/restaurants/:id', 429, 2, RID, true);
    // Foreign bucket + a truly unscoped sample — both must vanish.
    reg.record('GET /api/restaurants/:id', 200, 9, FOREIGN_RID);
    reg.record('GET /api/orders', 200, 1);
  });
  afterAll(async () => { await app.close(); });

  it('metrics owner rung: exact key sets, no throttled/stored, zero foreign identity bytes', async () => {
    const res = await call(app, 'GET', ROUTES.metrics(RID), { token: tokens.owner });
    expect(res.status).toBe(200);
    const body = res.json;
    expect(Object.keys(body).sort()).toEqual(
      ['boundsMs', 'durability', 'generatedAt', 'restaurantId', 'routes', 'scope', 'totals', 'uptimeSec', 'window'].sort(),
    );
    expect(Object.keys(body.totals).sort()).toEqual(
      ['avgMs', 'byStatus', 'maxMs', 'p50Ms', 'p95Ms', 'p99Ms', 'requests', 'routeKeys', 'overflowed'].sort(),
    );
    expect(Object.keys(body.durability).sort()).toEqual(
      ['bootAligned', 'bootStartedAt', 'enabled', 'error', 'lastCapturedAt', 'mintedAfterBaseline',
        'restaurantsPersisted', 'retentionSec', 'snapshotIntervalSec', 'window'].sort(),
    );
    expect(body.totals).not.toHaveProperty('throttled');
    expect(body.durability).not.toHaveProperty('stored');
    for (const row of body.routes) expect(Object.keys(row)).not.toContain('throttled');
    // Bucket-only arithmetic: RID sees 4 requests (the 429 tops the 4xx
    // tally but never surfaces its ADMIN-only field).
    expect(body.totals.requests).toBe(4);
    expect(body.totals.byStatus).toEqual({ '2xx': 2, '3xx': 0, '4xx': 1, '5xx': 1 });
    // The serialized body carries NO foreign identity: not the other
    // restaurant's id, not its attributed route row, not the unscoped key.
    const wire = JSON.stringify(body);
    expect(wire).not.toContain(FOREIGN_RID);
    expect(wire).not.toContain('GET /api/orders');
    // ANTI-VACUITY: the global snapshot really is bigger and DOES see the
    // throttle — the owner view is a strict subset, not an empty-equal.
    const globalSnap = metrics.snapshot();
    expect(globalSnap.totals.requests).toBeGreaterThan(body.totals.requests);
    expect(globalSnap.totals.throttled).toBe(1);
  });

  it('payouts owner rung: rows are exactly the restaurant ledger; zero foreign row bytes', async () => {
    const res = await call(app, 'GET', ROUTES.payouts(RID), { token: tokens.owner });
    expect(res.status).toBe(200);
    expect(res.json.items.every((r: any) => r.restaurantId === RID)).toBe(true);
    expect(res.json.total).toBe(res.json.items.length);
    const wire = JSON.stringify(res.json);
    // The foreign period's identity AND its distinct amounts never appear.
    expect(wire).not.toContain(FOREIGN_RID);
    expect(wire).not.toContain('pay-f');
    expect(wire).not.toContain('999900');
    expect(wire).not.toContain('9b9b9b9b-9b9b-4b9b-8b9b-9b9b9b9b9b9b');
  });

  it('the ADMIN bypass rung is target-scoped, not sees-all: FOREIGN read never contains RID rows', async () => {
    const res = await call(app, 'GET', ROUTES.payouts(FOREIGN_RID), { token: tokens.admin });
    expect(res.status).toBe(200);
    const wire = JSON.stringify(res.json);
    expect(wire).toContain('pay-f');
    expect(wire).not.toContain('pay-r1');
    expect(wire).not.toContain('pay-r2');
    expect(res.json.total).toBe(1);
  });

  it('a 30-deep owner flood on both rungs never throttles (guard inventory: auth+roles only)', async () => {
    for (let n = 0; n < 30; n++) {
      const m = await call(app, 'GET', ROUTES.metrics(RID), { token: tokens.owner });
      const p = await call(app, 'GET', ROUTES.payouts(RID), { token: tokens.owner });
      if (m.status !== 200 || p.status !== 200) {
        throw new Error(`flood leg ${n}: ${m.status}/${p.status} — unexpected non-200 on the portal rungs`);
      }
    }
  });
});

describe('portal rungs — seeded property sweep (agreement with the pure oracle)', () => {
  let app: INestApplication;
  let tokens: Awaited<ReturnType<typeof boot>>['tokens'];

  beforeAll(async () => {
    ({ app, tokens } = await boot());
  });
  afterAll(async () => { await app.close(); });

  /**
   * 60 generated shapes over both routes with the OWNER token; per shape
   * the prediction is pure-function:
   *   !isUuid(shape)              -> 400 C_400_UUID (the pipe)
   *   isUuid, case-fold RID       -> 200 (row rides via uuid equality)
   *   isUuid, case-fold FOREIGN   -> 403 C_403_FOREIGN (real ladder)
   *   isUuid, otherwise           -> 404 C_404
   * Zero 5xx everywhere; BOTH classes MUST appear (anti-vacuity, the
   * session-175 self-check rule — the corpus is classified BEFORE use).
   * Plus the CUSTOMER arm: EVERY shape, malformed or not, answers the ONE
   * 403 role bytes — the role guard gives non-owners no shape oracle.
   */
  it('60 generated shapes: HTTP class == isUuid(shape), bytes canonical, zero 5xx', async () => {
    const rng = makeRng(0xf07a);
    const POOL = 'abcdefgzyA !-0123456789.~'.split('');
    let invalid = 0;
    let valid = 0;
    for (let n = 0; n < 60; n++) {
      const base = n % 3 === 0 ? FOREIGN_RID : n % 3 === 1 ? RID : UNKNOWN;
      const b = [...base];
      const op = rng.int(4);
      if (op === 0) b[rng.int(b.length)] = rng.pick(POOL);
      else if (op === 1) b.splice(rng.int(b.length), 1);
      else if (op === 2) b.splice(rng.int(b.length), 0, rng.pick(POOL));
      else b.length = rng.int(36); // truncation (may empty the segment)
      if (n % 7 === 3 && b.includes('-')) b.splice(b.indexOf('-'), 1);
      const shape = b.join('');
      if (!shape) continue; // empty segment = route-mismatch class (session-175 boundary)
      const shapeOk = isUuid(shape);
      if (shapeOk) valid++; else invalid++;
      const fold = shape.toLowerCase();
      const expectPair: [number, string] = !shapeOk
        ? [400, C_400_UUID]
        : fold === RID
          ? [200, '']
          : fold === FOREIGN_RID
            ? [403, C_403_FOREIGN]
            : [404, C_404];
      await attempt(
        `shape seed=0xf07a n=${n} ok=${shapeOk} shape=${JSON.stringify(shape.slice(0, 40))}`,
        async () => {
          for (const route of ALL_ROUTES) {
            const owner = await call(app, 'GET', ROUTES[route](shape), { token: tokens.owner });
            expect(owner.status).toBeLessThan(500);
            expect(owner.status).toBe(expectPair[0]);
            if (expectPair[1]) expect(owner.raw).toBe(expectPair[1]);
            const cust = await call(app, 'GET', ROUTES[route](shape), { token: tokens.cust });
            expect([cust.status, cust.raw]).toEqual([403, C_403_ROLE]);
          }
        },
      );
    }
    expect(invalid).toBeGreaterThan(0);
    expect(valid).toBeGreaterThan(0);
  }, 30_000);
});
