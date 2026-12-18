import { expect, type Page } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Session 204's lazy-feed-chunk rig, ONE source (graduated from
 * zz-portal-feed-split.spec.ts in session 207 because the receipt page's
 * OrderLiveFeed island shares the very same lazy chunk group — session 204
 * devlog). Two contracts live here:
 *
 * 1. lazyFeedChunks(): identify the socket-stack chunks by CONTENT ('subscribe:
 *    restaurant' / 'engine.io' emit literals), vetoed against the union of ALL
 *    app-build-manifest page entries (lazy chunks are invisible to the
 *    manifest; the union IS the static graph). A re-staticized import moves
 *    these bytes into a page entry, the scan empties, and every dependent
 *    spec fails loudly instead of pinning behavior that no longer exists
 *    (session-106 dead-gate doctrine).
 *
 * 2. blockFeedChunks(): context-level route abort — page.route is BLIND to
 *    service-worker-originated requests (sw.js answers /_next/static/*
 *    cache-first, session 204 live-caught), and an aborted upstream fetch
 *    never ENTERS the SW cache, so fresh-context runs stay honest.
 *
 * Read-only against the build output; nothing here mutates the app.
 */

function webDir(): string {
  return resolve(__dirname, '../../apps/web');
}

/**
 * Session 208 (Phase 27 #5): the two other lazy families the unified
 * island-boundary rule now covers. Same self-vindicating shape as
 * lazyFeedChunks — the anchor literal lives ONLY inside the dynamic() target
 * module, so if the import is ever re-staticized the chunk lands in a
 * manifest entry, this scan empties, and every dependent leg fails loudly
 * (session-106 dead-gate doctrine).
 */
export function lazyFeedChunks(): string[] {
  return lazyChunksCarrying(['subscribe:restaurant', 'engine.io']);
}

/** Leaflet islands: the tile URL exists only inside OrderRouteMap /
 *  RestaurantMap module sources (both mounted through ssr:false dynamic). */
export function lazyMapChunks(): string[] {
  return lazyChunksCarrying(['tile.openstreetmap.org']);
}

/** TrafficPanel component chunk (its card-grid testid lives only there). */
export function lazyTrafficChunks(): string[] {
  return lazyChunksCarrying(['traffic-cards']);
}

/** AlertsHistoryPanel component chunk (panel testid lives only there). */
export function lazyAlertsChunks(): string[] {
  return lazyChunksCarrying(['alerts-history-panel']);
}

/**
 * Generic context-level abort for a lazy chunk set (session-204 SW-blindness
 * contract: page.route never sees service-worker-served chunks; aborted
 * upstreams never enter the SW cache either). blockFeedChunks is the
 * feed-family twin of this; the new families ride blockChunks directly.
 */
export async function blockChunks(page: Page, chunks: string[], why: string): Promise<string[]> {
  expect(
    chunks.length,
    `the ${why} must live in lazy-only chunks (static import reverted?)`,
  ).toBeGreaterThan(0);
  const urls = new Set(chunks.map((c) => `/_next/${c}`));
  await page.context().route('**/_next/static/chunks/**', (route) => {
    const url = new URL(route.request().url());
    return urls.has(url.pathname) ? route.abort() : route.fallback();
  });
  return [...urls];
}

export async function blockFeedChunks(page: Page): Promise<string[]> {
  return blockChunks(page, lazyFeedChunks(), 'lazy feed islands');
}

/**
 * Chunks OUTSIDE the static graph (never listed in any manifest page entry)
 * that carry one of `literals` — the shape the content-abort legs target and
 * the existence proof the ratchet legs pin.
 */
export function lazyChunksCarrying(literals: string[]): string[] {
  const web = webDir();
  const manifest = JSON.parse(
    readFileSync(join(web, '.next/app-build-manifest.json'), 'utf8'),
  ).pages as Record<string, string[]>;
  const staticGraph = new Set(Object.values(manifest).flat());
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        walk(p);
        continue;
      }
      if (!name.endsWith('.js')) continue;
      // Manifest entry paths are 'static/chunks/...' paths relative to .next —
      // build the same shape, or the static-graph veto never matches.
      const rel = p.slice(join(web, '.next').length + 1);
      if (staticGraph.has(rel)) continue;
      const buf = readFileSync(p);
      if (literals.some((lit) => buf.includes(lit))) found.push(rel);
    }
  };
  walk(join(web, '.next/static/chunks'));
  return found;
}

/**
 * True when ANY chunk listed for `routeKey` in app-build-manifest carries
 * `literal`. Used as the per-route revert ratchet: a lazy island that gets
 * re-staticized lands its anchor literal in the page entry and the pin flips.
 */
export function routeEntryCarriesLiteral(routeKey: string, literal: string): boolean {
  const web = webDir();
  const manifest = JSON.parse(
    readFileSync(join(web, '.next/app-build-manifest.json'), 'utf8'),
  ).pages as Record<string, string[]>;
  const entries = manifest[routeKey];
  expect(entries, `app-build-manifest has no entry for ${routeKey}`).toBeDefined();
  return (entries ?? []).some((rel) => {
    try {
      return readFileSync(join(web, '.next', rel)).includes(literal);
    } catch {
      return false;
    }
  });
}
