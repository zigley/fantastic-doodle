import { z } from "zod";
import {
  nullableFiniteNumberSchema,
  nullableScore0to100Schema,
  tickerSchema,
  utcTimestampSchema,
} from "./common.js";
import {
  candidateDirectionSchema,
  gicsSectorSchema,
  horizonSchema,
  noveltySchema,
  sourceTypeSchema,
  verificationStatusSchema,
} from "./enums.js";

export const candidateCatalystSchema = z.object({
  summary: z.string().min(1),
  event_time: utcTimestampSchema.nullable(),
  novelty: noveltySchema,
  source_urls: z.array(z.string().min(1)).min(1),
  source_quality: z.number().int().min(0).max(5).nullable(),
  verification_status: verificationStatusSchema,
});

export const catalystFreshnessSchema = z.enum([
  "fresh",
  "yesterdays_news",
  "stale",
  "unverified",
]);
export type CatalystFreshnessValue = z.infer<typeof catalystFreshnessSchema>;

export const catalystEventBasisSchema = z.enum([
  "sec_8k_earnings",
  "news_earnings_release",
  "primary_release_article",
  "source_article",
  "unknown",
]);

/**
 * Deterministic check of the scout's catalyst date, written by the worker after
 * the scout packet validates. `event_at` is the best-known date of the event
 * itself; `article_published_at` is when the cited article was written.
 */
export const catalystValidationSchema = z.object({
  event_at: utcTimestampSchema.nullable(),
  event_source_url: z.string().nullable(),
  event_basis: catalystEventBasisSchema,
  age_sessions: z.number().int().nonnegative().nullable(),
  freshness: catalystFreshnessSchema,
  article_published_at: utcTimestampSchema.nullable(),
  scout_event_time: utcTimestampSchema.nullable(),
  scout_novelty: noveltySchema,
  checked_at: utcTimestampSchema,
  flags: z.array(z.string()),
  note: z.string(),
  /** Present only when a stale catalyst had its ranking scores cut. */
  score_haircut: z
    .object({
      fraction: z.number().min(0).max(1),
      scores_total_before: nullableScore0to100Schema,
      confidence_before: nullableScore0to100Schema,
    })
    .optional(),
});
export type CatalystValidation = z.infer<typeof catalystValidationSchema>;
export const candidateMarketDataSchema = z.object({
  last: nullableFiniteNumberSchema,
  premarket_change_pct: nullableFiniteNumberSchema,
  day_change_pct: nullableFiniteNumberSchema,
  relative_volume: nullableFiniteNumberSchema,
  average_dollar_volume_20d: nullableFiniteNumberSchema,
  market_cap: nullableFiniteNumberSchema,
  atr14: nullableFiniteNumberSchema,
  sector_relative_strength_5d: nullableFiniteNumberSchema,
});

export const candidateFundamentalsSchema = z.object({
  revenue_growth_yoy: nullableFiniteNumberSchema,
  margin_trend: z.string().nullable(),
  free_cash_flow_trend: z.string().nullable(),
  net_debt_to_ebitda: nullableFiniteNumberSchema,
  dilution_risk: z.string().nullable(),
  guidance_change: z.string().nullable(),
});

export const candidateTechnicalsSchema = z.object({
  vwap: nullableFiniteNumberSchema,
  support: z.array(nullableFiniteNumberSchema).max(4),
  resistance: z.array(nullableFiniteNumberSchema).max(4),
  entry_trigger: z.string().min(1),
  invalidation: z.string().min(1),
});

export const candidateScoresSchema = z.object({
  catalyst: nullableScore0to100Schema,
  fundamental: nullableScore0to100Schema,
  technical: nullableScore0to100Schema,
  liquidity: nullableScore0to100Schema,
  risk: nullableScore0to100Schema,
  total: nullableScore0to100Schema,
});

export const sectorCandidateSchema = z.object({
  as_of_utc: utcTimestampSchema,
  sector: gicsSectorSchema.or(z.string().min(1)),
  ticker: tickerSchema,
  company_name: z.string().min(1).nullable(),
  direction: candidateDirectionSchema,
  horizon: horizonSchema,
  setup_type: z.string().min(1),
  catalyst: candidateCatalystSchema,
  catalyst_validation: catalystValidationSchema.optional(),
  market_data: candidateMarketDataSchema,
  fundamentals: candidateFundamentalsSchema,
  technicals: candidateTechnicalsSchema,
  risk_flags: z.array(z.string()),
  scores: candidateScoresSchema,
  confidence: nullableScore0to100Schema,
  why_not_to_trade: z.string().min(1),
  verified_facts: z.array(z.string()),
  inferences: z.array(z.string()),
  source_evidence: z.array(
    z.object({
      source_type: sourceTypeSchema,
      title: z.string(),
      url: z.string().min(1),
      published_or_filed_utc: utcTimestampSchema.nullable(),
      supporting_fact: z.string().min(1),
    }),
  ),
});
export type SectorCandidate = z.infer<typeof sectorCandidateSchema>;
