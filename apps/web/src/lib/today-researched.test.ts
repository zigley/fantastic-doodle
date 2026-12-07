import { describe, expect, it } from "vitest";
import type { CandidateReport, RunUniverse, RunUniverseMember } from "./api";
import { visibleUniverse } from "./today-display";
import {
  deriveResearchedRows,
  filterResearchedRows,
  formatSkipReason,
  pickRowAnchorId,
  researchedListState,
  sortResearchedRows,
  summarizeResearchedRows,
  type ResearchedRow,
} from "./today-researched";

const RUN_ID = "11111111-1111-4111-8111-111111111111";

function member(
  ticker: string,
  overrides: Partial<RunUniverseMember> = {},
): RunUniverseMember {
  return {
    ticker,
    security_name: `${ticker} Inc`,
    sector: "Information Technology",
    eligible: true,
    exclusion_reason: null,
    ...overrides,
  };
}

function candidate(
  ticker: string,
  overrides: Partial<CandidateReport> = {},
): CandidateReport {
  return {
    research_run_id: RUN_ID,
    ticker,
    sector: "Information Technology",
    agent_name: "sector_scout",
    prompt_version: "1.0.0",
    model_provider: "grok",
    confidence_score: null,
    created_at_utc: "2026-10-06T20:35:00.000Z",
    ...overrides,
  };
}

function universe(items: RunUniverseMember[], stored = items.length > 0): RunUniverse {
  return { run_id: RUN_ID, run_sector: "Information Technology", stored, items };
}

function row(overrides: Partial<ResearchedRow> & Pick<ResearchedRow, "ticker">): ResearchedRow {
  return {
    companyName: null,
    sector: "Information Technology",
    status: "PASSED",
    score: null,
    reason: null,
    ...overrides,
  };
}

describe("deriveResearchedRows", () => {
  it("marks universe members with a candidate PICKED and the rest PASSED", () => {
    const rows = deriveResearchedRows(
      [member("AAPL"), member("MSFT"), member("NVDA")],
      [candidate("NVDA", { score_total: 72, company_name: "NVIDIA Corp" })],
    );
    expect(rows).toHaveLength(3);
    const nvda = rows.find((item) => item.ticker === "NVDA");
    expect(nvda).toMatchObject({ status: "PICKED", score: 72, companyName: "NVIDIA Corp" });
    expect(rows.filter((item) => item.status === "PASSED").map((item) => item.ticker)).toEqual([
      "AAPL",
      "MSFT",
    ]);
  });

  it("never invents scores or reasons for passed rows", () => {
    const [passed] = deriveResearchedRows([member("AAPL")], []);
    expect(passed).toMatchObject({ status: "PASSED", score: null, reason: null });
  });

  it("carries the stored exclusion reason for filtered members", () => {
    const [excluded] = deriveResearchedRows(
      [member("TINY", { eligible: false, exclusion_reason: "below_min_dollar_volume" })],
      [],
    );
    expect(excluded).toMatchObject({ status: "PASSED", reason: "below_min_dollar_volume" });
  });

  it("falls back to confidence_score when score_total is missing", () => {
    const [picked] = deriveResearchedRows([member("AMD")], [candidate("AMD", { confidence_score: 61 })]);
    expect(picked?.score).toBe(61);
  });

  it("keeps a picked candidate whose ticker is missing from the stored universe", () => {
    const rows = deriveResearchedRows([member("AAPL")], [candidate("ZZZZ", { score_total: 40 })]);
    expect(rows.map((item) => [item.ticker, item.status])).toEqual([
      ["AAPL", "PASSED"],
      ["ZZZZ", "PICKED"],
    ]);
  });

  it("dedupes tickers case-insensitively and keeps the best-scoring candidate", () => {
    const rows = deriveResearchedRows(
      [member("aapl"), member("AAPL")],
      [
        candidate("AAPL", { agent_name: "sector_scout", score_total: 50 }),
        candidate("aapl", { agent_name: "technical", score_total: 80 }),
      ],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ticker: "AAPL", status: "PICKED", score: 80 });
  });

  it("hides a company name that only echoes the ticker", () => {
    const [otc] = deriveResearchedRows([member("ABCD", { security_name: "ABCD", sector: "OTC" })], []);
    expect(otc?.companyName).toBeNull();
  });

  it("maps the legacy Technology sector to Information Technology", () => {
    const [legacy] = deriveResearchedRows([member("ORCL", { sector: "Technology" })], []);
    expect(legacy?.sector).toBe("Information Technology");
  });
});

describe("sortResearchedRows", () => {
  it("puts picked first, then score desc with missing scores last, then ticker", () => {
    const sorted = sortResearchedRows([
      row({ ticker: "PASS_B" }),
      row({ ticker: "PICK_NULL", status: "PICKED" }),
      row({ ticker: "PICK_50", status: "PICKED", score: 50 }),
      row({ ticker: "PASS_A" }),
      row({ ticker: "PICK_90", status: "PICKED", score: 90 }),
    ]);
    expect(sorted.map((item) => item.ticker)).toEqual([
      "PICK_90",
      "PICK_50",
      "PICK_NULL",
      "PASS_A",
      "PASS_B",
    ]);
  });

  it("does not mutate its input", () => {
    const input = [row({ ticker: "B" }), row({ ticker: "A" })];
    sortResearchedRows(input);
    expect(input.map((item) => item.ticker)).toEqual(["B", "A"]);
  });

  it("handles a ~300 name universe", () => {
    const members = Array.from({ length: 300 }, (_, index) =>
      member(`T${String(index).padStart(3, "0")}`),
    );
    const picks = [candidate("T150", { score_total: 70 }), candidate("T007", { score_total: 85 })];
    const sorted = sortResearchedRows(deriveResearchedRows(members, picks));
    expect(sorted).toHaveLength(300);
    expect(sorted.slice(0, 3).map((item) => item.ticker)).toEqual(["T007", "T150", "T000"]);
  });
});

describe("filterResearchedRows", () => {
  const rows = [
    row({ ticker: "AAPL", sector: "Information Technology" }),
    row({ ticker: "LCID", sector: "Small Cap" }),
    row({ ticker: "ABCD", sector: "OTC" }),
    row({ ticker: "PFE", sector: "Health Care" }),
    row({ ticker: "XOM", sector: "Energy" }),
  ];

  it("shows everything for All", () => {
    expect(filterResearchedRows(rows, "all")).toHaveLength(5);
  });

  it.each([
    ["it", "AAPL"],
    ["small_cap", "LCID"],
    ["otc", "ABCD"],
    ["health_care", "PFE"],
    ["energy", "XOM"],
  ] as const)("filters %s to the matching sector", (sectorId, ticker) => {
    expect(filterResearchedRows(rows, sectorId).map((item) => item.ticker)).toEqual([ticker]);
  });
});

describe("researchedListState", () => {
  it("reports unavailable when the API call failed", () => {
    expect(researchedListState(null, [], "all")).toEqual({ kind: "unavailable" });
  });

  it("reports not_stored when the run has no stored universe rows", () => {
    expect(researchedListState(universe([], false), [candidate("NVDA")], "all")).toEqual({
      kind: "not_stored",
    });
  });

  it("returns sorted, sector-filtered rows when stored", () => {
    const state = researchedListState(
      universe([
        member("AAPL"),
        member("NVDA"),
        member("LCID", { sector: "Small Cap" }),
      ]),
      [candidate("NVDA", { score_total: 70 })],
      "it",
    );
    expect(state.kind).toBe("rows");
    if (state.kind === "rows") {
      expect(state.rows.map((item) => `${item.ticker}:${item.status}`)).toEqual([
        "NVDA:PICKED",
        "AAPL:PASSED",
      ]);
      expect(summarizeResearchedRows(state.rows)).toEqual({ total: 2, picked: 1, passed: 1 });
    }
  });
});

describe("visibleUniverse", () => {
  it("drops mock FIX tickers and flips stored when nothing real remains", () => {
    expect(visibleUniverse(universe([member("FIX1"), member("FIX2")]))).toMatchObject({
      stored: false,
      items: [],
    });
    expect(visibleUniverse(universe([member("FIX1"), member("AAPL")]))?.items).toHaveLength(1);
    expect(visibleUniverse(null)).toBeNull();
  });

  it("does not throw when items is missing or a ticker is blank", () => {
    expect(
      visibleUniverse({ run_id: RUN_ID, run_sector: null, stored: true } as RunUniverse),
    ).toMatchObject({ stored: false, items: [] });
    expect(
      visibleUniverse(
        universe([
          { ...member("AAPL"), ticker: "   " },
          member("MSFT"),
        ]),
      )?.items.map((item) => item.ticker),
    ).toEqual(["MSFT"]);
  });
});

describe("pickRowAnchorId / formatSkipReason", () => {
  it("builds a stable, DOM-safe anchor id", () => {
    expect(pickRowAnchorId("brk.b")).toBe("pick-BRK-B");
    expect(pickRowAnchorId(" nvda ")).toBe("pick-NVDA");
  });

  it("humanizes snake_case reasons and passes other text through", () => {
    expect(formatSkipReason("below_min_dollar_volume")).toBe("Below min dollar volume");
    expect(formatSkipReason("Price under $1")).toBe("Price under $1");
    expect(formatSkipReason(null)).toBeNull();
    expect(formatSkipReason("   ")).toBeNull();
  });
});
