import { z } from "zod";
import { nullableFiniteNumberSchema, tickerSchema, utcTimestampSchema } from "./common.js";
import { marketBarSchema } from "./documents.js";

/**
 * Deterministic indicators computed in market-engine from supplied bars.
 * Missing values are null, never substituted with 0.
 */
export const computedIndicatorsSchema = z.object({
  symbol: tickerSchema,
  timeframe: z.string().min(1),
  as_of_utc: utcTimestampSchema,
  vwap: nullableFiniteNumberSchema,
  atr_14: nullableFiniteNumberSchema,
  relative_volume: nullableFiniteNumberSchema,
  avg_dollar_volume_20d: nullableFiniteNumberSchema,
  last_close: nullableFiniteNumberSchema,
  day_change_pct: nullableFiniteNumberSchema,
  prior_day_high: nullableFiniteNumberSchema,
  prior_day_low: nullableFiniteNumberSchema,
  bar_count: z.number().int().nonnegative(),
  missing: z.array(z.string()),
  data_quality_flags: z.array(z.string()),
});
export type ComputedIndicators = z.infer<typeof computedIndicatorsSchema>;

export const computeIndicatorsRequestSchema = z.object({
  symbol: tickerSchema,
  timeframe: z.string().min(1),
  as_of_utc: utcTimestampSchema,
  atr_period: z.number().int().positive().default(14),
  relative_volume_lookback: z.number().int().positive().default(20),
  bars: z.array(marketBarSchema),
});
export type ComputeIndicatorsRequest = z.infer<typeof computeIndicatorsRequestSchema>;

export function emptyComputedIndicators(params: {
  symbol: string;
  timeframe: string;
  as_of_utc: string;
  flags?: string[];
}): ComputedIndicators {
  return computedIndicatorsSchema.parse({
    symbol: params.symbol,
    timeframe: params.timeframe,
    as_of_utc: params.as_of_utc,
    vwap: null,
    atr_14: null,
    relative_volume: null,
    avg_dollar_volume_20d: null,
    last_close: null,
    day_change_pct: null,
    prior_day_high: null,
    prior_day_low: null,
    bar_count: 0,
    missing: [
      "vwap",
      "atr_14",
      "relative_volume",
      "avg_dollar_volume_20d",
      "last_close",
      "day_change_pct",
      "prior_day_high",
      "prior_day_low",
    ],
    data_quality_flags: params.flags ?? ["missing_bars"],
  });
}
