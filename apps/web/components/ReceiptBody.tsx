'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { api, formatPrice, optionRowLabels, type Order } from '@/lib/api';
import { saveCachedOrder } from '@/lib/order-cache';
import { useAuth } from '@/lib/auth';
import OrderTimeline from '@/components/OrderTimeline';
import OrderRouteMapView from '@/components/OrderRouteMapView';
import OrderAgainButton from '@/components/OrderAgainButton';
import PaymentPanel from '@/components/PaymentPanel';
import CancelReasonShown from '@/components/CancelReasonShown';
import LazyFeedBoundary from '@/components/LazyFeedBoundary';

/**
 * Phase 24 #5 (session 193): the rating island is LAZY — `ssr` stays at the
 * App Router default (true), so the server still renders it into the SSR
 * HTML (every existing DOM pin rides the same markup) while its code leaves
 * First Load JS. Session 90's doctrine applies: dynamic chunks are requested
 * at first RENDER of the island, and the `{!offline && completed}` JSX gate
 * below is that gate — a non-completed receipt never fetches the rating
 * module, and the offline RESTORE (which gates the island off entirely) can
 * never be network-bound by it. Rejected sibling: CancelReasonShown measured
 * a lazy chunk of only 320 B gz against ~111 B of genuine first-load relief
 * (its old chunk mostly held modules the static receipt parts still need) —
 * and unlike the rating card, the restore DOES render it, client-side,
 * through a dead network. 111 B never buys a ChunkLoadError surface: it
 * stays a static import (the ARCHITECTURE chunk-policy rule names exactly
 * this trust split). OrderAgainButton also stays static for the same reason.
 * Session 207: the lazy rating arm rides LazyFeedBoundary (receipt island
 * parity — an unfetchable chunk unmounts the card, never blanks the route).
 */
const RateOrderCard = dynamic(() => import('@/components/RateOrderCard'));

/**
 * Phase 25 #3 (session 197): the live-feed island joins the lazy set on the
 * same network-trust split — the `{!offline && ...}` gate below is the
 * code-split gate, so the offline restore never fetches it. Unlike the
 * rating card this island renders on EVERY live receipt, but it is pure
 * progressive enhancement (wake-up transports + a polite live region):
 * first-load sheds 14,658 B gz of socket machinery (9829 engine.io/socket.io
 * + 2132 feed wrapper leave the chain), the pill's SSR markup is unchanged,
 * and the fetch rides parallel with hydration. PaymentPanel was AUDITED and
 * REJECTED lazy on measurement: marginal relief only 1,704 B gz (+20 uniform)
 * against every live receipt always paying the fetch — and it carries the
 * route's CORE action (the pay CTA, ?pay=1 handoff): adding a second fetch
 * before the money button hydrates is a UX regression the ratchet must not
 * buy. It stays a static import. Session 207: the live-feed arm rides
 * LazyFeedBoundary — its absorbed reject unmounts pill + live region, the
 * identical shape this very file's offline branch renders.
 */
const OrderLiveFeed = dynamic(() => import('@/components/OrderLiveFeed'));

/**
 * The receipt body (Phase 15 extraction): the entire successfully-fetched
 * order view, moved verbatim out of `app/orders/[id]/page.tsx` so the SAME
 * render serves both the live SSR path and the offline localStorage restore
 * in `CachedReceiptFallback` (ONE source — inlining a second receipt copy
 * would drift the first time either side edits).
 *
 * The server page passes `persist` on a live read: the effect stores the row
 * per id via `lib/order-cache`, which is what makes a later network-drop
 * recoverable at all. The cached branch renders WITHOUT `persist` — a saved
 * copy must not refresh its own savedAt (the banner's honesty clock).
 *
 * Client-component status is deliberate (localStorage + hooks), NOT a behavior
 * change: App Router still server-renders this tree into the SSR HTML, so the
 * receipt DOM every existing spec pins renders exactly as before.
 */

interface Props {
  order: Order;
  /** checkout handoff code hint (page's legacy `?code=` param gate). */
  codeHint?: string;
  /** `?pay=1` nudge from checkout. */
  payHighlight?: boolean;
  /** `?rt=` magic-link capability, forwarded to the payment panel. */
  receiptToken?: string;
  /** Persist this (live-sourced) row into the offline cache. */
  persist?: boolean;
  /**
   * Offline RESTORE render (Phase 15, CachedReceiptFallback): the three
   * live-API islands — PaymentPanel (payment rows), OrderLiveFeed
   * (SSE/WS/poll) and RateOrderCard (review POSTs) — would fire failing
   * requests against a dead API and paint error cards next to the honest
   * "saved copy" banner. That is the session-91 lie ban from the other
   * side: never dress a network drop up as a data failure. The cached
   * view is a STATIC receipt: header, timeline (pure render of stored
   * timestamps), items/totals, contact block, and OrderAgainButton — the
   * one island that genuinely WORKS offline (cart is localStorage).
   */
  offline?: boolean;
}

export default function ReceiptBody({
  order,
  codeHint,
  payHighlight,
  receiptToken,
  persist,
  offline,
}: Props) {
  const t = useTranslations('Order');
  const c = useTranslations('Common');
  // Receipt-claim gate (Phase 24 #1): the claim card speaks only to a NOT
  // yet signed-in viewer of an UNOWNED receipt — registering with the stored
  // proof email adopts it server-side (one unit of work, docs/ARCHITECTURE).
  // Status is deliberately awaited (never 'loading'): SSR ships no card,
  // so the receipt HTML every existing spec pins stays untouched.
  // Phase 25 #1 widens it: a SIGNED-IN viewer whose ACCOUNT email matches
  // the stored proof gets a real claim rung instead (POST /orders/:id/claim)
  // — the same knowledge `?contactEmail=` already grants on the read.
  const { status: authStatus, user, getAccessToken } = useAuth();
  const router = useRouter();
  const [claiming, setClaiming] = useState(false);
  const [claimFailed, setClaimFailed] = useState(false);
  const proofMatchesAccount = Boolean(
    user &&
      order.contactEmail &&
      user.email.trim().toLowerCase() === order.contactEmail.trim().toLowerCase(),
  );
  // Mirrors the server's claim: busy is the IN-HANDLER guard (session 168/184
  // doctrine — the button rides aria-disabled/aria-busy, never native
  // disabled, so mid-flight focus survives), failure answers the canonical
  // 404 arm honestly inside the card, success lets router.refresh() swap the
  // receipt to the owned view (the card retires with the same
  // completion-unmount semantics the addresses delete rung ships).
  async function claimReceipt() {
    if (claiming) return;
    const token = await getAccessToken();
    if (!token) return;
    setClaiming(true);
    setClaimFailed(false);
    try {
      await api.claimOrder(token, order.id);
      router.refresh();
    } catch {
      setClaimFailed(true);
    } finally {
      setClaiming(false);
    }
  }
  const STATUS_LABEL: Record<string, string> = {
    pending: t('pillPending'),
    confirmed: t('pillConfirmed'),
    preparing: t('pillPreparing'),
    delivering: t('pillDelivering'),
    completed: t('pillCompleted'),
    cancelled: t('pillCancelled'),
  };
  // Compact badge for the route card — the timeline's short step labels,
  // no new message keys (session-93 reuse doctrine).
  const STATUS_BADGE: Record<string, string> = {
    pending: t('tlPlaced'),
    confirmed: t('tlConfirmed'),
    preparing: t('tlPreparing'),
    delivering: t('tlOnTheWay'),
    completed: t('tlDelivered'),
    cancelled: t('tlCancelled'),
  };
  // Route map render gate: REAL numbers only (the restaurant entity's
  // nullable pin columns pass through the receipt wire untouched). A null
  // lat/lng is a data gap -> the honest-note empty branch below.
  const routePin =
    typeof order.restaurant?.latitude === 'number' &&
    typeof order.restaurant?.longitude === 'number'
      ? { lat: order.restaurant.latitude, lng: order.restaurant.longitude }
      : null;
  // Drop-off pin (session 160): the order's immutable coordinate snapshot
  // copied from the saved address at create time. Only REAL pairs plot a
  // second pin — guest free-text orders and coordinate-less saved rows keep
  // the single-pin render (the TEXT line stays the source of truth).
  const dropoffPin =
    typeof order.dropoffLatitude === 'number' &&
    typeof order.dropoffLongitude === 'number'
      ? { lat: order.dropoffLatitude, lng: order.dropoffLongitude }
      : null;

  useEffect(() => {
    if (persist) saveCachedOrder(order);
  }, [persist, order]);

  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
        <p className="text-4xl">{order.status === 'cancelled' ? '❌' : '🎉'}</p>
        <h1 className="mt-3 text-2xl font-extrabold">
          {order.status === 'cancelled'
            ? t('cancelledTitle', { code: order.code })
            : t('placedTitle', { code: order.code })}
        </h1>
        <p className="mt-1 text-sm text-stone-500">
          {(codeHint || order.code) && t('reference', { code: order.code })} ·{' '}
          {order.restaurant?.name ?? t('restaurantFallback')}
        </p>
        <p className="mt-4 inline-block rounded-full bg-stone-100 px-4 py-2 text-sm font-semibold">
          {STATUS_LABEL[order.status] ?? order.status}
        </p>
        {/* Cancel reason (session 172): the WHY recorded at cancel time,
            localized with the composer's own pick-list vocabulary. Renders
            NOTHING on a bare cancel — the pill stays the whole story. */}
        <CancelReasonShown
          code={order.cancelReasonCode}
          text={order.cancelReasonText}
          className="mt-3 text-sm text-rose-700"
        />
      </div>

      {/* Phase 5: pay-now affordance + payment receipt on the order page.
          ?pay=1 is set by checkout for signed-in customers (finish-payment
          nudge); ?rt= (Phase 15) lets an emailed guest receipt pay its own
          order with no account — the panel rides the same capability.
          Suppressed on the offline restore: it would only answer with a
          failure card about data it cannot fetch. */}
      {!offline && (
        <PaymentPanel
          orderId={order.id}
          orderStatus={order.status}
          totalCents={order.totalCents}
          highlight={payHighlight}
          receiptToken={receiptToken}
        />
      )}

      {/* Receipt claim (Phase 24 #1): a guest receipt with a stored proof
          email, viewed by a signed-out visitor, gets the save rung —
          registering with that exact email adopts the order into the new
          account's history SERVER-side (auth.service register transaction,
          orders/receipt-claim.ts). Email-less receipts have no rung; an
          already-adopted receipt (userId set) stays silent. The card renders
          ONLY post-hydration for 'guest', so the SSR DOM of every existing
          receipt spec is byte-untouched. */}
      {!offline && authStatus === 'guest' && !order.userId && order.contactEmail && (
        <div
          className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5"
          data-testid="receipt-claim"
        >
          <h2 className="font-bold">{t('claimTitle')}</h2>
          <p className="mt-1 text-sm text-stone-600">
            {t('claimBody', { email: order.contactEmail })}
          </p>
          <Link
            href={`/register?email=${encodeURIComponent(order.contactEmail)}`}
            data-testid="receipt-claim-cta"
            className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {t('claimCta')}
          </Link>
        </div>
      )}

      {/* Signed-in claim (Phase 25 #1): the SAME proof rung as the read,
          turned into a write. Renders ONLY for a hydrated signed-in viewer of
          an UNOWNED receipt whose ACCOUNT email matches the stored proof —
          SSR ships nothing, so every existing receipt DOM pin is byte-safe.
          The sweep is server-side (register-parity: siblings sharing the
          proof ride too, capped); the anchor denial answers the canonical
          404 and this card surfaces it as an inline alert, never a lie. */}
      {!offline &&
        authStatus === 'signedIn' &&
        !order.userId &&
        order.contactEmail &&
        proofMatchesAccount && (
          <div
            className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5"
            data-testid="receipt-claim-signed"
          >
            <h2 className="font-bold">{t('claimSignedTitle')}</h2>
            <p className="mt-1 text-sm text-stone-600">{t('claimSignedBody')}</p>
            <button
              type="button"
              onClick={claimReceipt}
              aria-disabled={claiming || undefined}
              aria-busy={claiming || undefined}
              data-testid="receipt-claim-signed-cta"
              className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
            >
              {t('claimSignedCta')}
            </button>
            {claimFailed && (
              <p role="alert" className="mt-2 text-sm text-red-600" data-testid="receipt-claim-signed-failed">
                {t('claimSignedFailed')}
              </p>
            )}
          </div>
        )}

      <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="font-bold">{t('progressTitle')}</h2>
          {/* Session 207 (Phase 27 #3): the boundary that guards the portal
              islands now covers the receipt's too — the app ships zero
              error.tsx, so an unguarded chunk reject used to blank a receipt
              whose data was ALREADY painted. Absorbed, the island simply
              unmounts: the receipt renders WITHOUT pill/live-region, the
              same shape the offline restore already ships. */}
          {!offline && (
            <LazyFeedBoundary>
              <OrderLiveFeed orderId={order.id} orderStatus={order.status} />
            </LazyFeedBoundary>
          )}
        </div>
        <OrderTimeline order={order} />
        {/* Tracking-page delivery polish (session 119): once the order is
            out for delivery, name the driver and show the honest countdown
            derived from session 113's per-restaurant ETA. The API embeds
            `delivery` ONLY on this read and ONLY while `delivering`, so the
            gate here mirrors the wire contract; router.refresh() from the
            live-feed island above re-runs the server fetch, so a status
            flip to `delivering` surfaces this card without a manual reload.
            Phase 21 UX audit (session 173) — flip-frame verdict: the flip
            arrives as an ATOMIC RSC swap (no client fetch of its own, so no
            in-between frame exists to skeleton), and the transition is
            already mirrored into OrderLiveFeed's polite live region; that
            island's ETA tick now keeps the server-derived minute number
            fresh while the page stays open under a healthy WS. Shapes
            pinned e2e (zz-delivery-states): no-estimate degrade renders
            `deliveryEtaUnknown`, a driver-less delivering order keeps ONE
            honest line (never a fabricated name), `remainingMinutes: 0`
            renders the arriving-soon copy ladder only. */}
        {order.status === 'delivering' && order.delivery && (
          <div
            className="mt-4 rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm"
            data-testid="tracking-delivery"
          >
            {order.delivery.driverFirstName && (
              <p className="font-semibold" data-testid="tracking-delivery-driver">
                {t('deliveryDriver', { name: order.delivery.driverFirstName })}
              </p>
            )}
            <p
              className={`text-stone-500 ${order.delivery.driverFirstName ? 'mt-0.5' : ''}`}
              data-testid="tracking-delivery-eta"
              title={
                order.delivery.etaSource === 'observed'
                  ? t('deliveryEtaObservedTitle', { count: order.delivery.sampleCount })
                  : undefined
              }
            >
              {order.delivery.etaSource === null || order.delivery.remainingMinutes === null
                ? t('deliveryEtaUnknown')
                : order.delivery.remainingMinutes === 0
                  ? t('deliveryEtaSoon')
                  : t('deliveryEtaMinutes', { minutes: String(order.delivery.remainingMinutes) })}
            </p>
          </div>
        )}
      </div>

      {/* Tracking-page delivery context (Phase 19 UX, session 159; real
          drop-off pin added session 160): compact read-only route map. When
          the order snapshots a coordinate pair the map plots BOTH pins and
          fits them; otherwise the kitchen pin + the drop-off TEXT line stay
          the honest render. Offline restore skips the whole card — tiles
          need the network and the cached view is a STATIC receipt (Phase 15
          contract). */}
      {!offline && (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-bold">{t('routeMapTitle')}</h2>
            <span
              className="shrink-0 rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold"
              data-testid="route-map-badge"
            >
              {STATUS_BADGE[order.status] ?? order.status}
            </span>
          </div>
          {routePin ? (
            <div data-testid="route-map">
              <div className="mt-3">
                <OrderRouteMapView
                  restaurantName={order.restaurant?.name ?? t('restaurantFallback')}
                  latitude={routePin.lat}
                  longitude={routePin.lng}
                  dropoff={dropoffPin}
                />
              </div>
              <p className="mt-3 text-sm text-stone-500">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full align-middle"
                  style={{ backgroundColor: '#059669' }}
                  aria-hidden
                />{' '}
                {t('routeMapFrom', {
                  name: order.restaurant?.name ?? t('restaurantFallback'),
                })}
              </p>
              {dropoffPin && (
                <p
                  className="mt-1 text-sm text-stone-500"
                  data-testid="route-map-dropoff-pin"
                >
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full align-middle"
                    style={{ backgroundColor: '#0284c7' }}
                    aria-hidden
                  />{' '}
                  {t('routeMapTo')}
                </p>
              )}
              <p className="mt-1 text-sm text-stone-500" data-testid="route-map-dropoff">
                {/* OWN label text, NOT Order.deliveringTo — the items card
                    below already pins 'Delivering to:' and shared specs walk
                    it with getByText strict locators; a duplicate string on
                    one page breaks them (session 159 first full run). */}
                <strong className="text-stone-700">{t('routeMapDropOff')}</strong>{' '}
                {order.deliveryAddress}
              </p>
            </div>
          ) : (
            <p
              className="mt-1 text-sm text-stone-500"
              data-testid="route-map-empty"
            >
              {t('routeMapNoCoords', {
                name: order.restaurant?.name ?? t('restaurantFallback'),
              })}
            </p>
          )}
        </div>
      )}

      {!offline && order.status === 'completed' && (
        <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="font-bold">{t('rateTitle')}</h2>
          <p className="mt-1 text-sm text-stone-500">
            {t('rateBody', { name: order.restaurant?.name ?? t('rateRestaurantFallback') })}
          </p>
          <LazyFeedBoundary>
            <RateOrderCard orderId={order.id} />
          </LazyFeedBoundary>
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="font-bold">{t('itemsTitle')}</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {order.items.map((i) => (
            <li key={i.id}>
              <div className="flex justify-between">
                <span>{c('qtyLine', { count: String(i.quantity), name: i.name })}</span>
                <span>{formatPrice(i.unitPriceCents * i.quantity)}</span>
              </div>
              {i.optionSelections && i.optionSelections.length > 0 && (
                <p className="mt-0.5 text-xs text-stone-500">
                  {optionRowLabels(i.optionSelections).join(' · ')}
                </p>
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
        <div className="mt-4 border-t border-stone-200 pt-3 text-sm text-stone-500">
          <p>
            <strong className="text-stone-700">{t('deliveringTo')}</strong> {order.deliveryAddress}
          </p>
          <p className="mt-1">
            <strong className="text-stone-700">{t('contactLabel')}</strong> {order.customerName} ·{' '}
            {order.contactPhone}
          </p>
          {order.note && (
            <p className="mt-1">
              <strong className="text-stone-700">{t('noteLabel')}</strong> {order.note}
            </p>
          )}
        </div>
      </div>

      <div className="mt-6 text-center">
        <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-600 hover:underline">
          {t('orderMore')}
        </Link>
      </div>

      {/* "Order again" (session 107, extended to CANCELLED receipts
          session 127): the receipt mirrors the history-card action for
          COMPLETED and CANCELLED orders. Client island — the cart is
          localStorage-backed, so it works for guests too (checkout already
          supports guest carts). Phase 23 #5: the `?rt=` capability that
          unlocked this view rides the plan read too — a magic-link guest on
          an email-less order gets the SERVER rung (drift/clamp reports)
          instead of falling back to the client ladder. */}
      {(order.status === 'completed' || order.status === 'cancelled') && (
        <div className="mt-2 text-center">
          <OrderAgainButton order={order} variant="block" receiptToken={receiptToken} />
        </div>
      )}
    </div>
  );
}
