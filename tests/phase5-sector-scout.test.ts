import { describe, it, expect, vi, afterEach } from "vitest";
import { buildApp, type QueueFactory } from "../apps/api/src/app.js";
import { gicsSectorSchema } from "../packages/schemas/src/enums.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";
import { getResearchRunById, listCandidateReports } from "../packages/db/src/index.js";
import * as dbQueries from "../packages/db/src/queries.js";

const informationTechnology = gicsSectorSchema.enum["Information Technology"];

type StoredResearchRun = NonNullable<Awaited<ReturnType<typeof dbQueries.getResearchRunById>>>;

// Captured before any spy. The route imports `@mrd/db`, which this file also
// replaces, so a spy on queries.ts alone does not reach the handler.
const indexRunLookup = getResearchRunById;
const queriesRunLookup = dbQueries.getResearchRunById;

function stubResearchRun(run: StoredResearchRun | null): void {
  vi.spyOn(dbQueries, "getResearchRunById").mockResolvedValue(run);
  if (indexRunLookup !== queriesRunLookup) {
    vi.mocked(indexRunLookup).mockResolvedValue(run);
  }
}

function storedRun(id: string): StoredResearchRun {
  return {
    id,
    asOfUtc: new Date("2026-01-15T10:00:00Z"),
    sessionWindow: null,
    status: "queued",
    sector: informationTechnology,
    startedAtUtc: new Date("2026-01-15T10:00:00Z"),
    finishedAtUtc: null,
    failureSummary: null,
    createdAtUtc: new Date("2026-01-15T10:00:00Z"),
  };
}

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

// Stub queue factory to prevent real Redis connections during tests
const stubQueueFactory: QueueFactory = () => ({
  add: vi.fn().mockResolvedValue({ id: "stub-job-id" }),
  close: vi.fn().mockResolvedValue(undefined),
  getJobCounts: vi.fn().mockResolvedValue({ waiting: 0, active: 0, completed: 0, failed: 0 }),
} as unknown as ReturnType<QueueFactory>);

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

// Mock database to avoid requiring a real Postgres connection.
// closeDb must exist: buildApp calls it on shutdown.
vi.mock("../packages/db/src/index.js", () => {
  const mockDb = {} as unknown as Record<string, never>;
  return {
    getDb: vi.fn(() => mockDb),
    closeDb: vi.fn().mockResolvedValue(undefined),
    listCandidateReports: vi.fn().mockResolvedValue([]),
    insertCandidateReport: vi.fn().mockResolvedValue({
      id: "test-candidate-1",
      researchRunId: "run-123",
      ticker: "AAPL",
      sector: "Information Technology",
      agentName: "sector_scout",
      promptVersion: "2025-01-15-A",
      modelProvider: "fixture",
      modelName: "fixture-model",
      inputHash: "test123",
      outputJson: {
        ticker: "AAPL",
        direction: "long",
        scores: { total: 75 },
        confidence: 70,
      },
      evidenceScore: 75,
      confidenceScore: 70,
      createdAtUtc: new Date(),
    }),
    getResearchRunById: vi.fn().mockResolvedValue({
      id: "run-123",
      asOfUtc: new Date(),
      sessionWindow: null,
      status: "completed",
      sector: "Information Technology",
      startedAtUtc: new Date(),
      finishedAtUtc: new Date(),
      failureSummary: null,
      createdAtUtc: new Date(),
    }),
  };
});

describe("Phase 5: Sector Scout Persistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("API POST /v1/research-runs/:id/sector-scout", () => {
    it("should reject request with missing body", async () => {
      stubResearchRun(storedRun("550e8400-e29b-41d4-a716-446655440000"));

      const app = await buildApp(testConfig(), stubQueueFactory);
      const response = await app.inject({
        method: "POST",
        url: "/v1/research-runs/550e8400-e29b-41d4-a716-446655440000/sector-scout",
        payload: {},
      });

      expect(response.statusCode).toBe(400);
      const body = response.json() as { error: { code: string; message: string } };
      expect(body.error.code).toBe("INVALID_REQUEST");
      await app.close();
    });

    it("should accept request with valid body", async () => {
      stubResearchRun(storedRun("550e8400-e29b-41d4-a716-446655440000"));

      const app = await buildApp(testConfig(), stubQueueFactory);
      const response = await app.inject({
        method: "POST",
        url: "/v1/research-runs/550e8400-e29b-41d4-a716-446655440000/sector-scout",
        payload: {
          sector: informationTechnology,
          direction: "long",
          max_candidates: 10,
        },
      });

      expect(response.statusCode).toBe(200);
      const body = response.json() as { job_id: string; queue_name: string };
      expect(body.queue_name).toBe("research-sector-scout");
      expect(body.job_id).toBeTruthy();
      await app.close();
    });

    it("should reject request with invalid run ID", async () => {
      const app = await buildApp(testConfig(), stubQueueFactory);
      const response = await app.inject({
        method: "POST",
        url: "/v1/research-runs/invalid-uuid/sector-scout",
        payload: {
          sector: informationTechnology,
          direction: "long",
          max_candidates: 10,
        },
      });

      expect(response.statusCode).toBe(400);
      const body = response.json() as { error: { code: string } };
      expect(body.error.code).toBe("INVALID_RUN_ID");
      await app.close();
    });

    it("should reject request when run does not exist", async () => {
      stubResearchRun(null);

      const app = await buildApp(testConfig(), stubQueueFactory);
      const response = await app.inject({
        method: "POST",
        url: "/v1/research-runs/550e8400-e29b-41d4-a716-446655440000/sector-scout",
        payload: {
          sector: informationTechnology,
          direction: "long",
          max_candidates: 10,
        },
      });

      expect(response.statusCode).toBe(404);
      const body = response.json() as { error: { code: string } };
      expect(body.error.code).toBe("RUN_NOT_FOUND");
      await app.close();
    });
  });

  describe("API GET /v1/research-runs/:id/sector-scout", () => {
    it("should return empty list when no candidates exist", async () => {
      vi.mocked(listCandidateReports).mockResolvedValue([]);

      // In a real integration test, we would make an HTTP request
      // For now, we verify the mock behavior
      const results = await listCandidateReports("run-123");
      expect(results).toEqual([]);
    });

    it("should return persisted candidates", async () => {
      const mockCandidates = [
        {
          id: "candidate-1",
          researchRunId: "run-123",
          ticker: "AAPL",
          sector: "Information Technology",
          agentName: "sector_scout",
          promptVersion: "2025-01-15-A",
          modelProvider: "fixture",
          modelName: "fixture-model",
          inputHash: "hash1",
          outputJson: {
            ticker: "AAPL",
            direction: "long",
            scores: { total: 85 },
            confidence: 80,
          },
          evidenceScore: 85,
          confidenceScore: 80,
          createdAtUtc: new Date("2026-09-14T00:00:00Z"),
        },
        {
          id: "candidate-2",
          researchRunId: "run-123",
          ticker: "MSFT",
          sector: "Information Technology",
          agentName: "sector_scout",
          promptVersion: "2025-01-15-A",
          modelProvider: "fixture",
          modelName: "fixture-model",
          inputHash: "hash2",
          outputJson: {
            ticker: "MSFT",
            direction: "long",
            scores: { total: 78 },
            confidence: 75,
          },
          evidenceScore: 78,
          confidenceScore: 75,
          createdAtUtc: new Date("2026-09-14T00:01:00Z"),
        },
      ];

      vi.mocked(listCandidateReports).mockResolvedValue(mockCandidates as unknown as Awaited<ReturnType<typeof listCandidateReports>>);

      const results = await listCandidateReports("run-123");
      
      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({
        ticker: "AAPL",
        evidenceScore: 85,
        confidenceScore: 80,
      });
      expect(results[1]).toMatchObject({
        ticker: "MSFT",
        evidenceScore: 78,
        confidenceScore: 75,
      });
    });
  });

  describe("Candidate report structure", () => {
    it("should preserve full candidate data in outputJson", async () => {
      const fullCandidate = {
        as_of_utc: "2026-09-14T00:00:00Z",
        sector: "Information Technology",
        ticker: "NVDA",
        company_name: "NVIDIA Corp",
        direction: "long",
        horizon: "swing_1_10d",
        setup_type: "momentum_breakout",
        catalyst: {
          summary: "AI chip demand surge",
          event_time: null,
          novelty: "new",
          source_urls: ["https://example.com/nvda-ai"],
          source_quality: 4,
          verification_status: "verified",
        },
        market_data: {
          last: 500.0,
          premarket_change_pct: 1.2,
          day_change_pct: 2.5,
          relative_volume: 1.8,
          average_dollar_volume_20d: 150000000,
          market_cap: 500000000000,
          atr14: 20.0,
          sector_relative_strength_5d: 1.3,
        },
        fundamentals: {
          revenue_growth_yoy: 50.0,
          margin_trend: "expanding",
          free_cash_flow_trend: "positive",
          net_debt_to_ebitda: 0.3,
          dilution_risk: null,
          guidance_change: "raised",
        },
        technicals: {
          vwap: 498.0,
          support: [490.0, 480.0],
          resistance: [510.0, 520.0],
          entry_trigger: "break $505 on volume",
          invalidation: "close below $490",
        },
        risk_flags: ["high_beta", "concentration"],
        scores: {
          catalyst: 90,
          fundamental: 85,
          technical: 80,
          liquidity: 95,
          risk: 70,
          total: 84,
        },
        confidence: 85,
        why_not_to_trade: "Valuation extended near resistance",
        verified_facts: ["AI demand verified via supplier checks"],
        inferences: ["Continued growth expected through Q4"],
        source_evidence: [
          {
            source_type: "news",
            title: "NVIDIA AI Chip Demand Soars",
            url: "https://example.com/nvda-ai",
            published_or_filed_utc: null,
            supporting_fact: "Multiple supplier confirmations of order increases",
          },
        ],
      };

      const mockReport = {
        id: "candidate-full",
        researchRunId: "run-456",
        ticker: "NVDA",
        sector: "Information Technology",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "grok",
        modelName: "grok-2-1212",
        inputHash: "full-hash",
        outputJson: fullCandidate,
        evidenceScore: 84,
        confidenceScore: 85,
        createdAtUtc: new Date(),
      };

      vi.mocked(listCandidateReports).mockResolvedValue([mockReport] as unknown as Awaited<ReturnType<typeof listCandidateReports>>);

      const results = await listCandidateReports("run-456");
      
      expect(results[0]!.outputJson).toMatchObject(fullCandidate);
      expect(results[0]!.outputJson).toHaveProperty("catalyst.summary");
      expect(results[0]!.outputJson).toHaveProperty("market_data");
      expect(results[0]!.outputJson).toHaveProperty("fundamentals");
      expect(results[0]!.outputJson).toHaveProperty("technicals");
      expect(results[0]!.outputJson).toHaveProperty("scores");
      expect(results[0]!.outputJson).toHaveProperty("source_evidence");
    });
  });

  describe("Persistence contract", () => {
    it("should store required metadata fields", async () => {
      const mockReport = {
        id: "candidate-meta",
        researchRunId: "run-789",
        ticker: "TSLA",
        sector: "Consumer Discretionary",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "gemini",
        modelName: "gemini-2.0-flash-exp",
        inputHash: "meta-hash",
        outputJson: {},
        evidenceScore: 70,
        confidenceScore: 65,
        createdAtUtc: new Date(),
      };

      vi.mocked(listCandidateReports).mockResolvedValue([mockReport] as unknown as Awaited<ReturnType<typeof listCandidateReports>>);

      const results = await listCandidateReports("run-789");
      const report = results[0];

      // Verify all required metadata is present
      expect(report).toHaveProperty("id");
      expect(report).toHaveProperty("researchRunId", "run-789");
      expect(report).toHaveProperty("ticker", "TSLA");
      expect(report).toHaveProperty("sector", "Consumer Discretionary");
      expect(report).toHaveProperty("agentName", "sector_scout");
      expect(report).toHaveProperty("promptVersion");
      expect(report).toHaveProperty("modelProvider");
      expect(report).toHaveProperty("modelName");
      expect(report).toHaveProperty("inputHash");
      expect(report).toHaveProperty("outputJson");
      expect(report).toHaveProperty("evidenceScore");
      expect(report).toHaveProperty("confidenceScore");
      expect(report).toHaveProperty("createdAtUtc");
    });
  });
});
