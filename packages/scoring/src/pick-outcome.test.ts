import { describe, expect, it } from "vitest";
import {
  averageMeasuredReturnPct,
  barsAfterCutoff,
  entryReferencePrice,
  measurePickOutcome,
  pickCutoffUtc,
  pickIntent,
  summarizePickOutcomes,
  type DailyBarSnapshot,
} from "./pick-outcome.js";

function bar(
  close: number,
  iso: string,
  extras: Partial<Pick<DailyBarSnapshot, "high" | "low">> = {},
): DailyBarSnapshot {
  return {
    close,
    high: extras.high ?? close,
    low: extras.low ?? close,
    barTimeUtc: new Date(iso),
  };
}

describe("pickIntent", () => {
  it("treats eligible long as a long pick in either case convention", () => {
    expect(pickIntent("eligible_long")).toBe("long");
    expect(pickIntent("ELIGIBLE_LONG")).toBe("long");
  });

  it("treats eligible bear watch as a short thesis", () => {
    expect(pickIntent("eligible_bear_watch")).toBe("short");
    expect(pickIntent("ELIGIBLE_BEAR_WATCH")).toBe("short");
  });

  it("treats research-only and rejected plans as no-trade", () => {
    expect(pickIntent("rejected")).toBe("no_trade");
    expect(pickIntent("RESEARCH_ONLY")).toBe("no_trade");
    expect(pickIntent("watch_only")).toBe("no_trade");
    expect(pickIntent("AVOID")).toBe("no_trade");
  });
});

describe("entryReferencePrice", () => {
  it("uses the midpoint when both zone bounds are present", () => {
    expect(entryReferencePrice(10, 12)).toBe(11);
  });

  it("does not treat a missing bound as zero", () => {
    expect(entryReferencePrice(10, null)).toBe(10);
    expect(entryReferencePrice(null, 12)).toBe(12);
    expect(entryReferencePrice(null, null)).toBeNull();
    expect(entryReferencePrice(0, 0)).toBeNull();
  });
});

describe("measurePickOutcome", () => {
  it("returns NO_TRADE without inventing a return", () => {
    const result = measurePickOutcome({
      classification: "rejected",
      entryLow: 10,
      entryHigh: 12,
      stopPrice: 9,
      target1: 14,
      barsAfterPlan: [bar(13, "2026-09-15T20:00:00.000Z")],
    });
    expect(result.status).toBe("NO_TRADE");
    expect(result.returnPct).toBeNull();
    expect(result.sessionsObserved).toBeNull();
  });

  it("marks a long pick to market from the entry midpoint", () => {
    const result = measurePickOutcome({
      classification: "eligible_long",
      entryLow: 100,
      entryHigh: 100,
      stopPrice: 90,
      target1: 120,
      barsAfterPlan: [
        bar(101, "2026-09-16T20:00:00.000Z", { high: 102, low: 99 }),
        bar(110, "2026-09-17T20:00:00.000Z", { high: 111, low: 105 }),
      ],
    });
    expect(result.status).toBe("measured");
    expect(result.returnPct).toBe(10);
    expect(result.sessionsObserved).toBe(2);
    expect(result.lastClose).toBe(110);
    expect(result.target1Touched).toBe(false);
    expect(result.stopTouched).toBe(false);
  });

  it("inverts return for an eligible bear watch", () => {
    const result = measurePickOutcome({
      classification: "ELIGIBLE_BEAR_WATCH",
      entryLow: 50,
      entryHigh: 50,
      stopPrice: 55,
      target1: 40,
      barsAfterPlan: [bar(45, "2026-09-16T20:00:00.000Z", { high: 51, low: 44 })],
    });
    expect(result.status).toBe("measured");
    expect(result.returnPct).toBe(10);
    expect(result.target1Touched).toBe(false);
    expect(result.stopTouched).toBe(false);
  });

  it("records target and stop touches from stored highs and lows", () => {
    const long = measurePickOutcome({
      classification: "eligible_long",
      entryLow: 10,
      entryHigh: 10,
      stopPrice: 9,
      target1: 12,
      barsAfterPlan: [bar(11, "2026-09-16T20:00:00.000Z", { high: 12.5, low: 8.5 })],
    });
    expect(long.target1Touched).toBe(true);
    expect(long.stopTouched).toBe(true);

    const short = measurePickOutcome({
      classification: "eligible_bear_watch",
      entryLow: 10,
      entryHigh: 10,
      stopPrice: 11,
      target1: 8,
      barsAfterPlan: [bar(9, "2026-09-16T20:00:00.000Z", { high: 11.2, low: 7.5 })],
    });
    expect(short.target1Touched).toBe(true);
    expect(short.stopTouched).toBe(true);
  });

  it("does not invent a return when bars are missing", () => {
    const result = measurePickOutcome({
      classification: "eligible_long",
      entryLow: 10,
      entryHigh: 12,
      stopPrice: 9,
      target1: 14,
      barsAfterPlan: [],
    });
    expect(result.status).toBe("INSUFFICIENT_EVIDENCE");
    expect(result.returnPct).toBeNull();
    expect(result.sessionsObserved).toBe(0);
  });

  it("does not invent a return when the entry zone is missing", () => {
    const result = measurePickOutcome({
      classification: "eligible_long",
      entryLow: null,
      entryHigh: null,
      stopPrice: 9,
      target1: 14,
      barsAfterPlan: [bar(11, "2026-09-16T20:00:00.000Z")],
    });
    expect(result.status).toBe("INSUFFICIENT_EVIDENCE");
    expect(result.returnPct).toBeNull();
    expect(result.lastClose).toBe(11);
    expect(result.sessionsObserved).toBe(1);
  });
});

describe("averageMeasuredReturnPct", () => {
  it("returns null instead of zero when nothing was measured", () => {
    expect(averageMeasuredReturnPct([])).toBeNull();
    expect(averageMeasuredReturnPct([null, null])).toBeNull();
  });

  it("averages only finite measured returns", () => {
    expect(averageMeasuredReturnPct([10, null, -2])).toBe(4);
  });
});

describe("summarizePickOutcomes", () => {
  it("counts statuses and leaves the average null when none measured", () => {
    const summary = summarizePickOutcomes(
      ["NO_TRADE", "INSUFFICIENT_EVIDENCE"],
      [null, null],
    );
    expect(summary).toEqual({
      planCount: 2,
      measuredCount: 0,
      insufficientEvidenceCount: 1,
      noTradeCount: 1,
      averageMeasuredReturnPct: null,
    });
  });
});

describe("pickCutoffUtc and barsAfterCutoff", () => {
  it("uses the later of plan time and run as-of", () => {
    const plan = new Date("2026-09-12T16:00:00.000Z");
    const asOf = new Date("2026-09-12T20:00:00.000Z");
    expect(pickCutoffUtc(plan, asOf).toISOString()).toBe(
      "2026-09-12T20:00:00.000Z",
    );
  });

  it("keeps the midnight-ET bar for the cutoff's session", () => {
    const cutoff = new Date("2026-09-11T16:00:00.000Z");
    const kept = barsAfterCutoff(
      [
        bar(9, "2026-09-10T04:00:00.000Z"),
        bar(10, "2026-09-11T04:00:00.000Z"),
        bar(11, "2026-09-14T04:00:00.000Z"),
      ],
      cutoff,
    );
    expect(kept.map((item) => item.close)).toEqual([10, 11]);
  });

  it("keeps an EST session bar stamped at 05:00 UTC", () => {
    const cutoff = new Date("2026-12-10T16:00:00.000Z");
    const kept = barsAfterCutoff(
      [
        bar(9, "2026-12-09T05:00:00.000Z"),
        bar(10, "2026-12-10T05:00:00.000Z"),
        bar(11, "2026-12-11T05:00:00.000Z"),
      ],
      cutoff,
    );
    expect(kept.map((item) => item.close)).toEqual([10, 11]);
  });

  it("does not pull Friday's bar for a Saturday cutoff", () => {
    const cutoff = new Date("2026-09-12T16:00:00.000Z");
    const kept = barsAfterCutoff(
      [
        bar(9, "2026-09-11T04:00:00.000Z"),
        bar(11, "2026-09-14T04:00:00.000Z"),
      ],
      cutoff,
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]?.close).toBe(11);
  });
});
