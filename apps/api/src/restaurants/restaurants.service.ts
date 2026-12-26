import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import { Restaurant } from './restaurant.entity';
import { RestaurantHours } from './restaurant-hours.entity';
import { Order } from '../orders/order.entity';
import {
  DELIVERY_ETA_SQL,
  EtaSqlRow,
  buildDeliveryEta,
} from './delivery-eta';
import { CreateRestaurantDto, UpdateRestaurantDto } from './dto/restaurant.dto';
import { UpdateRestaurantHoursDto } from './dto/restaurant-hours.dto';
import { isOpenAt, isValidTimeZone, serverTimeZone, TIME_RE } from './open-hours';
import { escapeLike } from '../common/like-escape';
import { sanitizeQueryText } from '../common/query-sanitizer';
import {
  blankToUndefined,
  clampToIntRange,
  MAX_PUBLIC_PAGE,
} from '../common/int-range';
import { UserRole } from '../users/user.entity';
import { isUuid } from '../common/uuid';
import {
  LATITUDE_MAX,
  LATITUDE_MIN,
  LONGITUDE_MAX,
  LONGITUDE_MIN,
  resolveCoordinatePair,
} from '../common/map-coordinates';
import { City } from '../cities/city.entity';
import { MenuService } from '../menu/menu.service';

export interface RestaurantQuery {
  search?: string;
  cuisine?: string;
  city?: string;
  sort?: 'rating' | 'deliveryFee' | 'newest';
  page?: number;
  limit?: number;
}

/** Shape returned by replaceHours (also the swagger view model). */
export interface RestaurantHoursView {
  restaurantId: string;
  timeZone: string | null;
  days: RestaurantHours[];
  isOpenNow: boolean;
}

/**
 * Phase 35 #1: hard server-side bound for GET /restaurants/pins. One map
 * response never exceeds this; `total` stays honest past the cap so the
 * storefront keeps rendering "showing the first N of M". Same order of
 * bound the sitemap walk carries (40 pages x 50).
 */
export const MAP_PINS_CAP = 2000;

/** Slim storefront map row — exactly what PinnedRestaurant renders. */
export interface RestaurantPinView {
  id: string;
  slug: string;
  name: string;
  cuisine: string | null;
  city: string | null;
  isOpen: boolean;
  isOpenNow: boolean;
  latitude: number;
  longitude: number;
}

/**
 * Valid coordinate PAIR predicate — bounds come from the single definition
 * in common/map-coordinates (the migration CHECKs mirror them), and a half
 * pair is NOT a pin. `ref` prefixes the columns ('r.' inside the QB, '' in
 * the raw aggregate).
 */
function pairSql(ref: string): string {
  return (
    `${ref}latitude IS NOT NULL AND ${ref}longitude IS NOT NULL AND ` +
    `${ref}latitude BETWEEN ${LATITUDE_MIN} AND ${LATITUDE_MAX} AND ` +
    `${ref}longitude BETWEEN ${LONGITUDE_MIN} AND ${LONGITUDE_MAX}`
  );
}

@Injectable()
export class RestaurantsService {
  constructor(
    @InjectRepository(Restaurant)
    private readonly repo: Repository<Restaurant>,
    @InjectRepository(City)
    private readonly cityRepo: Repository<City>,
    // Session 66: the storefront's dish rows need their option groups —
    // embedded through MenuService's single-IN attach so GET /restaurants/:id
    // and GET /restaurants/:id/menu ship one identical shape. @Optional keeps
    // the unit harness (constructed without it) valid.
    @Optional()
    private readonly menu?: MenuService,
    // Session 68: weekly open-hours schedule + derived `isOpenNow`, attached
    // through ONE batched IN query (no N+1). Same @Optional contract.
    @Optional()
    @InjectRepository(RestaurantHours)
    private readonly hours?: Repository<RestaurantHours>,
    // Session 113: delivery ETA honesty — the Order repo is used ONLY for
    // the raw batched aggregate read (never an entity write, no OrdersModule
    // import, no DI cycle; same cross-module read-only precedent as session
    // 42's payments existence probe and session 54's analytics aggregates).
    @Optional()
    @InjectRepository(Order)
    private readonly orders?: Repository<Order>,
  ) {}

  private readonly logger = new Logger(RestaurantsService.name);

  /**
   * Batch-attach `deliveryEta` to restaurant rows (session 113, Phase 11
   * "delivery ETA honesty"): median of each restaurant's newest <=20 real
   * confirmed->completed durations, curated `avgPrepMinutes` estimate below
   * 5 samples. ONE parameterized statement for the whole rows set. Called
   * ONLY from `findOne` (the storefront detail read) — list/search rows stay
   * byte-unchanged, keeping session 79's 3-statement list contract intact.
   * A failing orders read degrades to `deliveryEta: null` (never a 500 on a
   * browse path — the session-89 "extras degrade, route stays 200" doctrine)
   * and the storefront renders the curated estimate without claiming a
   * derivation.
   */
  async attachEta<T extends Restaurant>(rows: T[]): Promise<T[]> {
    if (!rows.length || !this.orders) return rows;
    const ids = [...new Set(rows.map((r) => r.id))];
    let byId: Map<string, EtaSqlRow> | null = null;
    try {
      const raw = (await this.orders.query(DELIVERY_ETA_SQL, [ids])) as EtaSqlRow[];
      byId = new Map((Array.isArray(raw) ? raw : []).map((row) => [String(row.rid), row]));
    } catch (err) {
      this.logger.warn(`delivery ETA aggregate read failed: ${(err as Error).message}`);
    }
    for (const r of rows) {
      (r as any).deliveryEta =
        byId === null ? null : buildDeliveryEta(byId.get(r.id), r.avgPrepMinutes);
    }
    return rows;
  }

  /**
   * Batch-attach `hours` + `isOpenNow` to restaurant rows.
   * Rule (ARCHITECTURE): rows exist -> schedule-derived; NO rows -> the
   * legacy manual `isOpen` column. `now` is injectable for deterministic
   * unit tests.
   */
  async attachHours<T extends Restaurant>(
    rows: T[],
    now: Date = new Date(),
  ): Promise<T[]> {
    if (!rows.length || !this.hours) return rows;
    const found = await this.hours.find({
      where: { restaurantId: In(rows.map((r) => r.id)) },
      order: { dayOfWeek: 'ASC' },
    });
    const byRestaurant = new Map<string, RestaurantHours[]>();
    for (const h of found) {
      const list = byRestaurant.get(h.restaurantId) ?? [];
      list.push(h);
      byRestaurant.set(h.restaurantId, list);
    }
    for (const r of rows) {
      const schedule = byRestaurant.get(r.id) ?? [];
      (r as any).hours = schedule;
      (r as any).isOpenNow =
        isOpenAt(schedule, now, r.timeZone ?? serverTimeZone()) ?? r.isOpen;
    }
    return rows;
  }

  async findAll(q: RestaurantQuery) {
    // Session 84 fuzz gate: closed-integer clamping, NOT bare Math guards.
    // `limit=2.5` used to survive min/max and reach SQL as a bigint-bound
    // parameter → Postgres 22P02 → HTTP 500 on a public GET; NaN/Infinity
    // and an OFFSET that escapes bigint did the same. clampToIntRange is
    // the one honest guard for a route with no DTO in front of it.
    // A PRESENT-BUT-BLANK param (`?limit=`) is "unset" — exactly the old
    // `Number(q.limit) || fallback` semantics for the common shapes.
    // (blankToUndefined now lives in common/int-range for every raw-param
    // list route to share — session 87 sweep.)
    const page = clampToIntRange(blankToUndefined(q.page), 1, MAX_PUBLIC_PAGE, 1);
    const limit = clampToIntRange(blankToUndefined(q.limit), 1, 50, 20);
    // Session 84 fuzz gate (Phase 7): the public list route reads RAW query
    // params — no DTO in front. A NUL byte (`search=war%00ung`) or a lone
    // surrogate survives MinLength/trim and makes Postgres throw 22021 →
    // HTTP 500 on a GET. Sanitizing here (delete-illegal, never substitute)
    // keeps the CONSTANT statement shape proven in session 79: a fully
    // illegal value becomes '' and takes the same branch as an absent one.
    // Non-strings (`?search[]=a` → array) also collapse to '' — absent.
    const search = sanitizeQueryText(q.search);
    const cuisine = sanitizeQueryText(q.cuisine);
    const city = sanitizeQueryText(q.city);
    const qb = this.repo.createQueryBuilder('r');

    if (search) {
      // Session 79 perf sweep: `LOWER(col) LIKE '%term%'` is a function call
      // on the column - never indexable. Plain `col ILIKE` has IDENTICAL
      // case-insensitive substring semantics and pg_trgm's gin_trgm_ops
      // indexes serve it directly (name: session 69; cuisine: this session).
      // Patterns under 3 chars can't yield trigrams, so Postgres honestly
      // falls back to a scan there — same rows, same order.
      // Metacharacters are escaped, matching /api/search (session 69):
      // what the user types is what must match, not wildcards.
      const s = `%${escapeLike(search.toLowerCase())}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('r.name ILIKE :s', { s })
            .orWhere('r.cuisine ILIKE :s', { s });
        }),
      );
    }
    if (cuisine) qb.andWhere('LOWER(r.cuisine) = :cuisine', { cuisine: cuisine.toLowerCase() });
    if (city) {
      // Session 79: EXISTS instead of `leftJoin('r.cityEntity')`. With a
      // join + skip/take, TypeORM switches to a DISTINCT-ids two-query
      // strategy (probe: 4 statements vs the constant 3); the semi-join
      // keeps the list a single LIMIT/OFFSET query with identical rows —
      // a city row matches by slug/name, a NULL-cityId row by the legacy
      // name snapshot.
      qb.andWhere(
        `(EXISTS (SELECT 1 FROM cities c WHERE c.id = r."cityId" AND (LOWER(c.slug) = :city OR LOWER(c.name) = :city)) OR (r."cityId" IS NULL AND LOWER(r.city) = :city))`,
        { city: city.toLowerCase() },
      );
    }

    switch (q.sort) {
      case 'deliveryFee':
        qb.orderBy('r.deliveryFeeCents', 'ASC');
        break;
      case 'newest':
        qb.orderBy('r.createdAt', 'DESC');
        break;
      default:
        qb.orderBy('r.rating', 'DESC');
    }
    // Session 237 (Phase 34 #4): STABLE total order. Every branch already
    // sorts on a non-unique key (rating/fee/createdAt tie constantly — an
    // inflated corpus is ALL default ratings), so an OFFSET walk across
    // separate requests could skip or duplicate rows. The `app/sitemap.ts`
    // full-list pagination (50/page) depends on this; storefront pagination
    // correctness rides it too. Tie-free primary sorts are unaffected.
    qb.addOrderBy('r.id', 'ASC');

    const [items, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    // ONE batched hours query for the whole page (the batched-IN contract
    // the option-groups attach set in session 65/66).
    return { items: await this.attachHours(items), total, page, limit };
  }

  /**
   * ALL PUBLIC MAP PINS (Phase 35 #1, session 239). The storefront map used
   * to ride `GET /restaurants?limit=50` — the list's hard clamp, so above 50
   * restaurants the map capped at 50 pins (the `showingFirst N of M` copy
   * made the bound visible, never wrong, but the pins stayed missing). A
   * page walk would repeat the sitemap's cost shape (N/50 hops per
   * force-dynamic request — snapshot machinery the live map cannot amortize
   * through); this endpoint answers the map's ACTUAL question instead:
   * every valid-coordinate-pair row, slim columns only, in the list's
   * stable rating-DESC / id-ASC order, behind a server-side hard cap.
   *
   * Statement shape is CONSTANT 2-3 regardless of corpus size:
   *  1. one aggregate (`FILTER`) for the honest `total`/`unmapped` counts,
   *  2. the capped pin SELECT,
   *  3. the batched hours read (skipped when the aggregate found no pins or
   *     the optional hours repo is absent — `attachHours` early-return).
   *
   * The valid-pair predicate mirrors the migration CHECK domains
   * (common/map-coordinates bounds) and the storefront render guard, so a
   * half pair from a raw-SQL write counts as UNMAPPED, never as a pin.
   */
  async findPins(): Promise<{
    items: RestaurantPinView[];
    total: number;
    unmapped: number;
    limit: number;
  }> {
    const aggRaw = await this.repo.query(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${pairSql('')}) AS mapped FROM "restaurants"`,
    );
    // Session-71 normalization: the driver hands SELECTs as a row array, but
    // never trust the shape across wrapper versions. COUNT aggregates arrive
    // as STRINGS over pg (bigint) — Number() them.
    const aggRows = Array.isArray(aggRaw?.[0]) ? aggRaw[0] : Array.isArray(aggRaw) ? aggRaw : [];
    const agg = aggRows[0] ?? { total: 0, mapped: 0 };
    const totalAll = Number(agg.total ?? 0);
    const mappedTotal = Number(agg.mapped ?? 0);
    if (!mappedTotal) {
      return { items: [], total: 0, unmapped: totalAll, limit: MAP_PINS_CAP };
    }

    const rows = await this.repo
      .createQueryBuilder('r')
      .select([
        'r.id',
        'r.slug',
        'r.name',
        'r.cuisine',
        'r.city',
        'r.isOpen',
        'r.timeZone',
        'r.latitude',
        'r.longitude',
      ])
      .where(pairSql('r.'))
      .orderBy('r.rating', 'DESC')
      .addOrderBy('r.id', 'ASC')
      .limit(MAP_PINS_CAP)
      .getMany();

    // ONE batched hours read shared with the list/detail attaches; the slim
    // map view ships the DERIVED isOpenNow, never the raw schedule rows.
    await this.attachHours(rows);
    const items: RestaurantPinView[] = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      cuisine: r.cuisine ?? null,
      city: r.city ?? null,
      isOpen: r.isOpen,
      isOpenNow: (r as any).isOpenNow ?? r.isOpen,
      latitude: r.latitude as number,
      longitude: r.longitude as number,
    }));
    return {
      items,
      total: mappedTotal,
      unmapped: Math.max(totalAll - mappedTotal, 0),
      limit: MAP_PINS_CAP,
    };
  }

  async findOne(id: string) {
    if (!isUuid(id)) return null;
    const restaurant = await this.repo.findOne({
      where: { id },
      relations: { menuItems: true },
    });
    if (restaurant?.menuItems?.length && this.menu) {
      restaurant.menuItems = await this.menu.attachOptionGroups(restaurant.menuItems);
    }
    if (restaurant) await this.attachHours([restaurant]);
    // Session 113: the ETA rides the DETAIL read only (list/search rows stay
    // the session-79 3-statement contract; the storefront surfaces —
    // restaurant page and checkout — both consume this route).
    if (restaurant) await this.attachEta([restaurant]);
    return restaurant;
  }

  /**
   * Session 144 (order-read audit) — ONE-statement projection for the ORDER
   * paths. `getOwnedRestaurant` needs only {id, ownerId} and `create` needs
   * only {id, minOrderCents, deliveryFeeCents}, yet both called the public
   * DETAIL read above: a 6-statement pass that hydrated every menu item, its
   * option groups, opening hours and the ETA aggregate — on EVERY portal
   * inbox request, SSE stream access, status action, analytics request,
   * driver assignment and order create (query-logger evidence: owner inbox
   * was 14 statements/request, 6 of them this gate). Garbage/unknown ids
   * return null, so callers keep their exact 404/403 semantics.
   */
  async findOrderScope(id: string): Promise<
    Pick<Restaurant, 'id' | 'ownerId' | 'minOrderCents' | 'deliveryFeeCents'> | null
  > {
    if (!isUuid(id)) return null;
    return this.repo.findOne({
      where: { id },
      select: { id: true, ownerId: true, minOrderCents: true, deliveryFeeCents: true },
    });
  }

  /**
   * Distinct non-empty cuisine names for the storefront filter chips
   * (session 79). This used to load EVERY restaurant row as a FULL entity
   * (21 columns, ORDER BY name) and de-duplicate in Node — a per-request
   * allocation that grows with the table (EXPLAIN at 9k rows: width 331
   * scan + 3.1 MB quicksort) to answer a ~10-value question. One
   * SELECT DISTINCT does it column-only, index-free but 40x narrower, and
   * the sort happens where it belongs.
   */
  async distinctCuisines(): Promise<string[]> {
    const rows = await this.repo
      .createQueryBuilder('r')
      .select('DISTINCT r.cuisine', 'cuisine')
      .where('r.cuisine IS NOT NULL')
      .andWhere("TRIM(r.cuisine) <> ''")
      .orderBy('r.cuisine', 'ASC')
      .getRawMany();
    return rows.map((row: { cuisine: string }) => row.cuisine);
  }

  /**
   * Owner-or-admin WEEKLY SCHEDULE REPLACEMENT (PUT semantics). Mirrors
   * `updateOwned`'s ownership rules. Guards that class-validator cannot
   * express: duplicate dayOfWeek, opensAt === closesAt (empty window — all-day
   * is 00:00-23:59), bogus IANA zone. An empty `days` clears the schedule,
   * handing the open status back to the legacy manual `isOpen` toggle.
   */
  async replaceHours(
    id: string,
    actor: { sub: string; role: UserRole },
    dto: UpdateRestaurantHoursDto,
  ): Promise<RestaurantHoursView> {
    if (!isUuid(id)) throw new NotFoundException('Restaurant not found');
    if (!this.hours) throw new Error('RestaurantsModule wiring missing');
    const restaurant = await this.repo.findOne({ where: { id } });
    if (!restaurant) throw new NotFoundException('Restaurant not found');
    if (actor.role !== UserRole.ADMIN && restaurant.ownerId !== actor.sub) {
      throw new ForbiddenException('You do not own this restaurant');
    }

    const days = dto.days ?? [];
    const seen = new Set<number>();
    for (const d of days) {
      if (seen.has(d.dayOfWeek)) {
        throw new BadRequestException(`Duplicate dayOfWeek ${d.dayOfWeek}`);
      }
      seen.add(d.dayOfWeek);
      if (d.opensAt === d.closesAt) {
        throw new BadRequestException(
          'opensAt and closesAt must differ (all-day is 00:00-23:59)',
        );
      }
      if (!TIME_RE.test(d.opensAt) || !TIME_RE.test(d.closesAt)) {
        throw new BadRequestException('Times must be HH:MM in 24h form');
      }
    }
    if (
      dto.timeZone !== undefined &&
      dto.timeZone !== null &&
      !isValidTimeZone(dto.timeZone)
    ) {
      throw new BadRequestException('timeZone must be a valid IANA zone');
    }

    // Full replace: wipe then insert. No transaction yet — matches the
    // codebase's pre-"Unit-of-work" norm; a single-owner route tolerates it.
    await this.hours.delete({ restaurantId: id });
    const rows = days.length
      ? await this.hours.save(
          days.map((d) =>
            this.hours!.create({
              restaurantId: id,
              dayOfWeek: d.dayOfWeek,
              opensAt: d.opensAt,
              closesAt: d.closesAt,
            }),
          ),
        )
      : [];
    if (dto.timeZone !== undefined) {
      restaurant.timeZone = dto.timeZone;
      await this.repo.save(restaurant);
    }
    const sorted = [...rows].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    return {
      restaurantId: id,
      timeZone: restaurant.timeZone,
      days: sorted,
      isOpenNow:
        isOpenAt(sorted, new Date(), restaurant.timeZone ?? serverTimeZone()) ??
        restaurant.isOpen,
    };
  }

  /** Slugify a name and make it unique by appending -2, -3, etc. on collision. */
  async uniqueSlug(base: string): Promise<string> {
    const cleaned =
      base
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80) || 'restaurant';
    let candidate = cleaned;
    let n = 1;
    // loop until free; realistically 1-2 iterations
    while (await this.repo.findOne({ where: { slug: candidate }, select: { id: true } })) {
      n += 1;
      candidate = `${cleaned}-${n}`;
    }
    return candidate;
  }

  /**
   * MAP-PIN PARTNER GUARD (session 70) now lives in
   * `common/map-coordinates.ts` (`resolveCoordinatePair`) so address-book
   * pins reuse the exact same cross-field decision.
   */
  async createForOwner(
    ownerId: string,
    dto: CreateRestaurantDto,
  ): Promise<Restaurant> {
    const slug = dto.slug ? await this.uniqueSlug(dto.slug) : await this.uniqueSlug(dto.name);
    const city = dto.cityId
      ? await this.cityRepo.findOne({ where: { id: dto.cityId, isActive: true } })
      : null;
    if (dto.cityId && !city) throw new NotFoundException('City not found or inactive');
    const coordinates = resolveCoordinatePair(dto, false);
    const restaurant = this.repo.create({
      slug,
      name: dto.name,
      description: dto.description ?? null as any,
      cuisine: dto.cuisine ?? null as any,
      city: city?.name ?? dto.city ?? null as any,
      cityId: city?.id ?? null,
      address: dto.address ?? null as any,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      imageUrl: dto.imageUrl ?? null as any,
      deliveryFeeCents: dto.deliveryFeeCents ?? 0,
      minOrderCents: dto.minOrderCents ?? 0,
      avgPrepMinutes: dto.avgPrepMinutes ?? 30,
      ownerId,
    });
    return this.repo.save(restaurant);
  }

  async findOwned(ownerId: string): Promise<Restaurant[]> {
    const rows = await this.repo.find({
      where: { ownerId },
      order: { createdAt: 'DESC' },
    });
    return this.attachHours(rows);
  }

  /**
   * Shared ownership ladder for OWNED-restaurant reads and writes:
   * 404 for malformed/unknown ids (no existence oracle), 403 for a foreign
   * OWNER, ADMIN bypass. `updateOwned` and the session-98 metrics route
   * answer through this SAME code path so the semantics can never diverge.
   * Returns the FULL entity (updateOwned patches+saves it).
   */
  async getOwned(
    id: string,
    actor: { sub: string; role: UserRole },
  ): Promise<Restaurant> {
    if (!isUuid(id)) throw new NotFoundException('Restaurant not found');
    const restaurant = await this.repo.findOne({ where: { id } });
    if (!restaurant) throw new NotFoundException('Restaurant not found');
    if (actor.role !== UserRole.ADMIN && restaurant.ownerId !== actor.sub) {
      throw new ForbiddenException('You do not own this restaurant');
    }
    return restaurant;
  }

  /** Owner-or-admin update: an actor may only touch restaurants they own (admins bypass). */
  async updateOwned(
    id: string,
    actor: { sub: string; role: UserRole },
    dto: UpdateRestaurantDto,
  ): Promise<Restaurant> {
    const restaurant = await this.getOwned(id, actor);
    const patch: Partial<Restaurant> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.description !== undefined) patch.description = dto.description as any;
    if (dto.cuisine !== undefined) patch.cuisine = dto.cuisine as any;
    if (dto.cityId !== undefined) {
      const city = await this.cityRepo.findOne({
        where: { id: dto.cityId, isActive: true },
      });
      if (!city) throw new NotFoundException('City not found or inactive');
      patch.cityId = city.id;
      patch.city = city.name;
    } else if (dto.city !== undefined) {
      patch.city = dto.city as any;
      patch.cityId = null;
    }
    if (dto.address !== undefined) patch.address = dto.address as any;
    if (dto.imageUrl !== undefined) patch.imageUrl = dto.imageUrl as any;
    if (dto.deliveryFeeCents !== undefined) patch.deliveryFeeCents = dto.deliveryFeeCents;
    if (dto.minOrderCents !== undefined) patch.minOrderCents = dto.minOrderCents;
    if (dto.avgPrepMinutes !== undefined) patch.avgPrepMinutes = dto.avgPrepMinutes;
    if (dto.isOpen !== undefined) patch.isOpen = dto.isOpen;
    if (dto.latitude !== undefined || dto.longitude !== undefined) {
      const coordinates = resolveCoordinatePair(dto, true);
      patch.latitude = coordinates.latitude;
      patch.longitude = coordinates.longitude;
    }
    Object.assign(restaurant, patch);
    return this.repo.save(restaurant);
  }
}
