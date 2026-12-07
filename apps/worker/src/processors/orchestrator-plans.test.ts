import { describe, expect, it } from "vitest";
import type { Classification } from "@mrd/schemas";
import { collapseOrchestratorPlans } from "./orchestrator-plans.js";

function classified(
  ticker: string,
  classification: Classification = "ELIGIBLE_LONG",
) {
  return {
    ticker,
    company_name: null,
    classification,
    horizon: "swing_1_10d",
    reason: `${ticker} ${classification}`,
  };
}

describe("collapseOrchestratorPlans", () => {
  it("emits one plan per ticker when the same name appears in multiple lists", () => {
    const plans = collapseOrchestratorPlans({
      eligible_long_watchlist: [classified("AAPL")],
      eligible_bear_watchlist: [],
      intraday_candidates: [],
      swing_candidates: [classified("AAPL", "ELIGIBLE_LONG")],
      watch_only: [classified("AAPL", "WATCH_ONLY")],
      avoid: [],
      research_only: [],
      rejected: [],
    });

    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      ticker: "AAPL",
      kind: "classified",
      classified: { classification: "ELIGIBLE_LONG" },
    });
  });

  it("lets rejected win when a ticker is both classified and rejected", () => {
    const plans = collapseOrchestratorPlans({
      eligible_long_watchlist: [classified("MSFT")],
      eligible_bear_watchlist: [],
      intraday_candidates: [],
      swing_candidates: [],
      watch_only: [],
      avoid: [],
      research_only: [],
      rejected: [{ ticker: "MSFT", reason: "failed evidence gate" }],
    });

    expect(plans).toEqual([
      {
        ticker: "MSFT",
        kind: "rejected",
        rejected: { ticker: "MSFT", reason: "failed evidence gate" },
      },
    ]);
  });

  it("keeps distinct tickers from classified and rejected lists", () => {
    const plans = collapseOrchestratorPlans({
      eligible_long_watchlist: [classified("NVDA")],
      eligible_bear_watchlist: [],
      intraday_candidates: [],
      swing_candidates: [],
      watch_only: [],
      avoid: [classified("INTC", "AVOID")],
      research_only: [],
      rejected: [{ ticker: "AMD", reason: "no catalyst" }],
    });

    expect(plans.map((plan) => `${plan.kind}:${plan.ticker}`).sort()).toEqual([
      "classified:INTC",
      "classified:NVDA",
      "rejected:AMD",
    ]);
  });
});
