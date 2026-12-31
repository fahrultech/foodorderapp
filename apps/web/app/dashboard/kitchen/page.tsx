'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PortalTabs from '@/components/PortalTabs';
import { PortalLoadFailed, PortalOffline } from '@/components/PortalOffline';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import type { Order, OrderStatus, Restaurant, RestaurantOrdersPage } from '@/lib/api';
import { authedCall } from '@/lib/authed-call';
import { useIsCompactViewport } from '@/lib/use-compact-viewport';
import { POLL_INTERVAL_MS, PUSH_SYNC_DEBOUNCE_MS, pollIsStaleVsAction } from '@/lib/live-sync';
import dynamic from 'next/dynamic';
import LazyFeedBoundary from '@/components/LazyFeedBoundary';
import {
  feedTransport,
  type FeedEventKind,
  type FeedEventPayload,
} from '@/lib/ws-feed';

const ACTIVE_STATUSES = ['confirmed', 'preparing', 'delivering'] as const;
type ActiveStatus = (typeof ACTIVE_STATUSES)[number];

type Lane = {
  status: ActiveStatus;
  titleKey: string;
  hintKey: string;
  action: { to: OrderStatus; labelKey: string };
  accent: string;
};

const LANES: readonly Lane[] = [
  {
    status: 'confirmed',
    titleKey: 'laneQueued',
    hintKey: 'laneQueuedHint',
    action: { to: 'preparing', labelKey: 'actionStartPreparing' },
    accent: 'border-sky-300 bg-sky-50',
  },
  {
    status: 'preparing',
    titleKey: 'lanePreparing',
    hintKey: 'lanePreparingHint',
    action: { to: 'delivering', labelKey: 'actionOutForDelivery' },
    accent: 'border-amber-300 bg-amber-50',
  },
  {
    status: 'delivering',
    titleKey: 'laneOutForDelivery',
    hintKey: 'laneOutHint',
    action: { to: 'completed', labelKey: 'actionCompleteOrder' },
    accent: 'border-emerald-300 bg-emerald-50',
  },
];

const EMPTY_LANES: Record<ActiveStatus, RestaurantOrdersPage | null> = {
  confirmed: null,
  preparing: null,
  delivering: null,
};

function oldestFirst(items: Order[]): Order[] {
  return [...items].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

// Session 168 a11y pass #3: same STATUS_CAP + word* idiom as the dashboard,
// so group labels read "Order CODE, preparing" on every portal surface.
const STATUS_CAP: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  delivering: 'Delivering',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
      new Date(iso),
    );
  } catch {
    return iso;
  }
}

function itemSummary(order: Order): string[] {
  return (order.items ?? []).map((item) => `${item.quantity} × ${item.name}`);
}

// Session 213 (Phase 28 #4): minutes-in-lane badge. The clock is the stamp
// with which the order ENTERED its current lane — confirmedAt/preparingAt/
// deliveringAt are write-once per step (the tracking timeline relies on the
// same contract), so the badge keeps counting across any write that bumps
// `updatedAt` (driver assignment, restock marker, note edit). A lane with no
// stamp (rows pre-dating the stamps) honestly falls back to createdAt, and
// the e2e pins the fallback. The stamps ride the wire as UTC-ISO instants,
// so client-side minute math is timezone-invariant — the wire-time-domain
// trap (session 156) only bites DB fixtures that stamp naive wall strings.
const AGE_SLOW_MIN = 30; // stuck in a lane for a full half hour
const AGE_LATE_MIN = 90; // something is clearly wrong
const AGE_TICK_MS = 30_000; // refresh the floor between refetches

// Session 217 (Phase 29 #4): the new-order cue. A fresh order pushed while
// the board is OPEN gets a transient alert row (lane counts alone are silent
// for it: a created order is `pending` and never occupies a prep lane until
// the owner accepts). The dismiss window rides a data-dismiss-ms attribute so
// the e2e pin follows the constant, never a copy-pasted number.
const CUE_DISMISS_MS = 8_000;

type AgeLevel = 'ok' | 'slow' | 'late';

const AGE_LEVEL_CLASS: Record<AgeLevel, string> = {
  ok: 'bg-stone-100 text-stone-600',
  slow: 'bg-amber-100 text-amber-900',
  late: 'bg-rose-100 text-rose-900',
};

function laneStamp(order: Order, lane: ActiveStatus): string {
  const stamp =
    lane === 'confirmed'
      ? order.confirmedAt
      : lane === 'preparing'
        ? order.preparingAt
        : order.deliveringAt;
  return stamp ?? order.createdAt;
}

function laneAgeMinutes(order: Order, lane: ActiveStatus, nowTick: number): number {
  const ts = Date.parse(laneStamp(order, lane));
  // Future stamps (client/server clock skew) clamp to 0 rather than
  // rendering a negative age.
  return Number.isFinite(ts) ? Math.max(0, Math.floor((nowTick - ts) / 60_000)) : 0;
}

function ageLevel(minutes: number): AgeLevel {
  return minutes >= AGE_LATE_MIN ? 'late' : minutes >= AGE_SLOW_MIN ? 'slow' : 'ok';
}

// Lazy WS feed island (session 204) — see app/dashboard/page.tsx for the
// split contract; the hook lives in components/PortalWsIsland.tsx.
const WsIsland = dynamic(() => import('@/components/PortalWsIsland'));

export default function KitchenDisplayPage() {
  const { status, user, getAccessToken, logout } = useAuth();
  const t = useTranslations('PortalStates');
  const tc = useTranslations('Portal');
  const [restaurants, setRestaurants] = useState<Restaurant[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lanes, setLanes] = useState<Record<ActiveStatus, RestaurantOrdersPage | null>>(EMPTY_LANES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Session 91 states audit: a failed load (list OR board) must not render
  // the three "No orders in this lane" empty cards as if the kitchen were
  // idle — that's the storefront's offline-vs-empty lesson applied here.
  // `down` chooses the offline card vs the plain failure card.
  const [loadFailed, setLoadFailed] = useState<{ down: boolean; message: string } | null>(null);
  const [syncIssue, setSyncIssue] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [live, setLive] = useState(true);
  // Age-badge clock (session 213): synced with every successful board fetch
  // AND advanced on a slow interval so a WS-quiet board still ticks the
  // minute floors forward between refetches.
  const [nowTick, setNowTick] = useState(() => Date.now());
  // New-order cue (session 217): the code currently flashed, plus the
  // deferred-arrival slot mirroring missedSyncRef (a cue pushed while an
  // action is in flight or the tab is hidden lands once the window clears).
  const [cueCode, setCueCode] = useState<string | null>(null);
  // Session 257 (Phase 39 #1, mobile parity): matchMedia-only decision for
  // the compact-only sticky footer (session-83 rule — never a CSS-hidden
  // duplicate; the desktop specs' strict locators must see ONE handle).
  const compact = useIsCompactViewport();
  const cueTimerRef = useRef<number | null>(null);
  const pendingCueRef = useRef<string | null>(null);
  const lastActionAtRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);
  const missedSyncRef = useRef(false);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;
  const lanesRef = useRef<Record<ActiveStatus, RestaurantOrdersPage | null>>(EMPTY_LANES);
  lanesRef.current = lanes;

  const isOwnerish = user?.role === 'owner' || user?.role === 'admin';

  useEffect(() => {
    if (status !== 'signedIn' || !isOwnerish) return;
    let alive = true;
    void (async () => {
      const res = await authedCall(getAccessToken, logout, (token) =>
        api.listMyRestaurants(token),
      );
      if (!alive) return;
      if (res.ok) {
        setRestaurants(res.data);
        setSelectedId((current) =>
          current && res.data.some((restaurant) => restaurant.id === current)
            ? current
            : res.data[0]?.id ?? null,
        );
        setError(null);
        setLoadFailed(null);
      } else if (res.kind === 'error') {
        // restaurants stays NULL — the render must be able to tell a failed
        // load apart from a genuinely restaurant-less owner (the old code
        // zeroed the array AND set the error, so the board fell through to
        // three lying "No orders in this lane" cards).
        setLoadFailed({ down: res.down, message: res.message });
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [status, isOwnerish, reloadKey, getAccessToken, logout]);

  const fetchBoard = useCallback(
    async (mode: 'full' | 'silent') => {
      if (status !== 'signedIn' || !isOwnerish || !selectedId) return;
      const restaurantId = selectedId;
      const startedAt = Date.now();
      if (mode === 'full') {
        setLoading(true);
        setError(null);
      }
      const res = await authedCall(getAccessToken, logout, async (token) => {
        const pages = await Promise.all(
          ACTIVE_STATUSES.map((activeStatus) =>
            api.listRestaurantOrders(token, restaurantId, {
              status: activeStatus,
              page: 1,
              limit: 50,
            }),
          ),
        );
        return Object.fromEntries(
          ACTIVE_STATUSES.map((activeStatus, index) => [
            activeStatus,
            { ...pages[index], items: oldestFirst(pages[index].items) },
          ]),
        ) as Record<ActiveStatus, RestaurantOrdersPage>;
      });
      if (selectedRef.current !== restaurantId) return;
      if (res.ok) {
        if (mode === 'silent' && pollIsStaleVsAction(startedAt, lastActionAtRef.current)) return;
        setNowTick(Date.now());
        setLanes(res.data);
        setLoadFailed(null);
        setSyncIssue(null);
      } else if (res.kind === 'error') {
        if (mode === 'silent') {
          setSyncIssue(res.message);
        } else if (ACTIVE_STATUSES.some((s) => lanesRef.current[s])) {
          // Refresh on a board that already has data keeps showing it.
          setSyncIssue(res.message);
        } else {
          setLoadFailed({ down: res.down, message: res.message });
        }
      }
      if (mode === 'full') setLoading(false);
    },
    [status, isOwnerish, selectedId, getAccessToken, logout],
  );

  useEffect(() => {
    void fetchBoard('full');
  }, [fetchBoard, reloadKey]);

  // Cue machinery (session 217). showCue RE-ARMS the single dismiss timer so
  // back-to-back orders keep one row alive instead of stacking; clearCue is
  // the restaurant-switch/unmount teardown.
  const showCue = useCallback((code: string) => {
    if (cueTimerRef.current != null) window.clearTimeout(cueTimerRef.current);
    setCueCode(code);
    cueTimerRef.current = window.setTimeout(() => {
      cueTimerRef.current = null;
      setCueCode(null);
    }, CUE_DISMISS_MS);
  }, []);
  const clearCue = useCallback(() => {
    pendingCueRef.current = null;
    if (cueTimerRef.current != null) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = null;
    setCueCode(null);
  }, []);
  // The held cue flushes exactly like the missed sync does: once the action
  // settles and the tab is visible again (same busy-order window the silent
  // refetch defers inside — no DOM insert under a tap in flight).
  useEffect(() => {
    if (!busyOrderId && pendingCueRef.current && !document.hidden) {
      const code = pendingCueRef.current;
      pendingCueRef.current = null;
      showCue(code);
    }
  }, [busyOrderId, showCue]);

  const requestSync = useCallback(() => {
    // Trailing debounce: a push that lands while the initial/onReady timer is
    // pending must replace that timer, not disappear behind a stale fetch.
    if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      if (document.hidden || busyOrderId) {
        missedSyncRef.current = true;
        return;
      }
      void fetchBoard('silent');
    }, PUSH_SYNC_DEBOUNCE_MS);
  }, [busyOrderId, fetchBoard]);

  useEffect(() => {
    if (!busyOrderId && missedSyncRef.current && !document.hidden) {
      missedSyncRef.current = false;
      requestSync();
    }
  }, [busyOrderId, requestSync]);

  // Badge clock tick (session 213): unconditionally cheap; only the board
  // renders it. Cleared on unmount like every other timer here.
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), AGE_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(
    () => () => {
      if (syncTimerRef.current != null) window.clearTimeout(syncTimerRef.current);
      if (cueTimerRef.current != null) window.clearTimeout(cueTimerRef.current);
    },
    [],
  );

  // Feed event (session 217): every wake-up still rides the debounced silent
  // refetch; the NEW half is the created-only cue, deferred through the same
  // busy/hidden window the refetch defers in.
  const feedEvent = useCallback(
    (payload: FeedEventPayload, kind: FeedEventKind) => {
      requestSync();
      if (kind !== 'order.created') return;
      if (document.hidden || busyOrderId) {
        pendingCueRef.current = payload.code;
        return;
      }
      showCue(payload.code);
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

  useEffect(() => {
    if (status !== 'signedIn' || !isOwnerish || !selectedId || !live) return;
    const interval = window.setInterval(() => {
      if (!wsUp && !document.hidden && !busyOrderId) void fetchBoard('silent');
    }, POLL_INTERVAL_MS);
    const visible = () => {
      if (!document.hidden) {
        requestSync();
        if (pendingCueRef.current && !busyOrderId) {
          const code = pendingCueRef.current;
          pendingCueRef.current = null;
          showCue(code);
        }
      }
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [status, isOwnerish, selectedId, live, wsUp, busyOrderId, fetchBoard, requestSync, showCue]);

  async function advance(order: Order, lane: Lane) {
    if (!selectedId || busyOrderId) return;
    setBusyOrderId(order.id);
    setError(null);
    const res = await authedCall(getAccessToken, logout, (token) =>
      api.setRestaurantOrderStatus(token, selectedId, order.id, lane.action.to),
    );
    if (res.ok) {
      setNowTick(Date.now());
      setLanes((current) => {
        const next = { ...current };
        for (const activeStatus of ACTIVE_STATUSES) {
          const page = next[activeStatus];
          if (page) {
            const items = page.items.filter((item) => item.id !== order.id);
            const removed = page.items.length - items.length;
            next[activeStatus] = {
              ...page,
              items,
              total: Math.max(0, page.total - removed),
            };
          }
        }
        if (ACTIVE_STATUSES.includes(lane.action.to as ActiveStatus)) {
          const target = lane.action.to as ActiveStatus;
          const page = next[target];
          if (page) {
            next[target] = {
              ...page,
              items: oldestFirst([...page.items, res.data]),
              total: page.total + 1,
            };
          }
        }
        return next;
      });
      lastActionAtRef.current = Date.now();
    } else if (res.kind === 'error') {
      setError(tc('actionFailedPlain', { label: tc(lane.action.labelKey), message: res.message }));
    }
    setBusyOrderId(null);
  }

  const selected = useMemo(
    () => (restaurants ?? []).find((restaurant) => restaurant.id === selectedId) ?? null,
    [restaurants, selectedId],
  );
  const transport = feedTransport({ live, wsUp, sseUp: false });

  // Session 217 cue row, extracted in session 257 so the SAME markup renders
  // in exactly one place: header zone on desktop (extra='mt-4' keeps the old
  // class list in the old slot), thumb zone inside the sticky footer on
  // phones — a cue pushed while the owner is scrolled mid-board used to land
  // above the fold (the session-256 driver lesson, mirrored). Same testids /
  // data-order-code / data-dismiss-ms anchors every pin rides (session-159
  // rule — never the localized copy).
  const renderCue = (extra: string) =>
    cueCode ? (
      <div
        data-testid="kitchen-new-order-cue"
        data-order-code={cueCode}
        data-dismiss-ms={CUE_DISMISS_MS}
        role="status"
        className={`${extra} flex items-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-4 py-2 text-sm font-bold text-sky-800`.trim()}
      >
        <Link
          data-testid="kitchen-cue-open"
          // Session 256 discipline: the padding lives on the LINK
          // (min-h-11) so the whole row's tappable surface meets WCAG 2.5.5
          // at 360px; the row keeps px-4 + a slimmer py-2 around it.
          href={
            selectedId
              ? `/dashboard?status=pending&restaurant=${selectedId}`
              : '/dashboard?status=pending'
          }
          className="flex w-full min-h-11 items-center justify-between gap-2"
        >
          <span className="flex flex-1 items-center gap-2">
            <span aria-hidden>🔔</span>
            {tc('kitchenNewOrderCue', { code: cueCode })}
          </span>
          <span className="font-black text-sky-700">{tc('kitchenCueOpen')}</span>
        </Link>
      </div>
    ) : null;

  // The ONE job the compact footer mirrors: LANES order is queue priority
  // (confirmed first) and every lane list is oldestFirst, so this is the
  // most urgent open ticket — exactly the card heading its lane on phones.
  // A FAILED load hides the lane cards, so the footer carries NO ghost CTA
  // then; only the cue row (which must still announce). Plain derivation,
  // not a hook — it runs after the early returns.
  let job: Order | null = null;
  let jobLane: Lane | null = null;
  if (!loadFailed) {
    for (const lane of LANES) {
      const items = lanes[lane.status]?.items ?? [];
      if (items.length > 0) {
        job = items[0];
        jobLane = lane;
        break;
      }
    }
  }

  // A failed load owns the board area. Retry re-runs the loader that broke:
  // list failed (restaurants null) bumps reloadKey; board failed refetches.
  const allLanesQuiet =
    ACTIVE_STATUSES.every((s) => lanes[s] !== null) &&
    ACTIVE_STATUSES.every((s) => (lanes[s]?.total ?? 0) === 0);
  function retryLoad() {
    if (!restaurants) {
      setLoadFailed(null);
      setReloadKey((key) => key + 1);
    } else {
      void fetchBoard('full');
    }
  }

  if (status === 'loading') {
    return (
      <div className="mx-auto max-w-7xl" aria-busy="true">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-stone-200" aria-hidden />
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-80 animate-pulse rounded-2xl bg-stone-100" aria-hidden />
          ))}
        </div>
      </div>
    );
  }

  if (status !== 'signedIn') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-2xl">👨‍🍳</p>
        <h1 className="mt-2 text-xl font-bold">{tc('kitchenGateTitle')}</h1>
        <p className="mt-1 text-sm text-stone-500">{tc('kitchenGateBody')}</p>
        <Link href="/login?next=/dashboard/kitchen" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
          {tc('signIn')}
        </Link>
      </div>
    );
  }

  if (!isOwnerish) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="text-2xl">🔑</p>
        <h1 className="mt-2 text-xl font-bold">{tc('kitchenTeamTitle')}</h1>
        <p className="mt-1 text-sm text-stone-500">{tc('kitchenTeamBody')}</p>
        <Link href="/orders/my" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
          {tc('viewMyOrders')}
        </Link>
      </div>
    );
  }

  if (restaurants && restaurants.length === 0 && !loadFailed) {
    return (
      <div className="mx-auto max-w-7xl">
        <h1 className="text-2xl font-extrabold">{tc('kitchenTitle')}</h1>
        <PortalTabs />
        <div
          data-testid="kitchen-no-restaurant"
          className="mt-6 rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center"
        >
          <p className="text-2xl">🍽️</p>
          <h2 className="mt-2 text-lg font-bold">{t('noRestaurantTitle')}</h2>
          <p className="mt-1 text-sm text-stone-500">{t('noRestaurantBody')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl">
      <LazyFeedBoundary>
        <WsIsland
          enabled={status === 'signedIn' && !!isOwnerish && !!selectedId && live}
          restaurantId={selectedId}
          getAccessToken={getAccessToken}
          handlers={feedHandlers}
          onWsUp={setWsUp}
        />
      </LazyFeedBoundary>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">{tc('kitchenTitle')}</h1>
          <p className="mt-1 text-sm text-stone-500">
            {tc('kitchenSub', { restaurant: selected?.name ?? tc('fallbackRestaurantName') })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLive((current) => !current)}
            aria-pressed={live}
            data-feed-transport={transport}
            className={`inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-xs font-bold ${live ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'}`}
          >
            {live ? (wsUp ? tc('pillPush') : tc('pillPolling')) : tc('pillPaused')}
          </button>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} data-testid="kitchen-refresh" className="inline-flex min-h-11 items-center rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-100">
            {tc('refresh')}
          </button>
        </div>
      </div>

      <PortalTabs />

      {restaurants && restaurants.length > 0 && (
        <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-stone-700">
          {tc('restaurantLabel')}
          <select
            aria-label={tc('restaurantLabel')}
            value={selectedId ?? ''}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setLanes(EMPTY_LANES);
              setLoadFailed(null);
              setSyncIssue(null);
              // A cue flashed for the previous restaurant must not survive
              // the switch (its event belonged to another room).
              clearCue();
            }}
            className="min-h-11 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
          >
            {restaurants.map((restaurant) => (
              <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>
            ))}
          </select>
        </label>
      )}

      {error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700" role="alert">{error}</p>}
      {/* New-order cue (session 217; actionable deep link since 218; markup
          extracted in session 257). Desktop keeps the header-zone row in the
          old slot; on phones the SAME row rides the sticky footer above the
          CTA. It renders OUTSIDE the loadFailed gate, so a fresh order is
          announced even if a lane refetch blipped. */}
      {!compact && renderCue('mt-4')}
      {syncIssue && <p className="mt-3 text-xs font-semibold text-amber-700" role="status">{t('syncIssueBoard', { message: syncIssue })}</p>}

      {loadFailed ? (
        // A FAILED load owns the board area: the three "No orders in this
        // lane" cards would tell the kitchen the queue is merely empty
        // (session 91 states audit — the storefront learned this in 77).
        loadFailed.down ? (
          <PortalOffline onRetry={retryLoad} />
        ) : (
          <PortalLoadFailed message={loadFailed.message} onRetry={retryLoad} />
        )
      ) : (
        <>
          {allLanesQuiet && (
            <div
              data-testid="kitchen-board-empty"
              role="status"
              className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50 px-6 py-5"
            >
              <p className="text-base font-bold text-emerald-900">
                <span aria-hidden>🧼</span> {t('kitchenAllClearTitle')}
              </p>
              <p className="text-sm text-emerald-800">{t('kitchenAllClearBody')}</p>
            </div>
          )}
          <div data-testid="kitchen-board" className="mt-6 grid min-w-0 gap-4 md:grid-cols-3">
        {LANES.map((lane) => {
          const page = lanes[lane.status];
          const items = page?.items ?? [];
          return (
            <section key={lane.status} data-testid={`kitchen-lane-${lane.status}`} className={`min-w-0 rounded-2xl border-t-4 p-3 ${lane.accent}`} aria-labelledby={`kitchen-${lane.status}`}>
              <div className="flex items-start justify-between gap-2 px-1 pb-3">
                <div>
                  <h2 id={`kitchen-${lane.status}`} className="text-lg font-extrabold">{tc(lane.titleKey)}</h2>
                  <p className="text-xs text-stone-600">{tc(lane.hintKey)}</p>
                </div>
                <span data-testid={`kitchen-count-${lane.status}`} className="rounded-full bg-white px-2.5 py-1 text-sm font-extrabold tabular-nums text-stone-700">{page?.total ?? 0}</span>
              </div>

              {loading && !page ? (
                <div className="space-y-3" aria-busy="true">
                  {[0, 1].map((item) => <div key={item} className="h-40 animate-pulse rounded-xl bg-white/70" aria-hidden />)}
                </div>
              ) : page && items.length === 0 ? (
                // Honest quiet: only a LOADED lane may claim emptiness.
                <div data-testid={`kitchen-lane-empty-${lane.status}`} className="rounded-xl border border-dashed border-stone-300 bg-white/70 px-4 py-10 text-center text-sm font-semibold text-stone-500">{t('kitchenQuietLane')}</div>
              ) : items.length === 0 ? null : (
                <div className="space-y-3">
                  {items.map((order) => {
                    const ageMin = laneAgeMinutes(order, lane.status, nowTick);
                    const ageLevelName = ageLevel(ageMin);
                    return (
                    <article
                      key={order.id}
                      data-testid={`kitchen-card-${order.code}`}
                      role="group"
                      aria-label={tc('groupAria', {
                        code: order.code,
                        status: tc(`word${STATUS_CAP[order.status as OrderStatus]}`),
                      })}
                      className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-extrabold">{order.code}</h3>
                        <div className="flex min-w-0 items-center gap-1.5">
                          {/* Session 213: minutes-in-lane. The number is the
                              urgency signal; the band color rides
                              data-age-level so tests pin the threshold
                              without matching localized copy. */}
                          <span
                            data-testid={`kitchen-age-${order.code}`}
                            data-age-level={ageLevelName}
                            aria-label={tc('laneAgeAria', { minutes: String(ageMin) })}
                            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums ${AGE_LEVEL_CLASS[ageLevelName]}`}
                          >
                            {tc('laneAgeBadge', { minutes: String(ageMin) })}
                          </span>
                          <time dateTime={order.createdAt} className="text-xs font-semibold text-stone-500">{formatTime(order.createdAt)}</time>
                        </div>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-stone-700">{order.customerName}</p>
                      <ul className="mt-3 space-y-1.5 border-y border-stone-100 py-3 text-sm text-stone-800">
                        {itemSummary(order).map((line) => <li key={line}>{line}</li>)}
                      </ul>
                      {order.note && <p className="mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-bold text-amber-950">{tc('notePrefix', { note: order.note })}</p>}
                      <button
                        type="button"
                        onClick={() => void advance(order, lane)}
                        // Session 168: keep the keyboard place on every tap
                        // (see the driver ladder note — same class).
                        aria-disabled={busyOrderId !== null || undefined}
                        aria-busy={busyOrderId === order.id}
                        aria-label={tc('actionAria', { label: tc(lane.action.labelKey), code: order.code })}
                        className="mt-4 min-h-12 w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-extrabold text-white hover:bg-stone-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
                      >
                        {busyOrderId === order.id ? tc('updatingEllipsis') : tc(lane.action.labelKey)}
                      </button>
                    </article>
                    );
                  })}
                </div>
              )}
              {page && page.total > page.items.length && (
                <p className="mt-3 rounded-lg bg-white/80 px-3 py-2 text-xs font-semibold text-amber-800">
                  {tc('kitchenCapped', { total: String(page.total) })}
                </p>
              )}
            </section>
          );
        })}
          </div>
        </>
      )}

      {/* Session 257 (Phase 39 #1, mobile parity): the compact-only sticky
          footer — thumb-zone access to the most urgent open ticket's ladder
          rung, mirroring the session-256 driver idiom (matchMedia render
          gate, sticky bottom, safe-area padding, same compiled class set;
          zero new message keys — the label + aria ride the card's existing
          Portal keys, and the busy discipline mirrors the in-card button so
          one handle never outruns the other). The cue row lands above the
          CTA here when active. Renders NOTHING with no cue and no open job
          — never an empty-state lie. */}
      {compact && (cueCode || job) ? (
        <div
          data-testid="mobile-kitchen-footer"
          className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-col gap-2 border-t border-stone-200 bg-white/90 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur"
        >
          {renderCue('')}
          {job && jobLane ? (
            <div className="flex items-center gap-3">
              <p className="min-w-0 truncate text-sm font-extrabold text-stone-900">
                <span aria-hidden>🍳</span> {job.code}
              </p>
              <button
                type="button"
                onClick={() => job && jobLane && void advance(job, jobLane)}
                // Same session-168 discipline as the card button: focus
                // survives Enter while busy; double activation stays
                // blocked by the advance() guard + server CAS.
                aria-disabled={busyOrderId !== null || undefined}
                aria-busy={busyOrderId === job.id}
                aria-label={tc('actionAria', { label: tc(jobLane.action.labelKey), code: job.code })}
                className="ml-auto inline-flex min-h-11 shrink-0 items-center rounded-xl bg-stone-900 px-4 text-sm font-extrabold text-white hover:bg-stone-700 aria-disabled:cursor-wait aria-disabled:opacity-50"
              >
                {busyOrderId === job.id ? tc('updatingEllipsis') : tc(jobLane.action.labelKey)}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
