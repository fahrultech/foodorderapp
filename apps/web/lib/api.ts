import type { PaymentAttempt, PaymentRefundEntry } from './payments-types';

/** Re-exported so pages/components keep `@/lib/api` as the single client surface. */
export type { PaymentAttempt, PaymentStatus, PaymentRefundEntry } from './payments-types';

/** Delivery ETA honesty view (session 113) — see Restaurant.deliveryEta. */
export interface DeliveryEta {
  source: 'observed' | 'estimate';
  /** INTEGER seconds; durations never ride the wire as floats. */
  seconds: number;
  sampleCount: number;
}

/**
 * Tracking-page delivery view (session 119) — read-side embed on
 * GET /orders/:id while the order is `delivering`. Mirrors
 * apps/api/src/orders/delivery-view.ts exactly.
 */
export interface OrderDeliveryView {
  driverFirstName: string | null;
  etaSource: 'observed' | 'estimate' | null;
  sampleCount: number;
  remainingMinutes: number | null;
}

export interface Restaurant {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  cuisine: string | null;
  city: string | null;
  address: string | null;
  imageUrl: string | null;
  rating: number;
  /** How many reviews feed `rating` (server-recomputed). 0 = "no reviews yet". */
  ratingCount: number;
  deliveryFeeCents: number;
  minOrderCents: number;
  avgPrepMinutes: number;
  /**
   * Delivery ETA honesty (session 113): median confirmed→completed seconds
   * of the newest <=20 completed orders, or the curated estimate below 5
   * samples. Attached by GET /restaurants/:id only; null = the aggregate
   * read failed on this request (render the estimate, claim nothing).
   */
  deliveryEta?: DeliveryEta | null;
  isOpen: boolean;
  /** Map pin (WGS84 decimal degrees); null = the restaurant is off the storefront map. */
  latitude?: number | null;
  longitude?: number | null;
  /** IANA zone the open-hours schedule is read in; null = server-local. */
  timeZone?: string | null;
  /** Weekly schedule, attached on storefront reads. Empty = no schedule. */
  hours?: RestaurantHour[];
  /** Server-derived open status: schedule when rows exist, else legacy `isOpen`. */
  isOpenNow?: boolean;
  /**
   * Row update stamp (API `@UpdateDateColumn`; every restaurant payload
   * carries it). Consumed by app/sitemap.ts to serve per-restaurant
   * <lastmod> — crawlers weigh lastmod above changefreq hints.
   */
  updatedAt: string;
  menuItems?: MenuItem[];
}

/** One weekly open-hours window; [opensAt, closesAt), wraps past midnight when closesAt <= opensAt. */
export interface RestaurantHour {
  id: string;
  restaurantId: string;
  /** 0 = Sunday ... 6 = Saturday. */
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

/**
 * One selectable choice inside an option group (Phase 5 menu options).
 * `priceDeltaCents` is integer cents ADDED to the dish base price; the
 * server folds it into the unit price at order time — the client copy is
 * display-only and never trusted.
 */
export interface MenuOptionChoice {
  id: string;
  name: string;
  priceDeltaCents: number;
  position: number;
}

/**
 * A group of choices on one dish ("Size", "Add-ons"). Server contract:
 * an order line must select >= minChoices and <= maxChoices from it;
 * maxChoices 1 behaves like a radio. Embedded by BOTH public menu reads
 * (GET /restaurants/:id and GET /restaurants/:id/menu), sorted by position.
 */
export interface MenuOptionGroup {
  id: string;
  name: string;
  minChoices: number;
  maxChoices: number;
  position: number;
  choices: MenuOptionChoice[];
}

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  category: string | null;
  imageUrl: string | null;
  isAvailable: boolean;
  prepMinutes: number;
  restaurantId: string;
  /** Sellable units; null = unlimited. Present on every menu read. */
  stock: number | null;
  /** Present on public menu reads ([] when the dish has none). */
  optionGroups?: MenuOptionGroup[];
}

/**
 * Owner menu write payload. `POST /restaurants/:id/menu` takes the whole
 * shape; `PATCH /menu/items/:id` takes any subset. Optional text fields sent
 * as `null` explicitly CLEAR the value (class-validator @IsOptional skips
 * null/undefined and MenuService stores it). Money is integer cents — use
 * `parseMoneyToCents` for user input, never float math.
 */
export interface MenuItemInput {
  name: string;
  priceCents: number;
  description?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  prepMinutes?: number;
  /** Create-only: start the dish hidden (draft). Updates go via the availability route. */
  isAvailable?: boolean;
  /**
   * Three-way stock semantics (session-71 DTO): a number (>= 0 integer) SETS
   * stock, an explicit `null` CLEARS it to unlimited, omission leaves the
   * current value untouched.
   */
  stock?: number | null;
}

export interface MenuImageUpload {
  uploadUrl: string;
  imageUrl: string;
  objectKey: string;
  requiredHeaders: Record<string, string>;
  expiresAt: string;
}

export interface OrderLine {
  menuItemId: string;
  name: string;
  priceCents: number;
  quantity: number;
}

/** One frozen option row of an order line — mirrors the API's jsonb receipt. */
export interface OrderOptionSelection {
  groupId: string;
  groupName: string;
  choiceId: string;
  choiceName: string;
  priceDeltaCents: number;
}

/**
 * Server-side "buy again" revalidation (Phase 17, session 149). Mirrors
 * `GET /orders/:id/buy-again-plan`. The ride/skip/clamp ladder is rung-for-
 * rung `lib/order-again.ts` PLUS the price-drift report the client ladder
 * never made: every riding line carries its frozen unit price next to the
 * current one (integer cents). Access is the receipt ladder — the plan only
 * reads for a caller who can already read the receipt.
 */
export type BuyAgainSkipReason = 'gone' | 'unavailable' | 'sold-out' | 'options-changed';

export interface BuyAgainPlanLine {
  /** CURRENT dish row (public projection) — the cart builds lines from this. */
  dish: MenuItem;
  /** Rebuilt from the frozen receipt at CURRENT deltas. [] = plain line. */
  options: OrderOptionSelection[];
  /** Merged + stock-clamped, capped at 50. */
  quantity: number;
  /** Frozen quantity before the clamp. */
  requestedQuantity: number;
  snapshotUnitPriceCents: number;
  currentUnitPriceCents: number;
  /** current - snapshot per unit; negative = cheaper now. */
  priceDeltaCents: number;
}

export interface BuyAgainPlan {
  orderId: string;
  orderCode: string;
  restaurant: { id: string; name: string | null; minOrderCents: number };
  lines: BuyAgainPlanLine[];
  skipped: Array<{ name: string; reason: BuyAgainSkipReason }>;
  clamped: Array<{ name: string; from: number; to: number }>;
  addedUnits: number;
  plannedSubtotalCents: number;
  snapshotSubtotalCents: number;
  priceDriftCents: number;
}

export interface CreateOrderPayload {
  restaurantId: string;
  items: {
    menuItemId: string;
    quantity: number;
    /**
     * Choice ids picked on the dish's option groups. The server validates
     * existence/parent-dish/per-group min-max and prices the line itself —
     * these ids are a claim, never a price.
     */
    optionChoiceIds?: string[];
  }[];
  customerName: string;
  contactPhone: string;
  deliveryAddress: string;
  /**
   * Receipt access proof (API Phase 6): stored lowercased on the order;
   * `GET /orders/:id` only unlocks for a guest who presents it. The
   * storefront always collects it; the API keeps it optional for old clients.
   */
  contactEmail?: string;
  note?: string;
  /** Optional promo code; the server re-validates it at create time. */
  promoCode?: string;
  /**
   * Saved-address id from the caller's book. When sent (Bearer required), the
   * server copies its OWN recipient/phone/address text onto the order and
   * ignores the three contact fields — checkout sends both so guest and
   * signed-in paths share one payload shape.
   */
  deliveryAddressId?: string;
}

/** Soft verdict from POST /promos/validate (always HTTP 200 for well-formed input). */
export type PromoPreview =
  | {
      valid: true;
      code: string;
      description: string | null;
      discountType: 'percent' | 'fixed';
      valueCents: number;
      discountCents: number;
      discountedSubtotalCents: number;
      message: string;
    }
  | { valid: false; reason?: string; message: string };

export interface Order {
  id: string;
  code: string;
  status: string;
  /**
   * Owning account id (null = guest order). On the receipt it is the claim
   * signal: a guest order with a stored contactEmail can still be adopted by
   * registering with that same email (Phase 24 #1).
   */
  userId: string | null;
  subtotalCents: number;
  /** Promo discount applied at create, integer cents vs. the subtotal. 0 = none. */
  discountCents: number;
  /** Normalized promo code snapshot; null when no promo was used. */
  promoCode: string | null;
  deliveryFeeCents: number;
  totalCents: number;
  customerName: string;
  contactPhone: string;
  /** Stored receipt-proof email (null on legacy/API orders without one). */
  contactEmail: string | null;
  deliveryAddress: string;
  /**
   * Immutable drop-off pin snapshot (session 160): copied from the saved
   * address's coordinates at create time. NULL for guest free-text orders
   * and coordinate-less saved rows — the receipt renders the pin only on a
   * REAL pair, never on fabricated geography.
   */
  dropoffLatitude: number | null;
  dropoffLongitude: number | null;
  note: string | null;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    /** Unit price snapshot INCL. option deltas (server-priced). */
    unitPriceCents: number;
    /**
     * FK to the dish — null after a hard menu delete (ON DELETE SET NULL),
     * which is exactly the signal the session-107 "Order again" ladder uses
     * to report a gone dish. Present on every order read (entity passthrough).
     */
    menuItemId?: string | null;
    /** Receipt of the chosen options; null = no options / pre-options row. */
    optionSelections?: OrderOptionSelection[] | null;
  }>;
  /**
   * Receipt-read restaurant relation (entity passthrough). `latitude`/
   * `longitude` (nullable, session 70 pin columns) ride the same wire — the
   * tracking-page route map (session 159) reads them from here, so the card
   * costs NO extra API read; null/null = off the map = honest-note branch.
   */
  restaurant?: Pick<Restaurant, 'id' | 'name' | 'imageUrl' | 'cuisine' | 'address' | 'latitude' | 'longitude'>;
  createdAt: string;
  /**
   * Status-step timestamps for the tracking timeline (API's orders entity).
   * Null until the order has entered that step; the API never rewrites one
   * once set. `pending` is represented by `createdAt`.
   */
  confirmedAt?: string | null;
  preparingAt?: string | null;
  deliveringAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  /**
   * Cancel reason (API session 165; customer-side display is session 172).
   * Entity passthrough on EVERY order read (receipt ladder, history list,
   * buy-again) — non-null only on orders cancelled WITH a reason. The web
   * renders the localized pick-list label beside the code, never the raw
   * token, and shows NOTHING for NULL (the honest bare-cancel state).
   */
  cancelReasonCode?: string | null;
  cancelReasonText?: string | null;
  /**
   * Tracking-page delivery polish (session 119): present ONLY on
   * GET /orders/:id AND only while `status === 'delivering'`.
   */
  delivery?: OrderDeliveryView | null;
}

/** Status values the API's OrderStatus enum accepts (see apps/api/src/orders/order.entity.ts). */
export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'delivering',
  'completed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The controlled cancel-reason vocabulary (roadmap Phase 20, session 165 API
 * side). Mirrors `OrderCancelReason` in apps/api/src/orders/order.entity.ts
 * — the DB CHECK pins the same domain, so an unknown token would answer a
 * pipe 400 anyway; keeping the list exact lets a manual cancel record the
 * truthful "left unprocessed too long" story BEFORE the sweep stamps it.
 *
 * Ordering is the composer's pick-list ordering, so it is load-bearing for
 * the e2e `selectOption` pins.
 */
export const CANCEL_REASON_CODES = [
  'customer_request',
  'out_of_stock',
  'restaurant_closed',
  'payment_failed',
  'delivery_issue',
  'suspected_fraud',
  'stale_timeout',
  'other',
] as const;
export type CancelReasonCode = (typeof CANCEL_REASON_CODES)[number];

/** Body the three cancel routes accept (`CancelReasonDto`). */
export interface CancelReason {
  reasonCode?: CancelReasonCode;
  reasonText?: string;
}

/**
 * Enum token -> storefront catalog key (labels live in the `CancelReason`
 * namespace). ONE source shared by the composer's pick list (session 166)
 * and the cancelled-order displays (session 172), so a code and its words
 * can never diverge between WHERE a reason is recorded and WHERE it is read.
 * Typed as catalog keys (string); unknown-code fallback lives in the
 * renderers (data honesty: raw token, never a silent drop).
 */
export const CANCEL_REASON_LABEL_KEYS: Record<CancelReasonCode, string> = {
  customer_request: 'reasonCustomerRequest',
  out_of_stock: 'reasonOutOfStock',
  restaurant_closed: 'reasonRestaurantClosed',
  payment_failed: 'reasonPaymentFailed',
  delivery_issue: 'reasonDeliveryIssue',
  suspected_fraud: 'reasonSuspectedFraud',
  stale_timeout: 'reasonStaleTimeout',
  other: 'reasonOther',
};

/** Statuses from which a customer may still cancel (mirrors STATUS_FLOW in the API). */
export const CANCELABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'pending',
  'confirmed',
  'preparing',
]);

/** Page envelope of GET /orders/my (same shape restaurants list uses, plus page/limit). */
export interface MyOrdersPage {
  items: Order[];
  total: number;
  page: number;
  limit: number;
}

/** Exact-driver assignment inbox; wire shape matches the customer history page. */
export type DriverOrdersPage = MyOrdersPage;

/** GET /driver/summary — today's economics for the JWT-subject driver only. */
export type DriverSummary = {
  date: string;
  deliveredJobs: number;
  revenueCents: number;
  avgLeadSec: number | null;
};

/**
 * Envelope of GET /restaurants/:id/orders — owner inbox page. `counts` is a
 * per-status total over ALL statuses (not affected by the status filter), so
 * the dashboard tabs can show live badges.
 */
export interface RestaurantOrdersPage extends MyOrdersPage {
  counts: Record<OrderStatus, number>;
}

/**
 * One closed payout period (Phase 19, session 156) — a row of the APPEND-ONLY
 * ledger minted by an ADMIN close-period call. Money is integer cents; the
 * triangle net == gross - commission is DB-CHECK-enforced server-side.
 */
export interface RestaurantPayoutRow {
  id: string;
  restaurantId: string;
  /** ISO bounds of the HALF-OPEN window over orders.completedAt. */
  periodStart: string;
  periodEnd: string;
  grossCents: number;
  commissionCents: number;
  netCents: number;
  orderCount: number;
  orderIds: string[];
  closedById: string | null;
  createdAt: string;
}

export interface PayoutLedger {
  items: RestaurantPayoutRow[];
  total: number;
}

/**
 * Cancel-reason rollup (roadmap Phase 26 #1, API half shipped session 200):
 * one row of the ONE batched GROUP BY over cancelled orders in a bounded
 * window. `code` NULL = a bare cancel recorded no reason — it stays its own
 * honest bucket (the server pins SUM(items[].count) === cancelledTotal).
 * Rows arrive server-ordered (count DESC, code ASC with NULL last among
 * ties) — the client never re-sorts.
 */
export interface CancelReasonRollupItem {
  code: CancelReasonCode | null;
  count: number;
  /** Newest cancel of this code inside the window (ISO instant), or null. */
  lastCancelledAt: string | null;
}

export interface CancelReasonRollup {
  /** The RESOLVED window in days (what the server actually applied). */
  windowDays: number;
  cancelledTotal: number;
  items: CancelReasonRollupItem[];
}

export interface RestaurantAnalytics {
  grossRevenueCents: number;
  completedOrderCount: number;
  peakHourUtc: number | null;
  hourly: Array<{
    hourUtc: number;
    completedOrderCount: number;
  }>;
}

/**
 * One hearted dish — `GET /users/me/favorites` row. Dish fields flattened
 * with the owning restaurant's identity (see FavoritesService.toFavoriteDish).
 */
export interface FavoriteDish {
  menuItemId: string;
  name: string;
  description: string | null;
  priceCents: number;
  category: string | null;
  imageUrl: string | null;
  isAvailable: boolean;
  prepMinutes: number;
  restaurantId: string;
  /** Sellable units mirrored from the dish (null = unlimited) — session 74. */
  stock: number | null;
  restaurantName: string;
  restaurantSlug: string;
  restaurantIsOpen: boolean;
  favoritedAt: string;
}

/**
 * One review of a completed order (`GET /reviews/my`, restaurant feeds, and
 * the write responses of POST/PATCH /reviews). Flattened by the API with
 * order code, restaurant identity and the reviewer's display name.
 */
export interface ReviewRow {
  id: string;
  orderId: string;
  orderCode: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  reviewerName: string;
  rating: number;
  comment: string | null;
  /** Owner reply thread (public, one per review); null = not replied. */
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Server-side rating summary returned after every review write. */
export interface RestaurantRating {
  rating: number;
  ratingCount: number;
}

/**
 * One saved delivery address (`/users/me/addresses`). Rows are owned by the
 * signed-in customer; the API guarantees at most one `isDefault: true` while
 * the book is non-empty (checkout pre-selects it).
 */
export interface DeliveryAddress {
  id: string;
  userId: string;
  label: string;
  recipientName: string;
  phone: string;
  address: string;
  /**
   * Optional WGS84 pin (session 160). The service keeps the pair atomic:
   * both numbers or both null (a half pair 400s at the partner guard).
   */
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Write payload for POST/PATCH /users/me/addresses. */
export interface DeliveryAddressInput {
  label: string;
  recipientName: string;
  phone: string;
  address: string;
  /** Send BOTH or NEITHER (service partner guard); both null clears on PATCH. */
  latitude?: number | null;
  longitude?: number | null;
  /** Create-only: claim the default slot. PATCH ignores it (use setDefault). */
  isDefault?: boolean;
}

/** Envelope of GET /restaurants/:id/reviews — page + rating summary. */
export interface RestaurantReviewsPage {
  items: ReviewRow[];
  total: number;
  page: number;
  limit: number;
  rating: number;
  ratingCount: number;
}

/** Client-facing user shape (matches `toSafeUser` on the API). */
export interface SafeUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  address: string | null;
  role: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Top level of `GET /users/me/export` (schemaVersion 1). Only the parts the
 * /account page reasons about are typed precisely; the payload is rendered
 * straight into the downloaded JSON, so the rest stays deliberately loose
 * and honest rather than a second source of truth next to
 * apps/api/src/users/account-data.service.ts.
 */
export interface AccountExport {
  schemaVersion: number;
  generatedAt: string;
  profile: SafeUser;
  addresses: unknown[];
  favorites: unknown[];
  orders: unknown[];
  paymentsMade: unknown[];
  reviews: unknown[];
  ownedRestaurants: unknown[];
  driverAssignments: unknown[];
  refundsIssued: unknown[];
  sessions: unknown[];
  pushSubscriptions: unknown[];
}

/** Response of `DELETE /users/me` — what the deletion actually touched. */
export interface AccountDeleteResult {
  deleted: boolean;
  anonymizedOrders: number;
  detachedRestaurants: number;
  unassignedOrders: number;
}

/**
 * Response body of GET/PATCH `/users/me/notification-settings` (API shipped
 * session 130). Both answers are the RE-READ persisted state, never an echo
 * of the request, so callers replace their whole local copy from the reply.
 * Column defaults make both flags ON for accounts that never visited the
 * surface — the pre-feature behavior.
 */
export interface NotificationSettings {
  orderEmail: boolean;
  orderPush: boolean;
}

/** Response of register/login/refresh — one auth session. */
export interface Session {
  access_token: string;
  refresh_token: string;
  token_type: string;
  /** Access-token lifetime in seconds. */
  expires_in: number;
  refresh_expires_at: string;
  user: SafeUser;
}

export interface RegisterInput {
  email: string;
  name: string;
  password: string;
  phone?: string;
  address?: string;
}

export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface AdminOverview {
  counts: {
    users: Record<'total' | 'customer' | 'owner' | 'driver' | 'admin', number>;
    restaurants: Record<'total' | 'open', number>;
    orders: Record<'total' | OrderStatus, number>;
  };
  // Crawl-coverage block (API session 254, Phase 38 #3): the sitemap walk
  // publishes min(total, PAGE_LIMIT x MAX_PAGES); truncated = blind tail.
  sitemap: {
    totalRestaurants: number;
    crawlableRestaurants: number;
    crawlCeiling: number;
    truncated: boolean;
  };
  recentUsers: SafeUser[];
  recentRestaurants: Array<{
    id: string;
    slug: string;
    name: string;
    ownerId: string | null;
    ownerName: string | null;
    city: string | null;
    isOpen: boolean;
    rating: number;
    createdAt: string;
  }>;
  recentOrders: Array<{
    id: string;
    code: string;
    status: OrderStatus;
    totalCents: number;
    customerName: string;
    contactEmail: string | null;
    userId: string | null;
    restaurantId: string;
    restaurantName: string | null;
    createdAt: string;
    // Cancel reason (API session 165): controlled code + optional detail,
    // non-null only on orders cancelled WITH a reason. Raw enum tokens are
    // DATA (like the role column), deliberately not chrome-translated.
    cancelReasonCode?: string | null;
    cancelReasonText?: string | null;
  }>;
}

/**
 * Response contract of GET /admin/metrics — mirrors MetricsSnapshot in
 * apps/api/src/common/metrics/request-metrics.ts EXACTLY (the API pins the
 * round-trip in admin.controller.spec; renamed fields fail there first).
 * Percentile values are histogram BOUND estimates: always >= the true
 * latency, never below the previous bound. Cumulative since API boot.
 */
export type MetricsStatusClass = '2xx' | '3xx' | '4xx' | '5xx';

export interface MetricsStatusCounts {
  '2xx': number;
  '3xx': number;
  '4xx': number;
  '5xx': number;
}

export interface MetricsRouteRow {
  route: string;
  requests: number;
  byStatus: MetricsStatusCounts;
  sumMs: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  histogram: Array<{ leMs: number | null; count: number }>;
}

/**
 * Public-read HTTP cache tallies, cumulative since API boot (session 138;
 * fifth counter `eligible` added session 140, Phase 16 #2 — the hit-rate
 * denominator).
 * ADMIN GLOBAL view only — the scoped GET /restaurants/:id/metrics payload
 * NEVER carries the key (session-85 rule, same contract as the API-side
 * `throttled`/`mail` dimensions), which is why `totals.cache` is OPTIONAL
 * on the shared type: TrafficPanel renders its cache strip ONLY when the
 * field is present, so an OWNER rung structurally cannot show global data.
 */
export interface MetricsCacheTotals {
  /** 200s served completely from the store (fresh entry, zero SQL). */
  hits: number;
  /** JSON 200 bodies captured into the store (misses + stale re-captures). */
  stores: number;
  /** Entries dropped by the store's URL cap (cost signal, never correctness). */
  evictions: number;
  /** 304s answered by the cache layer (fresh zero-SQL + stale unchanged arms). */
  revalidations: number;
  /**
   * Whitelisted anonymous GETs whose handler ran — the misses the store
   * could have served. The strip derives the served-from-cache rate as
   * `hits` of `hits + eligible`; absent on a pre-140 wire, in which case
   * the derived line does not render (honest absence, never NaN).
   */
  eligible?: number;
}

export interface MetricsSnapshot {
  generatedAt: string;
  uptimeSec: number;
  boundsMs: number[];
  totals: {
    requests: number;
    byStatus: MetricsStatusCounts;
    routeKeys: number;
    overflowed: boolean;
    avgMs: number | null;
    p50Ms: number | null;
    p95Ms: number | null;
    p99Ms: number | null;
    maxMs: number | null;
    /** Session 138 — see MetricsCacheTotals: present ONLY on the ADMIN view. */
    cache?: MetricsCacheTotals;
  };
  routes: MetricsRouteRow[];
}

/**
 * Response contract of GET /admin/alerts/history — mirrors
 * AdminAlertsHistoryResponse in apps/api/src/admin/admin-alerts.response.ts
 * EXACTLY (the API side pins the round-trip; renamed fields fail there
 * first). Phase 11 (Ops session 112): the persisted alert_verdicts series
 * written on the metrics-snapshot tick + the consecutive-alerting streak
 * that ALSO counts this read's live verdict. Reads never write, so polling
 * cannot change the history. Items are OLDEST-FIRST for direct charting.
 */
export type AlertVerdictStatus = 'ok' | 'alerting';

export interface AlertRuleResultView {
  id: string;
  firing: boolean;
  severity: 'error' | 'warning';
  observed: number | null;
  threshold: number;
  detail: string;
}

export interface AlertReportView {
  generatedAt: string;
  uptimeSec: number;
  status: AlertVerdictStatus;
  firingRules: string[];
  rules: AlertRuleResultView[];
}

export interface AlertVerdictRecord {
  capturedAt: string;
  status: AlertVerdictStatus;
  firingRules: string[];
  report: AlertReportView;
}

export interface AlertStreakView {
  persistedTrailingAlerting: number;
  trailingCapped: boolean;
  currentStatus: AlertVerdictStatus;
  alerting: number;
}

export interface AlertsHistory {
  generatedAt: string;
  /** Durability writer enabled (shared METRICS_SNAPSHOT_INTERVAL_SEC knob). */
  enabled: boolean;
  snapshotIntervalSec: number;
  retentionSec: number;
  window: { windowSec: number; from: string; to: string };
  returned: number;
  /** True when the row limit capped the window — more rows exist inside it. */
  truncated: boolean;
  lastCapturedAt: string | null;
  /** The persisted series read FAILED — items empty, live streak still honest. */
  error: boolean;
  items: AlertVerdictRecord[];
  streak: AlertStreakView;
}

/**
 * Response contract of GET /restaurants/:id/metrics — mirrors the route
 * payload (RestaurantTrafficSnapshot in apps/api/src/common/metrics/
 * request-metrics.ts plus the additive `durability` block) EXACTLY
 * (restaurant-metrics-http.spec pins the round-trip). Same totals /
 * route-row objects as the ADMIN snapshot, but scoped to ONE restaurant's
 * bucket and with ZERO global traffic fields — the OWNER rung must never
 * surface platform-wide traffic (session 85 decision, shipped session 98,
 * extended to durability METADATA by session 116: the scoped block has no
 * `stored` global row count). The top-level `window` string is the
 * honesty marker; per-restaurant WINDOWED deltas ride nested under
 * `durability.window` (the restaurant dimension is persisted since
 * session 116 — a restart no longer silently zeroes the owner view).
 */
export interface MetricsWindowRouteDeltaView {
  route: string;
  requests: number;
  byStatus: MetricsStatusCounts;
  avgMs: number | null;
}

export interface MetricsWindowDeltaView {
  fromCapturedAt: string;
  toCapturedAt: string;
  spanSec: number;
  requests: number;
  byStatus: MetricsStatusCounts;
  fiveXxRatePct: number | null;
  avgMs: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  histogram: Array<{ leMs: number | null; count: number }>;
  routes: MetricsWindowRouteDeltaView[];
}

export interface RestaurantMetricsDurabilityView {
  enabled: boolean;
  snapshotIntervalSec: number;
  retentionSec: number;
  bootStartedAt: string;
  lastCapturedAt: string | null;
  bootAligned: boolean | null;
  restaurantsPersisted: boolean;
  mintedAfterBaseline: boolean;
  error: boolean;
  window: MetricsWindowDeltaView | null;
}

export interface RestaurantMetricsSnapshot {
  restaurantId: string;
  scope: 'restaurant';
  window: 'since_api_boot';
  generatedAt: string;
  uptimeSec: number;
  boundsMs: number[];
  totals: MetricsSnapshot['totals'];
  routes: MetricsRouteRow[];
  durability: RestaurantMetricsDurabilityView;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export { API_URL };

/** Error thrown by `request()` for non-2xx API responses. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // API error envelope: { error: { code, message, details } } (docs/ARCHITECTURE.md)
    const envelope = body?.error;
    const legacy = Array.isArray(body?.message) ? body.message.join('; ') : body?.message;
    throw new ApiError(
      envelope?.message || legacy || `API error ${res.status}`,
      res.status,
      envelope?.code,
      envelope?.details ?? null,
    );
  }
  return res.json() as Promise<T>;
}

/** Bearer header for the authed endpoints. */
function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

/** True when an ApiError means "the access token is no longer accepted". */
export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

/** Slim map-pin row — the nine fields GET /restaurants/pins ships (Phase 35 #1). */
export interface RestaurantPin {
  id: string;
  slug: string;
  name: string;
  cuisine: string | null;
  city: string | null;
  isOpen: boolean;
  isOpenNow: boolean;
  latitude: number;
  longitude: number;
}

export interface RestaurantPinsResult {
  items: RestaurantPin[];
  /** Valid-pair rows in the whole table (honest past the cap). */
  total: number;
  /** Coordinate-less rows — off the map, counted not hidden. */
  unmapped: number;
  /** Server-side cap: items never exceed this. */
  limit: number;
}

/**
 * ALL PUBLIC MAP PINS (Phase 35 #1). A STANDALONE module export, deliberately
 * NOT a member of the `api` object literal: only the server-rendered /map
 * page imports it, and object-literal additions ride EVERY client chunk that
 * imports `api` (sessions 132/137 uniform +N budget class) — a new named
 * export tree-shakes out of the client bundles entirely.
 */
export function fetchRestaurantPins(): Promise<RestaurantPinsResult> {
  return request<RestaurantPinsResult>('/restaurants/pins');
}

/**
 * True when a failed request means "the API itself is unreachable" — a
 * network drop (raw fetch throws TypeError, never an ApiError) or a 5xx.
 * 4xx answers are the opposite news: the API is alive and says the resource
 * is gone/rejected, so the caller may render a not-found instead of an
 * offline banner. Splitting the two is the point (Phase 6 states audit):
 * a dead backend must never masquerade as a deleted restaurant.
 */
export function isApiDown(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status >= 500;
}

export const api = {
  listRestaurants: (params: { search?: string; cuisine?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.cuisine) qs.set('cuisine', params.cuisine);
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: Restaurant[]; total: number }>(`/restaurants${suffix}`);
  },
  cuisines: () => request<string[]>('/restaurants/meta/cuisines'),
  getRestaurant: (id: string) => request<Restaurant>(`/restaurants/${id}`),
  createOrder: (payload: CreateOrderPayload) =>
    request<Order>('/orders', { method: 'POST', body: JSON.stringify(payload) }),
  /** Live promo-code preview for checkout. Soft 200: read `valid`, never throw on a bad code. */
  validatePromo: (payload: { code: string; restaurantId: string; subtotalCents: number }) =>
    request<PromoPreview>('/promos/validate', { method: 'POST', body: JSON.stringify(payload) }),
  /**
   * Receipt read (Phase 6 ownership fix). A guest passes the checkout email
   * as `contactEmail`; a signed-in caller passes `accessToken` so owner/ADMIN
   * bearer paths work. Wrong or missing proof answers the same 404 as an
   * unknown id. `receiptToken` (Phase 14 magic link) is the emailed
   * short-lived capability: no bearer, no typed email needed.
   */
  getOrder: (
    id: string,
    opts: { contactEmail?: string; accessToken?: string; receiptToken?: string } = {},
  ) => {
    const qs = new URLSearchParams();
    if (opts.contactEmail) qs.set('contactEmail', opts.contactEmail);
    if (opts.receiptToken) qs.set('rt', opts.receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Order>(`/orders/${id}${suffix}`, {
      headers: opts.accessToken ? bearer(opts.accessToken) : undefined,
    });
  },
  /**
   * Server-side "buy again" revalidation (Phase 17, session 149). Same proof
   * doors as getOrder above — owner/ADMIN bearer, the stored contact email,
   * or the magic-link token; a caller who can read the receipt can plan the
   * replay, anything else answers the canonical 404. Pure read.
   */
  getBuyAgainPlan: (
    id: string,
    opts: { contactEmail?: string; accessToken?: string; receiptToken?: string } = {},
  ) => {
    const qs = new URLSearchParams();
    if (opts.contactEmail) qs.set('contactEmail', opts.contactEmail);
    if (opts.receiptToken) qs.set('rt', opts.receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<BuyAgainPlan>(`/orders/${id}/buy-again-plan${suffix}`, {
      headers: opts.accessToken ? bearer(opts.accessToken) : undefined,
    });
  },
  /**
   * Paginated order history for the signed-in customer. Server caps limit at
   * 50 and returns newest-first; `status` must be one of ORDER_STATUSES.
   * `from`/`to` (Phase 17) are ISO-8601 bounds on createdAt forming a CLOSED
   * range the server validates (from <= to, else 400) — both optional,
   * either side alone is legal.
   */
  listMyOrders: (
    accessToken: string,
    params: {
      status?: OrderStatus;
      page?: number;
      limit?: number;
      from?: string;
      to?: string;
    } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<MyOrdersPage>(`/orders/my${suffix}`, { headers: bearer(accessToken) });
  },
  /**
   * Self-cancel while the status machine allows it (pending/confirmed/preparing).
   * The optional `reason` rides the Phase 20 body — an absent/empty one keeps
   * the bare-cancel contract (NULL/NULL recorded server-side).
   */
  cancelOrder: (accessToken: string, id: string, reason?: CancelReason) =>
    request<Order>(`/orders/${id}/cancel`, {
      method: 'POST',
      headers: bearer(accessToken),
      ...(reason && Object.keys(reason).length > 0 ? { body: JSON.stringify(reason) } : {}),
    }),

  /**
   * Signed-in receipt claim (Phase 25 #1): adopts the anchor guest order —
   * plus every other orphan sharing the ACCOUNT email — into the caller.
   * The bearer email is the proof server-side; no body. Success answers the
   * constant `{claimed: n}` counter; every denial (unknown / already owned /
   * email mismatch) answers the canonical 404, so a stale card is just a
   * failed action, never a data lie.
   */
  claimOrder: (accessToken: string, id: string) =>
    request<{ claimed: number }>(`/orders/${id}/claim`, {
      method: 'POST',
      headers: bearer(accessToken),
    }),

  // --- driver portal ---
  /** Assigned orders for the exact DRIVER JWT subject, newest first. */
  listDriverOrders: (
    accessToken: string,
    params: { status?: OrderStatus; page?: number; limit?: number } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DriverOrdersPage>(`/driver/orders${suffix}`, {
      headers: bearer(accessToken),
    });
  },
  /** Today's delivered-job count, integer-cents revenue and average
   *  pickup-to-drop-off lead seconds for the JWT-subject driver. */
  driverSummary: (accessToken: string) =>
    request<DriverSummary>(`/driver/summary`, { headers: bearer(accessToken) }),
  /** Per-assignment DETAIL read (Phase 31 #4, `/driver/[orderId]`): 200 only
   *  for the ASSIGNED courier — unknown ids and foreign assignments both
   *  answer the canonical 404 (ApiError.status === 404), no existence oracle. */
  driverOrderDetail: (accessToken: string, orderId: string) =>
    request<Order>(`/driver/orders/${orderId}`, { headers: bearer(accessToken) }),
  /** Driver-owned forward edges: preparing→delivering→completed. */
  setDriverOrderStatus: (accessToken: string, orderId: string, status: OrderStatus) =>
    request<Order>(`/driver/orders/${orderId}/status?status=${status}`, {
      method: 'PATCH',
      headers: bearer(accessToken),
    }),

  // --- admin oversight ---
  /** Read-only platform totals plus newest users, restaurants and orders. ADMIN only. */
  adminOverview: (accessToken: string) =>
    request<AdminOverview>('/admin/overview', { headers: bearer(accessToken) }),
  /** In-process request-metrics snapshot (route totals, status classes,
   *  histogram latency). ADMIN only; cumulative since the API process booted. */
  adminMetrics: (accessToken: string) =>
    request<MetricsSnapshot>('/admin/metrics', { headers: bearer(accessToken) }),
  /** Persisted alert-verdict time series + consecutive-alerting streak
   *  (GET /admin/alerts/history). ADMIN only; reads never write. */
  adminAlertsHistory: (
    accessToken: string,
    params: { windowSec?: number; limit?: number } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.windowSec) qs.set('windowSec', String(params.windowSec));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<AlertsHistory>(`/admin/alerts/history${suffix}`, {
      headers: bearer(accessToken),
    });
  },
  /**
   * Platform-wide cancel-reason rollup (Phase 26 #1): the same shape and
   * ordering contract as the owner rung, across every restaurant.
   * `days` 1..365 (server default 30). ADMIN only; read-only.
   */
  adminCancelReasons: (accessToken: string, params: { days?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.days) qs.set('days', String(params.days));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<CancelReasonRollup>(`/admin/cancel-reasons${suffix}`, {
      headers: bearer(accessToken),
    });
  },

  // --- owner portal ---
  /** Restaurants owned by the signed-in owner (GET /restaurants/mine). */
  listMyRestaurants: (accessToken: string) =>
    request<Restaurant[]>('/restaurants/mine', { headers: bearer(accessToken) }),
  /**
   * Orders inbox for one of the caller's restaurants. The server 403s
   * restaurants the caller does not own (admins bypass); `status` must be one
   * of ORDER_STATUSES, limit is capped at 50 server-side.
   */
  listRestaurantOrders: (
    accessToken: string,
    restaurantId: string,
    params: { status?: OrderStatus; page?: number; limit?: number } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<RestaurantOrdersPage>(
      `/restaurants/${restaurantId}/orders${suffix}`,
      { headers: bearer(accessToken) },
    );
  },
  /** All-time completed-order revenue and UTC hourly demand for an owned restaurant. */
  getRestaurantAnalytics: (accessToken: string, restaurantId: string) =>
    request<RestaurantAnalytics>(`/restaurants/${restaurantId}/orders/analytics`, {
      headers: bearer(accessToken),
    }),
  /**
   * Per-restaurant request traffic (session 98): route-template rows, status
   * classes and histogram latency estimates for requests ATTRIBUTED to this
   * restaurant. OWNER required (admins bypass; foreign -> 403, unknown -> 404).
   * Cumulative since the API process booted; the read itself never counts.
   */
  getRestaurantMetrics: (accessToken: string, restaurantId: string) =>
    request<RestaurantMetricsSnapshot>(`/restaurants/${restaurantId}/metrics`, {
      headers: bearer(accessToken),
    }),
  /**
   * Payout ledger for an owned restaurant (session 156): closed periods,
   * newest first. OWNER required (admins bypass; foreign -> 403, unknown ->
   * 404); rows are frozen snapshots - a close is never rewritten afterwards.
   */
  listRestaurantPayouts: (accessToken: string, restaurantId: string) =>
    request<PayoutLedger>(`/restaurants/${restaurantId}/payouts`, {
      headers: bearer(accessToken),
    }),
  /**
   * Cancel-reason rollup for an owned restaurant (Phase 26 #1): ONE batched
   * GROUP BY over cancelled orders whose cancelledAt falls inside `days`
   * (1..365, server default 30). OWNER required (admins bypass; foreign ->
   * 403, unknown -> 404 — the shared inbox/analytics ownership gate).
   */
  getRestaurantCancelReasons: (
    accessToken: string,
    restaurantId: string,
    params: { days?: number } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.days) qs.set('days', String(params.days));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<CancelReasonRollup>(
      `/restaurants/${restaurantId}/orders/cancel-reasons${suffix}`,
      { headers: bearer(accessToken) },
    );
  },
  /**
   * Owner status action — PATCH /restaurants/:rid/orders/:oid/status?status=.
   * Server enforces: JWT + owner role + the restaurant belongs to the caller
   * (admins bypass) + the order lives under that restaurant + STATUS_FLOW.
   * Illegal transition -> 400, foreign restaurant -> 403, wrong-path order -> 404.
   *
   * The optional `reason` (Phase 20) is legal ONLY on the cancelled target —
   * the server answers 400 pre-write otherwise, so callers pass it exactly
   * when the composer produced one.
   */
  setRestaurantOrderStatus: (
    accessToken: string,
    restaurantId: string,
    orderId: string,
    status: OrderStatus,
    reason?: CancelReason,
  ) =>
    request<Order>(
      `/restaurants/${restaurantId}/orders/${orderId}/status?status=${status}`,
      {
        method: 'PATCH',
        headers: bearer(accessToken),
        ...(reason && Object.keys(reason).length > 0
          ? { body: JSON.stringify(reason) }
          : {}),
      },
    ),

  // --- owner menu management ---
  /**
   * FULL dish list for a restaurant — the owner view. Public route, but the
   * storefront renders `GET /restaurants/:id` instead; this returns items in
   * ANY availability (drafts included), sorted category/name like the server.
   */
  listRestaurantMenu: (restaurantId: string) =>
    request<MenuItem[]>(`/restaurants/${restaurantId}/menu`),
  /** POST /restaurants/:restaurantId/menu — ownership enforced server-side. */
  createMenuItem: (accessToken: string, restaurantId: string, input: MenuItemInput) =>
    request<MenuItem>(`/restaurants/${restaurantId}/menu`, {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify(input),
    }),
  /** PATCH /menu/items/:id — only present keys change; availability lives on its own route. */
  updateMenuItem: (accessToken: string, itemId: string, patchBody: Partial<MenuItemInput>) =>
    request<MenuItem>(`/menu/items/${itemId}`, {
      method: 'PATCH',
      headers: bearer(accessToken),
      body: JSON.stringify(patchBody),
    }),
  /** Create a five-minute direct-to-object-storage PUT for an existing dish. */
  createMenuImageUpload: (
    accessToken: string,
    itemId: string,
    input: { contentType: string; sizeBytes: number },
  ) =>
    request<MenuImageUpload>(`/menu/items/${itemId}/image-upload`, {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify(input),
    }),
  /** PATCH /menu/items/:id/availability — first-class toggle. */
  setMenuItemAvailability: (accessToken: string, itemId: string, isAvailable: boolean) =>
    request<MenuItem>(`/menu/items/${itemId}/availability`, {
      method: 'PATCH',
      headers: bearer(accessToken),
      body: JSON.stringify({ isAvailable }),
    }),
  /**
   * DELETE /menu/items/:id — hard delete. Past orders keep name/price
   * snapshots (order_items FK is ON DELETE SET NULL), so history stays readable.
   */
  deleteMenuItem: (accessToken: string, itemId: string) =>
    request<MenuItem>(`/menu/items/${itemId}`, { method: 'DELETE', headers: bearer(accessToken) }),

  // --- customer favorites (hearts) ---
  /**
   * Every dish the signed-in customer hearted, newest first. `total` is the
   * row count; the heart button on menus and the /favorites page both derive
   * their state from one fetch.
   */
  listMyFavorites: (accessToken: string) =>
    request<{ items: FavoriteDish[]; total: number }>('/users/me/favorites', {
      headers: bearer(accessToken),
    }),
  /**
   * Heart a dish. Idempotent server-side: an existing favorite comes back
   * `created:false` with HTTP 200, so retries from a flaky client are safe.
   * Unknown dish -> 404.
   */
  addFavorite: (accessToken: string, menuItemId: string) =>
    request<{ created: boolean; item: FavoriteDish }>('/users/me/favorites', {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify({ menuItemId }),
    }),
  /** Un-heart. Idempotent too (`removed:false` when it wasn't favorited). */
  removeFavorite: (accessToken: string, menuItemId: string) =>
    request<{ removed: boolean }>(`/users/me/favorites/${menuItemId}`, {
      method: 'DELETE',
      headers: bearer(accessToken),
    }),

  // --- payments (Phase 5 web pay button; Phase 15 magic-link money rung) ---
  /**
   * Create-or-replay a payment intent for an order. Normally JWT-authenticated;
   * on a GUEST order the receipt page can present the magic-link `rt` token
   * INSTEAD of an access token (one-click pay from the order email) — pass
   * `accessToken: null` + `receiptToken`. Amounts are snapshotted server-side.
   * Idempotent while a pending attempt is live (same row comes back); a
   * succeeded attempt answers 409 ORDER_ALREADY_PAID; a failed row is terminal
   * — calling again starts a NEW attempt. `clientSecret` rides along only on a
   * fresh intent; the mock gateway has no client-side confirmation, so the UI
   * ignores it. Every ladder denial is the API's canonical 404.
   */
  createPayment: (accessToken: string | null, orderId: string, receiptToken?: string) => {
    const qs = new URLSearchParams();
    if (receiptToken) qs.set('rt', receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaymentAttempt & { clientSecret: string | null }>(`/payments${suffix}`, {
      method: 'POST',
      headers: accessToken ? bearer(accessToken) : undefined,
      body: JSON.stringify({ orderId }),
    });
  },
  /** Settle a pending intent. The mock answers synchronously: succeeded or failed.
   *  `receiptToken` is the guest magic-link rung (accessToken null with rt set). */
  capturePayment: (accessToken: string | null, paymentId: string, receiptToken?: string) => {
    const qs = new URLSearchParams();
    if (receiptToken) qs.set('rt', receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaymentAttempt>(`/payments/${paymentId}/capture${suffix}`, {
      method: 'POST',
      headers: accessToken ? bearer(accessToken) : undefined,
    });
  },
  /** Every payment attempt for one order, newest first. Owner-or-guest-payer
   *  bearer rules, or the guest magic-link rung via `receiptToken`. */
  listOrderPayments: (accessToken: string | null, orderId: string, receiptToken?: string) => {
    const qs = new URLSearchParams();
    if (receiptToken) qs.set('rt', receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaymentAttempt[]>(`/orders/${orderId}/payments${suffix}`, {
      headers: accessToken ? bearer(accessToken) : undefined,
    });
  },
  /**
   * Per-refund audit trail of one payment, oldest first (Phase 38 #4).
   * Rides the receipt ladder: the customer bearer unlocks their own order,
   * the guest magic-link `rt` unlocks its own (guest) order — mirroring
   * listOrderPayments above. A never-refunded payment reads as [] (data,
   * not an error); ladder denials are the API's canonical 404.
   */
  listPaymentRefunds: (accessToken: string | null, paymentId: string, receiptToken?: string) => {
    const qs = new URLSearchParams();
    if (receiptToken) qs.set('rt', receiptToken);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaymentRefundEntry[]>(`/payments/${paymentId}/refunds${suffix}`, {
      headers: accessToken ? bearer(accessToken) : undefined,
    });
  },

  // --- browser push notifications ---
  /** Public capability probe: the VAPID public key is safe browser input. */
  getPushConfig: () => request<PushConfig>('/notifications/push/config'),
  /** Register or refresh this browser endpoint for the current JWT subject. */
  savePushSubscription: (accessToken: string, subscription: PushSubscriptionInput) =>
    request<{ subscribed: true }>('/notifications/push/subscriptions', {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify(subscription),
    }),
  /** User-scoped and idempotent; the browser endpoint alone is the lookup key. */
  removePushSubscription: (accessToken: string, endpoint: string) =>
    request<{ removed: boolean }>('/notifications/push/subscriptions', {
      method: 'DELETE',
      headers: bearer(accessToken),
      body: JSON.stringify({ endpoint }),
    }),

  // --- per-user notification channels (API shipped session 130; surface session 131) ---
  /**
   * Current channel toggles (`GET /users/me/notification-settings`).
   * Defaults both ON; a 404 only happens if the account row vanished.
   */
  getNotificationSettings: (accessToken: string) =>
    request<NotificationSettings>('/users/me/notification-settings', {
      headers: bearer(accessToken),
    }),
  /**
   * Flip one or both channels (`PATCH /users/me/notification-settings`).
   * Strict JSON booleans — 0/"false"/null are 400 and an empty patch 400s;
   * the answer is the re-read persisted state (both flags), so a partial
   * patch still refreshes the full local copy.
   */
  updateNotificationSettings: (accessToken: string, patch: Partial<NotificationSettings>) =>
    request<NotificationSettings>('/users/me/notification-settings', {
      method: 'PATCH',
      headers: bearer(accessToken),
      body: JSON.stringify(patch),
    }),

  // --- GDPR self-service (API shipped session 63; this is the in-app surface) ---
  /**
   * Full personal-data export (`GET /users/me/export`). The payload is an
   * explicit server-side allowlist (schemaVersion 1): profile, addresses,
   * favorites, orders, payments, reviews, owned restaurants, driver work,
   * refund ledger, session metadata, push endpoints. Password hashes, token
   * material and client secrets can never appear in it.
   */
  exportMe: (accessToken: string) =>
    request<AccountExport>('/users/me/export', { headers: bearer(accessToken) }),
  /**
   * Irreversible account deletion (`DELETE /users/me`, 200). Requires the
   * CURRENT password and the exact confirmation string 'DELETE'. The server
   * anonymizes retained order snapshots, detaches owned restaurants and
   * cascades every refresh session — callers must clear local state too.
   */
  deleteMe: (accessToken: string, payload: { password: string; confirmation: 'DELETE' }) =>
    request<AccountDeleteResult>('/users/me', {
      method: 'DELETE',
      headers: bearer(accessToken),
      body: JSON.stringify(payload),
    }),

  // --- customer delivery address book ---
  /** The signed-in customer's saved addresses: default first, oldest added next. */
  listMyAddresses: (accessToken: string) =>
    request<{ items: DeliveryAddress[]; total: number }>('/users/me/addresses', {
      headers: bearer(accessToken),
    }),
  /** Save an address. First row is forced default server-side; book capped at 10 (400 when full). */
  createAddress: (accessToken: string, input: DeliveryAddressInput) =>
    request<{ item: DeliveryAddress }>('/users/me/addresses', {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify(input),
    }),
  /** Edit text fields only — the default flag moves via setDefaultAddress. */
  updateAddress: (accessToken: string, id: string, patch: Partial<DeliveryAddressInput>) =>
    request<{ item: DeliveryAddress }>(`/users/me/addresses/${id}`, {
      method: 'PATCH',
      headers: bearer(accessToken),
      body: JSON.stringify(patch),
    }),
  /** Delete. Idempotent `{removed}`; removing the default auto-promotes the oldest survivor. */
  deleteAddress: (accessToken: string, id: string) =>
    request<{ removed: boolean; promotedDefaultId?: string }>(
      `/users/me/addresses/${id}`,
      { method: 'DELETE', headers: bearer(accessToken) },
    ),
  /** Promote one address to default. Idempotent (`alreadyDefault:true`). */
  setDefaultAddress: (accessToken: string, id: string) =>
    request<{ alreadyDefault: boolean; item: DeliveryAddress }>(
      `/users/me/addresses/${id}/default`,
      { method: 'POST', headers: bearer(accessToken) },
    ),

  // --- customer reviews (Phase 3) ---
  /**
   * Review one of YOUR completed orders. 400 unless the order is completed,
   * 404 for unknown/foreign orders, 409 when already reviewed. The response
   * carries the recomputed restaurant rating — clients never write it.
   */
  createReview: (accessToken: string, payload: { orderId: string; rating: number; comment?: string | null }) =>
    request<{ review: ReviewRow; restaurant: RestaurantRating }>('/reviews', {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify(payload),
    }),
  /** Every review the signed-in customer wrote, newest first. */
  listMyReviews: (accessToken: string) =>
    request<{ items: ReviewRow[]; total: number }>('/reviews/my', {
      headers: bearer(accessToken),
    }),
  /** Edit own review (rating and/or comment; `comment: null` clears text). */
  updateReview: (accessToken: string, id: string, patch: { rating?: number; comment?: string | null }) =>
    request<{ review: ReviewRow; restaurant: RestaurantRating }>(`/reviews/${id}`, {
      method: 'PATCH',
      headers: bearer(accessToken),
      body: JSON.stringify(patch),
    }),
  /** Delete own review. Idempotent: unknown/foreign ids answer `removed:false`. */
  deleteReview: (accessToken: string, id: string) =>
    request<{ removed: boolean; restaurant?: RestaurantRating }>(`/reviews/${id}`, {
      method: 'DELETE',
      headers: bearer(accessToken),
    }),
  /** Public review feed for one restaurant (server-side rating included). */
  listRestaurantReviews: (
    restaurantId: string,
    params: { page?: number; limit?: number } = {},
  ) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<RestaurantReviewsPage>(`/restaurants/${restaurantId}/reviews${suffix}`);
  },
  /**
   * Owner/ADMIN sets or REPLACES the one public reply thread on a review
   * (session 101 API; composer shipped session 102). Response carries the
   * fresh row only — a reply never moves stars, so there is deliberately
   * no rating aggregate in the payload. Blank text 400s at the service.
   */
  setReviewReply: (accessToken: string, reviewId: string, reply: string) =>
    request<{ review: ReviewRow }>(`/reviews/${reviewId}/reply`, {
      method: 'PATCH',
      body: JSON.stringify({ reply }),
      headers: bearer(accessToken),
    }),
  /** Owner/ADMIN clears the reply thread. Idempotent: 200 even when nothing was there. */
  clearReviewReply: (accessToken: string, reviewId: string) =>
    request<{ review: ReviewRow }>(`/reviews/${reviewId}/reply`, {
      method: 'DELETE',
      headers: bearer(accessToken),
    }),

  // --- auth ---
  register: (input: RegisterInput) =>
    request<Session>('/auth/register', { method: 'POST', body: JSON.stringify(input) }),
  login: (email: string, password: string) =>
    request<Session>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  /** Rotate the refresh token for a brand-new session (old token is single-use). */
  refresh: (refreshToken: string) =>
    request<Session>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
  me: (accessToken: string) => request<SafeUser>('/auth/me', { headers: bearer(accessToken) }),
  logout: (accessToken: string, refreshToken: string) =>
    request<{ success: boolean; revoked_sessions: number }>('/auth/logout', {
      method: 'POST',
      headers: bearer(accessToken),
      body: JSON.stringify({ refresh_token: refreshToken }),
    }),
};

export function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Compact receipt-style option labels: ONE row per group, choices comma-
 * joined in array order ("Add-ons: Extra egg, Chicken satay (3 pcs)").
 * Shared by cart lines, the checkout summary, the switch modal and order
 * receipts so every surface reads the same snapshot array the same way
 * (session 66 — per-choice rows used to repeat the group name).
 */
export function optionRowLabels(
  rows: Array<{ groupName: string; choiceName: string }>,
): string[] {
  const byGroup = new Map<string, string[]>();
  for (const r of rows) {
    const list = byGroup.get(r.groupName);
    if (list) list.push(r.choiceName);
    else byGroup.set(r.groupName, [r.choiceName]);
  }
  return [...byGroup.entries()].map(([group, names]) => `${group}: ${names.join(', ')}`);
}

/**
 * Dollar string -> integer cents WITHOUT float math ("12", "12.5", "12.50"),
 * mirroring the API's priceCents bounds (1 … 10_000_000). Returns null for
 * anything the server would reject — the server stays the authority; this is
 * only for fast client feedback.
 */
export function parseMoneyToCents(raw: string): number | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return cents >= 1 && cents <= 10000000 ? cents : null;
}

/** Integer cents -> form input value ("1250" -> "12.50"). */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

