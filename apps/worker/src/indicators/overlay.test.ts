import { describe, expect, it } from "vitest";
import { emptyComputedIndicators, type TechnicalTradePlan } from "@mrd/schemas";
import { overlayTechnicalWithComputed } from "./overlay.js";

const RUN_ID = "11111111-1111-4111-8111-111111111111";

function plan(overrides: Partial<TechnicalTradePlan> = {}): TechnicalTradePlan {
  return {
    schema_version: "1.0.0",
    prompt_version: "1.0.0",
    agent_name: "technical",
    model_provider: "none",
    model_name: "test",
    as_of_utc: "2026-09-15T21:00:00.000Z",
    data_freshness_utc: "2026-09-15T21:00:00.000Z",
    run_id: RUN_ID,
    confidence_0_100: 50,
    data_quality_flags: [],
    ticker: "FIX1",
    setup_status: "eligible",
    setup_type: "vwap_reclaim",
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
      premarket_high: 12,
      premarket_low: 8,
      prior_day_high: 20,
      prior_day_low: 5,
      sector_relative_strength: 3,
    },
    levels: {
      support_1: null,
      support_2: null,
      resistance_1: null,
      resistance_2: null,
    },
    entry_plan: {
      trigger: "Hold above VWAP",
      entry_zone_low: 10,
      entry_zone_high: 10.2,
      do_not_chase_above: 11,
    },
    risk_plan: {
      invalidation_stop: 9.5,
      invalidation_condition: "Lose VWAP",
      time_stop: "End of day",
      event_risk: [],
    },
    exit_plan: {
      target_1: 11.5,
      target_1_rationale: "Prior high",
      target_2: null,
      target_2_rationale: "None",
      trailing_exit_rule: "None",
    },
    reward_risk_estimate: 99,
    technical_evidence: ["LLM invented snapshot numbers"],
    execution_risks: [],
    no_trade_conditions: [],
    ...overrides,
  };
}

describe("overlayTechnicalWithComputed", () => {
  it("overwrites LLM snapshot numbers with code-computed indicators", () => {
    const overlaid = overlayTechnicalWithComputed(
      plan(),
      {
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
      },
      0.04,
    );

    expect(overlaid.market_snapshot.vwap).toBe(10.4);
    expect(overlaid.market_snapshot.atr_14).toBe(0.62);
    expect(overlaid.market_snapshot.relative_volume).toBe(1.8);
    expect(overlaid.market_snapshot.last_price).toBe(10.5);
    expect(overlaid.market_snapshot.bid_ask_spread_pct).toBe(0.04);
    expect(overlaid.market_snapshot.premarket_high).toBeNull();
    expect(overlaid.market_snapshot.sector_relative_strength).toBeNull();
    expect(overlaid.reward_risk_estimate).toBe(3);
    expect(overlaid.setup_status).toBe("eligible");
  });

  it("keeps VWAP/ATR/relative volume null when bars are missing instead of substituting zero", () => {
    const overlaid = overlayTechnicalWithComputed(
      plan(),
      emptyComputedIndicators({
        symbol: "FIX1",
        timeframe: "1Day",
        as_of_utc: "2026-09-15T21:00:00.000Z",
      }),
      null,
    );

    expect(overlaid.setup_status).toBe("insufficient_data");
    expect(overlaid.market_snapshot.vwap).toBeNull();
    expect(overlaid.market_snapshot.atr_14).toBeNull();
    expect(overlaid.market_snapshot.relative_volume).toBeNull();
    expect(overlaid.market_snapshot.last_price).toBeNull();
    expect(overlaid.no_trade_conditions).toContain(
      "No stored market bars; VWAP/ATR/relative volume are missing",
    );
  });
});
