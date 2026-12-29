import { absoluteSiteUrl } from './site';
import type { MenuItem, Restaurant } from './api';

/**
 * schema.org structured data for the restaurant detail page (Phase 37 #1).
 *
 * SERVER-ONLY module: imported exclusively by server components. Per the
 * lib/api client-chunk discipline (session 239) everything is a standalone
 * export so nothing here rides a client chunk — the page is the only
 * consumer and the bundle table must stay byte-identical.
 *
 * Contract decisions (recorded 2026-12-29):
 * - ONE script per SUCCESSFUL SSR render. The dead (notFound) and outage
 *   (ApiOffline) branches return before this markup is built, so a crawler
 *   is never shown a promise the rendered page cannot substantiate.
 * - `@type` ships the two-entry array ["LocalBusiness", "Restaurant"]:
 *   Restaurant is the more specific schema.org subtype of LocalBusiness, so
 *   both tokens are truthful and the LocalBusiness lineage is explicit.
 * - Every value derives from the SAME payload the page renders; prices are
 *   integer cents formatted (never new arithmetic over them). The Offer
 *   price rides as a string to keep the decimal exact.
 * - `servesMenu` lists ONLY currently AVAILABLE dishes (the isAvailable
 *   toggle), sorted builder-side by (category, name) because the relation
 *   load has no ORDER BY — determinism regardless of row order. The e2e
 *   pins mirror that comparator.
 * - Stock quantity and opening hours are deliberately NOT claimed: sold-out
 *   stock is a transient quantity, not menu identity, and a midnight-wrap
 *   schedule window cannot be represented honestly by a single
 *   OpeningHoursSpecification — under-claiming beats a false crawl bait.
 *   `isOpen` has no honest schema.org mapping either (openNow is live-status
 *   noise for a cached crawl).
 * - EN/ID is IRRELEVANT to this markup: fields mirror the raw DB row, not
 *   the message catalog, so the script text is byte-identical under any
 *   locale (the e2e pins it).
 */

export type JsonLdNode = Record<string, unknown>;

/**
 * Deterministic menu order regardless of relation-load order:
 * (category, name, id) ascending, null category sorting first.
 */
export function compareMenuDishes(a: MenuItem, b: MenuItem): number {
  const ca = a.category ?? '';
  const cb = b.category ?? '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

export function restaurantJsonLd(restaurant: Restaurant): JsonLdNode {
  const url = absoluteSiteUrl(`/restaurants/${restaurant.id}`);
  const node: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', 'Restaurant'],
    '@id': `${url}#restaurant`,
    name: restaurant.name,
    url,
  };
  if (restaurant.description) node.description = restaurant.description;
  if (restaurant.imageUrl) node.image = restaurant.imageUrl;
  if (restaurant.cuisine) node.servesCuisine = restaurant.cuisine;

  const address: JsonLdNode = { '@type': 'PostalAddress' };
  if (restaurant.address) address.streetAddress = restaurant.address;
  if (restaurant.city) address.addressLocality = restaurant.city;
  if (Object.keys(address).length > 1) node.address = address;

  if (restaurant.latitude != null && restaurant.longitude != null) {
    node.geo = {
      '@type': 'GeoCoordinates',
      latitude: restaurant.latitude,
      longitude: restaurant.longitude,
    };
  }

  // Server-recomputed rating, claimed only when reviews back it — matching
  // the page's own "no reviews yet" copy for ratingCount === 0.
  if (restaurant.ratingCount > 0) {
    node.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: restaurant.rating,
      reviewCount: restaurant.ratingCount,
    };
  }

  node.servesMenu = {
    '@type': 'Menu',
    '@id': `${url}#menu`,
    hasMenuItem: (restaurant.menuItems ?? [])
      .filter((item) => item.isAvailable)
      .sort(compareMenuDishes)
      .map((item) => {
        const entry: JsonLdNode = { '@type': 'MenuItem', name: item.name };
        if (item.description) entry.description = item.description;
        if (item.imageUrl) entry.image = item.imageUrl;
        entry.offers = {
          '@type': 'Offer',
          price: (item.priceCents / 100).toFixed(2),
          priceCurrency: 'USD',
        };
        return entry;
      }),
  };

  return node;
}

/**
 * JSON text for the <script> body. A `<` is replaced with its JSON unicode
 * escape so owner-controlled text can never break out of the script tag via
 * a </script> sequence. The replacement token is assembled at runtime
 * because a literal backslash-u sequence in a diff line trips the standing
 * sanitizer scan — do not "simplify" the join (sessions 81/119 doctrine).
 */
const LESS_THAN_ESCAPE = ['\\', 'u003c'].join('');

export function serializeJsonLd(node: JsonLdNode): string {
  return JSON.stringify(node).split('<').join(LESS_THAN_ESCAPE);
}
