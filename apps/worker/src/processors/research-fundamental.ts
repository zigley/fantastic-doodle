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
import { fundamentalReportSchema } from "@mrd/schemas";
import {
  buildFundamentalPrompt,
  FUNDAMENTAL_PROMPT_VERSION,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchFundamentalJob } from "../queues/payloads.js";
import { researchFundamentalJobSchema } from "../queues/payloads.js";

/**
 * Processor for fundamental research jobs.
 * Phase 6: Real implementation using LLM provider and database persistence.
 *
 * Workflow:
 * 1. Load candidate report with verification from database
 * 2. Build fundamental analysis prompt with SEC filings and financials
 * 3. Call LLM provider with structured output
 * 4. Update candidate report with fundamental analysis
 */
export async function processResearchFundamental(
  job: Job<ResearchFundamentalJob>,
): Promise<void> {
  const data = researchFundamentalJobSchema.parse(job.data);
  const config = getAppConfig();

  console.log(
    `[research-fundamental] Processing job ${data.jobId} for ${data.ticker}`,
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
      `Candidate report ${data.candidateId} not found for fundamental analysis`,
    );
  }

  console.log(
    `[research-fundamental] Analyzing fundamentals for ${candidate.ticker}`,
  );

  // In fixture mode, return mock analysis
  if (config.enableDevFixtures) {
    console.log("[research-fundamental] Running in fixture mode");
    const mockFundamental = {
      as_of_utc: new Date().toISOString(),
      ticker: candidate.ticker,
      fundamental_assessment: "supports_upside" as const,
      financial_quality_score_0_100: 75,
      growth_score_0_100: 80,
      profitability_score_0_100: 70,
      cash_flow_score_0_100: 75,
      balance_sheet_score_0_100: 80,
      dilution_risk_score_0_100: 15,
      valuation_context_score_0_100: 65,
      financial_snapshot: {
        revenue_trend: "accelerating",
        margin_trend: "expanding",
        free_cash_flow_trend: "positive",
        cash_and_equivalents: 100000000,
        total_debt: 50000000,
        maturity_or_refinancing_notes: "No near-term maturities",
        shares_outstanding_trend: "stable",
        guidance_direction: "raised",
      },
      upside_supporting_facts: ["Revenue growth", "Margin expansion"],
      downside_supporting_facts: [],
      confirmed_dilution_or_financing_events: [],
      financial_red_flags: [],
      peer_context: [],
      source_evidence: [
        {
          source_type: "10-Q",
          url: "https://example.com/10q",
          published_or_filed_utc: new Date().toISOString(),
          supporting_fact: "Strong revenue growth",
        },
      ],
      key_uncertainties: [],
      recommended_action: "advance" as const,
    };

    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        fundamental_analysis: mockFundamental,
      },
    });

    console.log(
      `[research-fundamental] Job ${data.jobId} completed (fixture mode)`,
    );
    return;
  }

  // Build prompt
  const systemPrompt = buildFundamentalPrompt({
    asOfUtc: new Date().toISOString(),
    candidatePacket: JSON.stringify(candidate.outputJson, null, 2),
    verificationReport: JSON.stringify(
      (candidate.outputJson as Record<string, unknown>).catalyst_verification ||
        {},
      null,
      2,
    ),
    secFinancialData: "[]", // Would fetch from SEC
    earningsData: "[]", // Would fetch from sources
    peerData: "[]", // Would fetch from market data
    valuationData: "{}", // Would compute from market data
  });

  const userPrompt = `Analyze the fundamental quality and financial condition for ${data.ticker}`;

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
    `[research-fundamental] Calling ${provider.providerName} (${modelName}) for analysis`,
  );

  const startTime = Date.now();
  const inputContent = `${systemPrompt}\n\n${userPrompt}`;
  const inputHash = createHash("sha256").update(inputContent).digest("hex");

  try {
    const report = await provider.generateStructured({
      schema: fundamentalReportSchema,
      systemPrompt,
      userPrompt,
      promptVersion: FUNDAMENTAL_PROMPT_VERSION,
      agentName: "fundamental",
      modelName,
      sanitizeOutput: (raw: unknown) => sanitizeLlmMetadata(raw, {
        researchRunId: data.researchRunId,
        agentName: "fundamental",
      }),
    }) as z.infer<typeof fundamentalReportSchema>;

    const latencyMs = Date.now() - startTime;
    console.log(
      `[research-fundamental] Analysis completed in ${latencyMs}ms`,
    );

    // Record LLM call
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "fundamental",
      promptVersion: FUNDAMENTAL_PROMPT_VERSION,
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
        fundamental_analysis: report,
      },
    });

    console.log(
      `[research-fundamental] Job ${data.jobId} completed - Assessment: ${report.fundamental_assessment}`,
    );
  } catch (error) {
    const latencyMs = Date.now() - startTime;
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "fundamental",
      promptVersion: FUNDAMENTAL_PROMPT_VERSION,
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
