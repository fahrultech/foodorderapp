import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/current-user.decorator';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { DriverOnlyGuard } from '../common/driver-only.guard';
import { ApiError, DriverSummaryResponse } from '../common/swagger-response-models';
import { OrdersService } from './orders.service';

@Controller('driver/summary')
@ApiTags('driver')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, DriverOnlyGuard)
export class DriverSummaryController {
  constructor(private readonly service: OrdersService) {}

  @Get()
  @ApiOperation({
    summary: 'Driver: today\'s delivered-job economics',
    description:
      'Delivered-job count, revenue in integer cents (COMPLETED orders only, totalCents) and the average deliveringAt->completedAt lead time for the current server-local day. Scope is the JWT subject; ADMIN does not bypass.',
  })
  @ApiOkResponse({ type: DriverSummaryResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not DRIVER (ADMIN does not bypass).')
  summary(@CurrentUser() user: any) {
    return this.service.driverSummary(user.sub);
  }
}
