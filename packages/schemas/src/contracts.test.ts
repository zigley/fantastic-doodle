import { describe, expect, it } from "vitest";
import {
  GICS_SECTOR_ETFS,
  candidateReportSummarySchema,
  classificationSchema,
  createResearchRunRequestSchema,
  emptyComputedIndicators,
  orchestratorDecisionSchema,
  pickPerformanceListResponseSchema,
  sectorCandidateSchema,
  sectorScoutReportSchema,
  utcTimestampSchema,
} from "./index.js";

const meta = {
  schema_version: "1.0.0" as const,
  prompt_version: "1.0.0",
  agent_name: "orchestrator" as const,
  model_provider: "none" as const,
  model_name: "deterministic",
  as_of_utc: "2026-09-12T16:30:00.000Z",
  data_freshness_utc: "2026-09-12T16:25:00.000Z",
  run_id: "11111111-1111-4111-8111-111111111111",
  confidence_0_100: 40,
  data_quality_flags: ["missing_options"],
};

function packet(overrides: Record<string, unknown> = {}) {
  return {
    as_of_utc: "2026-09-12T16:30:00.000Z",
    sector: "Information Technology",
    ticker: "EXAMPLE",
    company_name: "Example Corp",
    direction: "upside_watch",
    horizon: "swing_1_10d",
    setup_type: "earnings_gap_followthrough",
    catalyst: {
      summary:
        "Company raised full-year revenue guidance after reporting results above consensus.",
      event_time: "2026-09-12T11:00:00.000Z",
      novelty: "new",
      source_urls: ["https://www.sec.gov/example"],
      source_quality: 5,
      verification_status: "verified",
    },
    market_data: {
      last: null,
      premarket_change_pct: null,
      day_change_pct: null,
      relative_volume: null,
      average_dollar_volume_20d: null,
      market_cap: null,
      atr14: null,
      sector_relative_strength_5d: null,
    },
    fundamentals: {
      revenue_growth_yoy: null,
      margin_trend: "improving",
      free_cash_flow_trend: "improving",
      net_debt_to_ebitda: null,
      dilution_risk: "low",
      guidance_change: "raised",
    },
    technicals: {
      vwap: null,
      support: [null, null],
      resistance: [null, null],
      entry_trigger:
        "Break and hold above premarket high for 5 minutes on relative volume > 3.",
      invalidation: "Closes below VWAP and loses first-hour low.",
    },
    risk_flags: ["Earnings call scheduled", "High IV"],
    scores: {
      catalyst: null,
      fundamental: null,
      technical: null,
      liquidity: null,
      risk: null,
      total: null,
    },
    confidence: 55,
    why_not_to_trade:
      "Avoid if price is already more than 2 ATR above the proposed trigger.",
    verified_facts: ["Guidance raised in the issuer release."],
    inferences: ["Demand may be stronger than prior consensus."],
    source_evidence: [
      {
        source_type: "SEC_filing",
        title: "8-K",
        url: "https://www.sec.gov/example",
        published_or_filed_utc: "2026-09-12T11:00:00.000Z",
        supporting_fact: "Issuer reported results and raised annual revenue guidance.",
      },
    ],
    ...overrides,
  };
}

describe("contracts", () => {
  it("maps GICS sectors to default ETFs", () => {
    expect(GICS_SECTOR_ETFS["Information Technology"]).toBe("XLK");
    expect(GICS_SECTOR_ETFS["Health Care"]).toBe("XLV");
    expect(GICS_SECTOR_ETFS.Energy).toBe("XLE");
  });

  it("accepts an evidence packet with null market numbers", () => {
    const parsed = sectorCandidateSchema.parse(packet());
    expect(parsed.market_data.last).toBeNull();
    expect(parsed.scores.total).toBeNull();
  });

  it("rejects a fabricated local timestamp", () => {
    const result = utcTimestampSchema.safeParse("2026-09-12T10:30:00");
    expect(result.success).toBe(false);
  });

  it("caps scout arrays at five", () => {
    const six = Array.from({ length: 6 }, () => packet());
    const result = sectorScoutReportSchema.safeParse({
      ...meta,
      agent_name: "sector_scout",
      sector: "Information Technology",
      sector_benchmark: "XLK",
      horizon: "swing_1_10d",
      sector_conditions: {
        sector_trend: "mixed",
        benchmark_performance: {},
        major_drivers: [],
        key_upcoming_events: [],
      },
      top_upside_candidates: six,
      top_downside_candidates: [],
      excluded_or_rejected: [],
    });
    expect(result.success).toBe(false);
  });

  it("allows an orchestrator result with zero eligible names", () => {
    const parsed = orchestratorDecisionSchema.parse({
      ...meta,
      market_regime_summary: {
        regime: "mixed",
        risk_posture: "no_new_risk",
        key_market_risks: [],
      },
      research_quality_metrics: {
        candidates_received: 3,
        verified_catalysts: 1,
        failed_evidence_gate: 2,
        failed_liquidity_gate: 0,
        failed_risk_gate: 0,
        eligible_candidates: 0,
      },
      eligible_long_watchlist: [],
      eligible_bear_watchlist: [],
      intraday_candidates: [],
      swing_candidates: [],
      watch_only: [],
      avoid: [],
      research_only: [],
      rejected: [{ ticker: "EXAMPLE", reason: "Unverified catalyst" }],
      portfolio_constraints_applied: [],
      next_scan_schedule: [],
    });
    expect(parsed.research_quality_metrics.eligible_candidates).toBe(0);
    expect(classificationSchema.parse("REJECTED")).toBe("REJECTED");
  });

  it("keeps missing computed indicators as null rather than zero", () => {
    const empty = emptyComputedIndicators({
      symbol: "FIX1",
      timeframe: "1Day",
      as_of_utc: "2026-09-15T21:00:00.000Z",
    });
    expect(empty.vwap).toBeNull();
    expect(empty.atr_14).toBeNull();
    expect(empty.relative_volume).toBeNull();
    expect(empty.bar_count).toBe(0);
    expect(empty.missing).toContain("vwap");
  });

  it("accepts stored scout directions on candidate summaries", () => {
    for (const direction of [
      "long",
      "upside_watch",
      "downside_watch",
      "avoid",
    ] as const) {
      const parsed = candidateReportSummarySchema.parse({
        research_run_id: "11111111-1111-4111-8111-111111111111",
        ticker: "NVDA",
        sector: "Information Technology",
        agent_name: "sector_scout",
        prompt_version: "1.0.0",
        model_provider: "grok",
        confidence_score: 70,
        created_at_utc: "2026-09-24T15:00:00.000Z",
        direction,
      });
      expect(parsed.direction).toBe(direction);
    }
  });

  it("rejects research-run session windows that are not the stored enum", () => {
    expect(
      createResearchRunRequestSchema.safeParse({
        session_window: "overnight",
      }).success,
    ).toBe(false);
    expect(
      createResearchRunRequestSchema.parse({
        session_window: "premarket",
      }).session_window,
    ).toBe("premarket");
  });

  it("keeps an empty past-picks summary average as null, not zero", () => {
    const parsed = pickPerformanceListResponseSchema.parse({
      items: [],
      summary: {
        plan_count: 0,
        measured_count: 0,
        insufficient_evidence_count: 0,
        no_trade_count: 0,
        average_measured_return_pct: null,
      },
      data_notes: ["No stored trade plans."],
      as_of_utc: "2026-09-12T16:30:00.000Z",
    });
    expect(parsed.summary.average_measured_return_pct).toBeNull();
  });

  it("rejects dashboard labels that are not stored directions", () => {
    const result = candidateReportSummarySchema.safeParse({
      research_run_id: "11111111-1111-4111-8111-111111111111",
      ticker: "NVDA",
      sector: "Information Technology",
      agent_name: "sector_scout",
      prompt_version: "1.0.0",
      model_provider: "grok",
      confidence_score: 70,
      created_at_utc: "2026-09-24T15:00:00.000Z",
      direction: "LONG",
    });
    expect(result.success).toBe(false);
  });
});
