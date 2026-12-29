// Session 167: the e2e API runs under ONE env contract with TWO boot sites:
// (1) the `webServer` command in playwright.config.ts (cold boot) and (2) the
// mid-suite re-spawn in zz-receipt-offline.spec.ts, which SIGTERMs the
// config-booted API and must bring it back with the SAME environment. The CI
// run 234 orders-bucket flake was only half-fixed by raising the bucket in
// the config: the tail specs that sort AFTER the re-spawn get the
// spec-started server, so any key missing there silently returns to prod
// defaults mid-suite. This test pins the two sites equal — pure file reads,
// zero browsers, stdlib only (same class as flake-net.test.mjs, so it rides
// the CI "Ops script selftests" node --test line).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = dirname(fileURLToPath(import.meta.url));

/** key=value tokens preceding `node dist/main.js` in the webServer command. */
function configBootEnv() {
  const src = readFileSync(join(HERE, 'playwright.config.ts'), 'utf8');
  const commands = [...src.matchAll(/command:\s*'([^']*)'/g)].map((m) => m[1]);
  const api = commands.find((c) => c.includes('node dist/main.js'));
  assert.ok(api, 'playwright.config.ts must carry a node dist/main.js webServer command');
  const env = {};
  for (const tok of api.trim().split(/\s+/)) {
    if (tok === 'node') break;
    const m = tok.match(/^([A-Z][A-Z0-9_]*)=(.+)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

/**
 * KEY: 'value' pairs inside a spec's mid-suite re-spawn env block.
 * Session 249 (Phase 37 #3): the served noindex outage leg in seo.spec.ts
 * became the THIRD boot site (config webServer, zz-receipt-offline,
 * seo.spec) - one parser now validates every site against the config.
 */
const RESTART_SITES = ['zz-receipt-offline.spec.ts', 'seo.spec.ts'];

function restartEnv(file = null) {
  const files = file ? [file] : RESTART_SITES;
  const perFile = files.map((f) => {
    const src = readFileSync(join(HERE, 'tests', f), 'utf8');
    const blocks = [...src.matchAll(/env:\s*\{([^}]*)\}/g)];
    assert.equal(blocks.length, 1, `exactly one spawn env block expected in ${f}`);
    const env = {};
    for (const m of blocks[0][1].matchAll(/\b([A-Z][A-Z0-9_]*):\s*'([^']*)'/g)) env[m[1]] = m[2];
    return env;
  });
  if (file) return perFile[0];
  for (let i = 1; i < perFile.length; i++) {
    assert.deepEqual(
      sorted(perFile[i]),
      sorted(perFile[0]),
      `re-spawn env blocks disagree between ${RESTART_SITES[0]} and ${RESTART_SITES[i]}`,
    );
  }
  return perFile[0];
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

test('API boot env contract: config webServer == EVERY spec re-spawn (sessions 167/249)', () => {
  const config = configBootEnv();
  const restart = restartEnv();
  // Guard against a vacuous pass from a broken parser on BOTH sides.
  for (const key of ['RATE_LIMIT_AUTH_MAX', 'RATE_LIMIT_ORDERS_MAX', 'RATE_LIMIT_PAYMENTS_MAX', 'HTTP_CACHE_TTL_SEC']) {
    assert.ok(key in config, `webServer command must set ${key}`);
  }
  assert.deepEqual(sorted(restart), sorted(config));
});

test('orders bucket is raised on every boot site (CI run 234 class)', () => {
  assert.equal(Number(configBootEnv().RATE_LIMIT_ORDERS_MAX) >= 100, true,
    'the tail create-order cluster crosses the default 30/min orders bucket');
  assert.equal(Number(restartEnv().RATE_LIMIT_ORDERS_MAX) >= 100, true,
    'specs sorting after a mid-suite re-spawn must ride the same bucket');
});

// Session 237 (Phase 34 #4): the WEB boot carries its own env contract — the
// sitemap snapshot knob MUST be pinned to always-live (0) for the suite, or
// the seo.spec lastmod pairing (served feed vs live API read) can be served
// a stale list by an in-suite restaurant mutation and forge a FAIL. This is
// the web-side twin of the two-API-sites rule above: one boot site, one pin.
test('web boot runs the suite with SITEMAP_TTL_SEC=0 (session 237 sitemap-freshness contract)', () => {
  const src = readFileSync(join(HERE, 'playwright.config.ts'), 'utf8');
  const webIdx = src.indexOf("npm run build && npm run start'");
  assert.ok(webIdx > -1, 'the web webServer command must exist verbatim');
  // The env block must belong to the WEB entry, not float elsewhere.
  const envBlock = src.slice(webIdx).match(/env:\s*\{([^}]*)\}/);
  assert.ok(envBlock, 'the web webServer entry must declare an env block (session 237)');
  const pairs = Object.fromEntries(
    [...envBlock[1].matchAll(/([A-Z][A-Z0-9_]*):\s*'([^']*)'/g)].map((m) => [m[1], m[2]]),
  );
  assert.equal(pairs.SITEMAP_TTL_SEC, '0',
    'SITEMAP_TTL_SEC must stay 0 for the suite: any TTL>0 lets an in-suite mutation ' +
    'serve a stale snapshot into the seo.spec live-pairing legs');
  // Exactly one env block in the whole config — a second boot site for the
  // web app would silently dodge this contract (session-167 two-sites lesson).
  assert.equal((src.match(/\benv:/g) ?? []).length, 1,
    'the config must keep a single web env block');
});
