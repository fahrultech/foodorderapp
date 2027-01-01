import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiError } from '../common/swagger-response-models';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { UserRole } from '../users/user.entity';
import { AdminMetricsSnapshotResponse, AdminMetricsTrendResponse } from './admin-metrics.response';
import { AdminAlertsReportResponse, AdminAlertsHistoryResponse } from './admin-alerts.response';
import { AlertsHistoryQueryDto } from './dto/alerts-history-query.dto';
import { AdminOverviewResponse } from './admin.response';
import { CancelReasonRollupResponse } from '../common/swagger-response-models';
import { CancelReasonWindowDto } from '../orders/dto/cancel-reason-window.dto';
import { AdminIntegrityReportResponse } from './admin-integrity.response';
import { AdminService } from './admin.service';
import { IntegrityService } from './integrity.service';
import { RequestMetricsService } from '../common/metrics/request-metrics.service';
import { MetricsPersistenceService } from '../common/metrics/metrics-persistence.service';
import { AlertVerdictsService } from '../common/metrics/alert-verdicts.service';
import { RestockBacklogObserver } from '../common/metrics/restock-backlog.observer';
import { IntegrityFindingsObserver } from '../common/metrics/integrity-findings.observer';
import { CrawlCoverageObserver } from '../common/metrics/crawl-coverage.observer';
import { PendingBacklogObserver } from '../common/metrics/pending-backlog.observer';

@Controller('admin')
@ApiTags('admin')
export class AdminController {
  constructor(
    private readonly service: AdminService,
    private readonly metrics: RequestMetricsService,
    private readonly persistence: MetricsPersistenceService,
    private readonly verdicts: AlertVerdictsService,
    private readonly restockBacklog: RestockBacklogObserver,
    private readonly integrityFindings: IntegrityFindingsObserver,
    private readonly pendingBacklog: PendingBacklogObserver,
    private readonly crawlCoverage: CrawlCoverageObserver,
    private readonly integrityAudit: IntegrityService,
  ) {}

  @Get('overview')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Admin platform overview',
    description:
      'Read-only operational view: platform totals plus the newest users, restaurants and orders. Password hashes are never selected into the response. ADMIN only.',
  })
  @ApiOkResponse({ type: AdminOverviewResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  overview() {
    return this.service.overview();
  }

  @Get('metrics')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Request-metrics snapshot + durability window',
    description:
      'In-process per-route request counters, status-class tallies and duration histograms ' +
      '(cumulative since boot). The same numbers are folded into the pino log stream as ' +
      'periodic `event: "request_metrics"` lines. Route keys use matched templates, never ' +
      'concrete ids; `/api/health` is excluded. Rows and totals carry an additive `throttled` ' +
      'tally of GUARD-blocked 429s (session 123) — invisible on the scoped ' +
      'GET /restaurants/:id/metrics view by contract. Totals also carry an additive `mail` ' +
      'object — per-channel email send attempts + transport failures (session 134), likewise ' +
      'ADMIN-global-only. Totals additionally carry an additive `cache` object — public-read ' +
      'HTTP cache hits/stores/evictions/304-revalidations/eligible-misses (sessions 138+140), likewise ' +
      'ADMIN-global-only. Since session 89 the response ALSO carries ' +
      'additive `durability` (snapshot scheduler state + stored history from the ' +
      '`metrics_snapshots` table — survives restarts) and `window` (exact traffic since the ' +
      'newest same-boot snapshot; null until such a row exists, so a restart never inherits ' +
      'a false baseline). ADMIN only.',
  })
  @ApiOkResponse({ type: AdminMetricsSnapshotResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async metricsSnapshot() {
    return this.persistence.decorate(this.metrics.snapshot());
  }

  @Get('metrics/trend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Persisted p95 trend (windowed latency series)',
    description:
      'Session 178 (persisted p95 trends): one latency window per pair of ADJACENT same-boot rows in the ' +
      '`metrics_snapshots` table (bounded to the newest rows), so the p95 signal SURVIVES the restart that silently zeroes the in-process ' +
      'histogram the GET /admin/alerts rule reads. Each point carries the windowed global p95 estimate ' +
      '(nearest bound, null past the last bound), requests, span and the slowest windowed route ' +
      '(per-route p95 over the same delta histograms). `chronic` = the trailing TWO consecutive windows ' +
      'both STRICTLY above the server-resolved ALERT_P95_MS_MAX ceiling — the two-window bar the ' +
      'alert-scan side-read turns into an escalated page note (session-112 streak doctrine applied to ' +
      'windows). A boot boundary splits the series honestly (`pairSkipped`), an unreadable store degrades ' +
      'to `error=true` with 200 (dead smoke detector doctrine). Reads only, never writes. ADMIN only.',
  })
  @ApiOkResponse({ type: AdminMetricsTrendResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async metricsTrend() {
    return this.persistence.p95TrendView(this.metrics.alertThresholds.p95MsMax);
  }

  @Get('cancel-reasons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Platform cancel-reason rollup (windowed)',
    description:
      'Phase 26 #1: ONE batched GROUP BY over ALL CANCELLED orders whose cancelledAt falls inside the window (default 30 days, 1..365), across every restaurant. The same shape and ordering contract as the owner rung GET /restaurants/:id/orders/cancel-reasons; NULL code = no reason recorded, kept as its own honest bucket. Read-only. ADMIN only.',
  })
  @ApiOkResponse({ type: CancelReasonRollupResponse })
  @ApiError(400, 'days not an integer in 1..365.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async cancelReasons(@Query() query: CancelReasonWindowDto) {
    return this.service.cancelReasonRollup(query);
  }

  @Get('alerts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Current alert state',
    description:
      'The ops/alerts rule engine evaluated against the LIVE metrics snapshot: error_budget ' +
      '(5xx rate vs the 99.5% availability SLO), p95_latency (histogram estimate vs ceiling), ' +
      'route_key_overflow (cardinality-cap folding), snapshot_stale (the session-89 ' +
      'durability writer going silently dead — evaluated from a metrics_snapshots read, ' +
      'writer-disabled is exempt), rate_limit_pressure (guard-throttled 429 share over the ' +
      'same sample floor, ALERT_RATE_LIMIT_PCT_MAX), restock_repair_backlog (cancelled ' +
      'orders past the restock-repair grace still awaiting stock return, ALERT_RESTOCK_' +
      'BACKLOG_MAX; evaluated from an orphan count over the session-73 predicate) and ' +
      'email_delivery_failure (email transport failures as a share of attempted sends, ' +
      'ALERT_EMAIL_MIN_ATTEMPTS floor + ALERT_EMAIL_FAILURE_PCT_MAX ceiling — fully derived ' +
      'from the registry totals, so the fold line carries it too) and cache_saturation ' +
      '(public-read HTTP-cache store evictions past ALERT_CACHE_EVICTIONS_MAX, default 500 = ' +
      'a full store capacity of overflow — the zero-SQL promise degrading; registry-derived, ' +
      'warning severity) and integrity_findings (session 164: the shared session-163 ' +
      'cross-table audit rides the verdict — readable violations past ALERT_INTEGRITY_MAX ' +
      '(default 0 = any confirmed violation, error severity) fire, and a report with BROKEN ' +
      'probes fires the warning veto class because a broken detector never reads clean; ' +
      'evaluated from the same runIntegrityAudit the nightly cron runs) and pending_backlog ' +
      '(Phase 26: pending orders older than ALERT_PENDING_AGE_MINUTES (default 20, set BELOW ' +
      'the STALE_ORDER_MINUTES sweep horizon so the page lands while the orders are still ' +
      'rescuable), counted over the sweep-own candidate predicate, fire STRICTLY above ' +
      'ALERT_PENDING_BACKLOG_MAX (default 3 — a walk-away trickle is noise, a cluster is an ' +
      'intake jam); warning severity, evaluated from the same candidate count the stale sweep ' +
      'would drain) and crawl_coverage (Phase 39 #4: total restaurants STRICTLY above ' +
      'ALERT_CRAWL_COVERAGE_MAX (default = the mirrored sitemap walk bound, PAGE_LIMIT x ' +
      'MAX_PAGES = 2000 — literally the SITEMAP_LIST_TRUNCATED condition; tighten it to page ' +
      'BEFORE the crawl tail goes blind) fire — the same whole-fleet count the overview ' +
      'embeds as sitemap.totalRestaurants, so the /admin card and this verdict cannot ' +
      'disagree; warning severity: discoverability degrades, users lose nothing). ' +
      'Cumulative-since-boot ' +
      'totals inherited from GET /admin/metrics; the periodic `request_metrics` fold line ' +
      'carries the same verdict compactly (without the five DB-backed observations). ' +
      'ADMIN only.',
  })
  @ApiOkResponse({ type: AdminAlertsReportResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async alerts() {
    return this.metrics.alerts(
      await this.persistence.freshnessInput(),
      await this.restockBacklog.input(),
      await this.integrityFindings.input(),
      await this.pendingBacklog.input(),
      await this.crawlCoverage.input(),
    );
  }

  @Get('alerts/history')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Alert verdict history (time series)',
    description:
      'The persisted alert_verdicts series written by the metrics-snapshot tick (same ' +
      'METRICS_SNAPSHOT_INTERVAL_SEC / _RETENTION_SEC knobs — Phase 11 Ops): windowed rows ' +
      '(oldest-first, full stored report incl. per-rule observed/threshold/detail) plus the ' +
      'consecutive-alerting STREAK that also counts this read\'s LIVE verdict, which the ' +
      'alert-scan escalation gate consumes. Reads NEVER write (observer-exemption): polling ' +
      'cannot change the history. With durability disabled the series is honestly empty and ' +
      'the streak covers the live verdict alone. ADMIN only.',
  })
  @ApiOkResponse({ type: AdminAlertsHistoryResponse })
  @ApiError(400, 'windowSec/limit not integer or out of range.')
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async alertsHistory(@Query() query: AlertsHistoryQueryDto) {
    return this.verdicts.history(query);
  }

  @Get('integrity')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Cross-table integrity audit',
    description:
      'Runs the full invariant scanner LIVE on demand and returns the report: ' +
      'order_without_items, foreign_dish_line, promo_usage_without_order, ' +
      'terminal_status_without_timestamp, payment_without_order, ' +
      'review_off_non_completed, restock_marker_without_cancel, ' +
      'restock_backlog_overdue (INTEGRITY_RESTOCK_GRACE_MINUTES, default 120), ' +
      'order_total_mismatch and subtotal_mismatch (the create-time money ladder ' +
      're-derived from the rows). Every probe is SELECT-only. A probe that ' +
      'ERRORS answers count null and downgrades the whole report to status ' +
      '"broken" (HTTP stays 200 — the report IS the product; the scheduled ' +
      'ops/integrity-audit.sh turns the same status into exit codes 0/1/2). ' +
      'The nightly cron and this route share ONE implementation (src/ops/' +
      'integrity.ts), so an on-demand read can never drift from the schedule. ' +
      'ADMIN only.',
  })
  @ApiOkResponse({ type: AdminIntegrityReportResponse })
  @ApiError(401, 'Missing/invalid/expired access token.')
  @ApiError(403, 'Valid token but role is not ADMIN.')
  async integrity() {
    return this.integrityAudit.audit();
  }
}
