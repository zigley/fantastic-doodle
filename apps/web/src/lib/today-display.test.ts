import { describe, expect, it } from "vitest";
import { STATIC_SEED_SECTORS } from "@mrd/shared";
import type { CandidateReport, ResearchRun } from "./api";
import {
  SECTOR_FILTERS,
  directionBadgeClass,
  displayGapPct,
  formatDataFeed,
  formatDirection,
  formatGapPct,
  formatHorizon,
  formatSideChip,
  formatVerificationStatus,
  getStage,
  matchesSectorFilter,
  matchesSessionFilter,
  riskChipText,
  scoreBandClass,
  sortCandidatesForDisplay,
  visibleCandidates,
} from "./today-display";

function candidate(
  overrides: Partial<CandidateReport> & Pick<CandidateReport, "ticker">,
): CandidateReport {
  return {
    research_run_id: "11111111-1111-4111-8111-111111111111",
    ticker: overrides.ticker,
    sector: "Information Technology",
    agent_name: "sector_scout",
    prompt_version: "1.0.0",
    model_provider: "grok",
    confidence_score: null,
    created_at_utc: "2026-09-24T15:00:00.000Z",
    ...overrides,
  };
}

const run: ResearchRun = {
  id: "11111111-1111-4111-8111-111111111111",
  as_of_utc: "2026-09-24T15:00:00.000Z",
  session_window: null,
  status: "running",
  sector: "Information Technology",
  started_at_utc: "2026-09-24T15:00:00.000Z",
  finished_at_utc: null,
  failure_summary: null,
};

describe("today display", () => {
  it("labels stored horizons", () => {
    expect(formatHorizon("intraday_scalp")).toBe("Intraday scalp");
    expect(formatHorizon("position_1_12w")).toBe("1-12 week position");
    expect(formatHorizon("swing_1_10d")).toBe("1-10 day swing");
    expect(formatHorizon("intraday")).toBe("Same-day trade");
  });

  it("labels stored directions", () => {
    expect(formatDirection("long")).toBe("Long");
    expect(formatDirection("upside_watch")).toBe("Upside watch");
    expect(directionBadgeClass("avoid")).toBe("badge-error");
    expect(directionBadgeClass("downside_watch")).toBe("badge-warning");
  });

  it("maps existing directions to side chips without inventing enums", () => {
    expect(formatSideChip("long")).toBe("LONG");
    expect(formatSideChip("upside_watch")).toBe("SCOUT");
    expect(formatSideChip("downside_watch")).toBe("SHORT");
    expect(formatSideChip("avoid")).toBe("AVOID");
  });

  it("never invents gap% when the candidate API has no gap field", () => {
    expect(displayGapPct(candidate({ ticker: "NVDA" }))).toBeNull();
    expect(formatGapPct(null)).toBe("—");
  });

  it("dedupes risk chip to one message", () => {
    expect(
      riskChipText(
        candidate({ ticker: "AAA", why_not_to_trade: "Extended move" }),
        40,
      ),
    ).toBe("Extended move");
    expect(riskChipText(candidate({ ticker: "BBB" }), 40)).toBe("Lower confidence");
    expect(riskChipText(candidate({ ticker: "CCC" }), 80)).toBeNull();
  });

  it("filters by canonical sectors including Health Care and Energy", () => {
    const matches = SECTOR_FILTERS.flatMap((filter) =>
      filter.match === null ? [] : [filter.match],
    );
    for (const sector of STATIC_SEED_SECTORS) {
      expect(matches).toContain(sector);
    }
    expect(matches).toEqual(
      expect.arrayContaining([...STATIC_SEED_SECTORS, "Small Cap", "OTC"]),
    );
    expect(SECTOR_FILTERS.map((s) => s.label)).toEqual([
      "All",
      "IT",
      "Small Cap",
      "OTC",
      "Health Care",
      "Energy",
      "Financials",
      "Industrials",
      "Cons. Disc.",
    ]);
    const hc = candidate({ ticker: "LLY", sector: "Health Care" });
    const en = candidate({ ticker: "XOM", sector: "Energy" });
    expect(matchesSectorFilter(hc, "health_care")).toBe(true);
    expect(matchesSectorFilter(hc, "energy")).toBe(false);
    expect(matchesSectorFilter(en, "energy")).toBe(true);
    expect(matchesSectorFilter(hc, "all")).toBe(true);
  });

  it("filters session using existing session_window values only", () => {
    expect(matchesSessionFilter("premarket", "premarket")).toBe(true);
    expect(matchesSessionFilter("open_reaction", "rth")).toBe(true);
    expect(matchesSessionFilter("after_close", "after_close")).toBe(true);
    expect(matchesSessionFilter("premarket", "rth")).toBe(false);
    expect(matchesSessionFilter(null, null)).toBe(true);
    expect(matchesSessionFilter(null, "premarket")).toBe(false);
  });

  it("assigns score band classes", () => {
    expect(scoreBandClass(80)).toBe("score-band-high");
    expect(scoreBandClass(55)).toBe("score-band-mid");
    expect(scoreBandClass(20)).toBe("score-band-low");
    expect(scoreBandClass(null)).toBe("score-band-none");
  });

  it("hides fixture providers and mock symbols, not live tickers", () => {
    const visible = visibleCandidates([
      candidate({ ticker: "NVDA", model_provider: "fixture" }),
      candidate({ ticker: "FIX1", model_provider: "grok" }),
      candidate({ ticker: "AAPL", model_provider: "grok" }),
    ]);
    expect(visible.map((item) => item.ticker)).toEqual(["AAPL"]);
  });

  it("sorts missing scores after numeric scores", () => {
    const sorted = sortCandidatesForDisplay([
      candidate({ ticker: "AAA", confidence_score: null, score_total: null }),
      candidate({ ticker: "BBB", score_total: 40 }),
      candidate({ ticker: "CCC", score_total: 90 }),
    ]);
    expect(sorted.map((item) => item.ticker)).toEqual(["CCC", "BBB", "AAA"]);
  });

  it("does not treat postgres health as a live Alpaca feed", () => {
    expect(formatDataFeed({ selected: "alpaca", recognized: true, live: false })).toBe(
      "Alpaca (not live)",
    );
    expect(formatDataFeed({ selected: "mock", recognized: true, live: false })).toBe(
      "Mock fixtures (not live)",
    );
    expect(formatDataFeed(null)).toBe("Market data unavailable");
  });

  it("names the active research stage from queue depth", () => {
    expect(
      getStage(run, [
        {
          queue_name: "research-sector-scout",
          waiting: 1,
          active: 0,
          completed: 0,
          failed: 0,
        },
      ]),
    ).toBe("Scouting opportunities");
    expect(getStage({ ...run, finished_at_utc: "2026-09-24T16:00:00.000Z" }, [])).toBe(
      "Complete",
    );
  });

  it("labels independent verification statuses", () => {
    expect(formatVerificationStatus("partially_verified")).toBe("Partially verified");
    expect(formatVerificationStatus("rejected")).toBe("Rejected");
    expect(formatVerificationStatus(null)).toBeNull();
  });
});
