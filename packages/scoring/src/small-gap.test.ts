import { describe, expect, it } from "vitest";
import {
  SMALL_GAP_FORWARD_START_ET,
  buildSmallGapReport,
  entryGapPct,
  isSmallGap,
  rateDifference,
  type SmallGapPickRow,
} from "./small-gap.js";

let counter = 0;
function pick(overrides: Partial<SmallGapPickRow> = {}): SmallGapPickRow {
  counter += 1;
  return {
    ticker: `T${counter}`,
    sector: "Energy",
    side: "long",
    entryDateEt: "2026-12-08",
    setupType: "analyst_upgrade",
    day1ReturnPct: 1,
    day5ReturnPct: 2,
    day1ExcessPct: 0.5,
    day5ExcessPct: 1,
    createdAtMs: counter,
    entryGapPct: 0.5,
    ...overrides,
  };
}

describe("entryGapPct and isSmallGap", () => {
  it("computes (open - prior close) / prior close in percent", () => {
    expect(entryGapPct(100, 101.5)).toBeCloseTo(1.5, 10);
    expect(entryGapPct(100, 97)).toBeCloseTo(-3, 10);
  });

  it("returns null for missing or non-positive inputs", () => {
    expect(entryGapPct(null, 10)).toBeNull();
    expect(entryGapPct(10, undefined)).toBeNull();
    expect(entryGapPct(0, 10)).toBeNull();
    expect(entryGapPct(10, 0)).toBeNull();
    expect(entryGapPct(Number.NaN, 10)).toBeNull();
  });

  it("treats under 1% in absolute size as small, 1% exactly as not small", () => {
    expect(isSmallGap(0.99)).toBe(true);
    expect(isSmallGap(-0.99)).toBe(true);
    expect(isSmallGap(0)).toBe(true);
    expect(isSmallGap(1)).toBe(false);
    expect(isSmallGap(-1)).toBe(false);
  });
});

describe("rateDifference", () => {
  it("is rest minus small with a Newcombe interval that excludes zero for a big gap", () => {
    const d = rateDifference(5300, 10000, 4900, 10000);
    expect(d.restMinusSmallPts).toBe(4);
    expect(d.ciLowPts).toBeGreaterThan(2);
    expect(d.excludesZero).toBe(true);
  });

  it("includes zero for a small difference on small samples", () => {
    const d = rateDifference(26, 50, 24, 50);
    expect(d.restMinusSmallPts).toBe(4);
    expect(d.excludesZero).toBe(false);
  });

  it("returns nulls when a bucket is empty", () => {
    expect(rateDifference(0, 0, 3, 5).restMinusSmallPts).toBeNull();
  });
});

describe("buildSmallGapReport", () => {
  it("splits forward from in-sample by entry date and never mixes them", () => {
    const rows = [
      pick({ entryDateEt: "2026-12-04", entryGapPct: 0.2 }),
      pick({ entryDateEt: "2026-12-04", entryGapPct: 3 }),
      pick({ entryDateEt: SMALL_GAP_FORWARD_START_ET, entryGapPct: 0.2 }),
      pick({ entryDateEt: "2026-12-08", entryGapPct: -0.9 }),
      pick({ entryDateEt: "2026-12-08", entryGapPct: 2 }),
    ];
    const report = buildSmallGapReport(rows);
    expect(report.inSample.small.uniquePicks).toBe(1);
    expect(report.inSample.rest.uniquePicks).toBe(1);
    expect(report.forward.small.uniquePicks).toBe(2);
    expect(report.forward.rest.uniquePicks).toBe(1);
    expect(report.forward.entryDays).toBe(2);
  });

  it("counts a repeated pick once and keeps missing and suspect gaps out of both buckets", () => {
    const rows = [
      pick({ ticker: "DUP", createdAtMs: 1, day1ReturnPct: 1 }),
      pick({ ticker: "DUP", createdAtMs: 2, day1ReturnPct: -1 }),
      pick({ entryGapPct: null }),
      pick({ entryGapPct: 55 }),
      pick({ entryGapPct: -45 }),
      pick({ day1ReturnPct: null, day5ReturnPct: null, day1ExcessPct: null, day5ExcessPct: null }),
    ];
    const report = buildSmallGapReport(rows);
    expect(report.forward.uniquePicks).toBe(4);
    expect(report.forward.missingGap).toBe(1);
    expect(report.forward.suspectGap).toBe(2);
    expect(report.forward.small.uniquePicks).toBe(1);
    expect(report.forward.small.day1.hit.wins).toBe(1);
    expect(report.forward.rest.uniquePicks).toBe(0);
  });

  it("uses the direction-adjusted day-1 return above zero as a hit and shows Wilson ranges", () => {
    const rows = [
      ...Array.from({ length: 6 }, () => pick({ entryGapPct: 0.1, day1ReturnPct: 1 })),
      ...Array.from({ length: 4 }, () => pick({ entryGapPct: 0.1, day1ReturnPct: -1 })),
      ...Array.from({ length: 3 }, () => pick({ entryGapPct: 5, day1ReturnPct: 1 })),
    ];
    const report = buildSmallGapReport(rows);
    expect(report.forward.small.day1.hit.ratePct).toBe(60);
    expect(report.forward.small.day1.hit.n).toBe(10);
    expect(report.forward.small.day1.hit.thin).toBe(true);
    expect(report.forward.small.day1.hit.ciLowPct).not.toBeNull();
    expect(report.forward.rest.day1.hit.ratePct).toBe(100);
  });

  it("stays UNVERIFIED and says why while the forward window is small", () => {
    const report = buildSmallGapReport([pick()]);
    expect(report.verdict).toBe("UNVERIFIED");
    expect(report.verdictReason).toContain("Too early to read");
    expect(report.forward.note).toContain("Out-of-sample");
    expect(report.inSample.note).toContain("mining");
  });

  it("stays UNVERIFIED even when the forward sample is large, pending a second check", () => {
    const rows: SmallGapPickRow[] = [];
    for (let d = 0; d < 21; d += 1) {
      const date = `2027-01-${String(d + 1).padStart(2, "0")}`;
      for (let i = 0; i < 16; i += 1) {
        rows.push(pick({ entryDateEt: date, entryGapPct: 0.3 }));
        rows.push(pick({ entryDateEt: date, entryGapPct: 4 }));
      }
    }
    const report = buildSmallGapReport(rows);
    expect(report.forward.entryDays).toBe(21);
    expect(report.verdict).toBe("UNVERIFIED");
    expect(report.verdictReason).toContain("second, independent recompute");
  });

  it("honours a custom forward start", () => {
    const rows = [pick({ entryDateEt: "2026-12-08" })];
    const report = buildSmallGapReport(rows, { forwardStartEt: "2026-12-09" });
    expect(report.forward.uniquePicks).toBe(0);
    expect(report.inSample.uniquePicks).toBe(1);
  });
});
