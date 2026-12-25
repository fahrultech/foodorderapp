// Session 233 (Phase 33 #4): the crawl-surface ORIGIN contract. The e2e leg
// in tests/seo.spec.ts pins the SERVED outcome; this file pins the
// CONTRACT SIDE that cannot be read off one server's wire: the fallback
// literal must stay byte-equal across its homes, robots.ts must keep
// deriving from the single site helper, the garbage guards must survive
// refactors, and — the load-bearing one — the test/CI environment must
// provide EXACTLY the fallback origin, no overrides anywhere. Pure file
// reads, stdlib only (same class as boot-env-contract.test.mjs), so it
// rides the CI "Ops script selftests" node --test line.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(HERE, rel), 'utf8');

// The documented dev-fallback origin. Changing it is a CONSCIOUS act that
// must move all four homes together — the equality below is the drift gate.
const FALLBACK = 'http://localhost:3000';

test('the fallback origin is byte-equal across its four homes', () => {
  const siteDefault = read('../apps/web/lib/site.ts').match(
    /const DEFAULT_SITE_URL = '([^']+)'/,
  );
  assert.ok(siteDefault, 'apps/web/lib/site.ts must keep the DEFAULT_SITE_URL literal');
  const envExample = read('../.env.example').match(/^NEXT_PUBLIC_SITE_URL=(.+)$/m);
  assert.ok(envExample, '.env.example must document NEXT_PUBLIC_SITE_URL');
  const specOrigin = read('./tests/seo.spec.ts').match(
    /const SITE_ORIGIN = '([^']+)'/,
  );
  assert.ok(specOrigin, 'e2e/tests/seo.spec.ts must keep its SITE_ORIGIN constant');

  assert.equal(siteDefault[1], FALLBACK, 'lib/site.ts fallback drifted');
  assert.equal(envExample[1].trim(), FALLBACK, '.env.example documented value drifted');
  assert.equal(specOrigin[1], FALLBACK, 'seo.spec.ts pinned origin drifted');
});

test('robots.ts derives Host:/Sitemap: from the single site helper at REQUEST time', () => {
  const robots = read('../apps/web/app/robots.ts');
  assert.match(
    robots,
    /export const dynamic = 'force-dynamic'/,
    'robots.ts must stay force-dynamic — the session-233 probe proved a ' +
      'static build route bakes Host:/Sitemap: at BUILD time while the ' +
      'sitemap derives per request, split-braining the crawl surfaces ' +
      'under any runtime-only override (Phase 34 #1 closed it)',
  );
  assert.match(
    robots,
    /host:\s*siteUrl\(\)/,
    'the Host: line must ride siteUrl() — a literal here silently forks the origin',
  );
  assert.match(
    robots,
    /sitemap:\s*absoluteSiteUrl\('\/sitemap\.xml'\)/,
    'the Sitemap: line must ride absoluteSiteUrl — same single source',
  );
});

test('siteUrl keeps its garbage guards (fallback, never leakage)', () => {
  const site = read('../apps/web/lib/site.ts');
  assert.match(
    site,
    /if \(!configured\) return DEFAULT_SITE_URL/,
    'unset/empty/whitespace values must answer the fallback',
  );
  assert.match(
    site,
    /url\.protocol !== 'http:' && url\.protocol !== 'https:'/,
    'non-http(s) protocols must answer the fallback (live-proven arm: a junk build value served 200 + fallback)',
  );
  assert.match(
    site,
    /return url\.origin;/,
    'only the URL ORIGIN is ever used — a path or query in the env value must not leak into Host:',
  );
  assert.match(
    site,
    /catch \{[\s\S]*?return DEFAULT_SITE_URL/,
    'unparseable values must fall back, never throw at metadata render time',
  );
});

test('the e2e test environment provides the fallback origin by construction', () => {
  // The seo.spec literal pin reads "CI provides exactly one origin". That
  // is mechanically true only while NO boot site sets the env key; a
  // future override must move this contract consciously (this test first).
  // Since session 234 every crawl surface derives at REQUEST time (the
  // robots force-dynamic pin above), so an override can no longer split
  // baked robots values from a live sitemap — but it WOULD silently fork
  // the suite's expected fallback origin, which is what this gate stops.
  for (const [name, src] of [
    ['e2e/playwright.config.ts', read('./playwright.config.ts')],
    ['.github/workflows/ci.yml', read('../.github/workflows/ci.yml')],
  ]) {
    assert.ok(
      !src.includes('NEXT_PUBLIC_SITE_URL'),
      `${name} must not set NEXT_PUBLIC_SITE_URL — the suite pins the fallback origin`,
    );
  }
});
