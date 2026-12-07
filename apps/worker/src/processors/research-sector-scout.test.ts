import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Job } from "bullmq";
import type { ResearchSectorScoutJob } from "../queues/payloads.js";
import { SCHEDULED_RUN_PLACEHOLDER } from "./placeholder-run.js";
import { processResearchSectorScout } from "./research-sector-scout.js";

// Mock dependencies
vi.mock("@mrd/db", () => ({
  getDb: vi.fn(() => ({})),
  getUniverseMembersByRunAndSector: vi.fn(),
  insertCandidateReport: vi.fn(),
  getResearchRunById: vi.fn(),
  updateResearchRunStatus: vi.fn(),
  insertResearchRun: vi.fn(),
  insertAgentLlmCall: vi.fn(),
  getLatestBarPerSymbol: vi.fn(() => Promise.resolve([])),
  upsertMarketBars: vi.fn(),
  listResearchRuns: vi.fn(() => Promise.resolve([])),
  copyUniverseMembers: vi.fn(),
  populateUniverseForRun: vi.fn(() => Promise.resolve(0)),
  bulkInsertUniverseMembers: vi.fn(),
  getRecentNewsForSymbols: vi.fn(() => Promise.resolve([])),
  listWatchlist: vi.fn(async () => []),
  listSectorScoutReportsForTickers: vi.fn(async () => []),
  listWatchlistCatalystFingerprints: vi.fn(async () => []),
  insertWatchlistCatalystAlerts: vi.fn(async () => 0),
  candidateReports: {},
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(),
}));

vi.mock("@mrd/providers", () => ({
  createLlmProvider: vi.fn(),
  createMarketDataProvider: vi.fn(),
  fetchScoutSnapshots: vi.fn(),
}));

vi.mock("../universe/dynamic-universe.js", () => ({
  buildDynamicUniverse: vi.fn(),
}));

vi.mock("@mrd/shared", async () => {
  const actual = await vi.importActual<typeof import("@mrd/shared")>("@mrd/shared");
  return {
    ...actual,
    getAppConfig: vi.fn(() => ({
      enableDevFixtures: false,
    })),
  };
});

// Mock BullMQ to prevent real Redis connections during tests
vi.mock("bullmq", () => ({
  Queue: vi.fn(() => ({
    add: vi.fn(),
    close: vi.fn(),
  })),
  Worker: vi.fn(),
  Job: vi.fn(),
}));

import { 
  getDb,
  insertResearchRun,
  getUniverseMembersByRunAndSector, 
  insertCandidateReport,
  getResearchRunById,
  updateResearchRunStatus,
  getLatestBarPerSymbol,
  populateUniverseForRun,
} from "@mrd/db";
import {
  createLlmProvider,
  fetchScoutSnapshots,
  type LlmProvider,
  type MarketSnapshot,
} from "@mrd/providers";
import { getAppConfig } from "@mrd/shared";
import { buildDynamicUniverse } from "../universe/dynamic-universe.js";

function asMock<T>(value: unknown): T {
  return value as T;
}

describe("processResearchSectorScout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default mock for getResearchRunById - return a queued run
    vi.mocked(getResearchRunById).mockResolvedValue({
      id: "test-run-id",
      asOfUtc: new Date(),
      sessionWindow: null,
      status: "queued",
      sector: "Information Technology",
      startedAtUtc: new Date(),
      finishedAtUtc: null,
      failureSummary: null,
      createdAtUtc: new Date(),
    });
  });

  describe("fail-closed behavior", () => {
    it("should throw error when no LLM provider is configured and fixtures are disabled", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);
      
      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(null));

      const job = {
        data: {
          jobId: "test-scout-1",
          enqueuedAt: Date.now(),
          researchRunId: "11111111-1111-4111-a111-111111111111",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).rejects.toThrow(
        "No LLM provider configured"
      );
    });

    it("should succeed in fixture mode without LLM provider", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: true,
      } as ReturnType<typeof getAppConfig>);

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "AAPL",
          security_name: "Apple Inc",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 50000000,
          last_price: 150.0,
        },
        {
          ticker: "MSFT",
          security_name: "Microsoft Corp",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 60000000,
          last_price: 300.0,
        },
      ]);

      vi.mocked(insertCandidateReport).mockResolvedValue({
        id: "candidate-123",
        researchRunId: "run-123",
        ticker: "AAPL",
        sector: "Information Technology",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "fixture",
        modelName: "fixture-model",
        inputHash: "abc123",
        outputJson: {},
        evidenceScore: 75,
        confidenceScore: 70,
        createdAtUtc: new Date(),
      });

      const job = {
        data: {
          jobId: "test-scout-2",
          enqueuedAt: Date.now(),
          researchRunId: "11111111-1111-4111-a111-111111111111",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 2,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
      
      // Verify candidates were persisted
      expect(insertCandidateReport).toHaveBeenCalledTimes(2);
      expect(insertCandidateReport).toHaveBeenCalledWith(
        expect.objectContaining({
          researchRunId: "11111111-1111-4111-a111-111111111111",
          ticker: expect.any(String),
          sector: "Information Technology",
          agentName: "sector_scout",
          modelProvider: "fixture",
          modelName: "fixture-model",
        })
      );
    });
  });

  describe("empty universe handling", () => {
    it("should complete successfully when no eligible members exist", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: true,
      } as ReturnType<typeof getAppConfig>);

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([]);

      const job = {
        data: {
          jobId: "test-scout-3",
          enqueuedAt: Date.now(),
          researchRunId: "11111111-1111-4111-a111-111111111111",
          sector: "Materials",
          direction: "short" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
      
      // Should not attempt to persist anything
      expect(insertCandidateReport).not.toHaveBeenCalled();
    });
  });

  describe("with mocked LLM provider", () => {
    it("should persist candidates from LLM response", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [
            {
              as_of_utc: "2026-09-14T00:00:00Z",
              sector: "Information Technology",
              ticker: "NVDA",
              company_name: "NVIDIA Corp",
              direction: "long",
              horizon: "swing_1_10d",
              setup_type: "breakout",
              catalyst: {
                summary: "AI chip demand surge",
                event_time: null,
                novelty: "new",
                source_urls: ["https://example.com"],
                source_quality: 4,
                verification_status: "verified",
              },
              market_data: {
                last: 500.0,
                premarket_change_pct: 1.0,
                day_change_pct: 2.0,
                relative_volume: 1.5,
                average_dollar_volume_20d: 100000000,
                market_cap: 500000000000,
                atr14: 15.0,
                sector_relative_strength_5d: 1.2,
              },
              fundamentals: {
                revenue_growth_yoy: 50.0,
                margin_trend: "expanding",
                free_cash_flow_trend: "positive",
                net_debt_to_ebitda: 0.5,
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
              risk_flags: ["high_beta"],
              scores: {
                catalyst: 85,
                fundamental: 90,
                technical: 80,
                liquidity: 95,
                risk: 70,
                total: 84,
              },
              confidence: 85,
              why_not_to_trade: "Valuation extended",
              verified_facts: ["AI demand verified"],
              inferences: ["Continued growth expected"],
              source_evidence: [
                {
                  source_type: "news",
                  title: "NVIDIA AI Growth",
                  url: "https://example.com/nvda",
                  published_or_filed_utc: null,
                  supporting_fact: "Strong demand signals",
                },
              ],
            },
          ],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "NVDA",
          security_name: "NVIDIA Corp",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 100000000,
          last_price: 500.0,
        },
      ]);

      vi.mocked(insertCandidateReport).mockResolvedValue({
        id: "candidate-456",
        researchRunId: "22222222-2222-4222-a222-222222222222",
        ticker: "NVDA",
        sector: "Information Technology",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "grok",
        modelName: "grok-2-1212",
        inputHash: "xyz789",
        outputJson: {},
        evidenceScore: 84,
        confidenceScore: 85,
        createdAtUtc: new Date(),
      });

      const job = {
        data: {
          jobId: "test-scout-4",
          enqueuedAt: Date.now(),
          researchRunId: "22222222-2222-4222-a222-222222222222",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      // Verify LLM was called
      expect(mockProvider.generateStructured).toHaveBeenCalledWith(
        expect.objectContaining({
          agentName: "sector_scout",
          // Model name now comes from env var or defaults
          modelName: expect.any(String),
        })
      );

      // Verify candidate was persisted
      expect(insertCandidateReport).toHaveBeenCalledWith(
        expect.objectContaining({
          researchRunId: "22222222-2222-4222-a222-222222222222",
          ticker: "NVDA",
          sector: "Information Technology",
          agentName: "sector_scout",
          modelProvider: "grok",
          // Model name now comes from env var or defaults
          modelName: expect.any(String),
          evidenceScore: 84,
          // 85 * breakout(1.05) * long(1.0) * high-bucket(1.0) = 89.25 → 89
          confidenceScore: 89,
        })
      );
      const persisted = vi.mocked(insertCandidateReport).mock.calls[0]?.[0];
      expect(Number.isInteger(persisted?.confidenceScore)).toBe(true);
    });

    it("skips a candidate whose persist fails and still stores the rest", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const candidate = (ticker: string, confidence: number) => ({
        as_of_utc: "2026-09-14T00:00:00Z",
        sector: "Consumer Staples",
        ticker,
        company_name: ticker,
        direction: "long",
        horizon: "swing_1_10d",
        setup_type: "analyst_pt_raise",
        catalyst: {
          summary: "Price target raised",
          event_time: null,
          novelty: "new",
          source_urls: [`https://example.com/${ticker}`],
          source_quality: 4,
          verification_status: "verified",
        },
        market_data: {
          last: 100,
          premarket_change_pct: null,
          day_change_pct: 1,
          relative_volume: 1,
          average_dollar_volume_20d: 20000000,
          market_cap: 10000000000,
          atr14: 2,
          sector_relative_strength_5d: 1,
        },
        fundamentals: {
          revenue_growth_yoy: 5,
          margin_trend: "stable",
          free_cash_flow_trend: "positive",
          net_debt_to_ebitda: 1,
          dilution_risk: null,
          guidance_change: null,
        },
        technicals: {
          vwap: 99,
          support: [95],
          resistance: [105],
          entry_trigger: "hold above 100",
          invalidation: "close below 95",
        },
        risk_flags: [],
        scores: {
          catalyst: 60,
          fundamental: 60,
          technical: 60,
          liquidity: 70,
          risk: 50,
          total: 65,
        },
        confidence,
        why_not_to_trade: "Setup weight is unproven",
        verified_facts: ["PT raised"],
        inferences: [],
        source_evidence: [
          {
            source_type: "news",
            title: "PT raise",
            url: `https://example.com/${ticker}/pt`,
            published_or_filed_utc: null,
            supporting_fact: "Analyst raised the target",
          },
        ],
      });

      vi.mocked(createLlmProvider).mockReturnValue({
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          sector: "Consumer Staples",
          sector_benchmark: "XLP",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "neutral",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [candidate("DLTR", 65), candidate("WMT", 80)],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      } as unknown as LlmProvider);

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "DLTR",
          security_name: "Dollar Tree",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 20000000,
          last_price: 100,
        },
        {
          ticker: "WMT",
          security_name: "Walmart",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 40000000,
          last_price: 90,
        },
      ]);

      vi.mocked(insertCandidateReport)
        .mockRejectedValueOnce(new Error('invalid input syntax for type integer: "60.515"'))
        .mockResolvedValueOnce({
          id: "candidate-wmt",
          researchRunId: "66666666-6666-4666-a666-666666666666",
          ticker: "WMT",
          sector: "Consumer Staples",
          agentName: "sector_scout",
          promptVersion: "2025-01-15-A",
          modelProvider: "grok",
          modelName: "grok-2-1212",
          inputHash: "wmt",
          outputJson: {},
          evidenceScore: 65,
          confidenceScore: 82,
          createdAtUtc: new Date(),
        });

      const job = {
        data: {
          jobId: "test-scout-skip-bad-candidate",
          enqueuedAt: Date.now(),
          researchRunId: "66666666-6666-4666-a666-666666666666",
          sector: "Consumer Staples",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      expect(insertCandidateReport).toHaveBeenCalledTimes(2);
      expect(insertCandidateReport).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          ticker: "DLTR",
          // 65 * analyst_pt_raise/unknown 0.95 * long 1.00 * 0.98 = 60.515 → 61
          confidenceScore: 61,
        }),
      );
      expect(Number.isInteger(vi.mocked(insertCandidateReport).mock.calls[0]?.[0]?.confidenceScore)).toBe(true);
      expect(insertCandidateReport).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ ticker: "WMT" }),
      );
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ status: "failed" }),
      );
    });
  });

  describe("retry after a partial persist", () => {
    it("skips tickers that already exist instead of failing the job", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: true,
      } as ReturnType<typeof getAppConfig>);

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "AAPL",
          security_name: "Apple Inc",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 50000000,
          last_price: 150.0,
        },
        {
          ticker: "MSFT",
          security_name: "Microsoft Corp",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 60000000,
          last_price: 300.0,
        },
      ]);

      vi.mocked(insertCandidateReport)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: "candidate-msft",
          researchRunId: "33333333-3333-4333-a333-333333333333",
          ticker: "MSFT",
          sector: "Information Technology",
          agentName: "sector_scout",
          promptVersion: "2025-01-15-A",
          modelProvider: "fixture",
          modelName: "fixture-model",
          inputHash: "retry123",
          outputJson: {},
          evidenceScore: 75,
          confidenceScore: 70,
          createdAtUtc: new Date(),
        });

      const job = {
        data: {
          jobId: "test-scout-retry",
          enqueuedAt: Date.now(),
          researchRunId: "33333333-3333-4333-a333-333333333333",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 2,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
      expect(insertCandidateReport).toHaveBeenCalledTimes(2);
    });
  });

  describe("horizon normalization", () => {
    it("should normalize shorthand horizon values like 'swing' to 'swing_1_10d'", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing", // Shorthand that needs normalization
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [
            {
              as_of_utc: "2026-09-23T00:00:00Z",
              sector: "Information Technology",
              ticker: "AAPL",
              company_name: "Apple Inc",
              direction: "long",
              horizon: "swing", // Shorthand in candidate too
              setup_type: "breakout",
              catalyst: {
                summary: "New product launch",
                event_time: null,
                novelty: "new",
                source_urls: ["https://example.com"],
                source_quality: 4,
                verification_status: "verified",
              },
              market_data: {
                last: 150.0,
                premarket_change_pct: 0.5,
                day_change_pct: 1.0,
                relative_volume: 1.5,
                average_dollar_volume_20d: 50000000,
                market_cap: 2500000000000,
                atr14: 3.0,
                sector_relative_strength_5d: 1.1,
              },
              fundamentals: {
                revenue_growth_yoy: 10.0,
                margin_trend: "expanding",
                free_cash_flow_trend: "positive",
                net_debt_to_ebitda: 0.5,
                dilution_risk: null,
                guidance_change: "raised",
              },
              technicals: {
                vwap: 149.5,
                support: [145.0, 140.0],
                resistance: [155.0, 160.0],
                entry_trigger: "break $151 on volume",
                invalidation: "close below $145",
              },
              risk_flags: [],
              scores: {
                catalyst: 80,
                fundamental: 85,
                technical: 75,
                liquidity: 90,
                risk: 70,
                total: 80,
              },
              confidence: 80,
              why_not_to_trade: "None identified",
              verified_facts: ["Product launch confirmed"],
              inferences: ["Strong demand expected"],
              source_evidence: [
                {
                  source_type: "company_IR",
                  title: "Apple Product Event",
                  url: "https://example.com/apple",
                  published_or_filed_utc: null,
                  supporting_fact: "New product announced",
                },
              ],
            },
          ],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "AAPL",
          security_name: "Apple Inc",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 50000000,
          last_price: 150.0,
        },
      ]);

      vi.mocked(insertCandidateReport).mockResolvedValue({
        id: "candidate-horizon-test",
        researchRunId: "44444444-4444-4444-a444-444444444444",
        ticker: "AAPL",
        sector: "Information Technology",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "grok",
        modelName: "grok-2-1212",
        inputHash: "horizon123",
        outputJson: {},
        evidenceScore: 80,
        confidenceScore: 80,
        createdAtUtc: new Date(),
      });

      const job = {
        data: {
          jobId: "test-scout-horizon",
          enqueuedAt: Date.now(),
          researchRunId: "44444444-4444-4444-a444-444444444444",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      // Verify the candidate was persisted (schema validation passed)
      expect(insertCandidateReport).toHaveBeenCalledWith(
        expect.objectContaining({
          ticker: "AAPL",
          // The outputJson should have normalized horizon
          outputJson: expect.objectContaining({
            horizon: "swing_1_10d", // Should be normalized
          }),
        })
      );
    });
  });

  describe("maxCandidates capping", () => {
    it("should cap persisted candidates to maxCandidates", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: true,
      } as ReturnType<typeof getAppConfig>);

      // Return 10 eligible members
      const members = Array.from({ length: 10 }, (_, i) => ({
        ticker: `TICK${i}`,
        security_name: `Company ${i}`,
        eligible: true,
        exclusion_reason: null,
        avg_dollar_volume_20d: 50000000,
        last_price: 100.0,
      }));

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue(members);

      vi.mocked(insertCandidateReport).mockResolvedValue({
        id: "candidate-789",
        researchRunId: "55555555-5555-4555-a555-555555555555",
        ticker: "TICK0",
        sector: "Energy",
        agentName: "sector_scout",
        promptVersion: "2025-01-15-A",
        modelProvider: "fixture",
        modelName: "fixture-model",
        inputHash: "cap123",
        outputJson: {},
        evidenceScore: 75,
        confidenceScore: 70,
        createdAtUtc: new Date(),
      });

      const job = {
        data: {
          jobId: "test-scout-5",
          enqueuedAt: Date.now(),
          researchRunId: "55555555-5555-4555-a555-555555555555",
          sector: "Energy",
          direction: "long" as const,
          maxCandidates: 3, // Cap at 3
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      // Should persist exactly 3 candidates, not all 10
      expect(insertCandidateReport).toHaveBeenCalledTimes(3);
    });
  });

  describe("LLM response metadata variations (regression tests)", () => {
    it("should handle missing agent_name field", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          // Missing agent_name field entirely
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 150.0 },
      ]);

      const job = {
        data: {
          jobId: "test-missing-agent-name",
          enqueuedAt: Date.now(),
          researchRunId: "66666666-6666-4666-a666-666666666666",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should not throw validation error
      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
    });

    it("should handle alternate field names (camelCase instead of snake_case)", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "gemini",
        generateStructured: vi.fn().mockResolvedValue({
          // Using alternate field names
          agentName: "sector_scout", // camelCase instead of agent_name
          schemaVersion: "1.0.0",    // camelCase instead of schema_version
          promptVersion: "test",     // camelCase instead of prompt_version
          modelProvider: "gemini",   // camelCase instead of model_provider
          modelName: "gemini-2.0",   // camelCase instead of model_name
          runId: "77777777-7777-4777-a777-777777777777",    // camelCase instead of run_id
          asOfUtc: "2026-09-23T00:00:00Z",     // camelCase
          dataFreshnessUtc: "2026-09-23T00:00:00Z", // camelCase
          confidence: 75,                      // missing _0_100 suffix
          dataQualityFlags: [],               // camelCase
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "MSFT", security_name: "Microsoft", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 60000000, last_price: 300.0 },
      ]);

      const job = {
        data: {
          jobId: "test-alt-field-names",
          enqueuedAt: Date.now(),
          researchRunId: "77777777-7777-4777-a777-777777777777",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should handle alternate field names without validation error
      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
    });

    it("should handle completely missing metadata block with defaults", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "hermes",
        generateStructured: vi.fn().mockResolvedValue({
          // Completely missing all metadata fields
          sector: "Health Care",
          sector_benchmark: "XLV",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "neutral",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "JNJ", security_name: "Johnson & Johnson", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 40000000, last_price: 160.0 },
      ]);

      const job = {
        data: {
          jobId: "test-no-metadata",
          enqueuedAt: Date.now(),
          researchRunId: "88888888-8888-4888-a888-888888888888",
          sector: "Health Care",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should fill in all required metadata with defaults
      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
    });

    it("overwrites invalid LLM identity fields instead of failing Zod parse", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1",
          agent_name: "Sector Scout",
          model_provider: "xai",
          run_id: "not-a-uuid",
          confidence: 0.8,
          asOfUtc: "2026-09-23T00:00:00Z",
          dataFreshnessUtc: "2026-09-23T00:00:00Z",
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        {
          ticker: "AAPL",
          security_name: "Apple",
          eligible: true,
          exclusion_reason: null,
          avg_dollar_volume_20d: 50000000,
          last_price: 150.0,
        },
      ]);

      const job = {
        data: {
          jobId: "test-invalid-llm-metadata",
          enqueuedAt: Date.now(),
          researchRunId: "66666666-6666-4666-a666-666666666666",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        "66666666-6666-4666-a666-666666666666",
        expect.objectContaining({ status: "failed" }),
      );
    });

    it("should fetch snapshots and include in prompt for premarket context", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const snapshotRows = [
        {
          symbol: "AAPL",
          latest_price: 155.0,
          latest_time: "2026-10-04T10:00:00Z",
          prev_close: 151.0,
          gap_percent: 2.65,
          premarket_volume: 5000000,
        },
      ];

      const mockLlmProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1.0.0",
          prompt_version: "1.0.0",
          agent_name: "sector_scout",
          model_provider: "grok",
          model_name: "grok-2-1212",
          run_id: "11111111-1111-4111-a111-111111111111",
          as_of_utc: "2026-10-04T12:00:00Z",
          data_freshness_utc: "2026-10-04T12:00:00Z",
          confidence_0_100: 75,
          data_quality_flags: [],
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [
            {
              as_of_utc: "2026-10-04T12:00:00Z",
              sector: "Information Technology",
              ticker: "AAPL",
              company_name: "Apple Inc.",
              direction: "long",
              horizon: "swing_1_10d",
              setup_type: "breakout",
              catalyst: {
                summary: "Strong premarket gap",
                event_time: null,
                novelty: "new",
                source_urls: ["https://example.com"],
                source_quality: 4,
                verification_status: "verified",
              },
              market_data: {
                last: 155.0,
                premarket_change_pct: 2.65,
                day_change_pct: 1.0,
                relative_volume: 1.5,
                average_dollar_volume_20d: 50000000,
                market_cap: 2500000000000,
                atr14: 3.5,
                sector_relative_strength_5d: 1.1,
              },
              fundamentals: {
                revenue_growth_yoy: 10.0,
                margin_trend: "expanding",
                free_cash_flow_trend: "positive",
                net_debt_to_ebitda: 1.0,
                dilution_risk: null,
                guidance_change: null,
              },
              technicals: {
                vwap: 154.0,
                support: [150.0, 148.0],
                resistance: [158.0, 160.0],
                entry_trigger: "break above 156",
                invalidation: "close below 150",
              },
              risk_flags: [],
              scores: {
                catalyst: 80,
                fundamental: 75,
                technical: 85,
                liquidity: 95,
                risk: 70,
                total: 81,
              },
              confidence: 80,
              why_not_to_trade: "Gap may fade at the open if premarket volume is thin",
              verified_facts: ["Strong premarket gap"],
              inferences: [],
              source_evidence: [],
            },
          ],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockLlmProvider));
      vi.mocked(fetchScoutSnapshots).mockResolvedValue(
        snapshotRows as unknown as MarketSnapshot[],
      );
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple Inc.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 151.0 },
      ]);
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([
        {
          symbol: "AAPL",
          bar_time_utc: new Date("2026-10-03T20:00:00Z"),
          close: 151.0,
          volume: 50000000,
          open: 150.0,
          high: 152.0,
          low: 149.0,
          vwap: 151.0,
        },
      ]);

      const job = {
        data: {
          jobId: "test-snapshots",
          enqueuedAt: Date.now(),
          researchRunId: "11111111-1111-4111-a111-111111111111",
          sector: "Information Technology",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await processResearchSectorScout(job);

      // Verify snapshots were fetched via the sector-aware helper (IT/SC → Alpaca, OTC → Massive)
      expect(fetchScoutSnapshots).toHaveBeenCalledWith("Information Technology", ["AAPL"]);

      // Verify LLM was called with prompt containing snapshot data
      expect(mockLlmProvider.generateStructured).toHaveBeenCalled();
      const callArgs = mockLlmProvider.generateStructured.mock.calls[0];
      const userPrompt = callArgs?.[0]?.userPrompt;
      expect(userPrompt).toContain("Latest: $155.00");
      expect(userPrompt).toContain("Gap: +2.65%");
      // IT path unchanged: no delayed/EOD labeling for Alpaca snapshots
      expect(userPrompt).not.toContain("Delayed EOD");
      expect(userPrompt).not.toContain("delayed_eod_gaps");
    });

    it("labels OTC Massive Basic fallback gaps as delayed EOD (not live premarket) and keeps the job alive", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const otcRunId = "12121212-1212-4121-a121-121212121212";
      const mockLlmProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1.0.0",
          prompt_version: "1.0.0",
          agent_name: "sector_scout",
          model_provider: "grok",
          model_name: "grok-2-1212",
          run_id: otcRunId,
          as_of_utc: "2026-10-05T12:00:00Z",
          data_freshness_utc: "2026-10-02T20:00:00Z",
          confidence_0_100: 40,
          data_quality_flags: ["delayed_eod_gaps"],
          sector: "OTC",
          sector_benchmark: "OTCM",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "neutral",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockLlmProvider));
      vi.mocked(fetchScoutSnapshots).mockResolvedValue([
        {
          symbol: "NSRGY",
          latest_price: 110,
          latest_time: "2026-10-02T20:00:00.000Z",
          prev_close: 100,
          gap_percent: 10,
          premarket_volume: null,
          data_basis: "delayed_eod",
          as_of_session: "2026-10-02",
          prior_session: "2026-10-01",
          session_volume: 250000,
        },
        // No usable closes → null row; must not be rendered as a price
        { symbol: "RHHBY", latest_price: null, latest_time: null, prev_close: null, gap_percent: null, premarket_volume: null },
      ] as unknown as MarketSnapshot[]);
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "NSRGY", security_name: "Nestle SA ADR", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 30000000, last_price: 110 },
        { ticker: "RHHBY", security_name: "Roche Holding ADR", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 20000000, last_price: 40 },
      ]);
      // OTC names have no stored bars (universe build uses Massive grouped daily, not market_bars)
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([]);

      const job = {
        data: {
          jobId: "test-otc-delayed",
          enqueuedAt: Date.now(),
          researchRunId: otcRunId,
          sector: "OTC",
          direction: "long" as const,
          maxCandidates: 5,
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();
      expect(fetchScoutSnapshots).toHaveBeenCalledWith("OTC", ["NSRGY", "RHHBY"]);

      const promptArg: unknown = mockLlmProvider.generateStructured.mock.calls[0]?.[0];
      const userPrompt =
        promptArg !== null &&
        typeof promptArg === "object" &&
        "userPrompt" in promptArg &&
        typeof promptArg.userPrompt === "string"
          ? promptArg.userPrompt
          : "";
      expect(userPrompt).toContain("NSRGY (Nestle SA ADR) - Last close: $110.00");
      expect(userPrompt).toContain("Delayed EOD gap: +10.00% (2026-10-02 close vs 2026-10-01 close; DELAYED/EOD, NOT live premarket)");
      expect(userPrompt).toContain("Volume: 0.25M (session 2026-10-02)");
      expect(userPrompt).toContain("RHHBY (Roche Holding ADR) - [No recent price data available]");
      expect(userPrompt).toContain("delayed_eod_gaps");
      expect(userPrompt).not.toMatch(/NSRGY[^\n]*Gap: \+10\.00%/); // never the live "Gap:" label
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(otcRunId, expect.objectContaining({ status: "failed" }));
    });

    it("should handle mixed valid and invalid candidates gracefully", async () => {
      const researchRunId = "99999999-9999-4999-a999-999999999999";

      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockLlmProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1.0.0",
          prompt_version: "1.0.0",
          agent_name: "sector_scout",
          model_provider: "grok",
          model_name: "grok-2-1212",
          run_id: researchRunId,
          as_of_utc: "2026-10-04T12:00:00Z",
          data_freshness_utc: "2026-10-04T12:00:00Z",
          confidence_0_100: 75,
          data_quality_flags: [],
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [
            // Valid candidate
            {
              as_of_utc: "2026-10-04T12:00:00Z",
              sector: "Information Technology",
              ticker: "AAPL",
              company_name: "Apple Inc.",
              direction: "long",
              horizon: "swing_1_10d",
              setup_type: "breakout",
              catalyst: {
                summary: "Strong product launch",
                event_time: null,
                novelty: "new",
                source_urls: ["https://example.com"],
                source_quality: 4,
                verification_status: "verified",
              },
              market_data: {
                last: 150.0,
                premarket_change_pct: 2.5,
                day_change_pct: 1.0,
                relative_volume: 1.5,
                average_dollar_volume_20d: 50000000,
                market_cap: 2500000000000,
                atr14: 3.5,
                sector_relative_strength_5d: 1.1,
              },
              fundamentals: {
                revenue_growth_yoy: 10.0,
                margin_trend: "expanding",
                free_cash_flow_trend: "positive",
                net_debt_to_ebitda: 1.0,
                dilution_risk: null,
                guidance_change: null,
              },
              technicals: {
                vwap: 150.0,
                support: [145.0, 143.0],
                resistance: [155.0, 158.0],
                entry_trigger: "break above 152",
                invalidation: "close below 145",
              },
              risk_flags: [],
              scores: {
                catalyst: 80,
                fundamental: 75,
                technical: 85,
                liquidity: 95,
                risk: 70,
                total: 81,
              },
              confidence: 80,
              why_not_to_trade: "Launch may already be priced in",
              verified_facts: ["Product launch confirmed"],
              inferences: [],
              source_evidence: [],
            },
            // Invalid candidate (missing required fields)
            {
              ticker: "MSFT",
              catalyst: { summary: "Incomplete candidate" },
              confidence: 75,
            },
          ],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockLlmProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple Inc.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 150.0 },
        { ticker: "MSFT", security_name: "Microsoft Corp.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 40000000, last_price: 350.0 },
      ]);
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([
        { symbol: "AAPL", bar_time_utc: new Date("2026-10-03T20:00:00Z"), close: 150, volume: 10000000, open: 149, high: 151, low: 148, vwap: 150 },
      ]);

      const job = {
        data: {
          jobId: "test-mixed-candidates",
          enqueuedAt: Date.now(),
          researchRunId,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should not throw - invalid candidate is dropped, valid one is persisted
      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      // Verify only valid candidate was persisted (AAPL)
      expect(insertCandidateReport).toHaveBeenCalledTimes(1);
      expect(insertCandidateReport).toHaveBeenCalledWith(
        expect.objectContaining({
          researchRunId,
          ticker: "AAPL",
        }),
      );
      
      // Verify run was not marked as failed
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({ status: "failed" })
      );
    });

    it("should complete with zero candidates when all candidates are invalid", async () => {
      const researchRunId = "88888888-8888-4888-a888-888888888888";

      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockLlmProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1.0.0",
          prompt_version: "1.0.0",
          agent_name: "sector_scout",
          model_provider: "grok",
          model_name: "grok-2-1212",
          run_id: researchRunId,
          as_of_utc: "2026-10-04T12:00:00Z",
          data_freshness_utc: "2026-10-04T12:00:00Z",
          confidence_0_100: 75,
          data_quality_flags: [],
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [
            // Invalid candidate 1 (missing required fields)
            {
              ticker: "AAPL",
              catalyst: { summary: "Incomplete 1" },
            },
            // Invalid candidate 2 (missing required fields)
            {
              ticker: "MSFT",
              confidence: 50,
            },
          ],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockLlmProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple Inc.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 150.0 },
      ]);
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([
        { symbol: "AAPL", bar_time_utc: new Date("2026-10-03T20:00:00Z"), close: 150, volume: 10000000, open: 149, high: 151, low: 148, vwap: 150 },
      ]);

      const job = {
        data: {
          jobId: "test-all-invalid",
          enqueuedAt: Date.now(),
          researchRunId,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should complete without throwing, with zero persisted candidates
      await expect(processResearchSectorScout(job)).resolves.toBeUndefined();

      // Verify no candidates were persisted
      expect(insertCandidateReport).not.toHaveBeenCalled();
      
      // Verify run was not marked as failed (completes with zero candidates)
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({ status: "failed" })
      );
    });
  });

  describe("retry behavior", () => {
    it("should leave run in 'running' state on non-final attempt failure, then complete on retry success", async () => {
      const researchRunId = "77777777-7777-4777-a777-777777777777";

      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      // First attempt: provider throws error
      const mockProviderFirstAttempt = {
        providerName: "grok",
        generateStructured: vi.fn().mockRejectedValue(new Error("Transient API error")),
      };

      // Second attempt: provider succeeds
      const mockProviderSecondAttempt = {
        providerName: "grok",
        generateStructured: vi.fn().mockResolvedValue({
          schema_version: "1.0.0",
          prompt_version: "1.0.0",
          agent_name: "sector_scout",
          model_provider: "grok",
          model_name: "grok-2-1212",
          run_id: researchRunId,
          as_of_utc: "2026-10-05T00:00:00Z",
          data_freshness_utc: "2026-10-05T00:00:00Z",
          confidence_0_100: 75,
          data_quality_flags: [],
          sector: "Information Technology",
          sector_benchmark: "XLK",
          horizon: "swing_1_10d",
          sector_conditions: {
            sector_trend: "risk_on",
            benchmark_performance: {},
            major_drivers: [],
            key_upcoming_events: [],
          },
          top_upside_candidates: [],
          top_downside_candidates: [],
          excluded_or_rejected: [],
        }),
      };

      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple Inc.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 150.0 },
      ]);
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([
        { symbol: "AAPL", bar_time_utc: new Date("2026-10-04T20:00:00Z"), close: 150, volume: 10000000, open: 149, high: 151, low: 148, vwap: 150 },
      ]);

      // First attempt (attemptsMade = 0)
      const jobFirstAttempt = {
        data: {
          jobId: "test-retry-1",
          enqueuedAt: Date.now(),
          researchRunId,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
        attemptsMade: 0,
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProviderFirstAttempt));
      vi.mocked(getResearchRunById).mockResolvedValue({
        id: researchRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "running",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });

      // First attempt should throw but NOT mark run as failed
      await expect(processResearchSectorScout(jobFirstAttempt)).rejects.toThrow("Transient API error");
      
      // Verify run was NOT marked as failed (non-final attempt)
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({ status: "failed" })
      );

      vi.clearAllMocks();

      // Second attempt (attemptsMade = 1)
      const jobSecondAttempt = {
        data: {
          jobId: "test-retry-1",
          enqueuedAt: Date.now(),
          researchRunId,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
        attemptsMade: 1,
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProviderSecondAttempt));
      vi.mocked(getResearchRunById).mockResolvedValue({
        id: researchRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "running",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });

      // Second attempt should succeed; markRunCompleteIfAppropriate queries candidate_reports
      vi.mocked(getDb).mockImplementation(() => ({
        select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve([]) }) }) }),
      }) as unknown as ReturnType<typeof getDb>);
      try {
        await expect(processResearchSectorScout(jobSecondAttempt)).resolves.toBeUndefined();
      } finally {
        vi.mocked(getDb).mockImplementation(() => ({}) as unknown as ReturnType<typeof getDb>);
      }

      // Verify the retry completed the run
      expect(updateResearchRunStatus).toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({ status: "complete" })
      );

      // Verify run was not marked as failed
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({ status: "failed" })
      );
    });

    it("should mark run as failed only on final attempt", async () => {
      const researchRunId = "66666666-6666-4666-a666-666666666666";

      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const mockProvider = {
        providerName: "grok",
        generateStructured: vi.fn().mockRejectedValue(new Error("Persistent API error")),
      };

      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(mockProvider));
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([
        { ticker: "AAPL", security_name: "Apple Inc.", eligible: true, exclusion_reason: null, avg_dollar_volume_20d: 50000000, last_price: 150.0 },
      ]);
      vi.mocked(getLatestBarPerSymbol).mockResolvedValue([
        { symbol: "AAPL", bar_time_utc: new Date("2026-10-04T20:00:00Z"), close: 150, volume: 10000000, open: 149, high: 151, low: 148, vwap: 150 },
      ]);
      vi.mocked(getResearchRunById).mockResolvedValue({
        id: researchRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "running",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });

      // Final attempt (attemptsMade = 2, maxAttempts = 3)
      const jobFinalAttempt = {
        data: {
          jobId: "test-final-attempt",
          enqueuedAt: Date.now(),
          researchRunId,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
        attemptsMade: 2,
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should throw on final attempt
      await expect(processResearchSectorScout(jobFinalAttempt)).rejects.toThrow("Persistent API error");

      // Verify run WAS marked as failed on final attempt
      expect(updateResearchRunStatus).toHaveBeenCalledWith(
        researchRunId,
        expect.objectContaining({
          status: "failed",
          failureSummary: "Persistent API error",
        })
      );
    });

    it("should handle early failure with __PLACEHOLDER__ and mark real run as failed", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      // Mock insertResearchRun to return a real run ID
      const realRunId = "55555555-5555-4555-a555-555555555555";
      vi.mocked(insertResearchRun).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });

      // Mock getResearchRunById to throw (simulating early failure)
      vi.mocked(getResearchRunById).mockRejectedValue(new Error("Database connection lost"));

      const job = {
        data: {
          jobId: "test-early-failure",
          enqueuedAt: Date.now(),
          researchRunId: SCHEDULED_RUN_PLACEHOLDER,
          sector: "Information Technology",
          maxCandidates: 5,
          direction: "long",
        },
        updateData: vi.fn().mockResolvedValue(undefined),
        attemptsMade: 2, // Final attempt
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      // Should throw
      await expect(processResearchSectorScout(job)).rejects.toThrow("Database connection lost");

      // Verify insertResearchRun was called to create the real run
      expect(insertResearchRun).toHaveBeenCalledWith({
        sector: "Information Technology",
      });
      expect(job.updateData).toHaveBeenCalledWith(
        expect.objectContaining({ researchRunId: realRunId }),
      );

      // Verify run was marked as failed using the REAL run ID, not __PLACEHOLDER__
      expect(updateResearchRunStatus).toHaveBeenCalledWith(
        realRunId,
        expect.objectContaining({
          status: "failed",
          failureSummary: "Database connection lost",
        })
      );

      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        SCHEDULED_RUN_PLACEHOLDER,
        expect.anything()
      );
    });

    it("persists the created run id so a scheduled retry does not insert a second run", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const realRunId = "77777777-7777-4777-a777-777777777777";
      vi.mocked(insertResearchRun).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });
      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(null));

      const jobData: ResearchSectorScoutJob = {
        jobId: "scheduled-it-long",
        enqueuedAt: Date.now(),
        researchRunId: SCHEDULED_RUN_PLACEHOLDER,
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long",
      };
      const updateData = vi.fn(async (next: ResearchSectorScoutJob) => {
        jobData.researchRunId = next.researchRunId;
      });
      const jobFirstAttempt = {
        data: jobData,
        updateData,
        attemptsMade: 0,
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(jobFirstAttempt)).rejects.toThrow(
        "No LLM provider configured",
      );

      expect(insertResearchRun).toHaveBeenCalledTimes(1);
      expect(updateData).toHaveBeenCalledWith(
        expect.objectContaining({
          researchRunId: realRunId,
          boundFromPlaceholder: true,
        }),
      );
      expect(jobData.researchRunId).toBe(realRunId);
      expect(updateResearchRunStatus).not.toHaveBeenCalledWith(
        realRunId,
        expect.objectContaining({ status: "failed" }),
      );

      vi.mocked(insertResearchRun).mockClear();
      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(null));

      const jobRetry = {
        data: jobData,
        updateData,
        attemptsMade: 1,
        opts: { attempts: 3 },
      } as unknown as Job<ResearchSectorScoutJob>;

      await expect(processResearchSectorScout(jobRetry)).rejects.toThrow(
        "No LLM provider configured",
      );

      expect(insertResearchRun).not.toHaveBeenCalled();
      expect(updateData).toHaveBeenCalledTimes(1);
    });

    it("still refreshes Small Cap/OTC on retry after the run id is persisted", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const realRunId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      vi.mocked(insertResearchRun).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "OTC",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });
      vi.mocked(buildDynamicUniverse)
        .mockRejectedValueOnce(new Error("Massive snapshot 403"))
        .mockResolvedValueOnce(12);

      const jobData: ResearchSectorScoutJob = {
        jobId: "universe-refresh-otc-scheduled",
        enqueuedAt: Date.now(),
        researchRunId: SCHEDULED_RUN_PLACEHOLDER,
        sector: "OTC",
        maxCandidates: 5,
        direction: "long",
        universeRefreshOnly: true,
      };
      const updateData = vi.fn(async (next: ResearchSectorScoutJob) => {
        jobData.researchRunId = next.researchRunId;
        jobData.boundFromPlaceholder = next.boundFromPlaceholder;
      });

      await expect(
        processResearchSectorScout({
          data: jobData,
          updateData,
          attemptsMade: 0,
          opts: { attempts: 3 },
        } as unknown as Job<ResearchSectorScoutJob>),
      ).rejects.toThrow("Massive snapshot 403");

      expect(insertResearchRun).toHaveBeenCalledTimes(1);
      expect(buildDynamicUniverse).toHaveBeenCalledWith(realRunId, "OTC");
      expect(jobData.boundFromPlaceholder).toBe(true);

      vi.mocked(insertResearchRun).mockClear();
      vi.mocked(getResearchRunById).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "OTC",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([]);
      vi.mocked(createLlmProvider).mockReturnValue({
        providerName: "grok",
        generateStructured: vi.fn(),
      } as unknown as LlmProvider);

      await expect(
        processResearchSectorScout({
          data: jobData,
          updateData,
          attemptsMade: 1,
          opts: { attempts: 3 },
        } as unknown as Job<ResearchSectorScoutJob>),
      ).resolves.toBeUndefined();

      expect(insertResearchRun).not.toHaveBeenCalled();
      expect(buildDynamicUniverse).toHaveBeenCalledTimes(2);
      expect(updateResearchRunStatus).toHaveBeenCalledWith(
        realRunId,
        expect.objectContaining({ status: "complete", failureSummary: null }),
      );
      expect(createLlmProvider).not.toHaveBeenCalled();
    });

    it("still seeds a scheduled run universe on retry after the run id is persisted", async () => {
      vi.mocked(getAppConfig).mockReturnValue({
        enableDevFixtures: false,
      } as ReturnType<typeof getAppConfig>);

      const realRunId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      vi.mocked(insertResearchRun).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });
      vi.mocked(getResearchRunById).mockRejectedValueOnce(
        new Error("Database connection lost"),
      );
      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(null));

      const jobData: ResearchSectorScoutJob = {
        jobId: "scheduled-it-long",
        enqueuedAt: Date.now(),
        researchRunId: SCHEDULED_RUN_PLACEHOLDER,
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long",
      };
      const updateData = vi.fn(async (next: ResearchSectorScoutJob) => {
        jobData.researchRunId = next.researchRunId;
        jobData.boundFromPlaceholder = next.boundFromPlaceholder;
      });

      await expect(
        processResearchSectorScout({
          data: jobData,
          updateData,
          attemptsMade: 0,
          opts: { attempts: 3 },
        } as unknown as Job<ResearchSectorScoutJob>),
      ).rejects.toThrow("Database connection lost");

      expect(populateUniverseForRun).not.toHaveBeenCalled();
      expect(jobData.researchRunId).toBe(realRunId);
      expect(jobData.boundFromPlaceholder).toBe(true);

      vi.mocked(insertResearchRun).mockClear();
      vi.mocked(getResearchRunById).mockResolvedValue({
        id: realRunId,
        asOfUtc: new Date(),
        sessionWindow: null,
        status: "queued",
        sector: "Information Technology",
        startedAtUtc: new Date(),
        finishedAtUtc: null,
        failureSummary: null,
        createdAtUtc: new Date(),
      });
      vi.mocked(getUniverseMembersByRunAndSector).mockResolvedValue([]);
      vi.mocked(createLlmProvider).mockReturnValue(asMock<LlmProvider>(null));

      await expect(
        processResearchSectorScout({
          data: jobData,
          updateData,
          attemptsMade: 1,
          opts: { attempts: 3 },
        } as unknown as Job<ResearchSectorScoutJob>),
      ).rejects.toThrow("No LLM provider configured");

      expect(insertResearchRun).not.toHaveBeenCalled();
      expect(populateUniverseForRun).toHaveBeenCalledWith(
        realRunId,
        "Information Technology",
      );
    });
  });
});
