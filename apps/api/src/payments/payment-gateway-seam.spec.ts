import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { HttpException, Logger } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  assertUniqueAdapterIds,
  paymentGatewayProviders,
  selectPaymentGateway,
  GATEWAY_ADAPTER_CLASSES,
} from './payments.module';
import { MockPaymentGateway } from './mock-payment-gateway';
import {
  CaptureInput,
  CaptureResult,
  CreatedIntent,
  CreateIntentInput,
  PAYMENT_GATEWAY,
  PAYMENT_GATEWAY_ADAPTERS,
  PaymentGateway,
  PaymentRefundGateway,
  RefundInput,
  RefundResult,
  supportsRefunds,
} from './payment-gateway.interface';
import { PaymentsService, PaymentActor } from './payments.service';
import { Payment, PaymentStatus } from './payment.entity';
import { PaymentRefund } from './payment-refund.entity';
import { Order, OrderStatus } from '../orders/order.entity';
import { UserRole } from '../users/user.entity';

/**
 * THE SEAM (Phase 24 #6): payment behavior lives behind ONE `PaymentGateway`
 * interface, selected by config from a REGISTRY. This spec is the executable
 * proof of that claim: a SECOND adapter (`StripeyTestGateway`) lands with
 * ZERO edits to the service, the controllers, the entities or the real
 * module — it is simply added to the registry array `paymentGatewayProviders`
 * consumes, and the same provider graph + the same `PaymentsService` class
 * then run the ENTIRE money ladder on it. When Stripe/Xendit ship they are
 * exactly this class of change; anything this spec has to touch to pass is
 * a seam leak, not a test detail.
 *
 * It also pins the two wire-stable halves the roadmap names as the
 * behavior-preserving contract: the response envelope (pay() -> {payment,
 * clientSecret}) and the payment rows (provider snapshot, refs, state
 * machine) are shaped by the SERVICE + the interface return types only —
 * never by an adapter's identity leaking into the module.
 */

const ORDER_ID = '9e9e9e9e-9e9e-4e9e-9e9e-9e9e9e9e9e9e';
const OWNER = '70707070-7070-4707-8707-707070707070';
const ADMIN = '80808080-8080-4808-8808-808080808080';

const owner: PaymentActor = { sub: OWNER, role: UserRole.CUSTOMER };
const admin: PaymentActor = { sub: ADMIN, role: UserRole.ADMIN, email: 'admin@test' };

/** Mimic an exception like the service spec's helper (status + envelope code). */
async function expectAppError(promise: Promise<unknown>, status: number, code?: string) {
  const err = await promise.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(HttpException);
  expect((err as HttpException).getStatus()).toBe(status);
  if (code) expect((err as HttpException).getResponse() as any).toMatchObject({ code });
}

// ---------------------------------------------------------------------------
// The second adapter — deliberately NOTHING else in src/ knows it exists.
// Same shape a Stripe/Xendit adapter would implement: interface verbs, the
// money-refusal contract, and (optionally) the refund add-on.
// ---------------------------------------------------------------------------

class StripeyTestGateway implements PaymentGateway, PaymentRefundGateway {
  readonly id = 'stripey';
  /** Call counter: proves the SERVICE drives the adapter, no hidden paths. */
  readonly calls: string[] = [];

  async createIntent(input: CreateIntentInput): Promise<CreatedIntent> {
    this.calls.push('createIntent');
    assertCents(input.amountCents);
    return {
      providerRef: `stripey_pi_${input.paymentId}`,
      clientSecret: `stripey_secret_${input.paymentId}`,
    };
  }

  async capture(input: CaptureInput): Promise<CaptureResult> {
    this.calls.push('capture');
    assertCents(input.amountCents);
    return { succeeded: true };
  }

  async refundIntent(input: RefundInput): Promise<RefundResult> {
    this.calls.push('refundIntent');
    assertCents(input.amountCents);
    return {
      succeeded: true,
      providerRefundRef: `stripey_re_${input.paymentId}_${input.remainingCents}_${input.amountCents}`,
    };
  }
}

/** An adapter WITHOUT the refund add-on (the capability-probe arm). */
class NarrowTestGateway implements PaymentGateway {
  readonly id = 'narrow';
  async createIntent(input: CreateIntentInput): Promise<CreatedIntent> {
    assertCents(input.amountCents);
    return { providerRef: `narrow_pi_${input.paymentId}` }; // no clientSecret
  }
  async capture(): Promise<CaptureResult> {
    return { succeeded: false, reason: 'narrow_declined' };
  }
}

/** Deliberately collides with `StripeyTestGateway` on the id (Phase 25 #2
 * boot-guard legs): the registry must REFUSE this pair at boot instead of
 * letting first-wins selection silently shadow one adapter. */
class StripeyCloneGateway implements PaymentGateway {
  readonly id = 'stripey';
  async createIntent(): Promise<CreatedIntent> {
    throw new Error('must never serve: collision kills the boot');
  }
  async capture(): Promise<CaptureResult> {
    throw new Error('must never serve: collision kills the boot');
  }
}

function assertCents(amountCents: number): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new TypeError(`adapter refuses non-integer/non-positive cents: ${amountCents}`);
  }
}

// ---------------------------------------------------------------------------
// DI boot helpers — the REAL wiring function, parametrized registries only.
// ---------------------------------------------------------------------------

async function resolveGateway(
  adapters: PaymentGatewayClassArg[],
  provider: string | undefined,
): Promise<PaymentGateway> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      ...paymentGatewayProviders(adapters),
      {
        provide: ConfigService,
        useValue: { get: (key: string) => (key === 'PAYMENT_PROVIDER' ? provider : undefined) },
      },
    ],
  }).compile();
  return moduleRef.get<PaymentGateway>(PAYMENT_GATEWAY);
}

type PaymentGatewayClassArg = new () => PaymentGateway;

describe('PAYMENT_GATEWAY registry (seam wiring)', () => {
  it('the shipped registry is exactly the mock today (single registration point)', () => {
    expect(GATEWAY_ADAPTER_CLASSES).toEqual([MockPaymentGateway]);
  });

  it('assembles PAYMENT_GATEWAY_ADAPTERS with one instance per registered class', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        ...paymentGatewayProviders([MockPaymentGateway, StripeyTestGateway]),
        { provide: ConfigService, useValue: { get: () => undefined } },
      ],
    }).compile();
    const all = moduleRef.get<PaymentGateway[]>(PAYMENT_GATEWAY_ADAPTERS);
    expect(all.map((g) => g.id)).toEqual(['mock', 'stripey']);
    // Registry instances are the SAME singletons the selection hands out.
    expect(moduleRef.get(PAYMENT_GATEWAY)).toBe(all[0]); // default -> mock
  });

  it('default (unset/blank) selects the mock', async () => {
    const adapters: PaymentGatewayClassArg[] = [MockPaymentGateway, StripeyTestGateway];
    expect((await resolveGateway(adapters, undefined)).id).toBe('mock');
    expect((await resolveGateway(adapters, '  ')).id).toBe('mock');
  });

  it('CONFIG selects the second adapter — no code path names it', async () => {
    const gw = await resolveGateway([MockPaymentGateway, StripeyTestGateway], 'STRIPEY ');
    expect(gw).toBeInstanceOf(StripeyTestGateway);
    expect(gw.id).toBe('stripey');
  });

  it('unknown PAYMENT_PROVIDER fails the boot (compile), not the first charge', async () => {
    await expect(
      resolveGateway([MockPaymentGateway, StripeyTestGateway], 'paypal'),
    ).rejects.toThrow(/Unknown PAYMENT_PROVIDER "paypal"/);
  });

  it('selectPaymentGateway keeps its pre-Phase-24 contract untouched', () => {
    const mock: PaymentGateway = { id: 'mock', createIntent: async () => ({ providerRef: 'x' }), capture: async () => ({ succeeded: true }) };
    const other: PaymentGateway = { id: 'other', createIntent: async () => ({ providerRef: 'y' }), capture: async () => ({ succeeded: true }) };
    expect(selectPaymentGateway(undefined, [mock, other])).toBe(mock);
    expect(selectPaymentGateway(' other ', [mock, other])).toBe(other);
    expect(() => selectPaymentGateway('nope', [mock, other])).toThrow(/implemented adapters: mock, other/);
  });
});

// ---------------------------------------------------------------------------
// Phase 25 #2 boot guards: duplicate adapter ids fail the boot (naming both
// classes) instead of first-wins SHADOWING, and every clean boot answers ONE
// greppable structured line with the selected provider id.
// ---------------------------------------------------------------------------

/** Field-object of the seam boot line, or undefined for other log calls. */
function gatewayBootLines(spy: jest.SpyInstance): Record<string, any>[] {
  return spy.mock.calls
    .map(([, fields]) => fields as Record<string, any> | undefined)
    .filter((f) => f?.event === 'payment_gateway_selected');
}

describe('seam boot guards (collision fail-fast + selected-provider line)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('duplicate ids fail the real DI boot naming BOTH classes — even when selection wanted a unique id', async () => {
    const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    // PAYMENT_PROVIDER unset would "safely" select mock: the collision must
    // still kill the boot (assembly invariant, independent of config).
    const err = await resolveGateway(
      [MockPaymentGateway, StripeyTestGateway, StripeyCloneGateway],
      undefined,
    ).then(
      () => null,
      (e) => e,
    );
    expect(err).toBeInstanceOf(Error);
    const message: string = String((err as Error).message);
    expect(message).toContain('Duplicate PAYMENT_GATEWAY adapter id "stripey"');
    expect(message).toContain('StripeyTestGateway collides with StripeyCloneGateway');
    expect(message).toContain('adapter ids must be unique');
    // The unknown-provider message can never be masked by this shape either:
    expect(message).not.toContain('Unknown PAYMENT_PROVIDER');
    // A failed boot logs NO selected-provider line (nothing was selected).
    expect(gatewayBootLines(spy)).toHaveLength(0);
  });

  it('selectPaymentGateway (direct callers) refuses a colliding list BEFORE first-wins finds', () => {
    const first = new StripeyTestGateway();
    const second = new StripeyCloneGateway();
    // Would previously return `first` silently — now it throws, naming both.
    expect(() => selectPaymentGateway('stripey', [first, second])).toThrow(
      /Duplicate PAYMENT_GATEWAY adapter id "stripey".*StripeyTestGateway collides with StripeyCloneGateway/s,
    );
    expect(() => assertUniqueAdapterIds([first, second])).toThrow(/collides with/);
    expect(() => assertUniqueAdapterIds([first])).not.toThrow();
    expect(() => assertUniqueAdapterIds([])).not.toThrow();
  });

  it('the unknown-provider fail-fast message shape is UNCHANGED on a clean registry', async () => {
    const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const err = await resolveGateway([MockPaymentGateway, StripeyTestGateway], 'paypal').then(
      () => null,
      (e) => e,
    );
    const message: string = String((err as Error).message);
    expect(message).toContain('Unknown PAYMENT_PROVIDER "paypal"');
    expect(message).toContain('implemented adapters: mock, stripey');
    expect(message).not.toContain('Duplicate');
  });

  it('a clean boot logs EXACTLY ONE structured line naming the selected provider', async () => {
    const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const gw = await resolveGateway([MockPaymentGateway, StripeyTestGateway], 'STRIPEY ');
    expect(gw.id).toBe('stripey');
    const lines = gatewayBootLines(spy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      event: 'payment_gateway_selected',
      provider: 'stripey',
      adapters: ['mock', 'stripey'],
    });
  });

  it('the shipped registry boot answers provider mock on the line too (config-free default)', async () => {
    const spy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const gw = await resolveGateway(GATEWAY_ADAPTER_CLASSES, undefined);
    expect(gw.id).toBe('mock');
    const lines = gatewayBootLines(spy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ provider: 'mock', adapters: ['mock'] });
  });
});

// ---------------------------------------------------------------------------
// The full money ladder, driven through the SAME PaymentsService class, on
// the second adapter. Fake repos mirror the real shapes (the service spec
// uses the same idiom); the point is that NOTHING below needed service or
// controller edits when the adapter changed.
// ---------------------------------------------------------------------------

function makeFixture(gateway: PaymentGateway) {
  const orderRow = {
    id: ORDER_ID,
    code: 'FO-SEAM',
    userId: OWNER,
    restaurantId: 'd0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0',
    status: OrderStatus.PENDING,
    totalCents: 4200,
  } as Order;

  // Uuid-shaped minted ids: the service isUuid-guards capture/refund params.
  let seq = 0;
  const mintId = () =>
    `f0f0f0f0-f0f0-4f0f-8f0f-${String(++seq).padStart(12, '0')}`;

  const rows: Payment[] = [];
  const paymentsRepo = {
    create: (x: any) => ({
      // Emulate the entity/DB defaults the real insert would fill.
      failureReason: null,
      succeededAt: null,
      refundedCents: 0,
      refundedAt: null,
      ...x,
    }),
    save: async (x: any) => {
      // Emulate persistence: a mint gets an id; a re-save of a READ COPY
      // (fake findOne returns copies, like the real ORM hydration) merges
      // back onto the tracked row instead of forking identity.
      const row = x.id ? x : { ...x, id: mintId() };
      const existing = rows.find((r) => r.id === row.id);
      if (existing) Object.assign(existing, row);
      else rows.push(row);
      return row;
    },
    find: async (q: any) => rows.filter((r) => r.orderId === q?.where?.orderId),
    findOne: async (q: any) => {
      const hit = rows.find((r) => r.id === q?.where?.id);
      return hit ? { ...hit } : null;
    },
    update: async (criteria: any, partial: any) => {
      const hit = rows.find(
        (r) => r.id === criteria.id && r.refundedCents === criteria.refundedCents,
      );
      if (!hit) return { affected: 0 };
      Object.assign(hit, partial);
      return { affected: 1 };
    },
    manager: {
      transaction: async (cb: any) =>
        cb({
          getRepository: (entity: any) =>
            entity === PaymentRefund ? refundsRepo : paymentsRepo,
        }),
    },
  } as unknown as Repository<Payment>;

  const refundRows: PaymentRefund[] = [];
  const refundsRepo = {
    insert: async (x: any) => {
      refundRows.push({ ...x });
      return { identifiers: [{ id: `audit-${refundRows.length}` }] };
    },
    find: async (q: any) =>
      refundRows
        .filter((r) => r.paymentId === q?.where?.paymentId)
        .map((r) => ({ ...r })),
  } as unknown as Repository<PaymentRefund>;

  const ordersRepo = {
    findOne: async (q: any) =>
      q?.where?.id === orderRow.id ? ({ ...orderRow } as Order) : null,
  } as unknown as Repository<Order>;

  const service = new PaymentsService(
    paymentsRepo,
    ordersRepo,
    gateway,
    refundsRepo,
  );
  return { service, rows, refundRows, orderRow };
}

describe('the money ladder on a SECOND adapter (interface-only contract)', () => {
  it('pay -> capture -> refund runs entirely through the Stripey adapter', async () => {
    const gw = new StripeyTestGateway();
    const { service, rows, refundRows } = makeFixture(gw);

    // intent
    const { payment, clientSecret } = await service.pay(ORDER_ID, owner);
    expect(payment.provider).toBe('stripey'); // adapter id snapshots onto the row
    expect(payment.providerRef).toBe(`stripey_pi_${payment.id}`);
    expect(clientSecret).toBe(`stripey_secret_${payment.id}`);
    expect(payment.status).toBe(PaymentStatus.PENDING);
    expect(payment.amountCents).toBe(4200); // server snapshot, adapter never chooses amounts

    // replay: the same pending row, no second intent
    const replay = await service.pay(ORDER_ID, owner);
    expect(replay.payment.id).toBe(payment.id);
    expect(replay.clientSecret).toBeNull();
    expect(gw.calls.filter((c) => c === 'createIntent')).toHaveLength(1);

    // capture settles
    const captured = await service.capture(payment.id, owner);
    expect(captured.status).toBe(PaymentStatus.SUCCEEDED);
    expect(captured.succeededAt).toBeInstanceOf(Date);
    expect(rows[0].provider).toBe('stripey');

    // already-paid replay guard is provider-agnostic
    await expectAppError(service.pay(ORDER_ID, owner), 409, 'ORDER_ALREADY_PAID');

    // partial refund through the add-on interface
    const partial = await service.refund(payment.id, admin, 1500);
    expect(partial.status).toBe(PaymentStatus.SUCCEEDED); // partial keeps succeeded
    expect(partial.refundedCents).toBe(1500);
    expect(refundRows[0].provider).toBe('stripey');
    expect(refundRows[0].providerRefundRef).toBe(`stripey_re_${payment.id}_4200_1500`);

    // full remainder flips terminal
    const rest = await service.refund(payment.id, admin);
    expect(rest.status).toBe(PaymentStatus.REFUNDED);
    expect(rest.refundedCents).toBe(4200);
    expect(refundRows[1].providerRefundRef).toBe(`stripey_re_${payment.id}_2700_2700`);

    // the ladder only ever spoke the interface verbs
    expect(gw.calls).toEqual(['createIntent', 'capture', 'refundIntent', 'refundIntent']);
  });

  it('a no-refund adapter answers the honest 501 — capability probe, not instanceof', async () => {
    const { service } = makeFixture(new NarrowTestGateway());
    const { payment } = await service.pay(ORDER_ID, owner);
    // The narrow adapter DECLINES capture (its own CaptureResult) — the row
    // went FAILED and the state table answers 409 before any probe.
    const failed = await service.capture(payment.id, owner);
    expect(failed.status).toBe(PaymentStatus.FAILED);
    expect(failed.failureReason).toBe('narrow_declined');
    await expectAppError(service.refund(payment.id, admin), 409, 'PAYMENT_ALREADY_FAILED');

    // To reach the PROBE arm we need a SUCCEEDED row on a no-refund adapter:
    // a second intent, captured by swapping the gateway the service holds —
    // exactly the seam claim: the service never inspects the adapter's type.
    const { service: svc2 } = makeFixture({
      id: 'narrow',
      createIntent: async (i) => ({ providerRef: `narrow_pi_${i.paymentId}` }),
      capture: async () => ({ succeeded: true }),
      // NO refundIntent — deliberately absent, not stubbed.
    });
    const p2 = await svc2.pay(ORDER_ID, owner);
    const settled = await svc2.capture(p2.payment.id, owner);
    expect(settled.status).toBe(PaymentStatus.SUCCEEDED);
    const err = await svc2.refund(p2.payment.id, admin).then(
      () => null,
      (e) => e,
    );
    expect((err as HttpException).getStatus()).toBe(501);
    expect((err as HttpException).getResponse() as any).toMatchObject({
      code: 'REFUND_UNSUPPORTED',
      details: { provider: 'narrow' },
    });
    expect(
      supportsRefunds({
        id: 'narrow',
        createIntent: async () => ({ providerRef: 'narrow_pi_p' }),
        capture: async () => ({ succeeded: true }),
      }),
    ).toBe(false);
  });

  it('narrow adapter omits clientSecret -> envelope carries null (optional field is the interface, not an adapter quirk)', async () => {
    const { service } = makeFixture(new NarrowTestGateway());
    const { payment, clientSecret } = await service.pay(ORDER_ID, owner);
    expect(clientSecret).toBeNull();
    expect(payment.providerRef).toBe(`narrow_pi_${payment.id}`);
  });

  it('an adapter THROWING on intent creation is the 502 + FAILED-row path regardless of identity', async () => {
    const { service, rows } = makeFixture({
      id: 'crashy',
      createIntent: async () => {
        throw new Error('provider offline');
      },
      capture: async () => ({ succeeded: true }),
    });
    await expectAppError(service.pay(ORDER_ID, owner), 502, 'PAYMENT_GATEWAY_ERROR');
    // The failed row is terminal — a retry opens a NEW attempt (unchanged
    // idempotency model, independent of which adapter crashed).
    expect(rows[0].status).toBe(PaymentStatus.FAILED);
    expect(rows[0].failureReason).toContain('provider offline');
    expect(rows[0].provider).toBe('crashy');
  });

  it('adapters REFUSE bad money instead of normalizing — same contract for mock and stripey', async () => {
    const bad = [0, -5, 1.5, NaN, Infinity];
    const inputs = (amountCents: number) => ({
      paymentId: 'p',
      orderId: 'o',
      orderCode: 'C',
      amountCents,
      currency: 'IDR',
      customerRef: null,
    });
    const mock = new MockPaymentGateway();
    const stripey = new StripeyTestGateway();
    for (const amount of bad) {
      await expect(mock.createIntent(inputs(amount))).rejects.toThrow(TypeError);
      await expect(stripey.createIntent(inputs(amount))).rejects.toThrow(TypeError);
      await expect(
        mock.capture({ paymentId: 'p', providerRef: 'r', amountCents: amount }),
      ).rejects.toThrow(TypeError);
      await expect(
        stripey.capture({ paymentId: 'p', providerRef: 'r', amountCents: amount }),
      ).rejects.toThrow(TypeError);
    }
    expect(supportsRefunds(mock)).toBe(true);
    expect(supportsRefunds(stripey)).toBe(true);
    expect(supportsRefunds(new NarrowTestGateway())).toBe(false);
  });
});
