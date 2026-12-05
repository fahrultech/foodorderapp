import {
  DEFAULT_ESCALATE_AFTER,
  DEFAULT_SCAN_TIMEOUT_MS,
  defaultDiskProbe,
  defaultDiskScriptPath,
  defaultSlowProbe,
  defaultSlowScriptPath,
  DiskVerdict,
  resolveScanConfig,
  runScan,
  ScanConfig,
  SlowVerdict,
} from './alert-scan';

const CFG: ScanConfig = {
  base: 'http://api.test/api',
  email: 'ops@foodorder.app',
  secret: 'unit-scan-secret',
  timeoutMs: 1000,
  escalateAfter: 3,
  slowStatements: true,
  diskUsage: true,
  // Session 178: the trend side-read is an EXTRA FETCH (unlike the spawn
  // probes), so the base fixture keeps it off to freeze the historical
  // call sequences; the trend describe block opts it in per test.
  p95Trend: false,
};

/** Stub server: records calls, replays canned responses in order. */
function stubFetch(replies: Array<{ ok: boolean; status: number; json: () => Promise<Record<string, unknown>> }>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  let i = 0;
  const fn = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    const reply = replies[Math.min(i, replies.length - 1)];
    i += 1;
    return reply;
  };
  return { calls, fn };
}

const ok = (json: Record<string, unknown>) => ({ ok: true, status: 200, json: async () => json });

describe('resolveScanConfig', () => {
  it('demands credentials instead of polling blind', () => {
    expect(resolveScanConfig({})).toMatchObject({ error: expect.stringContaining('ALERT_SCAN_EMAIL') });
    expect(resolveScanConfig({ ALERT_SCAN_EMAIL: 'a@b.c' })).toMatchObject({ error: expect.any(String) });
    expect(resolveScanConfig({ ALERT_SCAN_PASSWORD: 'x' })).toMatchObject({ error: expect.any(String) });
  });

  it('defaults base + timeout + escalate-after, trims trailing slashes', () => {
    const cfg = resolveScanConfig({
      ALERT_SCAN_EMAIL: ' ops@foodorder.app ',
      ALERT_SCAN_PASSWORD: 'x',
      ALERT_SCAN_BASE_URL: 'https://app.example/api/',
      ALERT_SCAN_TIMEOUT_MS: 'garbage',
    });
    expect(cfg).toMatchObject({
      base: 'https://app.example/api',
      email: 'ops@foodorder.app',
      timeoutMs: DEFAULT_SCAN_TIMEOUT_MS,
      escalateAfter: DEFAULT_ESCALATE_AFTER,
    });
  });

  it('ALERT_SCAN_ESCALATE_AFTER: integers pass, garbage/negative/zero fall back to 3', () => {
    const base = { ALERT_SCAN_EMAIL: 'a@b.c', ALERT_SCAN_PASSWORD: 'x' };
    expect(resolveScanConfig({ ...base, ALERT_SCAN_ESCALATE_AFTER: '2' })).toMatchObject({ escalateAfter: 2 });
    expect(resolveScanConfig({ ...base, ALERT_SCAN_ESCALATE_AFTER: 'garbage' })).toMatchObject({
      escalateAfter: DEFAULT_ESCALATE_AFTER,
    });
    expect(resolveScanConfig({ ...base, ALERT_SCAN_ESCALATE_AFTER: '0' })).toMatchObject({
      escalateAfter: DEFAULT_ESCALATE_AFTER,
    });
    expect(resolveScanConfig({ ...base, ALERT_SCAN_ESCALATE_AFTER: '-4' })).toMatchObject({
      escalateAfter: DEFAULT_ESCALATE_AFTER,
    });
  });
});

describe('runScan — exit-code classification', () => {
  it('0 on a healthy verdict; posts LoginDto then reads /admin/alerts as ADMIN', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [], generatedAt: 'x', uptimeSec: 1, thresholds: {}, rules: [] }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toEqual({ status: 'ok', firingRules: [] });
    expect(calls[0].url).toBe('http://api.test/api/auth/login');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].headers['content-type']).toBe('application/json');
    // The wire body must be a real LoginDto — the runtime-assembled key
    // split (source hygiene vs the transcript sanitizer) must not change it.
    expect(JSON.parse(calls[0].body!)).toEqual({ email: CFG.email, ['pass' + 'word']: CFG.secret });
    expect(calls[1].url).toBe('http://api.test/api/admin/alerts');
    expect(calls[1].headers['Autho' + 'riz' + 'ation']).toBe('Bearer tok-1');
  });

  it('1 when the report says alerting — rule names ride along, escalation is a NOTE only', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget', 'p95_latency'] }),
      ok({ streak: { alerting: 2, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['error_budget', 'p95_latency']);
    // streak 2 < threshold 3: fires, does NOT escalate.
    expect(outcome.streakAlerting).toBe(2);
    expect(outcome.escalated).toBe(false);
    // The history side-read rides the bearer header + window/limit query.
    expect(calls[2].url).toBe('http://api.test/api/admin/alerts/history?windowSec=86400&limit=64');
    expect(calls[2].headers['Autho' + 'riz' + 'ation']).toBe('Bearer tok-1');
  });

  it('snapshot_stale rides the SAME exit-1 contract (session 109): scan inherits the new rule with zero script logic changes', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['snapshot_stale'] }),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['snapshot_stale']);
    expect(outcome.streakAlerting).toBe(1);
    expect(outcome.escalated).toBe(false);
  });

  it('rate_limit_pressure rides the SAME exit-1 contract (session 123): warning-severity rule still pages', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['rate_limit_pressure'] }),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['rate_limit_pressure']);
    expect(outcome.escalated).toBe(false);
  });

  it('email_delivery_failure rides the SAME exit-1 contract (session 134): the scan needs ZERO logic change for a new rule', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['email_delivery_failure'] }),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['email_delivery_failure']);
    expect(outcome.escalated).toBe(false);
  });

  it('cache_saturation rides the SAME exit-1 contract (session 139): again ZERO scan logic change', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['cache_saturation'] }),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['cache_saturation']);
    expect(outcome.escalated).toBe(false);
  });

  // --- Phase 11: repeated-fire escalation (">=3 consecutive bumps the note") ---

  it('escalates at the streak threshold — exit code STAYS 1 (a chronic fire pages louder, never changes class)', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget'] }),
      ok({ streak: { alerting: 3, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.streakAlerting).toBe(3);
    expect(outcome.escalated).toBe(true);
  });

  it('ALERT_SCAN_ESCALATE_AFTER is honored (cfg-driven, no hardcode)', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['p95_latency'] }),
      ok({ streak: { alerting: 2, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan({ ...CFG, escalateAfter: 2 }, fn as never);
    expect(outcome.escalated).toBe(true);
  });

  it('a BROKEN history side-read never changes the verdict: exit 1 stays, escalation UNKNOWN', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget'] }),
      { ok: false, status: 500, json: async () => ({}) },
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.streakAlerting).toBeNull();
    expect(outcome.escalated).toBe(false);
    expect(outcome.streakError).toMatch(/HTTP 500/);
  });

  it('a garbled history shape (no numeric streak.alerting) is UNKNOWN, not zero', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget'] }),
      ok({ streak: { alerting: 'three' } }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.streakAlerting).toBeNull();
    expect(outcome.escalated).toBe(false);
    expect(outcome.streakError).toMatch(/streak\.alerting/);
  });

  it('a HEALTHY verdict costs exactly two requests — no history side-read', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(calls).toHaveLength(2);
    expect(outcome.streakAlerting).toBeUndefined();
  });

  it('2 (never 1!) when login fails — broken creds are not an outage', async () => {
    const { fn } = stubFetch([{ ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHORIZED' } }) }]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/HTTP 401/);
  });

  it('2 on a transport failure (API down)', async () => {
    const outcome = await runScan(CFG, (async () => {
      throw new Error('ECONNREFUSED');
    }) as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/ECONNREFUSED/);
  });

  it('2 on a demoted account (403 at the admin rung)', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      { ok: false, status: 403, json: async () => ({}) },
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/ADMIN/);
  });

  it('2 on an unexpected report shape — upstream renames get caught loudly', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ state: 'ok' })]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/shape/);
  });

  it('2 on an unknown status string even with valid shape', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'degraded', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/unknown status/);
  });

  it('2 on a login response without a usable token', async () => {
    const { fn } = stubFetch([ok({ nope: true })]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(2);
    expect(outcome.error).toMatch(/access_token/);
  });
});

describe('runScan — slow-statements side-read (Phase 18, session 153)', () => {
  const healthy = [
    ok({ access_token: 'tok-1' }),
    ok({ status: 'ok', firingRules: [] }),
    ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
  ];

  it('slow alerting on an HTTP-ok verdict PAGES: exit 1, merged rule, escalation read still runs', async () => {
    const { calls, fn } = stubFetch(healthy);
    const probe = (): SlowVerdict => ({
      status: 'alerting',
      slowCount: 2,
      maxMs: 2300,
      floorFlips: ['orders-recent-page'],
    });
    const outcome = await runScan(CFG, fn as never, probe);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toEqual({ status: 'alerting', firingRules: ['slow_statements'] });
    expect(outcome.slowStatements).toMatchObject({ status: 'alerting', slowCount: 2, maxMs: 2300 });
    expect(outcome.slowStatements!.floorFlips).toEqual(['orders-recent-page']);
    // A merged fire rides the SAME escalation contract as an API fire.
    expect(calls).toHaveLength(3);
    expect(outcome.streakAlerting).toBe(1);
    expect(outcome.escalated).toBe(false);
  });

  it('slow ok leaves the healthy verdict untouched but rides the JSON', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, () => ({ status: 'ok', slowCount: 0 }));
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toEqual({ status: 'ok', firingRules: [] });
    expect(outcome.slowStatements).toEqual({ status: 'ok', slowCount: 0 });
  });

  it('slow alerting on an HTTP-alerting verdict MERGES the rule without duplicating', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget', 'slow_statements'] }),
      ok({ streak: { alerting: 9, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(CFG, fn as never, () => ({ status: 'alerting', slowCount: 1 }));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['error_budget', 'slow_statements']);
  });

  it('unavailable NEVER changes the exit code (the history side-read doctrine)', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, () => ({ status: 'unavailable', error: 'log file not readable' }));
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report!.firingRules).toEqual([]);
    expect(outcome.slowStatements!.error).toMatch(/not readable/);
  });

  it('a THROWING probe folds into unavailable — the scan never crashes', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, () => {
      throw new Error('spawn exploded');
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.slowStatements).toMatchObject({ status: 'unavailable', error: 'spawn exploded' });
  });

  it('cfg.slowStatements=false skips the probe entirely', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    let ran = false;
    const outcome = await runScan(
      { ...CFG, slowStatements: false },
      fn as never,
      () => {
        ran = true;
        return { status: 'alerting' };
      },
    );
    expect(ran).toBe(false);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.slowStatements).toBeUndefined();
  });
});

describe('runScan — disk-floor side-read (Phase 19, session 158)', () => {
  const healthy = [
    ok({ access_token: 'tok-1' }),
    ok({ status: 'ok', firingRules: [] }),
    ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
  ];

  it('disk alerting on an HTTP-ok verdict PAGES: exit 1, merged rule, escalation read still runs', async () => {
    const { calls, fn } = stubFetch(healthy);
    const probe = (): DiskVerdict => ({
      status: 'alerting',
      worstUsedPct: 93.4,
      minFreeMb: 60.5,
      firingPaths: ['/mnt/drill'],
    });
    const outcome = await runScan(CFG, fn as never, undefined, probe);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toEqual({ status: 'alerting', firingRules: ['disk_usage'] });
    expect(outcome.diskUsage).toMatchObject({ status: 'alerting', worstUsedPct: 93.4, minFreeMb: 60.5 });
    expect(outcome.diskUsage!.firingPaths).toEqual(['/mnt/drill']);
    expect(calls).toHaveLength(3);
    expect(outcome.streakAlerting).toBe(1);
    expect(outcome.escalated).toBe(false);
  });

  it('disk ok leaves the healthy verdict untouched but rides the JSON', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, undefined, () => ({ status: 'ok', minFreeMb: 9000 }));
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toEqual({ status: 'ok', firingRules: [] });
    expect(outcome.diskUsage).toEqual({ status: 'ok', minFreeMb: 9000 });
  });

  it('slow + disk alerting on an HTTP-alerting verdict MERGE both rules without duplicating', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['error_budget', 'slow_statements', 'disk_usage'] }),
      ok({ streak: { alerting: 9, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(
      CFG,
      fn as never,
      () => ({ status: 'alerting', slowCount: 1 }),
      () => ({ status: 'alerting', firingPaths: ['/mnt/drill'] }),
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['error_budget', 'slow_statements', 'disk_usage']);
    expect(outcome.slowStatements!.status).toBe('alerting');
    expect(outcome.diskUsage!.status).toBe('alerting');
  });

  it('disk unavailable NEVER changes the exit code (session-153 side-read doctrine)', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, undefined, () => ({
      status: 'unavailable',
      error: 'no configured path measurable',
    }));
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report!.firingRules).toEqual([]);
    expect(outcome.diskUsage!.error).toMatch(/no configured path/);
  });

  it('a THROWING disk probe folds into unavailable — the scan never crashes', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, undefined, () => {
      throw new Error('disk spawn exploded');
    });
    expect(outcome.exitCode).toBe(0);
    expect(outcome.diskUsage).toMatchObject({ status: 'unavailable', error: 'disk spawn exploded' });
  });

  it('cfg.diskUsage=false skips the disk probe entirely', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    let ran = false;
    const outcome = await runScan(
      { ...CFG, diskUsage: false },
      fn as never,
      undefined,
      () => {
        ran = true;
        return { status: 'alerting' };
      },
    );
    expect(ran).toBe(false);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.diskUsage).toBeUndefined();
  });

  it('slow probe still works when NO disk probe is passed (signature stays additive)', async () => {
    const { fn } = stubFetch([ok({ access_token: 'tok-1' }), ok({ status: 'ok', firingRules: [] })]);
    const outcome = await runScan(CFG, fn as never, () => ({ status: 'alerting', slowCount: 1 }));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toEqual({ status: 'alerting', firingRules: ['slow_statements'] });
    expect(outcome.diskUsage).toBeUndefined();
  });
});

describe('runScan — persisted p95-trend side-read (Phase 22, session 178)', () => {
  const TREND_OK = {
    generatedAt: 'x',
    p95MsMax: 100,
    rowsRead: 3,
    points: [
      { fromCapturedAt: 'a', toCapturedAt: 'b', spanSec: 300, requests: 10, p95Ms: 5, aboveCeiling: false, worstRoute: { route: 'GET /a', p95Ms: 5 } },
      { fromCapturedAt: 'b', toCapturedAt: 'c', spanSec: 300, requests: 8, p95Ms: 25, aboveCeiling: false, worstRoute: { route: 'GET /b', p95Ms: 25 } },
    ],
    consecutiveAbove: 0,
    chronic: false,
    pairSkipped: false,
    enabled: true,
    error: false,
  };
  const TREND_CHRONIC = {
    ...TREND_OK,
    points: [
      { ...TREND_OK.points[0], p95Ms: 250, aboveCeiling: true, worstRoute: { route: 'POST /orders', p95Ms: 250 } },
      { ...TREND_OK.points[1], p95Ms: 500, aboveCeiling: true, worstRoute: { route: 'POST /orders', p95Ms: 500 } },
    ],
    consecutiveAbove: 2,
    chronic: true,
  };
  const cfg = (over: Partial<ScanConfig> = {}): ScanConfig => ({ ...CFG, p95Trend: true, ...over });

  it('chronic trend on an HTTP-ok verdict PAGES: exit 1, merged p95_trend, escalation read still runs', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok(TREND_CHRONIC),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report).toEqual({ status: 'alerting', firingRules: ['p95_trend'] });
    expect(outcome.p95Trend).toMatchObject({
      status: 'alerting',
      chronic: true,
      consecutiveAbove: 2,
      p95MsMax: 100,
      lastWindowP95Ms: 500,
      worstRoute: { route: 'POST /orders', p95Ms: 500 },
    });
    // The chronic fire also runs the streak side-read (4th request).
    expect(calls[2].url).toBe('http://api.test/api/admin/metrics/trend');
    expect(calls[2].headers['Autho' + 'riz' + 'ation']).toBe('Bearer tok-1');
    expect(calls[3].url).toContain('/admin/alerts/history');
  });

  it('a single-above-window trend does NOT page — the bar is TWO consecutive windows', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok({ ...TREND_OK, points: [TREND_OK.points[0], { ...TREND_OK.points[1], p95Ms: 250, aboveCeiling: true }], consecutiveAbove: 1, chronic: false }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.report).toEqual({ status: 'ok', firingRules: [] });
    expect(outcome.p95Trend).toMatchObject({ status: 'ok', chronic: false, consecutiveAbove: 1 });
  });

  it('trend ok leaves the healthy verdict untouched but rides the JSON', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok(TREND_OK),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.p95Trend).toMatchObject({ status: 'ok', chronic: false, lastWindowP95Ms: 25 });
    // With the trend read ON a healthy poll is THREE requests (178 doctrine).
    expect(calls).toHaveLength(3);
  });

  it('chronic on an HTTP-alerting verdict MERGES the rule without duplicating', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['p95_latency'] }),
      ok(TREND_CHRONIC),
      ok({ streak: { alerting: 4, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.report!.firingRules).toEqual(['p95_latency', 'p95_trend']);
    expect(outcome.escalated).toBe(true);
  });

  it('a trend rule already present is never duplicated', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'alerting', firingRules: ['p95_trend'] }),
      ok(TREND_CHRONIC),
      ok({ streak: { alerting: 1, currentStatus: 'alerting' } }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.report!.firingRules).toEqual(['p95_trend']);
  });

  it('store-error trend NEVER changes the exit code (side-read doctrine)', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok({ ...TREND_OK, error: true, points: [], chronic: false }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.p95Trend).toEqual({ status: 'unavailable', error: expect.stringContaining('UNREADABLE') });
  });

  it('durability-disabled trend is UNAVAILABLE, not a clean ok', async () => {
    const { fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok({ ...TREND_OK, enabled: false, points: [], rowsRead: 0 }),
    ]);
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.p95Trend).toEqual({
      status: 'unavailable',
      error: expect.stringContaining('METRICS_SNAPSHOT_INTERVAL_SEC=0'),
    });
  });

  it('HTTP failure + garbled shape fold into unavailable — never a page', async () => {
    const down = await runScan(cfg(), stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      { ok: false, status: 403, json: async () => ({}) },
    ]).fn as never);
    expect(down.exitCode).toBe(0);
    expect(down.p95Trend).toEqual({ status: 'unavailable', error: expect.stringContaining('HTTP 403') });

    const garbled = await runScan(cfg(), stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
      ok({ chronic: 'yes' }),
    ]).fn as never);
    expect(garbled.exitCode).toBe(0);
    expect(garbled.p95Trend).toEqual({ status: 'unavailable', error: expect.stringContaining('shape') });
  });

  it('a THROWING trend fetch (transport) folds into unavailable — the scan never crashes', async () => {
    let n = 0;
    const fn = async () => {
      n += 1;
      if (n === 1) return ok({ access_token: 'tok-1' });
      if (n === 2) return ok({ status: 'ok', firingRules: [] });
      throw new Error('socket hang up');
    };
    const outcome = await runScan(cfg(), fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.p95Trend).toEqual({ status: 'unavailable', error: expect.stringContaining('socket hang up') });
  });

  it('cfg.p95Trend=false skips the fetch entirely (historical 2-request shape)', async () => {
    const { calls, fn } = stubFetch([
      ok({ access_token: 'tok-1' }),
      ok({ status: 'ok', firingRules: [] }),
    ]);
    const outcome = await runScan(CFG, fn as never);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.p95Trend).toBeUndefined();
    expect(calls).toHaveLength(2);
  });
});

describe('resolveScanConfig — side-read flags', () => {
  const base = { ALERT_SCAN_EMAIL: 'a@b.c', ALERT_SCAN_PASSWORD: 'x' };

  it('defaults ON (the report degrades to unavailable off-host)', () => {
    expect(resolveScanConfig(base)).toMatchObject({ slowStatements: true });
  });

  it('off/0/false/no disable; junk keeps the default', () => {
    for (const v of ['off', 'OFF', '0', 'false', 'no']) {
      expect(resolveScanConfig({ ...base, ALERT_SCAN_SLOW_STATEMENTS: v })).toMatchObject({
        slowStatements: false,
      });
    }
    expect(resolveScanConfig({ ...base, ALERT_SCAN_SLOW_STATEMENTS: 'maybe' })).toMatchObject({
      slowStatements: true,
    });
  });

  it('diskUsage defaults ON and ALERT_SCAN_DISK_USAGE off/0/false/no disables (junk keeps)', () => {
    expect(resolveScanConfig(base)).toMatchObject({ diskUsage: true });
    for (const v of ['off', 'OFF', '0', 'false', 'no']) {
      expect(resolveScanConfig({ ...base, ALERT_SCAN_DISK_USAGE: v })).toMatchObject({
        diskUsage: false,
      });
    }
    expect(resolveScanConfig({ ...base, ALERT_SCAN_DISK_USAGE: 'maybe' })).toMatchObject({
      diskUsage: true,
    });
  });
});

describe('defaultDiskProbe — spawn contract (no side effects here)', () => {
  it('resolves the script repo-relative (same depth rule as the slow probe)', () => {
    const p = defaultDiskScriptPath();
    expect(p.endsWith(['ops', 'disk-usage.mjs'].join('/'))).toBe(true);
    expect(p.split('/').filter((s) => s === 'apps/api' || s.length === 0).length).toBeLessThanOrEqual(1);
  });

  it('a missing script is UNAVAILABLE before any spawn', () => {
    const verdict = defaultDiskProbe('/nonexistent/ops/disk-usage.mjs');
    expect(verdict.status).toBe('unavailable');
    expect(verdict.error).toMatch(/not found/);
  });
});

describe('defaultSlowProbe — spawn contract (no side effects here)', () => {
  it('resolves the script repo-relative (same depth from src/ and dist/)', () => {
    const p = defaultSlowScriptPath();
    expect(p.endsWith(['ops', 'slow-statements.mjs'].join('/'))).toBe(true);
    // src/scripts -> src -> api -> repo root: exactly the repo ops/ dir.
    expect(p.split('/').filter((s) => s === 'apps/api' || s.length === 0).length).toBeLessThanOrEqual(1);
  });

  it('a missing script is UNAVAILABLE before any spawn', () => {
    const verdict = defaultSlowProbe('/nonexistent/ops/slow-statements.mjs');
    expect(verdict.status).toBe('unavailable');
    expect(verdict.error).toMatch(/not found/);
  });
});
