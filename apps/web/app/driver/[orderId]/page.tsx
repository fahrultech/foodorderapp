'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { api, formatPrice, optionRowLabels, ApiError, type Order, type OrderStatus } from '@/lib/api';
import { authedCall } from '@/lib/authed-call';
import { POLL_INTERVAL_MS, PUSH_SYNC_DEBOUNCE_MS } from '@/lib/live-sync';
import { useIsCompactViewport } from '@/lib/use-compact-viewport';
import type { FeedEventPayload } from '@/lib/ws-feed';
import LazyFeedBoundary from '@/components/LazyFeedBoundary';
import OrderRouteMapView from '@/components/OrderRouteMapView';
import { PortalLoadFailed, PortalOffline } from '@/components/PortalOffline';

/**
 * Per-assignment DETAIL surface (Phase 31 #4, session 225; LIVE since
 * session 226, Phase 32 #1). The roadmap's precondition for the driver cue
 * going actionable: a deep link needs a target. One read, one column of
 * cards — PICKUP (restaurant name/address/pin), DROP-OFF (customer, address,
 * phone, pin) and the frozen ITEM rows with option snapshots + money,
 * mirroring the receipt ladder's data, but reached through the ASSIGNMENT
 * rung: `GET /driver/orders/:id` answers the canonical 404 for unknown ids
 * AND foreign assignments alike, so the not-found card below is deliberately
 * the same shape either way (a courier can never probe which orders exist
 * elsewhere).
 *
 * State discipline mirrors the driver inbox (session 91 audit): skeleton
 * while loading; the offline card only for `down` failures; 404 is its own
 * honest card (not an error banner).
 *
 * FRESHNESS (session 226): the surface rides the driver room through the
 * same lazy feed island as the inbox (session 204 split — a parked courier
 * must not burn ~12 kB of socket machinery on first paint), and the contract
 * is REFETCH-ONLY: an event whose orderId IS the viewed job triggers a
 * debounced silent re-read (never an optimistic patch from the trigger-only
 * payload — the row the API answers is the truth, same doctrine as the
 * inbox's requestSync); `onReady` catch-up syncs after every (re)connect,
 * and while the feed is down the 10s poll rung carries the page (gated on
 * `!wsUp`, mirroring the transport ladder). Events for OTHER jobs never
 * touch this view — the inbox is their surface. A lost assignment (swap or
 * unassign) makes the re-read answer the SAME canonical 404, so the page
 * honestly drops to the not-found card. Status moves repaint the pill AND
 * announce into the polite live region with the inbox's existing
 * announceMoved machinery (session 78/168: a silent repaint is invisible to
 * assistive tech).
 *
 * ROUTE MAP (Phase 33 #2, session 231): the card adopts the receipt body's
 * in-app OrderRouteMapView (two pins over the restaurant + the order's
 * immutable drop-off snapshot, bounds-fit) — Leaflet stays a lazy chunk
 * behind the choke-point boundary — while the external Google Maps links
 * remain "Open in Maps" CTAs. A restaurant without a pin renders NO card
 * (the text addresses are the honest surface; geography is never fabricated).
 */
// Session 258 (Phase 39 #2): the SAME driver ladder the inbox cards and the
// session-256 compact footer run, verbatim — a courier who landed here from
// the cue deep link acts on the VIEWED job without scrolling back to the
// board. Keys are the Portal ones the board already ships (zero new copy).
const NEXT_STATUS: Partial<Record<OrderStatus, { to: OrderStatus; labelKey: string }>> = {
  preparing: { to: 'delivering', labelKey: 'actionStartDelivery' },
  delivering: { to: 'completed', labelKey: 'actionMarkDelivered' },
};

const STATUS_KEY: Record<OrderStatus, string> = {
  pending: 'statusPending',
  confirmed: 'statusConfirmed',
  preparing: 'driverReadyForPickup',
  delivering: 'statusDelivering',
  completed: 'driverDelivered',
  cancelled: 'statusCancelled',
};

// Announcement word map — the driver inbox's STATUS_CAP shape verbatim
// (session 168 idiom), so `word*` keys resolve identically and NO new
// catalog entries ride the shared message chunks (session-132 uniform
// class avoided by construction).
const STATUS_CAP: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  delivering: 'Delivering',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** External maps deep link for a coordinate pair (both must be real —
 *  the session-160 pin rule: never fabricate geography). */
function mapsHref(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

// Lazy WS feed island (session 204) — see app/driver/page.tsx for the
// split contract; the hook lives in components/PortalWsIsland.tsx.
const WsIsland = dynamic(() => import('@/components/PortalWsIsland'));

export default function DriverOrderDetailPage() {
  const { status, user, getAccessToken, logout } = useAuth();
  const t = useTranslations('Portal');
  // Phase 33 #2 (session 231): the in-app route card reuses the receipt's
  // Order-namespace copy VERBATIM — a second namespace instance (session-92
  // idiom: `t` is already bound to Portal), zero new catalog keys, so the
  // messages-*.json uniform class (session-132) never fires.
  const ro = useTranslations('Order');
  const ps = useTranslations('PortalStates');
  const c = useTranslations('Common');
  const params = useParams<{ orderId: string }>();
  const orderId = params?.orderId ?? '';
  const isDriver = user?.role === 'driver';

  const [order, setOrder] = useState<Order | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState<{ down: boolean; message: string } | null>(null);
  // Retry re-runs the loader (the established portal idiom), never a full
  // document reload.
  const [reloadKey, setReloadKey] = useState(0);
  // Session 226 live-feed state (mirrors the inbox): a SILENT re-read that
  // fails never blanks the card — the amber strip says so while the last
  // good row stays on screen (session 91 contract).
  const [syncIssue, setSyncIssue] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [wsUp, setWsUp] = useState(false);
  // Session 258: the compact-only sticky footer made this surface
  // actionable — ONE in-flight ladder move at a time (board discipline:
  // one advance() handler, one busyOrderId guard the silent re-reads also
  // honor, so a feed event never paints under an in-flight PATCH).
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const compact = useIsCompactViewport();
  // Mirrors for the async ladder: the debounced re-read must paint NOTHING
  // for a job the courier navigated away from mid-flight, and the
  // announce-diff needs the previous row without re-capturing state.
  const orderRef = useRef<Order | null>(null);
  orderRef.current = order;
  const orderIdRef = useRef(orderId);
  orderIdRef.current = orderId;
  const syncTimerRef = useRef<number | null>(null);
  const missedSyncRef = useRef(false);

  const fetchDetail = useCallback(
    async (mode: 'initial' | 'silent') => {
      if (status !== 'signedIn' || !isDriver || !orderId) return;
      const at = orderId;
      if (mode === 'initial') setLoading(true);
      // The 404 test runs INSIDE the authedCall fn so the session-resilience
      // ladder (401 rotate/retry, sign-out) stays byte-identical to every
      // other portal surface (the PayButton 404 idiom, session 91 shape).
      const result = await authedCall(getAccessToken, logout, async (token) => {
        try {
          return { gone: false, data: await api.driverOrderDetail(token, orderId) };
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) return { gone: true, data: null };
          throw err;
        }
      });
      if (at !== orderIdRef.current) return; // navigated mid-flight: never cross-paint jobs
      if (result.ok) {
        if (result.data.gone) {
          // Session 226: the SAME card for "never yours" and "just taken
          // from you" — a mid-view unassign lands here via the re-read.
          setNotFound(true);
          setOrder(null);
        } else if (result.data.data) {
          const fresh = result.data.data;
          // REFETCH-ONLY doctrine: the event only wakes the read; every
          // repaint below is the server's row, never payload-trust.
          const prev = orderRef.current;
          if (prev && prev.id === fresh.id && prev.status !== fresh.status) {
            setAnnouncement(
              t('announceMoved', {
                code: fresh.code,
                from: t(`word${STATUS_CAP[prev.status as OrderStatus]}`),
                to: t(`word${STATUS_CAP[fresh.status as OrderStatus]}`),
              }),
            );
          }
          setNotFound(false);
          setOrder(fresh);
          setLoadFailed(null);
          setSyncIssue(null);
        }
      } else if (result.kind === 'error') {
        if (mode === 'silent') {
          setSyncIssue(result.message);
        } else {
          setLoadFailed({ down: result.down, message: result.message });
        }
      }
      // kind 'signedOut': the provider already cleared the session; the
      // gate card below re-renders on the status change.
      if (mode === 'initial') setLoading(false);
    },
    // t is deliberately absent, exactly like the inbox's fetchOrders (the
    // catalog only changes with a reload): keeping it out stops the loader
    // identity from churning the effects that depend on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status, isDriver, orderId, getAccessToken, logout],
  );

  useEffect(() => {
    void fetchDetail('initial');
  }, [fetchDetail, reloadKey]);

  const requestSync = useCallback(() => {
    if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      // A hidden tab defers (never burns reads on nobody) and flushes on
      // return — the inbox's missedSyncRef discipline, and since session
      // 258 the same DEFER while an action is in flight (the PATCH answer
      // is a server row; racing a silent read against it just churns).
      if (document.hidden || busyOrderId) {
        missedSyncRef.current = true;
        return;
      }
      void fetchDetail('silent');
    }, PUSH_SYNC_DEBOUNCE_MS);
  }, [fetchDetail, busyOrderId]);

  // Feed event (session 226): the driver room carries EVERY job that just
  // moved — this view owns exactly one. Other orderIds are the inbox's
  // business; an event for the viewed job is the wake-up this roadmap item
  // exists for. (Wire truth from session 220: status moves AND both sides
  // of every swap/unassign fan here; the payload is identity+status only —
  // we filter on it but never render from it.)
  const feedEvent = useCallback(
    (payload: FeedEventPayload) => {
      if (payload.orderId !== orderId) return;
      requestSync();
    },
    [orderId, requestSync],
  );
  const feedHandlers = useMemo(
    () => ({ onReady: requestSync, onEvent: feedEvent }),
    [requestSync, feedEvent],
  );

  // Transport ladder (session 226): while the feed is down the 10s poll
  // rung carries the page (wsUp gates it off on healthy push, exactly like
  // the inbox); a deferred missed sync flushes when the tab returns. The
  // island below mounts ONLY with the data view, so the whole ladder is
  // inert on the gate/skeleton/not-found cards.
  const hasOrder = order !== null;
  useEffect(() => {
    if (status !== 'signedIn' || !isDriver || !orderId || !hasOrder) return;
    const interval = window.setInterval(() => {
      if (!wsUp && !document.hidden && !busyOrderId) void fetchDetail('silent');
    }, POLL_INTERVAL_MS);
    const visible = () => {
      if (!document.hidden && missedSyncRef.current) {
        missedSyncRef.current = false;
        requestSync();
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [status, isDriver, orderId, hasOrder, wsUp, busyOrderId, fetchDetail, requestSync]);

  // Session 258 (board idiom, session 220 lines): a sync deferred while an
  // action was in flight flushes the moment the ladder frees up.
  useEffect(() => {
    if (!busyOrderId && missedSyncRef.current && !document.hidden) {
      missedSyncRef.current = false;
      requestSync();
    }
  }, [busyOrderId, requestSync]);

  // Session 258: the footer CTA drives the SAME ladder PATCH the inbox card
  // buttons run. REFETCH-ONLY honesty is preserved: the answer IS the
  // server's row (setStatusForDriver returns the full detail fan-out —
  // items + restaurant loaded — verified live by this spec's own move), so
  // painting it is painting the truth, exactly like the board's setPage.
  async function advance(target: Order, rung: { to: OrderStatus; labelKey: string }) {
    if (busyOrderId) return;
    setBusyOrderId(target.id);
    setActionError(null);
    const result = await authedCall(getAccessToken, logout, (token) =>
      api.setDriverOrderStatus(token, target.id, rung.to),
    );
    if (result.ok) {
      const fresh = result.data;
      setAnnouncement(
        t('announceMoved', {
          code: target.code,
          from: t(`word${STATUS_CAP[target.status as OrderStatus]}`),
          to: t(`word${STATUS_CAP[fresh.status as OrderStatus]}`),
        }),
      );
      setNotFound(false);
      setOrder(fresh);
      setLoadFailed(null);
      setSyncIssue(null);
    } else if (result.kind === 'error') {
      setActionError(
        t('actionFailedPlain', { label: t(rung.labelKey), message: result.message }),
      );
    }
    setBusyOrderId(null);
  }

  // Timer teardown on unmount (inbox idiom).
  useEffect(
    () => () => {
      if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
    },
    [],
  );

  if (status === 'loading') {
    return <div className="mx-auto h-56 max-w-4xl animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  }

  if (status !== 'signedIn') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🛵</p>
        <h1 className="mt-3 text-2xl font-extrabold">{t('driverGateTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{t('driverGateBody')}</p>
        <Link href="/login?next=/driver" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">{t('signIn')}</Link>
      </div>
    );
  }

  if (!isDriver) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🔑</p>
        <h1 className="mt-3 text-2xl font-extrabold">{t('driverAccessTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{t('driverAccessBody')}</p>
        <Link href="/" data-testid="driver-access-cta" className="mt-6 inline-flex min-h-11 items-center rounded-xl border border-stone-300 px-5 text-sm font-semibold text-stone-700 hover:bg-stone-100">{t('backToRestaurants')}</Link>
      </div>
    );
  }

  const back = (
    <Link href="/driver" data-testid="driver-detail-back" className="inline-flex min-h-11 items-center text-sm font-semibold text-stone-600 hover:text-stone-900">
      {t('detailBack')}
    </Link>
  );

  if (loading && !order) {
    return (
      <div className="mx-auto max-w-4xl">
        {back}
        <div data-testid="driver-detail-loading" className="mt-4 space-y-3" aria-busy="true">
          <div className="h-8 w-48 animate-pulse rounded-xl bg-stone-100" />
          <div className="h-32 animate-pulse rounded-2xl bg-stone-100" />
          <div className="h-40 animate-pulse rounded-2xl bg-stone-100" />
        </div>
      </div>
    );
  }

  if (notFound) {
    // The single honest card for BOTH unknown ids and foreign assignments —
    // the API cannot distinguish them on purpose (no-existence oracle).
    // Since session 226 a MID-VIEW unassign lands here too: the feed event
    // triggers a re-read, the re-read answers 404, the card replaces the
    // job (the view never keeps painting a row the courier no longer owns).
    return (
      <div className="mx-auto max-w-lg">
        {back}
        <div data-testid="driver-detail-notfound" className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <p className="text-3xl" aria-hidden>🧭</p>
          <h1 className="mt-3 text-2xl font-extrabold">{t('detailNotFoundTitle')}</h1>
          <p className="mt-2 text-sm text-stone-500">{t('detailNotFoundBody')}</p>
        </div>
      </div>
    );
  }

  if (loadFailed && !order) {
    return (
      <div className="mx-auto max-w-4xl">
        {back}
        {loadFailed.down ? (
          <div className="mt-4"><PortalOffline onRetry={() => setReloadKey((k) => k + 1)} /></div>
        ) : (
          <div className="mt-4"><PortalLoadFailed message={loadFailed.message} onRetry={() => setReloadKey((k) => k + 1)} /></div>
        )}
      </div>
    );
  }

  if (!order) {
    // Signed-out mid-flight: the gate above re-renders on the status flip;
    // this arm only exists so the tree can never claim data it doesn't have.
    return (
      <div className="mx-auto max-w-4xl">
        {back}
        <div data-testid="driver-detail-loading" className="mt-4 h-32 animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />
      </div>
    );
  }

  const orderStatus = order.status as OrderStatus;
  // Session 258: the footer owns exactly the rung the SERVER row admits —
  // no rung (pending/confirmed/terminal) renders NOTHING.
  const next = NEXT_STATUS[orderStatus];
  const restaurant = order.restaurant ?? null;
  // Coordinate pairs for BOTH render paths (Phase 33 #2): the external
  // maps CTAs and the in-app route card read the same real-number gate —
  // the session-160 never-fabricate-geography rule. No restaurant pin = a
  // data gap: no card at all (the TEXT pickup section above is the honest
  // surface, so the receipt's routeMapNoCoords branch is deliberately not
  // mirrored — zero new copy, zero new DOM claims).
  const routePickup =
    restaurant && restaurant.latitude != null && restaurant.longitude != null
      ? { lat: restaurant.latitude, lng: restaurant.longitude }
      : null;
  const routeDropoff =
    order.dropoffLatitude != null && order.dropoffLongitude != null
      ? { lat: order.dropoffLatitude, lng: order.dropoffLongitude }
      : null;
  const pickupMaps = routePickup ? mapsHref(routePickup.lat, routePickup.lng) : null;
  const dropoffMaps = routeDropoff ? mapsHref(routeDropoff.lat, routeDropoff.lng) : null;

  return (
    <div className="mx-auto max-w-4xl">
      <LazyFeedBoundary>
        <WsIsland
          enabled
          driver
          getAccessToken={getAccessToken}
          handlers={feedHandlers}
          onWsUp={setWsUp}
        />
      </LazyFeedBoundary>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {back}
        <time dateTime={order.createdAt} className="text-xs text-stone-500">{t('assignedOrder', { time: formatTime(order.createdAt) })}</time>
      </div>
      {/* Session 226 a11y (inbox idiom, sessions 78/168): a feed-driven
          repaint of the status pill is invisible to assistive tech unless
          announced. Always mounted; announcements land when its text
          CHANGES. */}
      <p
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="driver-detail-live-region"
        aria-label={t('liveRegionLabel')}
      >
        {announcement}
      </p>
      {syncIssue && <p className="mt-3 text-xs font-semibold text-amber-700" role="status">{ps('syncIssueList', { message: syncIssue })}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 data-testid="driver-detail-code" className="text-2xl font-extrabold">{t('detailTitle', { code: order.code })}</h1>
        <span data-testid="driver-detail-status" className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-stone-700">{t(STATUS_KEY[orderStatus])}</span>
      </div>

      <section data-testid="driver-detail-pickup" aria-label={t('pickupLabel')} className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{t('pickupLabel')}</p>
        <p className="mt-1 text-base font-bold text-stone-900">{restaurant?.name ?? t('restaurantLabel')}</p>
        {restaurant?.address && <p className="mt-1 text-sm text-stone-700">{restaurant.address}</p>}
        {pickupMaps && (
          <a href={pickupMaps} target="_blank" rel="noreferrer" data-testid="driver-detail-pickup-maps" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
            {t('detailOpenMaps')}
          </a>
        )}
      </section>

      <section data-testid="driver-detail-dropoff" aria-label={t('dropOff')} className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{t('dropOff')}</p>
        <p className="mt-1 text-base font-bold text-stone-900">{order.customerName}</p>
        <p className="mt-1 text-sm text-stone-700">{order.deliveryAddress}</p>
        <a href={`tel:${order.contactPhone}`} data-testid="driver-detail-call" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
          {order.contactPhone}
        </a>
        {dropoffMaps && (
          <a href={dropoffMaps} target="_blank" rel="noreferrer" data-testid="driver-detail-dropoff-maps" className="mt-2 ml-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">
            {t('detailOpenMaps')}
          </a>
        )}
      </section>

      {/* In-app route card (Phase 32 #2 follow-through → shipped session 231,
          Phase 33 #2): the SAME OrderRouteMapView the receipt body has run
          since session 159 — two pins, bounds-fit, degenerate-box rule
          inside the component. Leaflet rides its LAZY split (the View
          wrapper declares dynamic() at its choke point + LazyFeedBoundary,
          sessions 204/208) so an unfetchable chunk absorbs to nothing while
          the job data keeps painting; the external "Open in Maps" links
          above stay the exit to real navigation. */}
      {routePickup && (
        <section data-testid="driver-detail-route-map" aria-label={ro('routeMapTitle')} className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{ro('routeMapTitle')}</p>
          <div className="mt-3">
            <OrderRouteMapView
              restaurantName={restaurant?.name ?? t('restaurantLabel')}
              latitude={routePickup.lat}
              longitude={routePickup.lng}
              dropoff={routeDropoff}
            />
          </div>
          <p className="mt-3 text-sm text-stone-500">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full align-middle"
              style={{ backgroundColor: '#059669' }}
              aria-hidden
            />{' '}
            {ro('routeMapFrom', { name: restaurant?.name ?? t('restaurantLabel') })}
          </p>
          {routeDropoff && (
            <p className="mt-1 text-sm text-stone-500" data-testid="driver-detail-route-dropoff-legend">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full align-middle"
                style={{ backgroundColor: '#0284c7' }}
                aria-hidden
              />{' '}
              {ro('routeMapTo')}
            </p>
          )}
        </section>
      )}

      {order.note && (
        <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{t('notePrefix', { note: order.note })}</p>
      )}

      <section data-testid="driver-detail-items" aria-label={t('itemsLabel')} className="mt-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{t('itemsLabel')}</p>
        <ul className="mt-3 space-y-2 text-sm">
          {order.items.map((i) => (
            <li key={i.id}>
              <div className="flex justify-between">
                <span>{c('qtyLine', { count: String(i.quantity), name: i.name })}</span>
                <span>{formatPrice(i.unitPriceCents * i.quantity)}</span>
              </div>
              {i.optionSelections && i.optionSelections.length > 0 && (
                <p className="mt-0.5 text-xs text-stone-500">{optionRowLabels(i.optionSelections).join(' · ')}</p>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 border-t border-stone-200 pt-3 text-sm">
          <div className="flex justify-between text-stone-500">
            <span>{c('subtotal')}</span>
            <span>{formatPrice(order.subtotalCents)}</span>
          </div>
          {order.discountCents > 0 && (
            <div className="flex justify-between font-medium text-emerald-600">
              <span>{c('promoLine', { code: order.promoCode ?? '' })}</span>
              <span>-{formatPrice(order.discountCents)}</span>
            </div>
          )}
          <div className="flex justify-between text-stone-500">
            <span>{c('wordDelivery')}</span>
            <span>{formatPrice(order.deliveryFeeCents)}</span>
          </div>
          <div className="flex justify-between text-base font-extrabold">
            <span>{c('total')}</span>
            <span>{formatPrice(order.totalCents)}</span>
          </div>
        </div>
      </section>

      {/* Session 258 (Phase 39 #2, mobile parity): the compact-only sticky
          footer — thumb-zone access to the VIEWED job's ladder rung,
          mirroring the session-256/257 board idiom (matchMedia render
          gate, sticky bottom, safe-area padding, same compiled class set;
          zero new message keys — label + aria + busy text ride the board
          buttons' existing Portal keys). The action-error strip lands
          INSIDE the footer, above the CTA, so a failed tap is visible
          where the finger already is; the top-of-page syncIssue strip
          stays the feed channel's voice — two sources, two places, never
          one node claiming both. Busy discipline mirrors the board button
          (session-168 aria-disabled + aria-busy; one advance() handler,
          one busyOrderId guard, silent re-reads defer until it frees). */}
      {compact && next ? (
        <div
          data-testid="mobile-driver-detail-footer"
          className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-col gap-2 border-t border-stone-200 bg-white/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          {actionError && (
            <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
              {actionError}
            </p>
          )}
          <div className="flex items-center gap-3">
            <p className="min-w-0 truncate text-sm font-extrabold text-stone-900">
              <span aria-hidden>🛵</span> {order.code}
            </p>
            <button
              type="button"
              onClick={() => next && void advance(order, next)}
              // Same session-168 discipline as the board's handles: focus
              // survives Enter while busy; double activation stays blocked
              // by the advance() guard + server-side CAS.
              aria-disabled={busyOrderId !== null || undefined}
              aria-busy={busyOrderId === order.id}
              aria-label={t('actionAria', { label: t(next.labelKey), code: order.code })}
              className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-xl bg-stone-900 px-4 text-sm font-extrabold text-white hover:bg-stone-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
            >
              {busyOrderId === order.id ? t('updatingDots') : t(next.labelKey)}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
