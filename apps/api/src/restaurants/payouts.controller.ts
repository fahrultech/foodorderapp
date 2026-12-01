import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { UuidParam } from '../common/uuid';
import { ApiError } from '../common/swagger-response-models';
import { CommissionResponse, PayoutListResponse, RestaurantPayoutResponse } from './payout.response';
import { PayoutsService } from './payouts.service';
import { ClosePayoutPeriodDto, SetCommissionDto } from './dto/payout.dto';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { UserRole } from '../users/user.entity';

/**
 * Owner payout ledger routes (Phase 19, session 156).
 *
 * Internal accounting only — there is deliberately NO payout rail: the
 * storefront never sees this, owners READ their own ledger, and only an
 * ADMIN can mint a ledger row. The bearer-only routes are also immune to
 * the session-103 anonymous response cache by construction (requests
 * carrying `authorization` are never cached).
 */
@Controller('restaurants/:id/payouts')
@ApiTags('restaurants')
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Owner: payout ledger for a restaurant (newest closed period first)',
    description:
      'OWNER required (admins bypass). Read-only view over the append-only ledger: ' +
      'each row is a manually closed accounting period carrying gross/commission/net in ' +
      'integer cents plus the snapshot of completed order ids it paid out. Unknown ids 404, ' +
      'a restaurant owned by ANOTHER owner answers 403 (same ownership ladder as the metrics route).',
  })
  @ApiOkResponse({ type: PayoutListResponse })
  @ApiError(400, 'Malformed (non-UUID) restaurant id.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER, or the restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  list(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
  ) {
    return this.payouts.listForRestaurant(id, { sub: user.sub, role: user.role });
  }

  @Post('close')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Admin: close a payout period (append-only ledger write)',
    description:
      'ADMIN only (403 for every other role). Snapshots the completed orders whose ' +
      'completedAt falls in the HALF-OPEN window [periodStart, periodEnd): gross is their ' +
      'SUM(totalCents), commission is round(gross x the CURRENT commissionBps / 10000) frozen ' +
      'at close time, net = gross - commission. Refusals: 400 when periodEnd <= periodStart ' +
      'or periodEnd is in the future; 404 unknown restaurant; 409 when the window OVERLAPS an ' +
      'already-closed payout (double-count protection). A zero-order window closes as an ' +
      'honest empty row.',
  })
  @ApiCreatedResponse({ type: RestaurantPayoutResponse })
  @ApiError(400, 'Body failed validation (non-ISO bounds) or the window is empty/in the future.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  @ApiError(404, 'Unknown restaurant id.')
  @ApiError(409, 'The window overlaps an already-closed payout period.')
  close(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: ClosePayoutPeriodDto,
  ) {
    return this.payouts.closePeriod(id, { sub: user.sub, role: user.role }, dto);
  }

  @Patch('commission')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({
    summary: 'Admin: set the restaurant commission rate (basis points)',
    description:
      'ADMIN only — deliberately NOT part of PATCH /restaurants/:id (owners edit their own ' +
      'profile there and must never zero their own commission). Integer basis points 0..3000 ' +
      '(250 = 2.5%), effective for FUTURE closes only: the append-only ledger freezes each ' +
      'row`s commissionCents at its close time. The rate is never exposed on any public ' +
      'restaurant payload (select:false on the column).',
  })
  @ApiOkResponse({ type: CommissionResponse })
  @ApiError(400, 'Body failed validation (non-integer or outside 0..3000).')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  @ApiError(404, 'Unknown restaurant id.')
  commission(
    @UuidParam('id') id: string,
    @Body() dto: SetCommissionDto,
  ) {
    return this.payouts.setCommission(id, dto.commissionBps);
  }
}
