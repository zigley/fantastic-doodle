import {
  chronologicalFromNewestFirst,
  getCandidateReportsByTicker,
  getIntradayBarsForTicker,
  getMarketBarsForTicker,
  getMarketQuoteBySymbol,
  getNewsForTicker,
  getPickGradingsByTicker,
  getSecFilingsForTicker,
  getTickerInfo,
  getTickerScorecardStats,
} from "@mrd/db";
import {
  candidateDirectionSchema,
  sessionWindowSchema,
  tickerDetailResponseSchema,
  tickerSchema,
  type CandidateDirection,
  type TickerBarPoint,
  type TickerDetailResponse,
} from "@mrd/schemas";
import { readCatalystAge } from "@mrd/scoring";
import { getBarTradingDate, isFixtureCandidate, toUtcIso } from "@mrd/shared";

export type TickerSymbolResult =
  | { ok: true; symbol: string }
  | { ok: false; message: string };

type Dated = Date | string | null;

export type TickerDetailInput = {
  symbol: string;
  info: {
    securityName: string | null;
    sector: string | null;
    industryGroup: string | null;
    avgDollarVolume20d: unknown;
    lastPrice: unknown;
    flags: string[];
  } | null;
  reports: Array<{
    id: string;
    researchRunId: string;
    ticker: string;
    sector: string | null;
    agentName: string;
    modelProvider: string;
    outputJson: unknown;
    confidenceScore: unknown;
    createdAtUtc: Dated;
    runAsOfUtc: Dated;
    runSessionWindow: string | null;
  }>;
  gradings: Array<{
    id: string;
    candidateReportId: string;
    direction: string;
    setupType: string;
    confidenceScore: unknown;
    reportDateUtc: Dated;
    entryPrice: unknown;
    entryDateUtc: Dated;
    day1ReturnPct: unknown;
    day5ReturnPct: unknown;
  }>;
  scorecard: {
    count: unknown;
    day1HitRate: unknown;
    day1AvgReturn: unknown;
    day5HitRate: unknown;
    day5AvgReturn: unknown;
  } | null;
  dailyBars: TickerBarInput[];
  intradayBars: TickerBarInput[];
  quote: {
    last: unknown;
    bid: unknown;
    ask: unknown;
    quoteTimeUtc: Dated;
  } | null;
  news: Array<{
    id: string;
    headline: string;
    url: string;
    publishedAtUtc: Dated;
    summary: string | null;
  }>;
  filings: Array<{
    id: string;
    formType: string;
    filedAtUtc: Dated;
    documentUrl: string;
    accessionNumber: string;
  }>;
};

type TickerBarInput = {
  barTimeUtc: Dated;
  open: unknown;
  high: unknown;
  low: unknown;
  close: unknown;
  volume: unknown;
  vwap: unknown;
};

export function normalizeTickerSymbol(raw: string): TickerSymbolResult {
  const symbol = raw.trim().toUpperCase();
  const parsed = tickerSchema.safeParse(symbol);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        "Symbol must be 1-16 characters and contain only letters, numbers, dots, or dashes",
    };
  }
  return { ok: true, symbol: parsed.data };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    record[key] = entry;
  }
  return record;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function finiteOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function intOrNull(value: unknown): number | null {
  const parsed = finiteOrNull(value);
  if (parsed === null || !Number.isInteger(parsed)) {
    return null;
  }
  return parsed;
}

function asDate(value: Dated): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const items: string[] = [];
  for (const entry of value) {
    const line = text(entry);
    if (line !== null) {
      items.push(line);
    }
  }
  return items;
}

function readDirection(value: unknown): CandidateDirection | null {
  const parsed = candidateDirectionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function readSession(value: string | null): TickerDetailResponse["picks"][number]["session_window"] {
  if (value === null) {
    return null;
  }
  const parsed = sessionWindowSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function hit(pct: number | null): boolean | null {
  if (pct === null) {
    return null;
  }
  return pct > 0;
}

function cleanName(name: string | null, symbol: string): string | null {
  const trimmed = text(name);
  if (trimmed === null || trimmed.toUpperCase() === symbol) {
    return null;
  }
  return trimmed;
}

function isOtc(info: TickerDetailInput["info"]): boolean {
  if (info === null) {
    return false;
  }
  if ((info.sector ?? "").trim().toUpperCase() === "OTC") {
    return true;
  }
  return info.flags.some((flag) => flag.trim().toUpperCase().startsWith("OTC"));
}

function pctChange(from: number, to: number): number | null {
  if (from === 0) {
    return null;
  }
  return ((to - from) / from) * 100;
}

/**
 * Last price and the close it should be measured against.
 * A quote from a later ET session uses the newest daily close as the prior.
 * A quote from the same session uses the previous daily close.
 * A quote from an earlier session is ignored in favor of the newer bar.
 */
function sessionPrice(
  daily: readonly TickerBarPoint[],
  quoteLast: number | null,
  quoteTime: Date | null,
): { last: number | null; priorClose: number | null; usedQuote: boolean; quoteApplied: boolean } {
  const newest = daily.length > 0 ? (daily[daily.length - 1] ?? null) : null;
  const previous = daily.length > 1 ? (daily[daily.length - 2] ?? null) : null;
  if (newest === null) {
    return {
      last: quoteLast,
      priorClose: null,
      usedQuote: quoteLast !== null && quoteTime !== null,
      quoteApplied: quoteLast !== null || quoteTime !== null,
    };
  }
  if (quoteTime === null) {
    return { last: newest.close, priorClose: previous?.close ?? null, usedQuote: false, quoteApplied: false };
  }
  const quoteSession = getBarTradingDate(quoteTime);
  if (quoteSession < newest.trading_date) {
    return { last: newest.close, priorClose: previous?.close ?? null, usedQuote: false, quoteApplied: false };
  }
  if (quoteSession > newest.trading_date) {
    return {
      last: quoteLast ?? newest.close,
      priorClose: quoteLast !== null ? newest.close : (previous?.close ?? null),
      usedQuote: quoteLast !== null,
      quoteApplied: true,
    };
  }
  return {
    last: quoteLast ?? newest.close,
    priorClose: previous?.close ?? null,
    usedQuote: quoteLast !== null,
    quoteApplied: true,
  };
}

type MarkerSets = {
  entryDates: Set<string>;
  reportDates: Set<string>;
};

function markerFor(tradingDate: string, markers: MarkerSets): TickerBarPoint["pick_marker"] {
  if (markers.entryDates.has(tradingDate)) {
    return "entry";
  }
  if (markers.reportDates.has(tradingDate)) {
    return "report";
  }
  return null;
}

function toBarPoints(rowsNewestFirst: readonly TickerBarInput[], markers: MarkerSets): TickerBarPoint[] {
  const points: TickerBarPoint[] = [];
  const seenDates = new Set<string>();
  for (const row of chronologicalFromNewestFirst(rowsNewestFirst)) {
    const when = asDate(row.barTimeUtc);
    const open = finiteOrNull(row.open);
    const high = finiteOrNull(row.high);
    const low = finiteOrNull(row.low);
    const close = finiteOrNull(row.close);
    const volume = finiteOrNull(row.volume);
    if (when === null || open === null || high === null || low === null || close === null || volume === null) {
      continue;
    }
    const tradingDate = getBarTradingDate(when);
    let pickMarker = markerFor(tradingDate, markers);
    if (pickMarker !== null) {
      if (seenDates.has(tradingDate)) {
        pickMarker = null;
      } else {
        seenDates.add(tradingDate);
      }
    }
    points.push({
      time_utc: toUtcIso(when),
      trading_date: tradingDate,
      open,
      high,
      low,
      close,
      volume,
      vwap: finiteOrNull(row.vwap),
      pick_marker: pickMarker,
    });
  }
  return points;
}

function firstFinite(current: number | null, next: unknown): number | null {
  if (current !== null) {
    return current;
  }
  return finiteOrNull(next);
}

/**
 * Build the ticker payload from rows the desk already stored.
 * Returns null when nothing is stored for the symbol.
 */
export function assembleTickerDetail(input: TickerDetailInput): TickerDetailResponse | null {
  const realReports = input.reports.filter(
    (report) =>
      !isFixtureCandidate({
        ticker: report.ticker,
        model_provider: report.modelProvider,
      }),
  );
  const fixtureIds = new Set(
    input.reports
      .filter((report) =>
        isFixtureCandidate({
          ticker: report.ticker,
          model_provider: report.modelProvider,
        }),
      )
      .map((report) => report.id),
  );
  const realGradings = input.gradings.filter(
    (grading) => !fixtureIds.has(grading.candidateReportId),
  );
  const reportsNewestFirst = [...realReports].sort((left, right) => {
    const leftTime = asDate(left.runAsOfUtc) ?? asDate(left.createdAtUtc);
    const rightTime = asDate(right.runAsOfUtc) ?? asDate(right.createdAtUtc);
    return (rightTime?.getTime() ?? 0) - (leftTime?.getTime() ?? 0);
  });

  const hasStoredRow =
    input.info !== null ||
    realReports.length > 0 ||
    realGradings.length > 0 ||
    input.dailyBars.length > 0 ||
    input.intradayBars.length > 0 ||
    input.quote !== null ||
    input.news.length > 0 ||
    input.filings.length > 0;
  if (!hasStoredRow) {
    return null;
  }

  const gradingByReport = new Map(realGradings.map((grading) => [grading.candidateReportId, grading]));
  const markers: MarkerSets = { entryDates: new Set(), reportDates: new Set() };

  const picks: TickerDetailResponse["picks"] = [];
  const shownReportIds = new Set<string>();

  for (const report of reportsNewestFirst) {
    const when = asDate(report.runAsOfUtc) ?? asDate(report.createdAtUtc);
    if (when === null) {
      continue;
    }
    markers.reportDates.add(getBarTradingDate(when));
    const output = asRecord(report.outputJson);
    const catalyst = asRecord(output?.catalyst);
    const catalystAge = readCatalystAge(output, toUtcIso(when));
    const grading = gradingByReport.get(report.id);
    shownReportIds.add(report.id);
    picks.push({
      id: report.id,
      research_run_id: report.researchRunId,
      agent_name: report.agentName,
      report_date_utc: toUtcIso(when),
      session_window: readSession(report.runSessionWindow),
      direction: readDirection(output?.direction),
      setup_type: text(output?.setup_type),
      catalyst_summary: text(catalyst?.summary),
      catalyst_event_at: catalystAge?.eventAtUtc ?? null,
      catalyst_event_source_url: catalystAge?.eventSourceUrl ?? null,
      catalyst_event_basis: catalystAge?.eventBasis ?? null,
      catalyst_age_sessions: catalystAge?.ageSessions ?? null,
      catalyst_freshness: catalystAge?.freshness ?? null,
      catalyst_age_label: catalystAge?.label ?? null,
      why_not_to_trade: text(output?.why_not_to_trade),
      verified_facts: stringList(output?.verified_facts),
      confidence_score: intOrNull(report.confidenceScore),
      grading: grading ? toGrading(grading, markers) : null,
    });
  }

  for (const grading of realGradings) {
    if (shownReportIds.has(grading.candidateReportId)) {
      continue;
    }
    const when = asDate(grading.reportDateUtc);
    const mapped = toGrading(grading, markers);
    if (when === null || mapped === null) {
      continue;
    }
    markers.reportDates.add(getBarTradingDate(when));
    picks.push({
      id: grading.id,
      research_run_id: null,
      agent_name: null,
      report_date_utc: toUtcIso(when),
      session_window: null,
      direction: readDirection(grading.direction),
      setup_type: text(grading.setupType),
      catalyst_summary: null,
      why_not_to_trade: null,
      verified_facts: [],
      confidence_score: intOrNull(grading.confidenceScore),
      grading: mapped,
    });
  }

  picks.sort((left, right) => (left.report_date_utc < right.report_date_utc ? 1 : left.report_date_utc > right.report_date_utc ? -1 : 0));

  let marketCap: number | null = null;
  let relativeVolume: number | null = null;
  let reportDollarVolume: number | null = null;
  let reportLast: number | null = null;
  let reportDayChange: number | null = null;
  let shortInterest: number | null = null;
  let daysToCover: number | null = null;
  let sharesTrend: string | null = null;
  let reportCompanyName: string | null = null;
  let reportSector: string | null = null;

  for (const report of reportsNewestFirst) {
    const output = asRecord(report.outputJson);
    if (output === null) {
      continue;
    }
    reportCompanyName = reportCompanyName ?? text(output.company_name);
    reportSector = reportSector ?? text(report.sector);
    const market = asRecord(output.market_data);
    if (market !== null) {
      marketCap = firstFinite(marketCap, market.market_cap);
      relativeVolume = firstFinite(relativeVolume, market.relative_volume);
      reportDollarVolume = firstFinite(reportDollarVolume, market.average_dollar_volume_20d);
      reportLast = firstFinite(reportLast, market.last);
      reportDayChange = firstFinite(reportDayChange, market.day_change_pct);
    }
    const shortContext = asRecord(output.short_interest_context);
    if (shortContext !== null) {
      shortInterest = firstFinite(shortInterest, shortContext.short_interest_pct_float);
      daysToCover = firstFinite(daysToCover, shortContext.days_to_cover);
    }
    const trend = text(asRecord(output.financial_snapshot)?.shares_outstanding_trend);
    if (sharesTrend === null && trend !== null) {
      sharesTrend = trend;
    }
  }

  const daily = toBarPoints(input.dailyBars, markers);
  const intraday = toBarPoints(input.intradayBars, markers);
  const newestDaily = daily.length > 0 ? (daily[daily.length - 1] ?? null) : null;
  const quoteLast = finiteOrNull(input.quote?.last);
  const quoteTime = asDate(input.quote?.quoteTimeUtc ?? null);
  const reference = sessionPrice(daily, quoteLast, quoteTime);
  const last = reference.last ?? finiteOrNull(input.info?.lastPrice) ?? reportLast;
  const priorClose = reference.priorClose;

  let dayChange: number | null = null;
  let dayChangeSource: TickerDetailResponse["price"]["day_change_source"] = null;
  if (last !== null && priorClose !== null) {
    dayChange = pctChange(priorClose, last);
    dayChangeSource = dayChange === null ? null : "prior_daily_close";
  } else if (reportDayChange !== null) {
    dayChange = reportDayChange;
    dayChangeSource = "latest_report";
  }

  const asOf = reference.usedQuote ? quoteTime : newestDaily ? asDate(newestDaily.time_utc) : null;
  const count = intOrNull(input.scorecard?.count);
  const scorecard =
    input.scorecard === null || count === null || count < 0
      ? null
      : {
          picks_count: count,
          day1_hit_rate: finiteOrNull(input.scorecard.day1HitRate),
          day1_avg_return: finiteOrNull(input.scorecard.day1AvgReturn),
          day5_hit_rate: finiteOrNull(input.scorecard.day5HitRate),
          day5_avg_return: finiteOrNull(input.scorecard.day5AvgReturn),
        };

  const news: TickerDetailResponse["news"] = [];
  for (const item of input.news) {
    const published = asDate(item.publishedAtUtc);
    const headline = text(item.headline);
    const url = text(item.url);
    if (published === null || headline === null || url === null) {
      continue;
    }
    news.push({
      id: item.id,
      headline,
      url,
      published_at_utc: toUtcIso(published),
      summary: text(item.summary),
    });
  }

  const filings: TickerDetailResponse["filings"] = [];
  for (const filing of input.filings) {
    const filed = asDate(filing.filedAtUtc);
    const formType = text(filing.formType);
    const url = text(filing.documentUrl);
    const accession = text(filing.accessionNumber);
    if (filed === null || formType === null || url === null || accession === null) {
      continue;
    }
    filings.push({
      id: filing.id,
      form_type: formType,
      filed_at_utc: toUtcIso(filed),
      document_url: url,
      accession_number: accession,
    });
  }

  const sector = text(input.info?.sector) ?? reportSector;

  return tickerDetailResponseSchema.parse({
    symbol: input.symbol,
    company: {
      security_name: cleanName(input.info?.securityName ?? null, input.symbol) ?? cleanName(reportCompanyName, input.symbol),
      sector,
      industry_group: text(input.info?.industryGroup),
      otc: isOtc(input.info) || sector?.toUpperCase() === "OTC",
    },
    price: {
      last,
      bid: reference.quoteApplied ? finiteOrNull(input.quote?.bid) : null,
      ask: reference.quoteApplied ? finiteOrNull(input.quote?.ask) : null,
      quote_time_utc: reference.quoteApplied && quoteTime ? toUtcIso(quoteTime) : null,
      day_change_pct: dayChange,
      day_change_source: dayChangeSource,
      as_of_utc: asOf ? toUtcIso(asOf) : null,
    },
    stats: {
      market_cap: marketCap,
      float_shares: null,
      latest_volume: newestDaily?.volume ?? null,
      avg_dollar_volume_20d: finiteOrNull(input.info?.avgDollarVolume20d) ?? reportDollarVolume,
      relative_volume: relativeVolume,
      short_interest_pct_float: shortInterest,
      days_to_cover: daysToCover,
      shares_outstanding_trend: sharesTrend,
    },
    scorecard,
    picks,
    daily_bars: daily,
    intraday_bars: intraday,
    news,
    filings,
  });
}

function toGrading(
  grading: TickerDetailInput["gradings"][number],
  markers: MarkerSets,
): TickerDetailResponse["picks"][number]["grading"] {
  const direction = text(grading.direction);
  const setupType = text(grading.setupType);
  if (direction === null || setupType === null) {
    return null;
  }
  const entryDate = asDate(grading.entryDateUtc);
  if (entryDate !== null) {
    markers.entryDates.add(getBarTradingDate(entryDate));
  }
  const day1 = finiteOrNull(grading.day1ReturnPct);
  const day5 = finiteOrNull(grading.day5ReturnPct);
  return {
    direction,
    setup_type: setupType,
    entry_price: finiteOrNull(grading.entryPrice),
    entry_date_utc: entryDate ? toUtcIso(entryDate) : null,
    day1_return_pct: day1,
    day1_hit: hit(day1),
    day5_return_pct: day5,
    day5_hit: hit(day5),
  };
}

export async function loadTickerDetail(symbol: string): Promise<TickerDetailResponse | null> {
  const [info, reports, gradings, scorecard, dailyBars, intradayBars, quote, news, filings] =
    await Promise.all([
      getTickerInfo(symbol),
      getCandidateReportsByTicker(symbol),
      getPickGradingsByTicker(symbol),
      getTickerScorecardStats(symbol),
      getMarketBarsForTicker({ ticker: symbol, timeframe: "1Day", limit: 90 }),
      getIntradayBarsForTicker(symbol),
      getMarketQuoteBySymbol(symbol),
      getNewsForTicker(symbol, 20),
      getSecFilingsForTicker(symbol),
    ]);

  return assembleTickerDetail({
    symbol,
    info,
    reports,
    gradings,
    scorecard,
    dailyBars,
    intradayBars,
    quote,
    news,
    filings,
  });
}
