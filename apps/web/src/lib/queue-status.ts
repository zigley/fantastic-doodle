import type { QueueStatus } from "./api";

export type QueueCategory = "ingestion" | "research" | "evaluation" | "notifications";

export type CategorizedQueues = Record<QueueCategory, QueueStatus[]>;

/**
 * Group queue-status rows by pipeline stage.
 * Uses `queue_name` from the API contract; a missing name is treated as
 * uncategorized rather than throwing (the previous `name.startsWith` path
 * crashed the Queue Status page whenever the API returned data).
 */
export function categorizeQueues(queues: QueueStatus[]): CategorizedQueues {
  const categorized: CategorizedQueues = {
    ingestion: [],
    research: [],
    evaluation: [],
    notifications: [],
  };

  for (const queue of queues) {
    const name = queue.queue_name;
    if (typeof name !== "string" || name.length === 0) {
      continue;
    }
    if (name.startsWith("ingest-")) {
      categorized.ingestion.push(queue);
    } else if (name.startsWith("research-")) {
      categorized.research.push(queue);
    } else if (name.startsWith("evaluate-")) {
      categorized.evaluation.push(queue);
    } else if (name.startsWith("notify-")) {
      categorized.notifications.push(queue);
    }
  }

  return categorized;
}
