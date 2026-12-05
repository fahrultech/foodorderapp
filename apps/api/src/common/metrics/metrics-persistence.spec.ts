import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { MetricsSnapshot, RequestMetricsRegistry } from './request-metrics';
import { RequestMetricsService } from './request-metrics.service';
import {
  DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC,
  DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC,
  MetricsPersistenceService,
  resolveSnapshotIntervalSec,
  resolveSnapshotRetentionSec,
  TREND_POINTS_MAX,
  TREND_ROWS,
} from './metrics-persistence.service';
import { MetricsSnapshotRow } from './metrics-snapshot.entity';
import { computeWindowDelta } from './metrics-window';

const BOOT = Date.parse('2026-11-12T02:00:00.000Z');
const T0 = new Date('2026-11-12T03:50:00.000Z');
const T1 = new Date('2026-11-12T04:00:00.000Z');
const RID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_RID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

// Real registry output — the persisted payloads and the live snapshot are
// internally consistent cumulative pairs, exactly what production writes.
// The restaurant dimension rides the SAME registry so the session-116
// payload assertions use genuine bucket snapshots, not hand-rolled stubs.
function registryPair() {
  const reg = new RequestMetricsRegistry();
  reg.record('GET /a', 200, 10);
  reg.record('GET /a', 200, 20);
  reg.record('GET /api/restaurants/:id', 200, 30, RID);
  const previous = reg.snapshot(T0);
  const entriesPrevious = reg.restaurantEntries(T0);
  const live = reg.snapshot(T1);
  return { reg, previous, live, entriesPrevious, entriesLive: reg.restaurantEntries(T1) };
}

function makeFakes(env: Record<string, string> = {}) {
  const { reg, previous, live, entriesPrevious, entriesLive } = registryPair();
  const repo = {
    create: jest.fn((partial: Partial<MetricsSnapshotRow>) => ({ id: 'gen', ...partial })),
    save: jest.fn(async (row: MetricsSnapshotRow) => row),
    createQueryBuilder: jest.fn(() => {
      const qb: Record<string, jest.Mock> = {};
      qb.delete = jest.fn(() => qb);
      qb.where = jest.fn((_clause: string, _params: { cutoff: Date }) => qb);
      qb.execute = jest.fn(async () => ({ affected: 0 }));
      return qb;
    }),
    // REAL repo API (TypeORM refuses order-only findOne — live smoke, session 89): find+take:1.
    find: jest.fn(async () => [] as MetricsSnapshotRow[]),
    count: jest.fn(async () => 0),
  };
  const metrics = {
    registry: { bootStartedAtMs: BOOT },
    snapshot: jest.fn(() => live),
    restaurantEntries: jest.fn(() => entriesLive),
  } as unknown as RequestMetricsService;
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  const svc = new MetricsPersistenceService(
    config,
    metrics,
    repo as unknown as Repository<MetricsSnapshotRow>,
  );
  return { svc, repo, metrics, reg, previous, live, entriesPrevious, entriesLive };
}

describe('metrics snapshot env resolution', () => {
  it('METRICS_SNAPSHOT_INTERVAL_SEC: unset/empty/garbage/negative fall back to 300; 0 disables; fractions floor', () => {
    expect(resolveSnapshotIntervalSec(undefined)).toBe(DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC);
    expect(resolveSnapshotIntervalSec('')).toBe(DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC);
    expect(resolveSnapshotIntervalSec('   ')).toBe(DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC);
    expect(resolveSnapshotIntervalSec('abc')).toBe(DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC);
    expect(resolveSnapshotIntervalSec('-2')).toBe(DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC);
    expect(resolveSnapshotIntervalSec('0')).toBe(0);
    expect(resolveSnapshotIntervalSec('12.9')).toBe(12);
  });

  it('METRICS_SNAPSHOT_RETENTION_SEC: defaults to 24h; 0 is GARBAGE (zero retention would prune its own writes)', () => {
    expect(resolveSnapshotRetentionSec(undefined)).toBe(DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC);
    expect(resolveSnapshotRetentionSec('garbage')).toBe(DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC);
    expect(resolveSnapshotRetentionSec('-1')).toBe(DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC);
    expect(resolveSnapshotRetentionSec('0')).toBe(DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC);
    expect(resolveSnapshotRetentionSec('120')).toBe(120);
    expect(resolveSnapshotRetentionSec('1.5')).toBe(1);
  });
});

describe('MetricsPersistenceService.persistNow', () => {
  it('writes the full snapshot + the restaurant dimension, stamped with capturedAt + the LIVE boot, then prunes past retention', async () => {
    const { svc, repo, live, entriesLive } = makeFakes();
    const before = Date.now();
    await expect(svc.persistNow()).resolves.toBe('written');

    const created = repo.create.mock.calls[0][0];
    // Session 116: BOTH dimensions ride one row from one capture instant.
    expect(created.payload).toEqual({ ...live, restaurants: entriesLive });
    expect(created.payload).not.toHaveProperty('requests'); // global totals stay nested
    expect(Object.keys(created.payload.restaurants)).toEqual([RID]);
    expect(new Date(created.bootStartedAt).getTime()).toBe(BOOT);
    const captured = new Date(created.capturedAt).getTime();
    expect(captured).toBeGreaterThanOrEqual(before - 1);
    expect(captured).toBeLessThanOrEqual(Date.now() + 1000);

    const qb = repo.createQueryBuilder.mock.results[0].value;
    expect(qb.delete).toHaveBeenCalledTimes(1);
    // The clause must reference the RAW quoted column, not an alias —
    // DeleteQueryBuilder on this TypeORM drops the alias from FROM, so an
    // aliased predicate is a live 42P01 (session 89 smoke + direct probe).
    expect(qb.where.mock.calls[0][0]).toBe('"capturedAt" < :cutoff');
    const whereParams = qb.where.mock.calls[0][1] as { cutoff: Date };
    const expected = captured - DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC * 1000;
    expect(Math.abs(whereParams.cutoff.getTime() - expected)).toBeLessThan(1500);
    expect(qb.execute).toHaveBeenCalledTimes(1);
  });

  it('a database failure is a caught warn, not a crash: never throws out of the heartbeat', async () => {
    const { svc, repo } = makeFakes();
    repo.save.mockRejectedValueOnce(new Error('connection terminated'));
    await expect(svc.persistNow()).resolves.toBe('failed');
    expect(repo.createQueryBuilder).not.toHaveBeenCalled(); // prune skipped, row NOT assumed written
  });

  it('disabled (interval 0): persistNow touches nothing', async () => {
    const { svc, repo } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    await expect(svc.persistNow()).resolves.toBe('disabled');
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    expect(svc.enabled).toBe(false);
  });

  it('the scheduler timer exists only while enabled and is cleared on module destroy', () => {
    const on = makeFakes();
    expect((on.svc as unknown as { timer: unknown }).timer).not.toBeNull();
    on.svc.onModuleDestroy();
    expect((on.svc as unknown as { timer: unknown }).timer).toBeNull();

    const off = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    expect((off.svc as unknown as { timer: unknown }).timer).toBeNull();
  });
});

describe('MetricsPersistenceService.describe (the additive /admin/metrics fields)', () => {
  it('disabled: reports enabled=false and touches NO database', async () => {
    const { svc, repo, live } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    const { durability, window } = await svc.describe(live);
    expect(durability).toEqual({
      enabled: false,
      snapshotIntervalSec: 0,
      retentionSec: DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC,
      bootStartedAt: new Date(BOOT).toISOString(),
      stored: null,
      lastCapturedAt: null,
      bootAligned: null,
      error: false,
    });
    expect(window).toBeNull();
    expect(repo.find).not.toHaveBeenCalled();
    expect(repo.count).not.toHaveBeenCalled();
  });

  it('aligned same-boot row -> window equals the exact delta arithmetic', async () => {
    const { svc, repo, previous, live } = makeFakes();
    repo.find.mockImplementation(async () => [{
      id: 'row-1',
      capturedAt: new Date(T0.getTime() + 5000),
      bootStartedAt: new Date(BOOT),
      payload: previous,
    }]);
    repo.count.mockResolvedValue(7 as never);

    const { durability, window } = await svc.describe(live);
    expect(durability).toEqual({
      enabled: true,
      snapshotIntervalSec: DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC,
      retentionSec: DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC,
      bootStartedAt: new Date(BOOT).toISOString(),
      stored: 7,
      lastCapturedAt: new Date(T0.getTime() + 5000).toISOString(),
      bootAligned: true,
      error: false,
    });
    expect(window).toEqual(computeWindowDelta(previous, live));
    expect(window!.requests).toBe(0); // baseline IS the live state (no new traffic)
  });

  it('the window grows EXACTLY with the traffic arriving after the newest stored row', async () => {
    const { svc, repo, metrics } = makeFakes();
    const reg = new RequestMetricsRegistry();
    reg.record('GET /a', 200, 10);
    reg.record('GET /a', 200, 20);
    const base = reg.snapshot(T0);
    for (let i = 0; i < 3; i++) reg.record('GET /b', 500, 90);
    const cur = reg.snapshot(T1);
    (metrics.snapshot as jest.Mock).mockReturnValue(cur);
    repo.find.mockImplementation(async () => [{
      id: 'row-1',
      capturedAt: T0,
      bootStartedAt: new Date(BOOT),
      payload: base,
    }]);
    repo.count.mockResolvedValue(1 as never);

    const { window } = await svc.describe(cur);
    expect(window).not.toBeNull();
    expect(window!.requests).toBe(3);
    expect(window!.byStatus['5xx']).toBe(3);
    expect(window!.fiveXxRatePct).toBe(100);
    expect(window!.avgMs).toBe(90);
    // Three 90ms samples land in the leMs=100 bucket — nearest-bound estimates.
    expect(window!.p50Ms).toBe(100);
    expect(window!.p95Ms).toBe(100);
    expect(window!.fromCapturedAt).toBe(base.generatedAt);
    expect(window!.routes).toEqual([
      { route: 'GET /b', requests: 3, byStatus: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 3 }, avgMs: 90, p95Ms: 100 },
    ]);
  });

  it('a previous-BOOT row (fresh restart) -> bootAligned=false, window=null, NO cross-boot subtraction', async () => {
    const { svc, repo, live } = makeFakes();
    repo.find.mockImplementation(async () => [{
      id: 'row-old',
      capturedAt: T1,
      bootStartedAt: new Date(BOOT - 86_400_000), // yesterday's process
      payload: live, // even a "perfect" payload must never be trusted cross-boot
    }]);
    repo.count.mockResolvedValue(40 as never);

    const { durability, window } = await svc.describe(live);
    expect(durability.bootAligned).toBe(false);
    expect(durability.stored).toBe(40); // durability survives the restart — the whole point
    expect(window).toBeNull();
  });

  it('operator-corrupted payload jsonb: aligned boot but the shape guard yields window=null', async () => {
    const { svc, repo, live } = makeFakes();
    repo.find.mockImplementation(async () => [{
      id: 'row-junk',
      capturedAt: T0,
      bootStartedAt: new Date(BOOT),
      payload: { totals: 'nonsense' } as unknown as MetricsSnapshot,
    }]);
    const { durability, window } = await svc.describe(live);
    expect(durability.bootAligned).toBe(true);
    expect(window).toBeNull();
    expect(durability.error).toBe(false);
  });

  it('store errors degrade the extras, NEVER the route: error=true, window=null, no throw', async () => {
    const { svc, repo, live } = makeFakes();
    repo.find.mockRejectedValueOnce(new Error('db down'));
    const { durability, window } = await svc.describe(live);
    expect(durability.error).toBe(true);
    expect(durability.stored).toBeNull();
    expect(durability.lastCapturedAt).toBeNull();
    expect(durability.bootAligned).toBeNull();
    expect(window).toBeNull();
  });

  it('empty table: bootAligned=null, stored=0, window=null', async () => {
    const { svc, repo, live } = makeFakes();
    const { durability, window } = await svc.describe(live);
    expect(durability.stored).toBe(0);
    expect(durability.bootAligned).toBeNull();
    expect(durability.lastCapturedAt).toBeNull();
    expect(window).toBeNull();
  });

  it('decorate merges the live snapshot with the extras', async () => {
    const { svc, repo, live } = makeFakes();
    repo.find.mockRejectedValueOnce(new Error('db down'));
    const out = await svc.decorate(live);
    expect(out.generatedAt).toBe(live.generatedAt);
    expect(out.totals).toBe(live.totals);
    expect(out.durability.error).toBe(true);
    expect(out.window).toBeNull();
  });
});

describe('MetricsPersistenceService.describeRestaurant (OWNER-rung durability, session 116)', () => {
  function rowFor(payload: unknown, capturedAt = T0, bootMs = BOOT): MetricsSnapshotRow {
    return {
      id: 'row-1',
      capturedAt: new Date(capturedAt),
      bootStartedAt: new Date(bootMs),
      payload,
    } as MetricsSnapshotRow;
  }

  it('disabled: reports enabled=false and touches NO database', async () => {
    const { svc, repo, entriesLive } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d).toEqual({
      enabled: false,
      snapshotIntervalSec: 0,
      retentionSec: DEFAULT_METRICS_SNAPSHOT_RETENTION_SEC,
      bootStartedAt: new Date(BOOT).toISOString(),
      lastCapturedAt: null,
      bootAligned: null,
      restaurantsPersisted: false,
      mintedAfterBaseline: false,
      error: false,
      window: null,
    });
    expect(repo.find).not.toHaveBeenCalled();
  });

  it('aligned same-boot row with the entry -> window is exact per-bucket subtraction', async () => {
    const { svc, repo, reg, previous, entriesPrevious } = makeFakes();
    // Traffic AFTER the baseline row lands in THIS bucket: window must see ONLY it.
    reg.record('GET /api/restaurants/:id/menu', 201, 40, RID);
    reg.record('GET /api/restaurants/:id', 200, 10, OTHER_RID); // foreign, must NOT ride in
    const live = reg.restaurantSnapshot(RID, T1);
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: entriesPrevious })]);
    const d = await svc.describeRestaurant(RID, live);
    expect(d.bootAligned).toBe(true);
    expect(d.restaurantsPersisted).toBe(true);
    expect(d.mintedAfterBaseline).toBe(false);
    expect(d.window).toEqual(computeWindowDelta(entriesPrevious[RID], live));
    expect(d.window!.requests).toBe(1); // the menu POST only — never the foreign sample
    expect(d.window!.routes.map((r) => r.route)).toEqual(['GET /api/restaurants/:id/menu']);
    // The OWNER durability block carries NO global row count (session-85 rule):
    expect(d).not.toHaveProperty('stored');
  });

  it('case-insensitive id lookup: an uppercase query hits the lowercased bucket', async () => {
    const { svc, repo, previous, entriesPrevious, entriesLive } = makeFakes();
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: entriesPrevious })]);
    const d = await svc.describeRestaurant(RID.toUpperCase(), entriesLive[RID]);
    expect(d.restaurantsPersisted).toBe(true);
    expect(d.mintedAfterBaseline).toBe(false);
    expect(d.window!.requests).toBe(0); // baseline IS the live bucket state
  });

  it('minted AFTER the baseline row: honest zero baseline at the row instant, full bucket inside the window', async () => {
    const { svc, repo, previous } = makeFakes();
    // A bucket minted for an id that the shared registry NEVER saw: the
    // persisted row carries an (empty but valid) restaurants map without
    // this entry, which PROVES the mint came after the capture instant.
    const FRESH_RID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const reg2 = new RequestMetricsRegistry();
    reg2.record('GET /api/restaurants/:id', 200, 8, FRESH_RID); // mints
    reg2.record('GET /api/restaurants/:id', 304, 4, FRESH_RID); // tops up the existing bucket
    const live = reg2.restaurantSnapshot(FRESH_RID, T1);
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: {} })]);
    const d = await svc.describeRestaurant(FRESH_RID, live);
    expect(d.restaurantsPersisted).toBe(true);
    expect(d.mintedAfterBaseline).toBe(true);
    expect(d.window).not.toBeNull();
    expect(d.window!.requests).toBe(live.totals.requests); // every sample the bucket ever took
    expect(d.window!.fromCapturedAt).toBe(previous.generatedAt); // anchored at the ROW, honest span
    expect(d.window!.routes.map((r) => r.route)).toEqual(['GET /api/restaurants/:id']);
  });

  it('pre-session-116 row (no restaurants key): restaurantsPersisted=false, window=null, NO zero-clamp', async () => {
    const { svc, repo, previous, entriesLive } = makeFakes();
    repo.find.mockResolvedValue([rowFor(previous)]); // legacy global-only payload
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.bootAligned).toBe(true);
    expect(d.restaurantsPersisted).toBe(false);
    expect(d.window).toBeNull();
  });

  it('restaurants key present but NOT a map (operator garbage): same honest null', async () => {
    const { svc, repo, previous, entriesLive } = makeFakes();
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: 'nonsense' })]);
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.restaurantsPersisted).toBe(false);
    expect(d.window).toBeNull();
  });

  it('entry present but shape-corrupted: restaurantsPersisted=true, window=null', async () => {
    const { svc, repo, previous, entriesLive } = makeFakes();
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: { [RID]: { totals: 'junk' } } })]);
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.restaurantsPersisted).toBe(true);
    expect(d.window).toBeNull();
    expect(d.error).toBe(false);
  });

  it('previous-BOOT row: bootAligned=false, window=null — a restart inherits no baseline', async () => {
    const { svc, repo, previous, entriesLive, entriesPrevious } = makeFakes();
    repo.find.mockResolvedValue([rowFor({ ...previous, restaurants: entriesPrevious }, T1, BOOT - 86_400_000)]);
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.bootAligned).toBe(false);
    expect(d.restaurantsPersisted).toBe(false); // alignment gates everything downstream
    expect(d.window).toBeNull();
  });

  it('empty table: every marker honest-null, window null', async () => {
    const { svc, entriesLive } = makeFakes(); // repo.find default []
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.lastCapturedAt).toBeNull();
    expect(d.bootAligned).toBeNull();
    expect(d.window).toBeNull();
    expect(d.error).toBe(false);
  });

  it('store errors NEVER throw: error=true, window=null', async () => {
    const { svc, repo, entriesLive } = makeFakes();
    repo.find.mockRejectedValueOnce(new Error('db down'));
    const d = await svc.describeRestaurant(RID, entriesLive[RID]);
    expect(d.error).toBe(true);
    expect(d.window).toBeNull();
    expect(d.lastCapturedAt).toBeNull();
  });
});

describe('MetricsPersistenceService.freshnessInput (snapshot_stale observation, session 109)', () => {
  it('DISABLED writer: no repo touch, enabled=false carries the exemption fact', async () => {
    const { svc, repo } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    expect(await svc.freshnessInput()).toEqual({
      enabled: false,
      intervalSec: 0,
      lastCapturedAtMs: null,
    });
    expect(repo.find).not.toHaveBeenCalled();
  });

  it('enabled + newest row: reports its epoch ms with the configured interval', async () => {
    const { svc, repo } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '120' });
    const capturedAt = new Date('2026-11-20T03:00:00.000Z');
    repo.find.mockResolvedValueOnce([{ capturedAt } as unknown as MetricsSnapshotRow]);
    expect(await svc.freshnessInput()).toEqual({
      enabled: true,
      intervalSec: 120,
      lastCapturedAtMs: capturedAt.getTime(),
    });
    // The REAL repo API: find + take:1, never order-only findOne (session 89).
    expect(repo.find).toHaveBeenCalledWith({ order: { capturedAt: 'DESC' }, take: 1 });
  });

  it('enabled + empty table: lastCapturedAtMs null, NO storeError (a legit zero-rows read)', async () => {
    const { svc } = makeFakes();
    expect(await svc.freshnessInput()).toEqual({
      enabled: true,
      intervalSec: DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC,
      lastCapturedAtMs: null,
    });
  });

  it('read failure NEVER throws: surfaces as storeError=true so the rule reports UNREADABLE', async () => {
    const { svc, repo } = makeFakes();
    repo.find.mockRejectedValueOnce(new Error('relation "metrics_snapshots" does not exist'));
    expect(await svc.freshnessInput()).toEqual({
      enabled: true,
      intervalSec: DEFAULT_METRICS_SNAPSHOT_INTERVAL_SEC,
      lastCapturedAtMs: null,
      storeError: true,
    });
  });
});

describe('MetricsPersistenceService.p95TrendView (session 178, persisted p95 trends)', () => {
  const T2 = new Date('2026-11-12T04:10:00.000Z');

  // Rows are handed back DESC exactly like the real repo; payloads are
  // REAL registry snapshots so every monotonicity/shape guard is exercised
  // against production output, not stubs.
  function slowChain(bootMs: number, samples: number[]) {
    const reg = new RequestMetricsRegistry();
    const rows: MetricsSnapshotRow[] = [];
    const stamps = [T0, T1, T2];
    samples.forEach((ms, i) => {
      reg.record('GET /slow', 200, ms);
      rows.push({
        capturedAt: stamps[i],
        bootStartedAt: new Date(bootMs),
        payload: reg.snapshot(stamps[i]),
      } as unknown as MetricsSnapshotRow);
    });
    return rows.reverse(); // DESC
  }

  it('disabled writer: enabled=false, ZERO repo reads, empty series', async () => {
    const { svc, repo } = makeFakes({ METRICS_SNAPSHOT_INTERVAL_SEC: '0' });
    const view = await svc.p95TrendView(10);
    expect(view).toMatchObject({ enabled: false, rowsRead: 0, points: [], consecutiveAbove: 0, chronic: false, error: false });
    expect(repo.find).not.toHaveBeenCalled();
  });

  it('a same-boot chain yields one point per adjacent pair, oldest-first, with honest ceiling math', async () => {
    const { svc, repo } = makeFakes();
    repo.find.mockResolvedValue(slowChain(BOOT, [30, 40, 50]));
    const view = await svc.p95TrendView(10);
    // find({order,take}) only — never the session-89 rejected order findOne.
    expect(repo.find).toHaveBeenCalledWith({ order: { capturedAt: 'DESC' }, take: TREND_ROWS });
    expect(view.rowsRead).toBe(3);
    expect(view.pairSkipped).toBe(false);
    expect(view.points).toHaveLength(2);
    expect(view.points.map((p) => p.fromCapturedAt)).toEqual([T0.toISOString(), T1.toISOString()]);
    // Each window holds ONE 40ms/50ms sample -> nearest bound 50, strictly
    // above the ceiling of 10; the route row rides the SAME estimate.
    expect(view.points.map((p) => p.p95Ms)).toEqual([50, 50]);
    expect(view.points.map((p) => p.aboveCeiling)).toEqual([true, true]);
    expect(view.points[0].worstRoute).toEqual({ route: 'GET /slow', p95Ms: 50 });
    expect(view.consecutiveAbove).toBe(2);
    expect(view.chronic).toBe(true);
  });

  it('the gate is STRICT: a window estimate EXACTLY at the ceiling is not above it', async () => {
    const { svc, repo } = makeFakes();
    repo.find.mockResolvedValue(slowChain(BOOT, [30, 40, 50]));
    const view = await svc.p95TrendView(50);
    expect(view.points.map((p) => p.aboveCeiling)).toEqual([false, false]);
    expect(view.consecutiveAbove).toBe(0);
    expect(view.chronic).toBe(false);
  });

  it('ONE trailing window above the ceiling is NOT chronic — the bar is two consecutive', async () => {
    const { svc, repo } = makeFakes();
    // First window fast (10ms -> bound 10), second window slow (250 -> bound 250).
    repo.find.mockResolvedValue(slowChain(BOOT, [10, 250]));
    const view = await svc.p95TrendView(10);
    expect(view.points.map((p) => p.p95Ms)).toEqual([250]);
    expect(view.consecutiveAbove).toBe(1);
    expect(view.chronic).toBe(false);
  });

  it('a boot boundary SPLITS the series honestly: the cross-boot pair is skipped, never subtracted', async () => {
    const { svc, repo } = makeFakes();
    // Four chronologically distinct rows: TWO from boot A (one shared
    // cumulative stream, exactly like one process's ticks), TWO from boot B.
    const mk = (bootMs: number, at: Date, reg: RequestMetricsRegistry, ms: number) => {
      reg.record('GET /slow', 200, ms);
      return {
        capturedAt: at,
        bootStartedAt: new Date(bootMs),
        payload: reg.snapshot(at),
      } as unknown as MetricsSnapshotRow;
    };
    const regA = new RequestMetricsRegistry();
    const regB = new RequestMetricsRegistry();
    const r1 = mk(BOOT, new Date('2026-11-12T03:40:00.000Z'), regA, 30);
    const r2 = mk(BOOT, new Date('2026-11-12T03:50:00.000Z'), regA, 40);
    const r3 = mk(BOOT + 600_000, new Date('2026-11-12T04:00:00.000Z'), regB, 50);
    const r4 = mk(BOOT + 600_000, new Date('2026-11-12T04:10:00.000Z'), regB, 60);
    repo.find.mockResolvedValue([r4, r3, r2, r1]); // DESC, exactly as the repo returns
    const view = await svc.p95TrendView(10);
    expect(view.rowsRead).toBe(4);
    expect(view.pairSkipped).toBe(true);
    expect(view.points).toHaveLength(2); // (r1,r2) + (r3,r4); the cross-boot pair is GONE
    expect(view.points.map((p) => [p.fromCapturedAt, p.toCapturedAt])).toEqual([
      [r1.payload.generatedAt, r2.payload.generatedAt],
      [r3.payload.generatedAt, r4.payload.generatedAt],
    ]);
    // r1/r2 registries are INDEPENDENT processes' streams: window (r1,r2)
    // is r2's snapshot minus r1's on the SAME boot = the 40ms sample (bound
    // 50). Window (r3,r4) = r4 minus r3 — r3's registry recorded ONLY 50ms,
    // so its own cumulative stream subtracts to the single 60ms sample's
    // delta (bound 100 — 60ms rounds to the next bound up).
    expect(view.points.map((p) => p.requests)).toEqual([1, 1]);
    expect(view.points.map((p) => p.p95Ms)).toEqual([50, 100]);
    // Both surviving windows are above the ceiling -> chronic rides the
    // surviving same-boot windows (the split removes a pair, not the signal).
    expect(view.consecutiveAbove).toBe(2);
    expect(view.chronic).toBe(true);
  });

  it('an operator-corrupted payload row is skipped (pairSkipped), never subtracted', async () => {
    const { svc, repo } = makeFakes();
    const chain = slowChain(BOOT, [30, 40, 50]);
    // Poison the MIDDLE row's payload (DESC index 1).
    chain[1] = { ...chain[1], payload: { nope: true } } as unknown as MetricsSnapshotRow;
    repo.find.mockResolvedValue(chain);
    const view = await svc.p95TrendView(10);
    expect(view.pairSkipped).toBe(true);
    expect(view.points).toEqual([]);
    expect(view.chronic).toBe(false);
  });

  it('fewer than two rows: empty points with the rowsRead marker, chronic false', async () => {
    const { svc, repo } = makeFakes();
    repo.find.mockResolvedValue([slowChain(BOOT, [30])[0]]);
    const view = await svc.p95TrendView(10);
    expect(view).toMatchObject({ rowsRead: 1, points: [], pairSkipped: false, chronic: false, error: false });
  });

  it('a store read failure NEVER throws: error=true, empty points (dead smoke detector doctrine)', async () => {
    const { svc, repo } = makeFakes();
    repo.find.mockRejectedValueOnce(new Error('connection terminated'));
    const view = await svc.p95TrendView(10);
    expect(view).toMatchObject({ error: true, rowsRead: 0, points: [], chronic: false });
  });

  it('the series is capped at TREND_POINTS_MAX points (bounded response)', async () => {
    const { svc, repo } = makeFakes();
    const reg = new RequestMetricsRegistry();
    const stamps = Array.from({ length: TREND_POINTS_MAX + 1 }, (_, i) => new Date(T0.getTime() + i * 60_000));
    const rows = stamps.map((at) => {
      reg.record('GET /slow', 200, 30);
      return { capturedAt: at, bootStartedAt: new Date(BOOT), payload: reg.snapshot(at) } as unknown as MetricsSnapshotRow;
    });
    repo.find.mockResolvedValue(rows.slice().reverse());
    const view = await svc.p95TrendView(10);
    // 6 rows -> 5 pair windows = exactly the cap; all above a 10ms ceiling.
    expect(view.points.length).toBeLessThanOrEqual(TREND_POINTS_MAX);
    expect(view.rowsRead).toBe(TREND_POINTS_MAX + 1);
    expect(view.chronic).toBe(true);
  });
});
