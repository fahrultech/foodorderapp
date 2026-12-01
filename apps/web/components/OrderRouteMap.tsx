'use client';

import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import { useTranslations } from 'next-intl';
import 'leaflet/dist/leaflet.css';

/**
 * Tracking-page route map (docs/ROADMAP.md Phase 19 UX, session 159).
 *
 * Session-70 client-only split reused verbatim: Leaflet touches `window` at
 * import time, so this module is mounted ONLY through `OrderRouteMapView`
 * (next/dynamic + `ssr: false`) — never rendered on the server.
 *
 * ONE static pin by design. The receipt read already carries the
 * restaurant's WGS84 coordinates (entity passthrough of the same columns
 * that feed the storefront map), so this card costs zero extra API reads.
 * The drop-off is a TEXT line, not a pin: the address book and the order
 * both store the delivery address as a free-text snapshot and NOTHING in
 * the model carries drop-off coordinates — a second pin here would be
 * fabricated geography. Same doctrine excludes driver GPS: static
 * endpoints only. The no-coords case never reaches this component —
 * ReceiptBody renders the honest-note empty branch instead (states
 * audit; a missing pin is a data gap, never an offline card).
 */
export interface RouteMapProps {
  restaurantName: string;
  latitude: number;
  longitude: number;
}

const PIN_COLOR = '#059669'; // emerald-600 — the storefront map's OPEN pin ink

export default function OrderRouteMap({ restaurantName, latitude, longitude }: RouteMapProps) {
  const t = useTranslations('Order');

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200">
      <MapContainer
        center={[latitude, longitude]}
        zoom={14}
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
      </MapContainer>
    </div>
  );
}
