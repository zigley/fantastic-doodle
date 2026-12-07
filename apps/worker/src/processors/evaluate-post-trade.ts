import type { Job } from "bullmq";
import type { EvaluatePostTradeJob } from "../queues/payloads.js";
import { evaluatePostTradeJobSchema } from "../queues/payloads.js";

/**
 * Processor for post-trade evaluation jobs.
 * Phase 4: Stub implementation.
 * Phase 5+: Evaluate trade performance and update agent learning.
 */
export async function processEvaluatePostTrade(
  job: Job<EvaluatePostTradeJob>,
): Promise<void> {
  const data = evaluatePostTradeJobSchema.parse(job.data);

  console.log(
    `[evaluate-post-trade] Processing job ${data.jobId} for trade ${data.tradeId}`,
  );
  console.log(
    `[evaluate-post-trade] Would evaluate ${data.direction} ${data.ticker} trade: ${data.pnlPercent.toFixed(2)}% PnL`,
  );

  await new Promise((resolve) => setTimeout(resolve, 150));
  console.log(`[evaluate-post-trade] Job ${data.jobId} completed (stub)`);
}
