/**
 * Boot-time environment validation.
 *
 * ConfigModule.forRoot({ validate }) runs this BEFORE any module is
 * initialised.  If validation fails the process exits with a clear message
 * listing every missing/invalid variable — no silent fallbacks or cryptic
 * downstream errors.
 *
 * Usage: pass `validateEnv` to ConfigModule.forRoot({ validate: validateEnv }).
 */
import { plainToInstance } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsIn,
  IsInt,
  Min,
  Max,
  validateSync,
  IsUrl,
  IsEnum,
} from 'class-validator';

export enum LogLevel {
  Fatal = 'fatal',
  Error = 'error',
  Warn = 'warn',
  Info = 'info',
  Debug = 'debug',
  Trace = 'trace',
}

export class EnvVars {
  // ── Required ────────────────────────────────────────────────────────────
  @IsString()
  @IsNotEmpty({ message: 'DATABASE_URL must be set (postgresql://user:pass@host/db)' })
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty({ message: 'JWT_SECRET must be set to a strong secret' })
  JWT_SECRET!: string;

  // ── Optional with sensible defaults ─────────────────────────────────────
  @IsOptional()
  @IsString()
  JWT_ACCESS_TTL?: string;

  @IsOptional()
  @IsString()
  JWT_REFRESH_TTL?: string;

  @IsOptional()
  @IsEnum(LogLevel, {
    message: `LOG_LEVEL must be one of: ${Object.values(LogLevel).join(', ')}`,
  })
  LOG_LEVEL?: LogLevel;

  @IsOptional()
  @IsString()
  PORT?: string;

  @IsOptional()
  @IsString()
  PAYMENT_PROVIDER?: string;

  @IsOptional()
  @IsIn(['succeed', 'fail'], {
    message: 'MOCK_PAY_GATEWAY_MODE must be "succeed" or "fail"',
  })
  MOCK_PAY_GATEWAY_MODE?: string;

  @IsOptional()
  @IsIn(['succeed', 'fail'], {
    message: 'MOCK_REFUND_GATEWAY_MODE must be "succeed" or "fail"',
  })
  MOCK_REFUND_GATEWAY_MODE?: string;

  @IsOptional()
  @IsString()
  ORDER_CONFIRM_REQUIRES_PAYMENT?: string;

  @IsOptional()
  @IsString()
  STALE_ORDER_MINUTES?: string;

  @IsOptional()
  @IsString()
  STALE_ORDER_BATCH?: string;

  // ── SMTP (all optional — unset disables email) ───────────────────────────
  @IsOptional()
  @IsString()
  SMTP_HOST?: string;

  @IsOptional()
  @IsString()
  SMTP_PORT?: string;

  @IsOptional()
  @IsString()
  SMTP_USER?: string;

  @IsOptional()
  @IsString()
  SMTP_PASS?: string;

  @IsOptional()
  @IsString()
  SMTP_FROM?: string;

  @IsOptional()
  @IsString()
  SMTP_SECURE?: string;

  // Rig mode (live smokes / local dev): jsonTransport + MAIL_CAPTURED log
  // lines instead of real delivery. "fail" (session 134) is the
  // failing-transport arm: every send rejects and lands as a MAIL_FAILED
  // line + a mail telemetry failure. Parsed inside MailService; any other
  // value is inert, so a typo can only silence capture, never send mail.
  @IsOptional()
  @IsString()
  SMTP_JSON_CAPTURE?: string;

  // ── Magic-link receipt access (Phase 14 #5) ─────────────────────────────
  // Base URL embedded in the order emails' "View your order" link. Unset /
  // blank falls back to http://localhost:3000 (dev default, notifications
  // never die on a missing knob).
  @IsOptional()
  @IsString()
  WEB_PUBLIC_URL?: string;

  // Token lifetime in seconds. Garbage / non-positive -> 72h default;
  // parsed + clamped in orders/receipt-access.ts (never throws).
  @IsOptional()
  @IsString()
  RECEIPT_TOKEN_TTL_SEC?: string;

  // ── Web push (all optional — the complete triplet enables push) ──────────
  @IsOptional()
  @IsString()
  VAPID_SUBJECT?: string;

  @IsOptional()
  @IsString()
  VAPID_PUBLIC_KEY?: string;

  @IsOptional()
  @IsString()
  VAPID_PRIVATE_KEY?: string;

  // ── S3-compatible menu images (complete set enables presigned uploads) ───
  @IsOptional()
  @IsString()
  S3_ENDPOINT?: string;

  @IsOptional()
  @IsString()
  S3_REGION?: string;

  @IsOptional()
  @IsString()
  S3_BUCKET?: string;

  @IsOptional()
  @IsString()
  S3_ACCESS_KEY_ID?: string;

  @IsOptional()
  @IsString()
  S3_SECRET_ACCESS_KEY?: string;

  @IsOptional()
  @IsString()
  S3_PUBLIC_BASE_URL?: string;

  // ── Ops request metrics (optional) ───────────────────────────────────────
  // Seconds between periodic `event: "request_metrics"` pino fold lines.
  // '0' disables the fold (GET /admin/metrics still answers). Anything
  // unparseable falls back to 60 inside RequestMetricsService — it must
  // never crash boot (observability knob, not a money-integrity gate).
  @IsOptional()
  @IsString()
  METRICS_LOG_INTERVAL_SEC?: string;

  // ── Ops metrics durability (optional, session 89) ────────────────────────
  // Seconds between full-snapshot rows written to `metrics_snapshots`
  // (default 300; '0' disables persistence entirely — GET /admin/metrics
  // then reports durability.enabled=false + window=null and never touches
  // the DB). Garbage falls back, never crashes boot.
  @IsOptional()
  @IsString()
  METRICS_SNAPSHOT_INTERVAL_SEC?: string;

  // Snapshot rows older than this many seconds are pruned on every write
  // (default 86400 = 24 h). '0' is treated as garbage — a zero retention
  // would silently kill the window feature.
  @IsOptional()
  @IsString()
  METRICS_SNAPSHOT_RETENTION_SEC?: string;

  // ── Perf: public-read HTTP cache (optional, session 103) ─────────────────
  // Seconds a public browse read (GET /api/restaurants,
  // GET /api/restaurants/:id, GET /api/search — anonymous only) may be
  // served from the in-process ETag cache without touching the DB
  // (default 15; '0' disables the feature entirely). Garbage falls back
  // to the default — a perf knob must never crash boot.
  @IsOptional()
  @IsString()
  HTTP_CACHE_TTL_SEC?: string;

  // ── Ops alert thresholds (optional) ──────────────────────────────────────
  // Read ONCE at boot by RequestMetricsService, drive the SAME evaluator for
  // GET /admin/alerts and the `request_metrics` fold verdict (session 86).
  // Unset/garbage/negative falls back to the default per knob — an
  // observability typo must never crash boot. 0 is legal for both ceilings
  // (0.5 → 0 = "any 5xx alerts"; p95 0 = "alert on the histogram floor").
  @IsOptional()
  @IsString()
  ALERT_5XX_RATE_PCT_MAX?: string;

  @IsOptional()
  @IsString()
  ALERT_P95_MS_MAX?: string;

  // rate_limit_pressure ceiling (session 123) — guard-throttled 429 share
  // in percent (default 5, fires STRICTLY above, shares ALERT_MIN_REQUESTS
  // as the sample floor). 0 is legal ("any 429 alerts"); garbage/negative
  // falls back, never crash-boots.
  @IsOptional()
  @IsString()
  ALERT_RATE_LIMIT_PCT_MAX?: string;

  // Minimum total requests before the error_budget rule is evaluated
  // (default 50 — a lone 5xx on a fresh boot is noise, not an outage).
  @IsOptional()
  @IsString()
  ALERT_MIN_REQUESTS?: string;

  // snapshot_stale ceiling in seconds (session 109). Unset/garbage/0 means
  // "derive 2x METRICS_SNAPSHOT_INTERVAL_SEC at evaluation time" — this
  // knob only OVERRIDES the multiplier, it can never disable the rule.
  @IsOptional()
  @IsString()
  ALERT_SNAPSHOT_STALE_AFTER_SEC?: string;

  // restock_repair_backlog ceiling (Phase 14) — maximum cancelled orders
  // past the RESTOCK_REPAIR_GRACE_MINUTES window still awaiting stock
  // return before the rule fires. Default 0 = "any backlog alerts" (the
  // repair chain drains every orphan it can see; a non-empty backlog means
  // the scheduler is dead or capped). Fires STRICTLY above; garbage/
  // negative falls back, 0 is legal.
  @IsOptional()
  @IsString()
  ALERT_RESTOCK_BACKLOG_MAX?: string;

  // email_delivery_failure knobs (session 134): the rule evaluates the
  // registry's totals.mail (per-channel send attempts + failures).
  // ALERT_EMAIL_MIN_ATTEMPTS = small-sample floor (default 5; 0/garbage ->
  // default, same positive-int policy as ALERT_MIN_REQUESTS).
  // ALERT_EMAIL_FAILURE_PCT_MAX = failure-share ceiling in percent
  // (default 50, fires STRICTLY above; garbage/negative -> default, 0 is
  // legal = "any failed mail alerts"). Parsed in src/ops/alerts.ts.
  @IsOptional()
  @IsString()
  ALERT_EMAIL_MIN_ATTEMPTS?: string;

  @IsOptional()
  @IsString()
  ALERT_EMAIL_FAILURE_PCT_MAX?: string;

  // cache_saturation ceiling (session 139) — cumulative since-boot
  // public-read HTTP-cache store EVICTIONS tolerated before the rule
  // fires. Default 500 = a full store capacity (MAX_HTTP_CACHE_ENTRIES)
  // of overflow past the initial fill (evictions are pure overflow).
  // Fires STRICTLY above; garbage/negative/blank falls back, 0 is legal
  // = "any eviction alerts". Parsed in src/ops/alerts.ts.
  @IsOptional()
  @IsString()
  ALERT_CACHE_EVICTIONS_MAX?: string;

  // integrity_findings ceiling (session 164) — cross-table violations the
  // shared session-163 audit may count before the rule fires. Default 0 =
  // any confirmed violation alerts (the probes only report predicate-
  // proven corruption). Fires STRICTLY above; garbage/negative/blank falls
  // back, 0 is legal and IS the default. A report with BROKEN probes fires
  // the warning veto class regardless of this ceiling (a broken detector
  // never reads clean). Parsed in src/ops/alerts.ts.
  @IsOptional()
  @IsString()
  ALERT_INTEGRITY_MAX?: string;

  // pending_backlog knobs (Phase 26, session 202): ALERT_PENDING_AGE_MINUTES
  // is the age floor (minutes) for the early-warning count — pending orders
  // older than it count toward the backlog; default 20 sits BELOW the
  // STALE_ORDER_MINUTES sweep horizon so the page lands while orders are
  // still rescuable. ALERT_PENDING_BACKLOG_MAX is the rows ceiling (default
  // 3, fires STRICTLY above; 0 legal = "any aged pending alerts"). Both are
  // parsed in src/ops/alerts.ts (garbage falls back, never crash-boots).
  // PAIR invariant (Phase 27 #2): the resolved floor must stay STRICTLY
  // BELOW the resolved horizon — at/above it the sweep cancels the orders
  // before the rule can page, so PendingBacklogObserver logs exactly one
  // loud startup WARN naming both resolved values when the pair is inverted.
  @IsOptional()
  @IsString()
  ALERT_PENDING_AGE_MINUTES?: string;

  @IsOptional()
  @IsString()
  ALERT_PENDING_BACKLOG_MAX?: string;

  // crawl_coverage ceiling (Phase 39 #4): ALERT_CRAWL_COVERAGE_MAX is the
  // whole-restaurants ceiling the sitemap-blind-tail rule fires STRICTLY
  // above. Default = the DERIVED SITEMAP_WALK_CEILING mirrored from
  // apps/web/lib/sitemap-snapshot.ts by src/admin/sitemap-coverage.ts
  // (PAGE_LIMIT x MAX_PAGES = 2000 — the SITEMAP_LIST_TRUNCATED condition
  // itself). Tighten below it for early warning, to 0 to prove the chain;
  // garbage/negative/blank fall back (floor-0 rows policy, parsed in
  // src/ops/alerts.ts — never a crash-boot). No knob pair to guard: the
  // default IS the mirror, pinned by ops/load-test.contract.test.mjs.
  @IsOptional()
  @IsString()
  ALERT_CRAWL_COVERAGE_MAX?: string;

  // ── Rate limiting (all optional) ─────────────────────────────────────────
  @IsOptional()
  @IsString()
  RATE_LIMIT_AUTH_MAX?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_AUTH_WINDOW_SEC?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_ORDERS_MAX?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_ORDERS_WINDOW_SEC?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_PAYMENTS_MAX?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_PAYMENTS_WINDOW_SEC?: string;

  @IsOptional()
  @IsString()
  RATE_LIMIT_TRUST_PROXY?: string;
}

/**
 * Validates the raw process.env object against EnvVars.
 * Pass this to `ConfigModule.forRoot({ validate: validateEnv })`.
 * On failure throws with a human-readable list of all constraint violations.
 */
export function validateEnv(config: Record<string, unknown>): EnvVars {
  const validated = plainToInstance(EnvVars, config, {
    // Keep all keys — don't strip unknowns (we only validate the declared ones)
    excludeExtraneousValues: false,
  });

  const errors = validateSync(validated, {
    skipMissingProperties: false,
    stopAtFirstError: false,
  });

  if (errors.length > 0) {
    const messages = errors
      .map((e) => Object.values(e.constraints ?? {}).join('; '))
      .join('\n  ');
    throw new Error(
      `\n\nBoot-time configuration validation failed — fix these env vars before starting:\n\n  ${messages}\n`,
    );
  }

  return validated;
}
