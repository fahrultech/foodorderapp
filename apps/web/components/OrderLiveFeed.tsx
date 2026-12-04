'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useTranslations } from 'next-intl';
import { POLL_INTERVAL_MS, PUSH_SYNC_DEBOUNCE_MS, ETA_REFRESH_INTERVAL_MS } from '@/lib/live-sync';
import { useOrderFeed } from '@/lib/use-order-feed';
import { isTerminalOrderStatus, type FeedEventPayload } from '@/lib/ws-feed';

/**
 * Live-updates island for the customer order tracking page (roadmap Phase 5,
 * "dashboard/order-tracking consume the WS feed"). The page itself stays a
 * server component — this client island only supplies the PUSH transport and
 * the indicator.
 *
 * How it keeps the page fresh, in the same transport ladder as the dashboard
 * (but customer-scoped, so SSE has no equivalent here — polling is the
 * fallback):
 *
 *  1. WS `u:<self>` room (useOrderFeed, `me` mode — the room id comes from the
 *     VERIFIED token, so a customer can only ever be woken by their own
 *     orders). An event whose orderId matches this page schedules a
 *     debounced router.refresh(): the server component re-runs its own GET,
 *     so the feed stays trigger-only and never carries truth.
 *  2. Fallback: while the feed is down, a 10s interval refresh (skipped for
 *     hidden tabs — the next visible moment catches up on the next tick).
 *  3. Guests and terminal orders (completed/cancelled can never change
 *     again): no transport, just the manual-reload hint — pre-existing UX.
 *
 * SSR-safety: the auth provider hydrates as 'loading' and no live state
 * exists until effects run, so the first client render emits exactly what the
 * server did. Terminal-ness is driven by the SERVER-RENDERED status prop, so
 * the island disappearing after the final transition is consistent on both
 * sides of hydration too.
 */
export default function OrderLiveFeed({
  orderId,
  orderStatus,
}: {
  orderId: string;
  orderStatus: string;
}) {
  const { status: authStatus, getAccessToken } = useAuth();
  const t = useTranslations('Order');
  const router = useRouter();
  // Coalescing timer: a burst of events (fast status moves) costs ONE refresh.
  const refreshTimerRef = useRef<number | null>(null);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current != null) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      router.refresh();
    }, PUSH_SYNC_DEBOUNCE_MS);
  }, [router]);

  const terminal = isTerminalOrderStatus(orderStatus);
  const enabled = authStatus === 'signedIn' && !terminal;

  const onEvent = useCallback(
    (p: FeedEventPayload) => {
      if (p.orderId === orderId) scheduleRefresh();
    },
    [orderId, scheduleRefresh],
  );
  const handlers = useMemo(
    () => ({ onReady: scheduleRefresh, onEvent }),
    [scheduleRefresh, onEvent],
  );

  const { wsUp } = useOrderFeed({ enabled, me: true, getAccessToken, handlers });

  // Phase 6 a11y — aria-live on ORDER STATUS. The transports above trigger
  // router.refresh(), the server re-renders with the new `orderStatus` and
  // the visual badge changes — silently for assistive tech. The transition
  // is mirrored into an always-mounted polite region (kept mounted even on
  // terminal statuses so the FINAL transition is announced too).
  const [announcement, setAnnouncement] = useState('');
  const prevStatusRef = useRef(orderStatus);
  useEffect(() => {
    if (prevStatusRef.current === orderStatus) return;
    const from = prevStatusRef.current;
    prevStatusRef.current = orderStatus;
    setAnnouncement(t('announce', { from, to: orderStatus }));
  }, [orderStatus, t]);

  // Fallback transport: with the feed down, a signed-in customer still gets
  // 10s freshness via plain refreshes. Hidden tabs skip ticks; a push
  // transport that comes back up retires the interval immediately.
  useEffect(() => {
    if (!enabled || wsUp) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      router.refresh();
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
      if (refreshTimerRef.current != null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [enabled, wsUp, router]);

  // Phase 21 UX audit (session 173) — countdown FRESHNESS under the push
  // transport. The delivery embed's `remainingMinutes` is server-derived and
  // true only at READ time; while the WS is up, a `delivering` order emits no
  // events until it COMPLETES, so the flip above is the LAST time the page
  // revalidates — the minute number would silently age upward forever (the
  // promise inflates with every real minute). A slow tick revalidates a
  // signed-in, VISIBLE, delivering page regardless of transport (60s = the
  // value's one-minute granularity; the server recomputes per fetch). Guests
  // keep the point-in-time snapshot + reloadHint (pre-existing contract), and
  // non-delivering statuses never spend a request on an absent card. The
  // `data-eta-tick-sec` attribute makes the ARM observable — the e2e pins it
  // armed iff signed-in + delivering and absent on every other shape.
  const etaTicking = enabled && orderStatus === 'delivering';
  useEffect(() => {
    if (!etaTicking) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      router.refresh();
    }, ETA_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [etaTicking, router]);

  if (terminal) {
    // No transport UI once the order is final, but the polite region STAYS
    // mounted so the last transition (final one to completed) was announced.
    return (
      <span
        aria-live="polite"
        role="status"
        className="sr-only"
        data-testid="order-status-live"
      >
        {announcement}
      </span>
    );
  }

  const live = authStatus === 'signedIn';
  const transport = live ? (wsUp ? 'ws' : 'poll') : 'none';

  return (
    <>
      <span
        aria-live="polite"
        role="status"
        className="sr-only"
        data-testid="order-status-live"
      >
        {announcement}
      </span>
      <span
        role="status"
        data-feed-transport={transport}
        data-eta-tick-sec={etaTicking ? ETA_REFRESH_INTERVAL_MS / 1000 : undefined}
        className="flex items-center gap-1.5 text-xs font-semibold text-stone-400"
      >
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full ${
            live ? (wsUp ? 'animate-pulse bg-emerald-500' : 'bg-amber-400') : 'bg-stone-300'
          }`}
        />
        {!live
          ? t('reloadHint')
          : wsUp
            ? t('liveWs')
            : t('livePoll')}
      </span>
    </>
  );
}
