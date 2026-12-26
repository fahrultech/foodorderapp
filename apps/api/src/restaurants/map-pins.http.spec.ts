import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { RestaurantsController } from './restaurants.controller';
import { MAP_PINS_CAP, RestaurantsService } from './restaurants.service';
import { Restaurant } from './restaurant.entity';
import { RestaurantHours } from './restaurant-hours.entity';
import { City } from '../cities/city.entity';
import { Order } from '../orders/order.entity';
import { ErrorFormatFilter } from '../common/error-format.filter';
import { registerGlobalPipes } from '../common/app-config';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { dataSourceOptions } from '../database/data-source';

/**
 * GET /restaurants/pins — live-driver contract (Phase 35 #1, session 239).
 *
 * The map page used to fetch `GET /restaurants?limit=50`: the list clamp
 * capped pins at 50 and shipped 21 columns per row to render nine fields.
 * This suite pins the dedicated pins route over a REAL Postgres:
 *
 *  1. WIRE SHAPE: `{ items, total, unmapped, limit }`, slim nine-key rows,
 *     the literal 'pins' segment wins against `GET :id` (200, never a
 *     ParseUUIDPipe 400), and the route stays a LIVE read — never an
 *     http-cache store target (no strong ETag / Cache-Control stamp; only
 *     Express's weak auto-etag may ride).
 *  2. PAIR SEMANTICS (session-70 guard): NULL pairs and HALF pairs are
 *     excluded from items and land in `unmapped` — the expectation is
 *     derived INDEPENDENTLY in JS over raw rows, never by re-running the
 *     same SQL predicate.
 *  3. STABLE ORDER: rating DESC, then the session-237 `id ASC` tiebreaker
 *     decides rows tied on rating.
 *  4. CONSTANT STATEMENT SHAPE: exactly [aggregate, capped SELECT, batched
 *     hours] — 3 statements whatever the corpus size; the SELECT carries
 *     `LIMIT 2000` and one restaurant_hours mention (batched IN, no N+1).
 *
 * Rig: session-171/237 statement-counter template — fixtures run under
 * per-run `mpn-` slugs, isolated by namespace sweep in before/afterAll.
 */

const RUN_TAG = `mpn${process.pid}${Date.now().toString(36)}`.toLowerCase();
const FIXTURE_NAMESPACE = 'mpn-%';

const BASE_URL = process.env.DATABASE_URL;
const REQUIRED = process.env.CI === 'true';

jest.setTimeout(240_000);

const statements: string[] = [];
const counterLogger = {
  logQuery: (query: string) => {
    statements.push(query);
  },
  logQueryError: () => {},
  logQuerySlow: () => {},
  logSchemaBuild: () => {},
  logMigration: () => {},
  log: () => {},
};

async function window(fn: () => Promise<any>): Promise<string[]> {
  const start = statements.length;
  await fn();
  return statements.slice(start);
}

function read(
  app: INestApplication,
  path: string,
): Promise<{ status: number; json: any; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const req = http.request(
      { host: '127.0.0.1', port, method: 'GET', path },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json: any;
          try {
            json = JSON.parse(raw);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode!, json, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Always-on, DB-free: kills the vacuous-skip path on CI (session-171 class).
describe('map pins — CI wiring', () => {
  it('CI must provide DATABASE_URL or the pins contract would be vacuous', () => {
    if (REQUIRED && !BASE_URL) {
      throw new Error(
        'CI=true without DATABASE_URL: the map-pins pins skipped ' +
          '- restore the api job postgres service, do NOT ship a dead gate.',
      );
    }
    expect(REQUIRED && !BASE_URL).toBe(false);
  });
});

const suite = BASE_URL ? describe : describe.skip;
if (!BASE_URL) {
  console.warn(
    '[map-pins] DATABASE_URL not set - real-DataSource pins SKIPPED ' +
      '(CI fails instead of skipping).',
  );
}

suite('GET /restaurants/pins — real DataSource over real Postgres', () => {
  let ds: DataSource;
  let app: INestApplication;

  const slugOf = (n: string) => `mpn-${RUN_TAG}-${n}`;

  // Fixture ids, filled in beforeAll.
  let hiId = '';
  let tie1Id = '';
  let tie2Id = '';
  let nullId = '';
  let halfId = '';

  const TIED_RATING = 4.31;
  const HI_RATING = 4.77;

  /**
   * Independent oracle: read raw coordinate columns and apply the JS-side
   * pair rule (Number.isFinite + WGS84 bounds) — the same SEMANTICS as the
   * service predicate, but not the same code path.
   */
  async function expectedCounts(): Promise<{ mapped: number; unmapped: number }> {
    const raw = await ds.query(
      'SELECT "latitude" AS lat, "longitude" AS lng FROM "restaurants"',
    );
    let mapped = 0;
    for (const r of raw) {
      const lat = r.lat === null ? null : Number(r.lat);
      const lng = r.lng === null ? null : Number(r.lng);
      const valid =
        lat !== null &&
        lng !== null &&
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180;
      if (valid) mapped += 1;
    }
    return { mapped, unmapped: raw.length - mapped };
  }

  beforeAll(async () => {
    ds = new DataSource({
      ...(dataSourceOptions as any),
      url: BASE_URL,
      logging: true,
      logger: counterLogger as any,
    } as any);
    await ds.initialize();
    statements.length = 0;

    await ds
      .query(`DELETE FROM "restaurants" WHERE "slug" LIKE $1`, [FIXTURE_NAMESPACE])
      .catch(() => {});

    const insert = async (slug: string, name: string, rating: number, lat: any, lng: any) => {
      const rows = await ds.query(
        `INSERT INTO "restaurants" ("slug", "name", "rating", "latitude", "longitude")
         VALUES ($1, $2, $3, $4, $5) RETURNING "id"`,
        [slug, name, rating, lat, lng],
      );
      return String(rows[0].id);
    };

    hiId = await insert(slugOf('hi'), `mpn hi ${RUN_TAG}`, HI_RATING, -6.9, 107.6);
    tie1Id = await insert(slugOf('t1'), `mpn t1 ${RUN_TAG}`, TIED_RATING, -6.2, 106.8);
    tie2Id = await insert(slugOf('t2'), `mpn t2 ${RUN_TAG}`, TIED_RATING, -7.25, 112.74);
    nullId = await insert(slugOf('null'), `mpn null ${RUN_TAG}`, 5.0, null, null);
    halfId = await insert(slugOf('half'), `mpn half ${RUN_TAG}`, 5.0, -6.5, null);
    expect([tie1Id, tie2Id].sort()[0] < [tie1Id, tie2Id].sort()[1]).toBe(true);

    // One fixture carries an all-week schedule so the batched hours read and
    // the derived isOpenNow ride REAL rows, not just the legacy fallback.
    for (let d = 0; d < 7; d++) {
      await ds.query(
        `INSERT INTO "restaurant_hours" ("restaurantId", "dayOfWeek", "opensAt", "closesAt")
         VALUES ($1, $2, $3, $4)`,
        [tie1Id, d, '00:00', '23:59'],
      );
    }

    const svc = new RestaurantsService(
      ds.getRepository(Restaurant),
      ds.getRepository(City),
      undefined,
      ds.getRepository(RestaurantHours),
      ds.getRepository(Order),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'map-pins-spec-secret' })],
      controllers: [RestaurantsController],
      providers: [
        JwtAuthGuard,
        RolesGuard,
        Reflector,
        { provide: RestaurantsService, useValue: svc },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    registerGlobalPipes(app);
    app.useGlobalFilters(new ErrorFormatFilter());
    await app.listen(0);
  });

  afterAll(async () => {
    await app?.close();
    if (ds?.isInitialized) {
      await ds
        .query(`DELETE FROM "restaurants" WHERE "slug" LIKE $1`, [FIXTURE_NAMESPACE])
        .catch(() => {});
      await ds.destroy();
    }
  });

  it('200 envelope, live-read headers, fixtures split by pair validity, stable order, exactly 3 statements', async () => {
    const before = await expectedCounts();
    let body: { status: number; json: any; headers: http.IncomingHttpHeaders } | undefined;
    const stmts = await window(async () => {
      body = await read(app, '/api/restaurants/pins');
    });
    const after = await expectedCounts();

    // ---- wire shape ----
    expect(body!.status).toBe(200);
    expect(Object.keys(body!.json).sort()).toEqual(['items', 'limit', 'total', 'unmapped']);
    expect(body!.json.limit).toBe(MAP_PINS_CAP);
    // Live read, NOT an http-cache store target: the store stamps a STRONG
    // ETag + Cache-Control public/max-age (session-103); all this route may
    // carry is Express's own weak auto-etag on res.json (session-103 wire
    // truth) and no cache directives at all.
    expect(String(body!.headers.etag).startsWith('W/')).toBe(true);
    expect(body!.headers['cache-control']).toBeUndefined();

    // ---- pair semantics (JS oracle brackets the counts; concurrent suites
    // may insert rows around this read, so totals ride the [before, after]
    // window — the fixture membership asserts below are exact) ----
    expect(body!.json.total).toBeGreaterThanOrEqual(before.mapped);
    expect(body!.json.total).toBeLessThanOrEqual(after.mapped);
    expect(body!.json.unmapped).toBeGreaterThanOrEqual(before.unmapped);
    expect(body!.json.unmapped).toBeLessThanOrEqual(after.unmapped);
    // total + unmapped is the WHOLE table on both sides of the window:
    expect(body!.json.total + body!.json.unmapped).toBeGreaterThanOrEqual(before.mapped + before.unmapped);

    const ids = body!.json.items.map((p: any) => p.id);
    for (const valid of [hiId, tie1Id, tie2Id]) expect(ids).toContain(valid);
    for (const invalid of [nullId, halfId]) expect(ids).not.toContain(invalid);

    // ---- slim nine-key rows ----
    const mine = body!.json.items.find((p: any) => p.id === tie1Id);
    expect(Object.keys(mine).sort()).toEqual(
      ['city', 'cuisine', 'id', 'isOpen', 'isOpenNow', 'latitude', 'longitude', 'name', 'slug'].sort(),
    );
    expect(typeof mine.isOpenNow).toBe('boolean'); // derived (fixture carries a schedule)

    // ---- stable order: rating DESC puts `hi` before both tied rows; the
    // session-237 tiebreaker orders the tied pair by uuid ASC ----
    expect(ids.indexOf(hiId)).toBeLessThan(ids.indexOf(tie1Id));
    expect(ids.indexOf(hiId)).toBeLessThan(ids.indexOf(tie2Id));
    const [first, second] = [tie1Id, tie2Id].sort();
    expect(ids.indexOf(first)).toBeLessThan(ids.indexOf(second));

    // ---- constant statement shape ----
    expect(stmts).toHaveLength(3);
    const [agg, select, hours] = stmts;
    expect(agg).toContain('COUNT(*) FILTER');
    expect(select).toContain('LIMIT ' + MAP_PINS_CAP);
    // WIRE TRUTH (session 239): with an explicit partial select([...]),
    // typeorm 0.3.31 renders the ORDER BY id leg as the PROJECTED ALIAS
    // "r_id" instead of "r"."id" (it orders by the select-list column).
    // Same semantics; either rendering is accepted, the two-leg DESC/ASC
    // shape is what this gate pins.
    expect(select).toMatch(/ORDER BY .*"rating" DESC, .*"r(_|\.)id" ASC/);
    expect(select).toMatch(/"latitude" IS NOT NULL/);
    expect(select).toMatch(/"longitude" BETWEEN -180 AND 180/);
    expect((hours.match(/restaurant_hours/g) || []).length).toBe(1); // ONE batched IN
    expect((select.match(/restaurant_hours/g) || []).length).toBe(0);
  });

  it('the literal /pins segment wins against GET :id (200, not a ParseUUIDPipe 400)', async () => {
    const res = await read(app, '/api/restaurants/pins');
    expect(res.status).toBe(200);
    // Control: a non-uuid segment BEHIND the pins route still 400s on the pipe.
    const junk = await read(app, '/api/restaurants/not-a-uuid');
    expect(junk.status).toBe(400);
    expect(junk.json?.error?.code).toBe('BAD_REQUEST');
  });
});
