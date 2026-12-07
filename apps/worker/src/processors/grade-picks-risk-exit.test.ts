/**
 * Trailing-stop risk guard wired into nightly grading: default ON, toggle OFF, and the existing day-1 and day-5
 * grading never changes either way.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";
import { processGradePicks, type GradePicksJob } from "./grade-picks.js";
import { computePickRiskExit, loadTrailingStopConfig } from "./risk-exit.js";

vi.mock("@mrd/db", () => ({
  listUngradedCandidateReports: vi.fn(),
  listMarketBars: vi.fn(),
  upsertPickGrading: vi.fn(),
  listGradingsNeedingExtras: vi.fn().mockResolvedValue([]),
  updatePickGradingExtras: vi.fn(),
}));

const DAY = 86_400_000;
const ENTRY_UTC = new Date("2026-11-04T05:00:00Z"); // Tue Nov 4, midnight ET

function barAt(date: Date, open: number, high: number, low: number, close: number) {
  return { barTimeUtc: date, open, high, low, close };
}

// 14 prior sessions with a 4% daily range, so the 1.0 x ATR14 stop is 4% (6 sessions of margin).
const PRIOR = Array.from({ length: 14 }, (_, i) =>
  barAt(new Date(ENTRY_UTC.getTime() - (20 - i) * DAY), 100, 102, 98, 100),
);

// Entry open 100. Day 1 high 106 so the stop trails to 106 * 0.96 = 101.76. Day 2 low 101 hits it.
const POST = [
  barAt(new Date("2026-11-04T05:00:00Z"), 100, 106, 99.5, 105),
  barAt(new Date("2026-11-05T05:00:00Z"), 105, 105.5, 101, 102),
  barAt(new Date("2026-11-06T05:00:00Z"), 102, 103, 100, 101),
  barAt(new Date("2026-11-09T05:00:00Z"), 101, 102, 99, 100),
  barAt(new Date("2026-11-10T05:00:00Z"), 100, 101, 98, 99),
];

async function mocks() {
  const db = await import("@mrd/db");
  return {
    listUngraded: db.listUngradedCandidateReports as unknown as ReturnType<
      typeof vi.fn
    >,
    listBars: db.listMarketBars as unknown as ReturnType<typeof vi.fn>,
    upsert: db.upsertPickGrading as unknown as ReturnType<typeof vi.fn>,
  };
}

async function runOnePick() {
  const { listUngraded, listBars, upsert } = await mocks();
  listUngraded.mockResolvedValue([
    {
      id: "report-1",
      ticker: "AAPL",
      sector: "Information Technology",
      outputJson: { direction: "long", setup_type: "breakout" },
      confidenceScore: 75,
      createdAtUtc: new Date("2026-11-03T17:00:00Z"), // after close Mon Nov 3, enters Tue Nov 4
    },
  ]);
  listBars.mockImplementation(async (params: { limit?: number; endUtc?: Date }) => {
    if (params.limit === 20) {
      return POST;
    }
    if (params.endUtc !== undefined && params.endUtc.getTime() < ENTRY_UTC.getTime()) {
      return PRIOR;
    }
    return POST;
  });
  upsert.mockResolvedValue({});
  await processGradePicks({
    data: { jobId: "t", enqueuedAt: Date.now() },
  } as unknown as Job<GradePicksJob>);
  expect(upsert).toHaveBeenCalledTimes(1);
  return upsert.mock.calls[0]?.[0] as Record<string, unknown>;
}

describe("trailing stop in nightly grading", () => {
  const saved = process.env.TRAILING_STOP_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    if (saved === undefined) {
      delete process.env.TRAILING_STOP_ENABLED;
    } else {
      process.env.TRAILING_STOP_ENABLED = saved;
    }
    vi.restoreAllMocks();
  });

  it("default (flag unset): the stop is ACTIVE and records the risk-managed exit", async () => {
    delete process.env.TRAILING_STOP_ENABLED;
    const call = await runOnePick();
    expect(call.riskExit).toMatchObject({
      riskExitPrice: expect.closeTo(101.76, 8),
      riskExitReason: "stop",
      riskExitConfig: "atr1_hold5",
    });
    expect(
      (call.riskExit as { riskExitReturnPct: number }).riskExitReturnPct,
    ).toBeCloseTo(1.76, 8);
    expect((call.riskExit as { riskExitDateUtc: Date }).riskExitDateUtc).toEqual(
      POST[1]?.barTimeUtc,
    );
    // existing grading is untouched
    expect(call.entryPrice).toBe(100);
    expect(call.day1ExitPrice).toBe(105);
    expect(call.day1ReturnPct).toBeCloseTo(5, 10);
    expect(call.day5ExitPrice).toBe(99);
    expect(call.day5ReturnPct).toBeCloseTo(-1, 10);
  });

  it("flag false: no risk exit, grading identical to the baseline", async () => {
    process.env.TRAILING_STOP_ENABLED = "false";
    const off = await runOnePick();
    expect("riskExit" in off).toBe(false);
    expect(off.day1ReturnPct).toBeCloseTo(5, 10);
    expect(off.day5ReturnPct).toBeCloseTo(-1, 10);

    vi.clearAllMocks();
    delete process.env.TRAILING_STOP_ENABLED;
    const on = await runOnePick();
    const { riskExit: _riskExit, ...onWithoutStop } = on;
    expect(onWithoutStop).toEqual(off); // the only difference the guard makes is the extra riskExit field
  });

  it("empty flag value also turns the stop off", async () => {
    process.env.TRAILING_STOP_ENABLED = "";
    const call = await runOnePick();
    expect("riskExit" in call).toBe(false);
  });

  it("still saves the normal grading if the risk_exit columns are not migrated yet", async () => {
    delete process.env.TRAILING_STOP_ENABLED;
    const { upsert } = await mocks();
    upsert.mockRejectedValueOnce(
      new Error('column "risk_exit_price" of relation "pick_gradings" does not exist'),
    );
    await runOnePick().catch(() => undefined);
    expect(upsert).toHaveBeenCalledTimes(2);
    const second = upsert.mock.calls[1]?.[0] as Record<string, unknown>;
    expect("riskExit" in second).toBe(false);
    expect(second.day1ReturnPct).toBeCloseTo(5, 10);
  });
});

describe("computePickRiskExit toggle", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does nothing and fetches nothing when disabled", async () => {
    const { listBars } = await mocks();
    const result = await computePickRiskExit({
      config: { enabled: false, atrMult: 1, maxHoldDays: 5 },
      ticker: "AAPL",
      side: "long",
      entryPrice: 100,
      entryDateUtc: ENTRY_UTC,
      entryAlignedBars: POST,
    });
    expect(result).toBeUndefined();
    expect(listBars).not.toHaveBeenCalled();
  });

  it("applies the stop when enabled, short side included", async () => {
    const { listBars } = await mocks();
    listBars.mockResolvedValue(PRIOR);
    const shortBars = [
      barAt(new Date("2026-11-04T05:00:00Z"), 100, 100.5, 94, 95),
      barAt(new Date("2026-11-05T05:00:00Z"), 95, 99, 94.5, 98),
    ];
    const result = await computePickRiskExit({
      config: { enabled: true, atrMult: 1, maxHoldDays: 5 },
      ticker: "AAPL",
      side: "short",
      entryPrice: 100,
      entryDateUtc: ENTRY_UTC,
      entryAlignedBars: shortBars,
    });
    // low-water mark 94 -> stop 94 * 1.04 = 97.76, day 2 high 99 touches it, open 95 below the stop so fill at the stop
    expect(result?.riskExitReason).toBe("stop");
    expect(result?.riskExitPrice).toBeCloseTo(97.76, 8);
    expect(result?.riskExitReturnPct).toBeCloseTo(2.24, 8);
  });

  it("gives no exit when ATR14 history is missing", async () => {
    const { listBars } = await mocks();
    listBars.mockResolvedValue(PRIOR.slice(0, 5));
    const result = await computePickRiskExit({
      config: { enabled: true, atrMult: 1, maxHoldDays: 5 },
      ticker: "AAPL",
      side: "long",
      entryPrice: 100,
      entryDateUtc: ENTRY_UTC,
      entryAlignedBars: POST,
    });
    expect(result).toBeUndefined();
  });

  it("loadTrailingStopConfig: unset is on, empty is off", () => {
    expect(loadTrailingStopConfig({}).enabled).toBe(true);
    expect(loadTrailingStopConfig({ TRAILING_STOP_ENABLED: "" }).enabled).toBe(false);
    expect(loadTrailingStopConfig({ TRAILING_STOP_ENABLED: "false" }).enabled).toBe(
      false,
    );
  });
});
