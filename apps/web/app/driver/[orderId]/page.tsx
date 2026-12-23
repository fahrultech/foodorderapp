'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { api, formatPrice, optionRowLabels, ApiError, type Order, type OrderStatus } from '@/lib/api';
import { authedCall } from '@/lib/authed-call';
import { PortalLoadFailed, PortalOffline } from '@/components/PortalOffline';

/**
 * Per-assignment DETAIL surface (Phase 31 #4, session 225). The roadmap's
 * precondition for the driver cue going actionable: a deep link needs a
 * target. One read, one column of cards — PICKUP (restaurant name/address/
 * pin), DROP-OFF (customer, address, phone, pin) and the frozen ITEM rows
 * with option snapshots + money, mirroring the receipt ladder's data, but
 * reached through the ASSIGNMENT rung: `GET /driver/orders/:id` answers the
 * canonical 404 for unknown ids AND foreign assignments alike, so the
 * not-found card below is deliberately the same shape either way (a courier
 * can never probe which orders exist elsewhere).
 *
 * State discipline mirrors the driver inbox (session 91 audit): skeleton
 * while loading; the offline card only for `down` failures; 404 is its own
 * honest card (not an error banner). No WS here — the read is point-in-time
 * and the inbox stays the live surface.
 */
const STATUS_KEY: Record<OrderStatus, string> = {
  pending: 'statusPending',
  confirmed: 'statusConfirmed',
  preparing: 'driverReadyForPickup',
  delivering: 'statusDelivering',
  completed: 'driverDelivered',
  cancelled: 'statusCancelled',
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

export default function DriverOrderDetailPage() {
  const { status, user, getAccessToken, logout } = useAuth();
  const t = useTranslations('Portal');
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

  useEffect(() => {
    if (status !== 'signedIn' || !isDriver || !orderId) return;
    let alive = true;
    void (async () => {
      setLoading(true);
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
      if (!alive) return;
      if (result.ok) {
        setLoading(false);
        if (result.data.gone) {
          setNotFound(true);
          setOrder(null);
          return;
        }
        setNotFound(false);
        setOrder(result.data.data);
        setLoadFailed(null);
      } else if (result.kind === 'error') {
        setLoading(false);
        setLoadFailed({ down: result.down, message: result.message });
      }
      // kind 'signedOut': the provider already cleared the session; the
      // gate card below re-renders on the status change.
    })();
    return () => {
      alive = false;
    };
  }, [status, isDriver, orderId, getAccessToken, logout, reloadKey]);

  if (status === 'loading') {
    return <div className="mx-auto h-56 max-w-4xl animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  }

  if (status !== 'signedIn') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🛵</p>
        <h1 className="mt-3 text-2xl font-extrabold">{t('driverGateTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{t('driverGateBody')}</p>
        <Link href="/login?next=/driver" className="mt-6 inline-block rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">{t('signIn')}</Link>
      </div>
    );
  }

  if (!isDriver) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🔑</p>
        <h1 className="mt-3 text-2xl font-extrabold">{t('driverAccessTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{t('driverAccessBody')}</p>
        <Link href="/" className="mt-6 inline-block rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100">{t('backToRestaurants')}</Link>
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
  const restaurant = order.restaurant ?? null;
  const pickupMaps =
    restaurant && restaurant.latitude != null && restaurant.longitude != null
      ? mapsHref(restaurant.latitude, restaurant.longitude)
      : null;
  const dropoffMaps =
    order.dropoffLatitude != null && order.dropoffLongitude != null
      ? mapsHref(order.dropoffLatitude, order.dropoffLongitude)
      : null;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {back}
        <time dateTime={order.createdAt} className="text-xs text-stone-500">{t('assignedOrder', { time: formatTime(order.createdAt) })}</time>
      </div>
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
    </div>
  );
}
