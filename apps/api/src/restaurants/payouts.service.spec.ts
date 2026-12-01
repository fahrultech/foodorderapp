import { DataSource, FindOptionsWhere, Repository } from 'typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { PayoutsService, toPayoutView } from './payouts.service';
import { Restaurant } from './restaurant.entity';
import { RestaurantPayout } from './restaurant-payout.entity';
import { RestaurantsService } from './restaurants.service';
import { Order } from '../orders/order.entity';
import { UserRole } from '../users/user.entity';
import { commissionForCents, MAX_COMMISSION_BPS } from './payout-math';

/**
 * Unit spec for the Phase 19 payout ledger (session 156). Money contract
 * pinned here: integer-cent triangle frozen at close time, half-open window
 * parameters reaching the DB verbatim, every double-count path answered 409,
 * every ladder rule (404/403/admin-bypass) delegated to getOwned.
 *
 * The QueryBuilder fake CAPTURES the where/andWhere parameters so the
 * window/status predicates are executable assertions, not vibes — the live
 * scratch-DB smoke (DEVLOG session 156) re-proves them against Postgres.
 */

const RID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADMIN_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const O1 = '33333333-3333-4333-8333-333333333333';
const O2 = '44444444-4444-4444-8444-444444444444';

const actorAdmin = { sub: ADMIN_ID, role: UserRole.ADMIN };

interface QbCapture {
  whereParams: Record<string, unknown>[];
  andWhereParams: Record<string, unknown>[];
  andWhereSql: string[];
  order?: [string, 'ASC' | 'DESC'];
}

function makeQb(capture: QbCapture, result: Record<string, unknown>) {
  const qb: any = {
    select: () => qb,
    addSelect: () => qb,
    setLock: () => qb,
    orderBy: (col: string, dir: 'ASC' | 'DESC') => {
      capture.order = [col, dir];
      return qb;
    },
    where: (_sql: string, params?: Record<string, unknown>) => {
      if (params) capture.whereParams.push(params);
      return qb;
    },
    andWhere: (sql: string, params?: Record<string, unknown>) => {
      capture.andWhereSql.push(sql);
      if (params) capture.andWhereParams.push(params);
      return qb;
    },
    getOne: async () => result.getOne ?? null,
    getRawOne: async () => result.rawOne ?? null,
    getMany: async () => result.many ?? [],
  };
  return qb;
}

interface Fixture {
  restaurant?: Partial<Restaurant> | null; // null/undefined-missing => not found
  overlapCount?: number;
  agg?: { grossCents: string; orderCount: string; orderIds: unknown } | null;
  saved?: (row: Partial<RestaurantPayout>) => Partial<RestaurantPayout>;
  payoutRows?: RestaurantPayout[];
  getOwned?: jest.Mock;
}

function boot(fx: Fixture = {}) {
  const captures: Record<string, QbCapture> = {};
  const cap = (key: string): QbCapture =>
    (captures[key] ??= { whereParams: [], andWhereParams: [], andWhereSql: [] });

  const savedRows: Partial<RestaurantPayout>[] = [];
  const dataSource = {
    transaction: async (cb: any) => {
      const manager = {
        createQueryBuilder: (entity: unknown, _alias: string) => {
          if (entity === Restaurant) {
            const c = cap('restaurant');
            return makeQb(c, { getOne: fx.restaurant === undefined ? { id: RID, commissionBps: 250 } : fx.restaurant });
          }
          if (entity === RestaurantPayout) {
            const c = cap('overlap');
            return makeQb(c, { rawOne: { cnt: String(fx.overlapCount ?? 0) } });
          }
          if (entity === Order) {
            const c = cap('orders');
            return makeQb(c, {
              rawOne: fx.agg === undefined
                ? { grossCents: '7900', orderCount: '2', orderIds: [O1, O2] }
                : fx.agg,
            });
          }
          throw new Error(`unexpected QB entity: ${String(entity)}`);
        },
        getRepository: () => ({
          create: (row: Partial<RestaurantPayout>) => row,
          save: async (row: Partial<RestaurantPayout>) => {
            savedRows.push(row);
            const stamped = fx.saved ? fx.saved(row) : row;
            return {
              id: 'p1',
              createdAt: new Date('2026-12-01T09:00:00.000Z'),
              closedById: ADMIN_ID,
              ...row,
              ...stamped,
            } as RestaurantPayout;
          },
        }),
      };
      return cb(manager);
    },
  } as unknown as DataSource;

  const payoutsQb = cap('list');
  const payouts = {
    createQueryBuilder: () =>
      makeQb(payoutsQb, { many: fx.payoutRows ?? [] }),
  } as unknown as Repository<RestaurantPayout>;

  const updateCalls: Record<string, unknown>[] = [];
  const restaurantsRepo = {
    findOne: jest.fn(async () =>
      fx.restaurant === undefined ? { id: RID, commissionBps: 250 } : fx.restaurant,
    ),
    update: jest.fn(async (_where: FindOptionsWhere<Restaurant>, patch: Record<string, unknown>) => {
      updateCalls.push(patch);
      return { affected: 1 };
    }),
  } as unknown as jest.Mocked<Repository<Restaurant>> & Record<string, jest.Mock>;

  const getOwned = fx.getOwned ?? jest.fn(async () => ({ id: RID }));
  const restaurantsService = { getOwned } as unknown as RestaurantsService;

  const svc = new PayoutsService(
    payouts,
    restaurantsRepo as unknown as Repository<Restaurant>,
    restaurantsService,
    dataSource,
  );
  return { svc, captures, savedRows, getOwned, updateCalls, restaurantsRepo };
}

const window2 = {
  periodStart: '2026-11-01T00:00:00.000Z',
  periodEnd: '2026-11-30T00:00:00.000Z',
};

describe('commissionForCents (pure money math)', () => {
  it('0 bps => 0 commission (the seeded/legacy net==gross rule)', () => {
    expect(commissionForCents(7300, 0)).toBe(0);
  });
  it('rounds half-up on the cent', () => {
    // 7900 x 250 / 10000 = 197.5 -> 198 (positive gross: Math.round IS half-up)
    expect(commissionForCents(7900, 250)).toBe(198);
  });
  it('integer-exact bps paths never produce fractions', () => {
    expect(commissionForCents(10000, 3000)).toBe(3000);
    expect(commissionForCents(0, 3000)).toBe(0);
    expect(commissionForCents(1, MAX_COMMISSION_BPS)).toBe(0); // 0.03 -> 0
  });
  it('garbage rates fall back defensively (the DTO/DB own the real bounds)', () => {
    expect(commissionForCents(10000, -5)).toBe(0);
    expect(commissionForCents(10000, 9999)).toBe(3000); // clamped to the CHECK ceiling
    expect(commissionForCents(10000, undefined as unknown as number)).toBe(0);
    expect(commissionForCents(10000, 1.5)).toBe(0);
  });
});

describe('PayoutsService.closePeriod', () => {
  it('writes the frozen triangle and the half-open predicates', async () => {
    const { svc, savedRows, captures } = boot();
    const view = await svc.closePeriod(RID, actorAdmin, window2);

    const row = savedRows[0];
    expect(row.grossCents).toBe(7900);
    expect(row.commissionCents).toBe(198); // 250 bps frozen at close
    expect(row.netCents).toBe(7900 - 198);
    expect(row.orderCount).toBe(2);
    expect(row.orderIds).toEqual([O1, O2]);
    expect(row.closedById).toBe(ADMIN_ID);
    expect(row.restaurantId).toBe(RID);
    expect(new Date(row.periodStart!).toISOString()).toBe(window2.periodStart);
    expect(new Date(row.periodEnd!).toISOString()).toBe(window2.periodEnd);

    // Window predicate reaches the DB as a HALF-OPEN range over completedAt.
    const orders = captures.orders;
    expect(orders.andWhereSql.join(' AND ')).toContain('>= :start AND o.completedAt < :end');
    expect(orders.andWhereSql.join(' AND ')).toContain('o.status = :status');
    const statusParam = orders.andWhereParams.find((p) => 'status' in p);
    expect(statusParam).toEqual({ status: 'completed' });
    const windowParams = orders.andWhereParams.find((p) => 'start' in p)!;
    expect((windowParams.start as Date).toISOString()).toBe(window2.periodStart);
    expect((windowParams.end as Date).toISOString()).toBe(window2.periodEnd);

    // Overlap predicate is the standard half-open intersection test.
    const overlap = captures.overlap;
    expect(overlap.andWhereSql[0]).toBe('p.periodStart < :end AND p.periodEnd > :start');

    expect(view.id).toBe('p1');
    expect(view.netCents).toBe(7702);
    expect(Object.keys(view).sort()).toEqual(
      [
        'closedById', 'commissionCents', 'createdAt', 'grossCents', 'id', 'netCents',
        'orderCount', 'orderIds', 'periodEnd', 'periodStart', 'restaurantId',
      ].sort(),
    );
  });

  it('refuses an empty or inverted window with 400 before opening a transaction', async () => {
    const { svc, savedRows } = boot();
    await expect(
      svc.closePeriod(RID, actorAdmin, {
        periodStart: '2026-11-30T00:00:00.000Z',
        periodEnd: '2026-11-30T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      svc.closePeriod(RID, actorAdmin, {
        periodStart: '2026-11-30T00:00:00.000Z',
        periodEnd: '2026-11-01T00:00:00.000Z',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(savedRows).toHaveLength(0);
  });

  it('refuses a FUTURE periodEnd (a payout cannot out-run the clock)', async () => {
    const { svc, savedRows } = boot();
    const future = new Date(Date.now() + 60_000).toISOString();
    await expect(
      svc.closePeriod(RID, actorAdmin, { periodStart: '2026-11-01T00:00:00.000Z', periodEnd: future }),
    ).rejects.toThrow('future');
    expect(savedRows).toHaveLength(0);
  });

  it('rejects a malformed id with 404 — never a DB probe', async () => {
    const { svc } = boot();
    await expect(svc.closePeriod('not-a-uuid', actorAdmin, window2)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('404s for an unknown restaurant (the lock read misses)', async () => {
    const { svc } = boot({ restaurant: null });
    await expect(svc.closePeriod(RID, actorAdmin, window2)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('409s an OVERLAPPING window and writes nothing', async () => {
    const { svc, savedRows, captures } = boot({ overlapCount: 1 });
    await expect(svc.closePeriod(RID, actorAdmin, window2)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(savedRows).toHaveLength(0);
    // The aggregation never even ran — refuse cheap, before SUM work.
    expect(captures.orders).toBeUndefined();
  });

  it('maps a racing 23505 (unique window) onto the same 409', async () => {
    const { svc } = boot({
      saved: () => {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      },
    });
    await expect(svc.closePeriod(RID, actorAdmin, window2)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('closes a ZERO-order window as an honest empty row', async () => {
    const { svc, savedRows } = boot({
      agg: { grossCents: '0', orderCount: '0', orderIds: [] },
    });
    const view = await svc.closePeriod(RID, actorAdmin, window2);
    expect(savedRows[0].grossCents).toBe(0);
    expect(view.netCents).toBe(0);
    expect(view.orderIds).toEqual([]);
  });

  it('decodes a jsonb snapshot that arrives as raw JSON text', async () => {
    const { svc, savedRows } = boot({
      agg: { grossCents: '4100', orderCount: '1', orderIds: `["${O1}"]` },
    });
    await svc.closePeriod(RID, actorAdmin, window2);
    expect(savedRows[0].orderIds).toEqual([O1]);
  });

  it('0 bps keeps net == gross (the seeded legacy default)', async () => {
    const { svc, savedRows } = boot({ restaurant: { id: RID, commissionBps: 0 } });
    const view = await svc.closePeriod(RID, actorAdmin, window2);
    expect(savedRows[0].commissionCents).toBe(0);
    expect(view.netCents).toBe(7900);
  });
});

describe('PayoutsService.listForRestaurant', () => {
  const row: Partial<RestaurantPayout> = {
    id: 'p1',
    restaurantId: RID,
    periodStart: new Date('2026-11-01T00:00:00Z'),
    periodEnd: new Date('2026-11-30T00:00:00Z'),
    grossCents: 4100,
    commissionCents: 103,
    netCents: 3997,
    orderCount: 1,
    orderIds: [O1],
    closedById: ADMIN_ID,
    createdAt: new Date('2026-12-01T09:00:00Z'),
  };

  it('rides the getOwned ladder BEFORE any ledger read', async () => {
    const ladder = jest.fn(async () => {
      throw new NotFoundException('Restaurant not found');
    });
    const { svc } = boot({ getOwned: ladder });
    await expect(
      svc.listForRestaurant(RID, { sub: OWNER_ID, role: UserRole.OWNER }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(ladder).toHaveBeenCalledWith(RID, { sub: OWNER_ID, role: UserRole.OWNER });
  });

  it('maps rows newest-first and pins the view shape', async () => {
    const { svc, captures } = boot({ payoutRows: [row as RestaurantPayout] });
    const res = await svc.listForRestaurant(RID, { sub: OWNER_ID, role: UserRole.OWNER });
    expect(captures.list.order).toEqual(['p.periodEnd', 'DESC']);
    expect(res.total).toBe(1);
    expect(res.items[0]).toEqual({
      id: 'p1',
      restaurantId: RID,
      periodStart: '2026-11-01T00:00:00.000Z',
      periodEnd: '2026-11-30T00:00:00.000Z',
      grossCents: 4100,
      commissionCents: 103,
      netCents: 3997,
      orderCount: 1,
      orderIds: [O1],
      closedById: ADMIN_ID,
      createdAt: '2026-12-01T09:00:00.000Z',
    });
  });

  it('an empty ledger is an honest empty list, never a 404', async () => {
    const { svc } = boot({ payoutRows: [] });
    const res = await svc.listForRestaurant(RID, actorAdmin);
    expect(res).toEqual({ items: [], total: 0 });
  });
});

describe('PayoutsService.setCommission', () => {
  it('404s unknown/malformed without writing', async () => {
    const { svc, updateCalls } = boot({ restaurant: null });
    await expect(svc.setCommission(RID, 250)).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.setCommission('nope', 250)).rejects.toBeInstanceOf(NotFoundException);
    expect(updateCalls).toHaveLength(0);
  });

  it('writes ONLY the commission column and answers the projection', async () => {
    const { svc, updateCalls, restaurantsRepo } = boot();
    const res = await svc.setCommission(RID, 250);
    expect(res).toEqual({ restaurantId: RID, commissionBps: 250 });
    expect(updateCalls).toEqual([{ commissionBps: 250 }]);
    // select:false is beaten with an EXPLICIT projection (public reads never see it).
    expect((restaurantsRepo.findOne as jest.Mock).mock.calls[0][0].select).toBeTruthy();
  });

  it('view serializer is total (null closedBy rides through)', () => {
    const view = toPayoutView({
      ...( {
        id: 'p1', restaurantId: RID,
        periodStart: new Date('2026-11-01T00:00:00Z'),
        periodEnd: new Date('2026-11-02T00:00:00Z'),
        grossCents: 0, commissionCents: 0, netCents: 0, orderCount: 0, orderIds: [],
        closedById: null,
        createdAt: new Date('2026-12-01T09:00:00Z'),
      } as Partial<RestaurantPayout> ),
    } as RestaurantPayout);
    expect(view.closedById).toBeNull();
  });
});
