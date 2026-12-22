// Session 221 (Phase 30 #4): selftests for ops/doc-integrity.mjs — the
// ROADMAP/DEVLOG doc-integrity gate. Session 223 (Phase 31 #2) grew it with
// the R4 phase-contiguity and D4 wall-clock classes — every new rule keeps
// the same discipline: a NEGATIVE fixture reproducing the corruption it
// exists to catch (R4: a swallowed `## Phase` heading, the exact session-216
// class; D4: the session-93 impossible stamp found live during the
// MEASURE-BEFORE-ENFORCE probe), plus the shape that must STAY legal (ties).
// Browser-free, stdlib only, rides the CI
// "Ops script selftests" node --test line next to dynamic-guard.
// Dead-gate doctrine (session 75): every rule gets a NEGATIVE fixture that
// reproduces the observed corruption shape — session-216's swallowed
// checkbox header, the wrapped `## Phase` titles found in the file today,
// and the session-35-era swallowed DEVLOG entry header (a ledger gap THIS
// gate caught live on its first run against the real files) — plus green
// fixtures proving the rules do not fire on the house style. The real-repo
// leg is the CI enforcement: any push shipping a doc with a swallowed
// header goes red on the ops-selftests step.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

import { checkRoadmap, checkDevlog, runChecks } from './doc-integrity.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, 'doc-integrity.mjs');
const REPO = join(HERE, '..');

const rulesOf = (issues) => issues.map((i) => i.rule).sort();

const CLEAN_ROADMAP = `# ROADMAP

> Rules: work top-down.

## Phase 0 — demo phase

- [x] API: something shipped
  with an indented continuation note
  - [x] nested sub-item also fine
- [ ] Ops: an open item
  (2026-12-22, session 9; close note rides a paren line)

## Phase 1 — fenced sample must not fire

- [ ] Test: a code sample below
  \`\`\`bash
  echo this word-start line is inside a fence
  \`\`\`

## Phase 2 — empty tail anchor

## Completed

- 2026-10-17 — Phase 0: plain date bullets here are EXEMPT from R1
`;

test('clean roadmap fixture passes every roadmap rule', () => {
  const { issues, stats } = checkRoadmap(CLEAN_ROADMAP);
  assert.deepEqual(issues, []);
  assert.equal(stats.gatedBullets, 4); // Completed section + preface excluded
});

test('R1: bare (non-checkbox) bullet inside a phase fires', () => {
  const src = CLEAN_ROADMAP.replace('- [ ] Ops: an open item', '- Ops: an open item');
  assert.deepEqual(rulesOf(checkRoadmap(src).issues), ['R1']);
});

test('R2: session-216 shape — header swallowed into stray column-0 prose', () => {
  // Reproduces 216 verbatim in shape: a checkbox header replaced by the
  // prose continuation that started "PLACEHOLDER a machine check so a".
  // The swallow also ORPHANS the item's indented notes (R3) — one corruption,
  // two loud verdicts, both pointing at the same line region.
  const src = CLEAN_ROADMAP.replace(
    '- [x] API: something shipped',
    'PLACEHOLDER a machine check so a future swallow goes loud'
  );
  const { issues } = checkRoadmap(src);
  assert.deepEqual(rulesOf(issues), ['R2', 'R3', 'S']);
  assert.ok(issues.some((i) => i.rule === 'R2' && i.line === 7), 'R2 pins the corrupted line number');
});

test('R2: content line directly under a heading (wrapped section title) fires', () => {
  const src = CLEAN_ROADMAP.replace(
    '## Phase 1 — fenced sample must not fire',
    '## Phase 1 — fenced sample must not\n& fire (opened 2026-12-22 from the loops)'
  );
  assert.deepEqual(rulesOf(checkRoadmap(src).issues), ['R2']);
});

test('R2: dash-glued wrap line (-evergreen loops) fires', () => {
  const src = CLEAN_ROADMAP.replace('## Completed', '-evergreen loops\n\n## Completed');
  assert.ok(rulesOf(checkRoadmap(src).issues).includes('R2'));
});

test('R3: indented continuation before any bullet in its section fires', () => {
  const src = CLEAN_ROADMAP.replace(
    '## Phase 1 — fenced sample must not fire\n',
    '## Phase 1 — fenced sample must not fire\n\n  orphan note before any bullet\n'
  );
  assert.deepEqual(rulesOf(checkRoadmap(src).issues), ['R3']);
});

test('preface + Completed exemption: title rules and date bullets never gated', () => {
  const src = CLEAN_ROADMAP.replace(
    '> Rules: work top-down.',
    '> Rules line starts at column zero and contains words before any heading'
  );
  assert.deepEqual(checkRoadmap(src).issues, []);
});

test('DEAD-GATE: a roadmap with no checkbox phase bullets fails loudly', () => {
  const { issues } = checkRoadmap('# ROADMAP\n\n## Phase 0 — empty section\n\n## Completed\n\n- 2026-10-17 — fine\n');
  assert.deepEqual(rulesOf(issues), ['DEAD-GATE']);
});

test('R4: swallowed MIDDLE phase heading fires a gap at the next one (session-216 class, externalized)', () => {
  // The live-corruption shape: the heading line vanishes (fuzzy-anchor
  // swallow) while its bullets survive at the bottom of the previous
  // section — bullets stay clean, only the number ledger screams.
  const src = CLEAN_ROADMAP.replace('\n## Phase 1 — fenced sample must not fire\n', '\n');
  const { issues } = checkRoadmap(src);
  assert.deepEqual(rulesOf(issues), ['R4']);
  assert.match(issues[0].detail, /phase 1 is missing between Phase 0 and Phase 2|missing/);
});

test('R4: swallowed FIRST phase heading fires the 0-anchor (pure density would pass silently)', () => {
  const src = CLEAN_ROADMAP.replace('## Phase 0 — demo phase\n\n', '');
  const { issues } = checkRoadmap(src);
  assert.deepEqual(rulesOf(issues), ['R4']);
  assert.match(issues[0].detail, /must start at Phase 0/);
});

test('R4: a re-opened duplicate phase number fires non-ascending', () => {
  const src = CLEAN_ROADMAP.replace('## Phase 2 — empty tail anchor', '## Phase 0 — reopened by mistake');
  const { issues } = checkRoadmap(src);
  assert.deepEqual(rulesOf(issues), ['R4']);
  assert.match(issues[0].detail, /must strictly ascend/);
});

const CLEAN_DEVLOG = `# DEVLOG

Newest entries on top. Format: \`YYYY-MM-DD HH:MM — slot — summary\`.

---

## 2026-12-22 15:24 — Session 4 — cue closed

body text, even a PLACEHOLDER mentioned mid-line after words

---

## 2026-12-21 18:35 — Session 3 — earlier work

body

---

## 2026-12-21 17:02 — Session 3 follow-up — CI repair leg

follow-up legs may repeat their session number

---

## 2026-12-20 16:00 — Session 2 — money leg work

body

---

## 2026-10-24 13:25 — Session 1

bare-number old header is still a legal shape
`;

test('clean devlog fixture passes (follow-up dup + bare old header tolerated)', () => {
  const { issues, stats } = checkDevlog(CLEAN_DEVLOG);
  assert.deepEqual(issues, []);
  assert.equal(stats.entries, 5);
  assert.equal(stats.max, 4);
});

test('D1: header without the session pattern fires', () => {
  const src = CLEAN_DEVLOG.replace('## 2026-10-24 13:25 — Session 1', '## 2026-10-24 — Backup notes');
  assert.ok(rulesOf(checkDevlog(src).issues).includes('D1'));
});

test('D2: an entry out of order (older number above newer) fires', () => {
  const src = CLEAN_DEVLOG.replace('Session 4 — cue closed', 'Session 2 — misplaced');
  assert.ok(rulesOf(checkDevlog(src).issues).includes('D2'));
});

test('D3: swallowed-header shape — a gap in the session ledger fires', () => {
  // Exactly what the gate caught live: commit 384b7b9 (the session-35
  // prepend) consumed the `## Session 34` header; the body merged under the
  // separator and NOTHING downstream noticed. Here Session 2 vanishes.
  const src = CLEAN_DEVLOG.replace('Session 2 — money leg work', 'Session 1 — money leg work');
  const { issues } = checkDevlog(src);
  assert.ok(issues.some((i) => i.rule === 'D3' && i.detail.includes('session 2 is missing')),
    `expected the gap verdict, got ${JSON.stringify(issues)}`);
});

test('D3: duplicate number without a follow-up marker fires', () => {
  const src = CLEAN_DEVLOG.replace('Session 3 follow-up — CI repair leg', 'Session 3 — silent duplicate');
  assert.ok(rulesOf(checkDevlog(src).issues).includes('D3'));
});

test('D4: the session-93 shape — an entry stamped NEWER than the one above fires', () => {
  // Numbers stay newest-first (D2 quiet, the ledger order is right); only the
  // wall-clock of ONE header is impossible — exactly the corrupted-stamp class
  // the repair session found live on the real ledger (20:52 on an entry
  // committed at 19:47).
  const src = CLEAN_DEVLOG.replace('## 2026-12-20 16:00 — Session 2', '## 2026-12-23 16:00 — Session 2');
  const { issues } = checkDevlog(src);
  assert.deepEqual(rulesOf(issues), ['D4']);
});

test('D4: same-minute ties are legal (follow-up stamped above its session)', () => {
  const src = CLEAN_DEVLOG.replace('## 2026-12-21 17:02 — Session 3 follow-up', '## 2026-12-21 18:35 — Session 3 follow-up');
  assert.deepEqual(checkDevlog(src).issues, []);
});

test('S: a DEVLOG line LEADING with PLACEHOLDER fires (mid-line mention does not)', () => {
  const src = CLEAN_DEVLOG.replace('body text, even a PLACEHOLDER mentioned mid-line after words', 'body text\nPLACEHOLDER a machine check so a');
  const { issues } = checkDevlog(src);
  assert.deepEqual(rulesOf(issues), ['S']);
});

test('real repository docs pass every rule (the CI enforcement leg)', () => {
  const result = runChecks(REPO);
  assert.equal(result.rigBroken, undefined, 'docs must be readable');
  assert.deepEqual(
    result.issues.map((i) => `${i.file}:${i.line} [${i.rule}] ${i.detail}`),
    [],
    'ROADMAP/DEVLOG must stay doc-integrity clean'
  );
});

test('CLI exit ladder: green repo exits 0, corrupted fixture repo exits 1, missing rig exits 2', () => {
  const green = spawnSync(process.execPath, [TOOL], { cwd: REPO, encoding: 'utf8' });
  assert.equal(green.status, 0, green.stderr);
  assert.match(green.stdout, /issues=0/);

  const scratch = join(tmpdir(), `docint-${process.pid}-fix-`);
  mkdirSync(join(scratch, 'docs'), { recursive: true });
  writeFileSync(join(scratch, 'docs', 'ROADMAP.md'), CLEAN_ROADMAP + '\nPLACEHOLDER a machine check so a\n');
  writeFileSync(join(scratch, 'docs', 'DEVLOG.md'), CLEAN_DEVLOG);
  const red = spawnSync(process.execPath, [TOOL, scratch], { encoding: 'utf8' });
  assert.equal(red.status, 1);
  assert.match(red.stderr, /\[S\]/);

  const broken = spawnSync(process.execPath, [TOOL, join(scratch, 'nope')], { encoding: 'utf8' });
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /RIG BROKEN/);

  rmSync(scratch, { recursive: true, force: true });
});
