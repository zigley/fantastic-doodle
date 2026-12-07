import type { Job } from "bullmq";
import type { ResearchMacroJob } from "../queues/payloads.js";
import { researchMacroJobSchema } from "../queues/payloads.js";

/**
 * Processor for macro regime research jobs.
 * Phase 4: Stub implementation - marks job complete without running full analysis.
 * Phase 5+: Run macro regime analysis using LLM provider and market indicators.
 */
export async function processResearchMacro(
  job: Job<ResearchMacroJob>,
): Promise<void> {
  // Validate payload
  const data = researchMacroJobSchema.parse(job.data);

  console.log(
    `[research-macro] Processing job ${data.jobId} for run ${data.researchRunId}`,
  );

  // Phase 4 stub: Log analysis intent
  console.log(
    `[research-macro] Would analyze macro regime with indicators: ${data.indicators?.join(", ") || "default"}`,
  );

  // Simulate processing time
  await new Promise((resolve) => setTimeout(resolve, 200));

  console.log(`[research-macro] Job ${data.jobId} completed (stub)`);
}
