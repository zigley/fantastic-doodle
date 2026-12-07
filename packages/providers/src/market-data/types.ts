import { z } from "zod";
import {
  marketBarSchema,
  nullableFiniteNumberSchema,
  tickerSchema,
  utcTimestampSchema,
} from "@mrd/schemas";

export const marketDataProviderNameSchema = z.enum(["mock", "alpaca", "databento"]);
export type MarketDataProviderName = z.infer<typeof marketDataProviderNameSchema>;

export const marketAssetSchema = z.object({
  symbol: tickerSchema,
  name: z.string().min(1),
  asset_class: z.enum(["us_equity", "etf", "other"]),
  tradable: z.boolean(),
  status: z.string().min(1),
  /** Listing venue as reported by the provider (e.g. NYSE, NASDAQ, AMEX, ARCA, BATS, OTC). */
  exchange: z.string().min(1).optional(),
});
export type MarketAsset = z.infer<typeof marketAssetSchema>;

export const marketQuoteSchema = z.object({
  symbol: tickerSchema,
  last: nullableFiniteNumberSchema,
  bid: nullableFiniteNumberSchema,
  ask: nullableFiniteNumberSchema,
  quote_time_utc: utcTimestampSchema,
});
export type MarketQuote = z.infer<typeof marketQuoteSchema>;

export const corporateActionSchema = z.object({
  symbol: tickerSchema,
  action_type: z.string().min(1),
  ex_date_utc: utcTimestampSchema.nullable(),
  description: z.string().min(1),
});
export type CorporateAction = z.infer<typeof corporateActionSchema>;

export const earningsEventSchema = z.object({
  symbol: tickerSchema,
  scheduled_at_utc: utcTimestampSchema.nullable(),
  timing: z.enum(["bmo", "amc", "unknown"]),
  source: z.string().min(1),
});
export type EarningsEvent = z.infer<typeof earningsEventSchema>;

export const optionalSnapshotSchema = z.object({
  available: z.boolean(),
  reason: z.string().min(1),
  as_of_utc: utcTimestampSchema.nullable(),
  payload: z.unknown().nullable(),
});
export type OptionalSnapshot = z.infer<typeof optionalSnapshotSchema>;

export const marketDataEnvelopeSchema = z.object({
  provider: marketDataProviderNameSchema,
  is_live: z.boolean(),
  as_of_utc: utcTimestampSchema,
  data_quality_flags: z.array(z.string()),
});
export type MarketDataEnvelope = z.infer<typeof marketDataEnvelopeSchema>;

export type MarketDataResult<T> = MarketDataEnvelope & { items: T };

export type MarketDataProvider = {
  readonly name: MarketDataProviderName;
  getAssets(): Promise<MarketDataResult<MarketAsset[]>>;
  getLatestQuotes(symbols: string[]): Promise<MarketDataResult<MarketQuote[]>>;
  getBars(
    symbols: string[],
    timeframe: string,
    startUtc: string,
    endUtc: string,
    options?: { feed?: "iex" | "sip" },
  ): Promise<MarketDataResult<z.infer<typeof marketBarSchema>[]>>;
  getCorporateActions(
    symbols: string[],
    startUtc: string,
    endUtc: string,
  ): Promise<MarketDataResult<CorporateAction[]>>;
  getEarningsCalendar(
    startUtc: string,
    endUtc: string,
  ): Promise<MarketDataResult<EarningsEvent[]>>;
  getOptionSnapshot(symbol: string): Promise<MarketDataResult<OptionalSnapshot>>;
  getShortInterest(symbol: string): Promise<MarketDataResult<OptionalSnapshot>>;
  getSnapshots(symbols: string[]): Promise<Array<{
    symbol: string;
    latest_price: number | null;
    latest_time: string | null;
    prev_close: number | null;
    gap_percent: number | null;
    premarket_volume: number | null;
  }>>;
  getNews(
    symbols: string[],
    startUtc: string,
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
  }>>;
};
