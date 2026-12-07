import type { Job } from "bullmq";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  getDb,
  getCandidateReportById,
  updateCandidateReport,
  insertAgentLlmCall,
} from "@mrd/db";
import { getAppConfig, sanitizeLlmMetadata } from "@mrd/shared";
import { catalystVerificationSchema } from "@mrd/schemas";
import {
  buildCatalystVerifierPrompt,
  CATALYST_VERIFIER_PROMPT_VERSION,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchVerifyCatalystJob } from "../queues/payloads.js";
import { researchVerifyCatalystJobSchema } from "../queues/payloads.js";

/**
 * Processor for catalyst verification jobs.
 * Phase 6: Real implementation using LLM provider and database persistence.
 *
 * Workflow:
 * 1. Load candidate report from database
 * 2. Build verification prompt with sources and market context
 * 3. Call LLM provider with structured output
 * 4. Update candidate report with verification status and evidence
 */
export async function processResearchVerifyCatalyst(
  job: Job<ResearchVerifyCatalystJob>,
): Promise<void> {
  const data = researchVerifyCatalystJobSchema.parse(job.data);
  const config = getAppConfig();

  console.log(
    `[research-verify-catalyst] Processing job ${data.jobId} for ${data.ticker}`,
  );

  // Fail closed: check if we have fixture mode or real providers
  if (!config.enableDevFixtures) {
    const provider = createLlmProvider();
    if (!provider) {
      throw new Error(
        "No LLM provider configured. Set GROK_API_KEY, GEMINI_API_KEY, or HERMES_API_KEY, or enable ENABLE_DEV_FIXTURES=true for fixture mode.",
      );
    }
  }

  // Load candidate report
  const db = getDb();
  const candidate = await getCandidateReportById(db, data.candidateId);
  
  if (!candidate) {
    throw new Error(
      `Candidate report ${data.candidateId} not found for verification`,
    );
  }

  console.log(
    `[research-verify-catalyst] Loaded candidate ${candidate.ticker} from agent ${candidate.agentName}`,
  );

  // In fixture mode, return mock verification
  if (config.enableDevFixtures) {
    console.log("[research-verify-catalyst] Running in fixture mode");
    const mockVerification = {
      as_of_utc: new Date().toISOString(),
      ticker: candidate.ticker,
      verification_status: "verified" as const,
      catalyst_type: "earnings_beat",
      catalyst_materiality_0_100: 75,
      novelty: "new" as const,
      pricing_assessment: "not_priced_in" as const,
      primary_source: {
        source_type: "earnings_release",
        title: "Q4 Earnings Release",
        url: "https://example.com/earnings",
        published_or_filed_utc: new Date().toISOString(),
        supporting_fact: "Revenue exceeded expectations",
      },
      verified_facts: ["Revenue growth", "Margin expansion"],
      inferences_allowed: ["Continued growth trajectory"],
      unverified_or_incorrect_claims: [],
      conflicting_evidence: [],
      source_quality_0_100: 80,
      evidence_completeness_0_100: 85,
      key_disconfirming_facts: [],
      rejection_reason: "",
      recommended_action: "advance_to_analysis" as const,
    };

    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        catalyst_verification: mockVerification,
      },
      evidenceScore: mockVerification.source_quality_0_100,
      confidenceScore: mockVerification.evidence_completeness_0_100,
    });

    console.log(
      `[research-verify-catalyst] Job ${data.jobId} completed (fixture mode)`,
    );
    return;
  }

  // Fetch recent news for the ticker
  const { getRecentNewsForSymbols } = await import("@mrd/db");
  const newsItems = await getRecentNewsForSymbols([data.ticker], 72); // Last 72 hours
  const newsSourcesJson = newsItems.map(news => ({
    headline: news.headline,
    url: news.url,
    publishedAt: news.publishedAtUtc.toISOString(),
    summary: news.summary,
  }));

  console.log(
    `[research-verify-catalyst] Loaded ${newsItems.length} recent news items for ${data.ticker}`,
  );

  // Build prompt
  const systemPrompt = buildCatalystVerifierPrompt({
    asOfUtc: new Date().toISOString(),
    candidatePacket: JSON.stringify(candidate.outputJson, null, 2),
    primarySources: "[]", // Would fetch from SEC/sources
    newsSources: JSON.stringify(newsSourcesJson, null, 2),
    relatedFilings: "[]", // Would fetch from SEC
    marketContext: "{}", // Would fetch from market data
  });

  const userPrompt = `Verify the catalyst for ${data.ticker}: ${data.catalystDescription}`;

  // Call LLM provider
  const provider = createLlmProvider();
  if (!provider) {
    throw new Error("LLM provider disappeared between check and use");
  }

  const modelName =
    provider.providerName === "grok"
      ? "grok-2-1212"
      : provider.providerName === "gemini"
        ? "gemini-2.0-flash-exp"
        : "hermes-3-llama-3.1-70b";

  console.log(
    `[research-verify-catalyst] Calling ${provider.providerName} (${modelName}) for verification`,
  );

  const startTime = Date.now();
  const inputContent = `${systemPrompt}\n\n${userPrompt}`;
  const inputHash = createHash("sha256").update(inputContent).digest("hex");

  try {
    const report = await provider.generateStructured({
      schema: catalystVerificationSchema,
      systemPrompt,
      userPrompt,
      promptVersion: CATALYST_VERIFIER_PROMPT_VERSION,
      agentName: "catalyst_verifier",
      modelName,
      sanitizeOutput: (raw: unknown) => sanitizeLlmMetadata(raw, {
        researchRunId: data.researchRunId,
        agentName: "catalyst_verifier",
      }),
    }) as z.infer<typeof catalystVerificationSchema>;

    const latencyMs = Date.now() - startTime;
    console.log(
      `[research-verify-catalyst] Verification completed in ${latencyMs}ms`,
    );

    // Record LLM call
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "catalyst_verifier",
      promptVersion: CATALYST_VERIFIER_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: JSON.stringify(report),
      parsedOk: true,
      usageJson: {},
      latencyMs,
    });

    // Update candidate report with verification
    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        catalyst_verification: report,
      },
      evidenceScore: report.source_quality_0_100,
      confidenceScore: report.evidence_completeness_0_100,
    });

    console.log(
      `[research-verify-catalyst] Job ${data.jobId} completed - Status: ${report.verification_status}`,
    );
  } catch (error) {
    const latencyMs = Date.now() - startTime;
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "catalyst_verifier",
      promptVersion: CATALYST_VERIFIER_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: "",
      parsedOk: false,
      usageJson: {},
      latencyMs,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
