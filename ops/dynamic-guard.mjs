// Session 210 (Phase 28 #1): static CI gate for the island-boundary rule.
// ARCHITECTURE's unified rule (sessions 204/207/208): EVERY `next/dynamic`
// arm inside an already-painting route renders under a <LazyFeedBoundary>, so
// a ChunkLoadError absorbs at the island instead of blanking the page (the
// app ships no per-route error boundary). Until now the rule was pinned only
// BEHAVIORALLY (zz-lazy-arm-boundary / zz-portal-feed-split abort legs) and
// by convention — a new `= dynamic(` site with no wrap would sail through CI
// green until someone happened to sabotage its chunk.
//
// This gate makes it structural: for every `const NAME = dynamic(...)`
// declaration under apps/web, EVERY in-file JSX render site `<NAME ...>`
// must sit inside a <LazyFeedBoundary> ... </LazyFeedBoundary> region of
// the same file. That covers both shipped placement patterns with ONE rule:
//   - page-declared dynamics (the WsIsland/TrafficPanel/AlertsHistoryPanel
//     arms) are wrapped at the render site in the same page file;
//   - component-internal dynamics (the two choke-point MapView arms) are
//     wrapped at the mount inside the component file itself.
// A declaration whose name never renders in its own file is a violation too:
// an exported dynamic consumed unwrapped elsewhere is exactly the escape
// hatch this gate exists to close (re-export it from a guarded View
// component instead — the OrderRouteMapView pattern).
//
// Honest limit (documented, same as session 208's ratchet): passing the
// component by REFERENCE (`render={WsIsland}`) is invisible to a tag scan;
// the behavioral cross-live legs remain the runtime backstop.
//
// Zero dependencies, stdlib only (rides the CI "Ops script selftests"
// node --test line like boot-env-contract.test.mjs). Dead-gate doctrine
// (session 75): if the walk finds ZERO declarations anywhere, that is a
// FAILURE, not a pass — a silently-broken walk would make the rule vanish.
//
// Usage:  node ops/dynamic-guard.mjs [rootDir]   (default: apps/web)
// Exit codes (alert-scan doctrine): 0 green, 1 violations or dead gate,
// 2 broken rig (root missing / unreadable).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.join(HERE, '..', 'apps', 'web');

const SOURCE_EXT = new Set(['.ts', '.tsx']);
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'dist', 'build', 'coverage', 'playwright-report', 'test-results']);

/**
 * Blank comment AND string-literal bodies (replaced with spaces, newlines
 * kept so line numbers survive) — a docstring mentioning `<TrafficPanel>`
 * or a data-testid string must never register as a render site.
 */
export function blankOut(src) {
  const out = src.split('');
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    const d = i + 1 < n ? src[i + 1] : '';
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') { out[i] = ' '; i++; }
      continue;
    }
    if (c === '/' && d === '*') {
      out[i] = ' '; out[i + 1] = ' '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      out[i] = ' '; i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === '\\') { out[i] = ' '; if (i + 1 < n && src[i + 1] !== '\n') out[i + 1] = ' '; i += 2; continue; }
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      if (i < n) { out[i] = ' '; i++; }
      continue;
    }
    i++;
  }
  return out.join('');
}

const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

/**
 * Scan one source text. Returns { declarations, usages, violations } where
 * each entry carries name + 1-based line, and each violation a reason.
 */
export function scanSource(rawSrc) {
  const src = blankOut(rawSrc);
  const declarations = [];
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*dynamic\s*\(/g)) {
    declarations.push({ name: m[1], index: m.index, line: lineOf(src, m.index) });
  }
  // Pair LazyFeedBoundary regions with a stack (nested wrappers, should one
  // ever exist, still resolve correctly); an unmatched open extends to EOF.
  const events = [];
  for (const m of src.matchAll(/<LazyFeedBoundary(?![\w$])/g)) events.push({ idx: m.index, open: true });
  for (const m of src.matchAll(/<\/LazyFeedBoundary\s*>/g)) events.push({ idx: m.index, open: false });
  events.sort((a, b) => a.idx - b.idx);
  const stack = [];
  const regions = [];
  for (const ev of events) {
    if (ev.open) stack.push(ev.idx);
    else if (stack.length) regions.push([stack.pop(), ev.idx]);
  }
  for (const open of stack) regions.push([open, src.length]);

  const usages = [];
  const violations = [];
  for (const decl of declarations) {
    const usageRe = new RegExp(`<${decl.name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g');
    let found = 0;
    for (const m of src.matchAll(usageRe)) {
      found++;
      const wrapped = regions.some(([open, close]) => m.index > open && m.index < close);
      usages.push({ name: decl.name, line: lineOf(src, m.index), wrapped });
      if (!wrapped) {
        violations.push({ name: decl.name, line: lineOf(src, m.index), reason: 'rendered outside a LazyFeedBoundary wrap' });
      }
    }
    if (found === 0) {
      violations.push({ name: decl.name, line: decl.line, reason: 'declared but never rendered in this file (an unwrapped cross-file escape)' });
    }
  }
  return { declarations, usages, violations };
}

function walk(dir, acc) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), acc);
    } else if (SOURCE_EXT.has(path.extname(ent.name))) {
      acc.push(path.join(dir, ent.name));
    }
  }
  return acc;
}

/** Scan every source file under root. Pure result object (no process exit). */
export function scanTree(rootDir) {
  const files = walk(rootDir, []);
  const perFile = [];
  for (const abs of files) {
    const rel = path.relative(rootDir, abs).split(path.sep).join('/');
    const res = scanSource(fs.readFileSync(abs, 'utf8'));
    if (res.declarations.length === 0 && res.violations.length === 0) continue;
    perFile.push({ file: rel, declarations: res.declarations, usages: res.usages, violations: res.violations });
  }
  const totals = {
    filesScanned: files.length,
    declarations: perFile.reduce((s, f) => s + f.declarations.length, 0),
    usages: perFile.reduce((s, f) => s + f.usages.length, 0),
    violations: perFile.reduce((s, f) => s + f.violations.length, 0),
  };
  const deadGate = totals.declarations === 0;
  return { root: rootDir, perFile, totals, deadGate };
}

export function formatReport(result) {
  const lines = [];
  for (const f of result.perFile) {
    for (const v of f.violations) lines.push(`VIOLATION ${f.file}:${v.line} ${v.name} - ${v.reason}`);
  }
  const summary = `dynamic-guard: ${result.totals.declarations} declarations, ${result.totals.usages} render sites, ${result.totals.violations} violations (${result.totals.filesScanned} files under ${result.root.split(path.sep).join('/')})`;
  return { violationLines: lines, summary };
}

function main() {
  const root = path.resolve(process.argv[2] || DEFAULT_ROOT);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    process.stderr.write(`dynamic-guard: rig-broken - root not a directory: ${root}\n`);
    process.exit(2);
  }
  let result;
  try {
    result = scanTree(root);
  } catch (error) {
    process.stderr.write(`dynamic-guard: rig-broken - ${error.message}\n`);
    process.exit(2);
  }
  const { violationLines, summary } = formatReport(result);
  for (const line of violationLines) process.stdout.write(line + '\n');
  process.stdout.write(summary + '\n');
  if (result.deadGate) {
    process.stdout.write('DEAD-GATE: the walk found ZERO `= dynamic(` declarations - either every lazy arm was removed (update this gate deliberately) or the scan root is broken\n');
    process.exit(1);
  }
  process.exit(result.totals.violations > 0 ? 1 : 0);
}

if (process.argv[1] && process.argv[1].endsWith('dynamic-guard.mjs')) {
  main();
}
