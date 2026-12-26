import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { MAP_PINS_CAP, RestaurantsService } from './restaurants.service';
import { Restaurant } from './restaurant.entity';
import { UserRole } from '../users/user.entity';

function fakeRestaurant(overrides: Partial<Restaurant> = {}): Restaurant {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'test-slug',
    name: 'Test Slug',
    ownerId: 'u1',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Restaurant;
}

function build(
  existing: Restaurant[] = [fakeRestaurant()],
  menu?: { attachOptionGroups: jest.Mock },
  hours?: any,
) {
  const findOne = jest.fn(async ({ where }: any) => {
    if (where.slug) return existing.find((r) => r.slug === where.slug) ?? null;
    if (where.id) return existing.find((r) => r.id === where.id) ?? null;
    return null;
  });
  const find = jest.fn(async ({ where }: any = {}) =>
    existing.filter((r) => !where || r.ownerId === where.ownerId),
  );
  const create = jest.fn((x: any) => x);
  const save = jest.fn(async (x: any) => ({ ...fakeRestaurant(), ...x }));
  const repo: any = { findOne, find, create, save };
  const cityFindOne = jest.fn(async ({ where }: any) =>
    where.id === '33333333-3333-4333-8333-333333333333'
      ? { id: where.id, name: 'Jakarta', slug: 'jakarta', isActive: true }
      : null,
  );
  const cityRepo: any = { findOne: cityFindOne };
  return {
    findOne,
    find,
    create,
    save,
    cityFindOne,
    repo,
    service: new RestaurantsService(repo, cityRepo, menu as any, hours),
  };
}

describe('RestaurantsService.findOne — storefront option-group embed', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('embeds optionGroups on menuItems through MenuService.attachOptionGroups', async () => {
    const attach = jest.fn(async (items: any[]) =>
      items.map((i) => ({ ...i, optionGroups: [{ id: 'g1', name: 'Size' }] })),
    );
    const { service } = build(
      [fakeRestaurant({ id: ID, menuItems: [{ id: 'i1', name: 'Es Teh' } as any] })],
      { attachOptionGroups: attach },
    );

    const res = await service.findOne(ID);

    expect(attach).toHaveBeenCalledWith([{ id: 'i1', name: 'Es Teh' }]);
    expect((res as any).menuItems[0].optionGroups).toEqual([
      { id: 'g1', name: 'Size' },
    ]);
  });

  it('skips the attach for a menu-less restaurant', async () => {
    const attach = jest.fn(async (items: any[]) => items);
    const { service } = build([fakeRestaurant({ id: ID, menuItems: [] })], {
      attachOptionGroups: attach,
    });

    await service.findOne(ID);

    expect(attach).not.toHaveBeenCalled();
  });

  it('stays valid without the optional MenuService (unit harness shape)', async () => {
    const { service } = build([
      fakeRestaurant({ id: ID, menuItems: [{ id: 'i1' } as any] }),
    ]);

    const res = await service.findOne(ID);

    expect((res as any).menuItems[0].optionGroups).toBeUndefined();
  });
});

describe('RestaurantsService — owner CRUD', () => {
  describe('uniqueSlug', () => {
    it('slugifies a name', async () => {
      const { service } = build([]);
      await expect(service.uniqueSlug("Wartek 'Berkah' 24/7!")).resolves.toBe(
        'wartek-berkah-24-7',
      );
    });

    it('appends -2/-3 on collision', async () => {
      const { service } = build([
        fakeRestaurant({ slug: 'warung' }),
        fakeRestaurant({ id: '22222222-2222-4222-8222-222222222222', slug: 'warung-2' }),
      ]);
      await expect(service.uniqueSlug('Warung')).resolves.toBe('warung-3');
    });

    it('falls back to "restaurant" for empty slug', async () => {
      const { service } = build([]);
      await expect(service.uniqueSlug('   ')).resolves.toBe('restaurant');
    });
  });

  describe('createForOwner', () => {
    it('derives slug from name, stamps ownerId and defaults', async () => {
      const { service, create } = build([]);
      await service.createForOwner('u9', { name: 'Mie Ayam Jaya' } as any);
      const arg = create.mock.calls[0][0];
      expect(arg.slug).toBe('mie-ayam-jaya');
      expect(arg.ownerId).toBe('u9');
      expect(arg.deliveryFeeCents).toBe(0);
      expect(arg.minOrderCents).toBe(0);
      expect(arg.avgPrepMinutes).toBe(30);
    });

    it('honours an explicit slug', async () => {
      const { service, create } = build([]);
      await service.createForOwner('u9', {
        name: 'Warung X',
        slug: 'custom-x',
      } as any);
      expect(create.mock.calls[0][0].slug).toBe('custom-x');
    });

    it('de-duplicates an explicit slug against existing rows', async () => {
      const { service, create } = build([fakeRestaurant({ slug: 'taken' })]);
      await service.createForOwner('u9', { name: 'Whatever', slug: 'taken' } as any);
      expect(create.mock.calls[0][0].slug).toBe('taken-2');
    });

    it('stamps the caller id as ownerId', async () => {
      const { service, create } = build([]);
      await service.createForOwner('u1', { name: 'Solo' } as any);
      expect(create.mock.calls[0][0].ownerId).toBe('u1');
    });

    it('resolves cityId through the active city registry and stores its display name', async () => {
      const { service, create, cityFindOne } = build([]);
      const cityId = '33333333-3333-4333-8333-333333333333';

      await service.createForOwner('u1', { name: 'City Resto', cityId } as any);

      expect(cityFindOne).toHaveBeenCalledWith({ where: { id: cityId, isActive: true } });
      expect(create.mock.calls[0][0]).toMatchObject({ cityId, city: 'Jakarta' });
    });

    it('rejects an unknown or inactive cityId', async () => {
      const { service, create } = build([]);
      await expect(
        service.createForOwner('u1', {
          name: 'Nowhere',
          cityId: '44444444-4444-4444-8444-444444444444',
        } as any),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(create).not.toHaveBeenCalled();
    });
  });

  describe('findOwned', () => {
    it('filters by ownerId', async () => {
      const { service } = build([
        fakeRestaurant({ id: 'a', ownerId: 'u1' }),
        fakeRestaurant({ id: 'b', ownerId: 'u2' }),
      ]);
      const rows = await service.findOwned('u1');
      expect(rows.map((r) => r.id)).toEqual(['a']);
    });
  });

  describe('getOwned — shared ownership ladder (session 98)', () => {
    const owner = { sub: 'u1', role: UserRole.OWNER };
    const admin = { sub: 'u9', role: UserRole.ADMIN };

    it('returns the FULL entity for the owning actor (updateOwned patches it)', async () => {
      const { service } = build([fakeRestaurant({ ownerId: 'u1' })]);
      const res = await service.getOwned('11111111-1111-4111-8111-111111111111', owner);
      expect(res.ownerId).toBe('u1');
      expect(res.name).toBe('Test Slug');
    });

    it('malformed id → 404, unknown id → 404, foreign owner → 403, admin bypasses', async () => {
      const { service } = build([fakeRestaurant({ ownerId: 'u1' })]);
      await expect(service.getOwned('nope', owner)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.getOwned('99999999-9999-4999-8999-999999999999', owner)).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.getOwned('11111111-1111-4111-8111-111111111111', { sub: 'x', role: UserRole.OWNER })).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.getOwned('11111111-1111-4111-8111-111111111111', admin)).resolves.toBeTruthy();
    });
  });

  describe('updateOwned', () => {
    const owner = { sub: 'u1', role: UserRole.OWNER };
    const admin = { sub: 'u9', role: UserRole.ADMIN };

    it('owner updates their own restaurant', async () => {
      const { service, save } = build([fakeRestaurant({ ownerId: 'u1' })]);
      const res = await service.updateOwned('11111111-1111-4111-8111-111111111111', owner, { name: 'Renamed' } as any);
      expect((res as any).name).toBe('Renamed');
      expect(save).toHaveBeenCalled();
    });

    it('other owner gets 403', async () => {
      const { service } = build([fakeRestaurant({ ownerId: 'u1' })]);
      await expect(
        service.updateOwned('11111111-1111-4111-8111-111111111111', { sub: 'intruder', role: UserRole.OWNER }, {
          name: 'Hijacked',
        } as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('admin may update an unowned (platform) restaurant', async () => {
      const { service } = build([fakeRestaurant({ ownerId: null })]);
      const res = await service.updateOwned('11111111-1111-4111-8111-111111111111', admin, { isOpen: false } as any);
      expect((res as any).isOpen).toBe(false);
    });

    it('unknown id → 404', async () => {
      const { service } = build([]);
      await expect(service.updateOwned('nope', owner, {} as any)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('malformed uuid id → 404, never reaches Postgres', async () => {
      const { service, findOne } = build([]);
      await expect(
        service.updateOwned('00000000-not-a-uuid', owner, { name: 'X' } as any),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(findOne).not.toHaveBeenCalled();
    });

    it('never applies fields outside the DTO whitelist (e.g. rating)', async () => {
      const { service, save } = build([fakeRestaurant({ ownerId: 'u1' })]);
      await service.updateOwned('11111111-1111-4111-8111-111111111111', owner, {
        name: 'Renamed',
        rating: 500, // not a property of UpdateRestaurantDto — must be ignored
      } as any);
      const saved = save.mock.calls[0][0];
      expect(saved.name).toBe('Renamed');
      expect(saved.rating).toBeUndefined();
    });

    it('updates cityId and the city display snapshot together', async () => {
      const { service, save } = build([fakeRestaurant({ ownerId: 'u1' })]);
      const cityId = '33333333-3333-4333-8333-333333333333';

      await service.updateOwned('11111111-1111-4111-8111-111111111111', owner, {
        cityId,
      } as any);

      expect(save.mock.calls[0][0]).toMatchObject({ cityId, city: 'Jakarta' });
    });

    it('clears a stale registry link when a legacy client updates the city text', async () => {
      const { service, save } = build([
        fakeRestaurant({
          ownerId: 'u1',
          cityId: '33333333-3333-4333-8333-333333333333',
          city: 'Jakarta',
        }),
      ]);

      await service.updateOwned('11111111-1111-4111-8111-111111111111', owner, {
        city: 'Medan',
      } as any);

      expect(save.mock.calls[0][0]).toMatchObject({ cityId: null, city: 'Medan' });
    });
  });
});

describe('RestaurantsService — map-pin coordinate pair (session 70)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const owner = { sub: 'u1', role: UserRole.OWNER };

  it('create: stores a full pair verbatim', async () => {
    const { service, create } = build([]);
    await service.createForOwner('u9', {
      name: 'Peta Resto',
      latitude: -6.2088,
      longitude: 106.8456,
    } as any);
    expect(create.mock.calls[0][0]).toMatchObject({
      latitude: -6.2088,
      longitude: 106.8456,
    });
  });

  it('create: absent pair stores both null (off the map)', async () => {
    const { service, create } = build([]);
    await service.createForOwner('u9', { name: 'Tanpa Peta' } as any);
    expect(create.mock.calls[0][0]).toMatchObject({
      latitude: null,
      longitude: null,
    });
  });

  it('create: half pair is a 400 and NOTHING is written', async () => {
    const { service, create } = build([]);
    await expect(
      service.createForOwner('u9', { name: 'Setengah', latitude: -6.2 } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();

    await expect(
      service.createForOwner('u9', {
        name: 'Setengah 2',
        latitude: null,
        longitude: 106.8,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('update: both values MOVE the pin; both explicit nulls CLEAR it', async () => {
    const { service, save } = build([
      fakeRestaurant({ ownerId: 'u1', latitude: -6.1, longitude: 106.1 }),
    ]);
    await service.updateOwned(ID, owner, {
      latitude: -7.5,
      longitude: 110,
    } as any);
    expect(save.mock.calls[0][0]).toMatchObject({
      latitude: -7.5,
      longitude: 110,
    });

    await service.updateOwned(ID, owner, {
      latitude: null,
      longitude: null,
    } as any);
    expect(save.mock.calls[1][0]).toMatchObject({
      latitude: null,
      longitude: null,
    });
  });

  it('update: half pair (or one null + one value) is a 400, never saves', async () => {
    const { service, save } = build([fakeRestaurant({ ownerId: 'u1' })]);
    for (const half of [
      { longitude: 106.8 },
      { latitude: -6.2, longitude: null },
      { latitude: null, longitude: 106.8 },
    ]) {
      await expect(service.updateOwned(ID, owner, half as any)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('update: a no-coordinate patch leaves the pair UNTOUCHED', async () => {
    const { service, save } = build([
      fakeRestaurant({ ownerId: 'u1', latitude: -6.9, longitude: 107.6 }),
    ]);
    await service.updateOwned(ID, owner, { name: 'Renamed Only' } as any);
    const saved = save.mock.calls[0][0];
    expect(saved.latitude).toBe(-6.9);
    expect(saved.longitude).toBe(107.6);
  });
});

const SAT_NOON_WIB = new Date('2026-11-07T05:00:00Z'); // Sat 12:00 Asia/Jakarta

function hoursMock(rows: any[] = []) {
  return {
    find: jest.fn(async () => rows),
    delete: jest.fn(async () => ({ affected: rows.length })),
    create: jest.fn((x: any) => x),
    save: jest.fn(async (x: any) => x),
  };
}

describe('RestaurantsService — open-hours attach (session 68)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const ID2 = '22222222-2222-4222-8222-222222222222';

  it('derives isOpenNow from the schedule, overriding a closed manual column', async () => {
    const hours = hoursMock([
      { restaurantId: ID, dayOfWeek: 6, opensAt: '07:00', closesAt: '23:00' },
    ]);
    const { service } = build([fakeRestaurant({ id: ID })], undefined, hours);
    const [out] = await service.attachHours(
      [fakeRestaurant({ id: ID, timeZone: 'Asia/Jakarta', isOpen: false })],
      SAT_NOON_WIB,
    );
    expect((out as any).isOpenNow).toBe(true);
    expect((out as any).hours).toHaveLength(1);
  });

  it('falls back to the legacy manual column when the restaurant has NO rows', async () => {
    const hours = hoursMock([]);
    const { service } = build([], undefined, hours);
    const [out] = await service.attachHours(
      [fakeRestaurant({ id: ID, isOpen: false })],
      SAT_NOON_WIB,
    );
    expect((out as any).isOpenNow).toBe(false);
    expect((out as any).hours).toEqual([]);
  });

  it('loads ONE batched IN query for a whole page (no N+1)', async () => {
    const hours = hoursMock([]);
    const { service } = build([], undefined, hours);
    await service.attachHours(
      [fakeRestaurant({ id: ID }), fakeRestaurant({ id: ID2 })],
      SAT_NOON_WIB,
    );
    expect(hours.find).toHaveBeenCalledTimes(1);
  });

  it('findOne and findOwned both run the attach pass', async () => {
    const hours = hoursMock([]);
    const { service } = build([fakeRestaurant({ id: ID })], undefined, hours);
    const spy = jest.spyOn(service, 'attachHours');
    await service.findOne(ID);
    expect(spy).toHaveBeenCalledTimes(1);
    await service.findOwned('u1');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('stays a no-op without the optional hours repo (unit harness shape)', async () => {
    const { service } = build([fakeRestaurant({ id: ID })]);
    const res = await service.findOne(ID);
    expect((res as any).isOpenNow).toBeUndefined();
    expect((res as any).hours).toBeUndefined();
  });
});

describe('RestaurantsService.replaceHours (session 68)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const owner = { sub: 'u1', role: UserRole.OWNER };

  it('full replace: delete, sorted insert, timeZone write, honest view', async () => {
    const hours = hoursMock();
    const { service, save } = build([fakeRestaurant({ id: ID })], undefined, hours);
    const view = await service.replaceHours(ID, owner, {
      timeZone: 'Asia/Makassar',
      days: [
        { dayOfWeek: 3, opensAt: '09:00', closesAt: '17:00' },
        { dayOfWeek: 1, opensAt: '08:00', closesAt: '22:00' },
      ],
    } as any);
    expect(hours.delete).toHaveBeenCalledWith({ restaurantId: ID });
    expect(view.days.map((d) => d.dayOfWeek)).toEqual([1, 3]);
    expect(view.restaurantId).toBe(ID);
    expect(typeof view.isOpenNow).toBe('boolean');
    // The IANA zone was persisted through the restaurant repo.
    expect(save).toHaveBeenCalled();
    expect(save.mock.calls[0][0]).toMatchObject({ timeZone: 'Asia/Makassar' });
  });

  it('omitted timeZone keeps the stored zone (no entity save)', async () => {
    const hours = hoursMock();
    const { service, save } = build(
      [fakeRestaurant({ id: ID, timeZone: 'UTC' })],
      undefined,
      hours,
    );
    const view = await service.replaceHours(ID, owner, {
      days: [{ dayOfWeek: 2, opensAt: '10:00', closesAt: '20:00' }],
    } as any);
    expect(save).not.toHaveBeenCalled();
    expect(view.timeZone).toBe('UTC');
  });

  it('empty days CLEARS the schedule and the status falls back to the manual column', async () => {
    const hours = hoursMock();
    const { service } = build(
      [fakeRestaurant({ id: ID, isOpen: false })],
      undefined,
      hours,
    );
    const view = await service.replaceHours(ID, owner, { days: [] } as any);
    expect(hours.delete).toHaveBeenCalled();
    expect(hours.save).not.toHaveBeenCalled();
    expect(view.days).toEqual([]);
    expect(view.isOpenNow).toBe(false); // manual column, deterministic
  });

  it('rejects a duplicate weekday and an empty window', async () => {
    const hours = hoursMock();
    const { service } = build([fakeRestaurant({ id: ID })], undefined, hours);
    await expect(
      service.replaceHours(ID, owner, {
        days: [
          { dayOfWeek: 1, opensAt: '08:00', closesAt: '12:00' },
          { dayOfWeek: 1, opensAt: '13:00', closesAt: '22:00' },
        ],
      } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.replaceHours(ID, owner, {
        days: [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '08:00' }],
      } as any),
    ).rejects.toThrow(/must differ/);
    expect(hours.delete).not.toHaveBeenCalled();
  });

  it('rejects a bogus IANA zone before touching anything', async () => {
    const hours = hoursMock();
    const { service } = build([fakeRestaurant({ id: ID })], undefined, hours);
    await expect(
      service.replaceHours(ID, owner, {
        timeZone: 'Mars/Olympus',
        days: [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '22:00' }],
      } as any),
    ).rejects.toThrow(/valid IANA zone/);
    expect(hours.delete).not.toHaveBeenCalled();
    expect(hours.save).not.toHaveBeenCalled();
  });

  it('ownership rules mirror updateOwned: 403 foreign owner, 404 unknown, 404 malformed, admin bypasses', async () => {
    const hours = hoursMock();
    const days = [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '22:00' }];
    const { service } = build(
      [fakeRestaurant({ id: ID, ownerId: 'someone-else' })],
      undefined,
      hours,
    );
    await expect(service.replaceHours(ID, owner, { days } as any)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      service.replaceHours('33333333-3333-4333-8333-333333333333', owner, { days } as any),
    ).rejects.toThrow(NotFoundException);
    await expect(service.replaceHours('not-a-uuid', owner, { days } as any)).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.replaceHours(ID, { sub: 'someone-else', role: UserRole.ADMIN }, { days } as any),
    ).resolves.toMatchObject({ restaurantId: ID });
  });
});


/**
 * Session 79 — PERF CONTRACT (docs/ROADMAP.md Phase 6 "N+1 sweep on the
 * /restaurants list"). The live query-logger proved the list path emits a
 * CONSTANT 3 statements regardless of limit (no N+1; the session recorded
 * it again post-change). These specs pin the query shapes that replaced the
 * measured bottlenecks so a future refactor cannot silently resurrect the
 * full-table entity load, the un-indexable LIKE, or the join-based city
 * filter's extra DISTINCT-ids statement.
 */
describe('RestaurantsService.findAll — query shapes (perf contract)', () => {
  function qbHarness(rawRows: any[] = []) {
    const andWhereArgs: { sql: any; params?: any }[] = [];
    const other: string[] = [];
    const orderByArgs: string[][] = [];
    const track = (method: string) => (...args: any[]) => {
      if (method === 'andWhere') andWhereArgs.push({ sql: args[0], params: args[1] });
      // Session 237: ORDER BY legs need their ARGUMENTS pinned, not just the
      // call order — the walk-stability contract is about WHICH columns.
      else if (method === 'orderBy' || method === 'addOrderBy') orderByArgs.push([method, ...args.map(String)]);
      else other.push(method);
      return qb;
    };
    const qb: any = {
      andWhere: track('andWhere'),
      orWhere: track('orWhere'),
      leftJoin: track('leftJoin'),
      orderBy: track('orderBy'),
      addOrderBy: track('addOrderBy'),
      skip: track('skip'),
      take: track('take'),
      select: jest.fn(track('select')),
      where: jest.fn(track('where')),
      getManyAndCount: jest.fn(async () => [[], 0]),
      getRawMany: jest.fn(async () => rawRows),
    };
    const repo: any = { createQueryBuilder: jest.fn(() => qb) };
    const service = new RestaurantsService(repo, {} as any);
    return { qb, service, andWhereArgs, other, orderByArgs };
  }

  /** Flatten Brackets arms: replay the whereFactory the way SQL-build does. */
  function flatten(andWhereArgs: { sql: any; params?: any }[]) {
    const flat: { sql: string; params?: any }[] = [];
    for (const { sql, params } of andWhereArgs) {
      if (sql && typeof sql.whereFactory === 'function') {
        const sub: any = {
          where: (s2: string, p2: any) => (flat.push({ sql: s2, params: p2 }), sub),
          orWhere: (s2: string, p2: any) => (flat.push({ sql: s2, params: p2 }), sub),
        };
        sql.whereFactory(sub);
      } else if (typeof sql === 'function') {
        const sub: any = {
          where: (s2: string, p2: any) => (flat.push({ sql: s2, params: p2 }), sub),
          orWhere: (s2: string, p2: any) => (flat.push({ sql: s2, params: p2 }), sub),
        };
        sql(sub);
      } else {
        flat.push({ sql, params });
      }
    }
    return flat;
  }

  it('search uses plain ILIKE (pg_trgm-indexable), NOT LOWER() LIKE', async () => {
    const { service, andWhereArgs, other } = qbHarness();
    await service.findAll({ search: 'Rice' });
    const preds = flatten(andWhereArgs);
    expect(preds.map((p) => p.sql)).toEqual(['r.name ILIKE :s', 'r.cuisine ILIKE :s']);
    expect(preds[0].params).toEqual({ s: '%rice%' });
    expect(preds.every((p) => !String(p.sql).includes('LOWER'))).toBe(true);
  });

  it('search escapes LIKE metacharacters: typed % _ \\ match literally', async () => {
    const { service, andWhereArgs } = qbHarness();
    await service.findAll({ search: '50%_off\\x' });
    const preds = flatten(andWhereArgs);
    expect(preds[0].params).toEqual({ s: '%50\\%\\_off\\\\x%' });
  });

  it('city filter is a single EXISTS semi-join — no leftJoin (one list query, no DISTINCT-ids pass)', async () => {
    const { service, andWhereArgs, other } = qbHarness();
    await service.findAll({ city: 'Bandung' });
    expect(other).not.toContain('leftJoin');
    const preds = flatten(andWhereArgs);
    expect(preds[0].sql).toContain('EXISTS (SELECT 1 FROM cities c');
    expect(preds[0].sql).toContain('(r."cityId" IS NULL AND LOWER(r.city) = :city)');
    expect(preds[0].params).toEqual({ city: 'bandung' });
  });

  it.each([
    [undefined, ['orderBy', 'r.rating', 'DESC']],
    ['rating', ['orderBy', 'r.rating', 'DESC']],
    ['deliveryFee', ['orderBy', 'r.deliveryFeeCents', 'ASC']],
    ['newest', ['orderBy', 'r.createdAt', 'DESC']],
    ['junk', ['orderBy', 'r.rating', 'DESC']],
  ])('EVERY sort branch carries the r.id ASC tiebreaker (sort=%s) — stable OFFSET walks (session 237)', async (sort, primary) => {
    // The sitemap list crawler reads the public list page by page; without a
    // unique final key, rows tied on the primary column can shift across
    // pages between requests (skip + duplicate). Pinned per branch: primary
    // leg first, exactly one addOrderBy('r.id','ASC') after it.
    const { service, orderByArgs } = qbHarness();
    await service.findAll({ sort } as any);
    expect(orderByArgs).toEqual([primary, ['addOrderBy', 'r.id', 'ASC']]);
  });

  it('the tiebreaker rides WITH the primary sort in one ORDER BY (live-driver SQL probe)', async () => {
    // TypeORM composes orderBy + addOrderBy into a single ORDER BY clause —
    // proved here against the real driver class, not a mock's call log: the
    // walk-stability property lives in the emitted SQL text.
    const { DataSource } = require('typeorm');
    const ds = new DataSource({ type: 'postgres', synchronize: false });
    const qb = ds
      .createQueryBuilder()
      .select('r')
      .from('restaurants', 'r')
      .orderBy('r.rating', 'DESC')
      .addOrderBy('r.id', 'ASC')
      .skip(50)
      .take(50);
    const sql = qb.getSql();
    expect(sql).toMatch(/ORDER BY r\.rating DESC, r\.id ASC/);
    expect(/LIMIT 50 OFFSET/i.test(sql)).toBe(true);
    await ds.destroy().catch(() => undefined);
  });

  it('distinctCuisines runs SELECT DISTINCT cuisine and returns plain strings', async () => {
    const { qb, service } = qbHarness([
      { cuisine: 'Indonesian' },
      { cuisine: 'Japanese' },
    ]);
    const out = await service.distinctCuisines();
    expect(out).toEqual(['Indonesian', 'Japanese']);
    expect(qb.select).toHaveBeenCalledWith('DISTINCT r.cuisine', 'cuisine');
    expect(qb.where).toHaveBeenCalledWith('r.cuisine IS NOT NULL');
    expect(qb.getRawMany).toHaveBeenCalled();
  });

  it('findAll keeps hours on ONE batched-IN query regardless of page size (the no-N+1 contract)', async () => {
    const hours = { find: jest.fn(async () => []) };
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn(async () => [
        [0, 1, 2].map((n) => ({
          id: `11111111-1111-4111-8111-1111111111${n}1`,
          isOpen: true,
          timeZone: null,
        })),
        3,
      ]),
    };
    const repo: any = { createQueryBuilder: jest.fn(() => qb) };
    const service = new RestaurantsService(repo, {} as any, undefined, hours as any);
    const res = await service.findAll({ limit: 50 });
    expect(res.total).toBe(3);
    expect(hours.find).toHaveBeenCalledTimes(1);
    expect((hours.find.mock.calls[0] as any)[0].where.restaurantId).toBeDefined();
  });
});


/**
 * Session 144 — PERF CONTRACT (docs/ROADMAP.md Phase 16 "query-logger +
 * EXPLAIN audit of the ORDER reads"). The query logger caught the order
 * paths (getOwnedRestaurant gate + POST /orders pricing) running the FULL
 * public DETAIL read — 6 statements, every menu item + option groups +
 * hours + ETA hydrated — where they only ever read {id, ownerId} or
 * {id, minOrderCents, deliveryFeeCents}. findOrderScope is the one-statement
 * projection; these pins stop a refactor from routing the order paths back
 * through the detail read (or growing this one).
 */
describe('RestaurantsService.findOrderScope — order-path projection (perf contract)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';

  it('ONE repo read with the column projection, NO relations and no embeds', async () => {
    const findOne = jest.fn(async () => ({
      id: ID,
      ownerId: 'o1',
      minOrderCents: 1000,
      deliveryFeeCents: 300,
    }));
    const menu = { attachOptionGroups: jest.fn() };
    const hours = { find: jest.fn() };
    const service = new RestaurantsService(
      { findOne } as any,
      {} as any,
      menu as any,
      hours as any,
    );
    const out = await service.findOrderScope(ID);
    expect(out).toEqual({ id: ID, ownerId: 'o1', minOrderCents: 1000, deliveryFeeCents: 300 });
    const args = (findOne as jest.Mock).mock.calls[0][0];
    expect(args.relations).toBeUndefined();
    expect(args.select).toEqual({
      id: true,
      ownerId: true,
      minOrderCents: true,
      deliveryFeeCents: true,
    });
    expect(findOne).toHaveBeenCalledTimes(1);
    // none of the detail embeds may run
    expect((menu.attachOptionGroups as jest.Mock).mock.calls.length).toBe(0);
    expect((hours.find as jest.Mock).mock.calls.length).toBe(0);
  });

  it('answers null for a non-uuid id WITHOUT touching the repo (404 semantics ride)', async () => {
    const findOne = jest.fn();
    const service = new RestaurantsService({ findOne } as any, {} as any);
    await expect(service.findOrderScope('garbage')).resolves.toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });
});

/**
 * Phase 35 #1 — GET /restaurants/pins service contract. The map's question is
 * "every valid-pair restaurant, slim, bounded" — pinned here: the FILTER
 * aggregate drives total/unmapped, the QB carries the valid-pair predicate +
 * stable order + hard cap, the hours read stays a single batched-IN, and the
 * slim view exposes EXACTLY the nine PinnedRestaurant fields (never the raw
 * schedule rows, never menu/pricing columns).
 */
describe('RestaurantsService.findPins — all-public map pins (Phase 35 #1)', () => {
  const PIN_A = 'aaaaaaaa-4aaa-4aaa-8aaa-aaaaaaaaaaaa';
  const PIN_B = 'bbbbbbbb-4bbb-4bbb-8bbb-bbbbbbbbbbbb';

  function pinsHarness(
    agg: any,
    rows: any[] = [],
    hours?: { find: jest.Mock },
  ) {
    const calls: string[] = [];
    const qb: any = {
      select: jest.fn((...a: any[]) => (calls.push(`select:${JSON.stringify(a[0])}`), qb)),
      where: jest.fn((sql: string) => (calls.push(`where:${sql}`), qb)),
      orderBy: jest.fn((...a: string[]) => (calls.push(`orderBy:${a.join(',')}`), qb)),
      addOrderBy: jest.fn((...a: string[]) => (calls.push(`addOrderBy:${a.join(',')}`), qb)),
      limit: jest.fn((n: number) => (calls.push(`limit:${n}`), qb)),
      getMany: jest.fn(async () => rows),
    };
    const repo: any = {
      createQueryBuilder: jest.fn(() => qb),
      query: jest.fn(async () => agg),
    };
    const service = new RestaurantsService(
      repo,
      {} as any,
      undefined,
      hours as any,
    );
    return { repo, qb, calls, service };
  }

  it('maps the slim view: exactly nine keys per pin, schedule rows never leak', async () => {
    const rows = [
      {
        id: PIN_A,
        slug: 'a',
        name: 'A',
        cuisine: null,
        city: undefined,
        isOpen: true,
        timeZone: null,
        latitude: -6.1,
        longitude: 106.8,
        // hydrated extras a partial-select entity never carries, but attach
        // internals must not leak either:
        rating: 4.5,
        description: 'should not ship',
      },
    ];
    const hours = { find: jest.fn(async () => []) };
    const { service } = pinsHarness([{ total: '1', mapped: '1' }], rows, hours);
    const out = await service.findPins();
    expect(out.items).toHaveLength(1);
    expect(Object.keys(out.items[0]).sort()).toEqual(
      ['city', 'cuisine', 'id', 'isOpen', 'isOpenNow', 'latitude', 'longitude', 'name', 'slug'].sort(),
    );
    expect(out.items[0]).toMatchObject({ cuisine: null, city: null, isOpenNow: true });
    expect((out.items[0] as any).hours).toBeUndefined();
    expect((out.items[0] as any).description).toBeUndefined();
    expect(out.total).toBe(1);
    expect(out.unmapped).toBe(0);
    expect(out.limit).toBe(MAP_PINS_CAP);
    // hours stays ONE batched-IN read (session-68 contract)
    expect(hours.find).toHaveBeenCalledTimes(1);
  });

  it('aggregate is the truth: string bigints coerce, tuple-shaped driver output normalizes', async () => {
    // pg delivers COUNT aggregates as STRINGS; a defensive [rows] tuple shape
    // (session-71 class) must not crash the read.
    const rows = [
      { id: PIN_A, slug: 'a', name: 'A', isOpen: true, timeZone: null, latitude: 1, longitude: 2 },
      { id: PIN_B, slug: 'b', name: 'B', isOpen: true, timeZone: null, latitude: 3, longitude: 4 },
    ];
    const { service } = pinsHarness([[{ total: '7', mapped: '2' }]], rows);
    const out = await service.findPins();
    expect(out.total).toBe(2);
    expect(out.unmapped).toBe(5);
    expect(out.items.map((p) => p.id)).toEqual([PIN_A, PIN_B]);
    // optional hours repo absent: isOpenNow falls back to isOpen (session-68 rule)
    expect(out.items.every((p) => p.isOpenNow === p.isOpen)).toBe(true);
  });

  it('zero pins: 1 statement only — no QB, no hours read; unmapped still honest', async () => {
    const hours = { find: jest.fn() };
    const { repo, service } = pinsHarness([{ total: '3', mapped: '0' }], [], hours);
    const out = await service.findPins();
    expect(out).toEqual({ items: [], total: 0, unmapped: 3, limit: MAP_PINS_CAP });
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
    expect(hours.find).not.toHaveBeenCalled();
  });

  it('QB shape: valid-pair predicate + rating DESC / id ASC + hard cap', async () => {
    const { service, calls } = pinsHarness([{ total: '1', mapped: '1' }], []);
    // mapped>0 forces the QB leg; rows empty only skips the hours read
    const out = await service.findPins();
    expect(out.items).toEqual([]);
    const where = calls.find((c) => c.startsWith('where:')) ?? '';
    for (const frag of [
      'latitude IS NOT NULL',
      'longitude IS NOT NULL',
      'latitude BETWEEN -90 AND 90',
      'longitude BETWEEN -180 AND 180',
    ]) {
      expect(where).toContain(frag);
    }
    expect(calls).toContain('orderBy:r.rating,DESC');
    expect(calls).toContain('addOrderBy:r.id,ASC');
    expect(calls).toContain(`limit:${MAP_PINS_CAP}`);
    // the aggregate rides the SAME predicate (single definition)
    expect(calls.some((c) => c.startsWith('where:') && c.includes('BETWEEN -90 AND 90'))).toBe(true);
  });
});
