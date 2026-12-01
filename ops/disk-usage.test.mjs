import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULTS,
  buildReport,
  humanReport,
  measurePath,
  numberKnob,
  resolveProbeConfig,
  summarize,
} from './disk-usage.mjs';

// Fixture statfs factory: blocks/bfree/bavail in 1K-ish units are chosen so
// the MiB math is trivially checkable. bsize defaults to 1 MiB blocks here.
const fs = ({ blocks, bfree, bavail, bsize = 1 }) => ({
  type: 0n,
  bsize: BigInt(bsize * 1024 * 1024),
  blocks: BigInt(blocks),
  bfree: BigInt(bfree),
  bavail: BigInt(bavail),
  files: 0n,
  ffree: 0n,
});

const deps = (mounts, existsSet) => ({
  statfs: (p) => {
    if (!mounts[p]) {
      const e = new Error('boom');
      e.code = 'ENOENT';
      throw e;
    }
    return mounts[p];
  },
  exists: (p) => existsSet.has(p),
});

test('numberKnob: tightened 0 is legal; garbage/negative/blank fall back', () => {
  assert.equal(numberKnob('0', 85, 0), 0);
  assert.equal(numberKnob('42.5', 85, 0), 42.5);
  assert.equal(numberKnob('', 85, 0), 85);
  assert.equal(numberKnob(undefined, 85, 0), 85);
  assert.equal(numberKnob('garbage', 85, 0), 85);
  assert.equal(numberKnob('-1', 85, 0), 85);
  assert.equal(numberKnob('Infinity', 85, 0), 85);
});

test('resolveProbeConfig: env paths parse + trim + drop empties; default list otherwise', () => {
  assert.deepEqual(resolveProbeConfig({}, []).paths, DEFAULTS.paths);
  assert.deepEqual(resolveProbeConfig({ DISK_USAGE_PATHS: ' /a ,, /b ' }, []).paths, ['/a', '/b']);
  assert.deepEqual(resolveProbeConfig({ DISK_USAGE_PATHS: ',' }, []).paths, DEFAULTS.paths);
});

test('resolveProbeConfig: CLI --paths/--used-pct-max/--free-mb-min win over env; junk falls back', () => {
  const cfg = resolveProbeConfig(
    { DISK_USAGE_PATHS: '/env', DISK_USED_PCT_MAX: '70', DISK_FREE_MB_MIN: '100' },
    ['--paths=/cli1,/cli2', '--used-pct-max=50'],
  );
  assert.deepEqual(cfg.paths, ['/cli1', '/cli2']);
  assert.equal(cfg.usedPctMax, 50);
  assert.equal(cfg.freeMbMin, 100); // env still governs the untouched knob
  const junk = resolveProbeConfig({ DISK_USED_PCT_MAX: '-4', DISK_FREE_MB_MIN: 'oops' }, []);
  assert.equal(junk.usedPctMax, DEFAULTS.usedPctMax);
  assert.equal(junk.freeMbMin, DEFAULTS.freeMbMin);
});

test('measurePath: df-compatible math (bavail free, blocks-bfree used)', () => {
  // 100 blocks: used 60 (bfree 40), unprivileged free 32 (8 reserved) ->
  // capacity = 60 + 32 = 92, usedPct = 60/92 = 65.2 — the df -P pairing.
  const row = measurePath(
    '/d',
    { usedPctMax: 85, freeMbMin: 0 },
    deps({ '/d': fs({ blocks: 100, bfree: 40, bavail: 32 }) }, new Set(['/d'])),
  );
  assert.equal(row.status, 'ok');
  assert.equal(row.usedPct, 65.2);
  assert.equal(row.freeMb, 32);
  assert.equal(row.capacityMb, 92);
});

test('measurePath: STRICT crossings on both arms + reason text', () => {
  const over = measurePath(
    '/d',
    { usedPctMax: 85, freeMbMin: 0 },
    deps({ '/d': fs({ blocks: 100, bfree: 14, bavail: 14 }) }, new Set(['/d'])),
  );
  assert.equal(over.status, 'alerting');
  assert.deepEqual(over.reasons, ['used 86% exceeds the 85% ceiling']);
  const atCeiling = measurePath(
    '/d',
    { usedPctMax: 85, freeMbMin: 0 },
    deps({ '/d': fs({ blocks: 100, bfree: 15, bavail: 15 }) }, new Set(['/d'])),
  );
  assert.equal(atCeiling.status, 'ok'); // exactly 85% does NOT fire (strict >)
  const underFloor = measurePath(
    '/d',
    { usedPctMax: 100, freeMbMin: 30 },
    deps({ '/d': fs({ blocks: 100, bfree: 30, bavail: 29 }) }, new Set(['/d'])),
  );
  assert.equal(underFloor.status, 'alerting');
  assert.deepEqual(underFloor.reasons, ['free 29 MiB is below the 30 MiB floor']);
  const atFloor = measurePath(
    '/d',
    { usedPctMax: 100, freeMbMin: 30 },
    deps({ '/d': fs({ blocks: 100, bfree: 30, bavail: 30 }) }, new Set(['/d'])),
  );
  assert.equal(atFloor.status, 'ok'); // exactly the floor does NOT fire (strict <)
});

test('measurePath: missing path and throwing statfs are honest gaps, never zeros', () => {
  const missing = measurePath('/gone', { usedPctMax: 85, freeMbMin: 0 }, deps({}, new Set()));
  assert.equal(missing.status, 'missing');
  assert.match(missing.error, /does not exist/);
  const thrown = measurePath('/x', { usedPctMax: 85, freeMbMin: 0 }, {
    statfs: () => {
      const e = new Error('permission');
      e.code = 'EACCES';
      throw e;
    },
    exists: () => true,
  });
  assert.equal(thrown.status, 'error');
  assert.match(thrown.error, /EACCES/);
});

test('summarize: only measured rows vote; zero measured is UNAVAILABLE', () => {
  const rows = [
    { path: '/a', status: 'missing', error: 'path does not exist', reasons: [] },
    { path: '/b', status: 'error', error: 'statfs failed: EACCES', reasons: [] },
  ];
  const s = summarize(rows, { usedPctMax: 85, freeMbMin: 512 });
  assert.equal(s.status, 'unavailable');
  assert.match(s.error, /no configured path measurable/);
  assert.match(s.error, /EACCES/);
  assert.equal(s.worstUsedPct, null);
  assert.equal(s.minFreeMb, null);
});

test('summarize: mixed arms — one fire alerts, ok rides with an unreadable note', () => {
  const rows = [
    { path: '/a', status: 'alerting', usedPct: 91.2, freeMb: 12, capacityMb: 100, reasons: ['used 91.2% exceeds the 85% ceiling'] },
    { path: '/b', status: 'ok', usedPct: 40, freeMb: 900, capacityMb: 1000, reasons: [] },
    { path: '/c', status: 'missing', error: 'path does not exist', reasons: [] },
  ];
  const s = summarize(rows, { usedPctMax: 85, freeMbMin: 512 });
  assert.equal(s.status, 'alerting');
  assert.deepEqual(s.firingPaths, ['/a']);
  assert.deepEqual(s.paths, ['/a', '/b']);
  assert.equal(s.worstUsedPct, 91.2);
  assert.equal(s.minFreeMb, 12);
  assert.deepEqual(s.unreadable, ['/c: path does not exist']);
});

test('buildReport end-to-end with stubs: alerting free-arm ALONE via tightened knobs', () => {
  const { cfg, report } = buildReport(
    {
      DISK_USAGE_PATHS: '/small,/big',
      DISK_USED_PCT_MAX: '100', // pct arm disarmed on a 90%-full small mount
      DISK_FREE_MB_MIN: '64', // floor above the small mount's 10 MiB free
    },
    [],
    deps(
      {
        '/small': fs({ blocks: 100, bfree: 10, bavail: 10 }),
        '/big': fs({ blocks: 1000, bfree: 600, bavail: 600 }),
      },
      new Set(['/small', '/big']),
    ),
  );
  assert.equal(cfg.usedPctMax, 100);
  assert.equal(report.status, 'alerting');
  assert.deepEqual(report.firingPaths, ['/small']);
  const small = report.mounts.find((r) => r.path === '/small');
  assert.deepEqual(small.reasons, ['free 10 MiB is below the 64 MiB floor']);
});

test('buildReport: healthy whole-disk case exits ok and the human report names the verdict', () => {
  const { report } = buildReport(
    { DISK_USAGE_PATHS: '/d', DISK_USED_PCT_MAX: '90', DISK_FREE_MB_MIN: '1' },
    [],
    deps({ '/d': fs({ blocks: 100, bfree: 50, bavail: 50 }) }, new Set(['/d'])),
  );
  assert.equal(report.status, 'ok');
  const text = humanReport(report);
  assert.match(text, /VERDICT OK/);
  assert.match(text, /used 50% · free 50 MiB/);
});

test('CLI-shape contract: --json flag detected; exit-code mapping lives in summarize', () => {
  assert.equal(resolveProbeConfig({}, ['--json']).json, true);
  assert.equal(resolveProbeConfig({}, []).json, false);
});
