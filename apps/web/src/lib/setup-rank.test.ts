import { describe, expect, it } from "vitest";
import type { CandidateReport, SetupScorecardRow } from "./api";
import { attachSetupEdge, sortCandidatesByEdge } from "./setup-rank.js";

function candidate(
  ticker: string,
  overrides: Partial<CandidateReport> = {},
): CandidateReport {
  return {
    research_run_id: "11111111-1111-4111-8111-111111111111",
    ticker,
    sector: "Information Technology",
    agent_name: "sector_scout",
    prompt_version: "1.0.0",
    model_provider: "grok",
    confidence_score: 50,
    created_at_utc: "2026-11-02T15:00:00.000Z",
    ...overrides,
  };
}

function setup(
  setupType: string,
  direction: SetupScorecardRow["direction"],
  score: number | null,
  posture: SetupScorecardRow["edge_posture"],
): Pick<SetupScorecardRow, "setup_type" | "direction" | "edge_score" | "edge_posture"> {
  return {
    setup_type: setupType,
    direction,
    edge_score: score,
    edge_posture: posture,
  };
}

describe("attachSetupEdge", () => {
  it("matches a pick to its setup and direction and leaves unknowns unscored", () => {
    const ranked = attachSetupEdge(
      [
        candidate("WIN", { setup_type: "gap_down", direction: "downside_watch" }),
        candidate("LOSE", { setup_type: "gap_down", direction: "long" }),
        candidate("NEW", { setup_type: "breakout", direction: "long" }),
        candidate("BARE", { direction: "long" }),
      ],
      [
        setup("gap_down", "downside_watch", 20, "edge"),
        setup("gap_down", "long", -19, "weak"),
      ],
    );
    expect(ranked.map((item) => [item.ticker, item.edge_score, item.edge_posture])).toEqual([
      ["WIN", 20, "edge"],
      ["LOSE", -19, "weak"],
      ["NEW", null, null],
      ["BARE", null, null],
    ]);
  });
});

describe("sortCandidatesByEdge", () => {
  it("floats strong setups, sinks weak ones, and keeps original order for ties", () => {
    const ranked = attachSetupEdge(
      [
        candidate("MID", { setup_type: "other", direction: "long" }),
        candidate("WEAK", { setup_type: "gap_down", direction: "long" }),
        candidate("STRONG", { setup_type: "gap_down", direction: "downside_watch" }),
        candidate("ALSO", { setup_type: "fresh", direction: "avoid" }),
      ],
      [
        setup("gap_down", "downside_watch", 12, "edge"),
        setup("gap_down", "long", -8, "weak"),
      ],
    );
    expect(sortCandidatesByEdge(ranked).map((item) => item.ticker)).toEqual([
      "STRONG",
      "MID",
      "ALSO",
      "WEAK",
    ]);
  });

  it("does not drop picks", () => {
    const rows = [
      candidate("A", { setup_type: "gap_down", direction: "long" }),
      candidate("B", { setup_type: "gap_down", direction: "downside_watch" }),
    ];
    const ranked = sortCandidatesByEdge(
      attachSetupEdge(rows, [setup("gap_down", "downside_watch", 4, "flat")]),
    );
    expect(ranked).toHaveLength(2);
  });
});
