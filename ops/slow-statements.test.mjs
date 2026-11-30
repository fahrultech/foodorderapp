import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregate,
  buildReport,
  parseLog,
  planHasSeqScan,
  planUsesIndex,
  templateOf,
  readTail,
} from './slow-statements.mjs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Log-shaped fixtures captured VERBATIM from the live PG16 Debian stderr
// collector (session 153 drill): prefix + tab continuations, DETAIL lines as
// separate prefixed records, `execute <unnamed>:` driver shape.

const L = (ts, db, msg) =>
  `${ts} CST [999] foodorder@${db} LOG:  ${msg}`;

const FIXTURE = [
  // two slow plain statements, same template (differing literals only)
  L('2026-11-30 10:00:00.001', 'foodorder', 'duration: 150.619 ms  statement: SELECT pg_sleep(0.15)'),
  L('2026-11-30 10:00:01.002', 'foodorder', 'duration: 160.290 ms  statement: SELECT pg_sleep(0.16)'),
  // execute <unnamed> shape + DETAIL parameters line (must NEVER merge into
  // the statement nor leak the parameter value)
  L('2026-11-30 10:00:02.003', 'foodorder', 'duration: 121.188 ms  execute <unnamed>: SELECT pg_sleep(0.12), $1::text'),
  L('2026-11-30 10:00:02.003', 'foodorder', "DETAIL:  parameters: $1 = 'secret-email@example.com'"),
  // multi-line statement: continuation lines start with a TAB (real bytes)
  L('2026-11-30 10:00:03.004', 'foodorder', 'duration: 111.283 ms  statement: SELECT pg_sleep(0.11),'),
  '\t  42 AS two,',
  '\t  7 AS seven',
  '\t FROM (VALUES (1)) v',
  // non-LOG levels carrying the same prefix close the record cleanly
  L('2026-11-30 10:00:04.005', 'foodorder', 'ERROR:  division by zero'),
  L('2026-11-30 10:00:04.005', 'foodorder', 'STATEMENT:  SELECT 1/0'),
  // a background-worker line (no user@db prefix) must not parse as a record
  '2026-11-30 10:00:05.000 CST [1] LOG:  checkpoint starting: time',
  // same shape but a DIFFERENT database (scratch rigs) — must be filtered out
  L('2026-11-30 10:00:06.006', 'foodorder_scratch', 'duration: 9999.999 ms  statement: SELECT pg_sleep(10)'),
  // a below-floor statement
  L('2026-11-30 10:00:07.007', 'foodorder', 'duration: 12.000 ms  statement: SELECT 1'),
].join('\n');

test('parseLog: durations, phases, tab continuations, level filtering', () => {
  const recs = parseLog(FIXTURE);
  // 6 duration records in the fixture (incl. the scratch-db one); ERROR/
  // STATEMENT/DETAIL/checkpoint lines never open one.
  assert.equal(recs.length, 6);
  const exec = recs.find((r) => r.phase === 'execute');
  assert.equal(exec.ms, 121.188);
  assert.equal(exec.sql, 'SELECT pg_sleep(0.12), $1::text');
  assert.ok(!exec.sql.includes('secret'), 'DETAIL parameter never reaches the statement');
  const multi = recs.find((r) => r.ms === 111.283);
  assert.equal(multi.sql, 'SELECT pg_sleep(0.11),\n  42 AS two,\n  7 AS seven\n FROM (VALUES (1)) v');
  assert.equal(recs.every((r) => r.db === 'foodorder' || r.db === 'foodorder_scratch'), true);
});

test('parseLog: tolerates the "sample N" marker variant', () => {
  const recs = parseLog(L('2026-11-30 10:00:00.000', 'foodorder', 'duration: 201.680 ms  sample 3 statement: SELECT pg_sleep(0.2)'));
  assert.equal(recs.length, 1);
  assert.equal(recs[0].ms, 201.68);
  assert.equal(recs[0].phase, 'statement');
  assert.equal(recs[0].sql, 'SELECT pg_sleep(0.2)');
});

test('aggregate: db + floor filters, template grouping, ordering', () => {
  const recs = parseLog(FIXTURE);
  const { considered, slow } = aggregate(recs, { minMs: 100, db: 'foodorder' });
  assert.equal(considered, 5, '5 in-app duration records (scratch-db row filtered by db)');
  // pg_sleep(0.15)/0.16 collapse into one template with the literals masked
  const grouped = slow.find((t) => t.count === 2);
  assert.equal(grouped.template, 'SELECT pg_sleep(?)');
  assert.equal(grouped.maxMs, 160.29);
  assert.ok(Math.abs(grouped.avgMs - 155.455) < 0.001);
  // ordered by max desc, and the scratch-db 9999ms row is absent
  assert.ok(!slow.some((t) => t.maxMs === 9999.999));
  assert.ok(slow[0].maxMs >= slow[slow.length - 1].maxMs);
  // the 12ms statement is under the floor
  assert.ok(!slow.some((t) => t.template === 'SELECT ?'));
  // no user data anywhere in the report rows
  const json = JSON.stringify(slow);
  assert.ok(!json.includes('secret-email'), 'parameter values never leak into the report');
});

test('aggregate: since-window cut drops old records', () => {
  const recs = parseLog(FIXTURE);
  const cutoff = Date.parse('2026-11-30T10:00:03.000');
  const { considered } = aggregate(recs, { minMs: 100, db: 'foodorder', sinceMs: cutoff });
  assert.equal(considered, 2, 'records before 10:00:03 drop out (multi-line + 12ms remain)');
});

test('templateOf: literals, uuids, $params, IN lists, whitespace', () => {
  assert.equal(templateOf("WHERE email = 'a@b.c' AND id <> '0e59b7f0-1ea9-41c6-a71b-9f3270d22291'"), 'WHERE email = ? AND id <> ?');
  assert.equal(templateOf('IN (1, 2, 3) and $2 = 1e9'), 'IN (?) and ? = ?');
  assert.equal(templateOf('SELECT a,\n\t b\n FROM t'), 'SELECT a, b FROM t');
  assert.equal(templateOf("LIKE '%x''y%'"), "LIKE ?");
});

test('planHasSeqScan: walks nested Plans/InitPlan, table-scoped', () => {
  const plan = [
    { Plan: { 'Node Type': 'Limit', Plans: [
      { 'Node Type': 'Index Scan', 'Relation Name': 'orders' },
      { 'Node Type': 'InitPlan', Plans: [{ Plan: { 'Node Type': 'Seq Scan', 'Relation Name': 'users' } }] },
    ] } },
  ];
  assert.equal(planHasSeqScan(plan, 'orders'), false);
  assert.equal(planHasSeqScan(plan, 'users'), true);
  const flip = [{ Plan: { 'Node Type': 'Limit', Plans: [{ 'Node Type': 'Sort', Plans: [{ 'Node Type': 'Seq Scan', 'Relation Name': 'orders' }] }] } }];
  assert.equal(planHasSeqScan(flip, 'orders'), true);
});

test('buildReport: status matrix over template-alert x floor-verdict', () => {
  const slowT = [{ template: 'SELECT pg_sleep(?)', count: 2, avgMs: 1200, maxMs: 1500, phases: ['statement'], example: 'x', lastSeen: null }];
  const okFloor = { status: 'ok', probes: [{ name: 'a', verdict: 'index' }], flips: [] };
  const alertFloor = { status: 'alerting', probes: [{ name: 'a', verdict: 'flipped' }], flips: ['a'] };
  let r = buildReport({ logFile: 'f', db: 'foodorder', considered: 2, slow: slowT, floor: okFloor, thresholds: { minMs: 100, alertMs: 1000 }, lines: 10 });
  assert.equal(r.status, 'alerting');
  assert.deepEqual(r.slowOverAlertThreshold, ['SELECT pg_sleep(?)']);
  r = buildReport({ logFile: 'f', db: 'foodorder', considered: 0, slow: [], floor: alertFloor, thresholds: { minMs: 100, alertMs: 1000 }, lines: 10 });
  assert.equal(r.status, 'alerting');
  assert.deepEqual(r.slowOverAlertThreshold, []);
  r = buildReport({ logFile: 'f', db: 'foodorder', considered: 0, slow: [], floor: okFloor, thresholds: { minMs: 100, alertMs: 1000 }, lines: 10 });
  assert.equal(r.status, 'ok');
  // a soft-seq verdict (distribution-truth, not regression) keeps ok
  r = buildReport({ logFile: 'f', db: 'foodorder', considered: 0, slow: [], floor: { status: 'ok', probes: [{ name: 'a', verdict: 'soft-seq' }], flips: [] }, thresholds: { minMs: 100, alertMs: 1000 }, lines: 10 });
  assert.equal(r.status, 'ok');
});

test('planUsesIndex: name-matched, sees through Sort/Bitmap wrappers', () => {
  // the first-drill false pass: a DROPPED audited index forces the planner
  // into Sort -> UNRELATED index scan; name matching must call it flipped.
  const hidden = [{ Plan: { 'Node Type': 'Sort', Plans: [{ 'Node Type': 'Index Scan', 'Relation Name': 'orders', 'Index Name': 'IDX_orders_status' }] } }];
  assert.equal(planUsesIndex(hidden, 'IDX_orders_createdAt'), false);
  const good = [{ Plan: { 'Node Type': 'Limit', Plans: [{ 'Node Type': 'Index Scan', 'Scan Direction': 'Backward', 'Relation Name': 'orders', 'Index Name': 'IDX_orders_createdAt' }] } }];
  assert.equal(planUsesIndex(good, 'IDX_orders_createdAt'), true);
  const bitmap = [{ Plan: { 'Node Type': 'Bitmap Heap Scan', 'Relation Name': 'reviews', Plans: [{ 'Node Type': 'Bitmap Index Scan', 'Index Name': 'IDX_reviews_restaurantId_createdAt' }] } }];
  assert.equal(planUsesIndex(bitmap, 'IDX_reviews_restaurantId_createdAt'), true);
});

test('readTail: bounded tail with partial-first-line drop', () => {
  // plain tmpdir(): the TMPDIR env value is a DIRECTORY for mkdtemp's
  // prefix, never the X-template (passing it as the template writes to
  // '/tmpXXXXXX' — the CI job's clean env caught exactly that).
  const dir = mkdtempSync(join(tmpdir(), 'slowstmt-'));
  const path = join(dir, 'pg.log');
  writeFileSync(path, Array.from({ length: 1000 }, (_, i) => `line-${i} ${'x'.repeat(40)}`).join('\n'));
  const { text, truncatedAt } = readTail(path, 2000);
  assert.ok(truncatedAt > 0, 'tail kicked in');
  assert.match(text, /^line-\d+ x/, 'text starts at the first FULL line inside the window');
  assert.ok(text.split('\n').length < 1000, 'older lines are not read');
  const whole = readTail(path, 10 * 1024 * 1024);
  assert.equal(whole.truncatedAt, 0);
  assert.ok(whole.text.startsWith('line-0'));
});
