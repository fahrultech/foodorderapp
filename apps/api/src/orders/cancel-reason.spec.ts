import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { OrdersService, normalizeCancelReason } from './orders.service';
import { Order, OrderCancelReason, OrderStatus } from './order.entity';
import type { CancelReasonDto } from './dto/cancel-reason.dto';
import { OrderEventsService } from './order-events.service';
import { MenuService } from '../menu/menu.service';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { PromosService } from '../promos/promos.service';
import { AddressesService } from '../users/addresses.service';
import { UserRole } from '../users/user.entity';

const ORDER_ID = '55555555-5555-4555-8555-555555555555';
const REST_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CUSTOMER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function fakeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: ORDER_ID,
    code: 'FO-CR',
    userId: CUSTOMER_ID,
    restaurantId: REST_ID,
    status: OrderStatus.PENDING,
    subtotalCents: 1000,
    deliveryFeeCents: 300,
    totalCents: 1300,
    discountCents: 0,
    promoCode: null,
    items: [],
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    confirmedAt: null,
    preparingAt: null,
    deliveringAt: null,
    completedAt: null,
    cancelledAt: null,
    ...overrides,
  } as Order;
}

/** Service wired the way the pre-payments unit harnesses wire it (no
 * payments repo / config -> the confirm gate is inert by construction). */
function build(order: Order) {
  const findOne = jest.fn(async ({ where }: any) =>
    order.id === where.id ? order : null,
  );
  const save = jest.fn(async (x: Order) => x);
  const ordersRepo = {
    findOne,
    save,
    manager: { query: jest.fn(async () => [[], 0]) },
  } as unknown as Repository<Order>;
  const restaurants = {
    findOrderScope: jest.fn(async (id: string) => ({ id, ownerId: OWNER_ID } as any)),
  } as unknown as RestaurantsService;
  const service = new OrdersService(
    ordersRepo,
    {} as MenuService,
    restaurants,
    { publish: jest.fn() } as unknown as OrderEventsService,
    { evaluate: jest.fn() } as unknown as PromosService,
    { getOwned: jest.fn() } as unknown as AddressesService,
  );
  return { service, ordersRepo, save };
}

describe('normalizeCancelReason (pure)', () => {
  it('treats absent bodies as NO reason (bare cancel records NULL/NULL)', () => {
    expect(normalizeCancelReason(undefined)).toBeNull();
    expect(normalizeCancelReason({})).toBeNull();
    expect(normalizeCancelReason({ reasonCode: undefined, reasonText: undefined })).toBeNull();
  });

  it('trims free text to NULL when blank, keeps it otherwise', () => {
    expect(normalizeCancelReason({ reasonText: '   ' })).toBeNull();
    expect(normalizeCancelReason({ reasonText: '  van broke   ' })).toEqual({
      code: null,
      text: 'van broke',
    });
  });

  it('passes a legal code through untouched', () => {
    expect(normalizeCancelReason({ reasonCode: OrderCancelReason.OUT_OF_STOCK })).toEqual({
      code: OrderCancelReason.OUT_OF_STOCK,
      text: null,
    });
  });
});

describe('customer cancel carries the reason', () => {
  it('reason code+text land on the saved order (single write)', async () => {
    const order = fakeOrder();
    const { service, save } = build(order);
    const dto: CancelReasonDto = {
      reasonCode: OrderCancelReason.CUSTOMER_REQUEST,
      reasonText: ' Ordered by mistake ',
    };
    const saved = await service.cancel(ORDER_ID, CUSTOMER_ID, UserRole.CUSTOMER, 'ada@fo.test', dto);
    expect(save).toHaveBeenCalledTimes(1);
    expect(saved.cancelReasonCode).toBe(OrderCancelReason.CUSTOMER_REQUEST);
    expect(saved.cancelReasonText).toBe('Ordered by mistake');
    expect(saved.status).toBe(OrderStatus.CANCELLED);
    expect(saved.cancelledAt).toBeInstanceOf(Date);
  });

  it('a bare cancel records NULL/NULL (no empty-string ghost)', async () => {
    const order = fakeOrder();
    const { service } = build(order);
    const saved = await service.cancel(ORDER_ID, CUSTOMER_ID, UserRole.CUSTOMER);
    expect(saved.cancelReasonCode).toBeNull();
    expect(saved.cancelReasonText).toBeNull();
  });

  it('whitespace-only text on a cancel writes NULL, not a ghost', async () => {
    const order = fakeOrder();
    const { service } = build(order);
    const saved = await service.cancel(ORDER_ID, CUSTOMER_ID, undefined, undefined, { reasonText: '   ' });
    expect(saved.cancelReasonCode).toBeNull();
    expect(saved.cancelReasonText).toBeNull();
  });

  it('a not-cancellable order 400s BEFORE any reason write (wrote nothing)', async () => {
    const order = fakeOrder({ status: OrderStatus.DELIVERING });
    const { service, save } = build(order);
    await expect(
      service.cancel(ORDER_ID, CUSTOMER_ID, UserRole.CUSTOMER, undefined, { reasonCode: OrderCancelReason.OTHER }),
    ).rejects.toThrow(BadRequestException);
    expect(save).not.toHaveBeenCalled();
    expect(order.cancelReasonCode).toBeUndefined();
  });
});

describe('owner/admin status paths police the reason target', () => {
  const actor = { sub: OWNER_ID, role: UserRole.OWNER };

  it('setStatusForRestaurant: reason rides the cancel transition', async () => {
    const order = fakeOrder({ status: OrderStatus.CONFIRMED });
    const { service } = build(order);
    const saved = await service.setStatusForRestaurant(
      REST_ID, ORDER_ID, OrderStatus.CANCELLED, actor,
      { reasonCode: OrderCancelReason.RESTAURANT_CLOSED, reasonText: 'Kitchen equipment failure' },
    );
    expect(saved.cancelReasonCode).toBe(OrderCancelReason.RESTAURANT_CLOSED);
    expect(saved.cancelReasonText).toBe('Kitchen equipment failure');
    expect(saved.status).toBe(OrderStatus.CANCELLED);
  });

  it('setStatusForRestaurant: reason on a NON-cancel target 400s, wrote nothing', async () => {
    const order = fakeOrder({ status: OrderStatus.PENDING });
    const { service, save } = build(order);
    await expect(
      service.setStatusForRestaurant(REST_ID, ORDER_ID, OrderStatus.CONFIRMED, actor, { reasonCode: OrderCancelReason.OTHER }),
    ).rejects.toThrow(/only accepted when moving an order to cancelled/);
    expect(save).not.toHaveBeenCalled();
    expect(order.cancelReasonCode).toBeUndefined();
  });

  it('setStatusForRestaurant: bare cancel still records NULL/NULL', async () => {
    const order = fakeOrder({ status: OrderStatus.PENDING });
    const { service } = build(order);
    const saved = await service.setStatusForRestaurant(REST_ID, ORDER_ID, OrderStatus.CANCELLED, actor);
    expect(saved.cancelReasonCode).toBeNull();
    expect(saved.cancelReasonText).toBeNull();
  });

  it('updateStatus (ADMIN): reason rides + non-cancel 400s wrote nothing', async () => {
    const cancelling = fakeOrder({ status: OrderStatus.PENDING });
    const a = build(cancelling);
    const saved = await a.service.updateStatus(ORDER_ID, OrderStatus.CANCELLED, { sub: 'admin-1', role: UserRole.ADMIN }, { reasonCode: OrderCancelReason.SUSPECTED_FRAUD });
    expect(saved.cancelReasonCode).toBe(OrderCancelReason.SUSPECTED_FRAUD);
    expect(saved.cancelReasonText).toBeNull();

    const moving = fakeOrder({ status: OrderStatus.PENDING });
    const b = build(moving);
    await expect(
      b.service.updateStatus(ORDER_ID, OrderStatus.CONFIRMED, { sub: 'admin-1', role: UserRole.ADMIN }, { reasonText: 'smuggled note' }),
    ).rejects.toThrow(BadRequestException);
    expect(b.save).not.toHaveBeenCalled();
    expect(moving.cancelReasonText).toBeUndefined();
  });
});
