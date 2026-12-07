import { ProviderCapabilityError, ProviderNotConfiguredError } from "../errors.js";
import type {
  CorporateAction,
  EarningsEvent,
  MarketAsset,
  MarketDataProvider,
  MarketDataResult,
  MarketQuote,
  OptionalSnapshot,
} from "./types.js";
import type { MarketBar } from "@mrd/schemas";

export type AlpacaMarketDataConfig = {
  apiKeyId: string;
  apiSecretKey: string;
  dataBaseUrl: string;
  paperBaseUrl: string;
  feed: string;
};

type AlpacaBarResponse = {
  bars: Record<
    string,
    Array<{
      t: string;
      o: number;
      h: number;
      l: number;
      c: number;
      v: number;
      vw?: number;
      n?: number;
    }>
  >;
  next_page_token?: string | null;
};

type AlpacaQuoteResponse = {
  quotes: Record<
    string,
    {
      t: string;
      ax: string;
      ap: number;
      as: number;
      bx: string;
      bp: number;
      bs: number;
      c: string[];
    }
  >;
};

type AlpacaAssetResponse = {
  id: string;
  class: string;
  exchange: string;
  symbol: string;
  name: string;
  status: string;
  tradable: boolean;
  marginable: boolean;
  shortable: boolean;
  easy_to_borrow: boolean;
  fractionable: boolean;
  min_order_size?: string;
  min_trade_increment?: string;
  price_increment?: string;
};

type AlpacaSnapshotResponse = {
  [symbol: string]: {
    latestTrade?: {
      t: string;
      p: number;
      s: number;
    };
    latestQuote?: {
      t: string;
      ap: number;
      as: number;
      bp: number;
      bs: number;
    };
    minuteBar?: {
      t: string;
      o: number;
      h: number;
      l: number;
      c: number;
      v: number;
    };
    dailyBar?: {
      t: string;
      o: number;
      h: number;
      l: number;
      c: number;
      v: number;
    };
    prevDailyBar?: {
      t: string;
      o: number;
      h: number;
      l: number;
      c: number;
      v: number;
    };
  };
};

export type MarketSnapshot = {
  symbol: string;
  latest_price: number | null;
  latest_time: string | null;
  prev_close: number | null;
  gap_percent: number | null;
  premarket_volume: number | null;
  /**
   * Provenance of the price/gap fields. Omitted by Alpaca (live/IEX snapshot semantics).
   * "delayed_eod" = Massive Basic fallback from daily bars (last close vs prior close) — NOT live premarket.
   */
  data_basis?: "live" | "delayed_eod";
  /** Trading date (YYYY-MM-DD) of latest_price when data_basis is "delayed_eod". */
  as_of_session?: string | null;
  /** Trading date (YYYY-MM-DD) of prev_close when data_basis is "delayed_eod". */
  prior_session?: string | null;
  /** Full-session volume of the as_of_session bar (delayed_eod only; not premarket volume). */
  session_volume?: number | null;
};

type AlpacaNewsResponse = {
  news: Array<{
    id: number;
    headline: string;
    author: string;
    created_at: string;
    updated_at: string;
    summary: string;
    url: string;
    images?: Array<{ size: string; url: string }>;
    symbols: string[];
    source: string;
  }>;
  next_page_token?: string | null;
};

export type NewsArticle = {
  id: string;
  headline: string;
  summary: string;
  author: string;
  url: string;
  published_at: string;
  symbols: string[];
  source: string;
};

function notImplemented(method: string): never {
  throw new ProviderCapabilityError(
    `AlpacaMarketDataProvider.${method} HTTP transport is not implemented yet`,
    "ALPACA_TRANSPORT_NOT_IMPLEMENTED",
  );
}

export class AlpacaMarketDataProvider implements MarketDataProvider {
  readonly name = "alpaca" as const;

  constructor(private readonly config: AlpacaMarketDataConfig) {}

  isConfigured(): boolean {
    return this.config.apiKeyId.length > 0 && this.config.apiSecretKey.length > 0;
  }

  private requireConfigured(method: string): void {
    if (!this.isConfigured()) {
      throw new ProviderNotConfiguredError(
        `AlpacaMarketDataProvider.${method} requires ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY`,
      );
    }
  }

  private getHeaders(): Record<string, string> {
    return {
      "APCA-API-KEY-ID": this.config.apiKeyId,
      "APCA-API-SECRET-KEY": this.config.apiSecretKey,
      Accept: "application/json",
    };
  }

  private async fetchJsonAndRaw<T>(url: string): Promise<{ data: T; raw: string }> {
    const response = await fetch(url, {
      method: "GET",
      headers: this.getHeaders(),
      signal: AbortSignal.timeout(20_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new ProviderCapabilityError(
        `Alpaca API error (${response.status}): ${raw}`,
        "ALPACA_API_ERROR",
      );
    }

    return { data: JSON.parse(raw) as T, raw };
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const { data } = await this.fetchJsonAndRaw<T>(url);
    return data;
  }

  async getAssets(): Promise<MarketDataResult<MarketAsset[]>> {
    this.requireConfigured("getAssets");

    try {
      const url = `${this.config.paperBaseUrl}/v2/assets?status=active&asset_class=us_equity`;
      const assets = await this.fetchJson<AlpacaAssetResponse[]>(url);

      return {
        provider: "alpaca",
        is_live: true,
        as_of_utc: new Date().toISOString(),
        data_quality_flags: [],
        items: assets.map((asset) => ({
          symbol: asset.symbol,
          name: asset.name,
          asset_class: "us_equity" as const,
          tradable: asset.tradable,
          status: asset.status,
          exchange: asset.exchange,
        })),
      };
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch Alpaca assets: ${error instanceof Error ? error.message : String(error)}`,
        "ALPACA_FETCH_ERROR",
      );
    }
  }

  async fetchQuotesForIngest(
    symbols: string[],
  ): Promise<{ result: MarketDataResult<MarketQuote[]>; rawPayload: string }> {
    this.requireConfigured("getLatestQuotes");

    if (symbols.length === 0) {
      const result: MarketDataResult<MarketQuote[]> = {
        provider: "alpaca",
        is_live: true,
        as_of_utc: new Date().toISOString(),
        data_quality_flags: [],
        items: [],
      };
      return { result, rawPayload: JSON.stringify({ quotes: {} }) };
    }

    try {
      const url = `${this.config.dataBaseUrl}/v2/stocks/quotes/latest?symbols=${symbols.join(",")}&feed=${this.config.feed}`;
      const { data, raw } = await this.fetchJsonAndRaw<AlpacaQuoteResponse>(url);
      
      const items = Object.entries(data.quotes ?? {}).map(([symbol, quote]) => ({
        symbol,
        last: null,
        bid: quote.bp,
        ask: quote.ap,
        quote_time_utc: quote.t,
      }));

      const flags: string[] = [];
      if (items.length < symbols.length) {
        flags.push("partial_quotes_response");
      }

      const result: MarketDataResult<MarketQuote[]> = {
        provider: "alpaca",
        is_live: true,
        as_of_utc: new Date().toISOString(),
        data_quality_flags: flags,
        items,
      };
      return { result, rawPayload: raw };
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch Alpaca quotes: ${error instanceof Error ? error.message : String(error)}`,
        "ALPACA_FETCH_ERROR",
      );
    }
  }

  async getLatestQuotes(symbols: string[]): Promise<MarketDataResult<MarketQuote[]>> {
    return (await this.fetchQuotesForIngest(symbols)).result;
  }

  async fetchBarsForIngest(
    symbols: string[],
    timeframe: string,
    startUtc: string,
    endUtc: string,
    options?: { feed?: "iex" | "sip" },
  ): Promise<{ result: MarketDataResult<MarketBar[]>; rawPayload: string }> {
    this.requireConfigured("getBars");

    if (symbols.length === 0) {
      const result: MarketDataResult<MarketBar[]> = {
        provider: "alpaca",
        is_live: true,
        as_of_utc: new Date().toISOString(),
        data_quality_flags: [],
        items: [],
      };
      return { result, rawPayload: JSON.stringify({ bars: {}, pages: [] }) };
    }

    try {
      const rawPages: unknown[] = [];
      const bars: MarketBar[] = [];
      let pageToken: string | null | undefined = undefined;
      let pageCount = 0;
      const maxPages = 100;

      do {
        const urlParams = new URLSearchParams({
          symbols: symbols.join(","),
          timeframe: timeframe,
          start: startUtc,
          end: endUtc,
          adjustment: "all",
          feed: options?.feed ?? this.config.feed,
          limit: "10000",
        });

        if (pageToken) {
          urlParams.set("page_token", pageToken);
        }

        const url = `${this.config.dataBaseUrl}/v2/stocks/bars?${urlParams.toString()}`;
        const response = await this.fetchJson<AlpacaBarResponse>(url);
        rawPages.push(response);

        for (const [symbol, symbolBars] of Object.entries(response.bars ?? {})) {
          for (const bar of symbolBars) {
            bars.push({
              symbol,
              timeframe,
              bar_time_utc: bar.t,
              open: bar.o,
              high: bar.h,
              low: bar.l,
              close: bar.c,
              volume: bar.v,
              vwap: bar.vw ?? null,
              trade_count: bar.n ?? null,
            });
          }
        }

        pageToken = response.next_page_token;
        pageCount += 1;

        if (pageCount >= maxPages) {
          console.warn(
            `[alpaca] Reached max pages (${maxPages}) for getBars request, stopping pagination`,
          );
          break;
        }
      } while (pageToken);

      if (pageCount > 1) {
        console.log(`[alpaca] Fetched ${bars.length} bars across ${pageCount} pages`);
      }

      const flags: string[] = [];
      if (pageCount >= maxPages && pageToken) {
        flags.push("alpaca_bar_pages_truncated");
      }
      if (bars.length === 0 && symbols.length > 0) {
        flags.push("empty_bars_response");
      }

      const result: MarketDataResult<MarketBar[]> = {
        provider: "alpaca",
        is_live: true,
        as_of_utc: new Date().toISOString(),
        data_quality_flags: flags,
        items: bars,
      };
      return {
        result,
        rawPayload: JSON.stringify({ pages: rawPages }),
      };
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch Alpaca bars: ${error instanceof Error ? error.message : String(error)}`,
        "ALPACA_FETCH_ERROR",
      );
    }
  }

  async getBars(
    symbols: string[],
    timeframe: string,
    startUtc: string,
    endUtc: string,
    options?: { feed?: "iex" | "sip" },
  ): Promise<MarketDataResult<MarketBar[]>> {
    return (await this.fetchBarsForIngest(symbols, timeframe, startUtc, endUtc, options)).result;
  }

  async getNews(
    symbols: string[],
    startUtc: string,
    limit: number = 50,
  ): Promise<NewsArticle[]> {
    this.requireConfigured("getNews");
    
    if (symbols.length === 0) return [];
    
    const articles: NewsArticle[] = [];
    let pageToken: string | null | undefined = undefined;
    const maxPages = 20;
    let pageCount = 0;
    
    do {
      const urlParams = new URLSearchParams({
        symbols: symbols.join(","),
        start: startUtc,
        limit: limit.toString(),
        sort: "desc",
      });
      
      if (pageToken) {
        urlParams.set("page_token", pageToken);
      }
      
      const url = `${this.config.dataBaseUrl}/v1beta1/news?${urlParams.toString()}`;
      
      try {
        const response = await this.fetchJson<AlpacaNewsResponse>(url);
        
        for (const item of response.news) {
          articles.push({
            id: item.id.toString(),
            headline: item.headline,
            summary: item.summary,
            author: item.author,
            url: item.url,
            published_at: item.created_at,
            symbols: item.symbols,
            source: item.source,
          });
        }
        
        pageToken = response.next_page_token;
        pageCount++;
        
        if (pageCount >= maxPages) {
          console.warn(`[alpaca] Reached max pages (${maxPages}) for getNews, stopping`);
          break;
        }
      } catch (error) {
        // Rethrow auth and HTTP errors - they should fail visibly, not silently
        if (error instanceof ProviderCapabilityError) {
          // Extract status code from message like "Alpaca API error (401): ..."
          const statusMatch = error.message.match(/\((\d+)\)/);
          if (statusMatch) {
            const status = parseInt(statusMatch[1]!, 10);
            if (status >= 400) {
              throw error;
            }
          }
        }
        // For other errors, log and stop pagination but return what we have
        console.error(`[alpaca] Failed to fetch news page ${pageCount + 1}:`, error);
        break;
      }
    } while (pageToken);
    
    if (pageCount > 1) {
      console.log(`[alpaca] Fetched ${articles.length} news articles across ${pageCount} pages`);
    }
    
    return articles;
  }

  async getSnapshots(symbols: string[]): Promise<MarketSnapshot[]> {
    this.requireConfigured("getSnapshots");
    
    if (symbols.length === 0) return [];
    
    const snapshots: MarketSnapshot[] = [];
    const batchSize = 100; // Alpaca limit per request
    
    // Batch requests
    for (let i = 0; i < symbols.length; i += batchSize) {
      const batch = symbols.slice(i, i + batchSize);
      const url = `${this.config.dataBaseUrl}/v2/stocks/snapshots?symbols=${batch.join(",")}&feed=${this.config.feed}`;
      
      try {
        const response = await this.fetchJson<AlpacaSnapshotResponse>(url);
        
        for (const [symbol, data] of Object.entries(response)) {
          const latestPrice = data.latestTrade?.p ?? data.minuteBar?.c ?? null;
          const latestTime = data.latestTrade?.t ?? data.minuteBar?.t ?? null;
          
          // Gap % base: use dailyBar.c when it's before today (ET), otherwise prevDailyBar.c
          // This ensures the base is the most recent completed session's close
          const etFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
          const todayEtDateString = etFormatter.format(new Date());
          
          const dailyBarDate = data.dailyBar?.t ? etFormatter.format(new Date(data.dailyBar.t)) : null;
          const isDailyBarFromBeforeToday = dailyBarDate && dailyBarDate < todayEtDateString;
          
          const prevClose = isDailyBarFromBeforeToday
            ? (data.dailyBar?.c ?? data.prevDailyBar?.c ?? null)
            : (data.prevDailyBar?.c ?? null);
          
          const gapPercent = 
            latestPrice !== null && prevClose !== null && prevClose > 0
              ? ((latestPrice - prevClose) / prevClose) * 100
              : null;
          
          // Latest minute bar volume (not true premarket volume which would require summing since 4AM ET)
          const minuteVolume = data.minuteBar?.v ?? null;
          
          snapshots.push({
            symbol,
            latest_price: latestPrice,
            latest_time: latestTime,
            prev_close: prevClose,
            gap_percent: gapPercent,
            premarket_volume: minuteVolume,
          });
        }
      } catch (error) {
        // Rethrow auth errors - credentials invalid
        if (error instanceof ProviderCapabilityError) {
          const statusMatch = error.message.match(/\((\d+)\)/);
          if (statusMatch) {
            const status = parseInt(statusMatch[1]!, 10);
            if (status === 401 || status === 403) {
              throw error;
            }
          }
        }
        console.error(`[alpaca] Failed to fetch snapshots for batch starting at ${batch[0]}:`, error);
        // Add null snapshots for this batch to maintain symbol order awareness
        for (const symbol of batch) {
          snapshots.push({
            symbol,
            latest_price: null,
            latest_time: null,
            prev_close: null,
            gap_percent: null,
            premarket_volume: null,
          });
        }
      }
    }
    
    return snapshots;
  }

  async getCorporateActions(
    _symbols: string[],
    _startUtc: string,
    _endUtc: string,
  ): Promise<MarketDataResult<CorporateAction[]>> {
    this.requireConfigured("getCorporateActions");
    return notImplemented("getCorporateActions");
  }

  async getEarningsCalendar(
    _startUtc: string,
    _endUtc: string,
  ): Promise<MarketDataResult<EarningsEvent[]>> {
    this.requireConfigured("getEarningsCalendar");
    return notImplemented("getEarningsCalendar");
  }

  async getOptionSnapshot(
    _symbol: string,
  ): Promise<MarketDataResult<OptionalSnapshot>> {
    this.requireConfigured("getOptionSnapshot");
    return notImplemented("getOptionSnapshot");
  }

  async getShortInterest(_symbol: string): Promise<MarketDataResult<OptionalSnapshot>> {
    this.requireConfigured("getShortInterest");
    return notImplemented("getShortInterest");
  }
}
