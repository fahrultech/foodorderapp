/**
 * Session 161 - selftests for e2e/flake-net.mjs.
 *
 * Pure code, stdlib-only, zero browsers: the whole decision table of the
 * bounded re-seed policy runs against INJECTED fake playwright/seed/emit
 * seams. The CI e2e job runs `node --test flake-net.test.mjs` BEFORE the
 * real flake-net run, and the api job runs it in the ops-selftests line -
 * a corrupted net must fail loudly instead of silently whitewashing a
 * regression (session-106/110 doctrine).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFlakeNet, collectFailures, preservingRun, GUARD_SPECS } from './flake-net.mjs';

/** Synthetic report doc shaped like the Playwright json reporter output:
 *  one top-level suite per file, specs carry file/title/tests.status. */
function fakeDoc(specs) {
  const byFile = new Map();
  for (const [file, title, status] of specs) {
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push({
      title,
      file,
      ok: status === 'expected',
      tests: [{ status, results: [{ status: status === 'expected' ? 'passed' : 'failed' }] }],
    });
  }
  return {
    suites: [...byFile.entries()].map(([file, specs2]) => ({
      title: file,
      file,
      specs: specs2,
      suites: [],
    })),
    stats: {},
  };
}

/** Harness: records every seam call, returns verdict + transcripts. */
function harness({ attempt1, attempt2, seedOk = true, guards, attempt1Args = [] }) {
  const pwCalls = [];
  const annotations = [];
  const code = runFlakeNet({
    guards,
    attempt1Args,
    runPlaywright(args, extraEnv) {
      const i = pwCalls.length;
      pwCalls.push({ args, extraEnv });
      const spec = i === 0 ? attempt1 : attempt2;
      if (spec == null) throw new Error('unexpected playwright call');
      return { code: spec.code, doc: spec.docMissing ? null : spec.doc };
    },
    seed() {
      pwCalls.seeds = (pwCalls.seeds || 0) + 1;
      return { ok: seedOk, detail: 'fake' };
    },
    emit(level, msg) {
      annotations.push({ level, msg });
    },
  });
  return { code, pwCalls, annotations, seeds: pwCalls.seeds || 0 };
}

const ALL_GUARDS_GREEN = fakeDoc([
  ['admin.spec.ts', 'a', 'expected'],
  ['owner-analytics.spec.ts', 'o', 'expected'],
  ['zz-driver-portal.spec.ts', 'z', 'expected'],
  ['pay-order.spec.ts', 'p', 'expected'],
]);

test('collectFailures reads the real report shape (unexpected, flaky, nested)', () => {
  const doc = {
    suites: [
      {
        file: 'admin.spec.ts',
        specs: [
          { file: 'admin.spec.ts', title: 'ok', tests: [{ status: 'expected', results: [{ status: 'passed' }] }] },
          { file: 'admin.spec.ts', title: 'bad', tests: [{ status: 'unexpected', results: [{ status: 'failed' }] }] },
        ],
        suites: [
          {
            file: 'admin.spec.ts',
            specs: [{ file: 'admin.spec.ts', title: 'nested-timeout', tests: [{ status: 'unexpected', results: [{ status: 'timedOut' }] }] }],
            suites: [],
          },
        ],
      },
      {
        file: 'skipped.spec.ts',
        specs: [{ file: 'skipped.spec.ts', title: 's', tests: [{ status: 'skipped', results: [{ status: 'skipped' }] }] }],
        suites: [],
      },
    ],
  };
  const { failed, seen } = collectFailures(doc);
  assert.deepEqual(failed.map((f) => f.title).sort(), ['bad', 'nested-timeout']);
  assert.deepEqual([...seen].sort(), ['admin.spec.ts', 'skipped.spec.ts']);
  const empty = collectFailures(null);
  assert.deepEqual(empty.failed, []);
});

test('arm 1: green first pass exits 0 with zero retries and zero annotations', () => {
  const h = harness({ attempt1: { code: 0, doc: ALL_GUARDS_GREEN } });
  assert.equal(h.code, 0);
  assert.equal(h.pwCalls.length, 1);
  assert.equal(h.seeds, 0);
  assert.deepEqual(h.annotations, []);
});

test('arm 2: guarded-only failure -> ONE re-seed, ONE subset retry, green with annotations', () => {
  const attempt1 = fakeDoc([
    ['admin.spec.ts', 'a', 'unexpected'],
    ['zz-driver-portal.spec.ts', 'z1', 'unexpected'],
    ['pay-order.spec.ts', 'p', 'expected'],
  ]);
  const attempt2 = fakeDoc([
    ['admin.spec.ts', 'a', 'expected'],
    ['zz-driver-portal.spec.ts', 'z1', 'expected'],
  ]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, attempt2: { code: 0, doc: attempt2 } });
  assert.equal(h.code, 0);
  assert.equal(h.seeds, 1, 'exactly one re-seed cycle');
  assert.equal(h.pwCalls.length, 2, 'exactly one retry run');
  assert.deepEqual(h.pwCalls[1].args, ['tests/admin.spec.ts', 'tests/zz-driver-portal.spec.ts']);
  assert.equal(h.pwCalls[1].extraEnv.PW_JSON_OUTPUT, 'playwright-report/results-attempt2.json',
    'retry must NOT clobber the canonical results.json');
  assert.equal(h.annotations.length, 2);
  assert.equal(h.annotations[0].level, 'warning');
  assert.match(h.annotations[0].msg, /re-seeding and retrying them ONCE/);
  assert.match(h.annotations[1].msg, /RE-SEED RETRY GREEN/);
  assert.match(h.annotations[1].msg, /NOT a regression/);
});

test('failure outside the guard set fails FAST - zero seeds, zero retries', () => {
  const attempt1 = fakeDoc([
    ['admin.spec.ts', 'a', 'unexpected'],
    ['guest-order-smoke.spec.ts', 'g', 'unexpected'],
  ]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 } });
  assert.equal(h.code, 1);
  assert.equal(h.seeds, 0);
  assert.equal(h.pwCalls.length, 1);
  assert.equal(h.annotations.length, 1);
  assert.equal(h.annotations[0].level, 'error');
  assert.match(h.annotations[0].msg, /outside the seed-absolute guard set \(guest-order-smoke.spec.ts\)/);
});

test('nonzero exit with zero failed tests = infra crash - never retried', () => {
  const h = harness({ attempt1: { code: 1, doc: ALL_GUARDS_GREEN } });
  assert.equal(h.code, 1);
  assert.equal(h.seeds, 0);
  assert.match(h.annotations[0].msg, /ZERO failed tests/);
  assert.match(h.annotations[0].msg, /NOT retried/);
});

test('unreadable report with failing exit = infra crash - never retried', () => {
  const h = harness({ attempt1: { code: 1, docMissing: true } });
  assert.equal(h.code, 1);
  assert.equal(h.seeds, 0);
  assert.match(h.annotations[0].msg, /report is unreadable/);
});

test('broken re-seed stands RED without attempting the retry', () => {
  const attempt1 = fakeDoc([['admin.spec.ts', 'a', 'unexpected']]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, seedOk: false });
  assert.equal(h.code, 1);
  assert.equal(h.pwCalls.length, 1, 'no retry after a failed seed');
  assert.match(h.annotations[1].msg, /re-seed FAILED/);
});

test('retry STILL failing = genuine regression - error annotation, exit 1, no second cycle', () => {
  const attempt1 = fakeDoc([['owner-analytics.spec.ts', 'o', 'unexpected']]);
  const attempt2 = fakeDoc([['owner-analytics.spec.ts', 'o', 'unexpected']]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, attempt2: { code: 1, doc: attempt2 } });
  assert.equal(h.code, 1);
  assert.equal(h.seeds, 1, 'bounded: exactly ONE cycle');
  assert.equal(h.pwCalls.length, 2, 'bounded: exactly ONE retry run');
  assert.match(h.annotations.at(-1).msg, /RE-SEED RETRY STILL FAILED/);
  assert.match(h.annotations.at(-1).msg, /GENUINE REGRESSION/);
  assert.equal(h.annotations.at(-1).level, 'error');
});

test('retry nonzero with zero parseable failures = infra crash - stays RED', () => {
  const attempt1 = fakeDoc([['admin.spec.ts', 'a', 'unexpected']]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, attempt2: { code: 1, doc: fakeDoc([['admin.spec.ts', 'a', 'expected']]) } });
  assert.equal(h.code, 1);
  assert.match(h.annotations.at(-1).msg, /no parseable retry failure/);
});

test('unreadable retry report stays RED (cannot be proven green)', () => {
  const attempt1 = fakeDoc([['admin.spec.ts', 'a', 'unexpected']]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, attempt2: { code: 0, docMissing: true } });
  assert.equal(h.code, 1);
  assert.match(h.annotations.at(-1).msg, /retry report unreadable/);
});

test('dead-net guard: a guarded spec missing from the full-suite report fails the run', () => {
  const attempt1 = fakeDoc([
    ['owner-analytics.spec.ts', 'o', 'expected'],
    ['zz-driver-portal.spec.ts', 'z', 'expected'],
  ]);
  const h = harness({ attempt1: { code: 0, doc: attempt1 } });
  assert.equal(h.code, 1);
  assert.equal(h.seeds, 0);
  assert.match(h.annotations[0].msg, /vacuous/);
  assert.match(h.annotations[0].msg, /admin\.spec\.ts/);
});

test('dead-net guard is skipped on filtered subset runs (dev loops)', () => {
  const attempt1 = fakeDoc([['admin.spec.ts', 'a', 'expected']]);
  const h = harness({ attempt1: { code: 0, doc: attempt1 }, attempt1Args: ['tests/admin.spec.ts'] });
  assert.equal(h.code, 0);
  assert.deepEqual(h.annotations, []);
});

/** Guard list defaults to exactly the three seed-absolute specs */
test('guard list defaults to exactly the three seed-absolute specs', () => {
  assert.deepEqual([...GUARD_SPECS].sort(), ['admin.spec.ts', 'owner-analytics.spec.ts', 'zz-driver-portal.spec.ts']);
});

/* ------------------------------------------- session 198 failure excerpts */

import { collectFailureExcerpts, excerptLine, EXCERPT_LIMIT } from './flake-net.mjs';

/** Report with failed specs CARRYING error text, shaped like the real json
 *  reporter: results[i].errors[j].message = multi-line matcher output. */
function errorDoc(entries) {
  return {
    suites: entries.map(([file, title, message, extra = {}]) => ({
      file,
      specs: [
        {
          file,
          title,
          tests: [
            {
              status: extra.status ?? 'unexpected',
              results: [{ status: 'failed', errors: message == null ? [] : [{ message }] }],
            },
          ],
        },
      ],
      suites: [],
    })),
  };
}

test('excerptLine collapses multiline control-char payloads to one safe line', () => {
  assert.equal(
    excerptLine('Error: \u001b[31mexpect\u001b[39m(received).\n\n  Expected: 24\n  Received: 23\n'),
    'Error: [31mexpect [39m(received). Expected: 24 Received: 23',
    'ESC bytes collapse like any other control char',
  );
  assert.equal(excerptLine(null), null);
  assert.equal(excerptLine('   \n\t '), null);
  const long = 'x'.repeat(500);
  const cut = excerptLine(long);
  assert.ok(cut.length <= 360, `capped ${cut.length}`);
  assert.ok(cut.endsWith(' [...]'), 'truncation marker is plain ASCII');
});

test('collectFailureExcerpts picks failed tests WITH text, skips the rest, caps', () => {
  const doc = {
    suites: [
      {
        file: 'a.spec.ts',
        specs: [
          { file: 'a.spec.ts', title: 'green', tests: [{ status: 'expected', results: [{ status: 'passed', errors: [] }] }] },
          { file: 'a.spec.ts', title: 'no-text', tests: [{ status: 'unexpected', results: [{ status: 'failed' }] }] },
          { file: 'a.spec.ts', title: 'with-text', tests: [{ status: 'unexpected', results: [{ status: 'failed', errors: [{ message: 'Error: boom\n  at a.spec.ts:1' }] }] }] },
          { file: 'a.spec.ts', title: 'flaky-too', tests: [{ status: 'flaky', results: [{ status: 'failed', errors: [{ message: 'Error: flaky boom' }] }] }] },
        ],
        suites: [{ file: 'a.spec.ts', specs: [{ file: 'a.spec.ts', title: 'nested', tests: [{ status: 'unexpected', results: [{ status: 'timedOut', errors: [{ message: 'Test timeout of 60000 ms exceeded.' }] }] }] }], suites: [] }],
      },
      { file: 'empty.spec.ts', specs: [{ file: 'empty.spec.ts', title: 'empty-errors', tests: [{ status: 'unexpected', results: [{ status: 'failed', errors: [] }] }] }], suites: [] },
    ],
  };
  const xs = collectFailureExcerpts(doc);
  assert.deepEqual(
    xs.map((x) => `${x.file}|${x.title}|${x.text}`),
    [
      'a.spec.ts|with-text|Error: boom at a.spec.ts:1',
      'a.spec.ts|flaky-too|Error: flaky boom',
      'a.spec.ts|nested|Test timeout of 60000 ms exceeded.',
    ],
  );
  const many = errorDoc(Array.from({ length: 12 }, (_, i) => ['many.spec.ts', `t${i}`, `Error: fail ${i}`]));
  assert.equal(collectFailureExcerpts(many, EXCERPT_LIMIT).length, EXCERPT_LIMIT);
  assert.deepEqual(collectFailureExcerpts(null), []);
});

test('outside-guard red run annotates per-test excerpts AFTER the verdict line', () => {
  const attempt1 = errorDoc([
    ['zz-restaurant-eta.spec.ts', 'completing paid orders flips the SSR pill', 'Error: expect(received).toBe(expected)\n\nExpected: "observed"\nReceived: "estimate"'],
    ['zz-tracking-polish.spec.ts', 'preparing ships no card; after the flip', 'Error: expect(received).toBe(expected)\n\nExpected: 24\nReceived: 23'],
  ]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 } });
  assert.equal(h.code, 1);
  assert.match(h.annotations[0].msg, /outside the seed-absolute guard set/);
  assert.equal(h.annotations.length, 3);
  assert.equal(h.annotations[1].level, 'error');
  assert.match(h.annotations[1].msg, /^e2e failure :: zz-restaurant-eta\.spec\.ts :: .* :: Error: expect\(received\)\.toBe\(expected\) Expected: "observed" Received: "estimate"$/);
  assert.match(h.annotations[2].msg, /zz-tracking-polish\.spec\.ts .* Expected: 24 Received: 23/);
});

test('excerpts beyond the cap say so (a capped set never masquerades complete)', () => {
  const attempt1 = errorDoc(
    Array.from({ length: EXCERPT_LIMIT + 2 }, (_, i) => ['many.spec.ts', `t${i}`, `Error: fail ${i}`]),
  );
  const h = harness({ attempt1: { code: 1, doc: attempt1 } });
  const cap = h.annotations.at(-1);
  assert.match(cap.msg, new RegExp(`capped at ${EXCERPT_LIMIT} of ${EXCERPT_LIMIT + 2}`));
});

test('retry-still-failed annotates the attempt-2 error texts', () => {
  const attempt1 = errorDoc([['admin.spec.ts', 'counts', 'Error: seed stale']]);
  const attempt2 = errorDoc([['admin.spec.ts', 'counts', 'Error: STILL failing after fresh seed']]);
  const h = harness({ attempt1: { code: 1, doc: attempt1 }, attempt2: { code: 1, doc: attempt2 } });
  assert.match(h.annotations.at(-2).msg, /RE-SEED RETRY STILL FAILED/);
  assert.match(h.annotations.at(-1).msg, /^e2e failure :: admin\.spec\.ts :: counts :: Error: STILL failing after fresh seed$/);
});

test('infra crash reports ROOT-level doc.errors on the same channel', () => {
  const doc = {
    suites: [{ file: 'x.spec.ts', specs: [{ file: 'x.spec.ts', title: 'ok', tests: [{ status: 'expected', results: [{ status: 'passed' }] }] }], suites: [] }],
    errors: [{ message: 'webServer process exited with code 1\nport 4000 in use' }],
  };
  const h = harness({ attempt1: { code: 1, doc } });
  assert.match(h.annotations[0].msg, /ZERO failed tests/);
  assert.equal(h.annotations[1].msg, 'e2e crash :: webServer process exited with code 1 port 4000 in use');
});


test('preservingRun restores the canonical report across a retry (html-reporter wipe)', () => {
  const CANON = '/fake/results.json';
  // retry arm: the inner runner deletes the canonical file mid-invocation
  // (exactly what the html reporter does when its output folder is shared)
  let files = new Map([[CANON, 'ATTEMPT1-BYTES']]);
  const writes = [];
  const io = {
    existsSync: (p) => files.has(p),
    readFileSync: (p) => files.get(p),
    writeFileSync: (p, c) => { files.set(p, c); writes.push(p); },
  };
  const wipeInner = (args, env) => {
    if (env.PW_JSON_OUTPUT) files.delete(CANON);
    return { code: 0, doc: fakeDoc([['admin.spec.ts', 'a', 'expected']]) };
  };
  preservingRun(wipeInner, CANON, io)('tests/admin.spec.ts', { PW_JSON_OUTPUT: '/fake/a2.json' });
  assert.equal(files.get(CANON), 'ATTEMPT1-BYTES', 'canonical bytes restored after the wipe');
  assert.deepEqual(writes, [CANON]);

  // first pass (no PW_JSON_OUTPUT): never touches the canonical file
  files = new Map([[CANON, 'ATTEMPT1-BYTES']]);
  writes.length = 0;
  preservingRun(wipeInner, CANON, io)([], {});
  assert.equal(files.get(CANON), 'ATTEMPT1-BYTES');
  assert.deepEqual(writes, [], 'no preservation write on attempt 1');

  // canonical missing before a retry (fresh machine / cleaned dir): no crash
  files = new Map();
  writes.length = 0;
  preservingRun(wipeInner, CANON, io)([], { PW_JSON_OUTPUT: '/fake/a2.json' });
  assert.equal(files.has(CANON), false);
  assert.deepEqual(writes, []);
});
