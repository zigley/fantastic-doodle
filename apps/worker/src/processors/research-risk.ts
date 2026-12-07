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
import { downsideRiskReportSchema } from "@mrd/schemas";
import {
  buildDownsideRiskPrompt,
  DOWNSIDE_RISK_PROMPT_VERSION,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchRiskJob } from "../queues/payloads.js";
import { researchRiskJobSchema } from "../queues/payloads.js";

/**
 * Processor for risk research jobs.
 * Phase 6: Real implementation using LLM provider and database persistence.
 *
 * Workflow:
 * 1. Load candidate report with all prior analyses from database
 * 2. Build downside risk prompt with filings, positioning, and portfolio context
 * 3. Call LLM provider with structured output
 * 4. Update candidate report with risk analysis
 */
export async function processResearchRisk(
  job: Job<ResearchRiskJob>,
): Promise<void> {
  const data = researchRiskJobSchema.parse(job.data);
  const config = getAppConfig();

  console.log(`[research-risk] Processing job ${data.jobId} for ${data.ticker}`);
  console.log(
    `[research-risk] Analyzing risk with ${data.existingPositions?.length || 0} existing positions`,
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
      `Candidate report ${data.candidateId} not found for risk analysis`,
    );
  }

  console.log(
    `[research-risk] Analyzing downside risk for ${candidate.ticker}`,
  );

  // In fixture mode, return mock analysis
  if (config.enableDevFixtures) {
    console.log("[research-risk] Running in fixture mode");
    const mockRisk = {
      as_of_utc: new Date().toISOString(),
      ticker: candidate.ticker,
      risk_classification: "moderate" as const,
      crash_risk_score_0_100: 25,
      financial_stress_score_0_100: 20,
      dilution_risk_score_0_100: 15,
      business_deterioration_score_0_100: 10,
      regulatory_or_legal_score_0_100: 5,
      technical_breakdown_score_0_100: 20,
      liquidity_risk_score_0_100: 10,
      squeeze_or_reversal_risk_score_0_100: 30,
      confirmed_red_flags: [],
      potential_risks_not_yet_confirmed: ["Market volatility", "Sector rotation"],
      downside_catalysts: [],
      squeeze_or_reversal_risks: ["High short interest"],
      long_thesis_invalidation_factors: ["Break below key support"],
      downside_thesis_invalidation_factors: ["Positive earnings surprise"],
      source_evidence: [
        {
          source_type: "10-Q",
          url: "https://example.com/10q",
          published_or_filed_utc: new Date().toISOString(),
          supporting_fact: "Adequate liquidity",
        },
      ],
      recommended_action: "eligible_for_bear_watch" as const,
    };

    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        risk_analysis: mockRisk,
      },
    });

    console.log(
      `[research-risk] Job ${data.jobId} completed (fixture mode)`,
    );
    return;
  }

  // Build prompt
  const outputJson = candidate.outputJson as Record<string, unknown>;
  const systemPrompt = buildDownsideRiskPrompt({
    asOfUtc: new Date().toISOString(),
    candidatePacket: JSON.stringify(candidate.outputJson, null, 2),
    verificationReport: JSON.stringify(
      outputJson.catalyst_verification || {},
      null,
      2,
    ),
    fundamentalReport: JSON.stringify(
      outputJson.fundamental_analysis || {},
      null,
      2,
    ),
    technicalReport: JSON.stringify(
      outputJson.technical_analysis || {},
      null,
      2,
    ),
    filingsData: "[]", // Would fetch from SEC
    positioningData: "{}", // Would fetch from market data
    riskData: "{}", // Would fetch from regulatory/news sources
  });

  const userPrompt = `Analyze the downside risk and crash risk for ${data.ticker}`;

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
    `[research-risk] Calling ${provider.providerName} (${modelName}) for analysis`,
  );

  const startTime = Date.now();
  const inputContent = `${systemPrompt}\n\n${userPrompt}`;
  const inputHash = createHash("sha256").update(inputContent).digest("hex");

  try {
    const report = await provider.generateStructured({
      schema: downsideRiskReportSchema,
      systemPrompt,
      userPrompt,
      promptVersion: DOWNSIDE_RISK_PROMPT_VERSION,
      agentName: "downside_risk",
      modelName,
      sanitizeOutput: (raw: unknown) => sanitizeLlmMetadata(raw, {
        researchRunId: data.researchRunId,
        agentName: "downside_risk",
      }),
    }) as z.infer<typeof downsideRiskReportSchema>;

    const latencyMs = Date.now() - startTime;
    console.log(
      `[research-risk] Analysis completed in ${latencyMs}ms`,
    );

    // Record LLM call
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "downside_risk",
      promptVersion: DOWNSIDE_RISK_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: JSON.stringify(report),
      parsedOk: true,
      usageJson: {},
      latencyMs,
    });

    // Update candidate report
    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        risk_analysis: report,
      },
    });

    console.log(
      `[research-risk] Job ${data.jobId} completed - Classification: ${report.risk_classification}`,
    );
  } catch (error) {
    const latencyMs = Date.now() - startTime;
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "downside_risk",
      promptVersion: DOWNSIDE_RISK_PROMPT_VERSION,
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
