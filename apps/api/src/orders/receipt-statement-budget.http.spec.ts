import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderEventsService } from './order-events.service';
import { Order, OrderStatus } from './order.entity';
import { Restaurant } from '../restaurants/restaurant.entity';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { UserRole, User } from '../users/user.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/optional-jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_CONFIG } from '../common/rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from '../common/rate-limit/rate-limit.store';
import { dataSourceOptions } from '../database/data-source';

/**
 * Receipt-family statement budget — MECHANICAL pin (Phase 21 #2).
 *
 * Sessions 169/170 collapsed the receipt reads to ONE SQL statement each
 * (`loadReceiptRow` QB single-join for `GET /orders/:id`, the
 * `loadEagerRelations:false` opt-out for `GET /orders/:id/next-statuses`)
 * but the proof was a manual live OLD-vs-NEW query-logger A/B on a scratch
 * DB — nothing in `npm test` fails if someone flips a read back to the
 * eager repo pair. This suite closes that gap with the REAL TypeORM
 * DataSource over a REAL Postgres: a statement counter attached as the
 * connection's logger slices every wire statement per request, and every
 * budget is asserted with EXACT counts.
 *
 * Rig: the connection target's PUBLIC schema (the committed migration chain
 * hardcodes "public". qualifiers, so schema-level isolation is impossible;
 * and the host role has no CREATEDB). `migrationsRun: true` makes the rig
 * self-bootstrap, while the host dev database is already fully migrated
 * (no-op). SESSION-214 (Phase 29 #1): the CI api job now pre-runs the chain
 * with a single `npm run migration:run` step BEFORE this suite starts — the
 * open service DB used to let the first-wave DataSources of parallel workers
 * race the same CREATE TYPE migrations (pg_type_typname_nsp_index duplicate-
 * key thrown inside this beforeAll — the named root cause of the historical
 * reds on byte-identical code). Fixtures carry a
 * per-run unique slug/code tag and are deleted in afterAll — the shared
 * schema only ever sees rows this suite owns and removes.
 *
 * Honesty gates (session-75 "dead gate" doctrine):
 *  - `DATABASE_URL` unset  -> suite skips (developer box without a DB) BUT
 *    the always-on test below fails any CI run that forgets to provide it,
 *    so the pin is never vacuously green where it matters;
 *  - `DATABASE_URL` set but unreachable / migration fails -> RED here, an
 *    incident is never a skip;
 *  - the CONTROL test measures the OLD eager shape (repo `findOne` with
 *    `relations`) on the same real connection and pins it at EXACTLY 2
 *    statements — proving the counter sees driver traffic and would catch
 *    the regression class, not merely echo zero.
 *
 * Budgets pinned (per request window):
 *  - GET /orders/:id  proof-ok / owner-bearer / wrong-proof-404 / unknown-404
 *    -> exactly 1 statement (the joined SELECT; the denial rungs pay the
 *    same read — the ladder authorizes AFTER hydrating), body keeps 2 items
 *    + restaurant (the collapse must not shed data);
 *  - malformed uuid -> 400 BEFORE any read: 0 statements;
 *  - GET /orders/:id/next-statuses -> exactly 1 statement and that
 *    statement must NOT mention order_items (the opt-out shape; an eager
 *    regression is visible both in the count and the SQL text);
 *  - next-statuses unknown -> 404 at 1 statement; malformed -> 400 at 0.
 */

const JWT_TEST = 'receipt-statement-budget-http-spec';
const RUN_TAG = `qb${process.pid}${Date.now().toString(36)}`.toLowerCase();

const BASE_URL = process.env.DATABASE_URL;
const REQUIRED = process.env.CI === 'true';

const PROOF = 'qb.proof+tag@example.test';
// Per-run derived uuids (md5-of-tag dialect) — two concurrent runs against
// one shared schema can never PK-collide on the fixture rows.
const uid = (salt: string): string => {
  const h = require('crypto')
    .createHash('md5')
    .update(`qb-${RUN_TAG}-${salt}`)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const OWNER_ID = uid('owner');
const ADMIN_ID = uid('admin');
const UNKNOWN_ID = '6a6a6a6a-6a6a-4a6a-8a6a-6a6a6a6a6a6a';
const ORDER_CODE = `FO-${RUN_TAG}`.slice(0, 24);

const CANONICAL_404 = JSON.stringify({
  error: { code: 'NOT_FOUND', message: 'Order not found', details: null },
});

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

// Always-on, DB-free: kills the vacuous-skip path on CI. GitHub Actions
// sets CI=true on every runner; an api job that lost its postgres service
// or the DATABASE_URL export must go RED, not silently skip the budgets.
describe('receipt statement budget — CI wiring', () => {
  it('CI must provide DATABASE_URL or the budget suite would be vacuous', () => {
    if (REQUIRED && !BASE_URL) {
      throw new Error(
        'CI=true without DATABASE_URL: the statement-budget pins skipped — ' +
          'restore the api job postgres service, do NOT ship a dead gate.',
      );
    }
    expect(REQUIRED && !BASE_URL).toBe(false);
  });
});

const suite = BASE_URL ? describe : describe.skip;
if (!BASE_URL) {
  // Loud but honest: local runs without a DB skip; the CI-wiring test above
  // guarantees CI can never take this path.
  console.warn(
    '[receipt-statement-budget] DATABASE_URL not set — real-DataSource ' +
      'budget pins SKIPPED (CI fails instead of skipping).',
  );
}

suite('receipt statement budget — real DataSource over real Postgres', () => {
  let ds: DataSource; // the measured connection (real chain, public schema)
  let app: INestApplication;
  let svc: OrdersService;
  let tokens: { owner: string; admin: string };
  let restId: string;

  beforeAll(async () => {
    ds = new DataSource({
      ...(dataSourceOptions as any),
      url: BASE_URL,
      // The committed chain owns the public schema and is idempotent
      // (already-applied migrations are skipped), so no extra bootstrap
      // connection or schema is needed. Migrations DO get counted into the
      // log — hence window() slicing, not length equality on the array.
      logging: true,
      logger: counterLogger as any,
    } as any);
    await ds.initialize();
    statements.length = 0; // drop the migration window before measuring

    // Sweep leftovers of THIS suite's namespace from previously crashed
    // runs (per-run tags make collisions impossible anyway; this keeps the
    // shared dev schema tidy). Never touches any other row.
    await ds.query(`DELETE FROM "restaurants" WHERE "slug" LIKE 'qb-qb%'`).catch(() => {});
    await ds.query(`DELETE FROM "users" WHERE "email" LIKE 'qb-owner-qb%@example.test'`).catch(() => {});

    // Fixtures: user + restaurant + one pending order with two frozen rows.
    // (orders.userId carries an FK — the owner-bearer rung needs a REAL
    // user row, not a bare uuid; session-132's fixture trap, same class.)
    await ds.getRepository(User).save({
      id: OWNER_ID,
      email: `qb-owner-${RUN_TAG}@example.test`,
      name: 'Q Budget Owner',
      passwordHash: 'not-a-real-hash',
      role: UserRole.CUSTOMER,
    } as Partial<User>);
    const rest = await ds
      .getRepository(Restaurant)
      .save({ slug: `qb-${RUN_TAG}`, name: 'Budget Diner' } as Restaurant);
    restId = rest.id;
    await ds.getRepository(Order).save({
      code: ORDER_CODE,
      restaurantId: rest.id,
      customerName: 'Q Budget',
      contactPhone: '0812000000',
      deliveryAddress: 'Jl. Uji 1',
      contactEmail: PROOF,
      status: OrderStatus.PENDING,
      subtotalCents: 3500,
      deliveryFeeCents: 300,
      totalCents: 3800,
      items: [
        { name: 'Nasi Goreng', quantity: 2, unitPriceCents: 1500 },
        { name: 'Es Teh', quantity: 1, unitPriceCents: 500 },
      ],
    } as Partial<Order>);

    svc = new OrdersService(
      ds.getRepository(Order),
      {} as any,
      {} as any,
      new OrderEventsService(),
      {} as any,
      {} as any,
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

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    registerGlobalPipes(app);
    app.useGlobalFilters(new ErrorFormatFilter());
    await app.listen(0);

    const jwt = app.get(JwtService);
    tokens = {
      owner: await jwt.signAsync({ sub: OWNER_ID, role: UserRole.CUSTOMER, typ: TOKEN_TYPE_ACCESS }),
      admin: await jwt.signAsync({ sub: ADMIN_ID, role: UserRole.ADMIN, typ: TOKEN_TYPE_ACCESS }),
    };
  });

  afterAll(async () => {
    await app?.close();
    if (ds?.isInitialized) {
      // Delete the tagged rows (the restaurant cascade takes order + items).
      if (restId) {
        await ds.query(`DELETE FROM "restaurants" WHERE "slug" = $1`, [`qb-${RUN_TAG}`]).catch(() => {});
      }
      await ds.query(`DELETE FROM "users" WHERE "id" = $1`, [OWNER_ID]).catch(() => {});
      await ds.destroy();
    }
  });

  const orderId = async (): Promise<string> => {
    const row = await ds.query(`SELECT id FROM "orders" WHERE "code" = $1`, [ORDER_CODE]);
    return row[0].id as string;
  };

  // ---- GET /orders/:id — the session-169 QB single-join budget ----

  it('receipt proof-ok read costs EXACTLY 1 statement and still embeds items + restaurant', async () => {
    const id = await orderId();
    const stmts = await window(() =>
      read(app, `/api/orders/${id}?contactEmail=${encodeURIComponent(PROOF)}`),
    );
    expect(stmts.length).toBe(1);
    const [sql] = stmts;
    // The collapse is a JOIN, not a data loss: both relations must ride.
    expect(sql).toMatch(/LEFT JOIN .*order_items/i);
    expect(sql).toMatch(/LEFT JOIN .*restaurants/i);
    const res = await read(app, `/api/orders/${id}?contactEmail=${encodeURIComponent(PROOF)}`);
    expect(res.status).toBe(200);
    expect(res.json.code).toBe(ORDER_CODE);
    expect(res.json.items).toHaveLength(2);
    expect(res.json.restaurant.slug).toBe(`qb-${RUN_TAG}`);
  });

  it('owner bearer read costs EXACTLY 1 statement', async () => {
    const id = await orderId();
    const stmts = await window(() => read(app, `/api/orders/${id}`, { token: tokens.owner }));
    expect(stmts.length).toBe(1);
  });

  it('ADMIN bearer read costs EXACTLY 1 statement', async () => {
    const id = await orderId();
    const stmts = await window(() => read(app, `/api/orders/${id}`, { token: tokens.admin }));
    expect(stmts.length).toBe(1);
  });

  it('denial rungs pay the SAME single read then 404 — wrong proof and unknown id', async () => {
    const id = await orderId();
    const wrong = await window(() =>
      read(app, `/api/orders/${id}?contactEmail=wrong@example.test`),
    );
    expect(wrong.length).toBe(1);
    expect(
      (await read(app, `/api/orders/${id}?contactEmail=wrong@example.test`)).raw,
    ).toBe(CANONICAL_404);

    const unknown = await window(() => read(app, `/api/orders/${UNKNOWN_ID}`));
    expect(unknown.length).toBe(1);
    expect((await read(app, `/api/orders/${UNKNOWN_ID}`)).raw).toBe(CANONICAL_404);
  });

  it('malformed uuid answers 400 with ZERO statements (pipe rejects before any read)', async () => {
    const stmts = await window(() => read(app, `/api/orders/not-a-uuid`));
    expect(stmts.length).toBe(0);
    const res = await read(app, `/api/orders/not-a-uuid`);
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('BAD_REQUEST');
  });

  // ---- GET /orders/:id/next-statuses — the session-170 opt-out budget ----

  it('next-statuses costs EXACTLY 1 statement that does NOT touch order_items', async () => {
    const id = await orderId();
    const stmts = await window(() => read(app, `/api/orders/${id}/next-statuses`));
    expect(stmts.length).toBe(1);
    // An eager-regression would be visible BOTH ways: the pair count and
    // this plain-SELECT text (opt-out findOne emits no relation join).
    expect(stmts[0]).not.toMatch(/order_items/i);
    const res = await read(app, `/api/orders/${id}/next-statuses`);
    expect(res.status).toBe(200);
    expect(res.json.next).toEqual([OrderStatus.CONFIRMED, OrderStatus.CANCELLED]);
  });

  it('next-statuses unknown id answers 404 after exactly 1 statement', async () => {
    const stmts = await window(() => read(app, `/api/orders/${UNKNOWN_ID}/next-statuses`));
    expect(stmts.length).toBe(1);
    expect((await read(app, `/api/orders/${UNKNOWN_ID}/next-statuses`)).raw).toBe(CANONICAL_404);
  });

  it('next-statuses malformed uuid answers 400 with ZERO statements', async () => {
    const stmts = await window(() => read(app, `/api/orders/junk/next-statuses`));
    expect(stmts.length).toBe(0);
    expect((await read(app, `/api/orders/junk/next-statuses`)).status).toBe(400);
  });

  // ---- CONTROL: the counter detects the regression shape itself ----

  it('CONTROL — the old eager repo read measures EXACTLY 2 statements on this rig', async () => {
    // `findOne` with explicit relations is the pre-session-169 shape (the
    // DISTINCT-ids probe + IN-batch pair). If this pin ever reads 1, the
    // counter is dead and every budget above is vacuous; if the receipt
    // read regressed to THIS shape, its exact-1 pin goes red first.
    const id = await orderId();
    const stmts = await window(() => svc.findOne(id));
    expect(stmts.length).toBe(2);
  });
});
