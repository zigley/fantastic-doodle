/**
 * Stored rows for the morning digest. Filters are also re-checked by the
 * assembler so a fixture or a midday scan cannot become a pick.
 */

import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { getDb } from "./client.js";
import { candidateReports, newsEvents, researchRuns } from "./schema.js";

export type DigestCandidateRow = {
  researchRunId: string;
  ticker: string;
  sector: string | null;
  runSector: string | null;
  agentName: string;
  modelProvider: string;
  confidenceScore: number | null;
  outputJson: unknown;
  createdAtUtc: Date;
  sessionWindow: string | null;
  startedAtUtc: Date;
};

export type DigestBarRow = {
  symbol: string;
  barTimeUtc: Date;
  close: number;
  volume: number | null;
};

export type DigestNewsRow = {
  ticker: string | null;
  headline: string;
  url: string;
  publishedAtUtc: Date;
};

function requiredDate(value: unknown, label: string): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  throw new Error(`Morning digest ${label} is not a timestamp`);
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Morning digest ${label} is missing`);
  }
  return value;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function rowList(result: unknown, label: string): Record<string, unknown>[] {
  if (!Array.isArray(result)) {
    throw new Error(`${label} expected a row list`);
  }
  return result.map((row) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      throw new Error(`${label} expected object rows`);
    }
    return row as Record<string, unknown>;
  });
}

export async function listOvernightScoutCandidates(params: {
  priorSessionDateEt: string;
  sessionDateEt: string;
}): Promise<DigestCandidateRow[]> {
  const rows = await getDb()
    .select({
      researchRunId: candidateReports.researchRunId,
      ticker: candidateReports.ticker,
      sector: candidateReports.sector,
      runSector: researchRuns.sector,
      agentName: candidateReports.agentName,
      modelProvider: candidateReports.modelProvider,
      confidenceScore: candidateReports.confidenceScore,
      outputJson: candidateReports.outputJson,
      createdAtUtc: candidateReports.createdAtUtc,
      sessionWindow: researchRuns.sessionWindow,
      startedAtUtc: researchRuns.startedAtUtc,
    })
    .from(candidateReports)
    .innerJoin(researchRuns, eq(candidateReports.researchRunId, researchRuns.id))
    .where(
      and(
        eq(candidateReports.agentName, "sector_scout"),
        ne(candidateReports.modelProvider, "fixture"),
        sql`upper(${candidateReports.ticker}) not in ('FIX1', 'FIX2')`,
        or(
          isNull(researchRuns.sessionWindow),
          inArray(researchRuns.sessionWindow, ["after_close", "premarket", "overnight"]),
        ),
        sql`(${researchRuns.startedAtUtc} AT TIME ZONE 'America/New_York')::date >= ${params.priorSessionDateEt}::date`,
        sql`(${researchRuns.startedAtUtc} AT TIME ZONE 'America/New_York')::date <= ${params.sessionDateEt}::date`,
      ),
    );

  return rows.map((row) => ({
    researchRunId: row.researchRunId,
    ticker: row.ticker,
    sector: row.sector,
    runSector: row.runSector,
    agentName: row.agentName,
    modelProvider: row.modelProvider,
    confidenceScore: row.confidenceScore,
    outputJson: row.outputJson,
    createdAtUtc: requiredDate(row.createdAtUtc, "candidate created_at_utc"),
    sessionWindow: row.sessionWindow,
    startedAtUtc: requiredDate(row.startedAtUtc, "research run started_at_utc"),
  }));
}

export async function listDigestDailyBars(sinceUtc: Date): Promise<DigestBarRow[]> {
  const result: unknown = await getDb().execute(sql`
    WITH ranked AS (
      SELECT
        symbol,
        bar_time_utc,
        close,
        volume,
        row_number() OVER (PARTITION BY symbol ORDER BY bar_time_utc DESC) AS rn
      FROM market_bars
      WHERE timeframe = '1Day'
        AND bar_time_utc >= ${sinceUtc.toISOString()}::timestamptz
        AND upper(symbol) NOT IN ('FIX1', 'FIX2')
    )
    SELECT symbol, bar_time_utc, close, volume
    FROM ranked
    WHERE rn <= 2
  `);

  const bars: DigestBarRow[] = [];
  for (const row of rowList(result, "listDigestDailyBars")) {
    const close = finiteNumber(row.close);
    if (close === null) {
      throw new Error("Morning digest bar close is not a number");
    }
    const volume = finiteNumber(row.volume);
    bars.push({
      symbol: requiredText(row.symbol, "bar symbol"),
      barTimeUtc: requiredDate(row.bar_time_utc, "bar_time_utc"),
      close,
      volume,
    });
  }
  return bars;
}

export async function listDigestNews(
  tickers: readonly string[],
  priorSessionDateEt: string,
): Promise<DigestNewsRow[]> {
  const symbols = [
    ...new Set(
      tickers.flatMap((ticker) => {
        const upper = ticker.trim().toUpperCase();
        if (!upper) {
          return [];
        }
        const lower = upper.toLowerCase();
        return upper === lower ? [upper] : [upper, lower];
      }),
    ),
  ];
  if (symbols.length === 0) {
    return [];
  }

  const rows = await getDb()
    .select({
      ticker: newsEvents.ticker,
      headline: newsEvents.headline,
      url: newsEvents.url,
      publishedAtUtc: newsEvents.publishedAtUtc,
    })
    .from(newsEvents)
    .where(
      and(
        inArray(newsEvents.ticker, symbols),
        sql`(${newsEvents.publishedAtUtc} AT TIME ZONE 'America/New_York')::date >= ${priorSessionDateEt}::date`,
      ),
    )
    .orderBy(desc(newsEvents.publishedAtUtc))
    .limit(100);

  return rows.map((row) => ({
    ticker: row.ticker,
    headline: row.headline,
    url: row.url,
    publishedAtUtc: requiredDate(row.publishedAtUtc, "news published_at_utc"),
  }));
}
