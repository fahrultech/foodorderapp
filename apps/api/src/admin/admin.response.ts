import { ApiProperty } from '@nestjs/swagger';
import { OrderCancelReason, OrderStatus } from '../orders/order.entity';
import { SafeUserResponse } from '../common/swagger-response-models';

export class AdminUserCountsResponse {
  @ApiProperty({ type: 'integer' }) total: number;
  @ApiProperty({ type: 'integer' }) customer: number;
  @ApiProperty({ type: 'integer' }) owner: number;
  @ApiProperty({ type: 'integer' }) admin: number;
  @ApiProperty({ type: 'integer' }) driver: number;
}

export class AdminRestaurantCountsResponse {
  @ApiProperty({ type: 'integer' }) total: number;
  @ApiProperty({ type: 'integer' }) open: number;
}

export class AdminOrderCountsResponse {
  @ApiProperty({ type: 'integer' }) total: number;
  @ApiProperty({ type: 'integer' }) pending: number;
  @ApiProperty({ type: 'integer' }) confirmed: number;
  @ApiProperty({ type: 'integer' }) preparing: number;
  @ApiProperty({ type: 'integer' }) delivering: number;
  @ApiProperty({ type: 'integer' }) completed: number;
  @ApiProperty({ type: 'integer' }) cancelled: number;
}

export class AdminPlatformCountsResponse {
  @ApiProperty({ type: () => AdminUserCountsResponse }) users: AdminUserCountsResponse;
  @ApiProperty({ type: () => AdminRestaurantCountsResponse }) restaurants: AdminRestaurantCountsResponse;
  @ApiProperty({ type: () => AdminOrderCountsResponse }) orders: AdminOrderCountsResponse;
}

export class AdminRestaurantRowResponse {
  @ApiProperty({ type: 'string', format: 'uuid' }) id: string;
  @ApiProperty() slug: string;
  @ApiProperty() name: string;
  @ApiProperty({ type: 'string', format: 'uuid', nullable: true }) ownerId: string | null;
  @ApiProperty({ type: 'string', nullable: true }) ownerName: string | null;
  @ApiProperty({ type: 'string', nullable: true }) city: string | null;
  @ApiProperty() isOpen: boolean;
  @ApiProperty({ type: 'number' }) rating: number;
  @ApiProperty({ type: 'string', format: 'date-time' }) createdAt: string;
}

export class AdminOrderRowResponse {
  @ApiProperty({ type: 'string', format: 'uuid' }) id: string;
  @ApiProperty() code: string;
  @ApiProperty({ enum: OrderStatus }) status: OrderStatus;
  @ApiProperty({ type: 'integer', description: 'Server-computed order total in cents.' }) totalCents: number;
  @ApiProperty() customerName: string;
  @ApiProperty({ type: 'string', nullable: true, description: 'Stored contact email — lets the overview link carry the receipt-view proof.' }) contactEmail: string | null;
  @ApiProperty({ type: 'string', format: 'uuid', nullable: true }) userId: string | null;
  @ApiProperty({ type: 'string', format: 'uuid' }) restaurantId: string;
  @ApiProperty({ type: 'string', nullable: true }) restaurantName: string | null;
  @ApiProperty({ type: 'string', format: 'date-time' }) createdAt: string;
  @ApiProperty({ enum: OrderCancelReason, enumName: 'OrderCancelReason', nullable: true, description: 'Cancel reason code shown on the admin order row (roadmap Phase 20); NULL when no reason was recorded.' }) cancelReasonCode: OrderCancelReason | null;
  @ApiProperty({ type: 'string', nullable: true, description: 'Free-text cancel detail beside the code (erased on account deletion).' }) cancelReasonText: string | null;
}

export class AdminSitemapCoverageResponse {
  @ApiProperty({ type: 'integer', description: 'All restaurants on the platform (same count as counts.restaurants.total).' }) totalRestaurants: number;
  @ApiProperty({ type: 'integer', description: 'min(total, crawlCeiling) — what the sitemap walk can actually publish.' }) crawlableRestaurants: number;
  @ApiProperty({ type: 'integer', description: 'Derived PAGE_LIMIT x MAX_PAGES walk bound mirrored from apps/web/lib/sitemap-snapshot.ts (ops/load-test.contract.test.mjs pins the mirror).' }) crawlCeiling: number;
  @ApiProperty({ description: 'True when total > crawlCeiling — the SITEMAP_LIST_TRUNCATED blind tail.' }) truncated: boolean;
}

export class AdminOverviewResponse {
  @ApiProperty({ type: () => AdminPlatformCountsResponse }) counts: AdminPlatformCountsResponse;
  @ApiProperty({ type: () => AdminSitemapCoverageResponse, description: 'Crawl-coverage of the restaurant fleet against the sitemap walk ceiling (Phase 38 #3).' })
  sitemap: AdminSitemapCoverageResponse;
  @ApiProperty({ type: () => [SafeUserResponse], description: 'Ten newest accounts; password hashes never leave the service.' })
  recentUsers: SafeUserResponse[];
  @ApiProperty({ type: () => [AdminRestaurantRowResponse], description: 'Ten newest restaurants.' })
  recentRestaurants: AdminRestaurantRowResponse[];
  @ApiProperty({ type: () => [AdminOrderRowResponse], description: 'Twenty newest orders.' })
  recentOrders: AdminOrderRowResponse[];
}
