import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  getAssets,
  getBars,
  getSharesOutstandingByTicker,
  bulkInsertUniverseMembers,
  listOtcTickers,
  getRecentOtcDailyBars,
  isMassiveConfigured,
  createMassiveStocksClient,
} = vi.hoisted(() => ({
  getAssets: vi.fn(),
  getBars: vi.fn(),
  getSharesOutstandingByTicker: vi.fn(),
  bulkInsertUniverseMembers: vi.fn(),
  listOtcTickers: vi.fn(),
  getRecentOtcDailyBars: vi.fn(),
  isMassiveConfigured: vi.fn(),
  createMassiveStocksClient: vi.fn(),
}));

vi.mock("@mrd/providers", () => ({
  createMarketDataProvider: () => ({ getAssets, getBars }),
  createSecEdgarClient: () => ({ getSharesOutstandingByTicker }),
  isMassiveConfigured,
  createMassiveStocksClient,
}));
vi.mock("@mrd/db", () => ({ bulkInsertUniverseMembers }));

import { buildDynamicUniverse } from "./dynamic-universe.js";

function bars(symbol: string, close: number, volume: number, n = 20) {
  return Array.from({ length: n }, (_, i) => ({
    symbol,
    timeframe: "1Day",
    bar_time_utc: `2026-09-${String(i + 1).padStart(2, "0")}T04:00:00Z`,
    open: close,
    high: close,
    low: close,
    close,
    volume,
    vwap: null,
    trade_count: null,
  }));
}

function otcSessionBars(close: number, volume: number, n = 20) {
  return Array.from({ length: n }, (_, i) => ({
    close,
    volume,
    t: `2026-09-${String(i + 1).padStart(2, "0")}T04:00:00Z`,
    date: `2026-09-${String(i + 1).padStart(2, "0")}`,
  }));
}

describe("buildDynamicUniverse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ENABLE_OTC_UNIVERSE;
    isMassiveConfigured.mockReturnValue(false);
    createMassiveStocksClient.mockReturnValue({ listOtcTickers, getRecentOtcDailyBars });
  });

  it("builds Small Cap from real exchange, SIP bars and SEC share counts", async () => {
    getAssets.mockResolvedValue({
      items: [
        { symbol: "SMOL", name: "Small Co", asset_class: "us_equity", tradable: true, status: "active", exchange: "NASDAQ" },
        { symbol: "BIGG", name: "Big Co", asset_class: "us_equity", tradable: true, status: "active", exchange: "NYSE" },
        { symbol: "NOSH", name: "No Shares Co", asset_class: "us_equity", tradable: true, status: "active", exchange: "NYSE" },
        { symbol: "OTCX", name: "Otc Co", asset_class: "us_equity", tradable: true, status: "active", exchange: "OTC" },
        { symbol: "ETFX", name: "Some ETF", asset_class: "us_equity", tradable: true, status: "active", exchange: "ARCA" },
      ],
    });
    getBars.mockImplementation(async (symbols: string[]) => ({
      items: symbols.flatMap((s) => bars(s, 10, 500_000)),
    }));
    getSharesOutstandingByTicker.mockResolvedValue(
      new Map([
        ["SMOL", { shares: 50_000_000, asOf: "2026-08-01" }],
        ["BIGG", { shares: 500_000_000, asOf: "2026-08-01" }],
      ]),
    );

    const count = await buildDynamicUniverse("11111111-1111-4111-a111-111111111111", "Small Cap");

    expect(count).toBe(1);
    const requested = getBars.mock.calls.flatMap((c) => c[0]);
    expect(requested.sort()).toEqual(["BIGG", "NOSH", "SMOL"]);
    expect(getBars.mock.calls[0]![4]).toEqual({ feed: "sip" });
    expect(listOtcTickers).not.toHaveBeenCalled();
    const inserted = bulkInsertUniverseMembers.mock.calls[0]![0];
    expect(inserted.map((m: { ticker: string }) => m.ticker)).toEqual(["SMOL"]);
    expect(inserted[0]).toMatchObject({
      sector: "Small Cap",
      eligible: true,
      lastPrice: 10,
      avgDollarVolume20d: 5_000_000,
    });
  });

  it("batches bar requests so the URL stays small", async () => {
    getAssets.mockResolvedValue({
      items: Array.from({ length: 450 }, (_, i) => ({
        symbol: `S${i}`,
        name: `Co ${i}`,
        asset_class: "us_equity",
        tradable: true,
        status: "active",
        exchange: "NYSE",
      })),
    });
    getBars.mockResolvedValue({ items: [] });
    getSharesOutstandingByTicker.mockResolvedValue(new Map());

    await buildDynamicUniverse("11111111-1111-4111-a111-111111111111", "Small Cap");

    expect(getBars).toHaveBeenCalledTimes(3);
    for (const call of getBars.mock.calls) expect(call[0]?.length).toBeLessThanOrEqual(200);
  });

  it("does not build OTC unless ENABLE_OTC_UNIVERSE=true", async () => {
    const count = await buildDynamicUniverse("11111111-1111-4111-a111-111111111111", "OTC");
    expect(count).toBe(0);
    expect(getAssets).not.toHaveBeenCalled();
    expect(listOtcTickers).not.toHaveBeenCalled();
  });

  it("does not build OTC when flag is on but Massive key is missing", async () => {
    process.env.ENABLE_OTC_UNIVERSE = "true";
    isMassiveConfigured.mockReturnValue(false);

    const count = await buildDynamicUniverse("11111111-1111-4111-a111-111111111111", "OTC");

    expect(count).toBe(0);
    expect(getAssets).not.toHaveBeenCalled();
    expect(listOtcTickers).not.toHaveBeenCalled();
    expect(bulkInsertUniverseMembers).not.toHaveBeenCalled();
  });

  it("builds OTC from Massive tickers + grouped daily volume (not Alpaca)", async () => {
    process.env.ENABLE_OTC_UNIVERSE = "true";
    isMassiveConfigured.mockReturnValue(true);
    listOtcTickers.mockResolvedValue([
      { ticker: "HOTX", name: "Hot Otc", market: "otc", primaryExchange: "OTCM", active: true, type: "CS", cik: null },
      { ticker: "COLD", name: "Cold Otc", market: "otc", primaryExchange: "OTCM", active: true, type: "CS", cik: null },
    ]);
    getRecentOtcDailyBars.mockResolvedValue(
      new Map([
        ["HOTX", otcSessionBars(1.0, 500_000)],
        ["COLD", otcSessionBars(1.0, 10_000)],
      ]),
    );

    const count = await buildDynamicUniverse("11111111-1111-4111-a111-111111111112", "OTC");

    expect(count).toBe(1);
    expect(getAssets).not.toHaveBeenCalled();
    expect(getBars).not.toHaveBeenCalled();
    expect(listOtcTickers).toHaveBeenCalledTimes(1);
    expect(getRecentOtcDailyBars).toHaveBeenCalled();
    const inserted = bulkInsertUniverseMembers.mock.calls[0]![0];
    expect(inserted.map((m: { ticker: string }) => m.ticker)).toEqual(["HOTX"]);
    expect(inserted[0]).toMatchObject({
      sector: "OTC",
      eligible: true,
      lastPrice: 1,
      avgDollarVolume20d: 500_000,
    });
    expect(inserted[0]?.flags).toContain("OTC_MARKET");
  });
});
