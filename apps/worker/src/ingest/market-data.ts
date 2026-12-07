import {
  AlpacaMarketDataProvider,
  MockMarketDataProvider,
  ProviderNotConfiguredError,
  type MarketDataProvider,
  type MarketDataResult,
  type MarketQuote,
} from "@mrd/providers";
import type { MarketBar } from "@mrd/schemas";
import {
  insertSourceRawPayload,
  upsertMarketBars,
  upsertMarketQuote,
} from "@mrd/db";
import { envString, getAppConfig, parseUtcIso } from "@mrd/shared";
import type { IngestMarketDataJob } from "../queues/payloads.js";
import { jobDateToUtcRange } from "./dates.js";
import { sha256Hex } from "./hash.js";
import { quoteToSpread } from "./quotes.js";

const DEFAULT_TIMEFRAME = "1Day";

export type MarketIngestResult = {
  provider: string;
  isLive: boolean;
  barsPersisted: number;
  quotesPersisted: number;
  skippedTrades: boolean;
};

function requireAlpacaKeys(): { apiKeyId: string; apiSecretKey: string } {
  const apiKeyId = envString("ALPACA_API_KEY_ID", "");
  const apiSecretKey = envString("ALPACA_API_SECRET_KEY", "");
  if (!apiKeyId || !apiSecretKey) {
    throw new ProviderNotConfiguredError(
      "Alpaca API keys not configured. Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY to ingest market data.",
    );
  }
  return { apiKeyId, apiSecretKey };
}

function createIngestProvider(enableDevFixtures: boolean): MarketDataProvider {
  if (enableDevFixtures) {
    return new MockMarketDataProvider();
  }
  const { apiKeyId, apiSecretKey } = requireAlpacaKeys();
  return new AlpacaMarketDataProvider({
    apiKeyId,
    apiSecretKey,
    dataBaseUrl: envString("ALPACA_DATA_BASE_URL", "https://data.alpaca.markets"),
    paperBaseUrl: envString(
      "ALPACA_PAPER_BASE_URL",
      "https://paper-api.alpaca.markets",
    ),
    feed: envString("ALPACA_DATA_FEED", "iex"),
  });
}

async function persistRaw(params: {
  provider: string;
  payload: string;
  fetchedAtUtc: Date;
}): Promise<void> {
  await insertSourceRawPayload({
    sourceDocumentId: null,
    provider: params.provider,
    contentType: "application/json",
    payload: params.payload,
    contentSha256: sha256Hex(params.payload),
    fetchedAtUtc: params.fetchedAtUtc,
  });
}

async function fetchBars(
  provider: MarketDataProvider,
  tickers: string[],
  startUtc: string,
  endUtc: string,
): Promise<{ result: MarketDataResult<MarketBar[]>; rawPayload: string }> {
  if (provider instanceof AlpacaMarketDataProvider) {
    return provider.fetchBarsForIngest(tickers, DEFAULT_TIMEFRAME, startUtc, endUtc);
  }
  const result = await provider.getBars(tickers, DEFAULT_TIMEFRAME, startUtc, endUtc);
  return { result, rawPayload: JSON.stringify(result) };
}

async function fetchQuotes(
  provider: MarketDataProvider,
  tickers: string[],
): Promise<{ result: MarketDataResult<MarketQuote[]>; rawPayload: string }> {
  if (provider instanceof AlpacaMarketDataProvider) {
    return provider.fetchQuotesForIngest(tickers);
  }
  const result = await provider.getLatestQuotes(tickers);
  return { result, rawPayload: JSON.stringify(result) };
}

export async function ingestMarketData(
  data: IngestMarketDataJob,
): Promise<MarketIngestResult> {
  const config = getAppConfig();
  const enableDevFixtures = config.enableDevFixtures;
  if (!enableDevFixtures) {
    requireAlpacaKeys();
  }

  const provider = createIngestProvider(enableDevFixtures);
  const { startUtc, endUtc } = jobDateToUtcRange(data.startDate, data.endDate);
  const fetchedAtUtc = new Date();
  const types = new Set(data.dataTypes);
  let barsPersisted = 0;
  let quotesPersisted = 0;
  const skippedTrades = types.has("trades");

  if (skippedTrades) {
    console.log(
      "[ingest-market-data] trades requested but market_trades is not in schema; skipping without fabricating prints",
    );
  }

  if (types.has("bars")) {
    const { result, rawPayload } = await fetchBars(
      provider,
      data.tickers,
      startUtc,
      endUtc,
    );
    await persistRaw({
      provider: result.provider,
      payload: rawPayload,
      fetchedAtUtc,
    });
    barsPersisted = await upsertMarketBars(
      result.items.map((bar) => ({
        symbol: bar.symbol,
        timeframe: bar.timeframe,
        barTimeUtc: parseUtcIso(bar.bar_time_utc),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        vwap: bar.vwap,
        tradeCount: bar.trade_count,
      })),
    );
  }

  if (types.has("quotes")) {
    const { result, rawPayload } = await fetchQuotes(provider, data.tickers);
    await persistRaw({
      provider: result.provider,
      payload: rawPayload,
      fetchedAtUtc,
    });
    for (const quote of result.items) {
      await upsertMarketQuote({
        symbol: quote.symbol,
        last: quote.last,
        bid: quote.bid,
        ask: quote.ask,
        bidAskSpreadPct: quoteToSpread(quote),
        quoteTimeUtc: parseUtcIso(quote.quote_time_utc),
      });
      quotesPersisted += 1;
    }
  }

  return {
    provider: provider.name,
    isLive: !enableDevFixtures && provider.name === "alpaca",
    barsPersisted,
    quotesPersisted,
    skippedTrades,
  };
}
