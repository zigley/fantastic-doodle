import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { getDb } from "./client.js";
import { candidateReports, watchlistCatalystAlerts } from "./schema.js";

export type WatchlistCatalystAlertRow = typeof watchlistCatalystAlerts.$inferSelect;

export type SectorScoutReportForCatalyst = {
  id: string;
  researchRunId: string;
  ticker: string;
  createdAtUtc: Date;
  outputJson: Record<string, unknown>;
};

export type WatchlistCatalystAlertInsert = {
  symbol: string;
  researchRunId: string | null;
  candidateReportId: string | null;
  reason: string;
  setupType: string | null;
  catalystSummary: string | null;
  catalystFingerprint: string;
  sessionDateEt: string;
  priorSessionDateEt: string | null;
  severity: string;
  message: string;
};

/** Newest dashboard alerts first. Optional symbol filter is an exact ticker. */
export async function listWatchlistCatalystAlerts(params: {
  limit: number;
  symbol?: string;
}): Promise<WatchlistCatalystAlertRow[]> {
  const db = getDb();
  if (params.symbol) {
    return db
      .select()
      .from(watchlistCatalystAlerts)
      .where(eq(watchlistCatalystAlerts.symbol, params.symbol))
      .orderBy(desc(watchlistCatalystAlerts.createdAtUtc))
      .limit(params.limit);
  }
  return db
    .select()
    .from(watchlistCatalystAlerts)
    .orderBy(desc(watchlistCatalystAlerts.createdAtUtc))
    .limit(params.limit);
}

/** Fingerprints already stored for these symbols, used to skip repeats. */
export async function listWatchlistCatalystFingerprints(
  symbols: string[],
): Promise<Array<{ symbol: string; catalystFingerprint: string }>> {
  if (symbols.length === 0) {
    return [];
  }
  return getDb()
    .select({
      symbol: watchlistCatalystAlerts.symbol,
      catalystFingerprint: watchlistCatalystAlerts.catalystFingerprint,
    })
    .from(watchlistCatalystAlerts)
    .where(inArray(watchlistCatalystAlerts.symbol, symbols));
}

/**
 * Sector-scout reports for the given tickers created on or after `createdAfterUtc`.
 * Oldest first so detection can tell a first appearance from a later one.
 */
export async function listSectorScoutReportsForTickers(
  tickers: string[],
  createdAfterUtc: Date,
): Promise<SectorScoutReportForCatalyst[]> {
  if (tickers.length === 0) {
    return [];
  }
  const rows = await getDb()
    .select({
      id: candidateReports.id,
      researchRunId: candidateReports.researchRunId,
      ticker: candidateReports.ticker,
      createdAtUtc: candidateReports.createdAtUtc,
      outputJson: candidateReports.outputJson,
    })
    .from(candidateReports)
    .where(
      and(
        inArray(candidateReports.ticker, tickers),
        eq(candidateReports.agentName, "sector_scout"),
        gte(candidateReports.createdAtUtc, createdAfterUtc),
      ),
    )
    .orderBy(asc(candidateReports.createdAtUtc));
  return rows.map((row) => ({
    ...row,
    outputJson: row.outputJson ?? {},
  }));
}

/**
 * Insert dashboard alerts. A symbol plus fingerprint that already exists is skipped.
 * Returns how many new rows were stored.
 */
export async function insertWatchlistCatalystAlerts(
  rows: WatchlistCatalystAlertInsert[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }
  const inserted = await getDb()
    .insert(watchlistCatalystAlerts)
    .values(
      rows.map((row) => ({
        symbol: row.symbol,
        researchRunId: row.researchRunId,
        candidateReportId: row.candidateReportId,
        reason: row.reason,
        setupType: row.setupType,
        catalystSummary: row.catalystSummary,
        catalystFingerprint: row.catalystFingerprint,
        sessionDateEt: row.sessionDateEt,
        priorSessionDateEt: row.priorSessionDateEt,
        severity: row.severity,
        message: row.message,
      })),
    )
    .onConflictDoNothing({
      target: [watchlistCatalystAlerts.symbol, watchlistCatalystAlerts.catalystFingerprint],
    })
    .returning({ id: watchlistCatalystAlerts.id });
  return inserted.length;
}
