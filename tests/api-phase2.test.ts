import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../apps/api/src/app.js";
import { FIXTURE_DAILY_BARS } from "../packages/providers/src/market-data/fixtures.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";
import * as dbQueries from "../packages/db/src/queries.js";

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

describe("API phase 2 routes", () => {
  afterEach(() => {
    delete process.env.GROK_API_KEY;
    vi.restoreAllMocks();
  });

  it("serves liveness without depending on Postgres", async () => {
    const app = await buildApp(testConfig());
    const response = await app.inject({ method: "GET", url: "/health/live" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { status: string; implementation_phase: number };
    expect(body.status).toBe("ok");
    expect(body.implementation_phase).toBe(2);
    await app.close();
  });

  it("reports provider status without secrets", async () => {
    process.env.GROK_API_KEY = "sk-do-not-echo";
    const app = await buildApp(testConfig());
    const response = await app.inject({ method: "GET", url: "/v1/providers/status" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      llm: { grok_api_key: { present: boolean } };
    };
    expect(body.llm.grok_api_key.present).toBe(true);
    expect(response.body).not.toContain("sk-do-not-echo");
    await app.close();
  });

  it("hides fixture market data unless the development switch is on", async () => {
    const app = await buildApp(testConfig({ enableDevFixtures: false }));
    const response = await app.inject({
      method: "GET",
      url: "/v1/dev/fixtures/market",
    });
    expect(response.statusCode).toBe(404);
    await app.close();
  });

  it("serves labeled fixture market data when enabled", async () => {
    const app = await buildApp(testConfig({ enableDevFixtures: true }));
    const response = await app.inject({
      method: "GET",
      url: "/v1/dev/fixtures/market",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      is_live: boolean;
      assets: Array<{ symbol: string }>;
      bars: Array<{ symbol: string }>;
    };
    expect(body.is_live).toBe(false);
    expect(body.assets.map((asset) => asset.symbol)).toEqual(["FIX1", "FIX2"]);
    expect(body.bars).toHaveLength(FIXTURE_DAILY_BARS.length);
    await app.close();
  });

  it("treats empty research lists as success", async () => {
    // Mock database queries to return empty arrays for this test
    // This allows the test to pass without requiring a live database connection
    vi.spyOn(dbQueries, "listResearchRuns").mockResolvedValue([]);
    vi.spyOn(dbQueries, "getLatestResearchRun").mockResolvedValue(null);
    vi.spyOn(dbQueries, "listSourceDocuments").mockResolvedValue([]);
    vi.spyOn(dbQueries, "listCandidateReports").mockResolvedValue([]);

    const app = await buildApp(testConfig());
    const runs = await app.inject({ method: "GET", url: "/v1/research-runs" });
    const latest = await app.inject({
      method: "GET",
      url: "/v1/research-runs/latest",
    });
    const sources = await app.inject({ method: "GET", url: "/v1/sources" });
    const candidates = await app.inject({ method: "GET", url: "/v1/candidates" });
    expect(runs.statusCode).toBe(200);
    expect(runs.json()).toEqual({ items: [] });
    expect(latest.statusCode).toBe(200);
    expect(latest.json()).toEqual({ run: null });
    expect(sources.statusCode).toBe(200);
    expect(sources.json()).toEqual({ items: [] });
    expect(candidates.statusCode).toBe(200);
    expect(candidates.json()).toEqual({ items: [], run_id: null });
    await app.close();
  });
});
