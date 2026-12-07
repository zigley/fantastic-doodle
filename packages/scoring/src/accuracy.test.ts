import { describe, expect, it } from "vitest";
import {
  benchmarkForSector,
  buildAccuracyReport,
  dedupePicks,
  excessReturnPct,
  makeRate,
  wilsonInterval,
  type AccuracyPickRow,
} from "./accuracy.js";

function pick(overrides: Partial<AccuracyPickRow> = {}): AccuracyPickRow {
  return {
    ticker: "AAA",
    sector: "Energy",
    side: "long",
    entryDateEt: "2026-12-07",
    setupType: "analyst_upgrade",
    day1ReturnPct: 1,
    day5ReturnPct: 2,
    day1ExcessPct: 0.5,
    day5ExcessPct: 1,
    createdAtMs: 1,
    ...overrides,
  };
}

describe("wilsonInterval and makeRate", () => {
  it("matches the Dec 3 backtest headline interval", () => {
    const ci = wilsonInterval(1616, 3189);
    expect(ci?.[0]).toBeCloseTo(48.9, 1);
    expect(ci?.[1]).toBeCloseTo(52.4, 1);
    expect(wilsonInterval(0, 0)).toBeNull();
  });

  it("flags thin samples and coin-flip intervals", () => {
    expect(makeRate(10, 20).thin).toBe(true);
    const wide = makeRate(2270, 4364);
    expect(wide.ratePct).toBe(52);
    expect(wide.thin).toBe(false);
    expect(makeRate(0, 0)).toMatchObject({ n: 0, ratePct: null, includesCoinFlip: true });
    expect(makeRate(280, 400).includesCoinFlip).toBe(false);
  });
});

describe("dedupePicks", () => {
  it("counts a ticker, entry date and side once and keeps the earliest report", () => {
    const rows = [
      pick({ createdAtMs: 5, day1ReturnPct: 3 }),
      pick({ createdAtMs: 2, day1ReturnPct: 3 }),
      pick({ side: "short", createdAtMs: 3 }),
      pick({ entryDateEt: "2026-12-08", createdAtMs: 4 }),
      pick({ entryDateEt: null }),
    ];
    const out = dedupePicks(rows);
    expect(out).toHaveLength(3);
    expect(out.find((r) => r.side === "long" && r.entryDateEt === "2026-12-07")?.createdAtMs).toBe(2);
  });

  it("treats ticker case and padding as the same name", () => {
    expect(dedupePicks([pick({ ticker: "aaa" }), pick({ ticker: " AAA " })])).toHaveLength(1);
  });
});

describe("excessReturnPct", () => {
  it("subtracts the benchmark's same-side return", () => {
    // Long +2%, ETF +1.5% -> +0.5 excess.
    expect(excessReturnPct("long", 2, 1.5)).toBeCloseTo(0.5);
    // Short earned +1% while the ETF rose 2% (short on the ETF loses 2%) -> +3 excess.
    expect(excessReturnPct("short", 1, 2)).toBeCloseTo(3);
    expect(excessReturnPct("long", null, 1)).toBeNull();
    expect(excessReturnPct("long", 1, null)).toBeNull();
  });
});

describe("buildAccuracyReport", () => {
  it("reports raw rows, unique picks and per-sector rates with intervals", () => {
    const rows = [
      pick({ ticker: "A", createdAtMs: 1 }),
      pick({ ticker: "A", createdAtMs: 2 }), // repeat
      pick({ ticker: "B", day1ReturnPct: -1, day1ExcessPct: -0.2 }),
      pick({ ticker: "C", sector: "Financials", day1ReturnPct: 0.4, day1ExcessPct: null }),
      pick({ ticker: "D", day1ReturnPct: null }), // not graded yet
    ];
    const report = buildAccuracyReport(rows);
    expect(report.overall.rawRows).toBe(4);
    expect(report.overall.uniquePicks).toBe(3);
    expect(report.overall.day1.hit).toMatchObject({ n: 3, wins: 2 });
    expect(report.overall.day1.hitVsEtf).toMatchObject({ n: 2, wins: 1 });
    const energy = report.bySector.find((s) => s.label === "Energy");
    expect(energy).toMatchObject({ rawRows: 3, uniquePicks: 2 });
    expect(energy?.day1.hit.thin).toBe(true);
    expect(report.bySector.map((s) => s.label)).toEqual(["Energy", "Financials"]);
  });
});

describe("benchmarkForSector", () => {
  it("maps the desk's sectors and legacy spellings to ETFs, and falls back to SPY", () => {
    expect(benchmarkForSector("Information Technology")).toBe("XLK");
    expect(benchmarkForSector(" Small Cap ")).toBe("IWM");
    expect(benchmarkForSector("OTC")).toBe("SPY");
    expect(benchmarkForSector("Technology")).toBe("XLK");
    expect(benchmarkForSector("healthcare")).toBe("XLV");
    expect(benchmarkForSector("Utilities")).toBe("SPY");
    expect(benchmarkForSector(null)).toBe("SPY");
    expect(benchmarkForSector("")).toBe("SPY");
  });
});
