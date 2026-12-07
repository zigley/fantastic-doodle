import { z } from "zod";

export const CONTRACT_SCHEMA_VERSION = "1.0.0" as const;

export const agentNameSchema = z.enum([
  "universe_manager",
  "macro_regime",
  "sector_scout",
  "special_situations_event_driven",
  "special_situations_macro",
  "catalyst_verifier",
  "fundamental",
  "technical",
  "opening_reaction",
  "downside_risk",
  "options_positioning",
  "portfolio_risk",
  "orchestrator",
  "post_trade",
  "ingestion_bot",
  "document_extractor",
]);
export type AgentName = z.infer<typeof agentNameSchema>;

export const modelProviderSchema = z.enum(["grok", "gemini", "hermes", "none"]);
export type ModelProvider = z.infer<typeof modelProviderSchema>;

export const gicsSectorSchema = z.enum([
  "Communication Services",
  "Consumer Discretionary",
  "Consumer Staples",
  "Energy",
  "Financials",
  "Health Care",
  "Industrials",
  "Information Technology",
  "Materials",
  "Real Estate",
  "Utilities",
]);
export type GicsSector = z.infer<typeof gicsSectorSchema>;

export const GICS_SECTOR_ETFS: Record<GicsSector, string> = {
  "Communication Services": "XLC",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Energy: "XLE",
  Financials: "XLF",
  "Health Care": "XLV",
  Industrials: "XLI",
  "Information Technology": "XLK",
  Materials: "XLB",
  "Real Estate": "XLRE",
  Utilities: "XLU",
};

export const specialSituationKindSchema = z.enum([
  "small_cap_event_driven",
  "macro_rates_commodities",
]);
export type SpecialSituationKind = z.infer<typeof specialSituationKindSchema>;

export const sessionWindowSchema = z.enum([
  "premarket",
  "open_reaction",
  "midday",
  "closing",
  "after_close",
]);
export type SessionWindow = z.infer<typeof sessionWindowSchema>;

/** Eastern Time windows. Storage remains UTC. */
export const SESSION_WINDOWS_ET: Record<
  SessionWindow,
  { startEt: string; endEt: string }
> = {
  premarket: { startEt: "05:00", endEt: "09:25" },
  open_reaction: { startEt: "09:30", endEt: "10:30" },
  midday: { startEt: "11:30", endEt: "13:30" },
  closing: { startEt: "15:15", endEt: "16:15" },
  after_close: { startEt: "16:00", endEt: "20:00" },
};

export const horizonSchema = z.enum([
  "intraday",
  "intraday_scalp",
  "swing_1_10d",
  "position_1_12w",
]);
export type Horizon = z.infer<typeof horizonSchema>;

export const candidateDirectionSchema = z.enum([
  "long",
  "upside_watch",
  "downside_watch",
  "avoid",
]);
export type CandidateDirection = z.infer<typeof candidateDirectionSchema>;

export const classificationSchema = z.enum([
  "ELIGIBLE_LONG",
  "ELIGIBLE_BEAR_WATCH",
  "WATCH_ONLY",
  "AVOID",
  "RESEARCH_ONLY",
  "REJECTED",
]);
export type Classification = z.infer<typeof classificationSchema>;

export const sourceTypeSchema = z.enum([
  "SEC_filing",
  "company_IR",
  "regulator",
  "exchange",
  "news",
  "transcript",
  "government",
  "other",
]);

export const noveltySchema = z.enum([
  "new",
  "updated",
  "anticipated",
  "stale",
  "duplicate",
  "unclear",
  "unknown",
]);

export const pricingAssessmentSchema = z.enum([
  "not_priced_in",
  "partially_priced_in",
  "priced_in",
  "unknown",
]);

export const verificationStatusSchema = z.enum([
  "verified",
  "partially_verified",
  "insufficient_evidence",
  "rejected",
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const setupStatusSchema = z.enum([
  "eligible",
  "watch_only",
  "no_trade",
  "insufficient_data",
]);
