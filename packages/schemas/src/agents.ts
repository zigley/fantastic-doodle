import { z } from "zod";
import { sectorCandidateSchema } from "./candidate.js";
import {
  agentMetadataSchema,
  nullableFiniteNumberSchema,
  nullableScore0to100Schema,
  sourceEvidenceSchema,
  tickerSchema,
  utcTimestampSchema,
} from "./common.js";
import {
  classificationSchema,
  gicsSectorSchema,
  horizonSchema,
  noveltySchema,
  pricingAssessmentSchema,
  sessionWindowSchema,
  setupStatusSchema,
  verificationStatusSchema,
} from "./enums.js";

export const sectorScoutReportSchema = agentMetadataSchema.extend({
  sector: z.string().min(1),
  sector_benchmark: z.string().min(1),
  horizon: horizonSchema,
  sector_conditions: z.object({
    sector_trend: z.enum(["risk_on", "risk_off", "neutral", "mixed"]),
    benchmark_performance: z.record(z.unknown()),
    major_drivers: z.array(z.string()),
    key_upcoming_events: z.array(z.string()),
  }),
  top_upside_candidates: z.array(sectorCandidateSchema).max(5),
  top_downside_candidates: z.array(sectorCandidateSchema).max(5),
  excluded_or_rejected: z.array(
    z.object({
      ticker: tickerSchema,
      reason: z.string().min(1),
    }),
  ),
});
export type SectorScoutReport = z.infer<typeof sectorScoutReportSchema>;

export const catalystVerificationSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  verification_status: verificationStatusSchema,
  catalyst_type: z.string(),
  catalyst_materiality_0_100: nullableScore0to100Schema,
  novelty: noveltySchema,
  pricing_assessment: pricingAssessmentSchema,
  primary_source: sourceEvidenceSchema.nullable(),
  verified_facts: z.array(z.string()),
  inferences_allowed: z.array(z.string()),
  unverified_or_incorrect_claims: z.array(z.string()),
  conflicting_evidence: z.array(z.string()),
  source_quality_0_100: nullableScore0to100Schema,
  evidence_completeness_0_100: nullableScore0to100Schema,
  key_disconfirming_facts: z.array(z.string()),
  rejection_reason: z.string(),
  recommended_action: z.enum(["advance_to_analysis", "research_only", "reject"]),
});
export type CatalystVerification = z.infer<typeof catalystVerificationSchema>;

export const fundamentalReportSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  fundamental_assessment: z.enum([
    "supports_upside",
    "mixed",
    "supports_downside",
    "insufficient_evidence",
  ]),
  financial_quality_score_0_100: nullableScore0to100Schema,
  growth_score_0_100: nullableScore0to100Schema,
  profitability_score_0_100: nullableScore0to100Schema,
  cash_flow_score_0_100: nullableScore0to100Schema,
  balance_sheet_score_0_100: nullableScore0to100Schema,
  dilution_risk_score_0_100: nullableScore0to100Schema,
  valuation_context_score_0_100: nullableScore0to100Schema,
  financial_snapshot: z.object({
    revenue_trend: z.string(),
    margin_trend: z.string(),
    free_cash_flow_trend: z.string(),
    cash_and_equivalents: nullableFiniteNumberSchema,
    total_debt: nullableFiniteNumberSchema,
    maturity_or_refinancing_notes: z.string(),
    shares_outstanding_trend: z.string(),
    guidance_direction: z.string(),
  }),
  upside_supporting_facts: z.array(z.string()),
  downside_supporting_facts: z.array(z.string()),
  confirmed_dilution_or_financing_events: z.array(z.string()),
  financial_red_flags: z.array(z.string()),
  peer_context: z.array(z.string()),
  source_evidence: z.array(sourceEvidenceSchema),
  key_uncertainties: z.array(z.string()),
  recommended_action: z.enum(["advance", "caution", "reject", "research_only"]),
});
export type FundamentalReport = z.infer<typeof fundamentalReportSchema>;

export const technicalTradePlanSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  setup_status: setupStatusSchema,
  setup_type: z.string(),
  trade_horizon: horizonSchema,
  market_regime_compatibility: z.enum([
    "favorable",
    "neutral",
    "unfavorable",
    "unknown",
  ]),
  market_snapshot: z.object({
    last_price: nullableFiniteNumberSchema,
    day_change_pct: nullableFiniteNumberSchema,
    relative_volume: nullableFiniteNumberSchema,
    avg_dollar_volume_20d: nullableFiniteNumberSchema,
    bid_ask_spread_pct: nullableFiniteNumberSchema,
    atr_14: nullableFiniteNumberSchema,
    vwap: nullableFiniteNumberSchema,
    premarket_high: nullableFiniteNumberSchema,
    premarket_low: nullableFiniteNumberSchema,
    prior_day_high: nullableFiniteNumberSchema,
    prior_day_low: nullableFiniteNumberSchema,
    sector_relative_strength: nullableFiniteNumberSchema,
  }),
  levels: z.object({
    support_1: nullableFiniteNumberSchema,
    support_2: nullableFiniteNumberSchema,
    resistance_1: nullableFiniteNumberSchema,
    resistance_2: nullableFiniteNumberSchema,
  }),
  entry_plan: z.object({
    trigger: z.string(),
    entry_zone_low: nullableFiniteNumberSchema,
    entry_zone_high: nullableFiniteNumberSchema,
    do_not_chase_above: nullableFiniteNumberSchema,
  }),
  risk_plan: z.object({
    invalidation_stop: nullableFiniteNumberSchema,
    invalidation_condition: z.string(),
    time_stop: z.string(),
    event_risk: z.array(z.string()),
  }),
  exit_plan: z.object({
    target_1: nullableFiniteNumberSchema,
    target_1_rationale: z.string(),
    target_2: nullableFiniteNumberSchema,
    target_2_rationale: z.string(),
    trailing_exit_rule: z.string(),
  }),
  reward_risk_estimate: nullableFiniteNumberSchema,
  technical_evidence: z.array(z.string()),
  execution_risks: z.array(z.string()),
  no_trade_conditions: z.array(z.string()),
});
export type TechnicalTradePlan = z.infer<typeof technicalTradePlanSchema>;

export const openingReactionReportSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  session_window: z.literal("open_reaction").or(sessionWindowSchema),
  follow_through_or_reversal: z.enum([
    "follow_through",
    "reversal",
    "mixed",
    "unclear",
  ]),
  volume_exceptional: z.boolean().nullable(),
  vs_sector_etf: z.enum(["stronger", "weaker", "inline", "unknown"]),
  reclaimed_levels: z.array(z.string()),
  lost_levels: z.array(z.string()),
  liquid_enough: z.boolean().nullable(),
  opening_gap_pct: nullableFiniteNumberSchema,
  relative_volume: nullableFiniteNumberSchema,
  vwap_relation: z.enum(["above", "below", "mixed", "unknown"]),
  recommended_action: z.enum([
    "intraday_eligible",
    "watch_only",
    "no_trade",
    "insufficient_data",
  ]),
  evidence: z.array(z.string()),
  no_trade_conditions: z.array(z.string()),
});
export type OpeningReactionReport = z.infer<typeof openingReactionReportSchema>;

export const downsideRiskReportSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  risk_classification: z.enum([
    "low",
    "moderate",
    "high",
    "severe",
    "insufficient_evidence",
  ]),
  crash_risk_score_0_100: nullableScore0to100Schema,
  financial_stress_score_0_100: nullableScore0to100Schema,
  dilution_risk_score_0_100: nullableScore0to100Schema,
  business_deterioration_score_0_100: nullableScore0to100Schema,
  regulatory_or_legal_score_0_100: nullableScore0to100Schema,
  technical_breakdown_score_0_100: nullableScore0to100Schema,
  liquidity_risk_score_0_100: nullableScore0to100Schema,
  squeeze_or_reversal_risk_score_0_100: nullableScore0to100Schema,
  confirmed_red_flags: z.array(z.string()),
  potential_risks_not_yet_confirmed: z.array(z.string()),
  downside_catalysts: z.array(z.string()),
  squeeze_or_reversal_risks: z.array(z.string()),
  long_thesis_invalidation_factors: z.array(z.string()),
  downside_thesis_invalidation_factors: z.array(z.string()),
  source_evidence: z.array(sourceEvidenceSchema),
  recommended_action: z.enum([
    "eligible_for_bear_watch",
    "avoid_long",
    "monitor",
    "no_action",
  ]),
});
export type DownsideRiskReport = z.infer<typeof downsideRiskReportSchema>;

export const optionsPositioningReportSchema = agentMetadataSchema.extend({
  ticker: tickerSchema,
  positioning_assessment: z.enum([
    "supports_upside",
    "supports_downside",
    "mixed",
    "event_premium",
    "insufficient_data",
  ]),
  options_confirmation_score_0_100: nullableScore0to100Schema,
  implied_volatility_context: z.object({
    current_iv: nullableFiniteNumberSchema,
    iv_rank_or_percentile: nullableFiniteNumberSchema,
    iv_change: nullableFiniteNumberSchema,
    expected_move: nullableFiniteNumberSchema,
  }),
  flow_observations: z.array(z.string()),
  open_interest_observations: z.array(z.string()),
  short_interest_context: z.object({
    short_interest_pct_float: nullableFiniteNumberSchema,
    days_to_cover: nullableFiniteNumberSchema,
    borrow_rate: nullableFiniteNumberSchema,
    borrow_availability: z.string(),
  }),
  squeeze_risk: z.enum(["low", "moderate", "high", "unknown"]),
  event_risk: z.array(z.string()),
  interpretation_limits: z.array(z.string()),
  recommended_equity_action: z.enum(["confirm", "caution", "no_signal"]),
});
export type OptionsPositioningReport = z.infer<typeof optionsPositioningReportSchema>;

export const macroRegimeReportSchema = agentMetadataSchema.extend({
  market_regime: z.enum([
    "risk_on",
    "risk_off",
    "trend_up",
    "trend_down",
    "high_volatility",
    "low_volatility",
    "mixed",
  ]),
  regime_confidence_0_100: nullableScore0to100Schema,
  broad_market_summary: z.array(z.string()),
  sector_leadership: z.object({
    leading: z.array(gicsSectorSchema.or(z.string())),
    lagging: z.array(gicsSectorSchema.or(z.string())),
    mixed: z.array(gicsSectorSchema.or(z.string())),
  }),
  key_macro_drivers: z.array(z.string()),
  scheduled_market_risks: z.array(
    z.object({
      event: z.string(),
      time_utc: utcTimestampSchema.nullable(),
      affected_assets_or_sectors: z.array(z.string()),
      risk_note: z.string(),
    }),
  ),
  trading_environment: z.object({
    momentum_setups: z.enum(["favorable", "neutral", "unfavorable"]),
    mean_reversion_setups: z.enum(["favorable", "neutral", "unfavorable"]),
    overnight_risk: z.enum(["low", "moderate", "high"]),
    recommended_risk_posture: z.enum(["normal", "reduced", "defensive", "no_new_risk"]),
  }),
  sector_implications: z.array(z.string()),
});
export type MacroRegimeReport = z.infer<typeof macroRegimeReportSchema>;

export const portfolioRiskDecisionSchema = agentMetadataSchema.extend({
  portfolio_risk_posture: z.enum(["normal", "reduced", "defensive", "no_new_risk"]),
  portfolio_level_flags: z.array(z.string()),
  candidate_decisions: z.array(
    z.object({
      ticker: tickerSchema,
      decision: z.enum(["approve", "approve_reduced_size", "watch_only", "reject"]),
      risk_based_position_size: z.object({
        account_equity: nullableFiniteNumberSchema,
        max_risk_per_trade_usd: nullableFiniteNumberSchema,
        entry_price: nullableFiniteNumberSchema,
        invalidation_stop: nullableFiniteNumberSchema,
        risk_per_share: nullableFiniteNumberSchema,
        max_shares: z.number().int().nonnegative().nullable(),
        max_position_notional_usd: nullableFiniteNumberSchema,
      }),
      sector_exposure_impact: z.string(),
      correlation_impact: z.string(),
      event_risk: z.array(z.string()),
      required_conditions: z.array(z.string()),
      rejection_or_reduction_reason: z.string(),
    }),
  ),
  total_open_risk_assessment: z.string(),
  sector_concentration_assessment: z.string(),
  event_concentration_assessment: z.string(),
});
export type PortfolioRiskDecision = z.infer<typeof portfolioRiskDecisionSchema>;

const classifiedTickerSchema = z.object({
  ticker: tickerSchema,
  company_name: z.string().nullable(),
  classification: classificationSchema,
  horizon: horizonSchema.or(z.string()),
  reason: z.string(),
});

export const orchestratorDecisionSchema = agentMetadataSchema.extend({
  market_regime_summary: z.object({
    regime: z.string(),
    risk_posture: z.string(),
    key_market_risks: z.array(z.string()),
  }),
  research_quality_metrics: z.object({
    candidates_received: z.number().int().nonnegative(),
    verified_catalysts: z.number().int().nonnegative(),
    failed_evidence_gate: z.number().int().nonnegative(),
    failed_liquidity_gate: z.number().int().nonnegative(),
    failed_risk_gate: z.number().int().nonnegative(),
    eligible_candidates: z.number().int().nonnegative(),
  }),
  eligible_long_watchlist: z.array(classifiedTickerSchema),
  eligible_bear_watchlist: z.array(classifiedTickerSchema),
  intraday_candidates: z.array(classifiedTickerSchema),
  swing_candidates: z.array(classifiedTickerSchema),
  watch_only: z.array(classifiedTickerSchema),
  avoid: z.array(classifiedTickerSchema),
  research_only: z.array(classifiedTickerSchema),
  rejected: z.array(
    z.object({
      ticker: tickerSchema,
      reason: z.string().min(1),
    }),
  ),
  portfolio_constraints_applied: z.array(z.string()),
  next_scan_schedule: z.array(z.string()),
});
export type OrchestratorDecision = z.infer<typeof orchestratorDecisionSchema>;

export const researchRunSchema = z.object({
  id: z.string().uuid(),
  as_of_utc: utcTimestampSchema,
  session_window: sessionWindowSchema.nullable(),
  status: z.enum(["queued", "running", "complete", "failed", "partial"]),
  sector: z.string().nullable(),
  started_at_utc: utcTimestampSchema,
  finished_at_utc: utcTimestampSchema.nullable(),
  failure_summary: z.string().nullable(),
});
export type ResearchRun = z.infer<typeof researchRunSchema>;

export const postTradeEvaluationSchema = agentMetadataSchema.extend({
  evaluation_as_of_utc: utcTimestampSchema,
  overall_metrics: z.object({
    total_candidates: z.number().int().nonnegative(),
    eligible_candidates: z.number().int().nonnegative(),
    entry_triggers_hit: z.number().int().nonnegative(),
    target_1_hit_rate: nullableFiniteNumberSchema,
    stop_hit_rate: nullableFiniteNumberSchema,
    average_return_after_entry: nullableFiniteNumberSchema,
    average_sector_relative_return: nullableFiniteNumberSchema,
    average_max_favorable_excursion: nullableFiniteNumberSchema,
    average_max_adverse_excursion: nullableFiniteNumberSchema,
    evidence_verification_accuracy: nullableFiniteNumberSchema,
  }),
  performance_by_sector: z.array(z.unknown()),
  performance_by_catalyst_type: z.array(z.unknown()),
  performance_by_setup_type: z.array(z.unknown()),
  performance_by_market_regime: z.array(z.unknown()),
  performance_by_confidence_bucket: z.array(z.unknown()),
  agent_contribution_scores: z.array(z.unknown()),
  recurring_failure_modes: z.array(z.string()),
  validated_strengths: z.array(z.string()),
  recommended_system_changes: z.array(z.string()),
  data_quality_issues: z.array(z.string()),
});
export type PostTradeEvaluation = z.infer<typeof postTradeEvaluationSchema>;
