import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { OrdersService } from './orders.service';
import { Order, OrderStatus } from './order.entity';
import { OrderEventsService } from './order-events.service';
import { MenuService } from '../menu/menu.service';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { PromosService } from '../promos/promos.service';
import { AddressesService } from '../users/addresses.service';
import { UsersService } from '../users/users.service';
import { UserRole } from '../users/user.entity';

const REST_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_REST_ID = '22222222-2222-4222-8222-222222222222';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DRIVER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_DRIVER_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ownerActor = { sub: OWNER_ID, role: UserRole.OWNER };

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    code: 'FO-DRVR',
    userId: null,
    restaurantId: REST_ID,
    driverId: null,
    driver: null,
    status: OrderStatus.PREPARING,
    items: [],
    confirmedAt: new Date('2026-11-03T08:00:00Z'),
    preparingAt: new Date('2026-11-03T08:10:00Z'),
    deliveringAt: null,
    completedAt: null,
    cancelledAt: null,
    subtotalCents: 1000,
    discountCents: 0,
    promoCode: null,
    deliveryFeeCents: 200,
    totalCents: 1200,
    customerName: 'Diner',
    contactPhone: '0800',
    deliveryAddress: 'Street 1',
    note: null,
    createdAt: new Date('2026-11-03T07:50:00Z'),
    updatedAt: new Date('2026-11-03T08:10:00Z'),
    ...overrides,
  } as Order;
}

function build(rows: Order[] = [order()], userRole: UserRole | null = UserRole.DRIVER) {
  const findOne = jest.fn(async ({ where }: any) =>
    rows.find(
      (row) =>
        row.id === where.id &&
        (where.driverId === undefined || row.driverId === where.driverId),
    ) ?? null,
  );
  const save = jest.fn(async (value: Order) => value);
  // Session 259 (Phase 39 #3 A/B): findForDriver moved from the repo `find`
  // two-query pair (DISTINCT-ids probe + IN-batch) to ONE single-join QB
  // statement — resurrecting `find` here is the measured regression class,
  // so it rejects loudly like the session-144 findAndCount ban.
  const find = jest.fn(() => {
    throw new Error('repo find is banned on the driver feed (session 259: single-join QB)');
  });
  const qbs: any[] = [];
  const createQueryBuilder = jest.fn(() => {
    const params: Record<string, any> = {};
    const joins: string[] = [];
    const order: string[] = [];
    // Capture for the INNER JOIN page subquery (findForDriver, session 259).
    // Session 265 also records the subquery's own ORDER pair: the window is
    // ordered BEFORE it is bounded (the eviction-bug pin, see the fetch test).
    const page: {
      alias?: string;
      cond?: string;
      params?: any;
      limit?: number;
      offset?: number;
      order?: string[];
    } = {};
    const qb: any = {
      select: jest.fn(() => qb),
      // findDetailForDriver (Phase 31 #4): embeds are recorded so the spec
      // can pin the ONE-statement two-join shape explicitly.
      leftJoinAndSelect: jest.fn((rel: string, alias: string) => (joins.push(`${rel}->${alias}`), qb)),
      innerJoin: jest.fn((fn: any, alias: string, cond: string) => {
        const sub: any = {
          select: jest.fn(() => sub),
          from: jest.fn(() => sub),
          where: jest.fn((_sql: string, p: any) => ((page.params ??= {}), Object.assign(page.params, p), sub)),
          andWhere: jest.fn((_sql: string, p: any) => ((page.params ??= {}), Object.assign(page.params, p), sub)),
          orderBy: jest.fn((col: string, dir: string) => ((page.order ??= []).push(`${col} ${dir}`), sub)),
          addOrderBy: jest.fn((col: string, dir: string) => ((page.order ??= []).push(`${col} ${dir}`), sub)),
          limit: jest.fn((n: number) => ((page.limit = n), sub)),
          offset: jest.fn((n: number) => ((page.offset = n), sub)),
        };
        fn(sub);
        page.alias = alias;
        page.cond = cond;
        return qb;
      }),
      where: jest.fn((_sql: string, p: any) => (Object.assign(params, p), qb)),
      andWhere: jest.fn((_sql: string, p: any) => (Object.assign(params, p), qb)),
      orderBy: jest.fn((col: string, dir: string) => (order.push(`${col} ${dir}`), qb)),
      addOrderBy: jest.fn((col: string, dir: string) => (order.push(`${col} ${dir}`), qb)),
      // Mirrors the adopted SQL: scope + status + the ORDER pair ride the
      // page subquery (window ordered BEFORE bounded, session 265), rows
      // sort createdAt DESC / id ASC, then inline LIMIT/OFFSET slice.
      getMany: jest.fn(async () =>
        rows
          .filter(
            (row) =>
              row.driverId === page.params?.driverId &&
              (!page.params?.status || row.status === page.params.status),
          )
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() ||
              (a.id < b.id ? -1 : 1),
          )
          .slice(page.offset ?? 0, (page.offset ?? 0) + (page.limit ?? rows.length)),
      ),
      getOne: jest.fn(async () =>
        rows.find(
          (row) =>
            (params.id === undefined || row.id === params.id) &&
            (params.driverId === undefined || row.driverId === params.driverId),
        ) ?? null,
      ),
      getRawOne: jest.fn(async () => ({
        cnt: String(
          rows.filter(
            (row) =>
              (params.driverId === undefined || row.driverId === params.driverId) &&
              (params.status === undefined || row.status === params.status),
          ).length,
        ),
      })),
      joins,
      order,
      page,
    };
    qbs.push(qb);
    return qb;
  });
  // Session 144 perf contract: findAndCount would re-join the eager items
  // relation into the count — banned loudly in the fake.
  const banned = jest.fn(() => {
    throw new Error('findAndCount is banned on the audited order reads (session 144)');
  });
  const repo = { findOne, find, createQueryBuilder, save, findAndCount: banned } as unknown as Repository<Order>;
  const restaurants = {
    findOrderScope: jest.fn(async () => ({ id: REST_ID, ownerId: OWNER_ID })),
  } as unknown as RestaurantsService;
  const events = { publish: jest.fn() } as unknown as OrderEventsService & { publish: jest.Mock };
  const users = {
    findById: jest.fn(async (id: string) =>
      userRole === null ? null : ({ id, role: userRole }),
    ),
  } as unknown as UsersService & { findById: jest.Mock };
  const service = new OrdersService(
    repo,
    {} as MenuService,
    restaurants,
    events,
    { evaluate: jest.fn() } as unknown as PromosService,
    { getOwned: jest.fn() } as unknown as AddressesService,
    undefined,
    undefined,
    users,
  );
  return { service, findOne, find, createQueryBuilder, save, events, users, qbs };
}

describe('OrdersService.assignDriverForRestaurant', () => {
  it('assigns a DRIVER to a nonterminal order scoped by owner + restaurant and emits order.updated', async () => {
    const h = build();
    const result = await h.service.assignDriverForRestaurant(
      REST_ID,
      ORDER_ID,
      DRIVER_ID,
      ownerActor,
    );
    expect(result.driverId).toBe(DRIVER_ID);
    expect(h.users.findById).toHaveBeenCalledWith(DRIVER_ID);
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'order.updated',
        restaurantId: REST_ID,
        driverIds: [DRIVER_ID],
      }),
    );
  });

  it('accepts null to unassign without looking up a user', async () => {
    const h = build([order({ driverId: DRIVER_ID })]);
    const result = await h.service.assignDriverForRestaurant(
      REST_ID,
      ORDER_ID,
      null,
      ownerActor,
    );
    expect(result.driverId).toBeNull();
    expect(h.users.findById).not.toHaveBeenCalled();
    expect(h.events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ driverIds: [DRIVER_ID] }),
    );
  });

  it.each([null, UserRole.CUSTOMER, UserRole.OWNER, UserRole.ADMIN])(
    'rejects a missing or non-driver target (%s)',
    async (role) => {
      const h = build([order()], role);
      await expect(
        h.service.assignDriverForRestaurant(REST_ID, ORDER_ID, DRIVER_ID, ownerActor),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(h.save).not.toHaveBeenCalled();
    },
  );

  it.each([OrderStatus.COMPLETED, OrderStatus.CANCELLED])(
    'rejects assignment changes on terminal %s orders',
    async (status) => {
      const h = build([order({ status })]);
      await expect(
        h.service.assignDriverForRestaurant(REST_ID, ORDER_ID, DRIVER_ID, ownerActor),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(h.users.findById).not.toHaveBeenCalled();
      expect(h.save).not.toHaveBeenCalled();
    },
  );

  it('404s a foreign-path order before driver lookup', async () => {
    const h = build([order({ restaurantId: OTHER_REST_ID })]);
    await expect(
      h.service.assignDriverForRestaurant(REST_ID, ORDER_ID, DRIVER_ID, ownerActor),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.users.findById).not.toHaveBeenCalled();
  });
});

describe('OrdersService.findForDriver', () => {
  it('pages and filters only JWT-subject orders through the ONE-statement single-join QB (session 259)', async () => {
    const h = build([
      order({ driverId: DRIVER_ID }),
      order({ id: '44444444-4444-4444-8444-444444444444', driverId: OTHER_DRIVER_ID }),
    ]);
    const result = await h.service.findForDriver(DRIVER_ID, {
      status: OrderStatus.PREPARING,
      page: 2,
      limit: 5,
    });
    expect(result).toMatchObject({ total: 1, page: 2, limit: 5 });
    // The banned resurrection: the old repo `find` two-query pair.
    expect(h.find).not.toHaveBeenCalled();
    // ONE fetch QB + ONE join-free count QB.
    expect(h.createQueryBuilder).toHaveBeenCalledTimes(2);
    const [fetchQb, countQb] = h.qbs;
    // The page subquery is the ONLY predicate carrier of the fetch arm:
    // scope + status bind inside it, LIMIT/OFFSET ride it inline.
    expect(fetchQb.page.alias).toBe('driver_page');
    expect(fetchQb.page.cond).toBe('driver_page.page_id = order.id');
    expect(fetchQb.page.params).toEqual({
      driverId: DRIVER_ID,
      status: OrderStatus.PREPARING,
    });
    expect(fetchQb.page.limit).toBe(5);
    expect(fetchQb.page.offset).toBe(5);
    // Session 265 EVICTION BUG PIN: the window must be ordered inside the
    // subquery, before the inline LIMIT/OFFSET bound. An ORDER-less LIMIT
    // pages PHYSICAL scan order (UPDATEed rows relocate to the table tail
    // and vanish from page 1) — live-proven in docs/PERFORMANCE.md.
    expect(fetchQb.page.order).toEqual(['o2.createdAt DESC', 'o2.id ASC']);
    // Both embeds are explicit (QueryBuilders never ride eager relations —
    // session 144), and the ordering carries the id tiebreaker.
    expect(fetchQb.joins).toEqual([
      'order.items->driver_feed_items',
      'order.restaurant->driver_feed_restaurant',
    ]);
    // Display pair mirrors the window pair (session 265): a page can never
    // render in a different order than the one that selected its membership.
    expect(fetchQb.order).toEqual(['order.createdAt DESC', 'order.id ASC']);
    // The total mirrors the same predicate pair join-free.
    expect(countQb.joins).toEqual([]);
    expect(result.items).toHaveLength(0); // page 2 of a one-row scope
  });
});

describe('OrdersService.findDetailForDriver', () => {
  // Phase 31 #4: the detail read rides the session-169 ONE-statement QB
  // shape (explicit joins, no eager-relation round-trips) and the
  // setStatusForDriver no-existence-oracle doctrine: unknown id,
  // foreign assignment and unassigned rows all answer the BYTE-IDENTICAL
  // canonical 404 — a courier can never probe which orders exist elsewhere.
  const notFound = async (fn: () => unknown) => {
    try {
      await fn();
      return 'NO-THROW';
    } catch (e) {
      return e;
    }
  };

  it('returns the row via ONE query builder with exactly the items+restaurant embeds', async () => {
    const h = build([order({ driverId: DRIVER_ID })]);
    const result = await h.service.findDetailForDriver(ORDER_ID, DRIVER_ID);
    expect(result.code).toBe('FO-DRVR');
    expect(h.createQueryBuilder).toHaveBeenCalledTimes(1);
    expect(h.qbs).toHaveLength(1);
    const qb = h.qbs[0];
    expect(qb.joins).toEqual(['order.items->driver_items', 'order.restaurant->driver_restaurant']);
    expect(qb.getRawOne).not.toHaveBeenCalled();
    expect(qb.getOne).toHaveBeenCalledTimes(1);
  });

  it('unknown id and foreign assignment answer the byte-identical canonical 404', async () => {
    const unknown = await notFound(() => build([]).service.findDetailForDriver(ORDER_ID, DRIVER_ID));
    const foreign = await notFound(() =>
      build([order({ driverId: OTHER_DRIVER_ID })]).service.findDetailForDriver(ORDER_ID, DRIVER_ID),
    );
    expect(unknown).toBeInstanceOf(NotFoundException);
    expect((unknown as NotFoundException).message).toBe('Order not found');
    expect((foreign as NotFoundException).message).toBe((unknown as NotFoundException).message);
    expect(JSON.stringify(foreign)).toBe(JSON.stringify(unknown));
  });

  it('an UNASSIGNED order (driverId NULL) is a 404 for every driver', async () => {
    const e = await notFound(() => build([order()]).service.findDetailForDriver(ORDER_ID, DRIVER_ID));
    expect(e).toBeInstanceOf(NotFoundException);
  });

  it('a non-uuid id is rejected before the repo sees it (direct-call guard)', async () => {
    const h = build([order({ driverId: DRIVER_ID })]);
    const e = await notFound(() => h.service.findDetailForDriver('not-a-uuid', DRIVER_ID));
    expect(e).toBeInstanceOf(NotFoundException);
    expect((e as NotFoundException).message).toBe('Order not found');
    expect(h.createQueryBuilder).not.toHaveBeenCalled();
    expect(h.find).not.toHaveBeenCalled();
  });
});

describe('OrdersService.setStatusForDriver', () => {
  it.each([
    [OrderStatus.PREPARING, OrderStatus.DELIVERING, 'deliveringAt'],
    [OrderStatus.DELIVERING, OrderStatus.COMPLETED, 'completedAt'],
  ] as const)('allows assigned driver %s → %s and emits', async (from, to, stamp) => {
    const h = build([order({ driverId: DRIVER_ID, status: from })]);
    const result = await h.service.setStatusForDriver(ORDER_ID, to, DRIVER_ID);
    expect(result.status).toBe(to);
    expect(result[stamp]).toBeInstanceOf(Date);
    expect(h.events.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'order.updated',
        restaurantId: REST_ID,
        driverIds: [DRIVER_ID],
      }),
    );
  });

  it('returns the same 404 for unknown and foreign assignments', async () => {
    const missing = build([]);
    await expect(
      missing.service.setStatusForDriver(ORDER_ID, OrderStatus.DELIVERING, DRIVER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);

    const foreign = build([order({ driverId: OTHER_DRIVER_ID })]);
    await expect(
      foreign.service.setStatusForDriver(ORDER_ID, OrderStatus.DELIVERING, DRIVER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(foreign.save).not.toHaveBeenCalled();
  });

  it.each([
    [OrderStatus.PREPARING, OrderStatus.COMPLETED],
    [OrderStatus.DELIVERING, OrderStatus.CANCELLED],
    [OrderStatus.CONFIRMED, OrderStatus.DELIVERING],
    [OrderStatus.COMPLETED, OrderStatus.COMPLETED],
  ])('rejects illegal driver transition %s → %s with 400', async (from, to) => {
    const h = build([order({ driverId: DRIVER_ID, status: from })]);
    await expect(
      h.service.setStatusForDriver(ORDER_ID, to, DRIVER_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.save).not.toHaveBeenCalled();
  });

  it('404s a malformed id without querying', async () => {
    const h = build();
    await expect(
      h.service.setStatusForDriver('bad-id', OrderStatus.DELIVERING, DRIVER_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(h.findOne).not.toHaveBeenCalled();
  });
});

// --- Phase 18 Product: driver daily summary ---------------------------------

/** Tx-faithful QB fake: predicates merge across where/andWhere, and the
 *  raw row is COMPUTED from the same rows the SQL would see — COUNT over the
 *  filtered set, SUM(totalCents), AVG of the deliveringAt->completedAt epoch
 *  delta with the NULL-deliveringAt row excluded by the CASE (AVG skips NULL).
 *  Everything arrives as pg returns it: decimal/numeric AGGREGATES AS STRINGS,
 *  AVG as NULL when no row survives the CASE. */
function buildSummary(rows: Order[]) {
  const sqlLog: string[] = [];
  const createQueryBuilder = jest.fn(() => {
    const params: Record<string, any> = {};
    const qb: any = {
      select: jest.fn((sql: string) => (sqlLog.push(sql), qb)),
      addSelect: jest.fn((sql: string) => (sqlLog.push(sql), qb)),
      where: jest.fn((_sql: string, p: any) => {
        sqlLog.push(_sql);
        Object.assign(params, p);
        return qb;
      }),
      andWhere: jest.fn((_sql: string, p: any) => {
        sqlLog.push(_sql);
        Object.assign(params, p);
        return qb;
      }),
      getRawOne: jest.fn(async () => {
        const matched = rows.filter(
          (row) =>
            row.driverId === params.driverId &&
            row.status === params.completedStatus &&
            row.completedAt !== null &&
            row.completedAt >= params.dayStart &&
            row.completedAt < params.dayEnd,
        );
        const leads = matched
          .filter((row) => row.deliveringAt !== null)
          .map((row) => (row.completedAt!.getTime() - row.deliveringAt!.getTime()) / 1000);
        return {
          jobs: String(matched.length),
          revenueCents: String(
            matched.reduce((sum, row) => sum + row.totalCents, 0),
          ),
          avgLeadSec: leads.length
            ? (leads.reduce((a, b) => a + b, 0) / leads.length).toFixed(6)
            : null,
        };
      }),
    };
    return qb;
  });
  const repo = {
    createQueryBuilder,
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
  } as unknown as Repository<Order>;
  const service = new OrdersService(
    repo,
    {} as MenuService,
    {} as RestaurantsService,
    {} as OrderEventsService,
    undefined as any,
    undefined as any,
    undefined,
    undefined,
    undefined as any,
  );
  return { service, createQueryBuilder, sqlLog };
}

const LOCAL_NOON = new Date(2026, 10, 30, 12, 0, 0, 0); // this year, this month, the 30th

describe('OrdersService.driverSummary', () => {
  it('aggregates ONLY my completed orders inside the local-day window, integers end to end', async () => {
    const mine = {
      driverId: DRIVER_ID,
      status: OrderStatus.COMPLETED,
      completedAt: new Date(2026, 10, 30, 9, 30, 0),
      deliveringAt: new Date(2026, 10, 30, 9, 10, 0),
      totalCents: 4400,
    };
    const h = buildSummary([
      order(mine as any),
      // yesterday 23:59:59.999 local — must fall OUT (window is TODAY only)
      order({ ...mine, completedAt: new Date(2026, 10, 29, 23, 59, 59, 999), code: 'FO-OLD' } as any),
      // other driver, same day
      order({ ...mine, driverId: OTHER_DRIVER_ID, code: 'FO-OTHER' } as any),
      // mine but still delivering (not COMPLETED)
      order({ ...mine, status: OrderStatus.DELIVERING, code: 'FO-LIVE' } as any),
      // mine, completed at exactly NEXT local midnight — half-open end
      order({ ...mine, completedAt: new Date(2026, 10, 31, 0, 0, 0, 0), code: 'FO-EDGE' } as any),
      // second job today WITHOUT deliveringAt (legacy shape): counts + pays,
      // excluded from the AVG by the CASE
      order({ ...mine, deliveringAt: null, completedAt: new Date(2026, 10, 30, 10, 0, 0), totalCents: 1000, code: 'FO-NODEL' } as any),
    ]);
    const out = await h.service.driverSummary(DRIVER_ID, LOCAL_NOON);
    expect(out).toEqual({
      date: '2026-11-30',
      deliveredJobs: 2,
      revenueCents: 5400,
      avgLeadSec: 1200, // ONLY the deliveringAt-carrying row feeds the mean
    });
    // The window came from the DATE CTORS of `now` (local midnight -> next),
    // not ms arithmetic: the 29th 23:59:59.999 row was excluded.
    expect(out.deliveredJobs).toBe(2);
  });

  it('answers a zero-state shape when no job was delivered today', async () => {
    const h = buildSummary([order({ driverId: DRIVER_ID })]);
    const out = await h.service.driverSummary(DRIVER_ID, LOCAL_NOON);
    expect(out).toEqual({ date: '2026-11-30', deliveredJobs: 0, revenueCents: 0, avgLeadSec: null });
  });

  it('returns NULL avgLeadSec when no completed row carries a deliveringAt', async () => {
    const h = buildSummary([
      order({
        driverId: DRIVER_ID,
        status: OrderStatus.COMPLETED,
        completedAt: new Date(2026, 10, 30, 8, 0, 0),
        deliveringAt: null,
        totalCents: 900,
      } as any),
    ]);
    const out = await h.service.driverSummary(DRIVER_ID, LOCAL_NOON);
    expect(out).toEqual({ date: '2026-11-30', deliveredJobs: 1, revenueCents: 900, avgLeadSec: null });
  });

  it('pins the aggregate as ONE join-free statement with the bound enum literal', async () => {
    const h = buildSummary([]);
    await h.service.driverSummary(DRIVER_ID, LOCAL_NOON);
    expect(h.createQueryBuilder).toHaveBeenCalledTimes(1);
    const sql = h.sqlLog.join(' | ');
    expect(sql).not.toMatch(/JOIN/i);
    expect(sql).toMatch(/EXTRACT\(EPOCH FROM/i);
    expect(sql).toMatch(/CASE WHEN o\.deliveringAt IS NOT NULL/i);
    // Enum rides as a BOUND param (never inlined), matching countOrders' dialect.
    expect(sql).toMatch(/o\.status = :completedStatus/);
  });
});
