import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Order, OrderStatus } from './order.entity';
import { UserRole } from '../users/user.entity';
import { OrdersService, normalizeContactEmail } from './orders.service';
import { RequestContext, runWithRequestContext } from '../common/logging/request-context';

/**
 * Phase 6 ownership fix for the public receipt read (`GET /orders/:id`):
 * knowing the uuid is NOT access. The ladder — ADMIN bearer, owning customer
 * bearer, exact contact-email proof — is specced here at the service edge
 * (`findOneForViewer`); the HTTP wiring (OptionalJwtAuthGuard + query param)
 * is covered live in the session smoke. Every denial must be the SAME 404
 * an unknown id produces, so the route never confirms existence.
 */

const ORDER_ID = '55555555-5555-4555-8555-555555555555';
const OWNER_ID = '66666666-6666-4666-8666-666666666666';
const OTHER_ID = '77777777-7777-4777-8777-777777777777';

/**
 * Session-169 statement-budget pin: the viewer read is a QUERY BUILDER
 * single join (loadReceiptRow), never the repo findOne — QueryBuilders do
 * not ride the eager `items` relation, so the ladder hydrates in ONE
 * statement instead of the DISTINCT-ids + IN-batch pair the repo API
 * forces. The fake records the exact chain shape so a regression back to
 * repo.findOne (or an extra per-request read) fails here, not only live.
 */
function qbRepo(order: Partial<Order> | null, extra: Record<string, unknown> = {}) {
  const chain: string[] = [];
  const state = { createCalls: 0, whereCalls: 0, getOneCalls: 0 };
  const qb: any = {
    leftJoinAndSelect: jest.fn((path: string) => {
      chain.push(path);
      return qb;
    }),
    where: jest.fn(() => {
      state.whereCalls += 1;
      return qb;
    }),
    getOne: jest.fn(async () => {
      state.getOneCalls += 1;
      return order ? { ...order } : null;
    }),
  };
  const repo = {
    createQueryBuilder: jest.fn(() => {
      state.createCalls += 1;
      return qb;
    }),
    ...extra,
  } as unknown as Repository<Order>;
  return { repo, qb, chain, state };
}

function build(order: Partial<Order> | null) {
  const { repo } = qbRepo(order);
  const noop = {} as any;
  return new OrdersService(repo, noop, noop, noop, noop, noop);
}

const owned = (over: Partial<Order> = {}): Order =>
  ({
    id: ORDER_ID,
    code: 'FO-TEST1',
    status: OrderStatus.PENDING,
    userId: OWNER_ID,
    contactEmail: 'guest@example.com',
    items: [],
    ...over,
  }) as unknown as Order;

describe('normalizeContactEmail', () => {
  it('trims + lowercases; empty-ish collapses to null', () => {
    expect(normalizeContactEmail('  Guest@Example.COM ')).toBe('guest@example.com');
    expect(normalizeContactEmail('')).toBeNull();
    expect(normalizeContactEmail('   ')).toBeNull();
    expect(normalizeContactEmail(undefined)).toBeNull();
    expect(normalizeContactEmail(null)).toBeNull();
  });
});

describe('OrdersService.findOneForViewer — receipt access ladder', () => {
  it('ladder 1: ADMIN bearer reads any owned order without a proof', async () => {
    const svc = build(owned());
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OTHER_ID, role: UserRole.ADMIN });
    expect(order.id).toBe(ORDER_ID);
  });

  it('ladder 2: the owning customer bearer reads their order without a proof', async () => {
    const svc = build(owned());
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
    expect(order.id).toBe(ORDER_ID);
  });

  it('ladder 3: a guest presenting the stored email (any case/whitespace) gets it', async () => {
    const svc = build(owned());
    const order = await svc.findOneForViewer(ORDER_ID, undefined, '  GUEST@example.COM ');
    expect(order.id).toBe(ORDER_ID);
  });

  it('ladder 3 also works alongside an unrelated bearer (OWNER-role oversight link)', async () => {
    const svc = build(owned());
    const order = await svc.findOneForViewer(
      ORDER_ID,
      { sub: OTHER_ID, role: UserRole.OWNER },
      'guest@example.com',
    );
    expect(order.id).toBe(ORDER_ID);
  });

  it('foreign bearer WITHOUT proof is the same 404 as an unknown id', async () => {
    const svc = build(owned());
    await expect(
      svc.findOneForViewer(ORDER_ID, { sub: OTHER_ID, role: UserRole.CUSTOMER }),
    ).rejects.toThrow(NotFoundException);
    const missing = build(null);
    const e1: NotFoundException = await svc
      .findOneForViewer(ORDER_ID, { sub: OTHER_ID, role: UserRole.CUSTOMER })
      .catch((e) => e);
    const e2: NotFoundException = await missing.findOneForViewer(ORDER_ID).catch((e) => e);
    expect(e1.message).toBe(e2.message); // no existence oracle
  });

  it('wrong proof email is 404; the stored value itself is never echoed in the error', async () => {
    const svc = build(owned());
    const err: NotFoundException = await svc
      .findOneForViewer(ORDER_ID, undefined, 'intruder@example.com')
      .catch((e) => e);
    expect(err).toBeInstanceOf(NotFoundException);
    expect(err.message).toBe('Order not found');
  });

  it('legacy order with NULL stored email has no guest rung — proof attempts 404', async () => {
    const svc = build(owned({ contactEmail: null }));
    await expect(svc.findOneForViewer(ORDER_ID, undefined, 'guest@example.com')).rejects.toThrow(
      NotFoundException,
    );
    await expect(svc.findOneForViewer(ORDER_ID, undefined, '')).rejects.toThrow(
      NotFoundException,
    );
    // …while the owner bearer still reads it.
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID });
    expect(order.id).toBe(ORDER_ID);
  });

  it('guest order (userId NULL) is owner-token-inert and proof-gated', async () => {
    const svc = build(owned({ userId: null }));
    await expect(
      svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER }),
    ).rejects.toThrow(NotFoundException);
    const order = await svc.findOneForViewer(ORDER_ID, undefined, 'guest@example.com');
    expect(order.id).toBe(ORDER_ID);
  });

  it('a malformed id 404s before any read is issued', async () => {
    const { repo, state } = qbRepo(owned());
    const svc = new OrdersService(repo, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(svc.findOneForViewer('not-a-uuid', undefined, 'guest@example.com')).rejects.toThrow(
      NotFoundException,
    );
    // The uuid guard fires BEFORE the QB — a junk id costs zero statements.
    expect(state.createCalls).toBe(0);
  });

  it('hydrates the receipt in ONE QB read (session 169): joins items + restaurant, never repo.findOne', async () => {
    const { repo, chain, state } = qbRepo(owned());
    const svc = new OrdersService(repo, {} as any, {} as any, {} as any, {} as any, {} as any);
    await svc.findOneForViewer(ORDER_ID, undefined, 'guest@example.com');
    expect(state.createCalls).toBe(1);
    expect(chain).toEqual(['order.items', 'order.restaurant']);
    expect(state.whereCalls).toBe(1);
    expect(state.getOneCalls).toBe(1);
    // The eager-riding repo findOne must NOT be reachable from this path.
    expect((repo as any).findOne).toBeUndefined();
  });
});

/**
 * Order-centric metrics attribution (Phase 8, session 125): the receipt
 * read addresses the restaurant one join away (order.restaurantId), so the
 * AUTHORIZED rungs stamp it explicitly for the finish-time fold — while a
 * denied viewer (the same 404 as an unknown id) must stamp NOTHING, so
 * the no-existence-oracle doctrine holds inside the owner's traffic view.
 */
describe('OrdersService.findOneForViewer — order-centric attribution stamp (session 125)', () => {
  const ATTR_RID = '12121212-1212-4121-8121-121212121212';

  it('every authorized rung stamps the loaded restaurant', async () => {
    let ctx: RequestContext = { reqId: 'own-1' };
    await runWithRequestContext(ctx, () =>
      build(owned({ restaurantId: ATTR_RID })).findOneForViewer(ORDER_ID, {
        sub: OTHER_ID,
        role: UserRole.ADMIN,
      }),
    );
    expect(ctx.attributedRestaurantId).toBe(ATTR_RID);

    ctx = { reqId: 'own-2' };
    await runWithRequestContext(ctx, () =>
      build(owned({ restaurantId: ATTR_RID })).findOneForViewer(ORDER_ID, {
        sub: OWNER_ID,
        role: UserRole.CUSTOMER,
      }),
    );
    expect(ctx.attributedRestaurantId).toBe(ATTR_RID);

    ctx = { reqId: 'own-3' };
    await runWithRequestContext(ctx, () =>
      build(owned({ restaurantId: ATTR_RID })).findOneForViewer(ORDER_ID, undefined, 'GUEST@example.com '),
    );
    expect(ctx.attributedRestaurantId).toBe(ATTR_RID);
  });

  it('a denied viewer 404s and stamps NOTHING (probes cannot even top up the owner 4xx row)', async () => {
    const ctx: RequestContext = { reqId: 'own-deny' };
    await expect(
      runWithRequestContext(ctx, () =>
        build(owned({ restaurantId: ATTR_RID })).findOneForViewer(ORDER_ID, {
          sub: OTHER_ID,
          role: UserRole.CUSTOMER,
        }),
      ),
    ).rejects.toThrow(NotFoundException);
    expect(ctx.attributedRestaurantId).toBeUndefined();
  });

  it('an order without a restaurant id (legacy null) stays inert, never a junk bucket', async () => {
    const ctx: RequestContext = { reqId: 'own-null' };
    await runWithRequestContext(ctx, () =>
      build(owned({ restaurantId: null })).findOneForViewer(ORDER_ID, {
        sub: OWNER_ID,
        role: UserRole.CUSTOMER,
      }),
    );
    expect(ctx.attributedRestaurantId).toBeUndefined();
  });
});

/**
 * Tracking-page delivery polish (Phase 12, session 119). The `delivery`
 * embed rides ONLY the viewer read and ONLY `delivering` orders; every
 * degraded sub-read answers inside the view, never a 500 receipt.
 */
describe('OrdersService.findOneForViewer — delivery embed', () => {
  const RID = '88888888-8888-4888-8888-888888888888';
  const DRIVER_ID = '99999999-9999-4999-8999-999999999999';

  const delivering = (over: Partial<Order> = {}): Order =>
    ({
      id: ORDER_ID,
      code: 'FO-TEST2',
      status: OrderStatus.DELIVERING,
      userId: OWNER_ID,
      restaurantId: RID,
      driverId: DRIVER_ID,
      contactEmail: 'guest@example.com',
      confirmedAt: new Date('2026-11-23T07:50:00.000Z'),
      createdAt: new Date('2026-11-23T07:30:00.000Z'),
      restaurant: { id: RID, avgPrepMinutes: 25 },
      items: [],
      ...over,
    }) as unknown as Order;

  function buildRich(order: Order, queryImpl?: jest.Mock, driverName?: string | null) {
    const query =
      queryImpl ??
      jest.fn(async () => [{ rid: RID, samples: '9', median_seconds: '1200' }]);
    const { repo } = qbRepo(order, { query });
    const noop = {} as any;
    const users =
      driverName === undefined
        ? undefined
        : ({ findById: jest.fn(async () => ({ name: driverName })) } as any);
    // 6 legacy noops + payments + config + users (constructor positional order).
    const svc = new OrdersService(repo as any, noop, noop, noop, noop, noop, noop, noop, users);
    return { svc, query };
  }

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-23T08:00:00.000Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('delivering order via the proof rung carries the full honest view', async () => {
    const { svc, query } = buildRich(delivering(), undefined, 'Demo Driver');
    const order = await svc.findOneForViewer(ORDER_ID, undefined, 'guest@example.com');
    expect(query).toHaveBeenCalledWith(expect.any(String), [[RID]]);
    expect((order as any).delivery).toEqual({
      driverFirstName: 'Demo',
      etaSource: 'observed',
      sampleCount: 9,
      remainingMinutes: 10, // median 1200s - 600s elapsed -> 600s -> ceil 10
    });
  });

  it('bearer-owner rung embeds identically (single attach point)', async () => {
    const { svc } = buildRich(delivering(), undefined, 'Demo Driver');
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
    expect((order as any).delivery.driverFirstName).toBe('Demo');
  });

  it('every NON-delivering status ships byte-identical: no query, no key', async () => {
    for (const status of [
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.PREPARING,
      OrderStatus.COMPLETED,
      OrderStatus.CANCELLED,
    ]) {
      const { svc, query } = buildRich(delivering({ status }), undefined, 'Demo Driver');
      const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
      expect(query).not.toHaveBeenCalled();
      expect('delivery' in order).toBe(false);
    }
  });

  it('failed aggregate read degrades INSIDE the view (driver line survives, route stays 200)', async () => {
    const boom = jest.fn(async () => {
      throw new Error('db down');
    });
    const { svc } = buildRich(delivering(), boom, 'Rudi Santoso');
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
    expect((order as any).delivery).toEqual({
      driverFirstName: 'Rudi',
      etaSource: null,
      sampleCount: 0,
      remainingMinutes: null,
    });
  });

  it('unassigned order still gets a view: eta without a name', async () => {
    const { svc } = buildRich(delivering({ driverId: null }), undefined, 'Demo Driver');
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
    expect((order as any).delivery.driverFirstName).toBeNull();
    expect((order as any).delivery.etaSource).toBe('observed');
  });

  it('no users service injected (harness shape): name null, ETA still derived', async () => {
    const { svc } = buildRich(delivering());
    const order = await svc.findOneForViewer(ORDER_ID, { sub: OWNER_ID, role: UserRole.CUSTOMER });
    expect((order as any).delivery).toEqual({
      driverFirstName: null,
      etaSource: 'observed',
      sampleCount: 9,
      remainingMinutes: 10,
    });
  });

  it('a DENIED viewer never runs the embed reads', async () => {
    const query = jest.fn(async () => []);
    const { svc } = buildRich(delivering(), query, 'Demo Driver');
    await expect(
      svc.findOneForViewer(ORDER_ID, { sub: OTHER_ID, role: UserRole.CUSTOMER }),
    ).rejects.toThrow(NotFoundException);
    expect(query).not.toHaveBeenCalled();
  });
});

/**
 * Phase 21 perf flip (#1, session-169 audit): the `GET /orders/:id/next-statuses`
 * read must be ONE statement — the response embeds no items/restaurant, so the
 * standing `loadEagerRelations:false` rule applies (repo findOne on the eager
 * entity without the opt-out pays the DISTINCT-ids probe + IN-batch pair).
 * These pins fail in-process if the read regresses to `this.findOne` (the
 * relations-carrying shape) or grows any extra per-request read; the live
 * 2->1 statement drop is proven by the scratch query-logger smoke.
 */
function flowRepo(order: Partial<Order> | null) {
  const findOne = jest.fn(async () => (order ? { ...order } : null));
  const createQueryBuilder = jest.fn(() => {
    throw new Error('nextStatuses must not touch the QB receipt read');
  });
  const repo = { findOne, createQueryBuilder } as unknown as Repository<Order>;
  const noop = {} as any;
  return { svc: new OrdersService(repo, noop, noop, noop, noop, noop), findOne };
}

describe('OrdersService.nextStatuses — single-statement status read', () => {
  it('reads via ONE opt-out findOne: no relations requested, no QB touched', async () => {
    const { svc, findOne } = flowRepo(owned({ status: OrderStatus.PENDING }));
    const next = await svc.nextStatuses(ORDER_ID);
    expect(next).toEqual([OrderStatus.CONFIRMED, OrderStatus.CANCELLED]);
    expect(findOne).toHaveBeenCalledTimes(1);
    // Exact-shape pin: a regressed `relations: {...}` (or a drop of the
    // opt-out flag) changes the emitted SQL to the eager pair.
    expect(findOne).toHaveBeenCalledWith({
      where: { id: ORDER_ID },
      loadEagerRelations: false,
    });
  });

  it('every flow arm answers from the same one read (terminal arms empty)', async () => {
    const arms: Array<[OrderStatus, OrderStatus[]]> = [
      [OrderStatus.CONFIRMED, [OrderStatus.PREPARING, OrderStatus.CANCELLED]],
      [OrderStatus.PREPARING, [OrderStatus.DELIVERING, OrderStatus.CANCELLED]],
      [OrderStatus.DELIVERING, [OrderStatus.COMPLETED]],
      [OrderStatus.COMPLETED, []],
      [OrderStatus.CANCELLED, []],
    ];
    for (const [status, expected] of arms) {
      const { svc, findOne } = flowRepo(owned({ status }));
      await expect(svc.nextStatuses(ORDER_ID)).resolves.toEqual(expected);
      expect(findOne).toHaveBeenCalledTimes(1);
    }
  });

  it('unknown ids keep the canonical 404 after exactly one read', async () => {
    const { svc, findOne } = flowRepo(null);
    await expect(svc.nextStatuses(ORDER_ID)).rejects.toThrow(NotFoundException);
    expect(findOne).toHaveBeenCalledTimes(1);
  });

  it('malformed ids 404 BEFORE any read is issued', async () => {
    const { svc, findOne } = flowRepo(owned());
    await expect(svc.nextStatuses('not-a-uuid')).rejects.toThrow(NotFoundException);
    expect(findOne).not.toHaveBeenCalled();
  });
});
