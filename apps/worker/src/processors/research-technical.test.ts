import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";
import type { ComputedIndicators } from "@mrd/schemas";
import { getAppConfig } from "@mrd/shared";
import {
  getCandidateReportById,
  getMarketQuoteBySymbol,
  listMarketBars,
  updateCandidateReport,
} from "@mrd/db";
import { createLlmProvider } from "@mrd/providers";

vi.mock("@mrd/db", () => ({
  getDb: vi.fn(() => ({})),
  getCandidateReportById: vi.fn(),
  getMarketQuoteBySymbol: vi.fn(),
  listMarketBars: vi.fn(),
  updateCandidateReport: vi.fn(),
  insertAgentLlmCall: vi.fn(),
}));

vi.mock("@mrd/providers", () => ({
  createLlmProvider: vi.fn(),
}));

vi.mock("@mrd/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mrd/shared")>();
  return {
    ...actual,
    getAppConfig: vi.fn(),
  };
});

import { processResearchTechnical } from "./research-technical.js";

function requiredCallArg<T>(value: unknown): T {
  if (value === undefined || value === null) {
    throw new Error("expected mock call argument");
  }
  return value as T;
}

const CANDIDATE_ID = "22222222-2222-4222-8222-222222222222";
const RUN_ID = "11111111-1111-4111-8111-111111111111";

const computed: ComputedIndicators = {
  symbol: "FIX1",
  timeframe: "1Day",
  as_of_utc: "2026-09-15T21:00:00.000Z",
  vwap: 10.4,
  atr_14: 0.62,
  relative_volume: 1.8,
  avg_dollar_volume_20d: 12_000_000,
  last_close: 10.5,
  day_change_pct: 1.2,
  prior_day_high: 10.8,
  prior_day_low: 10.1,
  bar_count: 22,
  missing: [],
  data_quality_flags: [],
};

describe("processResearchTechnical", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCandidateReportById).mockResolvedValue({
      id: CANDIDATE_ID,
      ticker: "FIX1",
      researchRunId: RUN_ID,
      outputJson: { catalyst_verification: {}, fundamental_analysis: {} },
    } as never);
    vi.mocked(listMarketBars).mockResolvedValue([
      {
        symbol: "FIX1",
        timeframe: "1Day",
        barTimeUtc: new Date("2026-09-15T21:00:00.000Z"),
        open: 10,
        high: 11,
        low: 9,
        close: 10.5,
        volume: 1_000_000,
        vwap: 10.4,
        tradeCount: 12,
      },
    ] as never);
    vi.mocked(getMarketQuoteBySymbol).mockResolvedValue({
      symbol: "FIX1",
      last: 10.5,
      bid: 10.49,
      ask: 10.51,
    } as never);
    vi.mocked(updateCandidateReport).mockResolvedValue({} as never);
  });

  it("uses market-engine numbers in fixture mode and does not call an LLM", async () => {
    vi.mocked(getAppConfig).mockReturnValue({
      enableDevFixtures: true,
      marketEngineBaseUrl: "http://127.0.0.1:8001",
    } as ReturnType<typeof getAppConfig>);
    const compute = vi.fn(async () => computed);

    await processResearchTechnical(
      {
        data: {
          jobId: "tech-1",
          enqueuedAt: Date.now(),
          researchRunId: RUN_ID,
          candidateId: CANDIDATE_ID,
          ticker: "FIX1",
        },
      } as unknown as Job,
      { indicatorClient: { compute } },
    );

    expect(createLlmProvider).not.toHaveBeenCalled();
    expect(compute).toHaveBeenCalledTimes(1);
    const request = requiredCallArg<{ bars: unknown[] }>(
      (compute.mock.calls as unknown as unknown[][])[0]?.[0],
    );
    expect(request.bars.length).toBe(1);
    const update = requiredCallArg<{
      outputJson: {
        technical_analysis: {
          market_snapshot: { vwap: number | null; atr_14: number | null };
        };
        computed_indicators: ComputedIndicators;
      };
    }>(vi.mocked(updateCandidateReport).mock.calls[0]?.[2]);
    expect(update.outputJson.computed_indicators.vwap).toBe(10.4);
    expect(update.outputJson.technical_analysis.market_snapshot.vwap).toBe(10.4);
    expect(update.outputJson.technical_analysis.market_snapshot.atr_14).toBe(0.62);
  });

  it("passes computed indicators into the LLM prompt and overlays the response", async () => {
    vi.mocked(getAppConfig).mockReturnValue({
      enableDevFixtures: false,
      marketEngineBaseUrl: "http://127.0.0.1:8001",
    } as ReturnType<typeof getAppConfig>);
    const generateStructured = vi.fn(async () => ({
      schema_version: "1.0.0",
      prompt_version: "1.0.0",
      agent_name: "technical",
      model_provider: "grok",
      model_name: "grok-2-1212",
      as_of_utc: "2026-09-15T21:00:00.000Z",
      data_freshness_utc: "2026-09-15T21:00:00.000Z",
      run_id: RUN_ID,
      confidence_0_100: 40,
      data_quality_flags: [],
      ticker: "FIX1",
      setup_status: "watch_only",
      setup_type: "no_trade",
      trade_horizon: "intraday",
      market_regime_compatibility: "unknown",
      market_snapshot: {
        last_price: 999,
        day_change_pct: 50,
        relative_volume: 99,
        avg_dollar_volume_20d: 1,
        bid_ask_spread_pct: 9,
        atr_14: 99,
        vwap: 999,
        premarket_high: null,
        premarket_low: null,
        prior_day_high: null,
        prior_day_low: null,
        sector_relative_strength: null,
      },
      levels: {
        support_1: null,
        support_2: null,
        resistance_1: null,
        resistance_2: null,
      },
      entry_plan: {
        trigger: "Wait",
        entry_zone_low: null,
        entry_zone_high: null,
        do_not_chase_above: null,
      },
      risk_plan: {
        invalidation_stop: null,
        invalidation_condition: "Missing",
        time_stop: "End of day",
        event_risk: [],
      },
      exit_plan: {
        target_1: null,
        target_1_rationale: "None",
        target_2: null,
        target_2_rationale: "None",
        trailing_exit_rule: "None",
      },
      reward_risk_estimate: 99,
      technical_evidence: [],
      execution_risks: [],
      no_trade_conditions: [],
    }));
    vi.mocked(createLlmProvider).mockReturnValue({
      providerName: "grok",
      generateStructured,
    } as never);

    await processResearchTechnical(
      {
        data: {
          jobId: "tech-2",
          enqueuedAt: Date.now(),
          researchRunId: RUN_ID,
          candidateId: CANDIDATE_ID,
          ticker: "FIX1",
        },
      } as unknown as Job,
      { indicatorClient: { compute: async () => computed } },
    );

    const request = requiredCallArg<{
      systemPrompt: string;
      userPrompt: string;
    }>((generateStructured.mock.calls as unknown as unknown[][])[0]?.[0]);
    expect(request.systemPrompt).toContain("computed_indicators");
    expect(request.systemPrompt).toContain('"vwap": 10.4');
    expect(request.userPrompt).toContain("Do not calculate those numbers");
    const update = requiredCallArg<{
      outputJson: {
        technical_analysis: { market_snapshot: { vwap: number | null } };
      };
    }>(vi.mocked(updateCandidateReport).mock.calls[0]?.[2]);
    expect(update.outputJson.technical_analysis.market_snapshot.vwap).toBe(10.4);
    expect(Object.keys(update.outputJson).sort()).toEqual([
      "computed_indicators",
      "technical_analysis",
    ]);
  });
});
