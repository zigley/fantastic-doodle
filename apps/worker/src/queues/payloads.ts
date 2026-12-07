import { z } from "zod";
import type { GicsSector } from "@mrd/schemas";

/**
 * Base job metadata shared across all job types.
 */
export const baseJobMetadataSchema = z.object({
  jobId: z.string(),
  enqueuedAt: z.number(),
  researchRunId: z.string().optional(),
});

/**
 * Market data ingestion job payload.
 * Tickers, startDate, and endDate can be empty for scheduled jobs; the processor populates them at runtime.
 */
export const ingestMarketDataJobSchema = baseJobMetadataSchema.extend({
  tickers: z.array(z.string()),
  startDate: z.string(),
  endDate: z.string(),
  dataTypes: z.array(z.enum(["bars", "quotes", "trades"])).default(["bars"]),
});

export type IngestMarketDataJob = z.infer<typeof ingestMarketDataJobSchema>;

/**
 * SEC filings ingestion job payload.
 */
export const ingestSecFilingsJobSchema = baseJobMetadataSchema.extend({
  tickers: z.array(z.string()).min(1),
  filingTypes: z
    .array(z.enum(["10-K", "10-Q", "8-K", "DEF 14A"]))
    .default(["10-K", "10-Q", "8-K"]),
  lookbackDays: z.number().int().positive().default(90),
});

export type IngestSecFilingsJob = z.infer<typeof ingestSecFilingsJobSchema>;

/**
 * News ingestion job payload.
 */
export const ingestNewsJobSchema = baseJobMetadataSchema.extend({
  tickers: z.array(z.string()).optional(),
  sectors: z.array(z.string()).optional(),
  lookbackHours: z.number().int().positive().default(24),
});

export type IngestNewsJob = z.infer<typeof ingestNewsJobSchema>;

/**
 * Pick grading job payload.
 */
export const gradePicksJobSchema = baseJobMetadataSchema.extend({
  lookbackDays: z.number().int().positive().default(90),
});

export type GradePicksJob = z.infer<typeof gradePicksJobSchema>;

/**
 * Repeat-catalyst sweep. Dashboard rows only — this job must not enqueue notify-alerts.
 * `researchRunId` is set when a scout run asks for an immediate check.
 */
export const repeatCatalystAlertsJobSchema = baseJobMetadataSchema.extend({
  lookbackDays: z.number().int().positive().default(90),
  researchRunId: z.string().uuid().optional(),
});

export type RepeatCatalystAlertsJob = z.infer<typeof repeatCatalystAlertsJobSchema>;

/**
 * Morning digest job. The session clock is read when the job runs.
 * The result is a dashboard cache write. It has no recipient.
 */
export const morningDigestJobSchema = baseJobMetadataSchema.extend({});

export type MorningDigestJob = z.infer<typeof morningDigestJobSchema>;

/**
 * Macro regime research job payload.
 */
export const researchMacroJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
  indicators: z.array(z.string()).optional(),
});

export type ResearchMacroJob = z.infer<typeof researchMacroJobSchema>;

/**
 * Sector scout research job payload.
 */
export const researchSectorScoutJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid().or(z.literal("__PLACEHOLDER__")),
  // GICS sectors plus the non-sector scan universes (Small Cap, OTC)
  sector: z.string() as z.ZodType<GicsSector | "Small Cap" | "OTC">,
  maxCandidates: z.number().int().positive().default(10),
  direction: z.enum(["long", "short"]),
  /** Scheduled scans: run these directions sequentially inside one research run. */
  directions: z.array(z.enum(["long", "short"])).min(1).optional(),
  /** Weekly refresh: rebuild the Small Cap/OTC universe from live data and complete the run without a scout LLM call. */
  universeRefreshOnly: z.boolean().optional(),
  /**
   * Set when a scheduled `__PLACEHOLDER__` job persists the created run id.
   * Zod parse on retry would otherwise look like an API-created run and skip
   * universe seed/refresh.
   */
  boundFromPlaceholder: z.boolean().optional(),
});

export type ResearchSectorScoutJob = z.infer<
  typeof researchSectorScoutJobSchema
>;

/**
 * Catalyst verification job payload.
 */
export const researchVerifyCatalystJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  ticker: z.string(),
  catalystDescription: z.string(),
});

export type ResearchVerifyCatalystJob = z.infer<
  typeof researchVerifyCatalystJobSchema
>;

/**
 * Fundamental research job payload.
 */
export const researchFundamentalJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  ticker: z.string(),
});

export type ResearchFundamentalJob = z.infer<
  typeof researchFundamentalJobSchema
>;

/**
 * Technical research job payload.
 */
export const researchTechnicalJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  ticker: z.string(),
});

export type ResearchTechnicalJob = z.infer<typeof researchTechnicalJobSchema>;

/**
 * Risk research job payload.
 */
export const researchRiskJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
  candidateId: z.string().uuid(),
  ticker: z.string(),
  existingPositions: z
    .array(
      z.object({
        ticker: z.string(),
        direction: z.enum(["long", "short"]),
        exposure: z.number(),
      }),
    )
    .optional(),
});

export type ResearchRiskJob = z.infer<typeof researchRiskJobSchema>;

/**
 * Orchestrator job payload.
 */
export const researchOrchestratorJobSchema = baseJobMetadataSchema.extend({
  researchRunId: z.string().uuid(),
});

export type ResearchOrchestratorJob = z.infer<
  typeof researchOrchestratorJobSchema
>;

/**
 * Post-trade evaluation job payload.
 */
export const evaluatePostTradeJobSchema = baseJobMetadataSchema.extend({
  tradeId: z.string(),
  ticker: z.string(),
  entryPrice: z.number().positive(),
  exitPrice: z.number().positive(),
  direction: z.enum(["long", "short"]),
  entryDate: z.string(), // ISO date
  exitDate: z.string(), // ISO date
  pnlPercent: z.number(),
});

export type EvaluatePostTradeJob = z.infer<typeof evaluatePostTradeJobSchema>;

/**
 * Alert notification job payload.
 * Phase 4: Persist only, do not send external notifications.
 */
export const notifyAlertsJobSchema = baseJobMetadataSchema.extend({
  alertType: z.enum([
    "research_complete",
    "high_conviction_signal",
    "risk_threshold_breach",
    "trade_executed", // Reserved for Phase 5+
  ]),
  researchRunId: z.string().optional(),
  ticker: z.string().optional(),
  message: z.string(),
  severity: z.enum(["info", "warning", "critical"]).default("info"),
});

export type NotifyAlertsJob = z.infer<typeof notifyAlertsJobSchema>;

/**
 * Union type of all job payloads.
 */
export type JobPayload =
  | IngestMarketDataJob
  | IngestSecFilingsJob
  | IngestNewsJob
  | ResearchMacroJob
  | ResearchSectorScoutJob
  | ResearchVerifyCatalystJob
  | ResearchFundamentalJob
  | ResearchTechnicalJob
  | ResearchRiskJob
  | ResearchOrchestratorJob
  | EvaluatePostTradeJob
  | NotifyAlertsJob
  | MorningDigestJob;
