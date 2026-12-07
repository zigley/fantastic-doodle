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
  status: "complete",
  sector: "Information Technology",
  startedAtUtc: new Date("2026-01-15T10:00:00Z"),
  finishedAtUtc: new Date("2026-01-15T10:05:00Z"),
  failureSummary: null,
  createdAtUtc: new Date("2026-01-15T10:00:00Z"),
};

describe("GET /v1/research-runs/:id/universe", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns every stored universe member for the run (eligible and excluded)", async () => {
    vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(mockRun);
    const listSpy = vi.spyOn(dbQueries, "listUniverseMembersForRun").mockResolvedValue([
      {
        ticker: "AAA",
        securityName: "Alpha Corp",
        sector: "Information Technology",
        eligible: true,
        exclusionReason: null,
      },
      {
        ticker: "BBB",
        securityName: "BBB",
        sector: "Information Technology",
        eligible: false,
        exclusionReason: "below_min_dollar_volume",
      },
    ]);

    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: `/v1/research-runs/${RUN_ID}/universe`,
    });

    expect(response.statusCode).toBe(200);
    expect(listSpy).toHaveBeenCalledWith(RUN_ID);
    expect(response.json()).toEqual({
      run_id: RUN_ID,
      run_sector: "Information Technology",
      stored: true,
      items: [
        {
          ticker: "AAA",
          security_name: "Alpha Corp",
          sector: "Information Technology",
          eligible: true,
          exclusion_reason: null,
        },
        {
          ticker: "BBB",
          security_name: null,
          sector: "Information Technology",
          eligible: false,
          exclusion_reason: "below_min_dollar_volume",
        },
      ],
    });
    await app.close();
  });

  it("reports stored=false with no items when the run has no universe rows", async () => {
    vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(mockRun);
    vi.spyOn(dbQueries, "listUniverseMembersForRun").mockResolvedValue([]);

    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: `/v1/research-runs/${RUN_ID}/universe`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      run_id: RUN_ID,
      run_sector: "Information Technology",
      stored: false,
      items: [],
    });
    await app.close();
  });

  it("returns 404 when the run does not exist", async () => {
    vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(null);
    const listSpy = vi.spyOn(dbQueries, "listUniverseMembersForRun").mockResolvedValue([]);

    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: `/v1/research-runs/${RUN_ID}/universe`,
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "RUN_NOT_FOUND" } });
    expect(listSpy).not.toHaveBeenCalled();
    await app.close();
  });

  it("skips unmappable rows instead of failing the whole list", async () => {
    vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(mockRun);
    vi.spyOn(dbQueries, "listUniverseMembersForRun").mockResolvedValue([
      {
        ticker: "AAA",
        securityName: "Alpha Corp",
        sector: "Information Technology",
        eligible: true,
        exclusionReason: null,
      },
      {
        ticker: "   ",
        securityName: "No ticker",
        sector: "Information Technology",
        eligible: true,
        exclusionReason: null,
      },
      {
        ticker: "BBB",
        securityName: "Beta Corp",
        sector: "",
        eligible: true,
        exclusionReason: null,
      },
    ]);

    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: `/v1/research-runs/${RUN_ID}/universe`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      run_id: RUN_ID,
      run_sector: "Information Technology",
      stored: true,
      items: [
        {
          ticker: "AAA",
          security_name: "Alpha Corp",
          sector: "Information Technology",
          eligible: true,
          exclusion_reason: null,
        },
      ],
    });
    await app.close();
  });

  it("returns 400 for a non-UUID run id", async () => {
    const runSpy = vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(null);

    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: "/v1/research-runs/not-a-uuid/universe",
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_RUN_ID" } });
    expect(runSpy).not.toHaveBeenCalled();
    await app.close();
  });
});
