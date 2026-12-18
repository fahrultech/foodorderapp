'use client';

import { useEffect } from 'react';
import { useOrderFeed, type OrderFeedHandlers } from '@/lib/use-order-feed';

/**
 * Session 204 (UX roadmap: portal socket-stack hydration verdict) — the shared
 * lazy WS feed island for the three portal surfaces (owner dashboard, kitchen,
 * driver). Measured A/B (IN-PATH, CI-clean cold builds): statically importing
 * `useOrderFeed` pinned the engine.io/socket.io machinery (`9829` 12,683 B gz
 * + the hook code) into First Load JS on exactly these three routes; splitting
 * the island sheds ~12.3 kB gz per portal at a uniform +16 B runtime-map tax
 * on every other budgeted route.
 *
 * The split is safe BECAUSE the feed is pure wake-up (lib/use-order-feed.ts
 * contract): `onEvent`/`onReady` only trigger silent re-fetches, and every data
 * truth plus every user action stays in the statically-loaded page chunks.
 * `wsUp` is relayed to the host via `onWsUp` so the established fallback
 * ladder keeps running while the chunk is still in flight: false until the
 * subscribe ack flips it, exactly like the hook's own startup window. If the
 * chunk never loads, the host simply never sees `true` — SSE (dashboard) or
 * interval polling (all three) carry the feed, and `LazyFeedBoundary` keeps
 * even a ChunkLoadError from blanking the route.
 *
 * Network-trust axis (ARCHITECTURE): the offline shell restores `/`, `/cart`
 * and `/offline` only — portals are never offline-restored, so no restore
 * render depends on this chunk. Action-core axis: the island carries NO user
 * action (unlike PaymentPanel, which stays static); a wake-up signal missing
 * for one chunk round-trip is indistinguishable from a reconnect gap.
 */
interface Props {
  enabled: boolean;
  restaurantId?: string | null;
  me?: boolean;
  driver?: boolean;
  getAccessToken: () => Promise<string | null>;
  handlers: OrderFeedHandlers;
  onWsUp: (up: boolean) => void;
}

export default function PortalWsIsland({
  enabled,
  restaurantId,
  me,
  driver,
  getAccessToken,
  handlers,
  onWsUp,
}: Props) {
  const { wsUp } = useOrderFeed({
    enabled,
    restaurantId,
    me,
    driver,
    getAccessToken,
    handlers,
  });

  // Relay through an effect so the host never re-renders during the connect;
  // setWsUp is referentially stable, so this fires only on real transitions.
  useEffect(() => {
    onWsUp(wsUp);
  }, [wsUp, onWsUp]);

  return null;
}
