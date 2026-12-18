'use client';

import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Session 204 — render-scope guard for the lazy portal feed island.
 * Session 207 (Phase 27 #3) extends it to the receipt's lazy islands
 * (OrderLiveFeed + RateOrderCard). Session 208 (Phase 27 #5) closes the
 * audit: every remaining lazy arm — the TrafficPanels (admin + owner
 * analytics), the AlertsHistoryPanel, and both ssr:false Leaflet islands
 * (wrapped at their choke-point View components) — now rides this boundary.
 * UNIFIED RULE COMPLETE — every next/dynamic island inside an already-
 * painting route is boundary-wrapped, because the app ships no per-route
 * error boundary.
 *
 * A `next/dynamic` import rejects when its chunk is unfetchable (connection
 * died between the document and the chunk request — the same window any
 * lazy asset has, but the app ships no per-route error boundary, so an
 * unguarded ChunkLoadError would fall to Next's default screen and blank a
 * route whose core (board, actions, REST data) is ALREADY loaded. Swallowing
 * the island's error is lossless by construction: PortalWsIsland renders
 * nothing and the host's `wsUp` simply stays false, which is exactly the
 * documented WS-down state the SSE/polling ladder already serves. On the
 * receipt (session 207) the island DOES own DOM (pill + polite live region):
 * absorbing unmounts it, which is the shape the offline-restore render of
 * the same ReceiptBody already ships (the `offline` prop gates the island
 * out entirely), so the degraded view is a designed state, not a silent
 * failure — the data (timeline, items, totals) stays painted. The same
 * degraded-is-designed logic holds for the session-208 arms: a receipt
 * keeps its map card frame + legend, /map keeps its server-rendered list,
 * and the admin/analytics pages keep every static card and table with only
 * the failed panel absent (a FETCH failure still renders the loud error
 * cards — chunk loss is a display rung, not a data lie).
 *
 * Scope discipline: this boundary wraps ONLY the island — page-level errors
 * must still reach the App Router's default handling, never hide here. One
 * boundary instance per lazy arm, so a failed chunk can never take a
 * sibling island down with it (pinned by the zz-lazy-arm-boundary cross-
 * live admin legs, session 208).
 */
export default class LazyFeedBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
