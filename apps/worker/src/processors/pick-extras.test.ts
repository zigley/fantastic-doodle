import { beforeEach, describe, expect, it, vi } from "vitest";
import { backfillPickExtras, computePickExtras } from "./pick-extras.js";

vi.mock("@mrd/db", () => ({
  listMarketBars: vi.fn(),
  listGradingsNeedingExtras: vi.fn(),
  updatePickGradingExtras: vi.fn(),
}));

type Bar = { barTimeUtc: Date; open: number; close: number };
const bar = (iso: string, open: number, close: number): Bar => ({ barTimeUtc: new Date(iso), open, close });

async function db() {
  return await import("@mrd/db");
}

// Alpaca daily bars are stamped at ET midnight: 05:00Z in EST.
const ENTRY = new Date("2026-12-07T05:00:00Z");
const DAY1 = new Date("2026-12-07T05:00:00Z");
const DAY5 = new Date("2026-12-11T05:00:00Z");

const etfBars: Bar[] = [
  bar("2026-12-07T05:00:00Z", 50, 50.5), // +1.0% day 1
  bar("2026-12-11T05:00:00Z", 51, 51.5), // +3.0% by day 5 from the entry open
];

describe("computePickExtras", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes excess vs the sector ETF", async () => {
    const { listMarketBars } = await db();
    const mock = listMarketBars as unknown as ReturnType<typeof vi.fn>;
    mock.mockImplementation(async (params: { symbol: string }) => (params.symbol === "XLE" ? etfBars : []));
    const extras = await computePickExtras({
      ticker: "AAA",
      sector: "Energy",
      side: "long",
      entryDateUtc: ENTRY,
      day1ExitDateUtc: DAY1,
      day5ExitDateUtc: DAY5,
      day1ReturnPct: 2,
      day5ReturnPct: 4,
    });
    expect(extras.benchmarkSymbol).toBe("XLE");
    expect(extras.day1BenchmarkReturnPct).toBeCloseTo(1);
    expect(extras.day1ExcessPct).toBeCloseTo(1);
    expect(extras.day5BenchmarkReturnPct).toBeCloseTo(3);
    expect(extras.day5ExcessPct).toBeCloseTo(1);
    expect(extras.extrasVersion).toBe("v1");
  });

  it("flips the benchmark sign for shorts", async () => {
    const { listMarketBars } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (p: { symbol: string }) =>
      p.symbol === "XLE" ? etfBars : [],
    );
    const extras = await computePickExtras({
      ticker: "AAA",
      sector: "Energy",
      side: "short",
      entryDateUtc: ENTRY,
      day1ExitDateUtc: DAY1,
      day5ExitDateUtc: null,
      day1ReturnPct: 1,
      day5ReturnPct: null,
    });
    // Short made +1% while the ETF rose 1%: excess is +2.
    expect(extras.day1ExcessPct).toBeCloseTo(2);
    expect(extras.day5ExcessPct).toBeNull();
    expect(extras.extrasVersion).toBe("v1");
  });

  it("stays incomplete when the ETF bars are not ingested yet so the row is retried", async () => {
    const { listMarketBars } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const extras = await computePickExtras({
      ticker: "AAA",
      sector: "Financials",
      side: "long",
      entryDateUtc: ENTRY,
      day1ExitDateUtc: DAY1,
      day5ExitDateUtc: null,
      day1ReturnPct: 1,
      day5ReturnPct: null,
    });
    expect(extras.benchmarkSymbol).toBe("XLF");
    expect(extras.day1ExcessPct).toBeNull();
    expect(extras.extrasVersion).toBeNull();
  });

  it("uses SPY for a sector without an ETF and for legacy sector names", async () => {
    const { listMarketBars } = await db();
    const mock = listMarketBars as unknown as ReturnType<typeof vi.fn>;
    mock.mockImplementation(async (p: { symbol: string }) => (p.symbol === "SPY" ? etfBars : []));
    const utilities = await computePickExtras({
      ticker: "AAA",
      sector: "Utilities",
      side: "long",
      entryDateUtc: ENTRY,
      day1ExitDateUtc: DAY1,
      day5ExitDateUtc: null,
      day1ReturnPct: 1,
      day5ReturnPct: null,
    });
    expect(utilities.benchmarkSymbol).toBe("SPY");
    expect(utilities.day1ExcessPct).toBeCloseTo(0);
    expect(utilities.extrasVersion).toBe("v1");
    mock.mockImplementation(async (p: { symbol: string }) => (p.symbol === "XLK" ? etfBars : []));
    const legacy = await computePickExtras({
      ticker: "AAA",
      sector: "Technology",
      side: "long",
      entryDateUtc: ENTRY,
      day1ExitDateUtc: DAY1,
      day5ExitDateUtc: null,
      day1ReturnPct: 2,
      day5ReturnPct: null,
    });
    expect(legacy.benchmarkSymbol).toBe("XLK");
    expect(legacy.day1ExcessPct).toBeCloseTo(1);
  });
});

describe("backfillPickExtras", () => {
  it("updates rows and counts completed versus still incomplete", async () => {
    const { listMarketBars, listGradingsNeedingExtras, updatePickGradingExtras } = await db();
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockImplementation(async (p: { symbol: string }) =>
      p.symbol === "SPY" ? etfBars : [],
    );
    (listGradingsNeedingExtras as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "g1",
        ticker: "AAA",
        sector: "Utilities",
        direction: "long",
        setupType: "x",
        entryDateUtc: ENTRY,
        day1ExitDateUtc: DAY1,
        day5ExitDateUtc: null,
        day1ReturnPct: 1,
        day5ReturnPct: null,
      },
      {
        id: "g2",
        ticker: "BBB",
        sector: "Energy",
        direction: "short",
        setupType: "x",
        entryDateUtc: ENTRY,
        day1ExitDateUtc: DAY1,
        day5ExitDateUtc: null,
        day1ReturnPct: 1,
        day5ReturnPct: null,
      },
    ]);
    (updatePickGradingExtras as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const result = await backfillPickExtras({ limit: 10 });
    expect(result).toEqual({ examined: 2, completed: 1, stillIncomplete: 1, failed: 0 });
    expect(updatePickGradingExtras).toHaveBeenCalledTimes(2);
  });
});
