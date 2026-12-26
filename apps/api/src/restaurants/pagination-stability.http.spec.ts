import * as http from 'http';
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';

import { RestaurantsController } from './restaurants.controller';
import { RestaurantsService } from './restaurants.service';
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
 * Pagination-stability + lazyCount-shape pins (Phase 35 #2).
 *
 * Session 237 (sitemap page walk) surfaced two wire facts that today live
 * only in a scratchpad smoke and a DEVLOG line:
 *
 *  1. STABLE TOTAL ORDER: every sort branch (rating DESC / deliveryFee
 *     ASC / createdAt DESC) ties constantly — an inflated corpus is ALL
 *     default ratings — so the session-237 `addOrderBy('r.id', 'ASC')`
 *     tiebreaker is what makes an OFFSET walk across SEPARATE requests
 *     correct. This suite pins it over a REAL Postgres with fixtures tied
 *     on ALL THREE sortable columns: page1 and page2 must be disjoint,
 *     their union must equal the prefix of a full unpaginated read that
 *     mirrors the service's own ORDER BY, and the restaurant SELECT text
 *     must carry the id tiebreaker clause.
 *
 *  2. LAZYCOUNT SHAPE: typeorm 0.3.31 SelectQueryBuilder.lazyCount()
 *     SKIPS the COUNT arm when a page comes back SHORT of `take` (it
 *     derives rows.length + offset instead), EXECUTES the COUNT arm when
 *     rows === take, and ALSO executes it when a non-zero offset returned
 *     ZERO rows (offset may have crossed the end). Pinned per arm, together
 *     with the session-68/79 one-batched-hours-query attach (which the
 *     empty page skips entirely — attachHours early-returns on zero rows).
 *
 * Rig: session-171 statement-counter template (same repo, same ids) — the
 * real DataSource with a custom `logger` counts every driver statement;
 * fixtures run in PUBLIC under per-run tagged slugs/names, are isolated
 * from any concurrent suite by the `search=` tag filter, and are deleted in
 * afterAll. The full-page 3-statement pin doubles as the CONTROL that the
 * counter is alive (a dead counter yields 0 and fails the same way every
 * other statement budget would).
 */

const RUN_TAG = `pst${process.pid}${Date.now().toString(36)}`.toLowerCase();
const FIXTURE_NAMESPACE = 'pst-%';

const BASE_URL = process.env.DATABASE_URL;
const REQUIRED = process.env.CI === 'true';

// Tied on every sortable column: rating DESC, deliveryFeeCents ASC and
// createdAt DESC all collapse to the tiebreaker; only `id` separates.
const TIE_RATING = 4.13;
const TIE_FEE_CENTS = 2133;
const TIE_CREATED_AT = '2026-01-15 10:20:30.123';
const FIXTURE_COUNT = 7;

jest.setTimeout(240_000);

// Statement counter attached to the real DataSource as its TypeORM logger:
// PostgresQueryRunner.query() routes EVERY executed statement through
// logger.logQuery (typeorm 0.3.31).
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

/** Slice the counter across `fn`, returning ONLY the statements fn emitted. */
async function window(fn: () => Promise<any>): Promise<string[]> {
  const start = statements.length;
  await fn();
  return statements.slice(start);
}

function read(app: INestApplication, path: string): Promise<{ status: number; json: any }> {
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
          resolve({ status: res.statusCode!, json });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Always-on, DB-free: kills the vacuous-skip path on CI (session-171 class).
describe('pagination stability — CI wiring', () => {
  it('CI must provide DATABASE_URL or the stability pins would be vacuous', () => {
    if (REQUIRED && !BASE_URL) {
      throw new Error(
        'CI=true without DATABASE_URL: the pagination-stability pins skipped ' +
          '- restore the api job postgres service, do NOT ship a dead gate.',
      );
    }
    expect(REQUIRED && !BASE_URL).toBe(false);
  });
});

const suite = BASE_URL ? describe : describe.skip;
if (!BASE_URL) {
  console.warn(
    '[pagination-stability] DATABASE_URL not set - real-DataSource pins ' +
      'SKIPPED (CI fails instead of skipping).',
  );
}

suite('pagination stability — real DataSource over real Postgres', () => {
  let ds: DataSource;
  let app: INestApplication;
  // The tiebreaker order: fixtures' own uuids sorted ASC. Every sort branch
  // must reproduce this sequence page after page (all sort keys tie).
  let orderedIds: string[] = [];

  const slugOf = (i: number) => `pst-${RUN_TAG}-${i}`;
  const nameOf = (i: number) => `pst-stable ${RUN_TAG} dish ${i}`;

  /** Full-tag fixture predicate — matches ONLY this run's rows. */
  const WHERE_TAG = `"name" ILIKE '%${RUN_TAG}%'`;

  beforeAll(async () => {
    ds = new DataSource({
      ...(dataSourceOptions as any),
      url: BASE_URL,
      logging: true,
      logger: counterLogger as any,
    } as any);
    await ds.initialize();
    statements.length = 0; // drop the migration window before measuring

    // Sweep leftovers of THIS suite's namespace from crashed runs.
    await ds.query(`DELETE FROM "restaurants" WHERE "slug" LIKE $1`, [FIXTURE_NAMESPACE]).catch(() => {});

    // Seven rows tied on rating + deliveryFeeCents + createdAt (raw INSERT:
    // CreateDateColumn must carry the EXACT same wall string in every row).
    const inserted: { id: string }[] = [];
    for (let i = 0; i < FIXTURE_COUNT; i++) {
      const rows = await ds.query(
        `INSERT INTO "restaurants" ("slug", "name", "rating", "deliveryFeeCents", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $5) RETURNING "id"`,
        [slugOf(i), nameOf(i), TIE_RATING, TIE_FEE_CENTS, TIE_CREATED_AT],
      );
      inserted.push({ id: String(rows[0].id) });
    }
    orderedIds = inserted.map((r) => r.id).slice().sort();
    expect(orderedIds).toHaveLength(FIXTURE_COUNT);
    expect(new Set(orderedIds).size).toBe(FIXTURE_COUNT);

    const svc = new RestaurantsService(
      ds.getRepository(Restaurant),
      ds.getRepository(City),
      undefined,
      ds.getRepository(RestaurantHours),
      ds.getRepository(Order),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'pagination-stability-spec-secret' })],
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
        .query(`DELETE FROM "restaurants" WHERE "slug" LIKE $1`, [`pst-${RUN_TAG}%`])
        .catch(() => {});
      await ds.destroy();
    }
  });

  /** The service's own ORDER BY per sort branch, as raw SQL (the full,
   *  unpaginated read the pages must agree with). */
  const orderByOf = (sort: string): string =>
    sort === 'deliveryFee'
      ? '"deliveryFeeCents" ASC, "id" ASC'
      : sort === 'newest'
        ? '"createdAt" DESC, "id" ASC'
        : '"rating" DESC, "id" ASC';

  const canonicalPrefix = async (sort: string, n: number): Promise<string[]> => {
    const rows = await ds.query(
      `SELECT "id" FROM "restaurants" WHERE ${WHERE_TAG} ORDER BY ${orderByOf(sort)} LIMIT ${n}`,
    );
    return rows.map((r: any) => String(r.id));
  };

  const listUrl = (sort: string | null, page: number, limit: number) =>
    `/api/restaurants?search=${RUN_TAG}&page=${page}&limit=${limit}` +
    (sort ? `&sort=${sort}` : '');

  const idsOf = (json: any): string[] => json.items.map((r: any) => r.id);

  // ---- 1. STABLE TOTAL ORDER over all three sort branches ----

  it.each([
    ['rating (default branch)', 'rating'],
    ['deliveryFee', 'deliveryFee'],
    ['newest', 'newest'],
  ])('sort=%s: tied corpus pages without skips or duplicates and the SELECT carries the id tiebreaker', async (_label, sort) => {
    // Two consecutive page-1 requests must answer byte-identical id lists.
    const a = await read(app, listUrl(sort, 1, 3));
    const b = await read(app, listUrl(sort, 1, 3));
    expect(a.status).toBe(200);
    expect(idsOf(b.json)).toEqual(idsOf(a.json));

    const p1 = idsOf(a.json);
    const r2 = await read(app, listUrl(sort, 2, 3));
    const p2 = idsOf(r2.json);
    const r3 = await read(app, listUrl(sort, 3, 3));
    const p3 = idsOf(r3.json);

    // Disjoint across pages...
    expect(new Set([...p1, ...p2, ...p3]).size).toBe(p1.length + p2.length + p3.length);
    // ...a prefix of the full unpaginated read (7 tied rows, all pages)...
    const full = await canonicalPrefix(sort, FIXTURE_COUNT);
    expect([...p1, ...p2, ...p3]).toEqual(full);
    // ...and the tiebreaker alone decided the sequence (all keys tie).
    expect(full).toEqual(orderedIds);
    // total rides the honest COUNT arm on full pages.
    expect(a.json.total).toBe(FIXTURE_COUNT);

    // Wire shape: every page SELECT ends on `"id" ASC` and inlines the
    // window (session-237 sitemap-walk dependency, now pinned live).
    const stmts = await window(() => read(app, listUrl(sort, 2, 3)));
    const restSelect = stmts.find((s) => /FROM "restaurants"/i.test(s));
    expect(restSelect).toBeDefined();
    expect(restSelect).toMatch(/ORDER BY .*"id" ASC/i);
    expect(restSelect).toMatch(/LIMIT 3 OFFSET 3/i);
  });

  // ---- 2. lazyCount statement-shape arms ----

  it('CONTROL + full page (rows === take): EXACTLY 3 statements - select, COUNT arm, hours batch', async () => {
    const res = await read(app, listUrl('rating', 1, 3));
    expect(res.status).toBe(200);
    const stmts = await window(() => read(app, listUrl('rating', 1, 3)));
    // Counter-alive control: the shape is a KNOWN 3, not an echo of zero.
    expect(stmts.length).toBe(3);
    expect(stmts[0]).toMatch(/FROM "restaurants"/i);
    expect(stmts[0]).toMatch(/LIMIT 3 OFFSET 0/i);
    expect(stmts[1]).toMatch(/COUNT\(/i);
    expect(stmts[1]).toMatch(/FROM "restaurants"/i);
    expect(stmts[2]).toMatch(/FROM "restaurant_hours"/i);
    // One batched IN for the whole page - no N+1 hours reads.
    expect((stmts[2].match(/restaurant_hours/gi) ?? []).length).toBe(1);
    expect(res.json.total).toBe(FIXTURE_COUNT);
  });

  it('short page (rows < take): EXACTLY 2 statements - lazyCount SKIPS the COUNT arm', async () => {
    const stmts = await window(() => read(app, listUrl('newest', 1, 50)));
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/FROM "restaurants"/i);
    expect(stmts[0]).toMatch(/LIMIT 50/i);
    expect(stmts[1]).toMatch(/FROM "restaurant_hours"/i);
    for (const s of stmts) expect(s).not.toMatch(/COUNT\(/i);
    // lazyCount derived total = rows.length + offset (0 here).
    const res = await read(app, listUrl('newest', 1, 50));
    expect(res.json.total).toBe(FIXTURE_COUNT);
    expect(res.json.items).toHaveLength(FIXTURE_COUNT);
  });

  it('past-end page (zero rows, offset > 0): EXACTLY 2 statements - COUNT arm fires, hours batch skipped', async () => {
    const stmts = await window(() => read(app, listUrl('deliveryFee', 4, 3)));
    // lazyCount: empty page + hasSkip -> full COUNT executes (offset may
    // have crossed the end - total must stay honest). attachHours
    // early-returns on zero rows, so NO hours statement is emitted.
    expect(stmts.length).toBe(2);
    expect(stmts[0]).toMatch(/FROM "restaurants"/i);
    expect(stmts[0]).toMatch(/LIMIT 3 OFFSET 9/i);
    expect(stmts[1]).toMatch(/COUNT\(/i);
    const res = await read(app, listUrl('deliveryFee', 4, 3));
    expect(res.status).toBe(200);
    expect(res.json.items).toEqual([]);
    expect(res.json.total).toBe(FIXTURE_COUNT);
  });
});
