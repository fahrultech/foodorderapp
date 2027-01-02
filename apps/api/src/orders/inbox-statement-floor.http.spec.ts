import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { RestaurantOrdersController } from './restaurant-orders.controller';
import { DriverOrdersController } from './driver-orders.controller';
import { OrdersController } from './orders.controller';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_CONFIG } from '../common/rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from '../common/rate-limit/rate-limit.store';
import { OrdersService } from './orders.service';
import { OrderEventsService } from './order-events.service';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { City } from '../cities/city.entity';
import { Order, OrderStatus } from './order.entity';
import { Restaurant } from '../restaurants/restaurant.entity';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole, User } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { DriverOnlyGuard } from '../common/driver-only.guard';
import { dataSourceOptions } from '../database/data-source';

/**
 * Portal poll-loop statement floor - MECHANICAL pin (Phase 29 #3).
 *
 * Session-214/215 LIVE-measured the portal poll shapes with the
 * query-logger rig (scratch DB, run-unique marker windows): the owner inbox
 * `GET /restaurants/:id/orders` costs exactly 4 statements (projection gate
 * -> DISTINCT-ids probe -> ONE IN-batch -> join-free COUNT(1) GROUP BY
 * status), 3 on genuinely-empty pages (TypeORM skips the batch on zero
 * ids); the driver inbox `GET /driver/orders` measured 3 at audit time and
 * costs EXACTLY 2 since session 259 adopted the single-join QB shape (ONE
 * statement: INNER JOIN onto the bounded id subquery carrying BOTH relation
 * LEFT JOINs, then the join-free COUNT — the DISTINCT-ids probe + IN-batch
 * pair is gone); the kitchen board's 3-lane
 * Promise.all refresh sums exactly 12 (concurrency adds no round trips).
 * Those were audits, not gates: nothing in `npm test` went red if a future
 * edit flipped a group arm back to session 144's eager-joined count shape.
 * This suite makes the floors machine-enforced on EVERY CI push, riding the
 * session-171 real-datastatement counter rig (template:
 * receipt-statement-budget.http.spec.ts): the DataSource logger sees every
 * wire statement (PostgresQueryRunner.logQuery), windows are sliced per
 * request, and each arm is pinned BOTH by exact count and by SQL shape -
 * the eager-join-count class is count-INVISIBLE when it swaps 1:1, so the
 * no-JOIN token rule on the group/count arm is the load-bearing pin.
 *
 * Honesty gates (session-75 dead-gate doctrine, same contract as the
 * template):
 *  - `DATABASE_URL` unset -> the real-DB suite skips, but the always-on
 *    CI-wiring test fails any CI run without the URL: never vacuous;
 *  - fixtures run in PUBLIC under per-run md5-derived ids/slugs/codes with
 *    afterAll deletes + a namespace sweep (the chain hardcodes "public" and
 *    the host role lacks CREATEDB);
 *  - CONTROL 1 proves the counter is alive: the old eager repo `findOne`
 *    (probe+batch pair) measures EXACTLY 2 on this same connection;
 *  - CONTROL 2 pins the discriminator itself: `repo.count({where})` on the
 *    eager entity emits COUNT(DISTINCT ...) LEFT JOIN order_items, while
 *    `count({loadEagerRelations:false})` stays join-free - so resurrecting
 *    the eager count on a route turns THIS suite red on the shape pin even
 *    when the total statement count survives (the class session 144 paid
 *    14 stmts/request for). The live negative control was also demonstrated
 *    for real during this session (DEVLOG 216).
 *
 * Floors pinned per request window (all via the REAL HTTP routes):
 *  - owner inbox, portal shape `page=1&limit=50` -> EXACTLY
 *    [gate, probe, batch, group]; no-param default -> EXACTLY 4;
 *  - owner inbox genuinely-empty page `page=2&limit=50` -> EXACTLY 3 and
 *    no IN-batch statement at all;
 *  - kitchen 3-lane burst (confirmed|preparing|delivering, limit=50,
 *    Promise.all) -> EXACTLY 12 total, per-class 3 gates / 3 probes /
 *    3 batches / 3 group arms, every lane total==1;
 *  - driver inbox `page=1&limit=50` -> EXACTLY [single-join fetch (INNER
 *    JOIN page subquery + BOTH relation LEFT JOINs, inline LIMIT, NO
 *    DISTINCT), join-free count]; empty page -> EXACTLY 2 (same fetch
 *    answers 0 rows, count still runs);
 *  - CUSTOMER history `GET /orders/my` (session 265, Phase 40 #4) rides the
 *    SAME windowed single-join shape -> EXACTLY 2 non-empty, 2 empty,
 *    2 date-ranged. BOTH feeds additionally pin ORDER BY INSIDE the window
 *    subquery: an ORDER-less bounded LIMIT pages PHYSICAL scan order, and an
 *    UPDATEed (relocated) row silently vanishes from page 1 - the bug
 *    session 265 found in the session-259 shape and fixed (docs/
 *    PERFORMANCE.md);
 *  - hydration integrity rides every window: the bodies still embed the
 *    eager item rows (a floor that shed data is not a win).
 */

const JWT_TEST = 'inbox-statement-floor-http-spec';
const RUN_TAG = `fb${process.pid}${Date.now().toString(36)}`.toLowerCase();

const BASE_URL = process.env.DATABASE_URL;
const REQUIRED = process.env.CI === 'true';

// Per-run derived uuids (md5-of-tag dialect, session-171) - two concurrent
// runs against the shared schema can never PK-collide on fixture rows.
const uid = (salt: string): string => {
  const h = require('crypto')
    .createHash('md5')
    .update(`fb-${RUN_TAG}-${salt}`)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const OWNER_ID = uid('owner');
const DRIVER_ID = uid('driver');
const CUSTOMER_ID = uid('customer');

jest.setTimeout(240_000);

// Statement counter attached to the real DataSource as its TypeORM logger:
// PostgresQueryRunner.query() routes EVERY executed statement through
// logger.logQuery (typeorm 0.3.31, driver/postgres/PostgresQueryRunner.js).
const statements: string[] = [];
const counterLogger = {
  logQuery: (query: string) => {
    statements.push(query);
  },
  logQueryError: () => {},
  logQuerySlow: () => {},
  logSchemaBuild: () => {},
  logMigration: () => {},
  log: () => {},
};

/** Slice the counter across `fn`, returning ONLY the statements fn emitted. */
async function window(fn: () => Promise<any>): Promise<string[]> {
  const start = statements.length;
  await fn();
  return statements.slice(start);
}

function read(
  app: INestApplication,
  path: string,
  opts: { token?: string } = {},
): Promise<{ status: number; json: any; raw: string }> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const headers: Record<string, string> = {};
    if (opts.token) headers['authorization'] = `Bearer ${opts.token}`;
    const req = http.request(
      { host: '127.0.0.1', port, method: 'GET', path, headers },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json: any;
          try {
            json = JSON.parse(raw);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode!, json, raw });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Arm classification by SQL tokens (the positional order below is the
// service code's own await order; classification names the CLASS, so a
// reordering that preserves the classes still fails positional pins -
// which is exactly how a silent shape swap gets named).
const isGate = (s: string): boolean =>
  /FROM "restaurants"/.test(s) && !/FROM "orders"/.test(s);
const isBatch = (s: string): boolean => /\bIN \(/.test(s);
const isGroup = (s: string): boolean => /GROUP BY/i.test(s);
const isProbe = (s: string): boolean => /DISTINCT/i.test(s) && !isBatch(s);
const countArms = (stmts: string[], pred: (s: string) => boolean): number =>
  stmts.filter(pred).length;

// Always-on, DB-free: kills the vacuous-skip path on CI (session-171
// template contract - an api job that lost its postgres service or the
// DATABASE_URL export must go RED, not silently skip the floors).
describe('inbox statement floor - CI wiring', () => {
  it('CI must provide DATABASE_URL or the floor suite would be vacuous', () => {
    if (REQUIRED && !BASE_URL) {
      throw new Error(
        'CI=true without DATABASE_URL: the statement-floor pins skipped - ' +
          'restore the api job postgres service, do NOT ship a dead gate.',
      );
    }
    expect(REQUIRED && !BASE_URL).toBe(false);
  });
});

const suite = BASE_URL ? describe : describe.skip;
if (!BASE_URL) {
  console.warn(
    '[inbox-statement-floor] DATABASE_URL not set - real-DataSource ' +
      'floor pins SKIPPED (CI fails instead of skipping).',
  );
}

suite('inbox statement floor - real DataSource over real Postgres', () => {
  let ds: DataSource;
  let app: INestApplication;
  let svc: OrdersService;
  let tokens: { owner: string; driver: string; customer: string };
  let restId: string;
  let orderIds: Record<string, string>;

  const CODE = (k: string): string => `FO-${RUN_TAG}${k}`.slice(0, 24);

  beforeAll(async () => {
    ds = new DataSource({
      ...(dataSourceOptions as any),
      url: BASE_URL,
      logging: true,
      logger: counterLogger as any,
    } as any);
    await ds.initialize();
    statements.length = 0; // drop the migration window before measuring

    // Sweep leftovers of THIS suite's namespace from previously crashed
    // runs; never touches any other row.
    await ds
      .query(`DELETE FROM "restaurants" WHERE "slug" LIKE 'fb-fb%'`)
      .catch(() => {});
    await ds
      .query(`DELETE FROM "users" WHERE "email" LIKE 'fb-owner-fb%@example.test'`)
      .catch(() => {});
    await ds
      .query(`DELETE FROM "users" WHERE "email" LIKE 'fb-driver-fb%@example.test'`)
      .catch(() => {});
    await ds
      .query(`DELETE FROM "users" WHERE "email" LIKE 'fb-customer-fb%@example.test'`)
      .catch(() => {});
    await ds
      .query(`DELETE FROM "restaurants" WHERE "slug" LIKE 'fb2-fb%'`)
      .catch(() => {});

    // Fixtures: owner + driver users, one restaurant, four orders across
    // four statuses (pending rides no kitchen lane; the three active lanes
    // carry exactly one row each so the burst totals are honest). Order
    // rows carry eager item snapshots - the batch statements must have
    // real relation rows to hydrate.
    await ds.getRepository(User).save([
      {
        id: OWNER_ID,
        email: `fb-owner-${RUN_TAG}@example.test`,
        name: 'FB Owner',
        passwordHash: 'not-a-real-hash',
        role: UserRole.OWNER,
      },
      {
        id: DRIVER_ID,
        email: `fb-driver-${RUN_TAG}@example.test`,
        name: 'FB Driver',
        passwordHash: 'not-a-real-hash',
        role: UserRole.DRIVER,
      },
      {
        id: CUSTOMER_ID,
        email: `fb-customer-${RUN_TAG}@example.test`,
        name: 'FB Customer',
        passwordHash: 'not-a-real-hash',
        role: UserRole.CUSTOMER,
      },
    ] as Partial<User>[]);
    const rest = await ds
      .getRepository(Restaurant)
      .save({ slug: `fb-${RUN_TAG}`, name: 'Floor Diner', ownerId: OWNER_ID } as Partial<Restaurant>);
    restId = rest.id;

    const mk = (code: string, status: OrderStatus, driver: boolean) =>
      ({
        code,
        restaurantId: restId,
        ...(driver ? { driverId: DRIVER_ID } : {}),
        customerName: 'F Budget',
        contactPhone: '0812000000',
        deliveryAddress: 'Jl. Lantai 1',
        contactEmail: `${code.toLowerCase()}@example.test`,
        status,
        subtotalCents: 3000,
        deliveryFeeCents: 300,
        totalCents: 3300,
        items: [
          { name: 'Nasi Goreng', quantity: 1, unitPriceCents: 2000 },
          { name: 'Es Teh', quantity: 1, unitPriceCents: 1000 },
        ],
      }) as Partial<Order>;
    const saved = await ds.getRepository(Order).save([
      mk(CODE('a'), OrderStatus.PENDING, false),
      mk(CODE('b'), OrderStatus.CONFIRMED, false),
      mk(CODE('c'), OrderStatus.PREPARING, true),
      mk(CODE('d'), OrderStatus.DELIVERING, true),
    ]);
    orderIds = Object.fromEntries(saved.map((o) => [o.code, o.id]));

    // Customer-history fixtures (session 265): a SECOND restaurant (the
    // owner/kitchen arms above keep counting exactly their four rows) plus
    // four CUSTOMER_ID orders with explicit ids. All four share the save
    // transaction's now() => createdAt is TIED => the window's id ASC
    // tiebreaker alone decides wire order, which the floors below pin.
    const rest2 = await ds.getRepository(Restaurant).save({
      slug: `fb2-${RUN_TAG}`,
      name: 'History Diner',
      ownerId: OWNER_ID,
    } as Partial<Restaurant>);
    const mkMine = (k: string, status: OrderStatus, code: string) => ({
      id: uid(k),
      code,
      restaurantId: rest2.id,
      userId: CUSTOMER_ID,
      customerName: 'F Budget',
      contactPhone: '0812000000',
      deliveryAddress: 'Jl. Lantai 2',
      contactEmail: `${code.toLowerCase()}@example.test`,
      status,
      subtotalCents: 3000,
      deliveryFeeCents: 300,
      totalCents: 3300,
      items: [
        { name: 'Nasi Goreng', quantity: 1, unitPriceCents: 2000 },
        { name: 'Es Teh', quantity: 1, unitPriceCents: 1000 },
      ],
    }) as Partial<Order>;
    await ds.getRepository(Order).save([
      mkMine('mine-d', OrderStatus.CANCELLED, CODE('h')),
      mkMine('mine-c', OrderStatus.COMPLETED, CODE('g')),
      mkMine('mine-b', OrderStatus.COMPLETED, CODE('f')),
      mkMine('mine-a', OrderStatus.PENDING, CODE('e')),
    ]);
    // Move one row OUT of a plausible recent window - and MVCC relocates
    // its tuple to the table tail in the process, the exact eviction trigger
    // session 265 found on the (then ORDER-less) driver window.
    await ds.query(
      `UPDATE "orders" SET "createdAt" = '2020-01-01'::timestamp WHERE "code" = $1`,
      [CODE('h')],
    );

    const restaurantsSvc = new RestaurantsService(
      ds.getRepository(Restaurant),
      ds.getRepository(City),
    );
    svc = new OrdersService(
      ds.getRepository(Order),
      {} as any,
      restaurantsSvc,
      new OrderEventsService(),
      {} as any,
      {} as any,
    );
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: JWT_TEST })],
      controllers: [RestaurantOrdersController, DriverOrdersController, OrdersController],
      providers: [
        JwtAuthGuard,
        RolesGuard,
        DriverOnlyGuard,
        // OrdersController is mounted for GET /orders/my only; its rate-
        // limited sibling routes are never hit - the guard resolves on the
        // same stubbed deps the order-create-sweep harness uses.
        RateLimitGuard,
        { provide: SlidingWindowLogStore, useValue: {} },
        { provide: RATE_LIMIT_CONFIG, useValue: { rules: {} } },
        Reflector,
        { provide: OrdersService, useValue: svc },
        { provide: OrderEventsService, useValue: new OrderEventsService() },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    registerGlobalPipes(app);
    app.useGlobalFilters(new ErrorFormatFilter());
    await app.listen(0);

    const jwt = app.get(JwtService);
    tokens = {
      owner: await jwt.signAsync({ sub: OWNER_ID, role: UserRole.OWNER, typ: TOKEN_TYPE_ACCESS }),
      driver: await jwt.signAsync({ sub: DRIVER_ID, role: UserRole.DRIVER, typ: TOKEN_TYPE_ACCESS }),
      customer: await jwt.signAsync({ sub: CUSTOMER_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS }),
    };
  });

  afterAll(async () => {
    await app?.close();
    if (ds?.isInitialized) {
      // Restaurant cascade takes orders + order_items; then our two users.
      await ds
        .query(`DELETE FROM "restaurants" WHERE "slug" = $1`, [`fb-${RUN_TAG}`])
        .catch(() => {});
      await ds
        .query(`DELETE FROM "restaurants" WHERE "slug" = $1`, [`fb2-${RUN_TAG}`])
        .catch(() => {});
      await ds.query(`DELETE FROM "users" WHERE "id" = $1`, [OWNER_ID]).catch(() => {});
      await ds.query(`DELETE FROM "users" WHERE "id" = $1`, [DRIVER_ID]).catch(() => {});
      await ds.query(`DELETE FROM "users" WHERE "id" = $1`, [CUSTOMER_ID]).catch(() => {});
      await ds.destroy();
    }
  });

  // ---- owner inbox: the session-214 trio ----

  it('owner inbox non-empty page costs EXACTLY 4 statements in the audited shape (portal + default query)', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/restaurants/${restId}/orders?page=1&limit=50`, {
        token: tokens.owner,
      });
    });
    expect(res.status).toBe(200);
    expect(stmts.length).toBe(4);
    expect(isGate(stmts[0])).toBe(true);
    expect(isProbe(stmts[1])).toBe(true);
    // The owner probe rides ONLY the eager items join - no restaurant join
    // (session 214 shape; an owner-route swap to relations:{restaurant}
    // shows up here before it shows up anywhere).
    expect(stmts[1]).toMatch(/LEFT JOIN "order_items"/i);
    expect(stmts[1]).not.toMatch(/LEFT JOIN "restaurants"/i);
    expect(isBatch(stmts[2])).toBe(true);
    expect((stmts[2].match(/\bIN \(/g) || []).length).toBe(1);
    expect(isGroup(stmts[3])).toBe(true);
    // The load-bearing pin: the group arm is join-free COUNT(1). A
    // resurrected eager-joined repo.count stays 1 statement, so ONLY the
    // shape rule catches it (CONTROL 2 below proves the counter sees the
    // join token when a join exists).
    expect(stmts[3]).not.toMatch(/JOIN/i);
    expect(stmts[3]).toMatch(/COUNT\(1\)/i);
    // Hydration survived the collapse: every row embeds its 2 item rows.
    expect(res.json.items).toHaveLength(4);
    expect(res.json.total).toBe(4);
    expect(res.json.counts[OrderStatus.CONFIRMED]).toBe(1);
    for (const row of res.json.items) {
      expect(row.items).toHaveLength(2);
    }

    // No-param default shape (limit falls back to 20): same floor.
    const defaultStmts = await window(() =>
      read(app, `/api/restaurants/${restId}/orders`, { token: tokens.owner }),
    );
    expect(defaultStmts.length).toBe(4);
  });

  it('owner inbox genuinely-empty page costs EXACTLY 3 - no IN-batch exists', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/restaurants/${restId}/orders?page=2&limit=50`, {
        token: tokens.owner,
      });
    });
    expect(res.status).toBe(200);
    expect(res.json.items).toHaveLength(0);
    expect(stmts.length).toBe(3);
    expect(isGate(stmts[0])).toBe(true);
    expect(isProbe(stmts[1])).toBe(true);
    expect(isGroup(stmts[2])).toBe(true);
    expect(stmts[2]).not.toMatch(/JOIN/i);
    expect(countArms(stmts, isBatch)).toBe(0);
  });

  it('kitchen 3-lane burst costs EXACTLY 12 - concurrency adds no round trips', async () => {
    let lanes: any;
    const stmts = await window(async () => {
      lanes = await Promise.all(
        [OrderStatus.CONFIRMED, OrderStatus.PREPARING, OrderStatus.DELIVERING].map(
          (status) =>
            read(
              app,
              `/api/restaurants/${restId}/orders?status=${status}&page=1&limit=50`,
              { token: tokens.owner },
            ),
        ),
      );
    });
    for (const lane of lanes) {
      expect(lane.status).toBe(200);
      expect(lane.json.total).toBe(1);
    }
    expect(stmts.length).toBe(12);
    // Windows interleave across the three requests, so the per-arm pin is
    // CLASS-COUNT based: exactly three of each audited arm, no extras.
    expect(countArms(stmts, isGate)).toBe(3);
    expect(countArms(stmts.filter((s) => !isBatch(s)), isProbe)).toBe(3);
    expect(countArms(stmts, isBatch)).toBe(3);
    expect(countArms(stmts, isGroup)).toBe(3);
  });

  // ---- driver inbox: session-215's pair, re-pinned for session 259's
  // adopted single-join shape (3 -> 2 on non-empty pages) ----

  it('driver inbox non-empty page costs EXACTLY 2: ONE single-join fetch + join-free count', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/driver/orders?page=1&limit=50`, {
        token: tokens.driver,
      });
    });
    expect(res.status).toBe(200);
    expect(stmts.length).toBe(2);
    // The adopted shape (docs/PERFORMANCE.md, session 259): the page rides an
    // INNER JOIN onto the bounded id subquery (inline LIMIT/OFFSET) and the
    // SAME statement embeds BOTH relations. Resurrecting the old repo `find`
    // breaks THREE pins below at once (count, DISTINCT ban, INNER JOIN ban).
    const fetch = stmts[0];
    expect(fetch).toMatch(/INNER JOIN/i);
    expect(fetch).toMatch(/LEFT JOIN "order_items"/i);
    expect(fetch).toMatch(/LEFT JOIN "restaurants"/i);
    expect(fetch).toMatch(/LIMIT 50/i);
    expect(fetch).not.toMatch(/DISTINCT/i);
    // Session 265: the bounded window must be ORDERED INSIDE the subquery -
    // an ORDER-less LIMIT pages physical scan order and UPDATEed (relocated)
    // rows get evicted from the page (the session-259 bug, live-proven).
    expect(fetch).toMatch(/INNER JOIN \(SELECT .*? ORDER BY .*? LIMIT/i);
    // No probe/batch residue may exist anywhere in the window.
    expect(countArms(stmts, isProbe)).toBe(0);
    expect(countArms(stmts, isBatch)).toBe(0);
    expect(stmts[1]).toMatch(/COUNT\(1\)/i);
    expect(stmts[1]).not.toMatch(/JOIN/i);
    // Scope rode the JWT subject: exactly our two assigned rows, with the
    // restaurant + items hydrated.
    expect(res.json.items).toHaveLength(2);
    expect(res.json.total).toBe(2);
    for (const row of res.json.items) {
      expect(row.items).toHaveLength(2);
      expect(row.restaurant.slug).toBe(`fb-${RUN_TAG}`);
    }
  });

  it('driver inbox empty page costs EXACTLY 2 (the same fetch answers 0 rows, count still runs)', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/driver/orders?page=2&limit=50`, {
        token: tokens.driver,
      });
    });
    expect(res.status).toBe(200);
    expect(res.json.items).toHaveLength(0);
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/INNER JOIN/i);
    expect(stmts[0]).toMatch(/INNER JOIN \(SELECT .*? ORDER BY .*? LIMIT/i);
    expect(stmts[0]).not.toMatch(/DISTINCT/i);
    expect(stmts[1]).toMatch(/COUNT\(1\)/i);
    expect(countArms(stmts, isBatch)).toBe(0);
  });

  // ---- customer history (GET /orders/my): session-265 A/B adoption ----
  // The SAME windowed single-join shape the driver feed rides, measured on
  // the inflated corpus (3 -> 2 statements, 177 -> 118 root shared-buffer
  // hits on the default arm) and adopted with the eviction fix folded in
  // (docs/PERFORMANCE.md).

  it('customer history non-empty page costs EXACTLY 2: windowed single-join fetch + join-free count', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/orders/my?limit=50`, { token: tokens.customer });
    });
    expect(res.status).toBe(200);
    expect(stmts.length).toBe(2);
    const fetch = stmts[0];
    // Reverting to the old repo `find` pair breaks the COUNT, the DISTINCT
    // ban and the INNER JOIN presence simultaneously.
    expect(fetch).toMatch(/INNER JOIN/i);
    expect(fetch).toMatch(/LEFT JOIN "order_items"/i);
    expect(fetch).toMatch(/LEFT JOIN "restaurants"/i);
    expect(fetch).toMatch(/LIMIT 50/i);
    expect(fetch).not.toMatch(/DISTINCT/i);
    // The load-bearing session-265 pin: ORDER BY lives INSIDE the window
    // subquery, before the inline LIMIT/OFFSET bound.
    expect(fetch).toMatch(/INNER JOIN \(SELECT .*? ORDER BY .*? LIMIT/i);
    expect(fetch).toMatch(/"o2"\."userId"/);
    expect(countArms(stmts, isProbe)).toBe(0);
    expect(countArms(stmts, isBatch)).toBe(0);
    expect(stmts[1]).toMatch(/COUNT\(1\)/i);
    expect(stmts[1]).not.toMatch(/JOIN/i);
    // Scope rode the JWT subject; the stale UPDATEed row survives in the
    // window (a physical-order window would have evicted it) and the TIED
    // timestamps page on the id ASC tiebreaker - display order must equal
    // window order.
    expect(res.json.total).toBe(4);
    // Window order: the moved row (createdAt 2020) is LAST on the createdAt
    // key; the three save-transaction twins tie and page on the id ASC
    // tiebreaker. ids are the deterministic uid() derivations above.
    const ids: Record<string, string> = {
      e: uid('mine-a'),
      f: uid('mine-b'),
      g: uid('mine-c'),
      h: uid('mine-d'),
    };
    const tiedAsc = (['e', 'f', 'g'] as string[])
      .sort((a, b) => (ids[a] < ids[b] ? -1 : 1))
      .map((k) => CODE(k));
    const codes = res.json.items.map((o: any) => o.code);
    expect(codes).toEqual([...tiedAsc, CODE('h')]);
    for (const row of res.json.items) {
      expect(row.items).toHaveLength(2);
      expect(row.restaurant.slug).toBe(`fb2-${RUN_TAG}`);
    }
  });

  it('customer history date range costs EXACTLY 2 and lands on BOTH halves symmetrically', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/orders/my?from=2025-01-01T00:00:00.000Z&limit=50`, {
        token: tokens.customer,
      });
    });
    expect(res.status).toBe(200);
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/INNER JOIN/i);
    expect(stmts[0]).toMatch(/"o2"\."createdAt" >=/);
    expect(stmts[1]).toMatch(/COUNT\(1\)/i);
    expect(stmts[1]).toMatch(/"o"\."createdAt" >=/);
    // The UPDATEd stale row (createdAt 2020) is out; the three fresh ones
    // stay - total and items describe the SAME window (session-116 rule).
    expect(res.json.total).toBe(3);
    expect(res.json.items).toHaveLength(3);
  });

  it('customer history status filter costs EXACTLY 2 with the predicate inside the window', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/orders/my?status=completed&limit=50`, {
        token: tokens.customer,
      });
    });
    expect(res.status).toBe(200);
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/"o2"\."status" = \$2/i);
    expect(stmts[0]).toMatch(/INNER JOIN \(SELECT .*? ORDER BY .*? LIMIT/i);
    expect(res.json.total).toBe(2);
    expect(res.json.items).toHaveLength(2);
  });

  it('customer history empty page costs EXACTLY 2 (same windowed fetch answers 0 rows)', async () => {
    let res: any;
    const stmts = await window(async () => {
      res = await read(app, `/api/orders/my?page=2&limit=50`, { token: tokens.customer });
    });
    expect(res.status).toBe(200);
    expect(res.json.items).toHaveLength(0);
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/INNER JOIN/i);
    expect(stmts[0]).not.toMatch(/DISTINCT/i);
    expect(stmts[1]).toMatch(/COUNT\(1\)/i);
  });

  // ---- CONTROLS: the gate can see the shapes it claims to gate ----

  it('CONTROL 1 - the old eager repo findOne measures EXACTLY 2 statements on this rig', async () => {
    const stmts = await window(() =>
      ds.getRepository(Order).findOne({ where: { id: orderIds[CODE('a')] } }),
    );
    // Probe + batch pair (session 146 wire truth for bare findOne on the
    // eager entity). If this ever reads 1 the counter is dead and every
    // floor above is vacuous.
    expect(stmts.length).toBe(2);
    expect(isProbe(stmts[0])).toBe(true);
    expect(isBatch(stmts[1])).toBe(true);
  });

  it('CONTROL 2 - the eager-joined count IS visible to the counter and the audited arms are not', async () => {
    const eager = await window(() =>
      ds.getRepository(Order).count({ where: { restaurantId: restId } }),
    );
    expect(eager.length).toBe(1);
    // session 144's resurrection class verbatim: COUNT(DISTINCT) + the
    // order_items LEFT JOIN, invisible to a bare count-of-counts floor but
    // loud under every no-JOIN shape pin above.
    expect(eager[0]).toMatch(/COUNT\(DISTINCT/i);
    expect(eager[0]).toMatch(/LEFT JOIN "order_items"/i);

    const opted = await window(() =>
      ds
        .getRepository(Order)
        .count({ where: { restaurantId: restId }, loadEagerRelations: false } as any),
    );
    expect(opted.length).toBe(1);
    expect(opted[0]).not.toMatch(/JOIN/i);
  });
});
