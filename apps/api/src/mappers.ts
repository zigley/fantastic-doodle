import { readCatalystAge } from "@mrd/scoring";
import { toUtcIso } from "@mrd/shared";
import {
  candidateDirectionSchema,
  candidateReportSummarySchema,
  researchRunSchema,
  researchRunUniverseMemberSchema,
  sessionWindowSchema,
  sourceDocumentSchema,
  sourceTypeSchema,
  tradePlanSummarySchema,
  verificationStatusSchema,
  type ResearchRunUniverseMember,
  type VerificationStatus,
} from "@mrd/schemas";
import type { candidateReports, researchRuns, sourceDocuments, tradePlans } from "@mrd/db";

type ResearchRunRow = typeof researchRuns.$inferSelect;
type SourceDocumentRow = typeof sourceDocuments.$inferSelect;
type CandidateReportRow = typeof candidateReports.$inferSelect;
type TradePlanRow = typeof tradePlans.$inferSelect;

function mapSessionWindow(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const parsed = sessionWindowSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function mapResearchRun(row: ResearchRunRow) {
  return researchRunSchema.parse({
    id: row.id,
    as_of_utc: toUtcIso(row.asOfUtc),
    session_window: mapSessionWindow(row.sessionWindow),
    status: row.status,
    sector: row.sector,
    started_at_utc: toUtcIso(row.startedAtUtc),
    finished_at_utc: row.finishedAtUtc ? toUtcIso(row.finishedAtUtc) : null,
    failure_summary: row.failureSummary,
  });
}

export function mapSourceDocument(row: SourceDocumentRow) {
  return sourceDocumentSchema.parse({
    id: row.id,
    source_type: sourceTypeSchema.parse(row.sourceType),
    issuer_ticker: row.issuerTicker,
    title: row.title,
    url: row.url,
    published_or_filed_utc: row.publishedOrFiledAtUtc
      ? toUtcIso(row.publishedOrFiledAtUtc)
      : null,
    ingested_utc: toUtcIso(row.ingestedAtUtc),
    content_sha256: row.contentSha256,
    reliability_score_0_100: row.reliabilityScore,
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const entries = Object.entries(value);
  const record: Record<string, unknown> = {};
  for (const [key, entry] of entries) {
    record[key] = entry;
  }
  return record;
}

function nullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function nullableSetupType(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function nullableFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Independent verifier results live on outputJson.catalyst_verification.
 * The scout packet's own catalyst.verification_status is not that result.
 */
function readIndependentVerificationStatus(
  output: Record<string, unknown> | null,
): VerificationStatus | null {
  const verification = asRecord(output?.catalyst_verification);
  const parsed = verificationStatusSchema.safeParse(verification?.verification_status);
  return parsed.success ? parsed.data : null;
}

export function mapCandidateReport(row: CandidateReportRow) {
  const output = asRecord(row.outputJson);
  const catalyst = asRecord(output?.catalyst);
  const scores = asRecord(output?.scores);
  const direction = candidateDirectionSchema.safeParse(output?.direction);
  const verificationStatus = readIndependentVerificationStatus(output);
  const age = readCatalystAge(output, toUtcIso(row.createdAtUtc));

  return candidateReportSummarySchema.parse({
    research_run_id: row.researchRunId,
    ticker: row.ticker,
    sector: row.sector,
    agent_name: row.agentName,
    prompt_version: row.promptVersion,
    model_provider: row.modelProvider,
    confidence_score: row.confidenceScore,
    created_at_utc: toUtcIso(row.createdAtUtc),
    company_name: nullableString(output?.company_name),
    direction: direction.success ? direction.data : null,
    horizon: nullableString(output?.horizon),
    catalyst_summary: nullableString(catalyst?.summary),
    catalyst_event_at: age?.eventAtUtc ?? null,
    catalyst_event_source_url: age?.eventSourceUrl ?? null,
    catalyst_event_basis: age?.eventBasis ?? null,
    catalyst_age_sessions: age?.ageSessions ?? null,
    catalyst_freshness: age?.freshness ?? null,
    catalyst_age_label: age?.label ?? null,
    catalyst_verified:
      verificationStatus === null ? null : verificationStatus === "verified",
    catalyst_verification_status: verificationStatus,
    why_not_to_trade: nullableString(output?.why_not_to_trade),
    score_total: nullableFiniteNumber(scores?.total),
    setup_type: nullableSetupType(output?.setup_type),
  });
}

export function mapTradePlan(row: TradePlanRow) {
  return tradePlanSummarySchema.parse({
    id: row.id,
    research_run_id: row.researchRunId,
    ticker: row.ticker,
    classification: row.classification,
    horizon: row.horizon,
    entry_trigger: row.entryTrigger,
    entry_low: row.entryLow,
    entry_high: row.entryHigh,
    stop_price: row.stopPrice,
    target1: row.target1,
    target2: row.target2,
    reward_risk: row.rewardRisk,
    status: row.status,
    created_at_utc: toUtcIso(row.createdAtUtc),
  });
}

type UniverseMemberRow = {
  ticker: string | null;
  securityName: string | null;
  sector: string | null;
  eligible: boolean;
  exclusionReason: string | null;
};

/**
 * Stored universe row -> API shape. Dynamic universes (OTC) store the ticker as
 * security_name when no company name is known; expose null instead of echoing it.
 * Returns null when ticker or sector is missing so one bad row cannot 500 the list.
 */
export function mapUniverseMember(row: UniverseMemberRow): ResearchRunUniverseMember | null {
  const ticker = row.ticker?.trim() ?? "";
  const sector = row.sector?.trim() ?? "";
  const name = row.securityName?.trim() ?? "";
  if (!ticker || !sector) {
    return null;
  }
  return researchRunUniverseMemberSchema.parse({
    ticker,
    security_name: name.length === 0 || name.toUpperCase() === ticker.toUpperCase() ? null : name,
    sector,
    eligible: row.eligible,
    exclusion_reason: row.exclusionReason?.trim() ? row.exclusionReason.trim() : null,
  });
}
