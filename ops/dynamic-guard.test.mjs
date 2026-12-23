// Session 210 (Phase 28 #1): selftests for ops/dynamic-guard.mjs — the
// static island-boundary gate. Browser-free, stdlib only, rides the CI
// "Ops script selftests" node --test line next to boot-env-contract.
// Every fixture arm matters: the NEGATIVE (unwrapped declaration) proves the
// gate is alive, the DEAD-GATE arm proves an empty walk fails instead of
// passing vacuously (session-75 doctrine), and the real-tree arm pins the
// exact shipped inventory (session 208's ten arms) so a silently-broken
// walk or an unreviewed change to the arm set goes red.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

import { blankOut, scanSource, scanTree } from './dynamic-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const GUARD = join(HERE, 'dynamic-guard.mjs');
const WEB_ROOT = join(HERE, '..', 'apps', 'web');

let fixtureSeq = 0;
/** Write a fixture root: { 'rel/path.tsx': source } -> absolute dir. */
function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), `fdg-${++fixtureSeq}-`));
  for (const [rel, src] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, src);
  }
  return root;
}

const WRAPPED = `'use client';
import dynamic from 'next/dynamic';
import LazyFeedBoundary from '@/components/LazyFeedBoundary';
const WsIsland = dynamic(() => import('@/components/PortalWsIsland'));
export default function Page() {
  return (
    <div>
      <LazyFeedBoundary>
        <WsIsland />
      </LazyFeedBoundary>
    </div>
  );
}
`;

const UNWRAPPED = WRAPPED.replace('<LazyFeedBoundary>\n        <WsIsland />\n      </LazyFeedBoundary>', '<WsIsland />');

test('wrapped dynamic arm passes the gate', () => {
  const res = scanSource(WRAPPED);
  assert.equal(res.declarations.length, 1);
  assert.equal(res.declarations[0].name, 'WsIsland');
  assert.deepEqual(res.violations, []);
  assert.equal(res.usages.length, 1);
  assert.equal(res.usages[0].wrapped, true);
});

test('NEGATIVE CONTROL: unwrapped dynamic arm goes red', () => {
  const res = scanSource(UNWRAPPED);
  assert.equal(res.declarations.length, 1);
  assert.equal(res.violations.length, 1);
  assert.equal(res.violations[0].name, 'WsIsland');
  assert.match(res.violations[0].reason, /outside a LazyFeedBoundary/);
});

test('multiple render sites: every one must be wrapped', () => {
  const src = WRAPPED.replace(
    '      <LazyFeedBoundary>\n        <WsIsland />\n      </LazyFeedBoundary>',
    '      <LazyFeedBoundary>\n        <WsIsland />\n      </LazyFeedBoundary>\n      <WsIsland />',
  );
  const res = scanSource(src);
  assert.equal(res.usages.length, 2);
  assert.equal(res.violations.length, 1);
});

test('declaration never rendered in-file is a violation (cross-file escape)', () => {
  const src = `'use client';
import dynamic from 'next/dynamic';
const Ghost = dynamic(() => import('./Ghost'));
export const reconfigure = () => 1;
`;
  const res = scanSource(src);
  assert.equal(res.declarations.length, 1);
  assert.equal(res.usages.length, 0);
  assert.equal(res.violations.length, 1);
  assert.match(res.violations[0].reason, /never rendered/);
});

test('sibling boundary regions pair correctly; a usage between them fails', () => {
  const src = `'use client';
import dynamic from 'next/dynamic';
const A = dynamic(() => import('./A'));
const B = dynamic(() => import('./B'));
export default function X() {
  return (
    <div>
      <LazyFeedBoundary><A /></LazyFeedBoundary>
      <B />
      <LazyFeedBoundary><B /></LazyFeedBoundary>
    </div>
  );
}
`;
  const res = scanSource(src);
  assert.equal(res.declarations.length, 2);
  assert.equal(res.usages.length, 3);
  assert.equal(res.violations.length, 1);
  assert.equal(res.violations[0].name, 'B');
});

test('comments and strings never register as declarations or render sites', () => {
  const src = `'use client';
import dynamic from 'next/dynamic';
/** docstring mentioning <TrafficPanelSkeleton> and const Fake = dynamic(x) */
// const Commented = dynamic(() => import('./C'));
const Panel = dynamic(() => import('./Panel'));
const label = '<Panel />'; // string, not a tag
export default function P() {
  return (
    <LazyFeedBoundary>
      <Panel title={label} />
    </LazyFeedBoundary>
  );
}
`;
  const res = scanSource(src);
  assert.deepEqual(res.declarations.map((d) => d.name), ['Panel']);
  assert.equal(res.usages.length, 1);
  assert.deepEqual(res.violations, []);
});

test('name-prefix siblings never collide: <FooSkeleton> is not <Foo>', () => {
  const src = `'use client';
import dynamic from 'next/dynamic';
const TrafficPanel = dynamic(() => import('./TrafficPanel'));
export default function A() {
  return <TrafficPanelSkeleton />;
}
`;
  const res = scanSource(src);
  assert.equal(res.declarations.length, 1);
  assert.equal(res.usages.length, 0);
  assert.equal(res.violations.length, 1);
  assert.match(res.violations[0].reason, /never rendered/);
});

test('blankOut preserves line numbers', () => {
  const src = 'line1\nconst x = dynamic(\`/* not real */\`);\n// <WsIsland />\nline4';
  const blanked = blankOut(src);
  assert.equal(blanked.split('\n').length, src.split('\n').length);
});

test('DEAD GATE: a tree with zero declarations fails, never passes vacuously', () => {
  const root = fixture({ 'app/page.tsx': 'export default function P() { return null; }\n' });
  try {
    const res = scanTree(root);
    assert.equal(res.totals.declarations, 0);
    assert.equal(res.deadGate, true);
    const run = spawnSync(process.execPath, [GUARD, root], { encoding: 'utf8' });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /DEAD-GATE/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI exits: 0 green, 1 violations, 2 broken rig', () => {
  const green = fixture({ 'app/page.tsx': WRAPPED });
  const red = fixture({ 'app/page.tsx': UNWRAPPED });
  try {
    const ok = spawnSync(process.execPath, [GUARD, green], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /1 declarations, 1 render sites, 0 violations/);
    const bad = spawnSync(process.execPath, [GUARD, red], { encoding: 'utf8' });
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /VIOLATION app\/page\.tsx:8 WsIsland/);
    const rig = spawnSync(process.execPath, [GUARD, join(green, 'no-such-dir')], { encoding: 'utf8' });
    assert.equal(rig.status, 2);
    assert.match(rig.stderr, /rig-broken/);
  } finally {
    rmSync(green, { recursive: true, force: true });
    rmSync(red, { recursive: true, force: true });
  }
});

test('REAL TREE: apps/web is green and carries exactly the shipped eleven-arm inventory', () => {
  const res = scanTree(WEB_ROOT);
  assert.deepEqual(
    res.perFile.flatMap((f) => f.violations.map((v) => `${f.file}:${v.line} ${v.name} ${v.reason}`)),
    [],
  );
  // Conscious ratchet: this set is the session-208 inventory (ARCHITECTURE
  // unified-rule bullet). Adding/removing a guarded lazy arm means updating
  // this pin in the same session — an unreviewed change goes red here.
  const inventory = res.perFile
    .flatMap((f) => f.declarations.map((d) => `${f.file} ${d.name}`))
    .sort();
  assert.deepEqual(inventory, [
    'app/admin/page.tsx AlertsHistoryPanel',
    'app/admin/page.tsx TrafficPanel',
    'app/dashboard/analytics/page.tsx TrafficPanel',
    'app/dashboard/kitchen/page.tsx WsIsland',
    'app/dashboard/page.tsx WsIsland',
    'app/driver/[orderId]/page.tsx WsIsland',
    'app/driver/page.tsx WsIsland',
    'components/OrderRouteMapView.tsx OrderRouteMap',
    'components/ReceiptBody.tsx OrderLiveFeed',
    'components/ReceiptBody.tsx RateOrderCard',
    'components/RestaurantMapView.tsx RestaurantMap',
  ].sort());
  assert.equal(res.totals.violations, 0);
  assert.equal(res.deadGate, false);
});
