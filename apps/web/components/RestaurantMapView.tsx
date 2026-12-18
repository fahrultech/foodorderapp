'use client';

import dynamic from 'next/dynamic';
import LazyFeedBoundary from './LazyFeedBoundary';
import type { PinnedRestaurant } from './RestaurantMap';

export type { PinnedRestaurant };

/**
 * Client boundary for the Leaflet map (session 70). Leaflet reads `window`
 * while its module is evaluated, so the real component must never be part of
 * the server render — `ssr: false` is only legal inside a Client Component,
 * hence this two-file split (page = server data fetch, this = lazy mount).
 * The skeleton keeps the layout stable while the map chunk streams in.
 *
 * Session 208 (Phase 27 #5): the dynamic mount rides LazyFeedBoundary at its
 * choke point. An unfetchable leaflet chunk absorbs to map-less DOM — the
 * /map page's server-rendered heading, pinned count and restaurant LIST all
 * stay painted (they live outside this component entirely), closing the
 * session-204 blank-route class on the storefront map too.
 */
const RestaurantMap = dynamic(() => import('./RestaurantMap'), {
  ssr: false,
  loading: () => (
    <div
      className="h-[420px] w-full animate-pulse rounded-2xl border border-stone-200 bg-stone-100 sm:h-[520px]"
      role="status"
      aria-busy="true"
    />
  ),
});

export default function RestaurantMapView(props: { restaurants: PinnedRestaurant[] }) {
  return (
    <LazyFeedBoundary>
      <RestaurantMap {...props} />
    </LazyFeedBoundary>
  );
}
