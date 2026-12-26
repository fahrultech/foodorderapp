import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UuidParam } from '../common/uuid';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  ApiError,
  PaginatedRestaurantsResponse,
  RestaurantHoursViewResponse,
  RestaurantPinsResponse,
  RestaurantResponse,
  RestaurantWithMenuResponse,
} from '../common/swagger-response-models';
import { RestaurantsService } from './restaurants.service';
import { CreateRestaurantDto, UpdateRestaurantDto } from './dto/restaurant.dto';
import { UpdateRestaurantHoursDto } from './dto/restaurant-hours.dto';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import { UserRole } from '../users/user.entity';

@Controller('restaurants')
@ApiTags('restaurants')
export class RestaurantsController {
  constructor(private readonly service: RestaurantsService) {}

  @Get()
  @ApiQuery({ name: 'search', required: false, description: 'Case-insensitive substring over name and cuisine; LIKE metacharacters (%, _, \\) match literally' })
  @ApiQuery({ name: 'cuisine', required: false, description: 'Exact match, case-insensitive' })
  @ApiQuery({ name: 'city', required: false, description: 'Exact match, case-insensitive' })
  @ApiQuery({ name: 'sort', required: false, enum: ['rating', 'deliveryFee', 'newest'], description: 'Default: rating (highest first)' })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1, default: 1 } })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } })
  @ApiOperation({ summary: 'Browse restaurants (public storefront search)', description: 'Returns `{ items, total, page, limit }`. `search` is a case-insensitive substring over name and cuisine.' })
  @ApiHeader({
    name: 'If-None-Match',
    required: false,
    description:
      'Conditional GET (session 103): anonymous responses carry a strong ETag + `Cache-Control: public, max-age=<TTL>`. A matching If-None-Match inside the TTL answers 304 with ZERO database work; requests carrying `authorization` are never served from or written to the cache.',
  })
  @ApiOkResponse({ type: PaginatedRestaurantsResponse })
  list(
    @Query('search') search?: string,
    @Query('cuisine') cuisine?: string,
    @Query('city') city?: string,
    @Query('sort') sort?: any,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.service.findAll({ search, cuisine, city, sort, page, limit });
  }

  @Get('meta/cuisines')
  @ApiOperation({ summary: 'Distinct cuisine list for the storefront filter chips', description: 'Declared before /:id on purpose — do not reorder. Server-side SELECT DISTINCT, sorted (session 79: replaced a full-table entity load + in-process de-dup).' })
  @ApiOkResponse({ type: String, isArray: true, description: 'Sorted distinct non-empty cuisine names.' })
  cuisines() {
    return this.service.distinctCuisines();
  }

  /** All public map pins (declared before :id like meta/cuisines above). */
  @Get('pins')
  @ApiOperation({ summary: 'Storefront map pins (public, bounded)', description: 'Returns `{ items, total, unmapped, limit }`: every restaurant with a valid coordinate pair (half pairs and out-of-range values are NOT pins, session-70 guard semantics), slim columns only, in the list\'s stable rating-DESC / id-ASC order, capped at `limit` (2000). `total` counts valid-pair rows even past the cap (the map renders "showing the first N of M"); `unmapped` counts the coordinate-less rows behind. Constant 2-3 statements at any corpus size (Phase 35 #1 decision record). NOT an http-cache target — like /restaurants/meta/cuisines the uuid gate of cacheTargetOf leaves it a live read.' })
  @ApiOkResponse({ type: RestaurantPinsResponse })
  pins() {
    return this.service.findPins();
  }

  /** Owner's own restaurants (declared before :id so it isn't captured). */
  @Get('mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Owner: list the restaurants I own' })
  @ApiOkResponse({ type: [RestaurantResponse] })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER.')
  mine(@CurrentUser() user: any) {
    return this.service.findOwned(user.sub);
  }

  /** Owner self-service onboarding: create a restaurant owned by the caller. */
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Owner: create a restaurant', description: 'The new restaurant is owned by the caller. `slug` auto-derives from the name when omitted; a taken slug gets an `-N` suffix instead of failing.' })
  @ApiCreatedResponse({ type: RestaurantResponse })
  @ApiError(400, 'Body failed validation.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not OWNER.')
  create(@CurrentUser() user: any, @Body() dto: CreateRestaurantDto) {
    return this.service.createForOwner(user.sub, dto);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Owner: edit own restaurant', description: '`ownerId`, `slug` and `rating` are intentionally not editable here.' })
  @ApiOkResponse({ type: RestaurantResponse })
  @ApiError(400, 'Body failed validation or the path id is not a UUID.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  update(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateRestaurantDto,
  ) {
    return this.service.updateOwned(id, { sub: user.sub, role: user.role }, dto);
  }

  @Get(':id')
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'One restaurant incl. its menu items', description: 'Public. Malformed (non-UUID) ids answer 400; unknown ids answer 404.' })
  @ApiHeader({
    name: 'If-None-Match',
    required: false,
    description:
      'Conditional GET (session 103): same anonymous-only ETag contract as the restaurant list. Matching revalidations inside the TTL answer 304 and only TOP UP the per-restaurant metrics bucket (minting stays 2xx-only).',
  })
  @ApiOkResponse({ type: RestaurantWithMenuResponse })
  @ApiError(400, 'Malformed (non-UUID) restaurant id.')
  @ApiError(404, 'Unknown restaurant id.')
  async one(@UuidParam('id') id: string) {
    const restaurant = await this.service.findOne(id);
    if (!restaurant) throw new NotFoundException('Restaurant not found');
    return restaurant;
  }

  /**
   * Owner-or-admin weekly open-hours schedule (Phase 5 "auto isOpen").
   * Declared AFTER the plain ':id' routes — Nest matches by pattern.
   */
  @Patch(':id/hours')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.OWNER)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } })
  @ApiOperation({ summary: 'Owner: replace the weekly open-hours schedule', description: 'PUT semantics: `days` is the COMPLETE schedule; a weekday without a row is closed and `days: []` clears the schedule (the legacy manual `isOpen` toggle takes over again). Windows are [opensAt, closesAt) in the restaurant IANA zone; closesAt <= opensAt wraps past midnight.' })
  @ApiOkResponse({ type: RestaurantHoursViewResponse })
  @ApiError(400, 'Body failed validation (duplicate weekday, empty window, bogus zone).')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Restaurant belongs to another owner (admins bypass).')
  @ApiError(404, 'Unknown restaurant id.')
  updateHours(
    @UuidParam('id') id: string,
    @CurrentUser() user: any,
    @Body() dto: UpdateRestaurantHoursDto,
  ) {
    return this.service.replaceHours(id, { sub: user.sub, role: user.role }, dto);
  }
}
