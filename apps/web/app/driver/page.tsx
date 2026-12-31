'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { api, formatPrice, type DriverOrdersPage, type DriverSummary, type Order, type OrderStatus } from '@/lib/api';
import { authedCall } from '@/lib/authed-call';
import { POLL_INTERVAL_MS, PUSH_SYNC_DEBOUNCE_MS, pollIsStaleVsAction } from '@/lib/live-sync';
import { useIsCompactViewport } from '@/lib/use-compact-viewport';
import dynamic from 'next/dynamic';
import LazyFeedBoundary from '@/components/LazyFeedBoundary';
import { feedTransport, type FeedEventPayload } from '@/lib/ws-feed';
import { PortalLoadFailed, PortalOffline } from '@/components/PortalOffline';

// Session 220 (Phase 30 #3): the new-assignment cue — the driver-surface
// mirror of session 217's kitchen cue. Same SHAPE, per-surface value allowed.
// Wire truth (honest answer to the roadmap question): on the DRIVER room
// neither the event KIND nor a driverIds payload can split an assignment-wake
// from other updates. `order.created` NEVER routes to a driver room (a fresh
// order has no driver), and `changeDriver` fans one IDENTICAL order.updated
// to BOTH the previous and the next driver's rooms — carrying driverIds in
// the payload would not tell me which side of the swap I am. What DOES
// separate the cases is the client's own inbox snapshot: the driver room
// only receives events for orders whose assignment or status just moved, so
// an event for an order NOT in my loaded list is exactly "work arrived".
// (Edge, accepted honestly: with >50 open assignments an older order can
// slide off page 1 and its status update would false-cue once — demo-scale
// impossible, and the trigger-only payload doctrine stays intact.)
// The cue stays PUSH-ONLY by construction — it fires only inside onEvent,
// never on the poll diff — mirroring the session-219 kitchen contract.
const CUE_DISMISS_MS = 8_000;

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

// Session 168 a11y pass #3: the announcement idiom mirrors the owner inbox
// (dashboard STATUS_CAP + word* keys), so the driver ladder speaks the same
// "{code} moved from {from} to {to}." sentences with ZERO new catalog keys.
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

// Lazy WS feed island (session 204) — see app/dashboard/page.tsx for the
// split contract; the hook lives in components/PortalWsIsland.tsx.
const WsIsland = dynamic(() => import('@/components/PortalWsIsland'));

export default function DriverPage() {
  const { status, user, getAccessToken, logout } = useAuth();
  const t = useTranslations('PortalStates');
  const tc = useTranslations('Portal');
  const isDriver = user?.role === 'driver';
  const [page, setPage] = useState<DriverOrdersPage | null>(null);
  // Phase 18: today's economics strip. Auxiliary by design — a failed
  // summary NEVER blanks or gates the list (the loadFailed contract below
  // belongs to the inbox alone).
  const [summary, setSummary] = useState<DriverSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Session 91 states audit: a FAILED inbox load must never render the
  // "No deliveries assigned" empty card over missing data. `loadFailed`
  // owns the whole list area until a load succeeds; `down` picks the
  // offline card (API unreachable / 5xx) vs the plain failure card.
  const [loadFailed, setLoadFailed] = useState<{ down: boolean; message: string } | null>(null);
  const [syncIssue, setSyncIssue] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  // Phase 6 a11y (session 78) extended by session 168: the polite region the
  // inbox ships with, mirrored here — a silent repaint of the status pill
  // after a push event or a ladder action is invisible to assistive tech.
  const [announcement, setAnnouncement] = useState('');
  // New-assignment cue (session 220): the code currently flashed, plus the
  // deferred-arrival slot mirroring missedSyncRef (a cue pushed while an
  // action is in flight or the tab is hidden queues, never inserts under a
  // tap) — the exact kitchen machinery from session 217.
  const [cue, setCue] = useState<{ code: string; id: string } | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  const pendingCueRef = useRef<{ code: string; id: string } | null>(null);
  const lastActionAtRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);
  const missedSyncRef = useRef(false);
  const pageRef = useRef<DriverOrdersPage | null>(null);
  pageRef.current = page;

  const fetchOrders = useCallback(
    async (mode: 'full' | 'silent') => {
      if (status !== 'signedIn' || !isDriver) return;
      const startedAt = Date.now();
      if (mode === 'full') {
        setLoading(true);
        setError(null);
      }
      const result = await authedCall(getAccessToken, logout, (token) =>
        api.listDriverOrders(token, { page: 1, limit: 50 }),
      );
      if (result.ok) {
        if (mode === 'silent' && pollIsStaleVsAction(startedAt, lastActionAtRef.current)) return;
        // Snapshot diff over the feed (session 78's dashboard idiom, applied
        // to the driver ladder): external status moves that repaint this
        // list must land in the polite region, not just on screen. Only a
        // PREVIOUS snapshot qualifies — the first load never announces.
        const prev = pageRef.current;
        if (prev && prev.items.length > 0) {
          const before = new Map(prev.items.map((o) => [o.id, o.status] as const));
          const notes: string[] = [];
          for (const o of result.data.items) {
            const old = before.get(o.id);
            if (old !== undefined && old !== o.status) {
              notes.push(
                tc('announceMoved', {
                  code: o.code,
                  from: tc(`word${STATUS_CAP[old as OrderStatus]}`),
                  to: tc(`word${STATUS_CAP[o.status as OrderStatus]}`),
                }),
              );
            }
          }
          if (notes.length) setAnnouncement(notes.join(' '));
        }
        setPage(result.data);
        setLoadFailed(null);
        setSyncIssue(null);
      } else if (result.kind === 'error') {
        if (mode === 'silent') {
          setSyncIssue(result.message);
        } else if (pageRef.current) {
          // A manual Refresh that fails still has yesterday's list on
          // screen — keep showing it with the amber strip, don't blank.
          setSyncIssue(result.message);
        } else {
          setLoadFailed({ down: result.down, message: result.message });
        }
      }
      if (mode === 'full') setLoading(false);
    },
    [status, isDriver, getAccessToken, logout],
  );

  const fetchSummary = useCallback(async () => {
    if (status !== 'signedIn' || !isDriver) return;
    const result = await authedCall(getAccessToken, logout, (token) =>
      api.driverSummary(token),
    );
    if (result.ok) {
      setSummary(result.data);
      setSummaryError(null);
    } else if (result.kind === 'error') {
      setSummaryError(result.message);
    }
  }, [status, isDriver, getAccessToken, logout]);

  useEffect(() => {
    void fetchOrders('full');
  }, [fetchOrders]);

  useEffect(() => {
    void fetchSummary();
  }, [fetchSummary]);

  const requestSync = useCallback(() => {
    if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      if (document.hidden || busyOrderId) {
        missedSyncRef.current = true;
        return;
      }
      void fetchOrders('silent');
    }, PUSH_SYNC_DEBOUNCE_MS);
  }, [busyOrderId, fetchOrders]);

  // Cue machinery (session 220), mirroring the kitchen page: showCue RE-ARMS
  // the single dismiss timer so back-to-back assignments keep one row alive
  // instead of stacking; the timer teardown rides the unmount effect below
  // (no room switch exists on this surface — the driver's kitchen-counterpart
  // clearCue has no call site here).
  const showCue = useCallback((next: { code: string; id: string }) => {
    if (cueTimerRef.current != null) window.clearTimeout(cueTimerRef.current);
    setCue(next);
    cueTimerRef.current = window.setTimeout(() => {
      cueTimerRef.current = null;
      setCue(null);
    }, CUE_DISMISS_MS);
  }, []);
  // A held cue flushes exactly like the missed sync does: once the action
  // settles and the tab is visible again (no DOM insert under a tap in
  // flight — session-168 class).
  useEffect(() => {
    if (!busyOrderId && pendingCueRef.current && !document.hidden) {
      const held = pendingCueRef.current;
      pendingCueRef.current = null;
      showCue(held);
    }
  }, [busyOrderId, showCue]);

  useEffect(() => {
    if (!busyOrderId && missedSyncRef.current && !document.hidden) {
      missedSyncRef.current = false;
      requestSync();
    }
  }, [busyOrderId, requestSync]);

  useEffect(
    () => () => {
      if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
      if (cueTimerRef.current != null) window.clearTimeout(cueTimerRef.current);
    },
    [],
  );

  // Feed event (session 220): every wake-up still rides the debounced silent
  // refetch; the NEW half is the first-appearance cue — the event's order,
  // absent from the loaded inbox snapshot, IS the assignment wake (kind and
  // payload cannot split it; see the CUE_DISMISS_MS rationale above).
  const feedEvent = useCallback(
    (payload: FeedEventPayload) => {
      requestSync();
      const snap = pageRef.current;
      if (!snap) return; // inbox not loaded yet: the first paint shows it — no cue
      if (snap.items.some((item) => item.id === payload.orderId)) return; // known order: a repaint, not new work
      if (document.hidden || busyOrderId) {
        // Session 225: the queued arrival carries the id too — the cue row
        // is actionable now (deep link to the detail surface), and a flush
        // after an unassign race could otherwise link to a null target.
        pendingCueRef.current = { code: payload.code, id: payload.orderId };
        return;
      }
      showCue({ code: payload.code, id: payload.orderId });
    },
    [requestSync, busyOrderId, showCue],
  );
  const feedHandlers = useMemo(
    () => ({ onReady: requestSync, onEvent: feedEvent }),
    [requestSync, feedEvent],
  );
  // Session 204: the WS feed hook rides a lazy island (WsIsland in the JSX
  // below); this page only keeps the relayed wsUp for the polling gate.
  const [wsUp, setWsUp] = useState(false);
  // Session 256 (Phase 38 #5, mobile parity): matchMedia-only decision for
  // the compact-only sticky footer (session-83 rule — never a CSS-hidden
  // duplicate; the desktop specs' strict locators must see ONE handle).
  const compact = useIsCompactViewport();

  useEffect(() => {
    if (status !== 'signedIn' || !isDriver || !live) return;
    const interval = window.setInterval(() => {
      if (!wsUp && !document.hidden && !busyOrderId) void fetchOrders('silent');
    }, POLL_INTERVAL_MS);
    const visible = () => {
      if (!document.hidden) {
        requestSync();
        if (pendingCueRef.current && !busyOrderId) {
          const held = pendingCueRef.current;
          pendingCueRef.current = null;
          showCue(held);
        }
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [status, isDriver, live, wsUp, busyOrderId, fetchOrders, requestSync, showCue]);

  async function advance(order: Order, next: { to: OrderStatus; labelKey: string }) {
    if (busyOrderId) return;
    setBusyOrderId(order.id);
    setError(null);
    const result = await authedCall(getAccessToken, logout, (token) =>
      api.setDriverOrderStatus(token, order.id, next.to),
    );
    if (result.ok) {
      setPage((current) =>
        current
          ? {
              ...current,
              items: current.items.map((item) => (item.id === order.id ? result.data : item)),
            }
          : current,
      );
      setAnnouncement(
        tc('announceMoved', {
          code: order.code,
          from: tc(`word${STATUS_CAP[order.status as OrderStatus]}`),
          to: tc(`word${STATUS_CAP[next.to as OrderStatus]}`),
        }),
      );
      lastActionAtRef.current = Date.now();
      void fetchSummary();
    } else if (result.kind === 'error') {
      setError(tc('actionFailedPlain', { label: tc(next.labelKey), message: result.message }));
    }
    setBusyOrderId(null);
  }

  if (status === 'loading') {
    return <div className="mx-auto h-56 max-w-4xl animate-pulse rounded-2xl bg-stone-100" aria-busy="true" />;
  }

  if (status !== 'signedIn') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🛵</p>
        <h1 className="mt-3 text-2xl font-extrabold">{tc('driverGateTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{tc('driverGateBody')}</p>
        <Link href="/login?next=/driver" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">{tc('signIn')}</Link>
      </div>
    );
  }

  if (!isDriver) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-3xl" aria-hidden>🔑</p>
        <h1 className="mt-3 text-2xl font-extrabold">{tc('driverAccessTitle')}</h1>
        <p className="mt-2 text-sm text-stone-500">{tc('driverAccessBody')}</p>
        <Link href="/" className="mt-6 inline-block rounded-xl border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-100">{tc('backToRestaurants')}</Link>
      </div>
    );
  }

  const transport = feedTransport({ live, wsUp, sseUp: false });
  const orders = page?.items ?? [];
  // Session 256: the ONE actionable job the compact footer mirrors — the
  // first card that still has a ladder rung (list order is createdAt DESC,
  // so this is the freshest open job, exactly what the top card shows).
  const job = orders.find((order) => NEXT_STATUS[order.status as OrderStatus]);
  const jobNext = job ? NEXT_STATUS[job.status as OrderStatus] : undefined;
  // Session 220 cue row, extracted so the SAME markup renders in exactly
  // one place: header zone on desktop (extra='mt-4' keeps the old class
  // list byte-identical), thumb zone above the sticky footer on phones.
  // Same testids / data-order-code / data-dismiss-ms anchors every pin
  // rides (session-159 rule — never the localized copy).
  const renderCue = (extra: string) =>
    cue ? (
      <div
        data-testid="driver-new-job-cue"
        data-order-code={cue.code}
        data-dismiss-ms={CUE_DISMISS_MS}
        role="status"
        className={`${extra} flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-sm font-bold text-sky-800`.trim()}
      >
        <Link
          data-testid="driver-cue-open"
          href={`/driver/${cue.id}`}
          // Session 256: the padding lives on the LINK (min-h-11) so the
          // whole row's tappable surface meets WCAG 2.5.5 at 360px; the
          // row keeps px-4 + a slimmer py-2 around it.
          className="flex w-full min-h-11 items-center justify-between gap-2"
        >
          <span className="flex flex-1 items-center gap-2">
            <span aria-hidden>🛵</span>
            {t('driverCueAssigned', { code: cue.code })}
          </span>
          <span className="font-black text-sky-700">{t('driverCueOpen')}</span>
        </Link>
      </div>
    ) : null;

  return (
    <div className="mx-auto max-w-4xl">
      <LazyFeedBoundary>
        <WsIsland
          enabled={status === 'signedIn' && !!isDriver && live}
          driver
          getAccessToken={getAccessToken}
          handlers={feedHandlers}
          onWsUp={setWsUp}
        />
      </LazyFeedBoundary>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{tc('driverTitle')}</h1>
          <p className="mt-1 text-sm text-stone-500">{tc('driverSub')}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setLive((current) => !current)}
            aria-pressed={live}
            data-feed-transport={transport}
            className={`inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-xs font-bold ${live ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'}`}
          >
            {live ? (wsUp ? tc('pillPush') : tc('pillPolling')) : tc('pillPaused')}
          </button>
          <button type="button" onClick={() => { void fetchOrders('full'); void fetchSummary(); }} data-testid="driver-refresh" className="inline-flex min-h-11 items-center rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100">{tc('refresh')}</button>
        </div>
      </div>

      {/* Session 168 a11y: polite region mirroring every status move (own
          Enter-activated ladder action or a feed-driven repaint). Always
          mounted; announcements land when its text CHANGES (session 78). */}
      <p
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="driver-live-region"
        aria-label={tc('liveRegionLabel')}
      >
        {announcement}
      </p>

      {summary ? (
        <section data-testid="driver-summary" className="mt-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm" aria-label={tc('driverSummaryLabel')}>
          <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{tc('driverSummaryLabel')}</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <div>
              <p className="text-xs font-semibold text-stone-500">{tc('driverSummaryJobs')}</p>
              <p data-testid="driver-summary-jobs" className="mt-0.5 text-2xl font-extrabold text-stone-900">{summary.deliveredJobs}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-stone-500">{tc('driverSummaryRevenue')}</p>
              <p data-testid="driver-summary-revenue" className="mt-0.5 text-2xl font-extrabold text-stone-900">{formatPrice(summary.revenueCents)}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-stone-500">{tc('driverSummaryLead')}</p>
              <p data-testid="driver-summary-lead" className="mt-0.5 text-2xl font-extrabold text-stone-900">
                {summary.avgLeadSec === null
                  ? tc('driverSummaryLeadNa')
                  : tc('driverSummaryLeadValue', { minutes: Math.round(summary.avgLeadSec / 60) })}
              </p>
            </div>
          </div>
        </section>
      ) : summaryError ? (
        <p data-testid="driver-summary-error" className="mt-3 text-xs font-semibold text-amber-700" role="status">{tc('driverSummaryFailed', { message: summaryError })}</p>
      ) : null}

      {error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700" role="alert">{error}</p>}
      {/* New-assignment cue (session 220; markup extracted in session 256).
          Desktop keeps the header-zone row verbatim; on phones the SAME row
          rides the sticky footer above (thumb zone — a cue pushed while the
          courier is mid-list must be reachable one-handed). */}
      {!compact && renderCue('mt-4')}
      {syncIssue && <p className="mt-3 text-xs font-semibold text-amber-700" role="status">{t('syncIssueList', { message: syncIssue })}</p>}

      {loading && !page ? (
        <div data-testid="driver-loading" className="mt-6 space-y-3" aria-busy="true">
          {[0, 1].map((item) => <div key={item} className="h-48 animate-pulse rounded-2xl bg-stone-100" aria-hidden />)}
        </div>
      ) : loadFailed && !page ? (
        // A failed FIRST load is not an empty inbox — the empty card below
        // would claim the driver simply has nothing to do (session 91).
        loadFailed.down ? (
          <PortalOffline onRetry={() => void fetchOrders('full')} />
        ) : (
          <PortalLoadFailed message={loadFailed.message} onRetry={() => void fetchOrders('full')} />
        )
      ) : orders.length === 0 ? (
        <div data-testid="driver-empty" className="mt-6 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
          <p className="text-3xl" aria-hidden>📭</p>
          <h2 className="mt-3 text-lg font-bold">{t('driverEmptyTitle')}</h2>
          <p className="mt-1 text-sm text-stone-500">{t('driverEmptyBody')}</p>
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((order) => {
            const orderStatus = order.status as OrderStatus;
            const next = NEXT_STATUS[orderStatus];
            return (
              <article
                key={order.id}
                data-testid={`driver-order-${order.code}`}
                role="group"
                aria-label={tc('groupAria', {
                  code: order.code,
                  status: tc(`word${STATUS_CAP[orderStatus]}`),
                })}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    {/* Session 225: the code heads a deep link to the detail
                        surface (pickup + drop-off + items + contact). A link,
                        not a button — the card's action ladder stays the only
                        button set, so the a11y pins (button count/names) ride
                        untouched. */}
                    <h2 className="text-lg font-extrabold">
                      <Link href={`/driver/${order.id}`} data-testid={`driver-order-open-${order.code}`} className="inline-flex min-h-11 items-center hover:text-brand-700">
                        {order.code}
                      </Link>
                    </h2>
                    <p className="mt-1 text-sm font-semibold text-stone-700">{order.restaurant?.name ?? tc('restaurantLabel')}</p>
                  </div>
                  <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-stone-700">{tc(STATUS_KEY[orderStatus])}</span>
                </div>
                <time dateTime={order.createdAt} className="mt-2 block text-xs text-stone-500">{tc('assignedOrder', { time: formatTime(order.createdAt) })}</time>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-stone-50 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{tc('dropOff')}</p>
                    <p className="mt-1 text-sm font-semibold text-stone-800">{order.customerName}</p>
                    <p className="mt-1 text-sm text-stone-700">{order.deliveryAddress}</p>
                    <p className="mt-1 text-sm text-stone-600">{order.contactPhone}</p>
                  </div>
                  <div className="rounded-xl bg-stone-50 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-stone-500">{tc('itemsLabel')}</p>
                    <ul className="mt-1 space-y-1 text-sm text-stone-700">
                      {order.items.map((item) => <li key={item.id}>{item.quantity} × {item.name}</li>)}
                    </ul>
                  </div>
                </div>
                {order.note && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{tc('notePrefix', { note: order.note })}</p>}
                {next && (
                  <button
                    type="button"
                    onClick={() => void advance(order, next)}
                    // Session 168: aria-disabled, NOT disabled. A `disabled`
                    // attr on the FOCUSED button drops focus to <body> the
                    // moment Enter fires — the keyboard courier loses their
                    // place on every rung. Double activation stays blocked by
                    // the advance() busyOrderId guard + the server-side CAS.
                    aria-disabled={busyOrderId !== null || undefined}
                    aria-busy={busyOrderId === order.id}
                    aria-label={tc('actionAria', { label: tc(next.labelKey), code: order.code })}
                    className="mt-4 min-h-12 w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-extrabold text-white hover:bg-stone-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
                  >
                    {busyOrderId === order.id ? tc('updatingDots') : tc(next.labelKey)}
                  </button>
                )}
              </article>
            );
          })}
          {page && page.total > page.items.length && (
            <p className="text-center text-xs font-semibold text-amber-700">{tc('driverCapped', { total: String(page.total) })}</p>
          )}
        </div>
      )}

      {/* Session 256 (Phase 38 #5, mobile parity): the compact-only sticky
          footer — thumb-zone access to the FIRST actionable job's ladder
          rung, mirroring the cart bar's session-83 idiom (matchMedia render
          gate, sticky bottom, safe-area padding, same compiled class set;
          zero new message keys — the label + aria ride the card's existing
          Portal keys, and the busy discipline mirrors the in-card button so
          one handle never outruns the other). The cue row lands above the
          CTA here when active. Renders NOTHING with no cue and no open
          job — never an empty-state lie. */}
      {compact && (cue || (job && jobNext)) ? (
        <div
          data-testid="mobile-driver-footer"
          className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-col gap-2 border-t border-stone-200 bg-white/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          {renderCue('')}
          {job && jobNext ? (
            <div className="flex items-center gap-3">
              <p className="min-w-0 truncate text-sm font-extrabold text-stone-900">
                <span aria-hidden>🛵</span> {job.code}
              </p>
              <button
                type="button"
                onClick={() => void advance(job, jobNext)}
                // Same session-168 discipline as the card button: focus
                // survives Enter while busy; double activation stays
                // blocked by the advance() guard + server CAS.
                aria-disabled={busyOrderId !== null || undefined}
                aria-busy={busyOrderId === job.id}
                aria-label={tc('actionAria', { label: tc(jobNext.labelKey), code: job.code })}
                className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-xl bg-stone-900 px-4 text-sm font-extrabold text-white hover:bg-stone-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
              >
                {busyOrderId === job.id ? tc('updatingDots') : tc(jobNext.labelKey)}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
