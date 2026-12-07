import { describe, expect, it } from "vitest";
import { buildPaperPerformance, signedPaperReturnPct } from "./paper-performance.js";
import type { PaperLeg } from "./paper-performance.js";

function leg(overrides: Partial<PaperLeg> & Pick<PaperLeg, "direction">): PaperLeg {
  return {
    entryPrice: 100,
    day1ExitPrice: null,
    day1ExitAtUtc: null,
    day1ReturnPct: null,
    day5ExitPrice: null,
    day5ExitAtUtc: null,
    day5ReturnPct: null,
    ...overrides,
  };
}

describe("signedPaperReturnPct", () => {
  it("pays longs and upside watches when price rises", () => {
    expect(signedPaperReturnPct(50, 60, "long")).toBe(20);
    expect(signedPaperReturnPct(50, 60, "upside_watch")).toBe(20);
  });

  it("pays shorts, downside watches, and avoids when price falls", () => {
    expect(signedPaperReturnPct(50, 40, "short")).toBe(20);
    expect(signedPaperReturnPct(50, 40, "downside_watch")).toBe(20);
    expect(signedPaperReturnPct(50, 40, "avoid")).toBe(20);
  });

  it("loses on a short when price rises", () => {
    expect(signedPaperReturnPct(50, 60, "downside_watch")).toBe(-20);
    expect(signedPaperReturnPct(50, 40, "long")).toBe(-20);
  });

  it("does not invent a side for an unknown direction", () => {
    expect(signedPaperReturnPct(50, 40, "sideways")).toBeNull();
    expect(signedPaperReturnPct(0, 40, "long")).toBeNull();
  });
});

describe("buildPaperPerformance", () => {
  it("returns an empty curve when nothing has exited", () => {
    expect(
      buildPaperPerformance([leg({ direction: "long" })], { notional: 1000, horizon: "d5" }),
    ).toEqual({
      tradeCount: 0,
      totalPnl: 0,
      totalReturnPct: null,
      winRate: null,
      avgWin: null,
      avgLoss: null,
      maxDrawdown: null,
      maxDrawdownPct: null,
      points: [],
    });
  });

  it("sums a flat notional and draws down from the equity peak", () => {
    const result = buildPaperPerformance(
      [
        leg({
          direction: "long",
          entryPrice: 100,
          day5ExitPrice: 110,
          day5ExitAtUtc: "2026-11-02T15:00:00.000Z",
        }),
        leg({
          direction: "downside_watch",
          entryPrice: 50,
          day5ExitPrice: 60,
          day5ExitAtUtc: "2026-11-03T15:00:00.000Z",
        }),
        leg({
          direction: "long",
          entryPrice: 100,
          day5ExitPrice: 105,
          day5ExitAtUtc: "2026-11-04T15:00:00.000Z",
        }),
      ],
      { notional: 1000, horizon: "d5" },
    );

    expect(result.tradeCount).toBe(3);
    expect(result.totalPnl).toBe(-50);
    expect(result.totalReturnPct).toBe(-1.67);
    expect(result.winRate).toBe(66.67);
    expect(result.avgWin).toBe(75);
    expect(result.avgLoss).toBe(-200);
    expect(result.maxDrawdown).toBe(200);
    expect(result.points.map((point) => [point.dateEt, point.cumulativePnl, point.equity])).toEqual([
      ["2026-11-02", 100, 1100],
      ["2026-11-03", -100, 900],
      ["2026-11-04", -50, 950],
    ]);
  });

  it("keeps a gap-down short profitable when price falls and a gap-down long as a loss", () => {
    const shared = {
      entryPrice: 50,
      day5ExitPrice: 40,
      day5ExitAtUtc: "2026-11-02T15:00:00.000Z",
    };
    const shortSide = buildPaperPerformance(
      [leg({ direction: "downside_watch", ...shared })],
      { notional: 1000, horizon: "d5" },
    );
    const longSide = buildPaperPerformance([leg({ direction: "long", ...shared })], {
      notional: 1000,
      horizon: "d5",
    });
    expect(shortSide.totalPnl).toBe(200);
    expect(shortSide.winRate).toBe(100);
    expect(longSide.totalPnl).toBe(-200);
    expect(longSide.avgLoss).toBe(-200);
    expect(longSide.avgWin).toBeNull();
  });

  it("uses the stored signed return when prices are missing", () => {
    const result = buildPaperPerformance(
      [
        leg({
          direction: "short",
          entryPrice: null,
          day1ExitPrice: null,
          day1ReturnPct: 4,
          day1ExitAtUtc: "2026-11-02T15:00:00.000Z",
        }),
      ],
      { notional: 1000, horizon: "d1" },
    );
    expect(result.totalPnl).toBe(40);
    expect(result.points).toEqual([
      { dateEt: "2026-11-02", cumulativePnl: 40, equity: 1040 },
    ]);
  });

  it("adds same-session exits onto one curve point", () => {
    const result = buildPaperPerformance(
      [
        leg({
          direction: "long",
          day5ExitPrice: 110,
          day5ExitAtUtc: "2026-11-02T15:00:00.000Z",
          day5ReturnPct: 10,
        }),
        leg({
          direction: "long",
          day5ExitPrice: 90,
          day5ExitAtUtc: "2026-11-02T20:00:00.000Z",
          day5ReturnPct: -10,
        }),
      ],
      { notional: 1000, horizon: "d5" },
    );
    expect(result.tradeCount).toBe(2);
    expect(result.totalPnl).toBe(0);
    expect(result.points).toHaveLength(1);
    expect(result.points[0]?.cumulativePnl).toBe(0);
    expect(result.maxDrawdown).toBe(0);
  });

  it("rejects a non-positive notional", () => {
    expect(() =>
      buildPaperPerformance([], { notional: 0, horizon: "d5" }),
    ).toThrow(/notional/);
  });
});
