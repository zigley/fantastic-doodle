export const PACKAGE_NAME = "@mrd/db" as const;

export { closeDb, getDb, getSql } from "./client.js";
export { pickDisplayResearchRun } from "./display-run.js";
export { applyOutputJsonPatch } from "./jsonb-patch.js";
export { chronologicalFromNewestFirst } from "./market-bar-window.js";
export { migrate } from "./migrate.js";
export { pingPostgres, type PostgresPing } from "./ping.js";
export {
  bulkInsertUniverseMembers,
  copyUniverseMembers,
  deleteTradePlansForRun,
  getAlertById,
  getAlertByJobId,
  getCandidateReportById,
  getCandidateReportsByTicker,
  getIntradayBarsForTicker,
  getLatestBarPerSymbol,
  getLatestDisplayResearchRun,
  getLatestMarketBars,
  getLatestResearchRun,
  getLatestUniverseTickers,
  getMarketBarsForTicker,
  getMarketQuoteBySymbol,
  getNewsForTicker,
  getPickGradingsByTicker,
  getSecFilingsForTicker,
  getPickGradingStats,
  listGradingsNeedingExtras,
  listGradingsNeedingEntryGap,
  updatePickGradingExtras,
  updatePickGradingEntryGap,
  type GradingNeedingExtrasRow,
  type GradingNeedingEntryGapRow,
  type PickEntryGap,
  type PickGradingExtras,
  type PickRiskExit,
  getNewsForTickerBetween,
  getRecentNewsForSymbols,
  getResearchRunById,
  getSourceDocumentByUrlAndHash,
  getTickerInfo,
  getTickerScorecardStats,
  getUniverseMembersByRunAndSector,
  insertAgentLlmCall,
  insertAlert,
  insertCandidateReport,
  insertNewsEvents,
  insertResearchRun,
  insertSourceDocument,
  insertSourceDocuments,
  insertSourceRawPayload,
  insertTradePlan,
  listAlerts,
  listCandidateReports,
  listDailyBarsForSymbolsAfter,
  listMarketBars,
  listPastTradePlanRows,
  listPostTradeEvaluationsForPlanIds,
  listResearchRuns,
  listSourceDocuments,
  listTradePlans,
  listTopGradedSetupTypes,
  listUngradedCandidateReports,
  listUniverseMembersForRun,
  populateUniverseForRun,
  replaceTradePlansForRun,
  updateAlertDeliveryStatus,
  updateCandidateReport,
  updateResearchRunStatus,
  upsertMarketBars,
  upsertMarketQuote,
  upsertMarketQuotes,
  upsertPickGrading,
  upsertSecFiling,
  type MarketBarInsert,
} from "./queries.js";
export type { UniverseMemberInsert, SourceDocumentInsert, NewsEventInsert } from "./queries.js";
export {
  gradingWindowStartET,
  listGradedPicksForSetup,
  listPaperPerformanceLegs,
  listPickAccuracyRows,
  listPickSmallGapRows,
  listSetupScorecardAggregates,
} from "./analytics-queries.js";
export { loadMorningDigestParts, type MorningDigestParts } from "./digest.js";
export {
  listDigestDailyBars,
  listDigestNews,
  listOvernightScoutCandidates,
} from "./digest-queries.js";
export { readStarredWatchlist, type WatchlistProbe, type WatchlistSql } from "./digest-watchlist.js";
export {
  DIGEST_BAR_LOOKBACK_CALENDAR_DAYS,
  DIGEST_SETUP_ROLLING_DAYS,
  digestBarSinceUtc,
  digestSessions,
} from "./digest-window.js";
export type {
  GradedPickRow,
  PaperPerformanceLegRow,
  PickAccuracyRow,
  PickSmallGapRow,
  SetupAggregateRow,
} from "./analytics-queries.js";
export {
  addWatchlistSymbol,
  listWatchlist,
  removeWatchlistSymbol,
  type WatchlistRow,
} from "./watchlist-queries.js";
export {
  insertWatchlistCatalystAlerts,
  listSectorScoutReportsForTickers,
  listWatchlistCatalystAlerts,
  listWatchlistCatalystFingerprints,
  type SectorScoutReportForCatalyst,
  type WatchlistCatalystAlertInsert,
  type WatchlistCatalystAlertRow,
} from "./watchlist-catalyst-queries.js";
export { uniqueTradePlansByTicker } from "./trade-plan-unique.js";
export type { TradePlanInsert } from "./trade-plan-unique.js";
export { schema } from "./schema.js";
export * from "./schema.js";
