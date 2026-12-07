import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp, type QueueFactory } from "../apps/api/src/app.js";
import { gicsSectorSchema } from "../packages/schemas/src/enums.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";
import * as dbQueries from "../packages/db/src/queries.js";

const defaultSector = gicsSectorSchema.enum["Information Technology"];

// Stub queue factory to prevent real Redis connections during tests
const stubQueueFactory: QueueFactory = () => ({
  add: vi.fn().mockResolvedValue({ id: "stub-job-id" }),
  close: vi.fn().mockResolvedValue(undefined),
  getJobCounts: vi.fn().mockResolvedValue({ waiting: 0, active: 0, completed: 0, failed: 0 }),
} as unknown as ReturnType<QueueFactory>);

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

describe("Create research run", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a research run with default sector", async () => {
    const mockRun = {
      id: "550e8400-e29b-41d4-a716-446655440000",
      asOfUtc: new Date("2026-01-15T10:00:00Z"),
      sessionWindow: null,
      status: "queued",
      sector: defaultSector,
      startedAtUtc: new Date("2026-01-15T10:00:00Z"),
      finishedAtUtc: null,
      failureSummary: null,
      createdAtUtc: new Date("2026-01-15T10:00:00Z"),
    };

    vi.spyOn(dbQueries, "insertResearchRun").mockResolvedValue(mockRun);
    vi.spyOn(dbQueries, "populateUniverseForRun").mockResolvedValue(0);

    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "POST",
      url: "/v1/research-runs",
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      id: string;
      status: string;
      sector: string;
    };
    expect(body.id).toBe(mockRun.id);
    expect(body.status).toBe("queued");
    expect(body.sector).toBe(defaultSector);
    expect(dbQueries.insertResearchRun).toHaveBeenCalledWith({
      sector: defaultSector,
      sessionWindow: undefined,
    });

    await app.close();
  });

  it("creates a research run with custom sector", async () => {
    const mockRun = {
      id: "550e8400-e29b-41d4-a716-446655440001",
      asOfUtc: new Date("2026-01-15T10:00:00Z"),
      sessionWindow: null,
      status: "queued",
      sector: "Healthcare",
      startedAtUtc: new Date("2026-01-15T10:00:00Z"),
      finishedAtUtc: null,
      failureSummary: null,
      createdAtUtc: new Date("2026-01-15T10:00:00Z"),
    };

    vi.spyOn(dbQueries, "insertResearchRun").mockResolvedValue(mockRun);

    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "POST",
      url: "/v1/research-runs",
      payload: {
        sector: "Healthcare",
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      id: string;
      status: string;
      sector: string;
    };
    expect(body.sector).toBe("Healthcare");
    expect(dbQueries.insertResearchRun).toHaveBeenCalledWith({
      sector: "Healthcare",
      sessionWindow: undefined,
    });

    await app.close();
  });

  it("creates a research run with session window", async () => {
    const mockRun = {
      id: "550e8400-e29b-41d4-a716-446655440002",
      asOfUtc: new Date("2026-01-15T10:00:00Z"),
      sessionWindow: "premarket",
      status: "queued",
      sector: "Technology",
      startedAtUtc: new Date("2026-01-15T10:00:00Z"),
      finishedAtUtc: null,
      failureSummary: null,
      createdAtUtc: new Date("2026-01-15T10:00:00Z"),
    };

    vi.spyOn(dbQueries, "insertResearchRun").mockResolvedValue(mockRun);
    vi.spyOn(dbQueries, "populateUniverseForRun").mockResolvedValue(0);

    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "POST",
      url: "/v1/research-runs",
      payload: {
        sector: "Technology",
        session_window: "premarket",
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      id: string;
      session_window: string | null;
    };
    expect(body.session_window).toBe("premarket");
    expect(dbQueries.insertResearchRun).toHaveBeenCalledWith({
      sector: "Technology",
      sessionWindow: "premarket",
    });

    await app.close();
  });

  it("rejects invalid request body", async () => {
    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "POST",
      url: "/v1/research-runs",
      payload: {
        sector: "", // Empty string is invalid
      },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json() as { error: { code: string } };
    expect(body.error.code).toBe("INVALID_REQUEST");

    await app.close();
  });

  it("rejects a session window that is not the stored enum before insert", async () => {
    const insert = vi.spyOn(dbQueries, "insertResearchRun");
    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "POST",
      url: "/v1/research-runs",
      payload: {
        sector: "Information Technology",
        session_window: "overnight",
      },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json() as { error: { code: string } };
    expect(body.error.code).toBe("INVALID_REQUEST");
    expect(insert).not.toHaveBeenCalled();

    await app.close();
  });

  it("returns the latest run when a stored session window is not in the enum", async () => {
    vi.spyOn(dbQueries, "getLatestResearchRun").mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440003",
      asOfUtc: new Date("2026-01-15T10:00:00Z"),
      sessionWindow: "overnight",
      status: "queued",
      sector: "Information Technology",
      startedAtUtc: new Date("2026-01-15T10:00:00Z"),
      finishedAtUtc: null,
      failureSummary: null,
      createdAtUtc: new Date("2026-01-15T10:00:00Z"),
    });

    const app = await buildApp(testConfig(), stubQueueFactory);
    const response = await app.inject({
      method: "GET",
      url: "/v1/research-runs/latest",
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      run: { id: string; session_window: string | null };
    };
    expect(body.run.id).toBe("550e8400-e29b-41d4-a716-446655440003");
    expect(body.run.session_window).toBeNull();

    await app.close();
  });
});
