import { z } from "zod";
import { researchRunSchema } from "./agents.js";
import { tickerSchema, utcTimestampSchema } from "./common.js";
import { catalystEventBasisSchema, catalystFreshnessSchema } from "./candidate.js";
import { sourceDocumentSchema } from "./documents.js";
import {
  candidateDirectionSchema,
  sessionWindowSchema,
  verificationStatusSchema,
} from "./enums.js";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const latestResearchRunResponseSchema = z.object({
  run: researchRunSchema.nullable(),
});

export const researchRunListResponseSchema = z.object({
  items: z.array(researchRunSchema),
});

export const createResearchRunRequestSchema = z.object({
  sector: z.string().min(1).optional().default("Information Technology"),
  session_window: sessionWindowSchema.optional(),
});
export type CreateResearchRunRequest = z.infer<typeof createResearchRunRequestSchema>;

export const createResearchRunResponseSchema = researchRunSchema;
export type CreateResearchRunResponse = z.infer<typeof createResearchRunResponseSchema>;

export const sourceDocumentListResponseSchema = z.object({
  items: z.array(sourceDocumentSchema),
});

/**
 * Catalyst age fields. `catalyst_event_at` is the best-known date of the event
 * itself, not the article date; `catalyst_event_basis` says how it was dated.
 */
const catalystAgeFields = {
  catalyst_event_at: z.string().nullable().optional(),
  catalyst_event_source_url: z.string().nullable().optional(),
  catalyst_event_basis: catalystEventBasisSchema.nullable().optional(),
  catalyst_age_sessions: z.number().int().nullable().optional(),
  catalyst_freshness: catalystFreshnessSchema.nullable().optional(),
  catalyst_age_label: z.string().nullable().optional(),
};
export const candidateReportSummarySchema = z.object({
  research_run_id: z.string().uuid(),
  ticker: z.string().min(1),
  sector: z.string().nullable(),
  agent_name: z.string().min(1),
  prompt_version: z.string().min(1),
  model_provider: z.string().min(1),
  confidence_score: z.number().int().nullable(),
  created_at_utc: z.string().min(1),
  // Extended fields (optional, from outputJson if available)
  company_name: z.string().nullable().optional(),
  direction: candidateDirectionSchema.nullable().optional(),
  horizon: z.string().nullable().optional(),
  catalyst_summary: z.string().nullable().optional(),
  catalyst_verified: z.boolean().nullable().optional(),
  ...catalystAgeFields,
  catalyst_verification_status: verificationStatusSchema.nullable().optional(),
  why_not_to_trade: z.string().nullable().optional(),
  score_total: z.number().nullable().optional(),
  setup_type: z.string().min(1).nullable().optional(),
});

export const candidateListResponseSchema = z.object({
  items: z.array(candidateReportSummarySchema),
  run_id: z.string().uuid().nullable(),
});

export const latestResearchRunWithCandidatesResponseSchema = z.object({
  run: researchRunSchema.nullable(),
  items: z.array(candidateReportSummarySchema),
});

/**
 * Stored universe rows for one research run (GET /v1/research-runs/:id/universe).
 * `stored` is false when the run has no universe rows persisted, so the UI can
 * say so instead of inventing a scanned list.
 */
export const researchRunUniverseMemberSchema = z.object({
  ticker: z.string().min(1),
  security_name: z.string().nullable(),
  sector: z.string().min(1),
  eligible: z.boolean(),
  exclusion_reason: z.string().nullable(),
});
export type ResearchRunUniverseMember = z.infer<typeof researchRunUniverseMemberSchema>;

export const researchRunUniverseResponseSchema = z.object({
  run_id: z.string().uuid(),
  run_sector: z.string().nullable(),
  stored: z.boolean(),
  items: z.array(researchRunUniverseMemberSchema),
});
export type ResearchRunUniverseResponse = z.infer<typeof researchRunUniverseResponseSchema>;

export const triggerSectorScoutRequestSchema = z.object({
  sector: z.string().min(1),
  direction: z.enum(["long", "short"]),
  max_candidates: z.number().int().positive().default(10),
});
export type TriggerSectorScoutRequest = z.infer<typeof triggerSectorScoutRequestSchema>;

export const triggerSectorScoutResponseSchema = z.object({
  job_id: z.string().min(1),
  queue_name: z.string().min(1),
  enqueued_at: z.number().int(),
});
export type TriggerSectorScoutResponse = z.infer<
  typeof triggerSectorScoutResponseSchema
>;

export const queueStatusSchema = z.object({
  queue_name: z.string().min(1),
  waiting: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
});
export type QueueStatus = z.infer<typeof queueStatusSchema>;

export const queuesStatusResponseSchema = z.object({
  queues: z.array(queueStatusSchema),
  timestamp: z.string().min(1),
});
export type QueuesStatusResponse = z.infer<typeof queuesStatusResponseSchema>;

// Phase 6: Catalyst verification
export const triggerVerifyCatalystRequestSchema = z.object({
  candidate_ids: z.array(z.string().uuid()).optional(), // If omitted, verify all candidates
});
export type TriggerVerifyCatalystRequest = z.infer<
  typeof triggerVerifyCatalystRequestSchema
>;

export const triggerJobResponseSchema = z.object({
  job_ids: z.array(z.string().min(1)),
  queue_name: z.string().min(1),
  enqueued_at: z.number().int(),
});
export type TriggerJobResponse = z.infer<typeof triggerJobResponseSchema>;

// Phase 6: Analysis agents
export const triggerAnalysisRequestSchema = z.object({
  candidate_ids: z.array(z.string().uuid()).optional(), // If omitted, analyze all verified candidates
});
export type TriggerAnalysisRequest = z.infer<typeof triggerAnalysisRequestSchema>;

// Phase 6: Trade plan summary
export const tradePlanSummarySchema = z.object({
  id: z.string().uuid(),
  research_run_id: z.string().uuid(),
  ticker: z.string().min(1),
  classification: z.string().min(1),
  horizon: z.string().min(1),
  entry_trigger: z.string().min(1),
  entry_low: z.number().nullable(),
  entry_high: z.number().nullable(),
  stop_price: z.number().nullable(),
  target1: z.number().nullable(),
  target2: z.number().nullable(),
  reward_risk: z.number().nullable(),
  status: z.string().min(1),
  created_at_utc: z.string().min(1),
});

export const tradePlanListResponseSchema = z.object({
  items: z.array(tradePlanSummarySchema),
  run_id: z.string().uuid(),
});

// Phase 8: Alert schemas
export const alertSummarySchema = z.object({
  id: z.string().uuid(),
  research_run_id: z.string().uuid().nullable(),
  ticker: z.string().nullable(),
  alert_type: z.enum([
    "research_complete",
    "high_conviction_signal",
    "risk_threshold_breach",
    "trade_executed",
  ]),
  severity: z.enum(["info", "warning", "critical"]),
  message: z.string().min(1),
  delivery_status: z.enum([
    "queued",
    "suppressed_by_kill_switch",
    "delivered",
    "failed",
    "dry_run",
  ]),
  delivery_attempts: z.number().int().nonnegative(),
  last_delivery_attempt_utc: z.string().nullable(),
  delivered_at_utc: z.string().nullable(),
  failure_reason: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
  created_at_utc: z.string().min(1),
});
export type AlertSummary = z.infer<typeof alertSummarySchema>;

export const alertListResponseSchema = z.object({
  items: z.array(alertSummarySchema),
});
export type AlertListResponse = z.infer<typeof alertListResponseSchema>;

export const alertResponseSchema = alertSummarySchema;
export type AlertResponse = z.infer<typeof alertResponseSchema>;

export const createAlertRequestSchema = z.object({
  alert_type: z.enum([
    "research_complete",
    "high_conviction_signal",
    "risk_threshold_breach",
    "trade_executed",
  ]),
  severity: z.enum(["info", "warning", "critical"]).default("info"),
  message: z.string().min(1).max(1000),
  ticker: z.string().optional(),
});
export type CreateAlertRequest = z.infer<typeof createAlertRequestSchema>;

export const createAlertResponseSchema = z.object({
  job_id: z.string().min(1),
  queued: z.boolean(),
  message: z.string().min(1),
});
export type CreateAlertResponse = z.infer<typeof createAlertResponseSchema>;

export const pickOutcomeStatusSchema = z.enum([
  "measured",
  "INSUFFICIENT_EVIDENCE",
  "NO_TRADE",
]);
export type PickOutcomeStatus = z.infer<typeof pickOutcomeStatusSchema>;

/**
 * One orchestrator trade plan with a measured outcome from stored daily bars.
 * `return_pct` is null unless `outcome_status` is `measured`.
 */
export const pickPerformanceSchema = z.object({
  trade_plan_id: z.string().uuid(),
  research_run_id: z.string().uuid(),
  ticker: z.string().min(1),
  sector: z.string().nullable(),
  classification: z.string().min(1),
  horizon: z.string().min(1),
  plan_status: z.string().min(1),
  plan_created_at_utc: utcTimestampSchema,
  run_as_of_utc: utcTimestampSchema,
  entry_low: z.number().nullable(),
  entry_high: z.number().nullable(),
  stop_price: z.number().nullable(),
  target1: z.number().nullable(),
  reward_risk: z.number().nullable(),
  outcome_status: pickOutcomeStatusSchema,
  outcome_reason: z.string().min(1),
  entry_reference: z.number().nullable(),
  last_close: z.number().nullable(),
  last_bar_utc: utcTimestampSchema.nullable(),
  sessions_observed: z.number().int().nonnegative().nullable(),
  return_pct: z.number().finite().nullable(),
  target1_touched: z.boolean().nullable(),
  stop_touched: z.boolean().nullable(),
  evaluation_horizon_sessions: z.array(z.number().int().nonnegative()),
});
export type PickPerformance = z.infer<typeof pickPerformanceSchema>;

export const pickPerformanceSummarySchema = z.object({
  plan_count: z.number().int().nonnegative(),
  measured_count: z.number().int().nonnegative(),
  insufficient_evidence_count: z.number().int().nonnegative(),
  no_trade_count: z.number().int().nonnegative(),
  average_measured_return_pct: z.number().finite().nullable(),
});
export type PickPerformanceSummary = z.infer<typeof pickPerformanceSummarySchema>;

export const pickPerformanceListResponseSchema = z.object({
  items: z.array(pickPerformanceSchema),
  summary: pickPerformanceSummarySchema,
  data_notes: z.array(z.string().min(1)),
  as_of_utc: utcTimestampSchema,
});
export type PickPerformanceListResponse = z.infer<
  typeof pickPerformanceListResponseSchema
>;

const nullableFinite = z.number().finite().nullable();

export const tickerBarPointSchema = z.object({
  time_utc: z.string().min(1),
  trading_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  open: z.number().finite(),
  high: z.number().finite(),
  low: z.number().finite(),
  close: z.number().finite(),
  volume: z.number().finite(),
  vwap: nullableFinite,
  pick_marker: z.enum(["entry", "report"]).nullable(),
});
export type TickerBarPoint = z.infer<typeof tickerBarPointSchema>;

export const tickerPickSchema = z.object({
  id: z.string().uuid(),
  research_run_id: z.string().uuid().nullable(),
  agent_name: z.string().min(1).nullable(),
  report_date_utc: z.string().min(1),
  session_window: sessionWindowSchema.nullable(),
  direction: candidateDirectionSchema.nullable(),
  setup_type: z.string().nullable(),
  catalyst_summary: z.string().nullable(),
  ...catalystAgeFields,
  why_not_to_trade: z.string().nullable(),
  verified_facts: z.array(z.string()),
  confidence_score: z.number().int().nullable(),
  grading: z
    .object({
      direction: z.string().min(1),
      setup_type: z.string().min(1),
      entry_price: nullableFinite,
      entry_date_utc: z.string().nullable(),
      day1_return_pct: nullableFinite,
      day1_hit: z.boolean().nullable(),
      day5_return_pct: nullableFinite,
      day5_hit: z.boolean().nullable(),
    })
    .nullable(),
});
export type TickerPick = z.infer<typeof tickerPickSchema>;

/**
 * Aggregated desk view for one symbol (GET /v1/tickers/:symbol).
 * Numeric stats stay null when the desk has not stored them.
 */
export const tickerDetailResponseSchema = z.object({
  symbol: tickerSchema,
  company: z.object({
    security_name: z.string().nullable(),
    sector: z.string().nullable(),
    industry_group: z.string().nullable(),
    otc: z.boolean(),
  }),
  price: z.object({
    last: nullableFinite,
    bid: nullableFinite,
    ask: nullableFinite,
    quote_time_utc: z.string().nullable(),
    day_change_pct: nullableFinite,
    day_change_source: z.enum(["prior_daily_close", "latest_report"]).nullable(),
    as_of_utc: z.string().nullable(),
  }),
  stats: z.object({
    market_cap: nullableFinite,
    float_shares: nullableFinite,
    latest_volume: nullableFinite,
    avg_dollar_volume_20d: nullableFinite,
    relative_volume: nullableFinite,
    short_interest_pct_float: nullableFinite,
    days_to_cover: nullableFinite,
    shares_outstanding_trend: z.string().nullable(),
  }),
  scorecard: z
    .object({
      picks_count: z.number().int().nonnegative(),
      day1_hit_rate: nullableFinite,
      day1_avg_return: nullableFinite,
      day5_hit_rate: nullableFinite,
      day5_avg_return: nullableFinite,
    })
    .nullable(),
  picks: z.array(tickerPickSchema),
  daily_bars: z.array(tickerBarPointSchema),
  intraday_bars: z.array(tickerBarPointSchema),
  news: z.array(
    z.object({
      id: z.string().uuid(),
      headline: z.string().min(1),
      url: z.string().min(1),
      published_at_utc: z.string().min(1),
      summary: z.string().nullable(),
    }),
  ),
  filings: z.array(
    z.object({
      id: z.string().uuid(),
      form_type: z.string().min(1),
      filed_at_utc: z.string().min(1),
      document_url: z.string().min(1),
      accession_number: z.string().min(1),
    }),
  ),
});
export type TickerDetailResponse = z.infer<typeof tickerDetailResponseSchema>;

export const setupEdgePostureSchema = z.enum(["edge", "weak", "flat", "thin"]);
export type SetupEdgePosture = z.infer<typeof setupEdgePostureSchema>;

export const setupScorecardRowSchema = z.object({
  setup_type: z.string().min(1),
  direction: z.string().min(1),
  count: z.number().int().nonnegative(),
  day5_count: z.number().int().nonnegative(),
  day1_hit_rate: nullableFinite,
  day1_avg_return: nullableFinite,
  day1_best: nullableFinite,
  day1_worst: nullableFinite,
  day5_hit_rate: nullableFinite,
  day5_avg_return: nullableFinite,
  day5_best: nullableFinite,
  day5_worst: nullableFinite,
  edge_score: nullableFinite,
  edge_posture: setupEdgePostureSchema,
});
export type SetupScorecardRow = z.infer<typeof setupScorecardRowSchema>;

export const setupScorecardResponseSchema = z.object({
  rolling_days: z.number().int().positive().nullable(),
  min_sample: z.number().int().positive(),
  items: z.array(setupScorecardRowSchema),
});
export type SetupScorecardResponse = z.infer<typeof setupScorecardResponseSchema>;

export const setupPickRowSchema = z.object({
  id: z.string().uuid(),
  ticker: z.string().min(1),
  setup_type: z.string().min(1),
  direction: z.string().min(1),
  report_date_utc: z.string().min(1),
  entry_price: nullableFinite,
  entry_date_utc: z.string().nullable(),
  day1_return_pct: nullableFinite,
  day1_hit: z.boolean().nullable(),
  day5_return_pct: nullableFinite,
  day5_hit: z.boolean().nullable(),
  /** Optional trailing-stop risk-managed exit (additive, display only). Null when not computed. */
  risk_exit_return_pct: nullableFinite.optional(),
  risk_exit_reason: z.enum(["stop", "max_hold"]).nullable().optional(),
  risk_exit_date_utc: z.string().nullable().optional(),
});
export type SetupPickRow = z.infer<typeof setupPickRowSchema>;

export const setupPicksResponseSchema = z.object({
  setup_type: z.string().min(1),
  direction: z.string().min(1),
  items: z.array(setupPickRowSchema),
});
export type SetupPicksResponse = z.infer<typeof setupPicksResponseSchema>;

export const paperEquityPointSchema = z.object({
  date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cumulative_pnl: z.number().finite(),
  equity: z.number().finite(),
});
export type PaperEquityPoint = z.infer<typeof paperEquityPointSchema>;

export const paperHorizonResultSchema = z.object({
  trade_count: z.number().int().nonnegative(),
  total_pnl: z.number().finite(),
  total_return_pct: nullableFinite,
  win_rate: nullableFinite,
  avg_win: nullableFinite,
  avg_loss: nullableFinite,
  max_drawdown: nullableFinite,
  max_drawdown_pct: nullableFinite,
  points: z.array(paperEquityPointSchema),
});
export type PaperHorizonResult = z.infer<typeof paperHorizonResultSchema>;

/** Starred symbols. `created_at_utc` is when the star was saved, in UTC. */
export const watchlistItemSchema = z.object({
  symbol: tickerSchema,
  created_at_utc: utcTimestampSchema,
});
export type WatchlistItem = z.infer<typeof watchlistItemSchema>;

export const watchlistListResponseSchema = z.object({
  items: z.array(watchlistItemSchema),
});
export type WatchlistListResponse = z.infer<typeof watchlistListResponseSchema>;

/** Accepts mixed case. Stored and returned symbols are uppercase. */
export const watchlistSymbolInputSchema = z.string().trim().toUpperCase().pipe(tickerSchema);

export const watchlistMutationRequestSchema = z.object({
  symbol: watchlistSymbolInputSchema,
});
export type WatchlistMutationRequest = z.infer<typeof watchlistMutationRequestSchema>;

export const watchlistMutationResponseSchema = z.discriminatedUnion("starred", [
  z.object({
    symbol: tickerSchema,
    starred: z.literal(true),
    created_at_utc: utcTimestampSchema,
  }),
  z.object({
    symbol: tickerSchema,
    starred: z.literal(false),
    created_at_utc: z.null(),
  }),
]);
export type WatchlistMutationResponse = z.infer<typeof watchlistMutationResponseSchema>;

/** Why a starred ticker was recorded again. Dashboard-only; never an outbound send. */
export const watchlistCatalystReasonSchema = z.enum([
  "new_setup",
  "earnings_or_news",
  "reappeared_in_picks",
]);
export type WatchlistCatalystReason = z.infer<typeof watchlistCatalystReasonSchema>;

export const watchlistCatalystAlertSchema = z.object({
  id: z.string().uuid(),
  symbol: tickerSchema,
  research_run_id: z.string().uuid().nullable(),
  candidate_report_id: z.string().uuid().nullable(),
  reason: watchlistCatalystReasonSchema,
  setup_type: z.string().nullable(),
  catalyst_summary: z.string().nullable(),
  session_date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  prior_session_date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  severity: z.enum(["info", "warning"]),
  message: z.string().min(1),
  created_at_utc: utcTimestampSchema,
});
export type WatchlistCatalystAlert = z.infer<typeof watchlistCatalystAlertSchema>;

export const watchlistCatalystAlertListResponseSchema = z.object({
  delivery: z.literal("dashboard_only"),
  items: z.array(watchlistCatalystAlertSchema),
});
export type WatchlistCatalystAlertListResponse = z.infer<
  typeof watchlistCatalystAlertListResponseSchema
>;

/**
 * Flat-notional paper backtest. `paper_only` is always true: this payload
 * never represents a live order.
 */
export const paperPerformanceResponseSchema = z.object({
  notional: z.number().positive(),
  paper_only: z.literal(true),
  d1: paperHorizonResultSchema,
  d5: paperHorizonResultSchema,
});
export type PaperPerformanceResponse = z.infer<typeof paperPerformanceResponseSchema>;

const digestPickSchema = z
  .object({
    ticker: z.string().min(1),
    company_name: z.string().nullable(),
    sector: z.string().nullable(),
    direction: z.string().min(1),
    side: z.enum(["long", "short"]),
    setup_type: z.string().nullable(),
    confidence_score: z.number().int().nullable(),
    catalyst_summary: z.string().nullable(),
    catalyst_event_at: z.string().nullable().optional(),
    catalyst_freshness: catalystFreshnessSchema.nullable().optional(),
    catalyst_age_label: z.string().nullable().optional(),
    session_window: z.string().nullable(),
    research_run_id: z.string().uuid(),
    reported_at_utc: z.string().datetime(),
    close_to_close_change_pct: nullableFinite,
  })
  .strict();

const digestMoverSchema = z
  .object({
    symbol: z.string().min(1),
    change_pct: z.number().finite(),
    prior_close: z.number().finite(),
    close: z.number().finite(),
    volume: nullableFinite,
    bar_time_utc: z.string().datetime(),
    trading_date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();

const digestSetupSchema = z
  .object({
    setup_type: z.string().min(1),
    direction: z.string().min(1),
    count: z.number().int().nonnegative(),
    day1_hit_rate: nullableFinite,
    day1_avg_return: nullableFinite,
    day5_hit_rate: nullableFinite,
    day5_avg_return: nullableFinite,
    edge_score: nullableFinite,
    edge_posture: z.enum(["edge", "weak", "flat", "thin"]),
  })
  .strict();

const digestCatalystSchema = z
  .object({
    ticker: z.string().min(1),
    catalyst: z.string().nullable(),
    source: z.enum(["candidate_report", "news"]).nullable(),
    published_at_utc: z.string().datetime().nullable(),
    url: z.string().nullable(),
  })
  .strict();

/**
 * Premarket digest body. `delivery` is dashboard-only: this payload has no
 * recipient and is not an outbound message.
 */
export const morningDigestBodySchema = z
  .object({
    built_at_utc: z.string().datetime(),
    as_of_utc: z.string().datetime(),
    session_date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    prior_session_date_et: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    delivery: z.literal("dashboard_only"),
    setup_rolling_days: z.number().int().positive(),
    mover_threshold_pct: z.number().finite(),
    longs: z.array(digestPickSchema),
    shorts: z.array(digestPickSchema),
    movers: z.array(digestMoverSchema),
    setup_performance: z.array(digestSetupSchema),
    starred_catalysts: z
      .object({
        note: z.string().nullable(),
        tickers: z.array(digestCatalystSchema),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type MorningDigestBody = z.infer<typeof morningDigestBodySchema>;

export const morningDigestResponseSchema = morningDigestBodySchema
  .extend({
    cache_status: z.enum(["hit", "miss", "bypass"]),
    stale: z.boolean(),
    cache_error: z.string().nullable(),
  })
  .strict();
export type MorningDigestResponse = z.infer<typeof morningDigestResponseSchema>;

