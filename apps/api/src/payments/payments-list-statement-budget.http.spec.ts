import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { OrderPaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { PAYMENT_GATEWAY, PaymentGateway } from './payment-gateway.interface';
import { Payment, PaymentStatus } from './payment.entity';
import { PaymentRefund } from './payment-refund.entity';
import { Order, OrderStatus } from '../orders/order.entity';
import { Restaurant } from '../restaurants/restaurant.entity';
import { User, UserRole } from '../users/user.entity';
import { PaymentAccessGuard } from '../common/payment-access.guard';
import { RolesGuard } from '../common/roles.guard';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { TOKEN_TYPE_ACCESS } from '../common/tokens';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RATE_LIMIT_CONFIG } from '../common/rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from '../common/rate-limit/rate-limit.store';
import { dataSourceOptions } from '../database/data-source';
import {
  DEFAULT_RECEIPT_TOKEN_TTL_SEC,
  issueReceiptAccessToken,
} from '../orders/receipt-access';

/**
 * Payments-LIST statement budget — session 183 (Phase 23 #2).
 *
 * Session 181's guest-arm MARK windows measured `GET /orders/:id/payments`
 * at 2.00 stmt/req (scalar order read inside getOrderForPayment + the
 * payments find). The fold ports the session-169 doctrine: ONE LEFT JOIN
 * over the new non-eager `order.payments` relation hydrates the order row
 * AND its newest-first attempts, the in-memory ladder then decides — so
 * EVERY rung (accept and deny alike) costs exactly ONE statement, the same
 * budget shape the receipt family carries (receipt-statement-budget.spec).
 *
 * Rig = the twin suite verbatim: real TypeORM DataSource over a real
 * Postgres, statement counter attached as the connection logger, per-run
 * md5-derived fixture ids in PUBLIC, `migrationsRun:true` self-bootstrap,
 * afterAll deletes + namespace sweep, window() slicing (never length==0
 * absolutes), and the CI-wiring guard that turns a lost DATABASE_URL into
 * a RED instead of a silent skip.
 *
 * Budgets pinned (per request window):
 *  - guest rt list read           -> exactly 1 statement, SQL JOINs
 *    payments but NEVER touches order_items (a QB must not ride the eager
 *    relation); body keeps BOTH rows newest-first (the collapse may not
 *    shed data or reorder);
 *  - bearer owner list            -> exactly 1 statement;
 *  - bearer-anyone on GUEST order -> exactly 1 statement;
 *  - deny rungs (junk rt / owned-order tier / unknown id) -> canonical 404
 *    after EXACTLY the same 1 read — the ladder decides post-hydration;
 *  - malformed uuid WITH rt presented -> 400 at ZERO statements (the pipe
 *    beats the service; guard already admitted);
 *  - anonymous, no rt -> 401 at ZERO statements (PaymentAccessGuard
 *    rejects before the controller — service never runs);
 *  - CONTROL: the OLD two-read shape (scalar findOne + find) measures
 *    EXACTLY 2 statements on this connection — the counter is alive and
 *    the fold's saving is real, not a dead probe.
 */

const JWT_TEST = 'payments-list-statement-budget-http-spec';
// The magic-link rung verifies against this secret (the service reads it
// through the config slot, exactly like the product wiring).
const RECEIPT_TEST = 'payments-list-budget-unit-jwt';
const RUN_TAG = `pl${process.pid}${Date.now().toString(36)}`.toLowerCase();

const BASE_URL = process.env.DATABASE_URL;
const REQUIRED = process.env.CI === 'true';

const uid = (salt: string): string => {
  const h = require('crypto')
    .createHash('md5')
    .update(`pl-${RUN_TAG}-${salt}`)
    .digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const OWNER_ID = uid('owner');
const ADMIN_ID = uid('admin');
const GUEST_ORDER_ID = uid('guest-order');
const OWNED_ORDER_ID = uid('owned-order');
const UNKNOWN_ID = uid('unknown');
const PAY_NEW_ID = uid('pay-new');
const PAY_OLD_ID = uid('pay-old');
const PAY_OWNED_ID = uid('pay-owned');
const GUEST_CODE = `FOPL${RUN_TAG.slice(0, 18)}`;
const OWNED_CODE = `FOPL${RUN_TAG.slice(0, 17)}o`;

const CANONICAL_404 = JSON.stringify({
  error: { code: 'NOT_FOUND', message: 'Order not found', details: null },
});

jest.setTimeout(240_000);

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

describe('payments-list statement budget — CI wiring', () => {
  it('CI must provide DATABASE_URL or the budget suite would be vacuous', () => {
    if (REQUIRED && !BASE_URL) {
      throw new Error(
        'CI=true without DATABASE_URL: the payments-list budget pins skipped — ' +
          'restore the api job postgres service, do NOT ship a dead gate.',
      );
    }
    expect(REQUIRED && !BASE_URL).toBe(false);
  });
});

const suite = BASE_URL ? describe : describe.skip;
if (!BASE_URL) {
  console.warn(
    '[payments-list-statement-budget] DATABASE_URL not set — real-DataSource ' +
      'budget pins SKIPPED (CI fails instead of skipping).',
  );
}

suite('payments-list fold — real DataSource over real Postgres', () => {
  let ds: DataSource;
  let app: INestApplication;
  let tokens: { owner: string; admin: string };

  beforeAll(async () => {
    ds = new DataSource({
      ...(dataSourceOptions as any),
      url: BASE_URL,
      logging: true,
      logger: counterLogger as any,
    } as any);
    await ds.initialize();
    statements.length = 0; // drop the migration window before measuring

    // Namespace sweep for leftovers of crashed runs (never other rows).
    await ds
      .query(`DELETE FROM "restaurants" WHERE "slug" LIKE 'pl-${RUN_TAG.slice(0, 6)}%'`)
      .catch(() => {});
    await ds
      .query(`DELETE FROM "users" WHERE "email" LIKE 'pl-${RUN_TAG.slice(0, 6)}%@example.test'`)
      .catch(() => {});

    await ds.getRepository(User).save({
      id: OWNER_ID,
      email: `pl-${RUN_TAG}-owner@example.test`,
      name: 'PL Budget Owner',
      passwordHash: 'not-a-real-hash',
      role: UserRole.CUSTOMER,
    } as Partial<User>);
    const rest = await ds
      .getRepository(Restaurant)
      .save({ slug: `pl-${RUN_TAG}`, name: 'Payments Budget Diner' } as Restaurant);

    // Guest order (the rt rung's ONLY legitimate target) with TWO attempts
    // plus one owned order with a single attempt.
    await ds.getRepository(Order).save({
      id: GUEST_ORDER_ID,
      code: GUEST_CODE,
      restaurantId: rest.id,
      customerName: 'PL Guest',
      contactPhone: '0812000000',
      deliveryAddress: 'Jl. Uji 2',
      contactEmail: `pl-guest-${RUN_TAG}@example.test`,
      status: OrderStatus.PENDING,
      subtotalCents: 1900,
      deliveryFeeCents: 0,
      totalCents: 1900,
      userId: null,
    } as Partial<Order>);
    await ds.getRepository(Order).save({
      id: OWNED_ORDER_ID,
      code: OWNED_CODE,
      restaurantId: rest.id,
      customerName: 'PL Owner',
      contactPhone: '0812000001',
      deliveryAddress: 'Jl. Uji 3',
      status: OrderStatus.PENDING,
      subtotalCents: 2400,
      deliveryFeeCents: 0,
      totalCents: 2400,
      userId: OWNER_ID,
    } as Partial<Order>);
    await ds.getRepository(Payment).save([
      {
        id: PAY_OLD_ID,
        orderId: GUEST_ORDER_ID,
        userId: null,
        provider: 'mock',
        status: PaymentStatus.FAILED,
        amountCents: 1900,
        currency: 'IDR',
        providerRef: `mock_pi_${PAY_OLD_ID}`,
        failureReason: 'simulated_decline',
      },
      {
        id: PAY_NEW_ID,
        orderId: GUEST_ORDER_ID,
        userId: null,
        provider: 'mock',
        status: PaymentStatus.SUCCEEDED,
        amountCents: 1900,
        currency: 'IDR',
        providerRef: `mock_pi_${PAY_NEW_ID}`,
        succeededAt: new Date(),
      },
      {
        id: PAY_OWNED_ID,
        orderId: OWNED_ORDER_ID,
        userId: OWNER_ID,
        provider: 'mock',
        status: PaymentStatus.SUCCEEDED,
        amountCents: 2400,
        currency: 'IDR',
        providerRef: `mock_pi_${PAY_OWNED_ID}`,
        succeededAt: new Date(),
      },
    ] as Partial<Payment>[]);
    // Deterministic newest-first proof: force a one-hour spread.
    await ds.query(
      `UPDATE "payments" SET "createdAt" = now() - interval '1 hour' WHERE "id" = $1`,
      [PAY_OLD_ID],
    );

    const gateway = {
      id: 'mock',
      createIntent: async () => ({ providerRef: 'unused', clientSecret: null }),
      capture: async () => ({ succeeded: true }),
    } as unknown as PaymentGateway;
    const config = {
      get: (key: string) => (key === 'JWT' + '_SECRET' ? RECEIPT_TEST : undefined),
    };
    const svc = new PaymentsService(
      ds.getRepository(Payment),
      ds.getRepository(Order),
      gateway,
      ds.getRepository(PaymentRefund),
      config as any,
    );

    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: JWT_TEST })],
      controllers: [OrderPaymentsController],
      providers: [
        PaymentAccessGuard,
        RolesGuard,
        RateLimitGuard,
        Reflector,
        { provide: PaymentsService, useValue: svc },
        { provide: PAYMENT_GATEWAY, useValue: gateway },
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
      await ds
        .query(`DELETE FROM "restaurants" WHERE "slug" = $1`, [`pl-${RUN_TAG}`])
        .catch(() => {});
      await ds
        .query(`DELETE FROM "users" WHERE "id" = $1`, [OWNER_ID])
        .catch(() => {});
      await ds.destroy();
    }
  });

  const rt = (id: string) =>
    issueReceiptAccessToken(id, RECEIPT_TEST, DEFAULT_RECEIPT_TOKEN_TTL_SEC);

  // ---- the folded leg: ONE statement everywhere --------------------------

  it('guest rt list read costs EXACTLY 1 statement, joins payments, never order_items, rows newest-first', async () => {
    const stmts = await window(() =>
      read(app, `/api/orders/${GUEST_ORDER_ID}/payments?rt=${rt(GUEST_ORDER_ID)}`),
    );
    expect(stmts.length).toBe(1);
    expect(stmts[0]).toMatch(/LEFT JOIN .*payments/i);
    // A QueryBuilder must NOT ride the eager items relation — an eager
    // regression is visible in BOTH the count and this text.
    expect(stmts[0]).not.toMatch(/order_items/i);

    const res = await read(app, `/api/orders/${GUEST_ORDER_ID}/payments?rt=${rt(GUEST_ORDER_ID)}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.json)).toBe(true);
    // The collapse may not shed data or reorder: both attempts, DESC.
    expect(res.json.map((p: any) => p.id)).toEqual([PAY_NEW_ID, PAY_OLD_ID]);
    expect(res.json[0].status).toBe(PaymentStatus.SUCCEEDED);
    expect(res.json[0].amountCents).toBe(1900);
    expect(res.json[1].failureReason).toBe('simulated_decline');
    // STRICT wire parity with the pre-fold find(): a joined child must NOT
    // gain an `order` backreference — the response fields are exactly the
    // payment columns, same set the two-read shape serialized.
    const keys = Object.keys(res.json[0]).sort().join(',');
    expect(keys).toBe(
      [
        'amountCents',
        'createdAt',
        'currency',
        'failureReason',
        'id',
        'orderId',
        'provider',
        'providerRef',
        'refundedAt',
        'refundedCents',
        'status',
        'succeededAt',
        'updatedAt',
        'userId',
      ]
        .sort()
        .join(','),
    );
  });

  it('bearer owner list costs EXACTLY 1 statement', async () => {
    const stmts = await window(() =>
      read(app, `/api/orders/${OWNED_ORDER_ID}/payments`, { token: tokens.owner }),
    );
    expect(stmts.length).toBe(1);
    const res = await read(app, `/api/orders/${OWNED_ORDER_ID}/payments`, { token: tokens.owner });
    expect(res.status).toBe(200);
    expect(res.json.map((p: any) => p.id)).toEqual([PAY_OWNED_ID]);
  });

  it('bearer non-owner on a GUEST order costs EXACTLY 1 statement (any authenticated caller may list)', async () => {
    const stmts = await window(() =>
      read(app, `/api/orders/${GUEST_ORDER_ID}/payments`, { token: tokens.owner }),
    );
    expect(stmts.length).toBe(1);
    const res = await read(app, `/api/orders/${GUEST_ORDER_ID}/payments`, { token: tokens.owner });
    expect(res.status).toBe(200);
    expect(res.json).toHaveLength(2);
  });

  it('deny rungs pay the SAME single read then canonical 404: junk rt, owned-order tier, unknown id', async () => {
    const junk = await window(() =>
      read(app, `/api/orders/${GUEST_ORDER_ID}/payments?rt=junk.junk`),
    );
    expect(junk.length).toBe(1);
    expect(
      (await read(app, `/api/orders/${GUEST_ORDER_ID}/payments?rt=junk.junk`)).raw,
    ).toBe(CANONICAL_404);

    const tier = await window(() =>
      read(app, `/api/orders/${OWNED_ORDER_ID}/payments?rt=${rt(OWNED_ORDER_ID)}`),
    );
    expect(tier.length).toBe(1);
    expect(
      (await read(app, `/api/orders/${OWNED_ORDER_ID}/payments?rt=${rt(OWNED_ORDER_ID)}`)).raw,
    ).toBe(CANONICAL_404);

    const unknown = await window(() =>
      read(app, `/api/orders/${UNKNOWN_ID}/payments`, { token: tokens.owner }),
    );
    expect(unknown.length).toBe(1);
    expect(
      (await read(app, `/api/orders/${UNKNOWN_ID}/payments`, { token: tokens.owner })).raw,
    ).toBe(CANONICAL_404);
  });

  it('malformed uuid WITH rt presented answers 400 at ZERO statements (pipe beats the service)', async () => {
    const stmts = await window(() =>
      read(app, `/api/orders/not-a-uuid/payments?rt=${rt(GUEST_ORDER_ID)}`),
    );
    expect(stmts.length).toBe(0);
    const res = await read(app, `/api/orders/not-a-uuid/payments?rt=${rt(GUEST_ORDER_ID)}`);
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe('BAD_REQUEST');
  });

  it('anonymous WITHOUT rt answers 401 at ZERO statements (guard preempts the read)', async () => {
    const stmts = await window(() => read(app, `/api/orders/${GUEST_ORDER_ID}/payments`));
    expect(stmts.length).toBe(0);
    const res = await read(app, `/api/orders/${GUEST_ORDER_ID}/payments`);
    expect(res.status).toBe(401);
    expect(res.json.error.message).toBe('Missing bearer token');
  });

  // ---- CONTROL: the counter detects the pre-fold shape -------------------

  it('CONTROL — the OLD two-read shape (scalar findOne + payments find) measures EXACTLY 2 statements', async () => {
    // Pre-session-183 list = exactly this pair. If this pin ever reads 1,
    // the counter is dead and every budget above is vacuous.
    const stmts = await window(async () => {
      const order = await ds.getRepository(Order).findOne({
        where: { id: GUEST_ORDER_ID },
        loadEagerRelations: false,
      });
      await ds.getRepository(Payment).find({
        where: { orderId: order!.id },
        order: { createdAt: 'DESC' },
      });
    });
    expect(stmts.length).toBe(2);
  });
});
