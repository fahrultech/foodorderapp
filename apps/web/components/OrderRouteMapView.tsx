'use client';

import dynamic from 'next/dynamic';

/**
 * Client boundary for the tracking-page route map (Phase 19 UX, session 159).
 * Mirrors RestaurantMapView (session 70): Leaflet reads `window` while its
 * module is evaluated, so the real component must never join the server
 * render — `ssr: false` is only legal inside a Client Component, hence the
 * two-file split (ReceiptBody decides, OrderRouteMap mounts). The skeleton
 * keeps the card layout stable while the async chunk streams in, and — like
 * the storefront map — the Leaflet/react-leaflet chunk stays OUT of First
 * Load JS because dynamic chunks are only requested on first render.
 */
const OrderRouteMap = dynamic(() => import('./OrderRouteMap'), {
  ssr: false,
  loading: () => (
    <div
      className="h-[260px] w-full animate-pulse rounded-xl border border-stone-200 bg-stone-100"
      role="status"
      aria-busy="true"
      data-testid="route-map-skeleton"
    />
  ),
});

export default function OrderRouteMapView(props: {
  restaurantName: string;
  latitude: number;
  longitude: number;
  /** Immutable drop-off snapshot (session 160); null = single-pin render. */
  dropoff?: { lat: number; lng: number } | null;
}) {
  return <OrderRouteMap {...props} />;
}
