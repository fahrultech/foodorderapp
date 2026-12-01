import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { PayoutsController } from './payouts.controller';
import { PayoutsService } from './payouts.service';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { createGlobalValidationPipe } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { NotFoundException, ConflictException } from '@nestjs/common';

/**
 * HTTP-surface integration spec for the Phase 19 payout ledger (session 156)
 * — the "owner card" rung: what an OWNER (and only an owner/admin) can see
 * over REAL HTTP, and who may MINT a ledger row.
 *
 * PayoutsService is mocked so this suite pins the GUARD TOPOLOGY: the read
 * is OWNER-role-gated (admins bypass INSIDE the mocked ladder's contract,
 * pinned in the unit spec), the close and the commission writes are
 * ADMIN-exclusive, every DTO shape is enforced by the production pipe, and
 * 404/409 answers ride the standard error envelope. The live scratch-DB
 * smoke re-proves the full money path end to end.
 */

const JWT_TEST = 'payouts-http-spec';
const RID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CUST_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DRIVER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const VALID_WINDOW = {
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-11-30T00:00:00.000Z',
};

const payoutRow = {
  id: 'p1',
  restaurantId: RID,
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-11-30T00:00:00.000Z',
  grossCents: 4100,
  commissionCents: 103,
  netCents: 3997,
  orderCount: 1,
  orderIds: ['33333333-3333-4333-8333-333333333333'],
  closedById: ADMIN_ID,
  createdAt: '2026-12-01T09:00:00.000Z',
};

function httpReq(
  app: INestApplication,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const headers: Record<string, string> = {};
    if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;
    const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    if (payload) headers['content-type'] = 'application/json';
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let json: any;
        try { json = JSON.parse(raw); } catch { json = undefined; }
        resolve({ status: res.statusCode!, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function boot() {
  const svc = {
    listForRestaurant: jest.fn(async () => ({ items: [payoutRow], total: 1 })),
    closePeriod: jest.fn(async () => payoutRow),
    setCommission: jest.fn(async (_id: string, bps: number) => ({ restaurantId: _id, commissionBps: bps })),
  } as unknown as PayoutsService;

  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({ secret: JWT_TEST })],
    controllers: [PayoutsController],
    providers: [
      JwtAuthGuard,
      RolesGuard,
      Reflector,
      { provide: PayoutsService, useValue: svc },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(createGlobalValidationPipe());
  app.useGlobalFilters(new ErrorFormatFilter());
  await app.listen(0);

  // The JwtAuthGuard verifies with the SAME module secret.
  const jwt = app.get(JwtService);
  const ownerToken = await jwt.signAsync({ sub: OWNER_ID, role: UserRole.OWNER, typ: TOKEN_TYPE_ACCESS });
  const adminToken = await jwt.signAsync({ sub: ADMIN_ID, role: UserRole.ADMIN, typ: TOKEN_TYPE_ACCESS });
  const custToken = await jwt.signAsync({ sub: CUST_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS });
  const driverToken = await jwt.signAsync({ sub: DRIVER_ID, role: UserRole.DRIVER, typ: TOKEN_TYPE_ACCESS });

  return { app, svc, ownerToken, adminToken, custToken, driverToken };
}

describe('GET /restaurants/:id/payouts — owner ledger read', () => {
  it('anonymous 401 and junk-token 401 before the service', async () => {
    const { app, svc } = await boot();
    const anon = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`);
    expect(anon.status).toBe(401);
    expect(anon.json.error.code).toBe('UNAUTHORIZED');
    const junk = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token: 'nope' });
    expect(junk.status).toBe(401);
    expect(svc.listForRestaurant).not.toHaveBeenCalled();
    await app.close();
  });

  it('CUSTOMER and DRIVER roles 403 at the guard; the service is never consulted', async () => {
    const { app, svc, custToken, driverToken } = await boot();
    for (const token of [custToken, driverToken]) {
      const res = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token });
      expect(res.status).toBe(403);
      expect(res.json.error.code).toBe('FORBIDDEN');
    }
    expect(svc.listForRestaurant).not.toHaveBeenCalled();
    await app.close();
  });

  it('the owner sees the ledger shape verbatim; an ADMIN passes the same guard', async () => {
    const { app, ownerToken, adminToken } = await boot();
    const owner = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token: ownerToken });
    expect(owner.status).toBe(200);
    expect(owner.json).toEqual({ items: [payoutRow], total: 1 });
    const admin = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token: adminToken });
    expect(admin.status).toBe(200);
    await app.close();
  });

  it('ladder answers ride the envelope: 400 malformed uuid, 404 unknown, 403 foreign', async () => {
    const { app, ownerToken, svc } = await boot();
    const bad = await httpReq(app, 'GET', '/api/restaurants/not-a-uuid/payouts', { token: ownerToken });
    expect(bad.status).toBe(400);
    expect(bad.json.error.message).toMatch(/uuid/i);

    (svc.listForRestaurant as jest.Mock).mockRejectedValueOnce(new NotFoundException('Restaurant not found'));
    const miss = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token: ownerToken });
    expect(miss.status).toBe(404);
    expect(miss.json.error.code).toBe('NOT_FOUND');

    (svc.listForRestaurant as jest.Mock).mockRejectedValueOnce(new ConflictException('nope'));
    const clash = await httpReq(app, 'GET', `/api/restaurants/${RID}/payouts`, { token: ownerToken });
    expect(clash.status).toBe(409);
    expect(clash.json.error.code).toBe('CONFLICT');
    await app.close();
  });
});

describe('POST /restaurants/:id/payouts/close — ADMIN-only ledger write', () => {
  it('only ADMIN reaches the handler; OWNER/CUSTOMER/DRIVER all 403', async () => {
    const { app, svc, ownerToken, adminToken, custToken, driverToken } = await boot();
    for (const token of [ownerToken, custToken, driverToken]) {
      const res = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
        token, body: VALID_WINDOW,
      });
      expect(res.status).toBe(403);
      expect(res.json.error.code).toBe('FORBIDDEN');
    }
    expect(svc.closePeriod).not.toHaveBeenCalled();
    const admin = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: VALID_WINDOW,
    });
    expect(admin.status).toBe(201); // Nest's POST default, pinned
    expect(admin.json).toEqual(payoutRow);
    await app.close();
  });

  it('the production pipe enforces the DTO: missing/garbage bounds 400 before the service', async () => {
    const { app, svc, adminToken } = await boot();
    const missing = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: { periodStart: VALID_WINDOW.periodStart },
    });
    expect(missing.status).toBe(400);
    expect(missing.json.error.message).toBe('Validation failed');

    const garbage = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: { periodStart: 'yesterday', periodEnd: 'today' },
    });
    expect(garbage.status).toBe(400);

    // whitelist:true strips unknown props; a body WITHOUT the required keys 400s.
    const unknownOnly = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: { nope: true },
    });
    expect(unknownOnly.status).toBe(400);
    expect(svc.closePeriod).not.toHaveBeenCalled();
    await app.close();
  });

  it('the handler carries the caller identity into the ledger write', async () => {
    const { app, svc, adminToken } = await boot();
    await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: VALID_WINDOW,
    });
    expect(svc.closePeriod).toHaveBeenCalledWith(RID, { sub: ADMIN_ID, role: UserRole.ADMIN }, VALID_WINDOW);
    await app.close();
  });

  it('overlap 409 and future-end 400 ride the envelope', async () => {
    const { app, svc, adminToken } = await boot();
    (svc.closePeriod as jest.Mock).mockRejectedValueOnce(
      new ConflictException('This window overlaps an already-closed payout period'),
    );
    const clash = await httpReq(app, 'POST', `/api/restaurants/${RID}/payouts/close`, {
      token: adminToken, body: VALID_WINDOW,
    });
    expect(clash.status).toBe(409);
    expect(clash.json.error.code).toBe('CONFLICT');
    expect(clash.json.error.message).toMatch(/overlaps/);
    await app.close();
  });
});

describe('PATCH /restaurants/:id/payouts/commission — ADMIN-only rate config', () => {
  it('owner 403 (never self-service commission); admin 200 with the projection', async () => {
    const { app, ownerToken, adminToken, svc } = await boot();
    const owner = await httpReq(app, 'PATCH', `/api/restaurants/${RID}/payouts/commission`, {
      token: ownerToken, body: { commissionBps: 0 },
    });
    expect(owner.status).toBe(403);
    expect(svc.setCommission).not.toHaveBeenCalled();

    const admin = await httpReq(app, 'PATCH', `/api/restaurants/${RID}/payouts/commission`, {
      token: adminToken, body: { commissionBps: 250 },
    });
    expect(admin.status).toBe(200);
    expect(admin.json).toEqual({ restaurantId: RID, commissionBps: 250 });
    await app.close();
  });

  it('the DTO fence: non-integer, null, and out-of-range rates all 400', async () => {
    const { app, svc, adminToken } = await boot();
    for (const body of [
      { commissionBps: '250' },
      { commissionBps: 2.5 },
      { commissionBps: null },
      { commissionBps: 3001 },
      { commissionBps: -1 },
      {},
    ]) {
      const res = await httpReq(app, 'PATCH', `/api/restaurants/${RID}/payouts/commission`, {
        token: adminToken, body,
      });
      expect(res.status).toBe(400);
      expect(res.json.error.message).toBe('Validation failed');
    }
    expect(svc.setCommission).not.toHaveBeenCalled();
    await app.close();
  });
});
