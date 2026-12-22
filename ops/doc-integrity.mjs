// Session 221 (Phase 30 #4): machine gate for the ROADMAP/DEVLOG doc-integrity
// class. Two silent-corruption incidents motivated it: session 216 found a
// ROADMAP checkbox header SWALLOWED into a stray prose line ("the patch tool's
// fuzzy anchor consumed an adjacent line"), and this gate's own first run
// caught a THIRD instance nobody had noticed: the session-35 DEVLOG prepend
// (commit 384b7b9) swallowed the `## Session 34` header, leaving session 34's
// body orphaned under the separator — invisible to every human review because
// the file still READS fine. Docs are the daily working set of this project:
// a roadmap bullet without its checkbox silently drops out of the top-down
// queue, and a DEVLOG entry without its header silently merges into its
// neighbour. This gate makes both loud.
//
// Rules (scoped, proven green against today's repaired files):
//   ROADMAP, inside the gated span (first `## ` heading .. `## Completed`,
//   so the title/rules blockquote and the Completed list stay exempt):
//     R1  every list bullet `- ` must be a CHECKBOX item `- [ ]` / `- [x]`
//         with content (a swallowed header usually resurfaces as prose, but a
//         bare bullet is the other half of the class: it vanishes from the
//         checkbox walk every session runs top-down);
//     R2  no STRUCTURAL-FREE column-0 line: a non-indented line inside the
//         span must be blank, a heading, a bullet, a blockquote/table row, a
//         code fence, or start with non-word punctuation (the house style is
//         `(date, session N; ...` close-notes) — the session-216 corruption
//         was EXACTLY a column-0 word-initial prose line where a checkbox
//         header belonged; wrapped multi-line `## Phase` headings (five of
//         them existed today) are the same class and were unwrapped;
//     R3  no ORPHAN continuation: an indented (2+ spaces) line must follow at
//         least one bullet since its section heading — continuation text
//         before any list opener means the opener was swallowed;
//     R4  (session 223) PHASE-HEADER CONTIGUITY: `## Phase N` headings must
//         form a dense strictly-ascending run starting at Phase 0 — a
//         swallowed heading anywhere in the file (any number) surfaces as a
//         gap, and a mis-numbered or re-opened duplicate surfaces as a
//         non-ascending step. Measured before enforced: today's file is
//         0..31, 32 headers, zero violations; non-phase `## ` headings
//         (e.g. `## Evergreen seeds...`) inside the span stay exempt.
//     S   no line may LEAD with the stray token `PLACEHOLDER` (the literal
//         shape both observed corruptions took); checked in BOTH files.
//   DEVLOG:
//     D1  every `## ` entry header must carry `YYYY-MM-DD HH:MM ... Session N`
//         (tolerates the shipped follow-up variants: `Session 149 follow-up`,
//         `Session 141 (CI follow-up)`, and bare-number old-style headers);
//     D2  session numbers must be NON-INCREASING top-to-bottom (newest-first
//         ledger; a swallowed header or a mis-prepended entry breaks it);
//     D3  the ledger must be GAPLESS over 1..max, and a repeated number is
//         only legal when the later header contains `follow-up` — this is the
//         rule that caught the missing session 34 on its very first run;
//     D4  (session 223) WALL-CLOCK companion of D2: the header date+time must
//         also be NON-INCREASING top-to-bottom (ties legal — same-minute
//         follow-ups). Measured before enforced: exactly ONE historical
//         violation, the Session 93 header stamped 20:52 by a commit made at
//         19:47 (self-contradictory: an entry cannot be stamped after its own
//         commit); REPAIRED to the commit's author-time rather than excepted,
//         the session-34 precedent.

//
// Code fences are tracked in the ROADMAP walk so a future fenced sample
// inside a Phase section never fires R1/R2/R3.
//
// Zero dependencies, stdlib only (rides the CI "Ops script selftests"
// node --test line like dynamic-guard). Dead-gate doctrine (session 75):
// an empty gated span or an empty DEVLOG header list is a FAILURE, not a
// green.
//
// Usage:  node ops/doc-integrity.mjs [repoRoot]   (default: repo root)
// Exit codes (alert-scan doctrine): 0 clean, 1 violations, 2 broken rig
// (a docs file missing/unreadable).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.join(HERE, '..');

const CHECKBOX = /^(\s*)- \[[ xX]\] \S/;
const BULLET = /^\s*- /;
const FENCE = /^\s*```/;
const INDENTED = /^\s{2,}\S/;
// Column-0 line starts a structural token: heading, bullet opener,
// blockquote, table row, code fence.
const STRUCTURAL = /^(#{1,6} |- |>|\||```)/;
// R2: non-structural column-0 line whose first token begins with a word
// char (letter/digit) or a dash glued to a word (the `-evergreen loops)`
// wrap shape) — stray prose that should have been a list item or heading.
// A bare `---` rule passes: not structural-prefixed, but neither word- nor
// dash-word-initial.
const STRAY_COLUMN0 = (line) => !STRUCTURAL.test(line) && (/^[A-Za-z0-9]/.test(line) || /^-\w/.test(line));
// S: the observed corruption token, case-SENSITIVE — patch/template fallout
// lands uppercase ("PLACEHOLDER a machine check..."); lowercase "placeholder"
// is legitimate UI prose (a DEVLOG line about form placeholders starts with
// it today) and must not fire.
const STRAY_TOKEN = /^\s*PLACEHOLDER\b/;
// R4 (session 223): `## Phase N` heading collector. \d+ is greedy and the
// guard requires a non-digit (or EOL) after it, so "Phase 31 —" captures 31.
const PHASE_HDR = /^## Phase (\d+)(?:\D|$)/;
const DEVLOG_HEADER = /^## (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) \W+Session (\d+)/;

function issue(file, line, rule, detail) {
  return { file, line, rule, detail };
}

/** Gate the ROADMAP: returns { issues, stats } for the markdown text. */
export function checkRoadmap(text, file = 'docs/ROADMAP.md') {
  const lines = text.split('\n');
  const issuesOut = [];
  let firstHeading = lines.findIndex((l) => l.startsWith('## '));
  const completed = lines.findIndex((l, i) => i > firstHeading && l.startsWith('## Completed'));
  const spanEnd = completed === -1 ? lines.length : completed;
  let fenced = false;
  let bulletsSeen = false;
  let prevHeading = false;
  let gatedBullets = 0;
  const phases = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (STRAY_TOKEN.test(line)) {
      issuesOut.push(issue(file, ln, 'S', 'line leads with the stray token "PLACEHOLDER"'));
    }
    if (firstHeading === -1 || i < firstHeading || i >= spanEnd) continue;
    if (FENCE.test(line)) { fenced = !fenced; continue; }
    if (fenced) continue;
    if (line.startsWith('## ')) {
      bulletsSeen = false;
      prevHeading = true;
      const pm = PHASE_HDR.exec(line);
      if (pm) phases.push({ n: Number(pm[1]), ln });
      continue;
    }
    if (!line.trim()) { prevHeading = false; continue; }
    if (prevHeading && !BULLET.test(line) && !FENCE.test(line)) {
      issuesOut.push(issue(file, ln, 'R2', `content line directly under a section heading — wrapped section title? ${line.slice(0, 70)}`));
      continue;
    }
    if (BULLET.test(line)) {
      bulletsSeen = true;
      prevHeading = false;
      gatedBullets++;
      if (!CHECKBOX.test(line)) {
        issuesOut.push(issue(file, ln, 'R1', `bullet is not a checkbox item: ${line.slice(0, 70)}`));
      }
      continue;
    }
    if (!line.startsWith(' ') && STRAY_COLUMN0(line)) {
      issuesOut.push(issue(file, ln, 'R2', `stray column-0 prose line (swallowed heading or wrapped section title?): ${line.slice(0, 70)}`));
      continue;
    }
    if (INDENTED.test(line) && !bulletsSeen) {
      issuesOut.push(issue(file, ln, 'R3', `indented continuation before any bullet in its section: ${line.slice(0, 70)}`));
    }
  }
  if (firstHeading === -1 || gatedBullets === 0) {
    issuesOut.push(issue(file, 1, 'DEAD-GATE', 'no gated Phase bullets found — the walk is broken, not the doc'));
  } else if (phases.length === 0) {
    issuesOut.push(issue(file, 1, 'DEAD-GATE', 'no `## Phase N` headings in the gated span — the R4 walk is broken, not the doc'));
  }
  // R4: dense strictly-ascending phase run anchored at 0. An empty collection
  // is DEAD-GATE territory (handled above), never a vacuous pass.
  if (phases.length > 0 && phases[0].n !== 0) {
    issuesOut.push(issue(file, phases[0].ln, 'R4', `phase ledger must start at Phase 0 — first heading is "Phase ${phases[0].n}" (swallowed Phase 0 heading?)`));
  }
  for (let k = 1; k < phases.length; k++) {
    const prev = phases[k - 1];
    const cur = phases[k];
    if (cur.n === prev.n) {
      issuesOut.push(issue(file, cur.ln, 'R4', `duplicate "Phase ${cur.n}" heading (after the one on line ${prev.ln}) — numbers must strictly ascend`));
    } else if (cur.n < prev.n) {
      issuesOut.push(issue(file, cur.ln, 'R4', `Phase ${cur.n} appears after Phase ${prev.n} — numbers must strictly ascend (mis-numbered heading?)`));
    } else if (cur.n > prev.n + 1) {
      issuesOut.push(issue(file, cur.ln, 'R4', `phase ${prev.n + 1} is missing between Phase ${prev.n} and Phase ${cur.n} — swallowed heading?`));
    }
  }
  return {
    issues: issuesOut,
    stats: {
      gatedBullets,
      spanEnd,
      phases: phases.length,
      lastPhase: phases.length ? phases[phases.length - 1].n : -1,
    },
  };
}

/** Gate the DEVLOG: returns { issues, stats } for the markdown text. */
export function checkDevlog(text, file = 'docs/DEVLOG.md') {
  const lines = text.split('\n');
  const issuesOut = [];
  const seq = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (STRAY_TOKEN.test(line)) {
      issuesOut.push(issue(file, ln, 'S', 'line leads with the stray token "PLACEHOLDER"'));
    }
    if (!line.startsWith('## ')) continue;
    const m = DEVLOG_HEADER.exec(line);
    if (!m) {
      issuesOut.push(issue(file, ln, 'D1', `entry header lacks "YYYY-MM-DD HH:MM ... Session N": ${line.slice(0, 70)}`));
      continue;
    }
    seq.push({ n: Number(m[3]), ts: `${m[1]} ${m[2]}`, ln, line });
  }
  if (seq.length === 0) {
    issuesOut.push(issue(file, 1, 'DEAD-GATE', 'no DEVLOG entry headers matched — the walk is broken, not the doc'));
    return { issues: issuesOut, stats: {} };
  }
  for (let k = 1; k < seq.length; k++) {
    // D4: wall-clock companion of D2 — independent verdict, may co-fire with
    // D2/D3 on the same pair (a mis-prepended entry usually breaks both).
    // Lexicographic compare of "YYYY-MM-DD HH:MM" is chronological by design.
    if (seq[k].ts > seq[k - 1].ts) {
      issuesOut.push(issue(file, seq[k].ln, 'D4', `entry stamped ${seq[k].ts} sits below ${seq[k - 1].ts} — the ledger is newest-first by date+time too (the session-93 stamp shape)`));
    }
    if (seq[k].n > seq[k - 1].n) {
      issuesOut.push(issue(file, seq[k].ln, 'D2', `session ${seq[k].n} appears below session ${seq[k - 1].n} — the ledger must be newest-first`));
    } else if (seq[k].n === seq[k - 1].n &&
               !/follow-up/i.test(seq[k].line) && !/follow-up/i.test(seq[k - 1].line)) {
      // Follow-up legs ship ABOVE their session's original entry (newest-
      // first), so either side of the adjacent pair may carry the marker.
      issuesOut.push(issue(file, seq[k].ln, 'D3', `duplicate Session ${seq[k].n} without a "follow-up" marker`));
    }
  }
  const max = seq[0].n;
  const have = new Set(seq.map((s) => s.n));
  for (let n = 1; n <= max; n++) {
    if (!have.has(n)) {
      issuesOut.push(issue(file, seq.length ? seq[0].ln : 1, 'D3', `session ${n} is missing from the ledger (swallowed or never-written header)`));
    }
  }
  return { issues: issuesOut, stats: { entries: seq.length, max } };
}

export function runChecks(root = DEFAULT_ROOT) {
  const files = { roadmap: 'docs/ROADMAP.md', devlog: 'docs/DEVLOG.md' };
  const texts = {};
  for (const [key, rel] of Object.entries(files)) {
    const abs = path.join(root, rel);
    try {
      texts[key] = fs.readFileSync(abs, 'utf8');
    } catch {
      return { rigBroken: `cannot read ${abs}` };
    }
  }
  const roadmap = checkRoadmap(texts.roadmap, files.roadmap);
  const devlog = checkDevlog(texts.devlog, files.devlog);
  return { roadmap, devlog, issues: [...roadmap.issues, ...devlog.issues] };
}

function main() {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_ROOT;
  const result = runChecks(root);
  if (result.rigBroken) {
    console.error(`DOC-INTEGRITY RIG BROKEN: ${result.rigBroken}`);
    process.exit(2);
  }
  for (const i of result.issues) {
    console.error(`${i.file}:${i.line}: [${i.rule}] ${i.detail}`);
  }
  console.log(
    `doc-integrity: ROADMAP gated bullets=${result.roadmap.stats.gatedBullets} ` +
    `phases=${result.roadmap.stats.phases} (0..${result.roadmap.stats.lastPhase}) · ` +
    `DEVLOG entries=${result.devlog.stats.entries} sessions 1..${result.devlog.stats.max} · ` +
    `issues=${result.issues.length}`
  );
  process.exit(result.issues.length ? 1 : 0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main();
}
