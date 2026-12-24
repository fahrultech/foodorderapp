import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Subject } from 'rxjs';
import { OrderNotificationsService } from './order-notifications.service';
import { MailService } from './mail.service';
import { OrderEventsService, OrderEvent } from '../orders/order-events.service';
import { Order, OrderCancelReason, OrderStatus } from '../orders/order.entity';
import { User } from '../users/user.entity';
import { PushService } from './push.service';
import { verifyReceiptAccessToken } from '../orders/receipt-access';

// ── helpers ────────────────────────────────────────────────────────────────
function makeOrder(overrides: Partial<Order> = {}): Order {
  const o: Partial<Order> = {
    id: 'order-1',
    code: 'FO-TEST',
    status: OrderStatus.PENDING,
    customerName: 'Alice',
    deliveryAddress: '123 Main St',
    userId: 'user-1',
    contactEmail: null,
    subtotalCents: 10000,
    discountCents: 0,
    promoCode: null,
    deliveryFeeCents: 2000,
    totalCents: 12000,
    items: [
      { name: 'Burger', quantity: 2, unitPriceCents: 5000 } as never,
    ],
    restaurant: { name: 'Burger Palace' } as never,
    ...overrides,
  };
  return o as Order;
}

function makeUser(overrides: Partial<User> = {}): User {
  return { id: 'user-1', email: 'alice@example.com', name: 'Alice', ...overrides } as User;
}

// ── tests ──────────────────────────────────────────────────────────────────
describe('OrderNotificationsService', () => {
  let svc: OrderNotificationsService;
  let bus: Subject<OrderEvent>;
  let mailSend: jest.Mock;
  let pushSend: jest.Mock;
  let ordersFindOne: jest.Mock;
  let usersFindOne: jest.Mock;

  beforeEach(async () => {
    bus = new Subject<OrderEvent>();
    mailSend = jest.fn().mockResolvedValue(undefined);
    pushSend = jest.fn().mockResolvedValue(undefined);
    ordersFindOne = jest.fn();
    usersFindOne = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderNotificationsService,
        {
          provide: MailService,
          useValue: { send: mailSend, enabled: true },
        },
        {
          provide: PushService,
          useValue: { sendToUser: pushSend },
        },
        {
          provide: OrderEventsService,
          useValue: { stream: () => bus.asObservable() },
        },
        {
          provide: getRepositoryToken(Order),
          useValue: { findOne: ordersFindOne },
        },
        {
          provide: getRepositoryToken(User),
          useValue: { findOne: usersFindOne },
        },
      ],
    }).compile();

    svc = module.get(OrderNotificationsService);
    svc.onModuleInit();
  });

  afterEach(() => jest.clearAllMocks());

  describe('order.created event', () => {
    it('sends order-confirmation email to authenticated user', async () => {
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));

      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      // Session 134: the channel arg is what the mail telemetry tallies on.
      expect(mailSend.mock.calls[0][1]).toBe('confirmation');
      expect(call.to).toBe('alice@example.com');
      expect(call.subject).toContain('FO-TEST');
      expect(call.text).toContain('Alice');
      expect(call.text).toContain('Burger Palace');
      expect(call.text).toContain('IDR');
      expect(pushSend).toHaveBeenCalledWith('user-1', {
        title: 'Order received — #FO-TEST',
        body: 'Burger Palace received your order.',
        url: '/orders/order-1',
        tag: 'order-order-1',
      });
    });

    it('sends a bilingual (EN+ID) confirmation to the guest contactEmail, no push', async () => {
      const guestOrder = makeOrder({
        userId: undefined as unknown as string,
        contactEmail: 'guest@example.com',
      });
      ordersFindOne.mockResolvedValue(guestOrder);

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(call.to).toBe('guest@example.com');
      expect(call.subject).toBe('Order confirmed / Pesanan dikonfirmasi — #FO-TEST');
      expect(String(call.text)).toContain('Hi Alice,');
      expect(String(call.text)).toContain('Hai Alice,');
      expect(String(call.text)).toContain('Kirim ke: 123 Main St');
      // Guests have no bearer identity — push subscriptions are JWT-scoped.
      expect(pushSend).not.toHaveBeenCalled();
      // No user lookup for guest orders.
      expect(usersFindOne).not.toHaveBeenCalled();
    });

    it('re-normalizes a non-canonical stored contactEmail before sending', async () => {
      const guestOrder = makeOrder({
        userId: undefined as unknown as string,
        contactEmail: '  Guest@Example.COM ',
      });
      ordersFindOne.mockResolvedValue(guestOrder);

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      expect(mailSend.mock.calls[0][0].to).toBe('guest@example.com');
    });

    it('still skips email for guest orders WITHOUT a contactEmail (silent)', async () => {
      const guestOrder = makeOrder({ userId: undefined as unknown as string });
      ordersFindOne.mockResolvedValue(guestOrder);

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });

    it('bearer-only rule: an AUTHED order with contactEmail set still mails ONLY user.email, EN-only', async () => {
      ordersFindOne.mockResolvedValue(
        makeOrder({ contactEmail: 'someone-else@example.com' }),
      );
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(call.to).toBe('alice@example.com');
      // Authed copy stays English-only until a stored per-user locale lands.
      expect(String(call.subject)).toBe('Order confirmed — #FO-TEST');
      expect(String(call.text)).not.toContain('Pesanan');
    });

    it('skips email when order is not found', async () => {
      ordersFindOne.mockResolvedValue(null);

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'missing', code: 'FO-X', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });

    it('includes promo discount line when applicable', async () => {
      ordersFindOne.mockResolvedValue(makeOrder({ discountCents: 1000, promoCode: 'SAVE10' }));
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      const text = mailSend.mock.calls[0][0].text as string;
      expect(text).toContain('SAVE10');
      expect(text).toContain('Discount');
    });
  });

  describe('order.updated event', () => {
    it.each([
      ['confirmed', 'has been confirmed'],
      ['preparing', 'being prepared'],
      ['delivering', "on its way"],
      ['completed', 'has been delivered'],
      ['cancelled', 'has been cancelled'],
    ])('sends status-update email for status=%s', async (status, expectedText) => {
      ordersFindOne.mockResolvedValue(makeOrder({ status: status as OrderStatus }));
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(mailSend.mock.calls[0][1]).toBe('status'); // session 134 telemetry channel
      expect(call.text).toContain(expectedText);
      expect(pushSend).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({
          title: expect.stringContaining('FO-TEST'),
          body: expect.stringContaining(expectedText),
          url: '/orders/order-1',
          tag: 'order-order-1',
        }),
      );
    });

    it('does NOT send email for pending status updates (no label defined)', async () => {
      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });

    // Session 172 (Phase 21 #3): the service spreads the entity into the
    // status view, so the reason columns stored by the cancel path ride the
    // SAME read the notice already performs — zero extra queries.
    it('cancelled notice carries the reason code + note from the entity', async () => {
      ordersFindOne.mockResolvedValue(
        makeOrder({
          status: OrderStatus.CANCELLED,
          cancelReasonCode: OrderCancelReason.OUT_OF_STOCK,
          cancelReasonText: 'Kitchen overwhelmed',
        }),
      );
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'cancelled' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(String(call.text)).toContain(
        'Your order has been cancelled.\nReason: Out of stock\nNote: Kitchen overwhelmed',
      );
      // The email read stays ONE statement-shaped findOne (session-146
      // light-view rule): the reason rides it, never a second query.
      expect(ordersFindOne).toHaveBeenCalledTimes(1);
    });

    it('bare cancel (NULL/NULL) stays the byte-legacy notice', async () => {
      ordersFindOne.mockResolvedValue(
        makeOrder({
          status: OrderStatus.CANCELLED,
          cancelReasonCode: null,
          cancelReasonText: null,
        }),
      );
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'cancelled' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(String(call.text)).toBe(
        [
          'Hi Alice,',
          '',
          'Your order has been cancelled.',
          '',
          'Order: #FO-TEST',
          'Restaurant: Burger Palace',
          '',
          'If you did not request a cancellation, please contact support.',
        ].join('\n'),
      );
    });

    it('sends a bilingual status-update email to guests with contactEmail, no push', async () => {
      ordersFindOne.mockResolvedValue(
        makeOrder({
          userId: undefined as unknown as string,
          contactEmail: 'guest@example.com',
        }),
      );

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).toHaveBeenCalledTimes(1);
      const call = mailSend.mock.calls[0][0] as Record<string, unknown>;
      expect(call.to).toBe('guest@example.com');
      expect(call.subject).toBe(
        'Your order has been confirmed / Pesanan Anda telah dikonfirmasi — #FO-TEST',
      );
      expect(String(call.text)).toContain('Pesanan Anda telah dikonfirmasi.');
      expect(pushSend).not.toHaveBeenCalled();
    });

    it('still skips guest orders without a contactEmail on updated events', async () => {
      ordersFindOne.mockResolvedValue(makeOrder({ userId: undefined as unknown as string }));
      usersFindOne.mockResolvedValue(null);

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });
  });

  describe('eager-relation read shape (session 146 perf contract)', () => {
    it('confirmation arm keeps the items ride (email renders line items)', async () => {
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(ordersFindOne).toHaveBeenCalledWith({
        where: { id: 'order-1' },
        relations: { restaurant: true, items: true },
      });
    });

    it('status-update arm opts OUT of the eager items join (light view)', async () => {
      ordersFindOne.mockResolvedValue(makeOrder({ status: OrderStatus.CONFIRMED }));
      usersFindOne.mockResolvedValue(makeUser());

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' },
      });

      await new Promise((r) => setTimeout(r, 10));
      expect(ordersFindOne).toHaveBeenCalledWith({
        where: { id: 'order-1' },
        relations: { restaurant: true },
        loadEagerRelations: false,
      });
      // The light email still rendered (restaurant.name comes from the
      // explicit relation, which survives the opt-out — probe P2b).
      expect(mailSend).toHaveBeenCalledTimes(1);
    });
  });

  describe('per-user channel settings (Phase 14)', () => {
    // Same event driver as the created-path tests, extracted for the matrix.
    const emitCreated = async () => {
      bus.next({
        type: 'order.created',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' },
      });
      await new Promise((r) => setTimeout(r, 10));
    };

    it('orderEmailEnabled=false suppresses ONLY the email — push still rides', async () => {
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser({ orderEmailEnabled: false }));

      await emitCreated();

      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).toHaveBeenCalledTimes(1);
    });

    it('orderPushEnabled=false suppresses ONLY the push — email still rides', async () => {
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser({ orderPushEnabled: false }));

      await emitCreated();

      expect(mailSend).toHaveBeenCalledTimes(1);
      expect(pushSend).not.toHaveBeenCalled();
    });

    it('both channels off -> zero sends, but the single settings read still happens', async () => {
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser({ orderEmailEnabled: false, orderPushEnabled: false }));

      await emitCreated();

      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
      expect(usersFindOne).toHaveBeenCalledTimes(1);
      // The read carries the toggle columns — without them the gate cannot work.
      expect(usersFindOne.mock.calls[0][0].select).toEqual(
        expect.arrayContaining(['orderEmailEnabled', 'orderPushEnabled']),
      );
    });

    it('legacy rows with UNWRITTEN toggles (undefined) keep both channels ON', async () => {
      // Strict-false doctrine: fixtures/imports predating the columns must
      // behave exactly like the pre-feature all-on ladder.
      ordersFindOne.mockResolvedValue(makeOrder());
      usersFindOne.mockResolvedValue(makeUser()); // no orderEmailEnabled/orderPushEnabled keys

      await emitCreated();

      expect(mailSend).toHaveBeenCalledTimes(1);
      expect(pushSend).toHaveBeenCalledTimes(1);
    });

    it('status-update events honor the same gates (email off -> no status mail)', async () => {
      ordersFindOne.mockResolvedValue(makeOrder({ status: OrderStatus.CONFIRMED }));
      usersFindOne.mockResolvedValue(makeUser({ orderEmailEnabled: false, orderPushEnabled: false }));

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: 'user-1',
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' },
      });
      await new Promise((r) => setTimeout(r, 10));

      expect(mailSend).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });

    it('guest orders never consult the user table — proof address email is unaffected', async () => {
      ordersFindOne.mockResolvedValue(
        makeOrder({ userId: undefined as unknown as string, contactEmail: 'guest@example.com' }),
      );

      bus.next({
        type: 'order.updated',
        restaurantId: 'resto-1',
        userId: null,
        payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' },
      });
      await new Promise((r) => setTimeout(r, 10));

      expect(mailSend).toHaveBeenCalledTimes(1);
      expect((mailSend.mock.calls[0][0] as any).to).toBe('guest@example.com');
      expect(usersFindOne).not.toHaveBeenCalled();
      expect(pushSend).not.toHaveBeenCalled();
    });
  });
});

// ── magic-link receipt URL (Phase 14 #5) ───────────────────────────────────
describe('magic-link receipt URL in order emails', () => {
  const SECRET = 'notif-magic-link-unit-secret';
  let svc: OrderNotificationsService;
  let bus: Subject<OrderEvent>;
  let mailSend: jest.Mock;
  let pushSend: jest.Mock;
  let ordersFindOne: jest.Mock;

  function build(config: Record<string, string> | undefined) {
    bus = new Subject<OrderEvent>();
    mailSend = jest.fn().mockResolvedValue(undefined);
    pushSend = jest.fn().mockResolvedValue(undefined);
    ordersFindOne = jest.fn();
    svc = new OrderNotificationsService(
      { stream: () => bus.asObservable() } as any,
      { send: mailSend, enabled: true } as any,
      { sendToUser: pushSend } as any,
      { findOne: ordersFindOne } as any,
      { findOne: async () => makeUser() } as any,
      config === undefined ? undefined : ({ get: (k: string) => config[k] } as any),
    );
    svc.onModuleInit();
  }

  const rtOf = (text: string) => {
    const m = text.match(/[?&]rt=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  };

  afterEach(() => jest.clearAllMocks());

  it('confirmation email carries a verifiable View-your-order link', async () => {
    build({ JWT_SECRET: SECRET, WEB_PUBLIC_URL: 'https://eat.test' });
    ordersFindOne.mockResolvedValue(makeOrder());
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    const text = (mailSend.mock.calls[0][0] as any).text as string;
    expect(text).toContain('View your order: https://eat.test/orders/order-1?rt=');
    const tok = rtOf(text)!;
    expect(tok).toBeTruthy();
    expect(verifyReceiptAccessToken(tok, 'order-1', SECRET)).toBe(true);
    // bound capability: the same token must NOT open another order
    expect(verifyReceiptAccessToken(tok, 'order-2', SECRET)).toBe(false);
  });

  it('status-update email carries a fresh verifiable link too', async () => {
    build({ JWT_SECRET: SECRET, WEB_PUBLIC_URL: 'https://eat.test/' }); // trailing slash trimmed
    ordersFindOne.mockResolvedValue(makeOrder({ status: OrderStatus.CONFIRMED }));
    bus.next({ type: 'order.updated', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' } });
    await new Promise((r) => setTimeout(r, 10));

    const text = (mailSend.mock.calls[0][0] as any).text as string;
    expect(text).toContain('View your order: https://eat.test/orders/order-1?rt=');
    expect(verifyReceiptAccessToken(rtOf(text)!, 'order-1', SECRET)).toBe(true);
  });

  it('guest bilingual email gets the localized ID line next to the EN one', async () => {
    build({ JWT_SECRET: SECRET });
    ordersFindOne.mockResolvedValue(
      makeOrder({ userId: undefined as unknown as string, contactEmail: 'guest@example.com' }),
    );
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: null,
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    const text = (mailSend.mock.calls[0][0] as any).text as string;
    expect(text).toContain('View your order: http://localhost:3000/orders/order-1?rt=');
    expect(text).toContain('Lihat pesanan Anda: http://localhost:3000/orders/order-1?rt=');
  });

  it('no JWT_SECRET visible -> no link line, email still ships (fail-open copy)', async () => {
    build({}); // config exists but knows no secret
    ordersFindOne.mockResolvedValue(makeOrder());
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    expect(mailSend).toHaveBeenCalledTimes(1);
    const text = (mailSend.mock.calls[0][0] as any).text as string;
    expect(text).not.toContain('View your order');
    expect(text).not.toContain('rt=');
    // The push twin of the fail-open arm: no secret -> bare legacy url.
    expect(pushSend).toHaveBeenCalledWith('user-1', expect.objectContaining({ url: '/orders/order-1' }));
  });
});

// ── magic-link capability on the PUSH payload url (Phase 16 #4) ────────────
// Session 133 deliberately left pushes on the bare url; session 142's
// roadmap item reversed that: the app switch can drop the web session, so
// the same minted token now rides the push too. Pins below: SAME mint per
// event (one capability, both channels), verifiability + order binding,
// TTL expiry denial, and the fail-open bare-url arm (no secret) — the
// money-ladder tier (rt never pays an OWNED order) is session 136's
// payment-rt-access.http.spec, exercised live with the captured token.
describe('magic-link capability in the push payload (Phase 16 #4)', () => {
  const SECRET = 'notif-push-token-unit-secret';
  let svc: OrderNotificationsService;
  let bus: Subject<OrderEvent>;
  let mailSend: jest.Mock;
  let pushSend: jest.Mock;
  let ordersFindOne: jest.Mock;

  function build(config: Record<string, string>) {
    bus = new Subject<OrderEvent>();
    mailSend = jest.fn().mockResolvedValue(undefined);
    pushSend = jest.fn().mockResolvedValue(undefined);
    ordersFindOne = jest.fn();
    svc = new OrderNotificationsService(
      { stream: () => bus.asObservable() } as any,
      { send: mailSend, enabled: true } as any,
      { sendToUser: pushSend } as any,
      { findOne: ordersFindOne } as any,
      { findOne: async () => makeUser() } as any,
      ({ get: (k: string) => config[k] } as any),
    );
    svc.onModuleInit();
  }

  const rtOf = (text: string) => {
    const m = text.match(/[?&]rt=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  };

  afterEach(() => jest.clearAllMocks());

  it('confirmation push carries the SAME token the email link got (one mint per event)', async () => {
    build({ JWT_SECRET: SECRET, WEB_PUBLIC_URL: 'https://eat.test' });
    ordersFindOne.mockResolvedValue(makeOrder());
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    const pushUrlArg = (pushSend.mock.calls[0][1] as any).url as string;
    expect(pushUrlArg.startsWith('/orders/order-1?rt=')).toBe(true);
    const pushTok = rtOf(pushUrlArg)!;
    expect(pushTok).toBeTruthy();
    const mailTok = rtOf((mailSend.mock.calls[0][0] as any).text)!;
    expect(pushTok).toBe(mailTok); // byte-identical: NOT a second mint
    expect(verifyReceiptAccessToken(pushTok, 'order-1', SECRET)).toBe(true);
    // order-bound: the same token never opens a different order
    expect(verifyReceiptAccessToken(pushTok, 'order-2', SECRET)).toBe(false);
  });

  it('status-update push carries a fresh verifiable token (time-bounded, not nonce-consumed)', async () => {
    build({ JWT_SECRET: SECRET });
    // creation event first: same-second mints are byte-identical BY
    // CONSTRUCTION (same payload + same expSec), and both remain valid —
    // the documented one-time semantics of receipt-access.ts.
    ordersFindOne.mockResolvedValue(makeOrder());
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));
    const createdTok = rtOf((pushSend.mock.calls[0][1] as any).url)!;

    ordersFindOne.mockResolvedValue(makeOrder({ status: OrderStatus.CONFIRMED }));
    bus.next({ type: 'order.updated', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'confirmed' } });
    await new Promise((r) => setTimeout(r, 10));

    const pushUrlArg = (pushSend.mock.calls[1][1] as any).url as string;
    const statusTok = rtOf(pushUrlArg)!;
    expect(statusTok).toBeTruthy();
    expect(verifyReceiptAccessToken(statusTok, 'order-1', SECRET)).toBe(true);
    expect(rtOf((mailSend.mock.calls[1][0] as any).text)).toBe(statusTok);
    // every push so far carried its event's token and stays valid
    expect(createdTok).toBeTruthy();
    expect(verifyReceiptAccessToken(createdTok, 'order-1', SECRET)).toBe(true);
  });

  it('RECEIPT_TOKEN_TTL_SEC=1: the pushed token is alive in-window and dead past expiry', async () => {
    build({ JWT_SECRET: SECRET, RECEIPT_TOKEN_TTL_SEC: '1' });
    ordersFindOne.mockResolvedValue(makeOrder());
    bus.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    const tok = rtOf((pushSend.mock.calls[0][1] as any).url)!;
    // Wall-clock-free boundaries (session 230): the expSec stamp is
    // FLOOR(mint/1000) + ttl, so with TTL=1 the REMAINING lifetime at mint
    // ranges from ~1 ms to ~1001 ms. The old "alive now" leg ran the
    // default-Date.now() verify after a 10 ms wait — a race against the
    // second boundary that intermittently lost on CI (runner red
    // 51521780155: Expected true / Received false). Both edges are now
    // anchored to the token's OWN expiry, decoded from its payload.
    const dot = tok.lastIndexOf('.');
    const payload = Buffer.from(tok.slice(0, dot), 'base64url').toString('utf8');
    const expSec = Number.parseInt(payload.slice(payload.lastIndexOf('|') + 1), 10);
    expect(Number.isSafeInteger(expSec) && expSec > 0).toBe(true);
    // the knob is honoured: a ~1-second capability, NOT the 72h default
    expect(expSec * 1000 - Date.now()).toBeLessThanOrEqual(1001);
    expect(verifyReceiptAccessToken(tok, 'order-1', SECRET, expSec * 1000 - 1)).toBe(true);
    expect(verifyReceiptAccessToken(tok, 'order-1', SECRET, expSec * 1000)).toBe(false);
    expect(verifyReceiptAccessToken(tok, 'order-1', SECRET, expSec * 1000 + 2500)).toBe(false);
  });

  it('orderPushEnabled=false suppresses the push entirely (token never escapes via a silent channel)', async () => {
    ordersFindOne.mockResolvedValue(makeOrder());
    // Fresh bus/mocks: build()'s earlier svc instances remain subscribed to
    // their Subjects, and this test never calls build() — reusing `bus`
    // would fire the TTL test's still-live svc with a push-ENABLED user.
    const bus2 = new Subject<OrderEvent>();
    const mailSend2 = jest.fn().mockResolvedValue(undefined);
    const pushSend2 = jest.fn().mockResolvedValue(undefined);
    const svc2 = new OrderNotificationsService(
      { stream: () => bus2.asObservable() } as any,
      { send: mailSend2, enabled: true } as any,
      { sendToUser: pushSend2 } as any,
      { findOne: ordersFindOne } as any,
      { findOne: async () => makeUser({ orderPushEnabled: false }) } as any,
      ({ get: (k: string) => (k === 'JWT_SECRET' ? SECRET : undefined) } as any),
    );
    svc2.onModuleInit();
    bus2.next({ type: 'order.created', restaurantId: 'resto-1', userId: 'user-1',
      payload: { orderId: 'order-1', code: 'FO-TEST', status: 'pending' } });
    await new Promise((r) => setTimeout(r, 10));

    expect(pushSend2).not.toHaveBeenCalled();
    expect(mailSend2).toHaveBeenCalledTimes(1); // email keeps its own link
  });
});
