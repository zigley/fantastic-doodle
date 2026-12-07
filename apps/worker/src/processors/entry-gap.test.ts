import { beforeEach, describe, expect, it, vi } from "vitest";
import { backfillEntryGap, computeEntryGap } from "./entry-gap.js";

vi.mock("@mrd/db", () => ({
  listMarketBars: vi.fn(),
  listGradingsNeedingEntryGap: vi.fn(),
  updatePickGradingEntryGap: vi.fn(),
}));

type Bar = { barTimeUtc: Date; close: number };
const bar = (iso: string, close: number): Bar => ({ barTimeUtc: new Date(iso), close });

async function db() {
  return await import("@mrd/db");
}

// Alpaca daily bars are stamped at ET midnight: 05:00Z in EST.
const MON_DEC_7 = new Date("2026-12-07T05:00:00Z");

describe("computeEntryGap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses the prior session close and flags a small gap", async () => {
    const { listMarketBars } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      bar("2026-12-03T05:00:00Z", 90),
      bar("2026-12-04T05:00:00Z", 100),
    ]);
    const gap = await computeEntryGap({ ticker: "AAA", entryPrice: 100.5, entryDateUtc: MON_DEC_7 });
    expect(gap?.entryGapPct).toBeCloseTo(0.5, 10);
    expect(gap?.smallGap).toBe(true);
  });

  it("flags a gap of 1% or more as not small, in either direction", async () => {
    const { listMarketBars } = await db();
    const mock = listMarketBars as unknown as ReturnType<typeof vi.fn>;
    mock.mockResolvedValue([bar("2026-12-04T05:00:00Z", 100)]);
    expect((await computeEntryGap({ ticker: "AAA", entryPrice: 102, entryDateUtc: MON_DEC_7 }))?.smallGap).toBe(false);
    const down = await computeEntryGap({ ticker: "AAA", entryPrice: 97, entryDateUtc: MON_DEC_7 });
    expect(down?.entryGapPct).toBeCloseTo(-3, 10);
    expect(down?.smallGap).toBe(false);
  });

  it("asks only for bars before the entry bar", async () => {
    const { listMarketBars } = await db();
    const mock = listMarketBars as unknown as ReturnType<typeof vi.fn>;
    mock.mockResolvedValue([]);
    await computeEntryGap({ ticker: "AAA", entryPrice: 100, entryDateUtc: MON_DEC_7 });
    const args = mock.mock.calls[0]?.[0] as { symbol: string; timeframe: string; endUtc: Date };
    expect(args.symbol).toBe("AAA");
    expect(args.timeframe).toBe("1Day");
    expect(args.endUtc.getTime()).toBeLessThan(MON_DEC_7.getTime());
  });

  it("returns null instead of guessing from an older bar when the prior session is missing", async () => {
    const { listMarketBars } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([bar("2026-12-02T05:00:00Z", 80)]);
    expect(await computeEntryGap({ ticker: "AAA", entryPrice: 100, entryDateUtc: MON_DEC_7 })).toBeNull();
  });

  it("skips the Christmas holiday: the prior session before Mon Dec 28 is Thu Dec 24", async () => {
    const { listMarketBars } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      bar("2026-12-23T05:00:00Z", 50),
      bar("2026-12-24T05:00:00Z", 100),
    ]);
    const gap = await computeEntryGap({
      ticker: "AAA",
      entryPrice: 99.5,
      entryDateUtc: new Date("2026-12-28T05:00:00Z"),
    });
    expect(gap?.entryGapPct).toBeCloseTo(-0.5, 10);
    expect(gap?.smallGap).toBe(true);
  });
});

describe("backfillEntryGap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fills rows with a stored prior bar, leaves the rest NULL, and counts failures", async () => {
    const { listMarketBars, listGradingsNeedingEntryGap, updatePickGradingEntryGap } = await db();
    (listGradingsNeedingEntryGap as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: "a", ticker: "AAA", entryPrice: 100.2, entryDateUtc: MON_DEC_7 },
      { id: "b", ticker: "BBB", entryPrice: 50, entryDateUtc: MON_DEC_7 },
      { id: "c", ticker: "CCC", entryPrice: 50, entryDateUtc: MON_DEC_7 },
    ]);
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (p: { symbol: string }) => {
      if (p.symbol === "AAA") return [bar("2026-12-04T05:00:00Z", 100)];
      if (p.symbol === "BBB") return [];
      throw new Error("db down");
    });
    const log = vi.fn();
    const out = await backfillEntryGap({ log });
    expect(out).toEqual({ examined: 3, filled: 1, noPriorBar: 1, failed: 1 });
    expect(updatePickGradingEntryGap).toHaveBeenCalledTimes(1);
    expect(updatePickGradingEntryGap).toHaveBeenCalledWith("a", expect.objectContaining({ smallGap: true }));
    expect(log).toHaveBeenCalledOnce();
  });
});
