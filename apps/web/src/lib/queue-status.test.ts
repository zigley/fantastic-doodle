import { describe, expect, it } from "vitest";
import { categorizeQueues } from "./queue-status.js";
import type { QueueStatus } from "./api.js";

function queue(queue_name: string): QueueStatus {
  return {
    queue_name,
    waiting: 1,
    active: 0,
    completed: 2,
    failed: 0,
  };
}

describe("categorizeQueues", () => {
  it("groups API queue_name rows without throwing", () => {
    const categorized = categorizeQueues([
      queue("ingest-market-data"),
      queue("research-sector-scout"),
      queue("evaluate-post-trade"),
      queue("notify-alerts"),
    ]);

    expect(categorized.ingestion.map((row) => row.queue_name)).toEqual([
      "ingest-market-data",
    ]);
    expect(categorized.research.map((row) => row.queue_name)).toEqual([
      "research-sector-scout",
    ]);
    expect(categorized.evaluation.map((row) => row.queue_name)).toEqual([
      "evaluate-post-trade",
    ]);
    expect(categorized.notifications.map((row) => row.queue_name)).toEqual([
      "notify-alerts",
    ]);
  });

  it("does not throw when queue_name is missing (legacy name-only rows)", () => {
    const malformed = {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
    } as unknown as QueueStatus;

    expect(() => categorizeQueues([malformed])).not.toThrow();
    expect(categorizeQueues([malformed])).toEqual({
      ingestion: [],
      research: [],
      evaluation: [],
      notifications: [],
    });
  });

  it("does not call name.startsWith, which throws TypeError on API queue_name rows", () => {
    const row = queue("research-sector-scout") as QueueStatus & { name?: string };
    expect(row.name).toBeUndefined();
    expect(() => row.name!.startsWith("research-")).toThrow(TypeError);
    expect(() => categorizeQueues([row])).not.toThrow();
  });
});
