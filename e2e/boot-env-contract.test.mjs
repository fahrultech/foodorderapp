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

/** KEY: 'value' pairs inside the zz-receipt-offline re-spawn env block. */
function restartEnv() {
  const src = readFileSync(join(HERE, 'tests', 'zz-receipt-offline.spec.ts'), 'utf8');
  const blocks = [...src.matchAll(/env:\s*\{([^}]*)\}/g)];
  assert.equal(blocks.length, 1, 'exactly one spawn env block expected in the spec');
  const env = {};
  for (const m of blocks[0][1].matchAll(/\b([A-Z][A-Z0-9_]*):\s*'([^']*)'/g)) env[m[1]] = m[2];
  return env;
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

test('API boot env contract: config webServer == spec re-spawn (session 167)', () => {
  const config = configBootEnv();
  const restart = restartEnv();
  // Guard against a vacuous pass from a broken parser on BOTH sides.
  for (const key of ['RATE_LIMIT_AUTH_MAX', 'RATE_LIMIT_ORDERS_MAX', 'RATE_LIMIT_PAYMENTS_MAX', 'HTTP_CACHE_TTL_SEC']) {
    assert.ok(key in config, `webServer command must set ${key}`);
  }
  assert.deepEqual(sorted(restart), sorted(config));
});

test('orders bucket is raised on both boot sites (CI run 234 class)', () => {
  assert.equal(Number(configBootEnv().RATE_LIMIT_ORDERS_MAX) >= 100, true,
    'the tail create-order cluster crosses the default 30/min orders bucket');
  assert.equal(Number(restartEnv().RATE_LIMIT_ORDERS_MAX) >= 100, true,
    'specs sorting after the mid-suite re-spawn must ride the same bucket');
});
