import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../apps/api/src/app.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";
import * as dbQueries from "../packages/db/src/queries.js";

vi.mock("ioredis", () => {
  class Redis {
    async connect(): Promise<void> {}
    async quit(): Promise<void> {}
    disconnect(): void {}
    async ping(): Promise<string> {
      return "PONG";
    }
  }
  return { Redis };
});

vi.mock("bullmq", () => {
  class Queue {
    async add(): Promise<{ id: string }> {
      return { id: "mock-job-1" };
    }
    async close(): Promise<void> {}
    async getJobCounts(): Promise<Record<string, number>> {
      return { waiting: 0, active: 0, completed: 0, failed: 0 };
    }
  }
  return { Queue };
});

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

const RUN_ID = "550e8400-e29b-41d4-a716-446655440000";

const mockRun = {
  id: RUN_ID,
  asOfUtc: new Date("2026-01-15T10:00:00Z"),
  sessionWindow: null,
  status: "queued",
  sector: "Technology",
  startedAtUtc: new Date("2026-01-15T10:00:00Z"),
  finishedAtUtc: null,
  failureSummary: null,
  createdAtUtc: new Date("2026-01-15T10:00:00Z"),
};

function mockRunLookup(): void {
  vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(mockRun);
  vi.spyOn(dbQueries, "listCandidateReports").mockResolvedValue([]);
}

describe("Analysis trigger request bodies", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const endpoints = [
    `/v1/research-runs/${RUN_ID}/verify-catalyst`,
    `/v1/research-runs/${RUN_ID}/fundamental`,
    `/v1/research-runs/${RUN_ID}/technical`,
    `/v1/research-runs/${RUN_ID}/risk`,
  ];

  it.each(endpoints)("accepts an empty JSON object on %s", async (url) => {
    mockRunLookup();
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "POST",
      url,
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      job_ids: [],
      queue_name: expect.stringMatching(/^research-/),
    });
    await app.close();
  });

  it.each(endpoints)("treats a missing JSON body as all-candidates on %s", async (url) => {
    mockRunLookup();
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "POST",
      url,
    });

    expect(response.statusCode).toBe(200);
    await app.close();
  });

  it.each(endpoints)(
    "accepts Content-Type application/json with an empty body on %s",
    async (url) => {
      mockRunLookup();
      const app = await buildApp(testConfig());
      const response = await app.inject({
        method: "POST",
        url,
        headers: { "content-type": "application/json" },
        payload: "",
      });

      expect(response.statusCode).not.toBe(400);
      const body = response.json() as { error?: { code?: string } };
      expect(body.error?.code).not.toBe("INVALID_REQUEST");
      expect(response.statusCode).toBe(200);
      await app.close();
    },
  );
});
