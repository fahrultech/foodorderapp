import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Restaurant } from './restaurant.entity';
import { RestaurantPayout } from './restaurant-payout.entity';
import { Order, OrderStatus } from '../orders/order.entity';
import { RestaurantsService } from './restaurants.service';
import { ClosePayoutPeriodDto } from './dto/payout.dto';
import { commissionForCents } from './payout-math';
import { RestaurantPayoutResponse } from './payout.response';
import { UserRole } from '../users/user.entity';
import { isUuid } from '../common/uuid';

/**
 * Owner payout ledger service (Phase 19, session 156).
 *
 * `closePeriod` is the ONLY writer: it snapshots the completed orders whose
 * `completedAt` falls in the half-open window [periodStart, periodEnd),
 * computes gross/commission/net in integer cents against the restaurant's
 * commissionBps AT CLOSE TIME, and appends the row. Append-only by
 * construction — no update, no delete path exists.
 *
 * Double-count refusals, layered:
 *  1. an OVERLAPPING existing window for the same restaurant → 409 (so one
 *     order can never ride two payouts, the general case);
 *  2. the UNIQUE (restaurantId, periodStart, periodEnd) triple → the DB's
 *     own "exact re-close" guard;
 *  3. both run under a FOR UPDATE row lock on the restaurant, so two
 *     concurrent closes cannot interleave check-then-insert (the money
 *     doctrine: an overlap check outside a lock is advisory theatre).
 *
 * Unknown/malformed ids answer 404 through the SAME ladder as every other
 * /restaurants/:id surface (getOwned for the OWNER read; the ADMIN close
 * re-checks existence inside its lock — @Roles already fenced the role).
 *
 * Aggregation rides QueryBuilders ONLY (session 144): orders.items is
 * eager:true and a repo-API call would ride the order_items join for zero
 * benefit. A zero-order window still closes (an honest empty payout row),
 * but periodEnd in the FUTURE never does — you cannot pay out a
 * still-moving target.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    @InjectRepository(RestaurantPayout)
    private readonly payouts: Repository<RestaurantPayout>,
    @InjectRepository(Restaurant)
    private readonly restaurantsRepo: Repository<Restaurant>,
    private readonly restaurantsService: RestaurantsService,
    private readonly dataSource: DataSource,
  ) {}

  /** ADMIN: close a period and append the ledger row. */
  async closePeriod(
    restaurantId: string,
    actor: { sub: string; role: UserRole },
    dto: ClosePayoutPeriodDto,
  ): Promise<RestaurantPayoutResponse> {
    if (!isUuid(restaurantId)) throw new NotFoundException('Restaurant not found');
    const start = new Date(dto.periodStart);
    const end = new Date(dto.periodEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw new BadRequestException('periodStart/periodEnd must be valid dates');
    }
    if (end <= start) {
      throw new BadRequestException('periodEnd must be after periodStart');
    }
    if (end.getTime() > Date.now()) {
      throw new BadRequestException('periodEnd must not be in the future');
    }

    return this.dataSource.transaction(async (em) => {
      // Row lock: serialises concurrent closes for the SAME restaurant.
      // Explicit column selection is mandatory twice over — the FOR UPDATE
      // needs a target, and commissionBps is select:false on default reads.
      const restaurant = await em
        .createQueryBuilder(Restaurant, 'r')
        .select(['r.id', 'r.name', 'r.commissionBps'])
        .setLock('pessimistic_write')
        .where('r.id = :id', { id: restaurantId })
        .getOne();
      if (!restaurant) throw new NotFoundException('Restaurant not found');

      const clash = await em
        .createQueryBuilder(RestaurantPayout, 'p')
        .select('COUNT(1)', 'cnt')
        .where('p.restaurantId = :id', { id: restaurantId })
        .andWhere('p.periodStart < :end AND p.periodEnd > :start', {
          start,
          end,
        })
        .getRawOne<{ cnt: string }>();
      if (Number(clash?.cnt ?? 0) > 0) {
        throw new ConflictException(
          'This window overlaps an already-closed payout period',
        );
      }

      const agg = await em
        .createQueryBuilder(Order, 'o')
        .select('COALESCE(SUM(o.totalCents), 0)', 'grossCents')
        .addSelect('COUNT(o.id)', 'orderCount')
        .addSelect(
          "COALESCE(jsonb_agg(o.id ORDER BY o.completedAt), '[]'::jsonb)",
          'orderIds',
        )
        .where('o.restaurantId = :id', { id: restaurantId })
        .andWhere('o.status = :status', { status: OrderStatus.COMPLETED })
        .andWhere('o.completedAt >= :start AND o.completedAt < :end', {
          start,
          end,
        })
        .getRawOne<{ grossCents: string; orderCount: string; orderIds: unknown }>();

      const grossCents = Number(agg?.grossCents ?? 0);
      const orderCount = Number(agg?.orderCount ?? 0);
      const orderIds = this.normalizeOrderIds(agg?.orderIds);
      const commissionCents = commissionForCents(
        grossCents,
        restaurant.commissionBps ?? 0,
      );
      const netCents = grossCents - commissionCents;

      const repo = em.getRepository(RestaurantPayout);
      let row: RestaurantPayout;
      try {
        row = await repo.save(
          repo.create({
            restaurantId,
            periodStart: start,
            periodEnd: end,
            grossCents,
            commissionCents,
            netCents,
            orderCount,
            orderIds,
            closedById: actor.sub,
          }),
        );
      } catch (error: any) {
        // The unique triple is the concurrent re-close backstop: a 23505
        // that survived the locked overlap check means an identical window
        // landed first — the correct answer is still the 409, never a 500.
        if (error?.code === '23505') {
          throw new ConflictException(
            'This window overlaps an already-closed payout period',
          );
        }
        throw error;
      }
      this.logger.log(
        `payout closed: restaurant=${restaurantId} window=[${dto.periodStart},${dto.periodEnd}) ` +
          `gross=${grossCents} commission=${commissionCents} net=${netCents} orders=${orderCount}`,
      );
      return toPayoutView(row);
    });
  }

  /** OWNER (admins bypass): the full append-only ledger, newest close first. */
  async listForRestaurant(
    restaurantId: string,
    actor: { sub: string; role: UserRole },
  ): Promise<{ items: RestaurantPayoutResponse[]; total: number }> {
    // Same 404-no-oracle / 403-foreign-OWNER / admin-bypass ladder as every
    // other owned-restaurant surface (updateOwned, :id/metrics).
    await this.restaurantsService.getOwned(restaurantId, actor);
    const rows = await this.payouts
      .createQueryBuilder('p')
      .where('p.restaurantId = :id', { id: restaurantId })
      .orderBy('p.periodEnd', 'DESC')
      .getMany();
    return { items: rows.map(toPayoutView), total: rows.length };
  }

  /**
   * ADMIN: set the commission rate for FUTURE closes (integer basis points).
   * The ledger is append-only — this never rewrites a closed row's frozen
   * commissionCents. Explicit existence check (404 like every :id surface);
   * `update` + re-read with an explicit projection because commissionBps is
   * select:false on default reads.
   */
  async setCommission(
    restaurantId: string,
    commissionBps: number,
  ): Promise<{ restaurantId: string; commissionBps: number }> {
    if (!isUuid(restaurantId)) throw new NotFoundException('Restaurant not found');
    const projection = { id: true, commissionBps: true } as const;
    const existing = await this.restaurantsRepo.findOne({
      where: { id: restaurantId },
      select: projection,
    });
    if (!existing) throw new NotFoundException('Restaurant not found');
    await this.restaurantsRepo.update({ id: restaurantId }, { commissionBps });
    return { restaurantId, commissionBps };
  }

  /**
   * `jsonb_agg` reaches node-postgres already parsed as an ARRAY of strings
   * (the driver decodes jsonb); a defensive pass keeps the entity write a
   * flat string array even if a driver ever hands back raw JSON text.
   */
  private normalizeOrderIds(value: unknown): string[] {
    if (Array.isArray(value)) {
      return value.map((item) => String(item));
    }
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.map((item) => String(item));
      } catch {
        /* fall through to the loud branch */
      }
    }
    if (value === null || value === undefined) return [];
    throw new BadRequestException('payout snapshot shape rejected');
  }
}

/** Shared serializer for the two routes (entity Date -> ISO strings). */
export function toPayoutView(row: RestaurantPayout): RestaurantPayoutResponse {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    periodStart: new Date(row.periodStart).toISOString(),
    periodEnd: new Date(row.periodEnd).toISOString(),
    grossCents: row.grossCents,
    commissionCents: row.commissionCents,
    netCents: row.netCents,
    orderCount: row.orderCount,
    orderIds: row.orderIds,
    closedById: row.closedById ?? null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}
