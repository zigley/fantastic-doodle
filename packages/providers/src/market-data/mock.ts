import { parseUtcIso, toUtcIso } from "@mrd/shared";
import type { MarketBar } from "@mrd/schemas";
import {
  FIXTURE_ASSETS,
  FIXTURE_DAILY_BARS,
  FIXTURE_DATA_QUALITY_FLAGS,
  FIXTURE_DISCLAIMER,
} from "./fixtures.js";
import type {
  CorporateAction,
  EarningsEvent,
  MarketAsset,
  MarketDataProvider,
  MarketDataResult,
  MarketQuote,
  OptionalSnapshot,
} from "./types.js";

function envelope<T>(items: T, extraFlags: string[] = []): MarketDataResult<T> {
  return {
    provider: "mock",
    is_live: false,
    as_of_utc: toUtcIso(new Date()),
    data_quality_flags: [...FIXTURE_DATA_QUALITY_FLAGS, ...extraFlags],
    items,
  };
}

function inRange(valueUtc: string, startUtc: string, endUtc: string): boolean {
  const value = parseUtcIso(valueUtc).getTime();
  return (
    value >= parseUtcIso(startUtc).getTime() && value <= parseUtcIso(endUtc).getTime()
  );
}

function latestBarForSymbol(
  bars: readonly MarketBar[],
  symbol: string,
): MarketBar | undefined {
  return bars
    .filter((bar) => bar.symbol === symbol)
    .sort(
      (a, b) =>
        parseUtcIso(a.bar_time_utc).getTime() -
        parseUtcIso(b.bar_time_utc).getTime(),
    )
    .at(-1);
}

export class MockMarketDataProvider implements MarketDataProvider {
  readonly name = "mock" as const;

  constructor(
    private readonly assets: MarketAsset[] = FIXTURE_ASSETS,
    private readonly bars: MarketBar[] = FIXTURE_DAILY_BARS,
  ) {}

  async getAssets(): Promise<MarketDataResult<MarketAsset[]>> {
    return envelope(this.assets, [`disclaimer:${FIXTURE_DISCLAIMER}`]);
  }

  async getLatestQuotes(symbols: string[]): Promise<MarketDataResult<MarketQuote[]>> {
    const wanted = new Set(symbols);
    const quotes: MarketQuote[] = [];
    for (const symbol of wanted) {
      const latest = latestBarForSymbol(this.bars, symbol);
      if (latest === undefined) {
        continue;
      }
      quotes.push({
        symbol,
        last: latest.close,
        bid: latest.close,
        ask: latest.close,
        quote_time_utc: latest.bar_time_utc,
      });
    }
    return envelope(quotes);
  }

  async getBars(
    symbols: string[],
    timeframe: string,
    startUtc: string,
    endUtc: string,
  ): Promise<MarketDataResult<MarketBar[]>> {
    parseUtcIso(startUtc);
    parseUtcIso(endUtc);
    const wanted = new Set(symbols);
    const items = this.bars.filter(
      (bar) =>
        wanted.has(bar.symbol) &&
        bar.timeframe === timeframe &&
        inRange(bar.bar_time_utc, startUtc, endUtc),
    );
    return envelope(items);
  }

  async getCorporateActions(
    _symbols: string[],
    startUtc: string,
    endUtc: string,
  ): Promise<MarketDataResult<CorporateAction[]>> {
    parseUtcIso(startUtc);
    parseUtcIso(endUtc);
    return envelope([], ["no_fixture_corporate_actions"]);
  }

  async getEarningsCalendar(
    startUtc: string,
    endUtc: string,
  ): Promise<MarketDataResult<EarningsEvent[]>> {
    parseUtcIso(startUtc);
    parseUtcIso(endUtc);
    return envelope([], ["no_fixture_earnings_events"]);
  }

  async getOptionSnapshot(symbol: string): Promise<MarketDataResult<OptionalSnapshot>> {
    return envelope(
      {
        available: false,
        reason: "Mock catalog does not include options snapshots",
        as_of_utc: null,
        payload: null,
      },
      [`symbol:${symbol}`, "optional_method_unavailable"],
    );
  }

  async getShortInterest(symbol: string): Promise<MarketDataResult<OptionalSnapshot>> {
    return envelope(
      {
        available: false,
        reason: "Mock catalog does not include short interest",
        as_of_utc: null,
        payload: null,
      },
      [`symbol:${symbol}`, "optional_method_unavailable"],
    );
  }

  async getSnapshots(symbols: string[]): Promise<Array<{
    symbol: string;
    latest_price: number | null;
    latest_time: string | null;
    prev_close: number | null;
    gap_percent: number | null;
    premarket_volume: number | null;
  }>> {
    // Same contract as getBars: only fixture symbols, never invent prices for live tickers.
    const wanted = new Set(symbols);
    const snapshots: Array<{
      symbol: string;
      latest_price: number | null;
      latest_time: string | null;
      prev_close: number | null;
      gap_percent: number | null;
      premarket_volume: number | null;
    }> = [];
    for (const symbol of wanted) {
      const latest = latestBarForSymbol(this.bars, symbol);
      if (latest === undefined) {
        continue;
      }
      snapshots.push({
        symbol,
        latest_price: latest.close,
        latest_time: latest.bar_time_utc,
        prev_close: null,
        gap_percent: null,
        premarket_volume: null,
      });
    }
    return snapshots;
  }

  async getNews(
    symbols: string[],
    _startUtc: string,
    limit: number
  ): Promise<Array<{
    id: string;
    headline: string;
    summary: string;
    author: string;
    url: string;
    published_at: string;
    symbols: string[];
    source: string;
  }>> {
    const fixtureSymbols = new Set(this.assets.map((asset) => asset.symbol));
    const requestedFixtures = symbols.filter((symbol) => fixtureSymbols.has(symbol));
    return requestedFixtures.slice(0, Math.min(requestedFixtures.length, limit)).map((symbol, i) => ({
      id: `mock-news-${i}`,
      headline: `Fixture news for ${symbol}`,
      summary: `Development fixture only. Not live news for ${symbol}.`,
      author: "Fixture Author",
      url: `https://example.com/fixture-news-${symbol}`,
      published_at: toUtcIso(new Date()),
      symbols: [symbol],
      source: "Mock News",
    }));
  }
}
