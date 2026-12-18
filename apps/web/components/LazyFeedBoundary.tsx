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
 * (OrderLiveFeed + RateOrderCard): UNIFIED RULE — every next/dynamic island
 * inside an already-painting route is boundary-wrapped, because the app
 * ships no per-route error boundary.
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
 * failure — the data (timeline, items, totals) stays painted.
 *
 * Scope discipline: this boundary wraps ONLY the island — page-level errors
 * must still reach the App Router's default handling, never hide here.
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
