import { and, asc, desc, eq, gte, inArray, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { MOCK_MARKET_DATA_TICKERS, dailyBarWindowStartUtc } from "@mrd/shared";
import { pickDisplayResearchRun } from "./display-run.js";
import { getDb } from "./client.js";
import {
  chronologicalDailyBarsForPickWindow,
  chronologicalFromNewestFirst,
} from "./market-bar-window.js";
import {
  agentLlmCalls,
  alerts,
  candidateReports,
  marketBars,
  marketQuotes,
  newsEvents,
  pickGradings,
  postTradeEvaluations,
  researchRuns,
  secFilings,
  sourceDocuments,
  sourceRawPayloads,
  tradePlans,
  universeMembers,
} from "./schema.js";
import { uniqueTradePlansByTicker, type TradePlanInsert } from "./trade-plan-unique.js";

export async function listResearchRuns(limit: number) {
  return getDb()
    .select()
    .from(researchRuns)
    .orderBy(desc(researchRuns.startedAtUtc))
    .limit(limit);
}

export async function getLatestResearchRun() {
  const rows = await listResearchRuns(1);
  return rows[0] ?? null;
}

const DISPLAY_RUN_SCAN_LIMIT = 20;

/**
 * Newest recent run that has at least one non-fixture candidate.
 * Falls back to the newest run when every scanned run is fixture-only.
 */
export async function getLatestDisplayResearchRun() {
  const recent = await listResearchRuns(DISPLAY_RUN_SCAN_LIMIT);
  if (recent.length === 0) {
    return null;
  }
  const ids = recent.map((run) => run.id);
  const rows = await getDb()
    .selectDistinct({ researchRunId: candidateReports.researchRunId })
    .from(candidateReports)
    .where(
      and(
        inArray(candidateReports.researchRunId, ids),
        ne(candidateReports.modelProvider, "fixture"),
        notInArray(candidateReports.ticker, [...MOCK_MARKET_DATA_TICKERS]),
      ),
    );
  const realIds = new Set(rows.map((row) => row.researchRunId));
  return pickDisplayResearchRun(recent, realIds);
}

export async function getResearchRunById(id: string) {
  const rows = await getDb()
    .select()
    .from(researchRuns)
    .where(eq(researchRuns.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function insertResearchRun(params: {
  sector?: string;
  sessionWindow?: string;
}) {
  const now = new Date();
  const rows = await getDb()
    .insert(researchRuns)
    .values({
      asOfUtc: now,
      sessionWindow: params.sessionWindow || null,
      status: "queued",
      sector: params.sector || "Information Technology",
      startedAtUtc: now,
      finishedAtUtc: null,
      failureSummary: null,
    })
    .returning();
  const created = rows[0];
  if (!created) {
    throw new Error("insertResearchRun returned no row");
  }
  return created;
}

export async function listSourceDocuments(limit: number) {
  return getDb()
    .select()
    .from(sourceDocuments)
    .orderBy(desc(sourceDocuments.ingestedAtUtc))
    .limit(limit);
}

export async function insertSourceRawPayload(params: {
  sourceDocumentId?: string | null;
  provider: string;
  contentType: string;
  payload: string;
  contentSha256: string;
  fetchedAtUtc: Date;
}) {
  const rows = await getDb()
    .insert(sourceRawPayloads)
    .values({
      sourceDocumentId: params.sourceDocumentId ?? null,
      provider: params.provider,
      contentType: params.contentType,
      payload: params.payload,
      contentSha256: params.contentSha256,
      fetchedAtUtc: params.fetchedAtUtc,
    })
    .returning();
  return rows[0];
}

export async function insertSourceDocument(params: {
  sourceType: string;
  issuerTicker?: string | null;
  title: string;
  url: string;
  publishedOrFiledAtUtc?: Date | null;
  ingestedAtUtc: Date;
  contentSha256: string;
  reliabilityScore?: number | null;
}) {
  const inserted = await getDb()
    .insert(sourceDocuments)
    .values({
      sourceType: params.sourceType,
      issuerTicker: params.issuerTicker ?? null,
      title: params.title,
      url: params.url,
      publishedOrFiledAtUtc: params.publishedOrFiledAtUtc ?? null,
      ingestedAtUtc: params.ingestedAtUtc,
      contentSha256: params.contentSha256,
      reliabilityScore: params.reliabilityScore ?? null,
    })
    .onConflictDoNothing({
      target: [sourceDocuments.url, sourceDocuments.contentSha256],
    })
    .returning();
  if (inserted[0]) {
    return inserted[0];
  }
  return getSourceDocumentByUrlAndHash(params.url, params.contentSha256);
}

export async function getSourceDocumentByUrlAndHash(url: string, contentSha256: string) {
  const rows = await getDb()
    .select()
    .from(sourceDocuments)
    .where(and(eq(sourceDocuments.url, url), eq(sourceDocuments.contentSha256, contentSha256)))
    .limit(1);
  return rows[0] ?? null;
}

export async function listMarketBars(params: {
  symbol: string;
  timeframe: string;
  startUtc?: Date;
  endUtc?: Date;
  limit?: number;
}) {
  const conditions = [
    eq(marketBars.symbol, params.symbol),
    eq(marketBars.timeframe, params.timeframe),
  ];
  if (params.startUtc) {
    conditions.push(gte(marketBars.barTimeUtc, params.startUtc));
  }
  if (params.endUtc) {
    conditions.push(lte(marketBars.barTimeUtc, params.endUtc));
  }
  // Newest `limit` bars, returned chronological so the last row is the current
  // session. ASC + LIMIT kept the oldest rows once a symbol had more history
  // than the limit (technical analysis asks for 80 bars over 180 days).
  const rows = await getDb()
    .select()
    .from(marketBars)
    .where(and(...conditions))
    .orderBy(desc(marketBars.barTimeUtc))
    .limit(params.limit ?? 500);
  return chronologicalFromNewestFirst(rows);
}

export async function upsertMarketQuote(params: {
  symbol: string;
  last?: number | null;
  bid?: number | null;
  ask?: number | null;
  bidAskSpreadPct?: number | null;
  quoteTimeUtc: Date;
}) {
  const ingestedAtUtc = new Date();
  const rows = await getDb()
    .insert(marketQuotes)
    .values({
      symbol: params.symbol,
      last: params.last ?? null,
      bid: params.bid ?? null,
      ask: params.ask ?? null,
      bidAskSpreadPct: params.bidAskSpreadPct ?? null,
      quoteTimeUtc: params.quoteTimeUtc,
      ingestedAtUtc,
    })
    .onConflictDoUpdate({
      target: marketQuotes.symbol,
      set: {
        last: params.last ?? null,
        bid: params.bid ?? null,
        ask: params.ask ?? null,
        bidAskSpreadPct: params.bidAskSpreadPct ?? null,
        quoteTimeUtc: params.quoteTimeUtc,
        ingestedAtUtc,
      },
    })
    .returning();
  return rows[0];
}

export async function getMarketQuoteBySymbol(symbol: string) {
  const rows = await getDb()
    .select()
    .from(marketQuotes)
    .where(eq(marketQuotes.symbol, symbol))
    .limit(1);
  return rows[0] ?? null;
}

export async function upsertSecFiling(params: {
  cik: string;
  ticker?: string | null;
  accessionNumber: string;
  formType: string;
  filedAtUtc: Date;
  documentUrl: string;
  sourceDocumentId?: string | null;
}) {
  const inserted = await getDb()
    .insert(secFilings)
    .values({
      cik: params.cik,
      ticker: params.ticker ?? null,
      accessionNumber: params.accessionNumber,
      formType: params.formType,
      filedAtUtc: params.filedAtUtc,
      documentUrl: params.documentUrl,
      sourceDocumentId: params.sourceDocumentId ?? null,
    })
    .onConflictDoNothing({
      target: secFilings.accessionNumber,
    })
    .returning();
  if (inserted[0]) {
    return inserted[0];
  }
  const existing = await getDb()
    .select()
    .from(secFilings)
    .where(eq(secFilings.accessionNumber, params.accessionNumber))
    .limit(1);
  return existing[0] ?? null;
}

export async function listCandidateReports(runId: string) {
  return getDb()
    .select()
    .from(candidateReports)
    .where(eq(candidateReports.researchRunId, runId))
    .orderBy(desc(candidateReports.createdAtUtc));
}

export async function listTradePlans(runId: string) {
  return getDb()
    .select()
    .from(tradePlans)
    .where(eq(tradePlans.researchRunId, runId))
    .orderBy(desc(tradePlans.createdAtUtc));
}

const SECTOR_ALIASES: Record<string, string[]> = {
  Technology: ["Technology", "Information Technology"],
  "Information Technology": ["Information Technology", "Technology"],
};

export async function getUniverseMembersByRunAndSector(
  _db: ReturnType<typeof getDb>,
  runId: string,
  sector: string,
  eligibleOnly: boolean,
) {
  const sectors = SECTOR_ALIASES[sector] ?? [sector];
  const conditions = [
    eq(universeMembers.researchRunId, runId),
    inArray(universeMembers.sector, sectors),
  ];

  if (eligibleOnly) {
    conditions.push(eq(universeMembers.eligible, true));
  }

  return getDb()
    .select({
      ticker: universeMembers.ticker,
      security_name: universeMembers.securityName,
      eligible: universeMembers.eligible,
      exclusion_reason: universeMembers.exclusionReason,
      avg_dollar_volume_20d: universeMembers.avgDollarVolume20d,
      last_price: universeMembers.lastPrice,
    })
    .from(universeMembers)
    .where(and(...conditions));
}

/**
 * Every universe member stored for a research run (eligible and excluded),
 * ordered by ticker. Read-only; used by the Today "Stocks researched" list.
 * Returns [] when the run has no stored universe rows.
 */
export async function listUniverseMembersForRun(runId: string) {
  return getDb()
    .select({
      ticker: universeMembers.ticker,
      securityName: universeMembers.securityName,
      sector: universeMembers.sector,
      eligible: universeMembers.eligible,
      exclusionReason: universeMembers.exclusionReason,
    })
    .from(universeMembers)
    .where(eq(universeMembers.researchRunId, runId))
    .orderBy(asc(universeMembers.ticker));
}

/**
 * candidate_reports.evidence_score and confidence_score are INTEGER columns.
 * A fractional score (setup weights multiply into values like 60.515) makes
 * Postgres reject the insert. Non-finite values are stored as null.
 */
function toStoredIntegerScore(score: number | null): number | null {
  if (score === null || !Number.isFinite(score)) {
    return null;
  }
  return Math.round(Math.max(0, Math.min(100, score)));
}

export async function insertCandidateReport(params: {
  researchRunId: string;
  ticker: string;
  sector: string | null;
  agentName: string;
  promptVersion: string;
  modelProvider: string;
  modelName: string;
  inputHash: string;
  outputJson: Record<string, unknown>;
  evidenceScore: number | null;
  confidenceScore: number | null;
}) {
  const rows = await getDb()
    .insert(candidateReports)
    .values({
      researchRunId: params.researchRunId,
      ticker: params.ticker,
      sector: params.sector,
      agentName: params.agentName,
      promptVersion: params.promptVersion,
      modelProvider: params.modelProvider,
      modelName: params.modelName,
      inputHash: params.inputHash,
      outputJson: params.outputJson,
      evidenceScore: toStoredIntegerScore(params.evidenceScore),
      confidenceScore: toStoredIntegerScore(params.confidenceScore),
    })
    .onConflictDoNothing({
      target: [
        candidateReports.researchRunId,
        candidateReports.ticker,
        candidateReports.agentName,
      ],
    })
    .returning();
  return rows[0] ?? null;
}

export async function getCandidateReportById(
  _db: ReturnType<typeof getDb>,
  id: string,
) {
  const rows = await getDb()
    .select()
    .from(candidateReports)
    .where(eq(candidateReports.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateCandidateReport(
  _db: ReturnType<typeof getDb>,
  id: string,
  updates: {
    outputJson?: Record<string, unknown>;
    evidenceScore?: number | null;
    confidenceScore?: number | null;
  },
) {
  // Merge output_json in SQL (jsonb ||) so concurrent agent writes cannot
  // clobber sibling keys. A JS spread of a stale snapshot followed by a
  // full-column replace drops other agents' analyses.
  const setValues: {
    outputJson?: SQL<Record<string, unknown>>;
    evidenceScore?: number | null;
    confidenceScore?: number | null;
  } = {};
  if (updates.outputJson !== undefined) {
    const patchJson = JSON.stringify(updates.outputJson);
    setValues.outputJson = sql<Record<string, unknown>>`
      coalesce(${candidateReports.outputJson}, '{}'::jsonb) || ${patchJson}::jsonb
    `;
  }
  if (updates.evidenceScore !== undefined) {
    setValues.evidenceScore = toStoredIntegerScore(updates.evidenceScore);
  }
  if (updates.confidenceScore !== undefined) {
    setValues.confidenceScore = toStoredIntegerScore(updates.confidenceScore);
  }

  const rows = await getDb()
    .update(candidateReports)
    .set(setValues)
    .where(eq(candidateReports.id, id))
    .returning();
  return rows[0] ?? null;
}

export async function insertAgentLlmCall(
  _db: ReturnType<typeof getDb>,
  params: {
    researchRunId?: string;
    agentName: string;
    promptVersion: string;
    modelProvider: string;
    modelName: string;
    inputHash: string;
    rawResponse: string;
    parsedOk: boolean;
    usageJson: Record<string, unknown>;
    latencyMs: number;
    errorMessage?: string;
  },
) {
  const rows = await getDb()
    .insert(agentLlmCalls)
    .values({
      researchRunId: params.researchRunId || null,
      agentName: params.agentName,
      promptVersion: params.promptVersion,
      modelProvider: params.modelProvider,
      modelName: params.modelName,
      inputHash: params.inputHash,
      rawResponse: params.rawResponse,
      parsedOk: params.parsedOk,
      usageJson: params.usageJson,
      latencyMs: params.latencyMs,
      errorMessage: params.errorMessage || null,
    })
    .returning();
  return rows[0];
}

export async function deleteTradePlansForRun(researchRunId: string) {
  await getDb().delete(tradePlans).where(eq(tradePlans.researchRunId, researchRunId));
}

/**
 * Atomically replace a run's trade plans.
 *
 * Orchestrator concurrency is 3 and enqueue uses `Date.now()` job ids, so
 * a double-click starts two jobs. Delete-then-insert outside a transaction
 * races the unique (run, ticker) key: the loser crashes, or one job deletes
 * the other's rows and leaves the run empty / mixed.
 *
 * `SELECT … FOR UPDATE` on the research run serializes writers. The
 * delete+insert commit together, so a failure after delete does not stick.
 *
 * An empty replacement is a no-op. The orchestrator schema allows empty
 * watchlists, and unmatched/hallucinated tickers are dropped before persist.
 * Deleting on that success path wiped a prior non-empty write (re-run or
 * last concurrent job) while the job still completed.
 */
export async function replaceTradePlansForRun(
  researchRunId: string,
  plans: TradePlanInsert[],
): Promise<void> {
  const uniquePlans = uniqueTradePlansByTicker(plans);
  if (uniquePlans.length === 0) {
    return;
  }

  await getDb().transaction(async (tx) => {
    const locked = await tx
      .select({ id: researchRuns.id })
      .from(researchRuns)
      .where(eq(researchRuns.id, researchRunId))
      .for("update");

    if (locked.length === 0) {
      throw new Error(`Research run ${researchRunId} not found`);
    }

    await tx.delete(tradePlans).where(eq(tradePlans.researchRunId, researchRunId));
    await tx.insert(tradePlans).values(uniquePlans);
  });
}

export async function insertTradePlan(
  _db: ReturnType<typeof getDb>,
  params: TradePlanInsert,
) {
  const rows = await getDb()
    .insert(tradePlans)
    .values({
      researchRunId: params.researchRunId,
      ticker: params.ticker,
      classification: params.classification,
      horizon: params.horizon,
      entryTrigger: params.entryTrigger,
      entryLow: params.entryLow,
      entryHigh: params.entryHigh,
      stopPrice: params.stopPrice,
      target1: params.target1,
      target2: params.target2,
      trailingRule: params.trailingRule,
      timeStop: params.timeStop,
      rewardRisk: params.rewardRisk,
      status: params.status,
      invalidationReason: params.invalidationReason,
      planJson: params.planJson,
    })
    .returning();
  return rows[0];
}

/**
 * Insert a new alert record.
 */
export async function insertAlert(params: {
  researchRunId?: string;
  ticker?: string;
  alertType: string;
  severity: string;
  message: string;
  deliveryStatus: string;
  deliveryAttempts?: number;
  lastDeliveryAttemptUtc?: Date;
  deliveredAtUtc?: Date;
  failureReason?: string;
  metadataJson?: Record<string, unknown>;
}) {
  const rows = await getDb()
    .insert(alerts)
    .values({
      researchRunId: params.researchRunId || null,
      ticker: params.ticker || null,
      alertType: params.alertType,
      severity: params.severity,
      message: params.message,
      deliveryStatus: params.deliveryStatus,
      deliveryAttempts: params.deliveryAttempts || 0,
      lastDeliveryAttemptUtc: params.lastDeliveryAttemptUtc || null,
      deliveredAtUtc: params.deliveredAtUtc || null,
      failureReason: params.failureReason || null,
      metadataJson: params.metadataJson || null,
    })
    .returning();
  return rows[0];
}

/**
 * List alerts with optional filters.
 */
export async function listAlerts(params: {
  limit?: number;
  researchRunId?: string;
  ticker?: string;
  severity?: string;
  deliveryStatus?: string;
}) {
  const { limit = 100, researchRunId, ticker, severity, deliveryStatus } = params;

  const conditions = [];
  if (researchRunId) {
    conditions.push(eq(alerts.researchRunId, researchRunId));
  }
  if (ticker) {
    conditions.push(eq(alerts.ticker, ticker));
  }
  if (severity) {
    conditions.push(eq(alerts.severity, severity));
  }
  if (deliveryStatus) {
    conditions.push(eq(alerts.deliveryStatus, deliveryStatus));
  }

  const query = getDb()
    .select()
    .from(alerts)
    .orderBy(desc(alerts.createdAtUtc))
    .limit(limit);

  if (conditions.length > 0) {
    return query.where(and(...conditions));
  }

  return query;
}

/**
 * Get a single alert by ID.
 */
export async function getAlertById(id: string) {
  const rows = await getDb().select().from(alerts).where(eq(alerts.id, id)).limit(1);
  return rows[0] ?? null;
}

/**
 * Look up an alert previously persisted for a BullMQ notify job.
 * Used so retries reuse the same row instead of inserting duplicates.
 */
export async function getAlertByJobId(jobId: string) {
  const rows = await getDb()
    .select()
    .from(alerts)
    .where(sql`${alerts.metadataJson}->>'jobId' = ${jobId}`)
    .orderBy(desc(alerts.createdAtUtc))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Update alert delivery status.
 */
export async function updateAlertDeliveryStatus(
  id: string,
  updates: {
    deliveryStatus: string;
    deliveryAttempts?: number;
    lastDeliveryAttemptUtc?: Date;
    deliveredAtUtc?: Date;
    failureReason?: string;
  },
) {
  const rows = await getDb()
    .update(alerts)
    .set(updates)
    .where(eq(alerts.id, id))
    .returning();
  return rows[0] ?? null;
}

export async function updateResearchRunStatus(
  id: string,
  updates: {
    status: string;
    finishedAtUtc?: Date | null;
    failureSummary?: string | null;
  },
) {
  const rows = await getDb()
    .update(researchRuns)
    .set({
      status: updates.status,
      finishedAtUtc:
        updates.finishedAtUtc === undefined ? undefined : updates.finishedAtUtc,
      failureSummary:
        updates.failureSummary === undefined ? undefined : updates.failureSummary,
    })
    .where(eq(researchRuns.id, id))
    .returning();
  return rows[0] ?? null;
}

export type MarketBarInsert = {
  symbol: string;
  timeframe: string;
  barTimeUtc: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap?: number | null;
  tradeCount?: number | null;
};

export async function upsertMarketBars(bars: MarketBarInsert[]) {
  if (bars.length === 0) return 0;
  const now = new Date();
  const values = bars.map((bar) => ({
    symbol: bar.symbol,
    timeframe: bar.timeframe,
    barTimeUtc: bar.barTimeUtc,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
    vwap: bar.vwap ?? null,
    tradeCount: bar.tradeCount ?? null,
    ingestedAtUtc: now,
  }));

  // Chunk to keep parameter counts sane
  const chunkSize = 200;
  let written = 0;
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    await getDb()
      .insert(marketBars)
      .values(chunk)
      .onConflictDoUpdate({
        target: [marketBars.symbol, marketBars.timeframe, marketBars.barTimeUtc],
        set: {
          open: sql`excluded.open`,
          high: sql`excluded.high`,
          low: sql`excluded.low`,
          close: sql`excluded.close`,
          volume: sql`excluded.volume`,
          vwap: sql`excluded.vwap`,
          tradeCount: sql`excluded.trade_count`,
          ingestedAtUtc: sql`excluded.ingested_at_utc`,
        },
      });
    written += chunk.length;
  }
  return written;
}

export type MarketQuoteInsert = {
  symbol: string;
  last?: number | null;
  bid?: number | null;
  ask?: number | null;
  bidAskSpreadPct?: number | null;
  quoteTimeUtc: Date;
};

export async function upsertMarketQuotes(quotes: MarketQuoteInsert[]) {
  if (quotes.length === 0) return 0;
  const now = new Date();
  const values = quotes.map((q) => ({
    symbol: q.symbol,
    last: q.last ?? null,
    bid: q.bid ?? null,
    ask: q.ask ?? null,
    bidAskSpreadPct: q.bidAskSpreadPct ?? null,
    quoteTimeUtc: q.quoteTimeUtc,
    ingestedAtUtc: now,
  }));
  await getDb()
    .insert(marketQuotes)
    .values(values)
    .onConflictDoUpdate({
      target: marketQuotes.symbol,
      set: {
        last: sql`excluded.last`,
        bid: sql`excluded.bid`,
        ask: sql`excluded.ask`,
        bidAskSpreadPct: sql`excluded.bid_ask_spread_pct`,
        quoteTimeUtc: sql`excluded.quote_time_utc`,
        ingestedAtUtc: sql`excluded.ingested_at_utc`,
      },
    });
  return values.length;
}

export async function copyUniverseMembers(fromRunId: string, toRunId: string) {
  const result = await getDb().execute(sql`
    INSERT INTO universe_members (
      research_run_id, ticker, security_name, sector, eligible,
      exclusion_reason, avg_dollar_volume_20d, last_price
    )
    SELECT
      ${toRunId}::uuid, ticker, security_name, sector, eligible,
      exclusion_reason, avg_dollar_volume_20d, last_price
    FROM universe_members
    WHERE research_run_id = ${fromRunId}::uuid
    ON CONFLICT DO NOTHING
  `);
  return result;
}

export type UniverseMemberInsert = {
  researchRunId: string;
  ticker: string;
  securityName: string;
  sector: string;
  eligible: boolean;
  exclusionReason?: string | null;
  avgDollarVolume20d?: number | null;
  lastPrice?: number | null;
  flags?: string[];
};

export async function bulkInsertUniverseMembers(members: UniverseMemberInsert[]) {
  if (members.length === 0) return 0;
  
  const chunkSize = 200;
  let written = 0;
  
  for (let i = 0; i < members.length; i += chunkSize) {
    const chunk = members.slice(i, i + chunkSize);
    await getDb()
      .insert(universeMembers)
      .values(chunk.map(m => ({
        researchRunId: m.researchRunId,
        ticker: m.ticker,
        securityName: m.securityName,
        sector: m.sector,
        eligible: m.eligible,
        exclusionReason: m.exclusionReason ?? null,
        avgDollarVolume20d: m.avgDollarVolume20d ?? null,
        lastPrice: m.lastPrice ?? null,
        flags: m.flags ?? [],
      })))
      .onConflictDoNothing({
        target: [universeMembers.researchRunId, universeMembers.ticker],
      });
    written += chunk.length;
  }
  
  return written;
}

/**
 * Populate universe for a new research run.
 * Strategy: Try to copy from most recent run with universe (preferred),
 * fall back to seed data if no existing universe found.
 * 
 * @param runId - The new research run ID to populate
 * @param sector - Universe sector (Information Technology, Health Care, Energy, Small Cap, OTC)
 * @returns Number of universe members populated
 */
/** Static (curated seed) sectors: never expire, fall back to packages/shared seeds. */
const STATIC_SECTORS = new Set<string>([
  "Information Technology",
  "Health Care",
  "Energy",
  "Financials",
  "Industrials",
  "Consumer Discretionary",
]);

export async function populateUniverseForRun(
  runId: string,
  sector: string,
): Promise<number> {
  // Check if this is a new universe type
  const universeType = sector as import("@mrd/shared").UniverseType;
  const supportedUniverses: import("@mrd/shared").UniverseType[] = [
    "Information Technology",
    "Health Care",
    "Energy",
    "Financials",
    "Industrials",
    "Consumer Discretionary",
    "Small Cap",
    "OTC",
  ];
  
  if (!supportedUniverses.includes(universeType)) {
    console.warn(`[DB] Unsupported universe type: ${sector}`);
    return 0;
  }
  
  // Try to copy from most recent run with universe members
  const recentRuns = await listResearchRuns(20);
  
  for (const candidateRun of recentRuns) {
    if (candidateRun.id === runId) continue; // Skip self
    
    // Match sector names (including "Technology" legacy alias for "Information Technology")
    const sectorMatch = 
      candidateRun.sector === sector ||
      (sector === "Information Technology" && candidateRun.sector === "Technology") ||
      (sector === "Technology" && candidateRun.sector === "Information Technology");
    
    if (!sectorMatch) {
      continue;
    }
    
    // Dynamic universes (Small Cap, OTC) are reused for at most 7 days, then rebuilt from live data
    if (!STATIC_SECTORS.has(universeType) && Date.now() - new Date(candidateRun.createdAtUtc).getTime() > 7 * 24 * 60 * 60 * 1000) {
      continue;
    }
    
    const members = await getUniverseMembersByRunAndSector(getDb(), candidateRun.id, sector, false);
    if (members.length > 0) {
      await copyUniverseMembers(candidateRun.id, runId);
      console.log(`[DB] Copied ${members.length} universe members from run ${candidateRun.id} to ${runId}`);
      return members.length;
    }
  }
  
  if (STATIC_SECTORS.has(universeType)) {
    const { getStaticSeedUniverse } = await import("@mrd/shared");
    const universe = getStaticSeedUniverse(universeType as import("@mrd/shared").StaticSeedSector);
    await bulkInsertUniverseMembers(
      universe.map((stock) => ({
        researchRunId: runId,
        ticker: stock.ticker,
        securityName: stock.securityName,
        sector: stock.sector,
        eligible: stock.eligible,
      })),
    );
    console.log(`[DB] Populated ${universe.length} universe members from seed data for run ${runId} (sector=${universeType})`);
    return universe.length;
  }

  // Small Cap / OTC have no seed: the worker builds them from live data (apps/worker/src/universe/dynamic-universe.ts)
  return 0;
}

export async function getLatestMarketBars(symbols: string[], limit: number = 1) {
  if (symbols.length === 0) return [];
  
  return getDb()
    .select()
    .from(marketBars)
    .where(
      and(
        inArray(marketBars.symbol, symbols),
        eq(marketBars.timeframe, "1Day")
      )
    )
    .orderBy(desc(marketBars.barTimeUtc))
    .limit(symbols.length * limit);
}

export async function getLatestUniverseTickers(sector: string): Promise<string[]> {
  const universeType = sector as import("@mrd/shared").UniverseType;
  const supportedUniverses: import("@mrd/shared").UniverseType[] = [
    "Information Technology",
    "Health Care",
    "Energy",
    "Financials",
    "Industrials",
    "Consumer Discretionary",
    "Small Cap",
    "OTC",
  ];
  
  if (!supportedUniverses.includes(universeType)) {
    return [];
  }
  
  // Try to get from most recent run with universe members
  const recentRuns = await listResearchRuns(20);
  
  for (const candidateRun of recentRuns) {
    const sectorMatch = 
      candidateRun.sector === sector ||
      (sector === "Information Technology" && candidateRun.sector === "Technology") ||
      (sector === "Technology" && candidateRun.sector === "Information Technology");
    
    if (!sectorMatch) {
      continue;
    }
    
    const members = await getUniverseMembersByRunAndSector(getDb(), candidateRun.id, sector, false);
    if (members.length > 0) {
      return members.map(m => m.ticker);
    }
  }
  
  // Fall back to static seed data for IT / Health Care / Energy
  if (STATIC_SECTORS.has(universeType)) {
    const { getStaticSeedUniverse } = await import("@mrd/shared");
    const universe = getStaticSeedUniverse(universeType as import("@mrd/shared").StaticSeedSector);
    return universe.map((row) => row.ticker);
  }

  return [];
}

export async function getLatestBarPerSymbol(symbols: string[]) {
  if (symbols.length === 0) return [];
  
  // Use subquery to find latest bar per symbol, then join to get full row
  // postgres-js with execute() returns raw DB types (timestamps as strings, not Date objects)
  // Convert explicitly here rather than casting
  const result = await getDb().execute<{
    symbol: string;
    bar_time_utc: string;
    close: string;
    volume: string;
    open: string;
    high: string;
    low: string;
    vwap: string | null;
  }>(sql`
    WITH latest AS (
      SELECT symbol, MAX(bar_time_utc) as max_time
      FROM ${marketBars}
      WHERE ${inArray(marketBars.symbol, symbols)}
        AND ${eq(marketBars.timeframe, "1Day")}
      GROUP BY symbol
    )
    SELECT m.symbol, m.bar_time_utc, m.close, m.volume, m.open, m.high, m.low, m.vwap
    FROM ${marketBars} m
    INNER JOIN latest l 
      ON m.symbol = l.symbol 
      AND m.bar_time_utc = l.max_time
      AND m.timeframe = '1Day'
  `);
  
  // Convert raw DB strings to proper JavaScript types
  return result.map(row => ({
    symbol: row.symbol,
    bar_time_utc: new Date(row.bar_time_utc),
    close: Number(row.close),
    volume: Number(row.volume),
    open: Number(row.open),
    high: Number(row.high),
    low: Number(row.low),
    vwap: row.vwap !== null ? Number(row.vwap) : null,
  }));
}

export type SourceDocumentInsert = {
  sourceType: string;
  issuerTicker: string | null;
  title: string;
  url: string;
  publishedOrFiledAtUtc: Date | null;
  contentSha256: string;
  reliabilityScore?: number | null;
};

export async function insertSourceDocuments(docs: SourceDocumentInsert[]) {
  if (docs.length === 0) return [];
  const now = new Date();
  
  const values = docs.map(doc => ({
    sourceType: doc.sourceType,
    issuerTicker: doc.issuerTicker ?? null,
    title: doc.title,
    url: doc.url,
    publishedOrFiledAtUtc: doc.publishedOrFiledAtUtc ?? null,
    ingestedAtUtc: now,
    contentSha256: doc.contentSha256,
    reliabilityScore: doc.reliabilityScore ?? null,
  }));
  
  const chunkSize = 200;
  const inserted: Array<{ id: string; url: string; contentSha256: string }> = [];
  
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    const rows = await getDb()
      .insert(sourceDocuments)
      .values(chunk)
      .onConflictDoNothing({
        target: [sourceDocuments.url, sourceDocuments.contentSha256],
      })
      .returning({ id: sourceDocuments.id, url: sourceDocuments.url, contentSha256: sourceDocuments.contentSha256 });
    inserted.push(...rows);
  }
  
  return inserted;
}

export type NewsEventInsert = {
  ticker: string | null;
  headline: string;
  url: string;
  publishedAtUtc: Date;
  contentSha256: string;
  summary: string | null;
  sourceDocumentId: string | null;
};

export async function insertNewsEvents(events: NewsEventInsert[]) {
  if (events.length === 0) return [];
  const now = new Date();
  
  const values = events.map(event => ({
    ticker: event.ticker ?? null,
    headline: event.headline,
    url: event.url,
    publishedAtUtc: event.publishedAtUtc,
    ingestedAtUtc: now,
    contentSha256: event.contentSha256,
    summary: event.summary ?? null,
    sourceDocumentId: event.sourceDocumentId ?? null,
  }));
  
  const chunkSize = 200;
  const inserted: Array<{ id: string }> = [];
  
  for (let i = 0; i < values.length; i += chunkSize) {
    const chunk = values.slice(i, i + chunkSize);
    const rows = await getDb()
      .insert(newsEvents)
      .values(chunk)
      .onConflictDoNothing({
        // One article is stored once per ticker. url+hash alone drops the rest.
        target: [newsEvents.url, newsEvents.contentSha256, newsEvents.ticker],
      })
      .returning({ id: newsEvents.id });
    inserted.push(...rows);
  }
  
  return inserted;
}

export async function getRecentNewsForSymbols(symbols: string[], hoursBack: number = 72) {
  if (symbols.length === 0) return [];
  
  const cutoffUtc = new Date();
  cutoffUtc.setHours(cutoffUtc.getHours() - hoursBack);
  
  return getDb()
    .select({
      id: newsEvents.id,
      ticker: newsEvents.ticker,
      headline: newsEvents.headline,
      url: newsEvents.url,
      publishedAtUtc: newsEvents.publishedAtUtc,
      summary: newsEvents.summary,
    })
    .from(newsEvents)
    .where(
      and(
        inArray(newsEvents.ticker, symbols),
        gte(newsEvents.publishedAtUtc, cutoffUtc)
      )
    )
    .orderBy(desc(newsEvents.publishedAtUtc))
    .limit(500);
}


export async function listPastTradePlanRows(limit: number) {
  return getDb()
    .select({
      plan: tradePlans,
      runAsOfUtc: researchRuns.asOfUtc,
      runSector: researchRuns.sector,
    })
    .from(tradePlans)
    .innerJoin(researchRuns, eq(tradePlans.researchRunId, researchRuns.id))
    .orderBy(desc(tradePlans.createdAtUtc))
    .limit(limit);
}

export async function listPostTradeEvaluationsForPlanIds(planIds: string[]) {
  if (planIds.length === 0) {
    return [];
  }
  return getDb()
    .select()
    .from(postTradeEvaluations)
    .where(inArray(postTradeEvaluations.tradePlanId, planIds));
}

export async function listDailyBarsForSymbolsAfter(
  symbols: string[],
  afterUtc: Date,
) {
  if (symbols.length === 0) {
    return [];
  }
  // Full date-bounded 1Day series per symbol. A shared newest-first LIMIT
  // starved thinner tickers and dropped older target/stop prints. Bound by
  // the ET session that contains `afterUtc`, not the raw instant: stored
  // 1Day bars are stamped at midnight ET, which is earlier than an
  // intraday plan/run cutoff. Do not reintroduce a row cap.
  const windowStartUtc = dailyBarWindowStartUtc(afterUtc);
  const rows = await getDb()
    .select()
    .from(marketBars)
    .where(
      and(
        inArray(marketBars.symbol, symbols),
        eq(marketBars.timeframe, "1Day"),
        gte(marketBars.barTimeUtc, windowStartUtc),
      ),
    )
    .orderBy(asc(marketBars.symbol), asc(marketBars.barTimeUtc));
  return chronologicalDailyBarsForPickWindow(rows);
}

export type PickGradingExtras = {
  benchmarkSymbol: string | null;
  day1BenchmarkReturnPct: number | null;
  day5BenchmarkReturnPct: number | null;
  day1ExcessPct: number | null;
  day5ExcessPct: number | null;
  /** Set only when the benchmark is complete for the row. */
  extrasVersion: string | null;
};

/** Optional trailing-stop risk-managed exit. Written only when the guard is on and the exit is final. */
export type PickRiskExit = {
  riskExitPrice: number;
  riskExitDateUtc: Date;
  riskExitReturnPct: number;
  riskExitReason: "stop" | "max_hold";
  riskExitStopPct: number;
  riskExitConfig: string;
};

/**
 * Small-gap forward test: the pick's entry gap, (entry open - prior close) / prior close in percent,
 * and whether it is under 1% in absolute size. Data collection only; nothing in grading, scoring or
 * ranking reads it.
 */
export type PickEntryGap = {
  entryGapPct: number;
  smallGap: boolean;
};

function entryGapColumns(entryGap: PickEntryGap | undefined) {
  if (entryGap === undefined) {
    return {};
  }
  return { entryGapPct: entryGap.entryGapPct, smallGap: entryGap.smallGap };
}

function riskExitColumns(riskExit: PickRiskExit | undefined) {
  if (riskExit === undefined) {
    return {};
  }
  return {
    riskExitPrice: riskExit.riskExitPrice,
    riskExitDateUtc: riskExit.riskExitDateUtc,
    riskExitReturnPct: riskExit.riskExitReturnPct,
    riskExitReason: riskExit.riskExitReason,
    riskExitStopPct: riskExit.riskExitStopPct,
    riskExitConfig: riskExit.riskExitConfig,
  };
}

function extrasColumns(extras: PickGradingExtras | undefined) {
  if (extras === undefined) {
    return {};
  }
  return {
    benchmarkSymbol: extras.benchmarkSymbol,
    day1BenchmarkReturnPct: extras.day1BenchmarkReturnPct,
    day5BenchmarkReturnPct: extras.day5BenchmarkReturnPct,
    day1ExcessPct: extras.day1ExcessPct,
    day5ExcessPct: extras.day5ExcessPct,
    extrasVersion: extras.extrasVersion,
  };
}

export async function updatePickGradingExtras(id: string, extras: PickGradingExtras): Promise<void> {
  await getDb().update(pickGradings).set(extrasColumns(extras)).where(eq(pickGradings.id, id));
}

export async function updatePickGradingEntryGap(id: string, entryGap: PickEntryGap): Promise<void> {
  await getDb().update(pickGradings).set(entryGapColumns(entryGap)).where(eq(pickGradings.id, id));
}

export type GradingNeedingEntryGapRow = {
  id: string;
  ticker: string;
  entryPrice: number;
  entryDateUtc: Date;
};

/** Graded rows whose entry gap has not been logged yet, newest entries first. */
export async function listGradingsNeedingEntryGap(limit: number): Promise<GradingNeedingEntryGapRow[]> {
  const rows = await getDb()
    .select({
      id: pickGradings.id,
      ticker: pickGradings.ticker,
      entryPrice: pickGradings.entryPrice,
      entryDateUtc: pickGradings.entryDateUtc,
    })
    .from(pickGradings)
    .innerJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(
      and(
        sql`${pickGradings.entryGapPct} IS NULL`,
        sql`${pickGradings.entryDateUtc} IS NOT NULL`,
        sql`${pickGradings.entryPrice} IS NOT NULL`,
        sql`${pickGradings.day1ReturnPct} IS NOT NULL`,
        ne(candidateReports.modelProvider, "fixture"),
      ),
    )
    .orderBy(desc(pickGradings.entryDateUtc))
    .limit(limit);
  const out: GradingNeedingEntryGapRow[] = [];
  for (const row of rows) {
    if (row.entryDateUtc !== null && row.entryPrice !== null) {
      out.push({ id: row.id, ticker: row.ticker, entryPrice: row.entryPrice, entryDateUtc: row.entryDateUtc });
    }
  }
  return out;
}

export type GradingNeedingExtrasRow = {
  id: string;
  ticker: string;
  sector: string | null;
  direction: string;
  setupType: string;
  entryDateUtc: Date;
  day1ExitDateUtc: Date | null;
  day5ExitDateUtc: Date | null;
  day1ReturnPct: number | null;
  day5ReturnPct: number | null;
};

/** Graded rows whose benchmark is not complete yet, newest entries first. */
export async function listGradingsNeedingExtras(limit: number): Promise<GradingNeedingExtrasRow[]> {
  const rows = await getDb()
    .select({
      id: pickGradings.id,
      ticker: pickGradings.ticker,
      sector: candidateReports.sector,
      direction: pickGradings.direction,
      setupType: pickGradings.setupType,
      entryDateUtc: pickGradings.entryDateUtc,
      day1ExitDateUtc: pickGradings.day1ExitDateUtc,
      day5ExitDateUtc: pickGradings.day5ExitDateUtc,
      day1ReturnPct: pickGradings.day1ReturnPct,
      day5ReturnPct: pickGradings.day5ReturnPct,
    })
    .from(pickGradings)
    .innerJoin(candidateReports, eq(pickGradings.candidateReportId, candidateReports.id))
    .where(
      and(
        sql`${pickGradings.extrasVersion} IS NULL`,
        sql`${pickGradings.entryDateUtc} IS NOT NULL`,
        sql`${pickGradings.day1ReturnPct} IS NOT NULL`,
        ne(candidateReports.modelProvider, "fixture"),
      ),
    )
    .orderBy(desc(pickGradings.entryDateUtc))
    .limit(limit);
  const out: GradingNeedingExtrasRow[] = [];
  for (const row of rows) {
    if (row.entryDateUtc !== null) {
      out.push({ ...row, entryDateUtc: row.entryDateUtc });
    }
  }
  return out;
}

export async function upsertPickGrading(params: {
  candidateReportId: string;
  ticker: string;
  direction: string;
  setupType: string;
  confidenceScore: number | null;
  reportDateUtc: Date;
  entryPrice: number | null;
  entryDateUtc: Date | null;
  day1ExitPrice: number | null;
  day1ExitDateUtc: Date | null;
  day1ReturnPct: number | null;
  day5ExitPrice: number | null;
  day5ExitDateUtc: Date | null;
  day5ReturnPct: number | null;
  extras?: PickGradingExtras;
  riskExit?: PickRiskExit;
  entryGap?: PickEntryGap;
}) {
  const rows = await getDb()
    .insert(pickGradings)
    .values({
      candidateReportId: params.candidateReportId,
      ticker: params.ticker,
      direction: params.direction,
      setupType: params.setupType,
      confidenceScore: params.confidenceScore,
      reportDateUtc: params.reportDateUtc,
      entryPrice: params.entryPrice,
      entryDateUtc: params.entryDateUtc,
      day1ExitPrice: params.day1ExitPrice,
      day1ExitDateUtc: params.day1ExitDateUtc,
      day1ReturnPct: params.day1ReturnPct,
      day5ExitPrice: params.day5ExitPrice,
      day5ExitDateUtc: params.day5ExitDateUtc,
      day5ReturnPct: params.day5ReturnPct,
      ...extrasColumns(params.extras),
      ...riskExitColumns(params.riskExit),
      ...entryGapColumns(params.entryGap),
      gradedAtUtc: new Date(),
    })
    .onConflictDoUpdate({
      target: pickGradings.candidateReportId,
      set: {
        entryPrice: params.entryPrice,
        entryDateUtc: params.entryDateUtc,
        day1ExitPrice: params.day1ExitPrice,
        day1ExitDateUtc: params.day1ExitDateUtc,
        day1ReturnPct: params.day1ReturnPct,
        day5ExitPrice: params.day5ExitPrice,
        day5ExitDateUtc: params.day5ExitDateUtc,
        day5ReturnPct: params.day5ReturnPct,
        ...extrasColumns(params.extras),
        ...riskExitColumns(params.riskExit),
        ...entryGapColumns(params.entryGap),
        gradedAtUtc: new Date(),
      },
    })
    .returning();
  return rows[0];
}

export async function listUngradedCandidateReports(lookbackDays: number) {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - lookbackDays);
  
  const rows = await getDb()
    .select({
      id: candidateReports.id,
      ticker: candidateReports.ticker,
      sector: candidateReports.sector,
      researchRunId: candidateReports.researchRunId,
      outputJson: candidateReports.outputJson,
      confidenceScore: candidateReports.confidenceScore,
      createdAtUtc: candidateReports.createdAtUtc,
    })
    .from(candidateReports)
    .leftJoin(pickGradings, eq(candidateReports.id, pickGradings.candidateReportId))
    .leftJoin(researchRuns, eq(candidateReports.researchRunId, researchRuns.id))
    .where(
      and(
        or(
          sql`${pickGradings.id} IS NULL`,
          sql`${pickGradings.day5ReturnPct} IS NULL`,
        ),
        gte(researchRuns.asOfUtc, cutoffDate),
        ne(candidateReports.modelProvider, "fixture"),
        notInArray(candidateReports.ticker, [...MOCK_MARKET_DATA_TICKERS]),
      ),
    );
  return rows;
}

export async function getPickGradingStats(params: {
  rollingDays?: number;
  direction?: string;
  setupType?: string;
  minConfidence?: number;
  maxConfidence?: number;
}) {
  const conditions: SQL[] = [sql`${pickGradings.day1ReturnPct} IS NOT NULL`];
  
  if (params.rollingDays) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - params.rollingDays);
    conditions.push(gte(pickGradings.reportDateUtc, cutoffDate));
  }
  
  if (params.direction) {
    conditions.push(eq(pickGradings.direction, params.direction));
  }
  
  if (params.setupType) {
    conditions.push(eq(pickGradings.setupType, params.setupType));
  }
  
  if (params.minConfidence !== undefined) {
    conditions.push(gte(pickGradings.confidenceScore, params.minConfidence));
  }
  
  if (params.maxConfidence !== undefined) {
    conditions.push(lte(pickGradings.confidenceScore, params.maxConfidence));
  }
  
  const rows = await getDb()
    .select({
      count: sql<number>`count(*)::int`,
      day1HitRate: sql<number>`
        (count(*) FILTER (WHERE ${pickGradings.day1ReturnPct} > 0))::float / 
        NULLIF(count(*), 0) * 100
      `,
      day1AvgReturn: sql<number>`avg(${pickGradings.day1ReturnPct})`,
      day5HitRate: sql<number>`
        (count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} > 0 AND ${pickGradings.day5ReturnPct} IS NOT NULL))::float / 
        NULLIF(count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} IS NOT NULL), 0) * 100
      `,
      day5AvgReturn: sql<number>`avg(${pickGradings.day5ReturnPct})`,
      day5Count: sql<number>`(count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} IS NOT NULL))::int`,
    })
    .from(pickGradings)
    .where(and(...conditions));
  
  return rows[0] ?? null;
}

export async function listTopGradedSetupTypes(params: {
  rollingDays?: number;
  limit?: number;
}) {
  const conditions: SQL[] = [sql`${pickGradings.day1ReturnPct} IS NOT NULL`];

  if (params.rollingDays) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - params.rollingDays);
    conditions.push(gte(pickGradings.reportDateUtc, cutoffDate));
  }

  const rows = await getDb()
    .select({
      setupType: pickGradings.setupType,
      count: sql<number>`count(*)::int`,
    })
    .from(pickGradings)
    .where(and(...conditions))
    .groupBy(pickGradings.setupType)
    .orderBy(desc(sql<number>`count(*)`))
    .limit(params.limit ?? 10);
  return rows;
}

/**
 * Get all candidate reports (picks) for a specific ticker, ordered by report date descending.
 */
export async function getCandidateReportsByTicker(ticker: string) {
  const normalizedTicker = ticker.trim().toUpperCase();
  return getDb()
    .select({
      id: candidateReports.id,
      researchRunId: candidateReports.researchRunId,
      ticker: candidateReports.ticker,
      sector: candidateReports.sector,
      agentName: candidateReports.agentName,
      modelProvider: candidateReports.modelProvider,
      outputJson: candidateReports.outputJson,
      confidenceScore: candidateReports.confidenceScore,
      createdAtUtc: candidateReports.createdAtUtc,
      runAsOfUtc: researchRuns.asOfUtc,
      runSessionWindow: researchRuns.sessionWindow,
    })
    .from(candidateReports)
    .leftJoin(researchRuns, eq(candidateReports.researchRunId, researchRuns.id))
    .where(eq(candidateReports.ticker, normalizedTicker))
    .orderBy(desc(researchRuns.asOfUtc));
}

/**
 * Get all pick gradings for a specific ticker, ordered by report date descending.
 */
export async function getPickGradingsByTicker(ticker: string) {
  const normalizedTicker = ticker.trim().toUpperCase();
  return getDb()
    .select()
    .from(pickGradings)
    .where(eq(pickGradings.ticker, normalizedTicker))
    .orderBy(desc(pickGradings.reportDateUtc));
}

/**
 * Get scorecard statistics for a specific ticker.
 */
export async function getTickerScorecardStats(ticker: string) {
  const normalizedTicker = ticker.trim().toUpperCase();
  
  const rows = await getDb()
    .select({
      count: sql<number>`count(*)::int`,
      day1HitRate: sql<number>`
        (count(*) FILTER (WHERE ${pickGradings.day1ReturnPct} > 0))::float / 
        NULLIF(count(*), 0) * 100
      `,
      day1AvgReturn: sql<number>`avg(${pickGradings.day1ReturnPct})`,
      day5HitRate: sql<number>`
        (count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} > 0 AND ${pickGradings.day5ReturnPct} IS NOT NULL))::float / 
        NULLIF(count(*) FILTER (WHERE ${pickGradings.day5ReturnPct} IS NOT NULL), 0) * 100
      `,
      day5AvgReturn: sql<number>`avg(${pickGradings.day5ReturnPct})`,
    })
    .from(pickGradings)
    .where(
      and(
        eq(pickGradings.ticker, normalizedTicker),
        sql`${pickGradings.day1ReturnPct} IS NOT NULL`
      )
    );
  
  return rows[0] ?? null;
}

/**
 * Get company information for a ticker from the most recent universe member entry.
 */
export async function getTickerInfo(ticker: string) {
  const normalizedTicker = ticker.trim().toUpperCase();
  
  const rows = await getDb()
    .select({
      ticker: universeMembers.ticker,
      securityName: universeMembers.securityName,
      sector: universeMembers.sector,
      industryGroup: universeMembers.industryGroup,
      avgDollarVolume20d: universeMembers.avgDollarVolume20d,
      lastPrice: universeMembers.lastPrice,
      flags: universeMembers.flags,
    })
    .from(universeMembers)
    .where(eq(universeMembers.ticker, normalizedTicker))
    .orderBy(desc(universeMembers.createdAtUtc))
    .limit(1);
  
  return rows[0] ?? null;
}

/**
 * Get recent market bars for a specific ticker for charting.
 */
export async function getMarketBarsForTicker(params: {
  ticker: string;
  timeframe: string;
  limit: number;
}) {
  const normalizedTicker = params.ticker.trim().toUpperCase();
  
  return getDb()
    .select()
    .from(marketBars)
    .where(
      and(
        eq(marketBars.symbol, normalizedTicker),
        eq(marketBars.timeframe, params.timeframe)
      )
    )
    .orderBy(desc(marketBars.barTimeUtc))
    .limit(params.limit);
}

/**
 * Get recent news for a specific ticker.
 */
export async function getNewsForTicker(ticker: string, limit: number = 20) {
  const normalizedTicker = ticker.trim().toUpperCase();
  
  return getDb()
    .select({
      id: newsEvents.id,
      ticker: newsEvents.ticker,
      headline: newsEvents.headline,
      url: newsEvents.url,
      publishedAtUtc: newsEvents.publishedAtUtc,
      summary: newsEvents.summary,
    })
    .from(newsEvents)
    .where(eq(newsEvents.ticker, normalizedTicker))
    .orderBy(desc(newsEvents.publishedAtUtc))
    .limit(limit);
}

/**
 * Stored news for one ticker inside a time window, newest first. Used to find the
 * earliest earnings-release article behind a catalyst. Read-only.
 */
export async function getNewsForTickerBetween(
  ticker: string,
  sinceUtc: Date,
  untilUtc: Date,
  limit: number = 300,
) {
  const normalizedTicker = ticker.trim().toUpperCase();

  return getDb()
    .select({
      headline: newsEvents.headline,
      url: newsEvents.url,
      publishedAtUtc: newsEvents.publishedAtUtc,
    })
    .from(newsEvents)
    .where(
      and(
        eq(newsEvents.ticker, normalizedTicker),
        gte(newsEvents.publishedAtUtc, sinceUtc),
        lte(newsEvents.publishedAtUtc, untilUtc),
      ),
    )
    .orderBy(desc(newsEvents.publishedAtUtc))
    .limit(limit);
}
/**
 * Intraday bars already stored for a ticker. Daily ingest uses "1Day";
 * anything else is treated as intraday. Empty when the desk has not stored any.
 */
export async function getIntradayBarsForTicker(ticker: string, limit = 200) {
  const normalizedTicker = ticker.trim().toUpperCase();
  return getDb()
    .select()
    .from(marketBars)
    .where(
      and(eq(marketBars.symbol, normalizedTicker), ne(marketBars.timeframe, "1Day")),
    )
    .orderBy(desc(marketBars.barTimeUtc))
    .limit(limit);
}

/**
 * SEC filings already ingested for a ticker, newest filed first.
 */
export async function getSecFilingsForTicker(ticker: string, limit = 20) {
  const normalizedTicker = ticker.trim().toUpperCase();
  return getDb()
    .select({
      id: secFilings.id,
      formType: secFilings.formType,
      filedAtUtc: secFilings.filedAtUtc,
      documentUrl: secFilings.documentUrl,
      accessionNumber: secFilings.accessionNumber,
    })
    .from(secFilings)
    .where(eq(secFilings.ticker, normalizedTicker))
    .orderBy(desc(secFilings.filedAtUtc))
    .limit(limit);
}