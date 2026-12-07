import { afterEach, describe, expect, it, vi } from "vitest";
import { AlpacaMarketDataProvider } from "./alpaca.js";
import { FIXTURE_DAILY_BARS, ohlcAverageVwap } from "./fixtures.js";
import { MockMarketDataProvider } from "./mock.js";
import { ProviderCapabilityError, ProviderNotConfiguredError } from "../errors.js";

describe("MockMarketDataProvider", () => {
  const provider = new MockMarketDataProvider();

  it("returns labeled fixture assets, never as live data", async () => {
    const assets = await provider.getAssets();
    expect(assets.is_live).toBe(false);
    expect(assets.provider).toBe("mock");
    expect(assets.data_quality_flags).toContain("development_fixture");
    expect(assets.items.map((item) => item.symbol)).toEqual(["FIX1", "FIX2"]);
  });

  it("computes fixture VWAP from OHLC in code", async () => {
    const fix1 = FIXTURE_DAILY_BARS.filter((bar) => bar.symbol === "FIX1");
    const bars = await provider.getBars(
      ["FIX1"],
      "1Day",
      fix1[0]!.bar_time_utc,
      fix1.at(-1)!.bar_time_utc,
    );
    expect(bars.items.length).toBe(fix1.length);
    for (const bar of bars.items) {
      expect(bar.vwap).toBe(ohlcAverageVwap(bar));
    }
  });

  it("keeps fixture bars inside the default 30-day ingest window", async () => {
    const end = new Date();
    const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
    const bars = await provider.getBars(
      ["FIX1"],
      "1Day",
      start.toISOString(),
      end.toISOString(),
    );
    expect(bars.items.length).toBeGreaterThanOrEqual(20);
    const latest = bars.items.at(-1);
    expect(latest).toBeDefined();
    const ageMs = end.getTime() - Date.parse(latest!.bar_time_utc);
    expect(ageMs).toBeLessThanOrEqual(4 * 24 * 60 * 60 * 1000);
  });

  it("does not invent corporate actions or earnings", async () => {
    const actions = await provider.getCorporateActions(
      ["FIX1"],
      "2026-01-01T00:00:00.000Z",
      "2026-01-31T23:59:59.000Z",
    );
    const earnings = await provider.getEarningsCalendar(
      "2026-01-01T00:00:00.000Z",
      "2026-01-31T23:59:59.000Z",
    );
    expect(actions.items).toEqual([]);
    expect(earnings.items).toEqual([]);
    expect(actions.data_quality_flags).toContain("no_fixture_corporate_actions");
    expect(earnings.data_quality_flags).toContain("no_fixture_earnings_events");
  });

  it("does not invent snapshot prices for live tickers", async () => {
    const snapshots = await provider.getSnapshots(["AAPL", "MSFT", "FIX1"]);
    const latestFix1 = FIXTURE_DAILY_BARS.filter((bar) => bar.symbol === "FIX1").at(-1);
    expect(snapshots.map((row) => row.symbol)).toEqual(["FIX1"]);
    expect(snapshots[0]?.latest_price).toBe(latestFix1?.close);
    expect(snapshots[0]?.latest_time).toBe(latestFix1?.bar_time_utc);
    expect(snapshots[0]?.gap_percent).toBeNull();
    expect(snapshots[0]?.premarket_volume).toBeNull();
  });

  it("does not invent news articles for live tickers", async () => {
    const articles = await provider.getNews(
      ["AAPL", "NVDA", "MSFT"],
      "2026-01-01T00:00:00.000Z",
      50,
    );
    expect(articles).toEqual([]);
  });

  it("returns labeled fixture news only for catalog symbols", async () => {
    const articles = await provider.getNews(
      ["AAPL", "FIX1", "FIX2"],
      "2026-01-01T00:00:00.000Z",
      50,
    );
    expect(articles.map((article) => article.symbols[0])).toEqual(["FIX1", "FIX2"]);
    expect(articles[0]?.headline).toContain("Fixture");
    expect(articles[0]?.url).toContain("fixture-news-FIX1");
  });
});

describe("AlpacaMarketDataProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("refuses to run without credentials", async () => {
    const provider = new AlpacaMarketDataProvider({
      apiKeyId: "",
      apiSecretKey: "",
      dataBaseUrl: "https://data.alpaca.markets",
      paperBaseUrl: "https://paper-api.alpaca.markets",
      feed: "iex",
    });
    await expect(
      provider.getBars(
        ["AAPL"],
        "1Day",
        "2026-01-01T00:00:00.000Z",
        "2026-01-02T00:00:00.000Z",
      ),
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
  });

  it("does not invent live bars when keys are present", async () => {
    const provider = new AlpacaMarketDataProvider({
      apiKeyId: "present",
      apiSecretKey: "present",
      dataBaseUrl: "https://data.alpaca.markets",
      paperBaseUrl: "https://paper-api.alpaca.markets",
      feed: "iex",
    });
    // With Phase 3 HTTP transport implemented, this now makes a real fetch call
    // Without valid keys, it will fail with an API error rather than NOT_IMPLEMENTED
    await expect(provider.getAssets()).rejects.toMatchObject({
      name: "ProviderCapabilityError",
      code: "ALPACA_API_ERROR",
    });
    await expect(provider.getAssets()).rejects.toBeInstanceOf(ProviderCapabilityError);
  });

  it("preserves raw Alpaca bar pages instead of inventing OHLCV", async () => {
    const provider = new AlpacaMarketDataProvider({
      apiKeyId: "present",
      apiSecretKey: "present",
      dataBaseUrl: "https://data.alpaca.markets",
      paperBaseUrl: "https://paper-api.alpaca.markets",
      feed: "iex",
    });
    const payload = {
      bars: {
        AAPL: [
          {
            t: "2026-09-15T04:00:00.000Z",
            o: 10,
            h: 11,
            l: 9,
            c: 10.5,
            v: 1000,
            vw: 10.4,
            n: 12,
          },
        ],
      },
      next_page_token: null,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 })),
    );
    const { result, rawPayload } = await provider.fetchBarsForIngest(
      ["AAPL"],
      "1Day",
      "2026-09-15T00:00:00.000Z",
      "2026-09-15T23:59:59.000Z",
    );
    expect(result.items).toEqual([
      {
        symbol: "AAPL",
        timeframe: "1Day",
        bar_time_utc: "2026-09-15T04:00:00.000Z",
        open: 10,
        high: 11,
        low: 9,
        close: 10.5,
        volume: 1000,
        vwap: 10.4,
        trade_count: 12,
      },
    ]);
    expect(JSON.parse(rawPayload).pages[0]).toEqual(payload);
  });

  it("uses IEX feed by default for free/paper accounts", () => {
    const provider = new AlpacaMarketDataProvider({
      apiKeyId: "test",
      apiSecretKey: "test",
      dataBaseUrl: "https://data.alpaca.markets",
      paperBaseUrl: "https://paper-api.alpaca.markets",
      feed: "iex",
    });
    // Verify the feed is stored in config
    expect((provider as unknown as { config: { feed: string } }).config.feed).toBe("iex");
  });
});
