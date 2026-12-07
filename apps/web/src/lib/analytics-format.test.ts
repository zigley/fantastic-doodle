import { describe, expect, it } from "vitest";
import { formatHitRateWithCi, formatRateWithCi, wilsonRangePct } from "./analytics-format.js";

describe("wilsonRangePct", () => {
  it("matches the Dec 3 backtest headline interval (1616 of 3189)", () => {
    const ci = wilsonRangePct((100 * 1616) / 3189, 3189);
    expect(ci?.[0]).toBeCloseTo(48.9, 1);
    expect(ci?.[1]).toBeCloseTo(52.4, 1);
  });

  it("returns null without a usable sample", () => {
    expect(wilsonRangePct(50, 0)).toBeNull();
    expect(wilsonRangePct(Number.NaN, 10)).toBeNull();
  });
});

describe("formatHitRateWithCi", () => {
  it("shows the rate with its 95% range, or just the rate when n is unknown", () => {
    expect(formatHitRateWithCi((100 * 1616) / 3189, 3189)).toBe("50.7% (48.9 to 52.4)");
    expect(formatHitRateWithCi(52, undefined)).toBe("52.0%");
    expect(formatHitRateWithCi(null, 10)).toBe("—");
  });
});

describe("formatRateWithCi", () => {
  it("marks thin samples and empty cells", () => {
    expect(formatRateWithCi({ n: 20, ratePct: 55, ciLowPct: 33.2, ciHighPct: 75.4, thin: true })).toBe(
      "55.0% (33.2 to 75.4), n 20 thin",
    );
    expect(formatRateWithCi({ n: 0, ratePct: null, ciLowPct: null, ciHighPct: null, thin: true })).toBe(
      "no graded picks",
    );
  });
});
