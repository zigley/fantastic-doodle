import { z } from "zod";
import {
  nullableFiniteNumberSchema,
  tickerSchema,
  utcTimestampSchema,
} from "./common.js";
import { sourceTypeSchema } from "./enums.js";

export const sourceDocumentSchema = z.object({
  id: z.string().uuid().nullable(),
  source_type: sourceTypeSchema,
  issuer_ticker: tickerSchema.nullable(),
  title: z.string().min(1),
  url: z.string().min(1),
  published_or_filed_utc: utcTimestampSchema.nullable(),
  ingested_utc: utcTimestampSchema,
  content_sha256: z.string().length(64),
  reliability_score_0_100: z.number().int().min(0).max(100).nullable(),
});
export type SourceDocument = z.infer<typeof sourceDocumentSchema>;

export const secFilingSchema = z.object({
  cik: z.string().min(1),
  ticker: tickerSchema.nullable(),
  accession_number: z.string().min(1),
  form_type: z.string().min(1),
  filed_at_utc: utcTimestampSchema,
  document_url: z.string().min(1),
  source_document_id: z.string().uuid().nullable(),
});
export type SecFiling = z.infer<typeof secFilingSchema>;

export const newsEventSchema = z.object({
  ticker: tickerSchema.nullable(),
  headline: z.string().min(1),
  url: z.string().min(1),
  published_at_utc: utcTimestampSchema,
  ingested_utc: utcTimestampSchema,
  content_sha256: z.string().length(64),
  summary: z.string().nullable(),
});
export type NewsEvent = z.infer<typeof newsEventSchema>;

export const marketBarSchema = z.object({
  symbol: tickerSchema,
  timeframe: z.string().min(1),
  bar_time_utc: utcTimestampSchema,
  open: z.number().finite(),
  high: z.number().finite(),
  low: z.number().finite(),
  close: z.number().finite(),
  volume: z.number().finite().nonnegative(),
  vwap: nullableFiniteNumberSchema,
  trade_count: z.number().int().nonnegative().nullable(),
});
export type MarketBar = z.infer<typeof marketBarSchema>;
