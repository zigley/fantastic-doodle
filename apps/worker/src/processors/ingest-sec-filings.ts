import type { Job } from "bullmq";
import { ingestSecFilings } from "../ingest/sec-filings.js";
import type { IngestSecFilingsJob } from "../queues/payloads.js";
import { ingestSecFilingsJobSchema } from "../queues/payloads.js";

/**
 * Persist EDGAR filing metadata (or labeled FIX1/FIX2 fixtures).
 * Fails closed without a real SEC_USER_AGENT when ENABLE_DEV_FIXTURES is false.
 */
export async function processIngestSecFilings(
  job: Job<IngestSecFilingsJob>,
): Promise<void> {
  const data = ingestSecFilingsJobSchema.parse(job.data);
  console.log(
    `[ingest-sec-filings] Processing job ${data.jobId} for ${data.tickers.length} tickers`,
  );
  const result = await ingestSecFilings(data);
  console.log(
    `[ingest-sec-filings] Job ${data.jobId} completed provider=${result.provider} filings=${result.filingsPersisted}`,
  );
}
