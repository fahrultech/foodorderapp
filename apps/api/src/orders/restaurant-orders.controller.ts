import {
  Controller,
  Body,
  Get,
  MessageEvent,
  Patch,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { UuidParam } from '../common/uuid';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiError,
  CancelReasonRollupResponse,
  OrderResponse,
  OwnerAnalyticsResponse,
  OwnerInboxResponse,
} from '../common/swagger-response-models';
import { Observable, filter, map, merge, of, timer } from 'rxjs';
import { OrdersService } from './orders.service';
import {
  ORDER_STREAM_HEARTBEAT_MS,
  OrderEventsService,
} from './order-events.service';
import { ListMyOrdersDto } from './dto/list-my-orders.dto';
import { SetOrderStatusDto } from './dto/set-order-status.dto';
import { CancelReasonDto } from './dto/cancel-reason.dto';
import { CancelReasonWindowDto } from './dto/cancel-reason-window.dto';
import { AssignDriverDto } from './dto/assign-driver.dto';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { SseJwtAuthGuard } from '../common/sse-jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { UserRole } from '../users/user.entity';

/**
 * Owner portal routes under /api/restaurants/:id/orders — the orders inbox
 * behind the /dashboard page plus its status actions (accept/start/deliver/
 * complete/cancel). Lives in OrdersModule (which already imports
 * RestaurantsModule) so there is no module cycle; the route shape follows the
 * REST resource, not the module layout. Ownership is enforced in
 * OrdersService (admins bypass): the restaurant must belong to the caller and
 * the order must belong to the restaurant in the path.
 */
@Controller('restaurants/:id/orders')
@ApiTags('orders')
export class RestaurantOrdersController {
  constructor(
    private readonly service: OrdersService,
    private readonly events: OrderEventsService,
  ) {}

  @Get('analytics')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Owner analytics: completed revenue and hourly demand',
    description:
      'OWNER required (admins bypass). All-time COMPLETED orders only. Demand buckets use the UTC createdAt hour; the earliest hour wins peak ties.',
  })
  @ApiOkResponse({ type: OwnerAnalyticsResponse })
  @ApiError(400, 'Malformed (non-UUID) restaurant id.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER, or the restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  analytics(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.service.analyticsForRestaurant(id, { sub: user.sub, role: user.role });
  }

  @Get('cancel-reasons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Owner cancel-reason rollup: cancelled orders grouped by reason code',
    description:
      'OWNER required (admins bypass). ONE batched GROUP BY over this restaurant\'s CANCELLED orders whose cancelledAt falls inside the window (default 30 days, 1..365). NULL code = a cancel with no recorded reason, kept as its own honest bucket; items order by count DESC, code ASC (NULL last among ties). Rows without cancelledAt can never be windowed and are excluded.',
  })
  @ApiOkResponse({ type: CancelReasonRollupResponse })
  @ApiError(400, 'Malformed (non-UUID) restaurant id, or days not an integer in 1..365.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER, or the restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  cancelReasons(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
    @Query() query: CancelReasonWindowDto,
  ) {
    return this.service.cancelReasonsForRestaurant(
      id,
      { sub: user.sub, role: user.role },
      query,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Owner inbox: orders of my restaurant (status filter + paging)', description: 'OWNER required (admins bypass). Unknown restaurant or one not owned by the caller answers 404/403. Same ListMyOrdersDto query contract as /orders/my.' })
  @ApiOkResponse({ type: OwnerInboxResponse })
  @ApiError(400, 'Malformed (non-UUID) restaurant id.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  list(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
    @Query() query: ListMyOrdersDto,
  ) {
    return this.service.findForRestaurant(id, { sub: user.sub, role: user.role }, query);
  }

  /** Owner/admin assigns or clears a courier on a nonterminal scoped order. */
  @Patch(':orderId/driver')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'orderId', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Owner: assign or unassign a driver',
    description:
      'OWNER required (admins bypass). Body driverId must identify a DRIVER-role user; explicit null unassigns. Completed/cancelled orders cannot change assignment.',
  })
  @ApiOkResponse({ type: OrderResponse })
  @ApiError(400, 'Malformed path id/body, target is not a DRIVER, or order is terminal.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER, or restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant/order, or order does not belong to the path restaurant.')
  assignDriver(
    @UuidParam('id') id: string,
    @UuidParam('orderId') orderId: string,
    @CurrentUser() user: any,
    @Body() dto: AssignDriverDto,
  ) {
    return this.service.assignDriverForRestaurant(
      id,
      orderId,
      dto.driverId,
      { sub: user.sub, role: user.role },
    );
  }

  /**
   * Owner status action. `status` is a query param like the generic
   * /orders/:id/status route, validated against the OrderStatus enum by DTO.
   * Same OWNER role gate as the inbox: customer tokens get 403 from
   * RolesGuard, admin tokens pass it and rely on the service-side ownership
   * bypass (admins may action any restaurant's orders).
   */
  @Patch(':orderId/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiParam({ name: 'orderId', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Owner: move one of my restaurant\u2019s orders (accept/start/deliver/complete/cancel)', description: '`status` is a QUERY param validated against the OrderStatus enum (junk → 400 before touching the DB); illegal transitions of a valid status also answer 400. Optional JSON body `{reasonCode?, reasonText?}` records a cancel reason (roadmap Phase 20), only legal with status=cancelled. Customer tokens get 403 from RolesGuard; admins pass and rely on the service-side ownership bypass.' })
  @ApiOkResponse({ type: OrderResponse })
  @ApiBody({ type: CancelReasonDto, required: false })
  @ApiError(400, 'Junk status value (enum validation), illegal transition, a reason body on a non-cancel target, or a path id that is not a UUID.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER (admins bypass).')
  @ApiError(404, 'Unknown restaurant/order, or an order that does not belong to this restaurant.')
  setStatus(
    @UuidParam('id') id: string,
    @UuidParam('orderId') orderId: string,
    @CurrentUser() user: any,
    @Query() dto: SetOrderStatusDto,
    @Body() reason?: CancelReasonDto,
  ) {
    return this.service.setStatusForRestaurant(
      id,
      orderId,
      dto.status,
      { sub: user.sub, role: user.role, email: user.email },
      reason,
    );
  }

  /**
   * Live order stream (Phase 2 item "SSE"): GET /restaurants/:id/orders/stream
   * — a server-sent-events channel the owner dashboard subscribes to so new
   * orders and status changes push in (~1s) instead of waiting on the 10s
   * poll. Contract:
   *
   *   event: hello          { restaurantId, serverTime }            — once, on connect
   *   event: order.created  { orderId, code, status }               — any new order
   *   event: order.updated  { orderId, code, status }               — any status move
   *   event: ping           { serverTime }                          — every 15s keep-alive
   *
   * Events are TRIGGER-ONLY: the payload identifies the change but carries no
   * inbox data — the dashboard refetches `GET /restaurants/:id/orders` to get
   * the truth, so a dropped/malformed event costs latency, never correctness.
   * Live-only (no replay): a gap between connect and last poll is covered by
   * the immediate catch-up fetch the client runs on `hello`.
   *
   * Guards: SseJwtAuthGuard (bearer header or ?access_token= for EventSource)
   * + RolesGuard/OWNER (admins pass). Ownership (404 unknown / 403 foreign) is
   * asserted by the async handler BEFORE the observable is returned — Nest
   * awaits async @Sse handlers, so rejections stay ordinary JSON errors and
   * the stream never starts for a caller who could not list the inbox.
   */
  @Sse('stream')
  @UseGuards(SseJwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiQuery({ name: 'access_token', required: false, description: 'EventSource cannot send an Authorization header — pass the JWT here instead (SseJwtAuthGuard accepts either).' })
  // NOTE: no @ApiProduces here on purpose — it would force text/event-stream
  // onto EVERY response of this op, but guard failures answer plain JSON.
  // The 200 frame stream is declared via @ApiOkResponse content instead.
  @ApiOperation({ summary: 'Owner: live order stream (SSE)', description: 'Server-sent events for one restaurant: `hello` on connect, then `order.created` / `order.updated` (id-only payloads — the client refetches the inbox on each event), `ping` every 15s. Live-only, no replay. Ownership is checked before the stream starts, so a caller who could not list the inbox gets an ordinary JSON 403/404 here.' })
  @ApiOkResponse({
    description:
      'Server-sent events, not JSON: `event: hello` on connect, then `order.created` / `order.updated` (trigger-only id payloads) and `ping` every 15s.',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  @ApiError(400, 'Malformed (non-UUID) restaurant id.')
  @ApiError(401, 'No/bad bearer token or bad ?access_token= query (EventSource cannot send headers).')
  @ApiError(403, 'Valid token but role is not OWNER (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  async stream(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
  ): Promise<Observable<MessageEvent>> {
    await this.service.assertStreamAccess(id, { sub: user.sub, role: user.role });
    const orderEvents = this.events
      .stream()
      .pipe(
        filter((e) => e.restaurantId === id),
        map((e) => ({ type: e.type, data: e.payload } as MessageEvent)),
      );
    const hello: MessageEvent = {
      type: 'hello',
      data: { restaurantId: id, serverTime: new Date().toISOString() },
    };
    const pings = timer(ORDER_STREAM_HEARTBEAT_MS, ORDER_STREAM_HEARTBEAT_MS).pipe(
      map(() => ({ type: 'ping', data: { serverTime: new Date().toISOString() } } as MessageEvent)),
    );
    return merge(of(hello), pings, orderEvents);
  }
}

