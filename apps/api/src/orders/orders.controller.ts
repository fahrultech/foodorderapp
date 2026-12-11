import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UuidParam } from '../common/uuid';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiError,
  BuyAgainPlanResponse,
  CancelStaleResponse,
  ClaimOrderResponse,
  NextStatusesResponse,
  OrderResponse,
  PaginatedOrdersResponse,
  RestockRepairResponse,
} from '../common/swagger-response-models';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { CancelReasonDto } from './dto/cancel-reason.dto';
import { CancelStaleDto } from './dto/cancel-stale.dto';
import { RestockRepairDto } from './dto/restock-repair.dto';
import { ListMyOrdersRangeDto } from './dto/list-my-orders.dto';
import { OrderStatus } from './order.entity';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/optional-jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { UserRole } from '../users/user.entity';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { RateLimit } from '../common/rate-limit/rate-limit.decorator';

@Controller('orders')
@ApiTags('orders')
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  /**
   * Guest checkout allowed. When a valid access token is present the order is
   * attached to that user (enables /orders/my + self-cancellation); invalid or
   * expired tokens silently fall back to guest — checkout must never break on
   * a stale session.
   * Rate limit runs FIRST: spam order creation must be shed before pricing.
   */
  @Post()
  @RateLimit('orders')
  @UseGuards(RateLimitGuard, OptionalJwtAuthGuard)
  @ApiOperation({ summary: 'Place an order (guest checkout allowed)', description: 'Prices, delivery fee, min-order and promo are all recomputed server-side — client totals are never trusted. With a valid bearer token the order is attached to the caller (enables /orders/my + self-cancel); invalid tokens silently fall back to guest. Rate-limited per IP; below min-order or illegal carts answer 400.' })
  @ApiCreatedResponse({ type: OrderResponse, description: 'Nest default POST status. Fully server-priced order with snapshot line items.' })
  @ApiError(400, 'Unknown/unavailable line items, quantity outside 1..50, items from another restaurant, below min-order, or a rejected promo code.')
  @ApiError(404, 'Restaurant id validly shaped but unknown.')
  @ApiError(429, 'Orders rate limit exceeded; Retry-After header says when to retry.')
  create(@Body() dto: CreateOrderDto, @CurrentUser() user?: any) {
    return this.service.create(dto, user?.sub);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'My order history (paginated, newest first, optional date range)',
    description:
      'Closed `from`/`to` ISO-8601 bounds filter on createdAt (blank = unset, inverted range = 400). Same (userId, createdAt) index serves the filtered page.',
  })
  @ApiOkResponse({ type: PaginatedOrdersResponse })
  @ApiError(400, 'Malformed from/to (not ISO-8601) or from after to.')
  @ApiError(401, 'Missing/invalid/expired access token.')

  my(@CurrentUser() user: any, @Query() query: ListMyOrdersRangeDto) {
    return this.service.findMine(user.sub, query);
  }

  /** Customer cancels their own order while the status machine still permits it. */
  @Post(':id/cancel')
  @RateLimit('orders')
  @UseGuards(RateLimitGuard, JwtAuthGuard)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Cancel my order (while still cancellable)', description: 'Allowed until the order is out for delivery: pending/confirmed/preparing may move to cancelled; anything later answers 400. Foreign or unknown ids answer the same 404 (no existence leak). Optional JSON body `{reasonCode?, reasonText?}` records WHY (roadmap Phase 20); a bare cancel stays legal and records NULL. Rate-limited per IP.' })
  @ApiCreatedResponse({ type: OrderResponse, description: 'The cancelled order. Nest default POST status is 201.' })
  @ApiBody({ type: CancelReasonDto, required: false })
  @ApiError(400, 'Order already delivering/completed/cancelled — no longer cancellable; a malformed (non-UUID) id, a junk reasonCode, or an over-long reasonText also answers 400.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(404, 'Unknown order id or an order belonging to another customer (guest orders cannot be cancelled either).')
  @ApiError(429, 'Orders rate limit exceeded.')
  cancel(@UuidParam('id') id: string, @CurrentUser() user: any, @Body() dto?: CancelReasonDto) {
    return this.service.cancel(id, user.sub, user.role, user.email, dto);
  }

  /**
   * Signed-in receipt claim (Phase 25 #1). No request body: the bearer's OWN
   * account email is the proof — the same normalized knowledge that already
   * unlocks those receipts via `?contactEmail=`, so the rung adds no new
   * existence oracle. Claiming adopts the anchor order AND every other
   * guest-placed order sharing that email (the register-time behavior,
   * capped); any denial — unknown, already owned, email mismatch — answers
   * the byte-identical canonical 404 and writes nothing.
   */
  @Post(':id/claim')
  @HttpCode(200)
  @RateLimit('orders')
  @UseGuards(RateLimitGuard, JwtAuthGuard)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Claim a guest receipt into my account (email proof, signed-in)', description: 'A signed-in customer adopts an unowned guest order whose stored contact email equals their ACCOUNT email (case/whitespace-normalized — exactly the emails that already unlock the receipt read). The adoption also sweeps every other orphaned guest order sharing that proof, one `claim` audit row per moved order, capped per call. Already-owned, unknown and mismatched ids answer the SAME 404 (no existence leak). No body.' })
  @ApiOkResponse({ type: ClaimOrderResponse, description: 'Always 200 on success (nothing is created — ownership moves). `claimed` counts the orders adopted in this call, always at least the anchor.' })
  @ApiError(400, 'Malformed (non-UUID) order id.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(404, 'Unknown id, an order that already belongs to an account (including yours), or one whose stored contact email differs from your account email — all identical.')
  @ApiError(429, 'Orders rate limit exceeded.')
  claim(@UuidParam('id') id: string, @CurrentUser() user: any) {
    return this.service.claim(id, user.sub, user.email);
  }

    /**
   * The receipt view (Phase 6 ownership fix). No longer open to whoever
   * knows the uuid: a bearer token unlocks it for the order's own customer
   * (and for ADMIN oversight); a guest must present the order's stored
   * contact email as `?contactEmail=`. Everything else gets the plain 404 —
   * unknown ids and failed proofs are indistinguishable (no existence leak).
   */
  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiQuery({ name: 'contactEmail', required: false, description: 'Guest proof: the email given at checkout, compared case-insensitively. Unnecessary when a bearer token already identifies the owner (or an ADMIN).' })
  @ApiQuery({ name: 'rt', required: false, description: 'Magic-link capability (Phase 14): the short-lived signed token embedded in the order emails\' receipt link. Unlocks exactly the order it was minted for — no bearer, no typed email. Expired or foreign tokens answer the same 404 as an unknown id.' })
  @ApiOperation({ summary: 'One order incl. line items — owner bearer, ADMIN, checkout contact-email proof, or a magic-link token', description: 'Powers the post-checkout receipt and the emailed receipt link. A valid access token for the customer who owns the order (or any ADMIN) unlocks it; without one the caller presents either the stored contact email or the short-lived `rt` token shipped in the order emails. Wrong or missing proof answers the same 404 as an unknown id — the uuid alone no longer reads a receipt.' })
  @ApiOkResponse({ type: OrderResponse, description: 'Includes the embedded restaurant summary.' })
  @ApiError(400, 'Malformed (non-UUID) order id.')
  @ApiError(404, 'Unknown order id, or the caller is neither the owner nor an admin, and presented neither the stored contact email nor a valid magic-link token (existence is never confirmed).')
  one(
    @UuidParam('id') id: string,
    @CurrentUser() user?: any,
    @Query('contactEmail') contactEmail?: string,
    @Query('rt') rt?: string,
  ) {
    return this.service.findOneForViewer(
      id,
      user ? { sub: user.sub, role: user.role } : undefined,
      contactEmail,
      rt,
    );
  }

  /**
   * "Buy again" revalidation (Phase 17, session 149): the SAME access ladder
   * as the receipt read above (owner/ADMIN bearer, stored contact-email
   * proof, or magic-link `rt`) — failed proofs answer the receipt's canonical
   * 404 BEFORE any menu read. The server walks the order's frozen rows
   * against the CURRENT menu (gone dishes, hidden dishes, sold-out stock,
   * drifted option selections) and reports per-line price deltas; the web
   * folds the riding lines into the cart. Pure read — writes nothing.
   */
  @Get(':id/buy-again-plan')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiQuery({ name: 'contactEmail', required: false, description: 'Guest proof: the email given at checkout, compared case-insensitively. Unnecessary when a bearer token already identifies the owner (or an ADMIN).' })
  @ApiQuery({ name: 'rt', required: false, description: 'Magic-link capability (Phase 14): the short-lived signed token embedded in the order emails\' receipt link. Unlocks exactly the order it was minted for.' })
  @ApiOperation({ summary: 'Revalidate an order for "buy again" against the CURRENT menu', description: 'Server-side availability ladder over the frozen snapshot: per ordered row reports whether it rides (at TODAY\'s prices, stock-clamped) or is skipped-and-named (gone / unavailable / sold-out / options-changed), plus the price drift per riding line. Access is exactly the receipt ladder: owner/ADMIN bearer, stored contact-email proof, or a valid magic-link token; anything else answers the same 404 as an unknown id. Reads only — no cart state, no stock movement.' })
  @ApiOkResponse({ type: BuyAgainPlanResponse, description: 'The fold plan: riding lines with current dish rows, skip/clamp reports and integer-cent totals.' })
  @ApiError(400, 'Malformed (non-UUID) order id.')
  @ApiError(404, 'Unknown order id, or the caller presented neither a valid receipt proof nor an unlocking bearer — indistinguishable by design.')
  buyAgain(
    @UuidParam('id') id: string,
    @CurrentUser() user?: any,
    @Query('contactEmail') contactEmail?: string,
    @Query('rt') rt?: string,
  ) {
    return this.service.buyAgainPlan(
      id,
      user ? { sub: user.sub, role: user.role } : undefined,
      contactEmail,
      rt,
    );
  }

  @Get(':id/next-statuses')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Statuses legally reachable from the order\u2019s current one' })
  @ApiOkResponse({ type: NextStatusesResponse })
  @ApiError(400, 'Malformed (non-UUID) order id.')
  @ApiError(404, 'Unknown order id.')
  async next(@UuidParam('id') id: string) {
    return { next: await this.service.nextStatuses(id) };
  }

  /**
   * Generic status transition — ADMIN only since Phase 2. Owner-portal
   * actions go through PATCH /restaurants/:id/orders/:orderId/status, which
   * scopes the write to the caller's restaurants; this route stays as the
   * ops backdoor and used to be completely unauthenticated.
   */
  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiQuery({ name: 'status', enum: OrderStatus, description: 'Target status; illegal transitions answer 400' })
  @ApiOperation({ summary: 'Admin: force a status transition', description: 'Ops backdoor (ADMIN role required). Owner-portal transitions go through PATCH /restaurants/:id/orders/:orderId/status instead. Optional JSON body `{reasonCode?, reasonText?}` records a cancel reason (roadmap Phase 20) and is only legal with status=cancelled — any other target answers 400 without touching the row.' })
  @ApiOkResponse({ type: OrderResponse })
  @ApiBody({ type: CancelReasonDto, required: false })
  @ApiError(400, 'Illegal transition from the current status, a reason body on a non-cancel target, a junk reasonCode, or a path id that is not a UUID.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  @ApiError(404, 'Unknown order id.')
  updateStatus(
    @UuidParam('id') id: string,
    @Query('status') status: OrderStatus,
    @CurrentUser() user: any,
    @Body() dto?: CancelReasonDto,
  ) {
    return this.service.updateStatus(id, status, {
      sub: user.sub,
      role: user.role,
      email: user.email,
    }, dto);
  }

  /**
   * Ops sweep (ADMIN only): auto-cancel abandoned `pending` orders. This is
   * the same logic the `ops/cancel-stale.sh` cron runs, exposed over HTTP so an
   * operator can drain the backlog (or dry-check the window) against a live
   * API — and, unlike the standalone script, cancellations here push `order.updated`
   * to any connected owner-inbox SSE stream. Overrides are optional; omitting
   * them uses STALE_ORDER_MINUTES / STALE_ORDER_BATCH.
   */
  @Post('ops/cancel-stale')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: auto-cancel stale pending orders', description: 'Sweeps pending orders older than the abandonment window (default STALE_ORDER_MINUTES=45) to cancelled — the machine path for guest checkouts nobody acted on. Only `pending` is touched; confirmed/preparing/delivering are human decisions. Returns how many were cancelled and whether the batch cap was hit (re-run to drain a larger backlog). ADMIN role required.' })
  @ApiOkResponse({ type: CancelStaleResponse, description: 'Sweep report for this run.' })
  @ApiError(400, 'staleMinutes or limit out of bounds / not an integer.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  cancelStale(@Body() dto?: CancelStaleDto) {
    return this.service.cancelStalePending({
      staleMinutes: dto?.staleMinutes,
      limit: dto?.limit,
    });
  }

  /**
   * Ops repair (ADMIN only): return reserved units for cancelled orders the
   * restock pass missed — the crash window between the status commit and the
   * restock transaction. Same shared exactly-once code as the standalone
   * `ops/restock-repair.sh` cron; re-running is always safe.
   */
  @Post('ops/restock-repair')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin: repair stock missed by cancelled-order restocks', description: 'Sweeps cancelled orders that carry a non-NULL stockDecrements snapshot but a NULL stockRestockedAt (the crash window between the status commit and the restock transaction) and returns their reserved units — the exactly-once marker CAS makes re-runs and concurrency safe. Only orders untouched for the grace window (default RESTOCK_REPAIR_GRACE_MINUTES=10) are considered, so a healthy in-flight cancel is never raced. Orders with a NULL/empty snapshot are never touched (nothing was decremented). Returns scanned/repaired/skipped counts and per-order units. ADMIN role required.' })
  @ApiOkResponse({ type: RestockRepairResponse, description: 'Repair report for this run.' })
  @ApiError(400, 'graceMinutes or limit out of bounds / not an integer.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  restockRepair(@Body() dto?: RestockRepairDto) {
    return this.service.restockRepair({
      graceMinutes: dto?.graceMinutes,
      limit: dto?.limit,
    });
  }
}
