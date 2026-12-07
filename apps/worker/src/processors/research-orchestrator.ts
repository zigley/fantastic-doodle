import type { Job } from "bullmq";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  getDb,
  getResearchRunById,
  listCandidateReports,
  replaceTradePlansForRun,
  insertAgentLlmCall,
  type TradePlanInsert,
} from "@mrd/db";
import { getAppConfig } from "@mrd/shared";
import { orchestratorDecisionSchema } from "@mrd/schemas";
import {
  buildOrchestratorPrompt,
  ORCHESTRATOR_PROMPT_VERSION,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchOrchestratorJob } from "../queues/payloads.js";
import { researchOrchestratorJobSchema } from "../queues/payloads.js";
import { collapseOrchestratorPlans } from "./orchestrator-plans.js";

/**
 * Processor for orchestrator jobs.
 * Phase 6: Real implementation using LLM provider and database persistence.
 *
 * Workflow:
 * 1. Load all candidate reports for the research run
 * 2. Apply evidence gates (verification, entry trigger, liquidity, data quality)
 * 3. Build orchestrator prompt with all analyses
 * 4. Call LLM provider to rank and classify candidates
 * 5. Persist trade plans with classification (intraday/swing/avoid lists)
 */
export async function processResearchOrchestrator(
  job: Job<ResearchOrchestratorJob>,
): Promise<void> {
  const data = researchOrchestratorJobSchema.parse(job.data);
  const config = getAppConfig();

  console.log(
    `[research-orchestrator] Processing job ${data.jobId} for run ${data.researchRunId}`,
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

  // Load research run and all candidate reports
  const db = getDb();
  const run = await getResearchRunById(data.researchRunId);

  if (!run) {
    throw new Error(`Research run ${data.researchRunId} not found`);
  }

  const candidates = await listCandidateReports(data.researchRunId);
  console.log(
    `[research-orchestrator] Loaded ${candidates.length} candidate reports for run ${data.researchRunId}`,
  );

  if (candidates.length === 0) {
    console.log("[research-orchestrator] No candidates to orchestrate");
    return;
  }

  // In fixture mode, create mock classifications
  if (config.enableDevFixtures) {
    console.log("[research-orchestrator] Running in fixture mode");

    // One transactional replace so concurrent orchestrator jobs (concurrency 3,
    // Date.now() job ids) cannot unique-crash or leave the run empty/mixed.
    const fixturePlans: TradePlanInsert[] = [];
    for (const candidate of candidates) {
      const outputJson = candidate.outputJson as Record<string, unknown>;
      const verification = outputJson.catalyst_verification as
        | Record<string, unknown>
        | undefined;
      const technical = outputJson.technical_analysis as
        | Record<string, unknown>
        | undefined;

      // Apply simple gates
      const isVerified =
        verification?.verification_status === "verified" ||
        verification?.verification_status === "partially_verified";
      const hasEntry = technical?.setup_status === "eligible";

      let classification = "research_only";
      let horizon = "swing_1_10d";

      if (isVerified && hasEntry) {
        classification = "eligible_long";
        horizon =
          technical?.trade_horizon === "intraday"
            ? "intraday"
            : "swing_1_10d";
      } else if (!isVerified) {
        classification = "rejected";
      }

      // Extract plan details safely with explicit type assertions
      const entryPlan = technical?.entry_plan as Record<string, unknown> | undefined;
      const exitPlan = technical?.exit_plan as Record<string, unknown> | undefined;
      const riskPlan = technical?.risk_plan as Record<string, unknown> | undefined;

      fixturePlans.push({
        researchRunId: data.researchRunId,
        ticker: candidate.ticker,
        classification,
        horizon,
        entryTrigger: String(entryPlan?.trigger ?? "No trigger defined"),
        entryLow: typeof entryPlan?.entry_zone_low === "number" ? entryPlan.entry_zone_low : null,
        entryHigh: typeof entryPlan?.entry_zone_high === "number" ? entryPlan.entry_zone_high : null,
        stopPrice: typeof riskPlan?.invalidation_stop === "number" ? riskPlan.invalidation_stop : null,
        target1: typeof exitPlan?.target_1 === "number" ? exitPlan.target_1 : null,
        target2: typeof exitPlan?.target_2 === "number" ? exitPlan.target_2 : null,
        trailingRule: exitPlan?.trailing_exit_rule ? String(exitPlan.trailing_exit_rule) : null,
        timeStop: riskPlan?.time_stop ? String(riskPlan.time_stop) : null,
        rewardRisk: typeof technical?.reward_risk_estimate === "number" ? technical.reward_risk_estimate : null,
        status: "active",
        invalidationReason: null,
        planJson: {
          candidate_id: candidate.id,
          orchestrator_notes: "Fixture mode classification",
        },
      });
    }

    await replaceTradePlansForRun(data.researchRunId, fixturePlans);

    console.log(
      `[research-orchestrator] Job ${data.jobId} completed (fixture mode)`,
    );
    return;
  }

  // Build orchestrator prompt with all candidate analyses
  const sectorScoutReports = candidates.map((c) => ({
    ticker: c.ticker,
    agent_name: c.agentName,
    output: c.outputJson,
  }));

  const verificationReports = candidates
    .map((c) => {
      const outputJson = c.outputJson as Record<string, unknown>;
      return outputJson.catalyst_verification || null;
    })
    .filter((r) => r !== null);

  const fundamentalReports = candidates
    .map((c) => {
      const outputJson = c.outputJson as Record<string, unknown>;
      return outputJson.fundamental_analysis || null;
    })
    .filter((r) => r !== null);

  const technicalReports = candidates
    .map((c) => {
      const outputJson = c.outputJson as Record<string, unknown>;
      return outputJson.technical_analysis || null;
    })
    .filter((r) => r !== null);

  const riskReports = candidates
    .map((c) => {
      const outputJson = c.outputJson as Record<string, unknown>;
      return outputJson.risk_analysis || null;
    })
    .filter((r) => r !== null);

  const systemPrompt = buildOrchestratorPrompt({
    asOfUtc: run.asOfUtc.toISOString(),
    macroReport: "{}", // Would fetch from macro agent
    sectorScoutReports: JSON.stringify(sectorScoutReports, null, 2),
    verificationReports: JSON.stringify(verificationReports, null, 2),
    fundamentalReports: JSON.stringify(fundamentalReports, null, 2),
    technicalReports: JSON.stringify(technicalReports, null, 2),
    openingReactionReports: "[]", // Not implemented in Phase 6
    riskReports: JSON.stringify(riskReports, null, 2),
    optionsReports: "[]", // Not implemented in Phase 6
    portfolioRiskReport: "{}", // Would fetch from portfolio risk filter
    computedScores: "{}", // Would compute from @mrd/scoring
  });

  const userPrompt = `Rank and classify ${candidates.length} candidates for research run ${data.researchRunId}`;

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
    `[research-orchestrator] Calling ${provider.providerName} (${modelName}) for orchestration`,
  );

  const startTime = Date.now();
  const inputContent = `${systemPrompt}\n\n${userPrompt}`;
  const inputHash = createHash("sha256").update(inputContent).digest("hex");

  try {
    const report = await provider.generateStructured({
      schema: orchestratorDecisionSchema,
      systemPrompt,
      userPrompt,
      promptVersion: ORCHESTRATOR_PROMPT_VERSION,
      agentName: "orchestrator",
      modelName,
    }) as z.infer<typeof orchestratorDecisionSchema>;

    const latencyMs = Date.now() - startTime;
    console.log(
      `[research-orchestrator] Orchestration completed in ${latencyMs}ms`,
    );

    // Record LLM call
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "orchestrator",
      promptVersion: ORCHESTRATOR_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: JSON.stringify(report),
      parsedOk: true,
      usageJson: {},
      latencyMs,
    });

    // One transactional replace: lock the run, delete prior plans, insert
    // one row per ticker (rejected wins over classified).
    const plans: TradePlanInsert[] = [];
    for (const plan of collapseOrchestratorPlans(report)) {
      const candidateData = candidates.find((c) => c.ticker === plan.ticker);
      if (!candidateData) continue;

      if (plan.kind === "rejected") {
        plans.push({
          researchRunId: data.researchRunId,
          ticker: plan.rejected.ticker,
          classification: "rejected",
          horizon: "n/a",
          entryTrigger: "n/a",
          entryLow: null,
          entryHigh: null,
          stopPrice: null,
          target1: null,
          target2: null,
          trailingRule: null,
          timeStop: null,
          rewardRisk: null,
          status: "rejected",
          invalidationReason: plan.rejected.reason,
          planJson: {
            candidate_id: candidateData.id,
            orchestrator_classification: plan.rejected,
          },
        });
        continue;
      }

      const outputJson = candidateData.outputJson as Record<string, unknown>;
      const technical = outputJson.technical_analysis as
        | Record<string, unknown>
        | undefined;

      const entryPlan = technical?.entry_plan as Record<string, unknown> | undefined;
      const exitPlan = technical?.exit_plan as Record<string, unknown> | undefined;
      const riskPlan = technical?.risk_plan as Record<string, unknown> | undefined;

      plans.push({
        researchRunId: data.researchRunId,
        ticker: plan.classified.ticker,
        classification: plan.classified.classification,
        horizon: plan.classified.horizon as string,
        entryTrigger: String(entryPlan?.trigger || "No trigger defined"),
        entryLow: typeof entryPlan?.entry_zone_low === "number" ? entryPlan.entry_zone_low : null,
        entryHigh: typeof entryPlan?.entry_zone_high === "number" ? entryPlan.entry_zone_high : null,
        stopPrice: typeof riskPlan?.invalidation_stop === "number" ? riskPlan.invalidation_stop : null,
        target1: typeof exitPlan?.target_1 === "number" ? exitPlan.target_1 : null,
        target2: typeof exitPlan?.target_2 === "number" ? exitPlan.target_2 : null,
        trailingRule: exitPlan?.trailing_exit_rule ? String(exitPlan.trailing_exit_rule) : null,
        timeStop: riskPlan?.time_stop ? String(riskPlan.time_stop) : null,
        rewardRisk: typeof technical?.reward_risk_estimate === "number" ? technical.reward_risk_estimate : null,
        status: "active",
        invalidationReason: null,
        planJson: {
          candidate_id: candidateData.id,
          orchestrator_classification: plan.classified,
        },
      });
    }
    if (plans.length === 0) {
      console.log(
        `[research-orchestrator] Empty classified/rejected set after matching candidates for run ${data.researchRunId}; leaving existing trade plans in place`,
      );
    }
    await replaceTradePlansForRun(data.researchRunId, plans);

    console.log(
      `[research-orchestrator] Job ${data.jobId} completed - Eligible: ${report.research_quality_metrics?.eligible_candidates || 0}`,
    );
  } catch (error) {
    const latencyMs = Date.now() - startTime;
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "orchestrator",
      promptVersion: ORCHESTRATOR_PROMPT_VERSION,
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
