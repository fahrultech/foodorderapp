import { ApiProperty } from '@nestjs/swagger';

/**
 * OpenAPI views for the payout ledger (Phase 19, session 156). DEFINITION
 * ORDER MATTERS (session 119): PayoutListResponse references the item class
 * through a thunk evaluated at decoration time, so the item class must be
 * declared FIRST.
 */
export class RestaurantPayoutResponse {
  @ApiProperty({ type: 'string', format: 'uuid' })
  id: string;

  @ApiProperty({ type: 'string', format: 'uuid' })
  restaurantId: string;

  @ApiProperty({ type: 'string', format: 'date-time', description: 'Inclusive window start over orders.completedAt.' })
  periodStart: string;

  @ApiProperty({ type: 'string', format: 'date-time', description: 'Exclusive window end over orders.completedAt.' })
  periodEnd: string;

  @ApiProperty({ type: 'integer', description: 'SUM(totalCents) of the completed orders in the window (integer cents).' })
  grossCents: number;

  @ApiProperty({ type: 'integer', description: 'round(grossCents x commissionBps / 10000), frozen at close time.' })
  commissionCents: number;

  @ApiProperty({ type: 'integer', description: 'grossCents - commissionCents (DB CHECK-enforced).' })
  netCents: number;

  @ApiProperty({ type: 'integer', description: 'Orders paid out; always = orderIds.length.' })
  orderCount: number;

  @ApiProperty({
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    description: 'Snapshot of the completed order ids this payout covers.',
  })
  orderIds: string[];

  @ApiProperty({ type: 'string', format: 'uuid', nullable: true, description: 'Admin who closed the period (SET NULL if the account was deleted).' })
  closedById: string | null;

  @ApiProperty({ type: 'string', format: 'date-time', description: 'When the period was closed.' })
  createdAt: string;
}

export class PayoutListResponse {
  @ApiProperty({ type: () => [RestaurantPayoutResponse], description: 'Newest closed period first.' })
  items: RestaurantPayoutResponse[];

  @ApiProperty({ type: 'integer', description: 'Ledger size for this restaurant (items is the COMPLETE list — payouts are only minted by manual closes).' })
  total: number;
}

export class CommissionResponse {
  @ApiProperty({ type: 'string', format: 'uuid' })
  restaurantId: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: 3000,
    description: 'Commission in integer basis points, effective for FUTURE closes only.',
  })
  commissionBps: number;
}
