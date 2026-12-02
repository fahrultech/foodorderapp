'use client';

import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import type { LatLngBoundsExpression } from 'leaflet';
import { useTranslations } from 'next-intl';
import 'leaflet/dist/leaflet.css';

/**
 * Tracking-page route map (docs/ROADMAP.md Phase 19 UX, session 159;
 * drop-off pin added session 160).
 *
 * Session-70 client-only split reused verbatim: Leaflet touches `window` at
 * import time, so this module is mounted ONLY through `OrderRouteMapView`
 * (next/dynamic + `ssr: false`) — never rendered on the server.
 *
 * ONE or TWO static pins. The receipt read already carries the restaurant's
 * WGS84 coordinates (entity passthrough of the same columns that feed the
 * storefront map), so this card costs zero extra API reads. Session 160
 * completed the pair: the order now ALSO carries the immutable
 * `dropoffLatitude`/`dropoffLongitude` snapshot copied from the saved
 * address at create time — when that snapshot is a real pair the card plots
 * BOTH pins and fits the view to them. Orders without a snapshot (guest
 * free-text checkouts, coordinate-less saved rows) keep the single-pin
 * render and the TEXT drop-off line in ReceiptBody — never a fabricated
 * pin. Session-70 degenerate-box rule applies: identical coordinates use
 * center+zoom, fitBounds on a zero-area box pins the zoom at max and looks
 * broken. Same doctrine excludes driver GPS: static endpoints only. The
 * no-restaurant-coords case never reaches this component — ReceiptBody
 * renders the honest-note empty branch instead (states audit; a missing
 * pin is a data gap, never an offline card).
 */
export interface RouteMapProps {
  restaurantName: string;
  latitude: number;
  longitude: number;
  /** Immutable drop-off snapshot from the order; null/absent = no second pin. */
  dropoff?: { lat: number; lng: number } | null;
}

const PIN_COLOR = '#059669'; // emerald-600 — the storefront map's OPEN pin ink
const DROPOFF_COLOR = '#0284c7'; // sky-600 — destination ink, clearly distinct

export default function OrderRouteMap({
  restaurantName,
  latitude,
  longitude,
  dropoff,
}: RouteMapProps) {
  const t = useTranslations('Order');

  // fitBounds only for ACTUALLY distinct points; an identical pair (or a
  // lone pin) centers on it at the single-pin zoom instead (session 70).
  const twoPins = !!dropoff && (dropoff.lat !== latitude || dropoff.lng !== longitude);
  const bounds: LatLngBoundsExpression | null = twoPins
    ? ([
        [Math.min(latitude, dropoff!.lat), Math.min(longitude, dropoff!.lng)],
        [Math.max(latitude, dropoff!.lat), Math.max(longitude, dropoff!.lng)],
      ] as [[number, number], [number, number]])
    : null;

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200">
      <MapContainer
        {...(bounds
          ? { bounds, boundsOptions: { padding: [40, 40] as [number, number] } }
          : {
              center: (dropoff
                ? [dropoff.lat, dropoff.lng]
                : [latitude, longitude]) as [number, number],
              zoom: 14,
            })}
        scrollWheelZoom={false}
        className="h-[260px] w-full"
        aria-label={t('routeMapAria')}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <CircleMarker
          center={[latitude, longitude]}
          radius={9}
          pathOptions={{ color: '#ffffff', weight: 2, fillColor: PIN_COLOR, fillOpacity: 0.95 }}
        >
          <Popup>
            <p className="text-sm font-bold">{restaurantName}</p>
          </Popup>
        </CircleMarker>
        {dropoff && (
          <CircleMarker
            center={[dropoff.lat, dropoff.lng]}
            radius={9}
            pathOptions={{ color: '#ffffff', weight: 2, fillColor: DROPOFF_COLOR, fillOpacity: 0.95 }}
          >
            <Popup>
              <p className="text-sm font-bold">{t('routeMapPinDropOff')}</p>
            </Popup>
          </CircleMarker>
        )}
      </MapContainer>
    </div>
  );
}
