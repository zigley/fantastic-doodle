import { Worker, type WorkerOptions } from "bullmq";
import { Redis } from "ioredis";
import {
  QUEUES,
  QUEUE_CONCURRENCY,
  validateQueueNames,
} from "./queues/constants.js";
import * as processors from "./processors/index.js";

export type WorkerRegistry = {
  workers: Worker[];
  shutdown: () => Promise<void>;
};

/**
 * Register all BullMQ workers with their processors.
 * @param connection - Redis connection instance
 * @param concurrency - Optional concurrency override (defaults from env or constants)
 * @returns Worker registry with shutdown function
 */
export function registerWorkers(
  connection: Redis,
  _concurrency?: number,
): WorkerRegistry {
  // Validate queue names before creating workers
  validateQueueNames();

  // Attempts/backoff are Queue job options (see registerSchedules). Worker
  // ignores defaultJobOptions, so spreading DEFAULT_QUEUE_OPTIONS here would
  // not retry scheduled scouts after a transient LLM/provider failure.
  const baseOptions: WorkerOptions = {
    connection,
  };

  const workers: Worker[] = [
    // Ingestion workers
    new Worker(QUEUES.INGEST_MARKET_DATA, processors.processIngestMarketData, {
      ...baseOptions,
      concurrency: QUEUE_CONCURRENCY.INGEST,
    }),
    new Worker(
      QUEUES.INGEST_SEC_FILINGS,
      processors.processIngestSecFilings,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.INGEST,
      },
    ),
    new Worker(QUEUES.INGEST_NEWS, processors.processIngestNews, {
      ...baseOptions,
      concurrency: QUEUE_CONCURRENCY.INGEST,
    }),

    // Research workers
    new Worker(QUEUES.RESEARCH_MACRO, processors.processResearchMacro, {
      ...baseOptions,
      concurrency: QUEUE_CONCURRENCY.RESEARCH,
    }),
    new Worker(
      QUEUES.RESEARCH_SECTOR_SCOUT,
      processors.processResearchSectorScout,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.RESEARCH,
      },
    ),
    new Worker(
      QUEUES.RESEARCH_VERIFY_CATALYST,
      processors.processResearchVerifyCatalyst,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.RESEARCH,
      },
    ),
    new Worker(
      QUEUES.RESEARCH_FUNDAMENTAL,
      processors.processResearchFundamental,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.RESEARCH,
      },
    ),
    new Worker(
      QUEUES.RESEARCH_TECHNICAL,
      processors.processResearchTechnicalJob,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.RESEARCH,
      },
    ),
    new Worker(QUEUES.RESEARCH_RISK, processors.processResearchRisk, {
      ...baseOptions,
      concurrency: QUEUE_CONCURRENCY.RESEARCH,
    }),
    new Worker(
      QUEUES.RESEARCH_ORCHESTRATOR,
      processors.processResearchOrchestrator,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.RESEARCH,
      },
    ),

    // Evaluation worker
    new Worker(
      QUEUES.EVALUATE_POST_TRADE,
      processors.processEvaluatePostTrade,
      {
        ...baseOptions,
        concurrency: QUEUE_CONCURRENCY.EVALUATE,
      },
    ),

    // Notification worker
    new Worker(QUEUES.NOTIFY_ALERTS, processors.processNotifyAlerts, {
      ...baseOptions,
      concurrency: QUEUE_CONCURRENCY.NOTIFY,
    }),

    // Pick grading worker
    new Worker(QUEUES.GRADE_PICKS, processors.processGradePicks, {
      ...baseOptions,
      concurrency: 1, // Single-threaded to avoid DB contention
    }),

    // Watchlist repeat-catalyst sweep. Persists dashboard rows only.
    new Worker(
      QUEUES.RESEARCH_REPEAT_CATALYSTS,
      processors.processRepeatCatalystAlerts,
      {
        ...baseOptions,
        concurrency: 1,
      },
    ),
    // Morning digest. Dashboard cache only.
    new Worker(QUEUES.MORNING_DIGEST, processors.processMorningDigest, {
      ...baseOptions,
      concurrency: 1,
    }),
  ];

  // Set up error handlers for all workers
  for (const worker of workers) {
    worker.on("failed", (job, err) => {
      console.error(
        `[${worker.name}] Job ${job?.id} failed:`,
        err.message,
        err,
      );
    });

    worker.on("error", (err) => {
      console.error(`[${worker.name}] Worker error:`, err);
    });

    worker.on("ready", () => {
      console.log(
        `[${worker.name}] Worker ready (concurrency: ${worker.opts.concurrency})`,
      );
    });
  }

  const shutdown = async (): Promise<void> => {
    console.log("Shutting down workers...");
    await Promise.all(workers.map((w) => w.close()));
    console.log("All workers closed");
  };

  return { workers, shutdown };
}
