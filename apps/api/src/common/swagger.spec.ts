import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { SwaggerModule } from '@nestjs/swagger';
import { EMPTY } from 'rxjs';
import * as http from 'http';
import { AddressInfo } from 'net';

import {
  SWAGGER_JSON_PATH,
  SWAGGER_TAGS,
  SWAGGER_UI_PATH,
  buildSwaggerDocumentConfig,
} from './swagger';
import { RATE_LIMIT_CONFIG } from './rate-limit/rate-limit.config';
import { SlidingWindowLogStore } from './rate-limit/rate-limit.store';

import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { HealthController } from '../health/health.controller';
import { MenuController } from '../menu/menu.controller';
import { MenuItemsController } from '../menu/menu-items.controller';
import { MenuOptionsController } from '../menu/menu-options.controller';
import { MenuService } from '../menu/menu.service';
import { MenuOptionService } from '../menu/menu-option.service';
import { OrdersController } from '../orders/orders.controller';
import { RestaurantOrdersController } from '../orders/restaurant-orders.controller';
import { DriverOrdersController } from '../orders/driver-orders.controller';
import { DriverSummaryController } from '../orders/driver-summary.controller';
import { OrdersService } from '../orders/orders.service';
import { OrderEventsService } from '../orders/order-events.service';
import { PromosController } from '../promos/promos.controller';
import { PromosAdminController } from '../promos/promos-admin.controller';
import { PromosService } from '../promos/promos.service';
import { OrderPaymentsController, PaymentsController } from '../payments/payments.controller';
import { PaymentsService } from '../payments/payments.service';
import { RestaurantsController } from '../restaurants/restaurants.controller';
import { RestaurantMetricsController } from '../restaurants/restaurant-metrics.controller';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { PayoutsController } from '../restaurants/payouts.controller';
import { PayoutsService } from '../restaurants/payouts.service';
import { RestaurantReviewsController, ReviewsController } from '../reviews/reviews.controller';
import { ReviewsService } from '../reviews/reviews.service';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { FavoritesService } from '../users/favorites.service';
import { AddressesService } from '../users/addresses.service';
import { AccountDataService } from '../users/account-data.service';
import { NotificationsController } from '../notifications/notifications.controller';
import { PushService } from '../notifications/push.service';
import { CitiesController } from '../cities/cities.controller';
import { CitiesService } from '../cities/cities.service';
import { AdminController } from '../admin/admin.controller';
import { AdminService } from '../admin/admin.service';
import { IntegrityService } from '../admin/integrity.service';
import { RequestMetricsService } from '../common/metrics/request-metrics.service';
import { MetricsPersistenceService } from '../common/metrics/metrics-persistence.service';
import { AlertVerdictsService } from '../common/metrics/alert-verdicts.service';
import { RestockBacklogObserver } from '../common/metrics/restock-backlog.observer';
import { IntegrityFindingsObserver } from '../common/metrics/integrity-findings.observer';
import { PendingBacklogObserver } from '../common/metrics/pending-backlog.observer';
import { CrawlCoverageObserver } from '../common/metrics/crawl-coverage.observer';
import { SearchController } from '../search/search.controller';
import { SearchService } from '../search/search.service';

/**
 * Guards the document against drifting from the actual route surface:
 * every real controller is registered on a throwaway app (services mocked —
 * only decorators matter here) and the generated OpenAPI doc is asserted to
 * cover every route, auth scheme, tag and DTO contract. This is the jest half
 * of the roadmap item; the runtime half (GET /api/docs serving Swagger UI)
 * is smoke-tested against the live server.
 */

const CONTROLLERS = [
  AuthController,
  HealthController,
  MenuController,
  MenuItemsController,
  MenuOptionsController,
  OrdersController,
  RestaurantOrdersController,
  DriverOrdersController,
  DriverSummaryController,
  PromosController,
  PromosAdminController,
  RestaurantsController,
  RestaurantMetricsController,
  PayoutsController,
  RestaurantReviewsController,
  ReviewsController,
  UsersController,
  PaymentsController,
  OrderPaymentsController,
  NotificationsController,
  CitiesController,
  AdminController,
  SearchController,
];

const empty = () => ({});
const mockedProviders = [
  { provide: AuthService, useValue: empty() },
  { provide: OrdersService, useValue: empty() },
  // stream() is never called by this spec (it only asserts decorators),
  // but keep the mock shape honest so a future request-time test can reuse it.
  { provide: OrderEventsService, useValue: { stream: () => EMPTY } },
  { provide: MenuService, useValue: empty() },
  { provide: MenuOptionService, useValue: empty() },
  { provide: RestaurantsService, useValue: empty() },
  { provide: PayoutsService, useValue: empty() },
  { provide: ReviewsService, useValue: empty() },
  { provide: UsersService, useValue: empty() },
  { provide: FavoritesService, useValue: empty() },
  { provide: AddressesService, useValue: empty() },
  { provide: AccountDataService, useValue: empty() },
  { provide: PromosService, useValue: empty() },
  { provide: PaymentsService, useValue: empty() },
  { provide: PushService, useValue: empty() },
  { provide: CitiesService, useValue: empty() },
  { provide: AdminService, useValue: empty() },
  // Phase 20 (session 163): GET /admin/integrity supplier — same fake
  // provider style; this spec only asserts decorators, never runs a scan.
  { provide: IntegrityService, useValue: { audit: async () => ({}) } },
  { provide: RequestMetricsService, useValue: { snapshot: () => ({}) } },
  { provide: MetricsPersistenceService, useValue: { decorate: async (s) => s } },
  // Phase 14: AdminController now also injects the backlog observation
  // supplier — same fake-provider style as the metrics services above.
  { provide: RestockBacklogObserver, useValue: { input: async () => ({ backlog: 0, graceMinutes: 10 }) } },
  // Phase 20 (session 164): the alerts route's integrity observation
  // supplier — same fake-provider style; this spec never runs a scan.
  { provide: IntegrityFindingsObserver, useValue: { input: async () => ({ violations: 0, brokenProbes: 0, probeCount: 10 }) } },
  // Phase 26 (session 202): the alerts route's pending-backlog observation
  // supplier — same fake-provider style; this spec never runs a count.
  { provide: PendingBacklogObserver, useValue: { input: async () => ({ backlog: 0, ageMinutes: 20 }) } },
  // Phase 39 #4: the alerts route's crawl-coverage observation supplier —
  // same fake-provider style; this spec never runs a count.
  { provide: CrawlCoverageObserver, useValue: { input: async () => ({ totalRestaurants: 6 }) } },
  { provide: AlertVerdictsService, useValue: empty() },
  { provide: SearchService, useValue: empty() },
  { provide: DataSource, useValue: { query: async () => [] } },
  { provide: JwtService, useValue: empty() },
  { provide: SlidingWindowLogStore, useValue: empty() },
  { provide: RATE_LIMIT_CONFIG, useValue: { rules: {} } },
];

type Doc = ReturnType<typeof SwaggerModule.createDocument>;

/** @nestjs/swagger 11 bakes the global prefix into the document paths. */
const P = (path: string) => `/api${path}`;

describe('OpenAPI document (generated from the real controllers)', () => {
  let app: INestApplication;
  let doc: Doc;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: CONTROLLERS,
      providers: mockedProviders,
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    doc = SwaggerModule.createDocument(app, buildSwaggerDocumentConfig());
    SwaggerModule.setup(SWAGGER_UI_PATH, app, doc);
    await app.listen(0); // real ephemeral port so the UI/JSON routes are fetchable
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string): Promise<{ status: number; body: string }> =>
    new Promise((resolve, reject) => {
      const port = (app.getHttpServer().address() as AddressInfo).port;
      http
        .get({ port, path }, (res) => {
          let body = '';
          res.on('data', (c) => (body += c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        })
        .on('error', reject);
    });

  it('covers every registered route', () => {
    const expected: Array<[string, string]> = [
      ['/health', 'get'],
      ['/auth/register', 'post'],
      ['/auth/login', 'post'],
      ['/auth/refresh', 'post'],
      ['/auth/logout', 'post'],
      ['/auth/me', 'get'],
      ['/users/me', 'patch'],
      ['/users/me/notification-settings', 'get'],
      ['/users/me/notification-settings', 'patch'],
      ['/users/me', 'delete'],
      ['/users/me/export', 'get'],
      ['/users/me/favorites', 'get'],
      ['/users/me/favorites', 'post'],
      ['/users/me/favorites/{menuItemId}', 'delete'],
      ['/users/me/addresses', 'get'],
      ['/users/me/addresses', 'post'],
      ['/users/me/addresses/{id}', 'patch'],
      ['/users/me/addresses/{id}', 'delete'],
      ['/users/me/addresses/{id}/default', 'post'],
      ['/cities', 'get'],
      ['/search', 'get'],
      ['/restaurants', 'get'],
      ['/restaurants', 'post'],
      ['/restaurants/meta/cuisines', 'get'],
      ['/restaurants/mine', 'get'],
      ['/restaurants/pins', 'get'],
      ['/restaurants/{id}', 'get'],
      ['/restaurants/{id}', 'patch'],
      ['/restaurants/{id}/hours', 'patch'],
      ['/restaurants/{id}/metrics', 'get'],
      ['/restaurants/{id}/payouts', 'get'],
      ['/restaurants/{id}/payouts/close', 'post'],
      ['/restaurants/{id}/payouts/commission', 'patch'],
      ['/restaurants/{restaurantId}/menu', 'get'],
      ['/restaurants/{restaurantId}/menu', 'post'],
      ['/menu/items/{id}', 'patch'],
      ['/menu/items/{id}/availability', 'patch'],
      ['/menu/items/{id}/image-upload', 'post'],
      ['/menu/items/{id}', 'delete'],
      ['/menu/items/{itemId}/options/groups', 'post'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'patch'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'delete'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices', 'post'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'patch'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'delete'],
      ['/orders', 'post'],
      ['/orders/my', 'get'],
      ['/orders/ops/cancel-stale', 'post'],
      ['/orders/ops/restock-repair', 'post'],
      ['/orders/{id}', 'get'],
      ['/orders/{id}/buy-again-plan', 'get'],
      ['/orders/{id}/cancel', 'post'],
      ['/orders/{id}/claim', 'post'],
      ['/orders/{id}/next-statuses', 'get'],
      ['/orders/{id}/status', 'patch'],
      ['/restaurants/{id}/orders', 'get'],
      ['/restaurants/{id}/orders/analytics', 'get'],
      ['/restaurants/{id}/orders/cancel-reasons', 'get'],
      ['/restaurants/{id}/orders/{orderId}/status', 'patch'],
      ['/restaurants/{id}/orders/{orderId}/driver', 'patch'],
      ['/restaurants/{id}/orders/stream', 'get'],
      ['/driver/orders', 'get'],
      ['/driver/orders/{id}', 'get'],
      ['/driver/orders/{id}/status', 'patch'],
      ['/driver/summary', 'get'],
      ['/restaurants/{id}/reviews', 'get'],
      ['/reviews', 'post'],
      ['/reviews/my', 'get'],
      ['/reviews/{id}', 'patch'],
      ['/reviews/{id}', 'delete'],
      ['/reviews/{id}/reply', 'patch'],
      ['/reviews/{id}/reply', 'delete'],
      ['/promos/validate', 'post'],
      ['/payments', 'post'],
      ['/payments/{id}/capture', 'post'],
      ['/payments/{id}/refund', 'post'],
      ['/payments/{id}/refunds', 'get'],
      ['/orders/{orderId}/payments', 'get'],
      ['/notifications/push/config', 'get'],
      ['/notifications/push/subscriptions', 'post'],
      ['/notifications/push/subscriptions', 'delete'],
      ['/admin/overview', 'get'],
      ['/admin/metrics', 'get'],
      ['/admin/metrics/trend', 'get'],
      ['/admin/alerts', 'get'],
      ['/admin/alerts/history', 'get'],
      ['/admin/cancel-reasons', 'get'],
      ['/admin/integrity', 'get'],
      ['/admin/promos', 'get'],
      ['/admin/promos', 'post'],
      ['/admin/promos/{id}', 'patch'],
      ['/admin/promos/{id}/usages', 'get'],
    ];
    for (const [path, method] of expected) {
      expect(doc.paths[P(path)]?.[method]).toBeDefined();
    }
    // Nothing on the controllers that the list above forgot: count operations.
    const opCount = Object.values(doc.paths).reduce(
      (n, item) => n + Object.keys(item).filter((m) => ['get', 'post', 'patch', 'delete'].includes(m)).length,
      0,
    );
    expect(opCount).toBe(expected.length);
  });

  it('declares the bearer scheme and applies it exactly where guards do', () => {
    expect(doc.components?.securitySchemes?.bearer).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
    // Protected:
    for (const [path, method] of [
      ['/auth/me', 'get'],
      ['/auth/logout', 'post'],
      ['/users/me', 'patch'],
      ['/users/me/notification-settings', 'get'],
      ['/users/me/notification-settings', 'patch'],
      ['/users/me', 'delete'],
      ['/users/me/export', 'get'],
      ['/orders/my', 'get'],
      ['/orders/ops/cancel-stale', 'post'],
      ['/orders/ops/restock-repair', 'post'],
      ['/orders/{id}/status', 'patch'],
      ['/orders/{id}/claim', 'post'],
      ['/restaurants/{id}/orders', 'get'],
      ['/restaurants/{id}/orders/analytics', 'get'],
      ['/restaurants/{id}/orders/cancel-reasons', 'get'],
      ['/restaurants/{id}/orders/stream', 'get'],
      ['/restaurants/{id}/orders/{orderId}/driver', 'patch'],
      ['/driver/orders', 'get'],
      ['/driver/orders/{id}', 'get'],
      ['/driver/orders/{id}/status', 'patch'],
      ['/driver/summary', 'get'],
      ['/reviews', 'post'],
      ['/reviews/{id}/reply', 'patch'],
      ['/reviews/{id}/reply', 'delete'],
      ['/menu/items/{id}', 'delete'],
      ['/menu/items/{id}/image-upload', 'post'],
      // Phase 15 #3: pay/capture/list ride the PaymentAccessGuard ladder —
      // bearer is ONE door (anonymous without any rt still 401s at the
      // guard); the doc no longer REQUIRES the header on these three.
      ['/payments/{id}/refund', 'post'],
      ['/notifications/push/subscriptions', 'post'],
      ['/notifications/push/subscriptions', 'delete'],
      ['/admin/overview', 'get'],
      ['/admin/metrics', 'get'],
      ['/admin/metrics/trend', 'get'],
      ['/admin/alerts', 'get'],
      ['/admin/alerts/history', 'get'],
      ['/admin/cancel-reasons', 'get'],
      ['/admin/integrity', 'get'],
      ['/admin/promos', 'get'],
      ['/admin/promos', 'post'],
      ['/admin/promos/{id}', 'patch'],
      ['/admin/promos/{id}/usages', 'get'],
      ['/restaurants/{id}/hours', 'patch'],
      ['/restaurants/{id}/metrics', 'get'],
      ['/restaurants/{id}/payouts', 'get'],
      ['/restaurants/{id}/payouts/close', 'post'],
      ['/restaurants/{id}/payouts/commission', 'patch'],
      ['/menu/items/{itemId}/options/groups', 'post'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'patch'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'delete'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices', 'post'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'patch'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'delete'],
    ] as Array<[string, string]>) {
      const op = doc.paths[P(path)]?.[method];
      const security = op.security ?? [];
      expect(security.some((s: any) => 'bearer' in s)).toBe(true);
    }
    // Deliberately public (no Authorization required):
    for (const [path, method] of [
      ['/restaurants', 'get'],
      ['/restaurants/pins', 'get'],
      ['/search', 'get'],
      ['/orders', 'post'], // optional auth: guest checkout
      ['/promos/validate', 'post'],
      // Phase 15 #3: the pay ladder gained the magic-link `rt` rung, so
      // these three money reads/writes no longer REQUIRE the header — the
      // anonymous arm without any rt still answers 401 (guard), denials
      // the canonical 404 (service ladder).
      ['/payments', 'post'],
      ['/payments/{id}/capture', 'post'],
      ['/orders/{orderId}/payments', 'get'],
      // Phase 38 #4: the refund LEDGER joined the ladder family — the doc
      // no longer REQUIRES the header (contactEmail/rt unlock it too); an
      // anonymous caller without any proof still answers 401 at the guard.
      ['/payments/{id}/refunds', 'get'],
      ['/restaurants/{id}/reviews', 'get'],
      ['/health', 'get'],
      ['/notifications/push/config', 'get'],
    ] as Array<[string, string]>) {
      const op = doc.paths[P(path)]?.[method];
      const security = op.security ?? [];
      expect(security.some((s: any) => 'bearer' in s)).toBe(false);
    }
  });

  it('carries DTO contracts in component schemas', () => {
    const schemas = doc.components?.schemas ?? {};
    // Required flags come from "not @IsOptional":
    expect(schemas['CreateOrderDto']).toMatchObject({
      required: expect.arrayContaining(['restaurantId', 'items']),
    });
    expect(schemas['CreateMenuItemDto']).toMatchObject({
      required: expect.arrayContaining(['name', 'priceCents']),
    });
    // Money documented as integer cents with the validator bounds:
    expect((schemas['CreateMenuItemDto'] as any)?.properties?.priceCents).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 10000000,
    });
    expect(schemas['CreateMenuImageUploadDto']).toMatchObject({
      required: expect.arrayContaining(['contentType', 'sizeBytes']),
    });
    expect((schemas['CreateMenuImageUploadDto'] as any)?.properties).toMatchObject({
      contentType: { enum: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'] },
      sizeBytes: { type: 'integer', minimum: 1, maximum: 5242880 },
    });
    expect(schemas['AssignDriverDto']).toMatchObject({ required: ['driverId'] });
    expect((schemas['AssignDriverDto'] as any)?.properties?.driverId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(schemas['DeleteAccountDto']).toMatchObject({
      required: expect.arrayContaining(['password', 'confirmation']),
    });
    // Open-hours schedule replacement: days is REQUIRED (PUT semantics).
    expect(schemas['UpdateRestaurantHoursDto']).toMatchObject({
      required: expect.arrayContaining(['days']),
    });
    expect((schemas['DeleteAccountDto'] as any)?.properties?.confirmation).toMatchObject({
      enum: ['DELETE'],
    });
    // The status enum is a shared component with all 6 values:
    expect(schemas['OrderStatus']).toMatchObject({
      enum: ['pending', 'confirmed', 'preparing', 'delivering', 'completed', 'cancelled'],
    });
    // Nullable string union must stay a string (would infer Object otherwise):
    expect((schemas['CreateReviewDto'] as any)?.properties?.comment).toMatchObject({
      type: 'string',
      nullable: true,
    });
    // Nested line items reference the item schema:
    expect((schemas['CreateOrderDto'] as any)?.properties?.items).toBeDefined();
  });

  it('types the success response of every operation', () => {
    // (path, method, http code, expected shape) — codes follow the REAL Nest
    // defaults (POST = 201 unless the controller pins @HttpCode(200)), so a
    // future status change must be an explicit decision reflected here.
    const SUCCESS: Array<[string, string, number, string]> = [
      ['/health', 'get', 200, 'ref:HealthResponse'],
      ['/auth/register', 'post', 201, 'ref:SessionResponse'],
      ['/auth/login', 'post', 201, 'ref:SessionResponse'],
      ['/auth/refresh', 'post', 200, 'ref:SessionResponse'],
      ['/auth/logout', 'post', 200, 'ref:LogoutResponse'],
      ['/auth/me', 'get', 200, 'ref:SafeUserResponse'],
      ['/users/me', 'patch', 200, 'ref:SafeUserResponse'],
      ['/users/me/notification-settings', 'get', 200, 'ref:NotificationSettingsResponse'],
      ['/users/me/notification-settings', 'patch', 200, 'ref:NotificationSettingsResponse'],
      ['/users/me', 'delete', 200, 'ref:AccountDeleteResponse'],
      ['/users/me/export', 'get', 200, 'ref:AccountDataExportResponse'],
      ['/users/me/favorites', 'get', 200, 'ref:FavoriteListResponse'],
      ['/users/me/favorites', 'post', 200, 'ref:FavoriteAddResponse'],
      ['/users/me/favorites/{menuItemId}', 'delete', 200, 'ref:RemovedResponse'],
      ['/users/me/addresses', 'get', 200, 'ref:AddressListResponse'],
      ['/users/me/addresses', 'post', 201, 'ref:AddressItemResponse'],
      ['/users/me/addresses/{id}', 'patch', 200, 'ref:AddressItemResponse'],
      ['/users/me/addresses/{id}', 'delete', 200, 'ref:AddressRemoveResponse'],
      ['/users/me/addresses/{id}/default', 'post', 200, 'ref:AddressDefaultResponse'],
      ['/cities', 'get', 200, 'array:CityResponse'],
      ['/restaurants', 'get', 200, 'ref:PaginatedRestaurantsResponse'],
      ['/restaurants', 'post', 201, 'ref:RestaurantResponse'],
      ['/restaurants/meta/cuisines', 'get', 200, 'strArray'],
      ['/restaurants/mine', 'get', 200, 'array:RestaurantResponse'],
      ['/restaurants/pins', 'get', 200, 'ref:RestaurantPinsResponse'],
      ['/restaurants/{id}', 'get', 200, 'ref:RestaurantWithMenuResponse'],
      ['/restaurants/{id}', 'patch', 200, 'ref:RestaurantResponse'],
      ['/restaurants/{id}/hours', 'patch', 200, 'ref:RestaurantHoursViewResponse'],
      ['/restaurants/{id}/metrics', 'get', 200, 'ref:RestaurantMetricsResponse'],
      ['/restaurants/{id}/payouts', 'get', 200, 'ref:PayoutListResponse'],
      ['/restaurants/{id}/payouts/close', 'post', 201, 'ref:RestaurantPayoutResponse'],
      ['/restaurants/{id}/payouts/commission', 'patch', 200, 'ref:CommissionResponse'],
      ['/restaurants/{restaurantId}/menu', 'get', 200, 'array:MenuItemResponse'],
      ['/restaurants/{restaurantId}/menu', 'post', 201, 'ref:MenuItemResponse'],
      ['/menu/items/{id}', 'patch', 200, 'ref:MenuItemResponse'],
      ['/menu/items/{id}/availability', 'patch', 200, 'ref:MenuItemResponse'],
      ['/menu/items/{id}/image-upload', 'post', 201, 'ref:MenuImageUploadResponse'],
      ['/menu/items/{id}', 'delete', 200, 'ref:MenuItemResponse'],
      ['/menu/items/{itemId}/options/groups', 'post', 201, 'ref:MenuOptionGroupResponse'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'patch', 200, 'ref:MenuOptionGroupResponse'],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'delete', 200, 'ref:MenuOptionGroupResponse'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices', 'post', 201, 'ref:MenuOptionChoiceResponse'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'patch', 200, 'ref:MenuOptionChoiceResponse'],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'delete', 200, 'ref:MenuOptionChoiceResponse'],
      ['/orders', 'post', 201, 'ref:OrderResponse'],
      ['/orders/my', 'get', 200, 'ref:PaginatedOrdersResponse'],
      ['/orders/ops/cancel-stale', 'post', 200, 'ref:CancelStaleResponse'],
      ['/orders/ops/restock-repair', 'post', 200, 'ref:RestockRepairResponse'],
      ['/orders/{id}', 'get', 200, 'ref:OrderResponse'],
      ['/orders/{id}/buy-again-plan', 'get', 200, 'ref:BuyAgainPlanResponse'],
      ['/orders/{id}/cancel', 'post', 201, 'ref:OrderResponse'],
      ['/orders/{id}/claim', 'post', 200, 'ref:ClaimOrderResponse'],
      ['/orders/{id}/next-statuses', 'get', 200, 'ref:NextStatusesResponse'],
      ['/orders/{id}/status', 'patch', 200, 'ref:OrderResponse'],
      ['/restaurants/{id}/orders', 'get', 200, 'ref:OwnerInboxResponse'],
      ['/restaurants/{id}/orders/analytics', 'get', 200, 'ref:OwnerAnalyticsResponse'],
      ['/restaurants/{id}/orders/cancel-reasons', 'get', 200, 'ref:CancelReasonRollupResponse'],
      ['/restaurants/{id}/orders/{orderId}/status', 'patch', 200, 'ref:OrderResponse'],
      ['/restaurants/{id}/orders/{orderId}/driver', 'patch', 200, 'ref:OrderResponse'],
      ['/restaurants/{id}/orders/stream', 'get', 200, 'sse'],
      ['/driver/orders', 'get', 200, 'ref:PaginatedOrdersResponse'],
      ['/driver/orders/{id}', 'get', 200, 'ref:OrderResponse'],
      ['/driver/orders/{id}/status', 'patch', 200, 'ref:OrderResponse'],
      ['/driver/summary', 'get', 200, 'ref:DriverSummaryResponse'],
      ['/restaurants/{id}/reviews', 'get', 200, 'ref:ReviewFeedResponse'],
      ['/reviews', 'post', 201, 'ref:ReviewWriteResponse'],
      ['/reviews/my', 'get', 200, 'ref:ReviewListResponse'],
      ['/reviews/{id}', 'patch', 200, 'ref:ReviewWriteResponse'],
      ['/reviews/{id}', 'delete', 200, 'ref:ReviewRemoveResponse'],
      ['/reviews/{id}/reply', 'patch', 200, 'ref:ReviewReplyResponse'],
      ['/reviews/{id}/reply', 'delete', 200, 'ref:ReviewReplyResponse'],
      ['/promos/validate', 'post', 201, 'oneOf2'],
      ['/payments', 'post', 201, 'ref:PaymentResponse'],
      ['/payments/{id}/capture', 'post', 200, 'ref:PaymentResponse'],
      ['/payments/{id}/refund', 'post', 200, 'ref:PaymentResponse'],
      ['/payments/{id}/refunds', 'get', 200, 'array:PaymentRefundResponse'],
      ['/orders/{orderId}/payments', 'get', 200, 'array:PaymentResponse'],
      ['/notifications/push/config', 'get', 200, 'ref:PushConfigResponse'],
      ['/notifications/push/subscriptions', 'post', 200, 'ref:PushSubscriptionResponse'],
      ['/notifications/push/subscriptions', 'delete', 200, 'ref:PushUnsubscribeResponse'],
      ['/admin/overview', 'get', 200, 'ref:AdminOverviewResponse'],
      ['/admin/metrics', 'get', 200, 'ref:AdminMetricsSnapshotResponse'],
      ['/admin/metrics/trend', 'get', 200, 'ref:AdminMetricsTrendResponse'],
      ['/admin/alerts', 'get', 200, 'ref:AdminAlertsReportResponse'],
      ['/admin/alerts/history', 'get', 200, 'ref:AdminAlertsHistoryResponse'],
      ['/admin/cancel-reasons', 'get', 200, 'ref:CancelReasonRollupResponse'],
      ['/admin/integrity', 'get', 200, 'ref:AdminIntegrityReportResponse'],
      ['/admin/promos', 'get', 200, 'ref:AdminPromoListResponse'],
      ['/admin/promos', 'post', 201, 'ref:AdminPromoResponse'],
      ['/admin/promos/{id}', 'patch', 200, 'ref:AdminPromoResponse'],
      ['/admin/promos/{id}/usages', 'get', 200, 'ref:PromoUsageListResponse'],
      ['/search', 'get', 200, 'ref:SearchResultsResponse'],
    ];
    expect(SUCCESS.length).toBe(92);
    for (const [path, method, code, kind] of SUCCESS) {
      const res = doc.paths[P(path)]?.[method]?.responses?.[String(code)];
      if (!res) throw new Error(`${method} ${path}: no ${code} response documented`);
      const contentTypes = Object.keys(res.content ?? {});
      if (kind === 'sse') {
        expect(contentTypes).toEqual(['text/event-stream']);
        continue;
      }
      expect(contentTypes).toEqual(['application/json']);
      const schema = res.content['application/json'].schema;
      if (kind.startsWith('ref:')) {
        expect(schema?.$ref).toBe(`#/components/schemas/${kind.slice(4)}`);
      } else if (kind.startsWith('array:')) {
        expect(schema?.type).toBe('array');
        expect(schema?.items?.$ref).toBe(`#/components/schemas/${kind.slice(6)}`);
      } else if (kind === 'strArray') {
        expect(schema?.type).toBe('array');
        expect(schema?.items).toMatchObject({ type: 'string' });
      } else if (kind === 'oneOf2') {
        expect(schema?.oneOf).toHaveLength(2);
        expect(schema.oneOf.map((r: any) => r.$ref)).toEqual([
          '#/components/schemas/PromoValidResponse',
          '#/components/schemas/PromoInvalidResponse',
        ]);
      }
    }
  });

  it('documents the error envelope on the routes that actually fail with it', () => {
    // Codes mirror the service/guard code paths (see DEVLOG session 28 notes).
    const ERRORS: Array<[string, string, number[]]> = [
      ['/auth/register', 'post', [400, 409, 429]],
      ['/auth/login', 'post', [400, 401, 429]],
      ['/auth/refresh', 'post', [400, 401, 429]],
      ['/auth/logout', 'post', [401]],
      ['/auth/me', 'get', [401]],
      ['/users/me', 'patch', [400, 401, 404]],
      ['/users/me/notification-settings', 'get', [401, 404]],
      ['/users/me/notification-settings', 'patch', [400, 401, 404]],
      ['/users/me', 'delete', [400, 401, 404, 409]],
      ['/users/me/export', 'get', [401, 404]],
      ['/users/me/favorites', 'get', [401]],
      ['/users/me/favorites', 'post', [400, 401, 404]],
      ['/users/me/favorites/{menuItemId}', 'delete', [400, 401]],
      ['/users/me/addresses', 'get', [401]],
      ['/users/me/addresses', 'post', [400, 401]],
      ['/users/me/addresses/{id}', 'patch', [400, 401, 404]],
      ['/users/me/addresses/{id}', 'delete', [400, 401]],
      ['/users/me/addresses/{id}/default', 'post', [400, 401, 404]],
      ['/restaurants', 'post', [400, 401, 403]],
      ['/restaurants/mine', 'get', [401, 403]],
      ['/restaurants/{id}', 'get', [400, 404]],
      ['/restaurants/{id}', 'patch', [400, 401, 403, 404]],
      ['/restaurants/{id}/hours', 'patch', [400, 401, 403, 404]],
      ['/restaurants/{restaurantId}/menu', 'get', [400]],
      ['/restaurants/{restaurantId}/menu', 'post', [400, 401, 403, 404]],
      ['/menu/items/{id}', 'patch', [400, 401, 403, 404]],
      ['/menu/items/{id}/availability', 'patch', [400, 401, 403, 404]],
      ['/menu/items/{id}/image-upload', 'post', [400, 401, 403, 404, 503]],
      ['/menu/items/{id}', 'delete', [400, 401, 403, 404]],
      ['/orders', 'post', [400, 404, 429]],
      ['/orders/my', 'get', [401]],
      ['/orders/ops/cancel-stale', 'post', [400, 401, 403]],
      ['/orders/ops/restock-repair', 'post', [400, 401, 403]],
      ['/orders/{id}', 'get', [400, 404]],
      ['/orders/{id}/buy-again-plan', 'get', [400, 404]],
      ['/orders/{id}/cancel', 'post', [400, 401, 404, 429]],
      ['/orders/{id}/claim', 'post', [400, 401, 404, 429]],
      ['/orders/{id}/next-statuses', 'get', [400, 404]],
      ['/orders/{id}/status', 'patch', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders/analytics', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders/cancel-reasons', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders/{orderId}/status', 'patch', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders/{orderId}/driver', 'patch', [400, 401, 403, 404]],
      ['/restaurants/{id}/orders/stream', 'get', [400, 401, 403, 404]],
      ['/driver/orders', 'get', [400, 401, 403]],
      ['/driver/orders/{id}', 'get', [400, 401, 403, 404]],
      ['/driver/orders/{id}/status', 'patch', [400, 401, 403, 404]],
      ['/driver/summary', 'get', [401, 403]],
      ['/restaurants/{id}/reviews', 'get', [400, 404]],
      ['/reviews', 'post', [400, 401, 404, 409]],
      ['/reviews/my', 'get', [401]],
      ['/reviews/{id}', 'patch', [400, 401, 404]],
      ['/reviews/{id}', 'delete', [400, 401]],
      ['/reviews/{id}/reply', 'patch', [400, 401, 403, 404]],
      ['/reviews/{id}/reply', 'delete', [400, 401, 403, 404]],
      ['/promos/validate', 'post', [400]],
      ['/payments', 'post', [400, 401, 404, 409, 429, 502]],
      ['/payments/{id}/capture', 'post', [400, 401, 404, 409, 429]],
      ['/payments/{id}/refund', 'post', [400, 401, 403, 404, 409, 429, 501, 502]],
      ['/payments/{id}/refunds', 'get', [400, 401, 404]],
      ['/orders/{orderId}/payments', 'get', [400, 401, 404]],
      ['/notifications/push/subscriptions', 'post', [400, 401]],
      ['/notifications/push/subscriptions', 'delete', [400, 401]],
      ['/admin/overview', 'get', [401, 403]],
      ['/admin/metrics', 'get', [401, 403]],
      ['/admin/metrics/trend', 'get', [401, 403]],
      ['/admin/alerts', 'get', [401, 403]],
      ['/admin/alerts/history', 'get', [400, 401, 403]],
      ['/admin/cancel-reasons', 'get', [400, 401, 403]],
      ['/admin/integrity', 'get', [401, 403]],
      ['/admin/promos', 'get', [401, 403]],
      ['/admin/promos', 'post', [400, 401, 403, 409]],
      ['/admin/promos/{id}', 'patch', [400, 401, 403, 404, 409]],
      ['/admin/promos/{id}/usages', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/metrics', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/payouts', 'get', [400, 401, 403, 404]],
      ['/restaurants/{id}/payouts/close', 'post', [400, 401, 403, 404, 409]],
      ['/restaurants/{id}/payouts/commission', 'patch', [400, 401, 403, 404]],
      ['/search', 'get', [400]],
      ['/menu/items/{itemId}/options/groups', 'post', [400, 401, 403, 404]],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'patch', [400, 401, 403, 404]],
      ['/menu/items/{itemId}/options/groups/{groupId}', 'delete', [400, 401, 403, 404]],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices', 'post', [400, 401, 403, 404]],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'patch', [400, 401, 403, 404]],
      ['/menu/items/{itemId}/options/groups/{groupId}/choices/{choiceId}', 'delete', [400, 401, 403, 404]],
    ];
    for (const [path, method, codes] of ERRORS) {
      const responses = doc.paths[P(path)]?.[method]?.responses ?? {};
      for (const code of codes) {
        const res = responses[String(code)];
        if (!res) throw new Error(`${method} ${path}: must document ${code}`);
        expect(res.content['application/json'].schema?.$ref).toBe(
          '#/components/schemas/ErrorResponse',
        );
      }
    }
    // And EVERY documented non-2xx anywhere uses the same envelope component.
    for (const item of Object.values(doc.paths)) {
      for (const [method, op] of Object.entries(item)) {
        if (!['get', 'post', 'patch', 'delete'].includes(method)) continue;
        for (const [code, res] of Object.entries((op as any).responses ?? {})) {
          if (Number(code) < 400) continue;
          expect((res as any).content['application/json'].schema.$ref).toMatch(/ErrorResponse$/);
        }
      }
    }
  });

  it('shapes the response component schemas honestly (cents, nullability, no leaks)', () => {
    const schemas = doc.components?.schemas ?? {};
    const props = (n: string) => (schemas[n] as any)?.properties ?? {};
    const required = (n: string) => (schemas[n] as any)?.required ?? [];
    // @nestjs/swagger 11 wraps nested-model properties in an allOf one-liner;
    // accept both shapes so the contract (which model) is what's asserted.
    const refOf = (prop: any): string => prop?.$ref ?? prop?.allOf?.[0]?.$ref;

    // Envelope: { error: { code, message, details } } — details nullable.
    expect(required('ErrorResponse')).toContain('error');
    expect(refOf(props('ErrorResponse').error)).toBe('#/components/schemas/ErrorBodyResponse');
    expect(required('ErrorBodyResponse').sort()).toEqual(['code', 'details', 'message']);
    expect(props('ErrorBodyResponse').details.nullable).toBe(true);

    // The safe user is the ALLOWLIST — a new sensitive column must never ride
    // along, so assert the exact field set.
    expect(Object.keys(props('SafeUserResponse')).sort()).toEqual(
      ['address', 'createdAt', 'email', 'id', 'name', 'phone', 'role', 'updatedAt'].sort(),
    );
    expect(props('SafeUserResponse').role.enum).toEqual(['customer', 'owner', 'admin', 'driver']);

    expect(Object.keys(props('AccountDataExportResponse')).sort()).toEqual(
      [
        'addresses',
        'driverAssignments',
        'favorites',
        'generatedAt',
        'notificationSettings',
        'orders',
        'ownedRestaurants',
        'paymentsMade',
        'profile',
        'pushSubscriptions',
        'refundsIssued',
        'reviews',
        'schemaVersion',
        'sessions',
      ].sort(),
    );
    expect(Object.keys(props('AccountSessionExportResponse')).sort()).toEqual(
      ['createdAt', 'expiresAt', 'id', 'revokedAt'].sort(),
    );
    expect(Object.keys(props('AccountPushSubscriptionExportResponse')).sort()).toEqual(
      ['createdAt', 'endpoint', 'id', 'updatedAt'].sort(),
    );
    expect(props('AccountSessionExportResponse').tokenHash).toBeUndefined();
    expect(props('AccountPushSubscriptionExportResponse').p256dh).toBeUndefined();
    expect(props('AccountPushSubscriptionExportResponse').auth).toBeUndefined();

    // Session: token pair + nested safe user; money-free integer expiry.
    expect(refOf(props('SessionResponse').user)).toBe('#/components/schemas/SafeUserResponse');
    expect(props('SessionResponse').expires_in.type).toBe('integer');
    expect(props('SessionResponse').refresh_expires_at.format).toBe('date-time');

    // Money fields are integer cents across every model that carries them.
    for (const [name, field] of [
      ['OrderResponse', 'totalCents'],
      ['OrderResponse', 'subtotalCents'],
      ['OrderResponse', 'discountCents'],
      ['OrderResponse', 'deliveryFeeCents'],
      ['OrderItemResponse', 'unitPriceCents'],
      ['MenuItemResponse', 'priceCents'],
      ['RestaurantResponse', 'deliveryFeeCents'],
      ['RestaurantResponse', 'minOrderCents'],
      ['PromoValidResponse', 'discountCents'],
      ['PaymentResponse', 'amountCents'],
      ['PaymentResponse', 'refundedCents'],
      ['AdminOrderRowResponse', 'totalCents'],
    ] as Array<[string, string]>) {
      if (props(name)[field]?.type !== 'integer') throw new Error(`${name}.${field} must be integer cents`);
    }
    // Display ratings are NOT money — float by design.
    expect(props('RestaurantResponse').rating.type).toBe('number');
    expect(props('ReviewRowResponse').rating).toMatchObject({ type: 'integer', minimum: 1, maximum: 5 });

    // Nullable timestamps/strings on the order snapshot.
    for (const f of ['promoCode', 'confirmedAt', 'cancelledAt']) {
      expect(props('OrderResponse')[f].nullable).toBe(true);
      expect(props('OrderResponse')[f].type).toBe('string');
    }
    expect(props('OrderResponse').driverId).toMatchObject({
      type: 'string',
      format: 'uuid',
      nullable: true,
    });
    expect(props('OrderResponse').items).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/OrderItemResponse' },
    });
    // restaurant is embedded only on SOME reads, so it must stay optional.
    expect(required('OrderResponse')).not.toContain('restaurant');
    expect(refOf(props('OrderResponse').restaurant)).toBe('#/components/schemas/RestaurantResponse');

    // Paging envelopes carry the full contract; inbox adds the counts map.
    expect(required('PaginatedOrdersResponse').sort()).toEqual(['items', 'limit', 'page', 'total']);
    expect(refOf(props('OwnerInboxResponse').counts)).toBe('#/components/schemas/OrderStatusCountsResponse');
    expect(Object.keys(props('OrderStatusCountsResponse')).sort()).toEqual(
      ['cancelled', 'completed', 'confirmed', 'delivering', 'pending', 'preparing'],
    );
    expect(required('OwnerAnalyticsResponse').sort()).toEqual(
      ['completedOrderCount', 'grossRevenueCents', 'hourly', 'peakHourUtc'].sort(),
    );
    expect(props('OwnerAnalyticsResponse').grossRevenueCents.type).toBe('integer');
    expect(props('OwnerAnalyticsResponse').completedOrderCount.type).toBe('integer');
    expect(props('OwnerAnalyticsResponse').peakHourUtc).toMatchObject({
      type: 'integer',
      nullable: true,
      minimum: 0,
      maximum: 23,
    });
    expect(props('OwnerAnalyticsResponse').hourly).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/OwnerAnalyticsHourResponse' },
    });
    expect(props('OwnerAnalyticsHourResponse').hourUtc).toMatchObject({
      type: 'integer',
      minimum: 0,
      maximum: 23,
    });
    expect(props('OwnerAnalyticsHourResponse').completedOrderCount.type).toBe('integer');
    // Cancel-reason rollup (Phase 26 #1): the shared rollup model both
    // rungs document, with the honest NULL bucket.
    expect(required('CancelReasonRollupResponse').sort()).toEqual(
      ['cancelledTotal', 'items', 'windowDays'].sort(),
    );
    expect(props('CancelReasonRollupResponse').windowDays).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 365,
    });
    expect(props('CancelReasonRollupResponse').cancelledTotal.type).toBe('integer');
    expect(props('CancelReasonRollupResponse').items).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/CancelReasonRollupItemResponse' },
    });
    expect(props('CancelReasonRollupItemResponse').code.nullable).toBe(true);
    // enum + enumName emits the allOf $ref shape (session 119 note): the
    // component is the SAME OrderCancelReason the write DTOs and the DB
    // CHECK share — pin the full domain explicitly against this model too.
    expect(refOf(props('CancelReasonRollupItemResponse').code)).toBe(
      '#/components/schemas/OrderCancelReason',
    );
    expect([...(schemas['OrderCancelReason'] as any).enum]).toEqual([
      'customer_request',
      'out_of_stock',
      'restaurant_closed',
      'payment_failed',
      'delivery_issue',
      'suspected_fraud',
      'stale_timeout',
      'other',
    ]);
    expect(props('CancelReasonRollupItemResponse').count).toMatchObject({
      type: 'integer',
      minimum: 1,
    });
    expect(props('CancelReasonRollupItemResponse').lastCancelledAt).toMatchObject({
      type: 'string',
      format: 'date-time',
    });
    // enum + isArray emits an INLINE enum array (values, not a $ref — fine
    // as long as they match the shared OrderStatus component exactly):
    expect(props('NextStatusesResponse').next.type).toBe('array');
    expect([...props('NextStatusesResponse').next.items.enum].sort()).toEqual(
      [...(schemas['OrderStatus'] as any).enum].sort(),
    );

    // Stale-order sweep report: integer counters, ISO cutoff, boolean capped flag.
    expect(required('CancelStaleResponse').sort()).toEqual(
      ['capped', 'cutoff', 'cancelled', 'orders', 'scanned', 'staleMinutes'].sort(),
    );
    expect(props('CancelStaleResponse').staleMinutes.type).toBe('integer');
    expect(props('CancelStaleResponse').cutoff.format).toBe('date-time');
    expect(props('CancelStaleResponse').capped.type).toBe('boolean');
    expect(props('CancelStaleResponse').orders.type).toBe('array');

    // Signed-in receipt claim: the one-counter constant shape (Phase 25 #1).
    expect(required('ClaimOrderResponse')).toEqual(['claimed']);
    expect(props('ClaimOrderResponse').claimed.type).toBe('integer');

    // Restock-repair report: same counter style plus skipped + per-order units.
    expect(required('RestockRepairResponse').sort()).toEqual(
      ['capped', 'cutoff', 'graceMinutes', 'orders', 'repaired', 'scanned', 'skipped'].sort(),
    );
    expect(props('RestockRepairResponse').graceMinutes.type).toBe('integer');
    expect(props('RestockRepairResponse').cutoff.format).toBe('date-time');
    expect(props('RestockRepairResponse').repaired.type).toBe('integer');
    expect(props('RestockRepairResponse').skipped.type).toBe('integer');
    expect(props('RestockRepairResponse').capped.type).toBe('boolean');
    expect(props('RestockRepairResponse').orders.type).toBe('array');

    // Address wrappers: list vs {item} vs {removed, promotedDefaultId?}.
    expect(refOf(props('AddressItemResponse').item)).toBe('#/components/schemas/DeliveryAddressResponse');
    expect(required('AddressRemoveResponse')).toEqual(['removed']);
    expect(props('AddressRemoveResponse').promotedDefaultId).toMatchObject({
      type: 'string',
      format: 'uuid',
    });
    expect(required('AddressRemoveResponse')).not.toContain('promotedDefaultId');

    // Owner replies surface the pairing + never pretend to move the rating.
    expect(props('ReviewRowResponse').reply).toMatchObject({ type: 'string', nullable: true });
    expect(props('ReviewRowResponse').repliedAt).toMatchObject({ type: 'string', format: 'date-time', nullable: true });
    expect(refOf(props('ReviewReplyResponse').review)).toBe('#/components/schemas/ReviewRowResponse');
    expect(props('ReviewReplyResponse').restaurant).toBeUndefined();
    // Review writes echo the recomputed aggregate; deletes make it optional.
    expect(refOf(props('ReviewWriteResponse').restaurant)).toBe('#/components/schemas/RestaurantRatingResponse');
    expect(refOf(props('ReviewRemoveResponse').restaurant)).toBe('#/components/schemas/RestaurantRatingResponse');
    expect(required('ReviewRemoveResponse')).toEqual(['removed']);
    expect(props('ReviewFeedResponse').rating.type).toBe('number');

    // Promo verdicts: valid vs reason enum, registered via oneOf. The reason
    // set covers the expiry + usage-cap gates (Phase 5 "Coupons expiry +
    // usage caps") alongside the original ones.
    expect(props('PromoInvalidResponse').reason.enum.sort()).toEqual(
      [
        'below_min_subtotal',
        'expired',
        'inactive',
        'not_found',
        'not_started',
        'per_user_cap_reached',
        'restaurant_mismatch',
        'total_cap_reached',
      ],
    );
    expect(props('PromoValidResponse').discountType.enum).toEqual(['percent', 'fixed']);
    // The valid verdict carries the redemption window + remaining-cap hints.
    expect(props('PromoValidResponse').expiresAt.format).toBe('date-time');
    expect(props('PromoValidResponse').expiresAt.nullable).toBe(true);
    expect(props('PromoValidResponse').remainingUsages.type).toBe('integer');
    expect(props('PromoUsageRowResponse').discountCents.type).toBe('integer');
    expect(props('AdminPromoResponse').usageCount.type).toBe('integer');
    expect(required('PromoUsageListResponse').sort()).toEqual(['items', 'limit', 'page', 'total']);

    // Phase 20 (session 163): GET /admin/integrity mirrors IntegrityAuditReport
    // from src/ops/integrity.ts — exact field set, and a broken probe stays
    // VISIBLE (count/error nullable pair) instead of masquerading as healthy.
    expect(Object.keys(props('AdminIntegrityReportResponse')).sort()).toEqual(
      ['config', 'generatedAt', 'invariants', 'ok', 'status', 'totalViolations'].sort(),
    );
    expect(props('AdminIntegrityReportResponse').status.enum).toEqual([
      'clean',
      'violations',
      'broken',
    ]);
    expect(Object.keys(props('IntegrityInvariantResultResponse')).sort()).toEqual(
      ['count', 'description', 'error', 'id', 'samples'].sort(),
    );
    expect(props('IntegrityInvariantResultResponse').count.nullable).toBe(true);
    expect(props('IntegrityInvariantResultResponse').error.nullable).toBe(true);
    expect(Object.keys(props('IntegrityConfigResponse')).sort()).toEqual(
      ['restockGraceMinutes', 'sampleCap'].sort(),
    );

    // Favorite rows carry the live dish price and the hearting timestamp.
    expect(props('FavoriteDishResponse').priceCents.type).toBe('integer');
    expect(props('FavoriteDishResponse').favoritedAt.format).toBe('date-time');
    // Session 74: favorites mirror the live stock counter (null = unlimited).
    expect(props('FavoriteDishResponse').stock).toMatchObject({ type: 'integer', nullable: true });
    expect(refOf(props('FavoriteAddResponse').item)).toBe('#/components/schemas/FavoriteDishResponse');

    // RestaurantWithMenu = Restaurant + embedded menuItems.
    expect(props('RestaurantWithMenuResponse').menuItems).toMatchObject({
      type: 'array',
      items: { $ref: '#/components/schemas/MenuItemResponse' },
    });
    expect(props('RestaurantResponse').ownerId).toMatchObject({ type: 'string', format: 'uuid', nullable: true });
    expect(props('RestaurantResponse').cityId).toMatchObject({ type: 'string', format: 'uuid', nullable: true });
    expect(Object.keys(props('CityResponse')).sort()).toEqual(
      ['createdAt', 'id', 'isActive', 'name', 'slug', 'updatedAt'].sort(),
    );

    // Payment rows: terminal-ish lifecycle enum, nullable gateway fields,
    // and clientSecret NOT required (only the fresh-intent 201 carries it).
    expect(props('PaymentResponse').status.enum).toEqual(['pending', 'succeeded', 'failed', 'refunded']);
    expect(props('PaymentResponse').providerRef.nullable).toBe(true);
    expect(props('PaymentResponse').failureReason.nullable).toBe(true);
    expect(props('PaymentResponse').succeededAt.format).toBe('date-time');
    expect(required('PaymentResponse')).not.toContain('clientSecret');
  });

  it('documents query params incl. the explicit sort enum and SSE access_token', () => {
    const list = doc.paths[P('/restaurants')]?.get?.parameters ?? [];
    const byName = Object.fromEntries(list.map((p: any) => [p.name, p]));
    expect(byName['search']).toBeDefined();
    expect(byName['sort']?.schema?.enum).toEqual(['rating', 'deliveryFee', 'newest']);
    expect(byName['page']).toBeDefined();
    expect(byName['limit']).toBeDefined();

    const setStatus = doc.paths[P('/orders/{id}/status')]?.patch?.parameters ?? [];
    const statusParam = setStatus.find((p: any) => p.name === 'status');
    expect((statusParam as any)?.in).toBe('query');

    const stream = doc.paths[P('/restaurants/{id}/orders/stream')]?.get?.parameters ?? [];
    expect(stream.some((p: any) => p.name === 'access_token')).toBe(true);
  });


  it('serves the Swagger UI and the raw JSON at the roadmap contract URLs', async () => {
    const ui = await get(`/${SWAGGER_UI_PATH}`);
    expect(ui.status).toBe(200);
    expect(ui.body).toContain('swagger-ui');

    const json = await get(`/${SWAGGER_JSON_PATH}`);
    expect(json.status).toBe(200);
    const parsed = JSON.parse(json.body);
    expect(parsed.openapi).toMatch(/^3\./);
    expect(parsed.info.title).toBe('FoodOrder API');
    // No explicit servers: the served JSON carries an empty array, so the UI
    // uses the page origin - correct because document paths already start
    // with /api (any servers entry would double the prefix).
    expect(parsed.servers).toEqual([]);
    expect(parsed.paths['/api/auth/login'].post).toBeDefined();
  });

  it('groups every operation under a declared tag', () => {
    const declared = new Set((doc.tags ?? []).map((t) => t.name));
    expect([...declared].sort()).toEqual([...SWAGGER_TAGS].sort());
    for (const item of Object.values(doc.paths)) {
      for (const [method, op] of Object.entries(item)) {
        if (!['get', 'post', 'patch', 'delete'].includes(method)) continue;
        const tags = (op as any).tags;
        expect(Array.isArray(tags) && tags.length).toBeGreaterThan(0);
        for (const t of tags) expect(declared.has(t)).toBe(true);
      }
    }
  });
});

