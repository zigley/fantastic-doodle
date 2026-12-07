import { describe, expect, it } from "vitest";
import type { PickPerformance } from "@mrd/schemas";
import {
  emptyFilterCopy,
  formatPct,
  matchesPastPickFilters,
  outcomeBadgeClass,
  pickSide,
  returnClassName,
  returnColor,
  uniqueSectors,
} from "./past-picks.js";

function samplePick(
  overrides: Partial<PickPerformance> = {},
): PickPerformance {
  return {
    trade_plan_id: "11111111-1111-4111-8111-111111111111",
    research_run_id: "22222222-2222-4222-8222-222222222222",
    ticker: "AAPL",
    sector: "Information Technology",
    classification: "eligible_long",
    horizon: "swing_1_10d",
    plan_status: "active",
    plan_created_at_utc: "2026-01-02T15:00:00.000Z",
    run_as_of_utc: "2026-01-02T14:30:00.000Z",
    entry_low: 180,
    entry_high: 182,
    stop_price: 170,
    target1: 190,
    reward_risk: 2,
    outcome_status: "measured",
    outcome_reason: "Marked to last close after cutoff.",
    entry_reference: 181,
    last_close: 188,
    last_bar_utc: "2026-01-10T21:00:00.000Z",
    sessions_observed: 6,
    return_pct: 3.87,
    target1_touched: true,
    stop_touched: false,
    evaluation_horizon_sessions: [1, 5],
    ...overrides,
  };
}

describe("past pick display", () => {
  it("renders a missing return as an em dash, not 0%", () => {
    expect(formatPct(null)).toBe("—");
    expect(returnColor(null)).toBeUndefined();
    expect(returnClassName(null)).toBe("return-flat");
  });

  it("maps outcome statuses to existing badge classes", () => {
    expect(outcomeBadgeClass("measured")).toBe("badge-success");
    expect(outcomeBadgeClass("INSUFFICIENT_EVIDENCE")).toBe("badge-warning");
    expect(outcomeBadgeClass("NO_TRADE")).toBe("badge-secondary");
  });

  it("maps worker and schema classifications to a side chip", () => {
    expect(pickSide("eligible_long")).toBe("long");
    expect(pickSide("ELIGIBLE_BEAR_WATCH")).toBe("short");
    expect(pickSide("research_only")).toBe("no_trade");
  });

  it("filters by outcome, side, and sector without inventing rows", () => {
    const longIt = samplePick();
    const shortEnergy = samplePick({
      ticker: "XOM",
      sector: "Energy",
      classification: "ELIGIBLE_BEAR_WATCH",
      outcome_status: "INSUFFICIENT_EVIDENCE",
      return_pct: null,
    });
    const items = [longIt, shortEnergy];

    expect(uniqueSectors(items)).toEqual(["Energy", "Information Technology"]);
    expect(
      items.filter((pick) =>
        matchesPastPickFilters(pick, {
          outcomeId: "measured",
          sideId: "all",
          sector: null,
        }),
      ),
    ).toEqual([longIt]);
    expect(
      items.filter((pick) =>
        matchesPastPickFilters(pick, {
          outcomeId: "all",
          sideId: "short",
          sector: "Energy",
        }),
      ),
    ).toEqual([shortEnergy]);
  });

  it("explains an empty filter without substituting a 0% average", () => {
    expect(
      emptyFilterCopy({
        outcomeId: "all",
        sideId: "all",
        sector: null,
        totalCount: 0,
      }),
    ).toMatch(/No orchestrator trade plans/);
    expect(
      emptyFilterCopy({
        outcomeId: "measured",
        sideId: "long",
        sector: "Energy",
        totalCount: 4,
      }),
    ).toBe("No past picks match the measured · long · Energy filter.");
  });
});
