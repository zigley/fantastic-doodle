/**
 * Queue names for the BullMQ worker system.
 * Each queue corresponds to a specific pipeline stage or workflow.
 */
export const QUEUES = {
  // Ingestion queues
  INGEST_MARKET_DATA: "ingest-market-data",
  INGEST_SEC_FILINGS: "ingest-sec-filings",
  INGEST_NEWS: "ingest-news",

  // Research queues
  RESEARCH_MACRO: "research-macro",
  RESEARCH_SECTOR_SCOUT: "research-sector-scout",
  RESEARCH_VERIFY_CATALYST: "research-verify-catalyst",
  RESEARCH_FUNDAMENTAL: "research-fundamental",
  RESEARCH_TECHNICAL: "research-technical",
  RESEARCH_RISK: "research-risk",
  RESEARCH_ORCHESTRATOR: "research-orchestrator",

  // Evaluation and notification queues
  EVALUATE_POST_TRADE: "evaluate-post-trade",
  NOTIFY_ALERTS: "notify-alerts",
  GRADE_PICKS: "grade-picks",
  RESEARCH_REPEAT_CATALYSTS: "research-repeat-catalysts",
  MORNING_DIGEST: "research-morning-digest",
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/**
 * Validate that all queue names comply with BullMQ naming restrictions.
 * BullMQ does not allow colons (:) in queue names.
 */
export function validateQueueNames(): void {
  const invalidQueues = Object.entries(QUEUES).filter(([_, name]) =>
    name.includes(":"),
  );

  if (invalidQueues.length > 0) {
    throw new Error(
      `Invalid queue names detected (cannot contain ':'): ${invalidQueues.map(([key]) => key).join(", ")}`,
    );
  }
}

/**
 * Default job options. These MUST be set on the Queue (and on
 * upsertJobScheduler `opts`) — BullMQ reads attempts from the job/queue, not
 * the Worker. Spreading this onto WorkerOptions is a no-op for retries.
 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 3,
  backoff: {
    type: "exponential" as const,
    delay: 2000,
  },
  removeOnComplete: {
    age: 24 * 3600, // 24 hours
    count: 1000,
  },
  removeOnFail: {
    age: 7 * 24 * 3600, // 7 days
    count: 1000,
  },
};

/**
 * Default queue options shared across all queues.
 */
export const DEFAULT_QUEUE_OPTIONS = {
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
};

/**
 * Repeatable/cron jobs must carry attempts on the job template.
 * BullMQ does not read Worker `defaultJobOptions` for retries.
 */
export function attachScheduledJobOpts<T extends { name: string; data: unknown }>(
  job: T,
): T & { opts: typeof DEFAULT_JOB_OPTIONS } {
  return { ...job, opts: DEFAULT_JOB_OPTIONS };
}

/**
 * Worker concurrency limits per queue type.
 */
export const QUEUE_CONCURRENCY = {
  INGEST: 5,
  RESEARCH: 3,
  EVALUATE: 2,
  NOTIFY: 1,
} as const;
