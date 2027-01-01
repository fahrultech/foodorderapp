import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheCounter, MailChannel, RequestMetricsRegistry } from './request-metrics';
import { createRequestMetricsMiddleware } from './request-metrics.middleware';
import {
  AlertReport,
  AlertThresholds,
  CrawlCoverageInput,
  evaluateAlerts,
  IntegrityFindingsInput,
  PendingBacklogInput,
  resolveAlertThresholds,
  RestockBacklogInput,
  SnapshotFreshnessInput,
  summarizeAlerts,
} from '../../ops/alerts';

export const DEFAULT_METRICS_LOG_INTERVAL_SEC = 60;

/**
 * Env parsing for METRICS_LOG_INTERVAL_SEC:
 * - unset / empty → default 60 s
 * - `0` → periodic fold DISABLED (the ADMIN snapshot route still works;
 *   an operator who only wants pull-based reads opts out of the log line)
 * - negative / garbage → default (a typo must NEVER crash boot: this is an
 *   observability knob, not a money-integrity gate)
 */
export function resolveIntervalSec(raw: string | undefined | null): number {
  if (raw === undefined || raw === null || raw.trim() === '') return DEFAULT_METRICS_LOG_INTERVAL_SEC;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_METRICS_LOG_INTERVAL_SEC;
  return Math.floor(n);
}

/**
 * Nest wiring around the DI-free registry: owns the single in-process
 * instance the middleware records into and the ADMIN route reads from, and
 * folds a periodic aggregate snapshot into the SAME pino stream as the
 * access logs (`event: "request_metrics"`). The alerts loop reads either
 * the log lines or GET /admin/metrics — both come from one registry, so
 * they can never disagree.
 */
@Injectable()
export class RequestMetricsService implements OnModuleDestroy {
  readonly registry = new RequestMetricsRegistry();
  readonly intervalSec: number;
  /** Resolved ONCE at boot — thresholds are boot config, not hot-reloaded. */
  readonly alertThresholds: AlertThresholds;
  private readonly logger = new Logger(RequestMetricsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(config: ConfigService) {
    this.intervalSec = resolveIntervalSec(config.get<string>('METRICS_LOG_INTERVAL_SEC'));
    this.alertThresholds = resolveAlertThresholds({
      ALERT_5XX_RATE_PCT_MAX: config.get<string>('ALERT_5XX_RATE_PCT_MAX'),
      ALERT_P95_MS_MAX: config.get<string>('ALERT_P95_MS_MAX'),
      ALERT_RATE_LIMIT_PCT_MAX: config.get<string>('ALERT_RATE_LIMIT_PCT_MAX'),
      ALERT_MIN_REQUESTS: config.get<string>('ALERT_MIN_REQUESTS'),
      ALERT_SNAPSHOT_STALE_AFTER_SEC: config.get<string>('ALERT_SNAPSHOT_STALE_AFTER_SEC'),
      ALERT_RESTOCK_BACKLOG_MAX: config.get<string>('ALERT_RESTOCK_BACKLOG_MAX'),
      ALERT_EMAIL_MIN_ATTEMPTS: config.get<string>('ALERT_EMAIL_MIN_ATTEMPTS'),
      ALERT_EMAIL_FAILURE_PCT_MAX: config.get<string>('ALERT_EMAIL_FAILURE_PCT_MAX'),
      ALERT_CACHE_EVICTIONS_MAX: config.get<string>('ALERT_CACHE_EVICTIONS_MAX'),
      // Phase 20 (session 164): the per-key mapping must list EVERY knob —
      // the integration spec's sentinel probe fails CI if this is dropped.
      ALERT_INTEGRITY_MAX: config.get<string>('ALERT_INTEGRITY_MAX'),
      // Phase 26 (session 202): the pending_backlog rule's two knobs ride
      // the same map (the sentinel probe pins both).
      ALERT_PENDING_AGE_MINUTES: config.get<string>('ALERT_PENDING_AGE_MINUTES'),
      ALERT_PENDING_BACKLOG_MAX: config.get<string>('ALERT_PENDING_BACKLOG_MAX'),
      // Phase 39 #4: the crawl_coverage ceiling rides the same map (the
      // sentinel probe pins it — a dropped line makes the knob INERT).
      ALERT_CRAWL_COVERAGE_MAX: config.get<string>('ALERT_CRAWL_COVERAGE_MAX'),
    });
    if (this.intervalSec > 0) {
      this.timer = setInterval(() => this.logSnapshot(), this.intervalSec * 1000);
      // Never keep the event loop alive for a metrics heartbeat (tests, CLI shutdown).
      this.timer.unref();
    }
  }

  middleware(): (req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => void {
    return createRequestMetricsMiddleware(this.registry);
  }

  snapshot() {
    return this.registry.snapshot();
  }

  /**
   * Restaurant-scoped traffic view (session 98) behind
   * GET /restaurants/:id/metrics — reads ONLY that restaurant's bucket,
   * so it structurally cannot leak the global snapshot on an OWNER rung.
   */
  restaurantTraffic(restaurantId: string) {
    return this.registry.restaurantSnapshot(restaurantId);
  }

  /** Every minted restaurant bucket as a snapshot — the persistence feed. */
  restaurantEntries() {
    return this.registry.restaurantEntries();
  }

  /**
   * Mail-dimension fold (session 134) — the ONLY write path MailService
   * uses. Exposed as a method (not the raw registry) so notifications
   * cannot accidentally reach into request tallies.
   */
  recordMail(channel: MailChannel, ok: boolean): void {
    this.registry.recordMail(channel, ok);
  }

  /**
   * Cache-dimension fold (session 138) — the ONLY write path the public-read
   * cache layer uses. Exposed as a method (not the raw registry) so the
   * cache middleware cannot accidentally reach into request tallies.
   */
  recordCache(counter: CacheCounter): void {
    this.registry.recordCache(counter);
  }

  /**
   * Full alert report over the LIVE snapshot — the GET /admin/alerts route.
   * The optional `freshness` observation (session 109) powers the
   * snapshot_stale rule: the route supplies MetricsPersistenceService
   * .freshnessInput() so the pull consumers (admin, alert-scan) inherit it;
   * without an observation (the synchronous fold line below) the rule
   * reports an honest "not evaluated".
   * The optional `restock` observation (Phase 14) powers the
   * restock_repair_backlog rule the SAME way: RestockBacklogObserver.input()
   * from the pull route and the persisted-verdict tick; absent on the
   * synchronous fold line, which honestly reports the rule not-evaluated.
   * The optional `integrity` observation (session 164) powers the
   * integrity_findings rule identically: IntegrityFindingsObserver.input()
   * (the shared session-163 scan) from the pull route and the verdict tick;
   * absent on the synchronous fold line, which reports it not-evaluated.
   * The optional `pending` observation (Phase 26) powers the pending_backlog
   * rule the same way: PendingBacklogObserver.input() from the pull route
   * and the verdict tick; absent on the synchronous fold line, which reports
   * it not-evaluated.
   * The optional `crawl` observation (Phase 39 #4) powers the crawl_coverage
   * rule identically: CrawlCoverageObserver.input() from the pull route and
   * the verdict tick; absent on the synchronous fold line, which reports it
   * not-evaluated.
   */
  alerts(
    freshness?: SnapshotFreshnessInput | null,
    restock?: RestockBacklogInput | null,
    integrity?: IntegrityFindingsInput | null,
    pending?: PendingBacklogInput | null,
    crawl?: CrawlCoverageInput | null,
  ): AlertReport {
    return evaluateAlerts(
      this.registry.snapshot(),
      this.alertThresholds,
      freshness,
      restock,
      integrity,
      pending,
      crawl,
    );
  }

  logSnapshot(): void {
    // PinoLoggerService merges the plain-object param into the JSON fields,
    // so this lands as ONE structured line, same stream as access logs.
    // The compact `alerts` verdict (session 86) lets a log-based alerter
    // read the SAME rule engine as GET /admin/alerts — no second engine.
    // The five DB-backed-observation rules (snapshot_stale,
    // restock_repair_backlog, integrity_findings, pending_backlog and —
    // since Phase 39 #4 — crawl_coverage) honestly report not-evaluated
    // here — the fold line is synchronous and holds no connection
    // (session 164 carries the session-109/14 doctrine; Phase 26 extends
    // the same rule to the tenth, Phase 39 #4 to the eleventh).
    const metrics = this.registry.snapshot();
    const alerts = summarizeAlerts(evaluateAlerts(metrics, this.alertThresholds));
    this.logger.log('request metrics snapshot', { event: 'request_metrics', metrics, alerts });
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
