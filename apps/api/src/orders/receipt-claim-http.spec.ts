import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderEventsService } from './order-events.service';
import { Order, OrderStatus } from './order.entity';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/optional-jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_CONFIG } from '../common/rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from '../common/rate-limit/rate-limit.store';

/**
 * POST /orders/:id/claim over real HTTP (Phase 25 #1): the SIGNED-IN claim
 * rung. Real OrdersController + real OrdersService.claim + the REAL
 * claimGuestOrdersForEmail core (orders/receipt-claim.ts is imported through
 * the service, so this spec is also the FIRST executed proof that the
 * orders.service -> receipt-claim -> orders.service import cycle resolves
 * safely at call time) + production pipes/guards/filter over live HTTP.
 *
 * The write layer is a tx-FAITHFUL fake (session-143 doctrine): rows live in
 * a Map, the fake em speaks the core's real SQL (email-CAS UPDATE with the
 * cap subselect, `[rows, rowCount]` TUPLE returns — session-71 truth), and
 * `manager.transaction` SNAPSHOT-RESTORES all state when the callback throws
 * — making "a denial on the anchor rolled the whole adoption back" an
 * executable per-request assert, not a comment. The audit INSERT additionally
 * vetoes the session-187 FK-slot class in JS: the USER slot must carry the
 * caller's id, never the order uuid.
 *
 * Canonical outcome set (mirrors cancel's {201,400,401,404} family, with the
 * deliberate 200 instead of Nest's POST default): {200, 400, 401, 404}.
 */

const JWT_TEST = 'receipt-claim-http-spec-secret';

const O1 = '11111111-1111-4111-8111-111111111111'; // guest, proof CLAIM_MAIL
const O2 = '22222222-2222-4222-8222-222222222222'; // guest, proof CLAIM_MAIL, confirmed
const O3 = '33333333-3333-4333-8333-333333333333'; // guest, proof other@example.com
const O4 = '44444444-4444-4444-8444-444444444444'; // owned by stranger, CLAIM_MAIL proof
const O5 = '55555555-5555-4555-8555-555555555555'; // owned by CLAIMANT herself
const UNKNOWN = '66666666-6666-4666-8666-666666666666';

const CLAIMANT = 'a1a1a1a1-1111-4111-8111-a1a1a1a1a1a1';
const STRANGER = 'b2b2b2b2-2222-4222-8222-b2b2b2b2b2b2';

const CLAIM_MAIL = 'claimant@example.com';

const CANONICAL_404 = JSON.stringify({
  error: { code: 'NOT_FOUND', message: 'Order not found', details: null },
});

interface Row {
  id: string;
  code: string;
  status: string;
  userId: string | null;
  contactEmail: string | null;
}

function seedRows(): Row[] {
  return [
    { id: O1, code: 'FO-C1', status: 'pending', userId: null, contactEmail: CLAIM_MAIL },
    { id: O2, code: 'FO-C2', status: 'confirmed', userId: null, contactEmail: CLAIM_MAIL },
    { id: O3, code: 'FO-C3', status: 'pending', userId: null, contactEmail: 'other@example.com' },
    { id: O4, code: 'FO-C4', status: 'pending', userId: STRANGER, contactEmail: CLAIM_MAIL },
    { id: O5, code: 'FO-C5', status: 'pending', userId: CLAIMANT, contactEmail: CLAIM_MAIL },
  ];
}

interface World {
  rows: Row[];
  audits: Array<Record<string, unknown>>;
}

const clone = (w: World): World => ({
  rows: w.rows.map((r) => ({ ...r })),
  audits: w.audits.map((a) => ({ ...a })),
});

async function boot() {
  const world: World = { rows: seedRows(), audits: [] };

  // ONE fake em for the whole run: the world it mutates is reset per test
  // (cheap object swap), so the suite boots a single Nest app instead of
  // seven — the runner-contention class that trips the 5s caps on the
  // timing-sensitive DB specs sharing the two CI workers.
  const fakeEm = {
    query: async (sql: string, params: unknown[]) => {
      if (sql.trimStart().startsWith('UPDATE orders SET "userId"')) {
        const [, normalizedEmail, cap] = params as [string, string, number];
        const moved = world.rows
          .filter((r) => r.userId === null && r.contactEmail === normalizedEmail)
          .slice(0, cap);
        for (const row of moved) row.userId = params[0] as string;
        // DML-with-RETURNING tuple shape (session-71 truth).
        return [moved.map((r) => ({ id: r.id, code: r.code, status: r.status })), moved.length];
      }
      if (sql.trimStart().startsWith('INSERT INTO order_status_audits')) {
        const p = params as string[];
        // Session-187 FK-slot trap, pinned in JS: $2-slot (actorUserId) must
        // be a USER id, and the order slot must name a real row.
        if (!world.rows.some((r) => r.id === p[0])) {
          throw new Error(`audit orderId slot carries non-order id: ${p[0]}`);
        }
        if (p[2] !== CLAIMANT && p[2] !== STRANGER) {
          throw new Error(`audit actorUserId slot carries a non-user id: ${p[2]}`);
        }
        world.audits.push({
          orderId: p[0],
          fromStatus: p[1],
          toStatus: p[1],
          source: 'claim',
          actorUserId: p[2],
          actorRole: 'customer',
          actorEmail: p[3],
        });
        return [[], 1];
      }
      throw new Error(`unexpected statement in fake em: ${sql.slice(0, 60)}`);
    },
  };

  const repo = {
    manager: {
      transaction: async (cb: (em: unknown) => Promise<unknown>) => {
        const snapshot = clone(world);
        try {
          return await cb(fakeEm);
        } catch (err) {
          world.rows = snapshot.rows;
          world.audits = snapshot.audits;
          throw err;
        }
      },
    },
  } as unknown as Repository<Order>;

  const svc = new OrdersService(
    repo,
    {} as any,
    {} as any,
    new OrderEventsService(),
    {} as any,
    {} as any,
    undefined,
    undefined,
  );

  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({ secret: JWT_TEST })],
    controllers: [OrdersController],
    providers: [
      JwtAuthGuard,
      OptionalJwtAuthGuard,
      RolesGuard,
      RateLimitGuard,
      Reflector,
      { provide: OrdersService, useValue: svc },
      { provide: SlidingWindowLogStore, useValue: {} },
      { provide: RATE_LIMIT_CONFIG, useValue: { rules: {} } },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  registerGlobalPipes(app);
  app.useGlobalFilters(new ErrorFormatFilter());
  await app.listen(0);

  const jwt = app.get(JwtService);
  const tokens = {
    claimant: await jwt.signAsync({
      sub: CLAIMANT,
      // Odd casing on purpose: the rung must fold exactly like the read does.
      email: '  ClaimANT@Example.COM ',
      role: UserRole.CUSTOMER,
      typ: TOKEN_TYPE_ACCESS,
    }),
    stranger: await jwt.signAsync({
      sub: STRANGER,
      email: 'other@example.com',
      role: UserRole.CUSTOMER,
      typ: TOKEN_TYPE_ACCESS,
    }),
    noEmail: await jwt.signAsync({
      sub: CLAIMANT,
      role: UserRole.CUSTOMER,
      typ: TOKEN_TYPE_ACCESS,
    }),
  };
  const reset = () => {
    world.rows = seedRows();
    world.audits = [];
  };
  return { app, world, tokens, reset };
}

function post(
  app: INestApplication,
  path: string,
  opts: { bearer?: string } = {},
): Promise<{ status: number; raw: string }> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const headers: Record<string, string> = {};
    if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
    const req = http.request(
      { host: '127.0.0.1', port, method: 'POST', path, headers },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode!, raw }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

const stateOf = (w: World) => JSON.stringify(clone(w));

describe('POST /api/orders/:id/claim — the signed-in claim rung over real HTTP', () => {
  let app: INestApplication;
  let world: World;
  let tokens: { claimant: string; stranger: string; noEmail: string };
  let reset: () => void;

  beforeAll(async () => {
    ({ app, world, tokens, reset } = await boot());
  });
  beforeEach(() => {
    reset();
  });
  afterAll(async () => {
    await app.close();
  });

  it('adopts the anchor AND the email-sibling orphan, one claim audit per row, status untouched', async () => {
    const r = await post(app, `/api/orders/${O1}/claim`, { bearer: tokens.claimant });
    expect(r.status).toBe(200); // @HttpCode(200): ownership moves, nothing is created
    expect(JSON.parse(r.raw)).toEqual({ claimed: 2 });
    const byId = new Map(world.rows.map((row) => [row.id, row]));
    expect(byId.get(O1)!.userId).toBe(CLAIMANT);
    expect(byId.get(O2)!.userId).toBe(CLAIMANT);
    // The sibling sweep stops at the proof: foreign rows are never touched.
    expect(byId.get(O3)!.userId).toBeNull();
    expect(byId.get(O4)!.userId).toBe(STRANGER);
    expect(byId.get(O5)!.userId).toBe(CLAIMANT);
    // Claiming is not a status transition: from == to, and the rows kept their status.
    expect(byId.get(O1)!.status).toBe('pending');
    expect(byId.get(O2)!.status).toBe('confirmed');
    expect(world.audits).toHaveLength(2);
    expect(world.audits.map((a) => a.orderId).sort()).toEqual([O1, O2]);
    for (const a of world.audits) {
      expect(a).toMatchObject({
        source: 'claim',
        actorUserId: CLAIMANT,
        actorRole: 'customer',
        // The odd-cased token email folded through the SHARED normalizer.
        actorEmail: CLAIM_MAIL,
      });
      expect(a.fromStatus).toBe(a.toStatus);
    }
  });

  it('a stranger claiming a foreign-proof anchor answers the canonical 404 and writes NOTHING', async () => {
    const before = stateOf(world);
    const r = await post(app, `/api/orders/${O1}/claim`, { bearer: tokens.stranger });
    expect(r.status).toBe(404);
    expect(r.raw).toBe(CANONICAL_404);
    expect(stateOf(world)).toBe(before);
  });

  it('denials are byte-identical across unknown / foreign / already-owned, and inert', async () => {
    const unknown = await post(app, `/api/orders/${UNKNOWN}/claim`, { bearer: tokens.claimant });
    const foreignOwned = await post(app, `/api/orders/${O4}/claim`, { bearer: tokens.claimant });
    const selfOwned = await post(app, `/api/orders/${O5}/claim`, { bearer: tokens.claimant });
    expect(unknown.status).toBe(404);
    expect(foreignOwned.status).toBe(404);
    expect(selfOwned.status).toBe(404);
    expect(unknown.raw).toBe(CANONICAL_404);
    expect(foreignOwned.raw).toBe(CANONICAL_404);
    expect(selfOwned.raw).toBe(CANONICAL_404);
  });

  it('THE ANCHOR DECIDES: an already-owned anchor rolls the whole sibling sweep back', async () => {
    // The claimant owns O5 and ORPHANS O1+O2 carry her proof. Clicking claim
    // on the OWNED receipt must adopt NOTHING — a bulk move without the
    // anchor would make the canonical-404 denial lie about its writes.
    const before = stateOf(world);
    const r = await post(app, `/api/orders/${O5}/claim`, { bearer: tokens.claimant });
    expect(r.status).toBe(404);
    expect(r.raw).toBe(CANONICAL_404);
    expect(stateOf(world)).toBe(before);
  });

  it('re-claiming the adopted row answers the same 404 (the rung is inert after success)', async () => {
    const first = await post(app, `/api/orders/${O1}/claim`, { bearer: tokens.claimant });
    expect(first.status).toBe(200);
    const audits = world.audits.length;
    const before = stateOf(world);
    const again = await post(app, `/api/orders/${O1}/claim`, { bearer: tokens.claimant });
    expect(again.status).toBe(404);
    expect(again.raw).toBe(CANONICAL_404);
    expect(stateOf(world)).toBe(before);
    expect(world.audits).toHaveLength(audits);
  });

  it('anonymous answers 401 before any state read', async () => {
    const before = stateOf(world);
    const r = await post(app, `/api/orders/${O1}/claim`);
    expect(r.status).toBe(401);
    expect(JSON.parse(r.raw).error.code).toBe('UNAUTHORIZED');
    expect(stateOf(world)).toBe(before);
  });

  it('a JWT without the email claim claims nothing — canonical 404, zero statements', async () => {
    // Defensive rung: normalizeContactEmail(undefined) is blank -> the core
    // runs its zero-statement guard; the anchor check then denies inside the
    // (empty) transaction. No 500, no NULL-matching UPDATE.
    const before = stateOf(world);
    const r = await post(app, `/api/orders/${O1}/claim`, { bearer: tokens.noEmail });
    expect(r.status).toBe(404);
    expect(r.raw).toBe(CANONICAL_404);
    expect(stateOf(world)).toBe(before);
  });

  it('malformed uuid with a valid bearer answers the pipe 400 (guards-before-pipes split)', async () => {
    const before = stateOf(world);
    const r = await post(app, `/api/orders/not-a-uuid/claim`, { bearer: tokens.claimant });
    expect(r.status).toBe(400);
    expect(JSON.parse(r.raw).error.code).toBe('BAD_REQUEST');
    expect(stateOf(world)).toBe(before);
  });
});
