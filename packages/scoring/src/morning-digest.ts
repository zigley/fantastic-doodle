/**
 * Morning digest assembly. Ranks stored scout packets, daily bars, and graded
 * setup stats. It does not place orders, send mail, or invent missing scores.
 */

import { getBarTradingDate, isFixtureCandidate, toUtcIso } from "@mrd/shared";
import { readCatalystAge, type CatalystFreshness, type StoredCatalystAge } from "./catalyst-age.js";
import { closeToCloseChangePct } from "./price-change.js";
import { scoreSetupEdge } from "./setup-edge.js";

export const DIGEST_TOP_PICKS = 5;
export const DIGEST_TOP_MOVERS = 6;
export const DIGEST_TOP_SETUPS = 6;
export const DIGEST_NOTABLE_MOVE_PCT = 1;
export const DIGEST_SETUP_ROLLING_DAYS = 30;
export const MORNING_DIGEST_CACHE_KEY = "mrd:morning-digest:v1";
/** Friday 8:00 AM Denver must still be readable on Monday. */
export const MORNING_DIGEST_CACHE_TTL_SECONDS = 96 * 60 * 60;

const SCOUT_AGENT = "sector_scout";
const OVERNIGHT_WINDOWS = new Set(["after_close", "premarket", "overnight"]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DigestCandidateInput = {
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

export type DigestBarInput = {
  symbol: string;
  barTimeUtc: Date;
  close: number;
  volume: number | null;
};

export type DigestSetupInput = {
  setupType: string;
  direction: string;
  count: unknown;
  day5Count: unknown;
  day1HitRate: unknown;
  day1AvgReturn: unknown;
  day5HitRate: unknown;
  day5AvgReturn: unknown;
};

export type DigestNewsInput = {
  ticker: string | null;
  headline: string;
  url: string;
  publishedAtUtc: Date;
};

export type DigestWatchlistInput =
  | { available: false }
  | { available: true; tickers: readonly string[]; note: string | null };

export type MorningDigestParts = {
  asOf: Date;
  sessionDateEt: string;
  priorSessionDateEt: string;
  candidates: readonly DigestCandidateInput[];
  bars: readonly DigestBarInput[];
  setups: readonly DigestSetupInput[];
  watchlist: DigestWatchlistInput;
  news: readonly DigestNewsInput[];
};

export type MorningDigestPick = {
  ticker: string;
  company_name: string | null;
  sector: string | null;
  direction: string;
  side: "long" | "short";
  setup_type: string | null;
  confidence_score: number | null;
  catalyst_summary: string | null;
  catalyst_event_at?: string | null;
  catalyst_freshness?: CatalystFreshness | null;
  catalyst_age_label?: string | null;
  session_window: string | null;
  research_run_id: string;
  reported_at_utc: string;
  close_to_close_change_pct: number | null;
};

export type MorningDigestMover = {
  symbol: string;
  change_pct: number;
  prior_close: number;
  close: number;
  volume: number | null;
  bar_time_utc: string;
  trading_date_et: string;
};

export type MorningDigestSetup = {
  setup_type: string;
  direction: string;
  count: number;
  day1_hit_rate: number | null;
  day1_avg_return: number | null;
  day5_hit_rate: number | null;
  day5_avg_return: number | null;
  edge_score: number | null;
  edge_posture: "edge" | "weak" | "flat" | "thin";
};

export type MorningDigestCatalyst = {
  ticker: string;
  catalyst: string | null;
  source: "candidate_report" | "news" | null;
  published_at_utc: string | null;
  url: string | null;
};

export type MorningDigestBody = {
  built_at_utc: string;
  as_of_utc: string;
  session_date_et: string;
  prior_session_date_et: string;
  delivery: "dashboard_only";
  setup_rolling_days: number;
  mover_threshold_pct: number;
  longs: MorningDigestPick[];
  shorts: MorningDigestPick[];
  movers: MorningDigestMover[];
  setup_performance: MorningDigestSetup[];
  starred_catalysts: { note: string | null; tickers: MorningDigestCatalyst[] } | null;
};

type Eligible = {
  researchRunId: string;
  ticker: string;
  companyName: string | null;
  sector: string | null;
  direction: string;
  side: "long" | "short";
  setupType: string | null;
  confidenceScore: number | null;
  catalystSummary: string | null;
  catalystAge: StoredCatalystAge | null;
  sessionWindow: string | null;
  reportedAtUtc: Date;
  startedAtUtc: Date;
};

type CandidateFields = {
  direction: string | null;
  setupType: string | null;
  catalystSummary: string | null;
  catalystAge: StoredCatalystAge | null;
  companyName: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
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

function asInt(value: unknown): number | null {
  const parsed = finiteNumber(value);
  if (parsed === null || !Number.isInteger(parsed)) {
    return null;
  }
  return parsed;
}

function readCandidateDigestFields(output: unknown, referenceUtc: string): CandidateFields {
  const record = asRecord(output);
  const catalyst = asRecord(record?.catalyst);
  return {
    direction: cleanText(record?.direction),
    setupType: cleanText(record?.setup_type),
    catalystSummary: cleanText(catalyst?.summary),
    catalystAge: readCatalystAge(output, referenceUtc),
    companyName: cleanText(record?.company_name),
  };
}

function pickSide(direction: string): "long" | "short" | null {
  switch (direction) {
    case "long":
    case "upside_watch":
      return "long";
    case "short":
    case "downside_watch":
    case "avoid":
      return "short";
    default:
      return null;
  }
}

function isOvernightWindow(sessionWindow: string | null): boolean {
  if (sessionWindow === null) {
    return true;
  }
  return OVERNIGHT_WINDOWS.has(sessionWindow);
}

function inSessionRange(startedAtUtc: Date, prior: string, session: string): boolean {
  const ymd = getBarTradingDate(startedAtUtc);
  return ymd >= prior && ymd <= session;
}

function confidenceRank(value: number | null): number {
  return value === null ? Number.NEGATIVE_INFINITY : value;
}

function preferEligible(current: Eligible, next: Eligible): Eligible {
  const currentStart = current.startedAtUtc.getTime();
  const nextStart = next.startedAtUtc.getTime();
  if (nextStart !== currentStart) {
    return nextStart > currentStart ? next : current;
  }
  const currentConfidence = confidenceRank(current.confidenceScore);
  const nextConfidence = confidenceRank(next.confidenceScore);
  if (nextConfidence !== currentConfidence) {
    return nextConfidence > currentConfidence ? next : current;
  }
  return next.reportedAtUtc.getTime() >= current.reportedAtUtc.getTime() ? next : current;
}

function comparePicks(a: Eligible, b: Eligible): number {
  const left = confidenceRank(a.confidenceScore);
  const right = confidenceRank(b.confidenceScore);
  // Missing scores are both -Infinity. Subtracting those yields NaN, so compare
  // them directly and only then use the later report as the tie-break.
  if (right !== left) {
    return right > left ? 1 : -1;
  }
  return b.reportedAtUtc.getTime() - a.reportedAtUtc.getTime();
}

function toPick(row: Eligible, changeByTicker: ReadonlyMap<string, number>): MorningDigestPick {
  return {
    ticker: row.ticker,
    company_name: row.companyName,
    sector: row.sector,
    direction: row.direction,
    side: row.side,
    setup_type: row.setupType,
    confidence_score: row.confidenceScore,
    catalyst_summary: row.catalystSummary,
    catalyst_event_at: row.catalystAge?.eventAtUtc ?? null,
    catalyst_freshness: row.catalystAge?.freshness ?? null,
    catalyst_age_label: row.catalystAge?.label ?? null,
    session_window: row.sessionWindow,
    research_run_id: row.researchRunId,
    reported_at_utc: toUtcIso(row.reportedAtUtc),
    close_to_close_change_pct: changeByTicker.get(row.ticker) ?? null,
  };
}

type BarPair = {
  symbol: string;
  priorClose: number;
  close: number;
  volume: number | null;
  barTimeUtc: Date;
  tradingDateEt: string;
  changePct: number;
};

function pairBars(
  bars: readonly DigestBarInput[],
  priorSessionDateEt: string,
  sessionDateEt: string,
): BarPair[] {
  const bySymbol = new Map<string, DigestBarInput[]>();
  for (const bar of bars) {
    const symbol = bar.symbol.trim().toUpperCase();
    if (!symbol || !Number.isFinite(bar.close)) {
      continue;
    }
    if (isFixtureCandidate({ ticker: symbol, model_provider: "market" })) {
      continue;
    }
    const list = bySymbol.get(symbol) ?? [];
    list.push(bar);
    bySymbol.set(symbol, list);
  }

  const pairs: BarPair[] = [];
  for (const [symbol, list] of bySymbol) {
    const sorted = [...list].sort((a, b) => a.barTimeUtc.getTime() - b.barTimeUtc.getTime());
    const latest = sorted[sorted.length - 1];
    const prior = sorted[sorted.length - 2];
    if (!latest || !prior) {
      continue;
    }
    const tradingDateEt = getBarTradingDate(latest.barTimeUtc);
    if (tradingDateEt < priorSessionDateEt || tradingDateEt > sessionDateEt) {
      continue;
    }
    const changePct = closeToCloseChangePct(prior.close, latest.close);
    if (changePct === null) {
      continue;
    }
    const volume = latest.volume !== null && Number.isFinite(latest.volume) ? latest.volume : null;
    pairs.push({
      symbol,
      priorClose: prior.close,
      close: latest.close,
      volume,
      barTimeUtc: latest.barTimeUtc,
      tradingDateEt,
      changePct,
    });
  }
  return pairs;
}

function toSetup(row: DigestSetupInput): MorningDigestSetup | null {
  const setupType = row.setupType.trim();
  const direction = row.direction.trim();
  const count = asInt(row.count);
  const day5Count = asInt(row.day5Count);
  if (!setupType || !direction || count === null || count < 0 || day5Count === null || day5Count < 0) {
    return null;
  }
  const day1HitRate = finiteNumber(row.day1HitRate);
  const day1AvgReturn = finiteNumber(row.day1AvgReturn);
  const day5HitRate = finiteNumber(row.day5HitRate);
  const day5AvgReturn = finiteNumber(row.day5AvgReturn);
  const edge = scoreSetupEdge({
    count,
    day5Count,
    day1HitRate,
    day1AvgReturn,
    day5HitRate,
    day5AvgReturn,
  });
  return {
    setup_type: setupType,
    direction,
    count,
    day1_hit_rate: day1HitRate,
    day1_avg_return: day1AvgReturn,
    day5_hit_rate: day5HitRate,
    day5_avg_return: day5AvgReturn,
    edge_score: edge.score,
    edge_posture: edge.posture,
  };
}

function selectSetups(rows: readonly DigestSetupInput[]): MorningDigestSetup[] {
  const mapped: MorningDigestSetup[] = [];
  for (const row of rows) {
    const setup = toSetup(row);
    if (setup) {
      mapped.push(setup);
    }
  }
  const scored = mapped.filter((row) => row.edge_score !== null);
  const thin = mapped.filter((row) => row.edge_score === null);
  scored.sort((a, b) => {
    const delta = Math.abs(b.edge_score ?? 0) - Math.abs(a.edge_score ?? 0);
    if (delta !== 0) {
      return delta;
    }
    return a.setup_type.localeCompare(b.setup_type) || a.direction.localeCompare(b.direction);
  });
  if (scored.length > 0) {
    return scored.slice(0, DIGEST_TOP_SETUPS);
  }
  thin.sort((a, b) => b.count - a.count || a.setup_type.localeCompare(b.setup_type));
  return thin.slice(0, DIGEST_TOP_SETUPS);
}

function eligibleCandidates(parts: MorningDigestParts): Eligible[] {
  const byKey = new Map<string, Eligible>();
  for (const candidate of parts.candidates) {
    if (candidate.agentName !== SCOUT_AGENT) {
      continue;
    }
    const ticker = candidate.ticker.trim().toUpperCase();
    if (!ticker || !UUID_RE.test(candidate.researchRunId)) {
      continue;
    }
    if (
      isFixtureCandidate({
        ticker,
        model_provider: candidate.modelProvider,
      })
    ) {
      continue;
    }
    const sessionWindow = cleanText(candidate.sessionWindow);
    if (!isOvernightWindow(sessionWindow)) {
      continue;
    }
    if (!inSessionRange(candidate.startedAtUtc, parts.priorSessionDateEt, parts.sessionDateEt)) {
      continue;
    }
    const fields = readCandidateDigestFields(candidate.outputJson, candidate.createdAtUtc.toISOString());
    if (fields.direction === null) {
      continue;
    }
    const side = pickSide(fields.direction);
    if (side === null) {
      continue;
    }
    const confidence = asInt(candidate.confidenceScore);
    const next: Eligible = {
      researchRunId: candidate.researchRunId,
      ticker,
      companyName: fields.companyName,
      sector: cleanText(candidate.sector) ?? cleanText(candidate.runSector),
      direction: fields.direction,
      side,
      setupType: fields.setupType,
      confidenceScore: confidence,
      catalystSummary: fields.catalystSummary,
      catalystAge: fields.catalystAge,
      sessionWindow,
      reportedAtUtc: candidate.createdAtUtc,
      startedAtUtc: candidate.startedAtUtc,
    };
    const key = `${ticker}:${side}`;
    const current = byKey.get(key);
    byKey.set(key, current ? preferEligible(current, next) : next);
  }
  return [...byKey.values()];
}

function starredCatalysts(
  watchlist: DigestWatchlistInput,
  candidates: readonly Eligible[],
  news: readonly DigestNewsInput[],
): MorningDigestBody["starred_catalysts"] {
  if (!watchlist.available) {
    return null;
  }
  const headlines = [...news].sort(
    (a, b) => b.publishedAtUtc.getTime() - a.publishedAtUtc.getTime(),
  );
  const tickers = watchlist.tickers.map((ticker) => {
    const symbol = ticker.trim().toUpperCase();
    const pick = candidates.find(
      (candidate) => candidate.ticker === symbol && candidate.catalystSummary !== null,
    );
    if (pick?.catalystSummary) {
      return {
        ticker: symbol,
        catalyst: pick.catalystSummary,
        source: "candidate_report" as const,
        published_at_utc: toUtcIso(pick.reportedAtUtc),
        url: null,
      };
    }
    const item = headlines.find((row) => (row.ticker ?? "").trim().toUpperCase() === symbol);
    const headline = cleanText(item?.headline);
    if (item && headline) {
      return {
        ticker: symbol,
        catalyst: headline,
        source: "news" as const,
        published_at_utc: toUtcIso(item.publishedAtUtc),
        url: cleanText(item.url),
      };
    }
    return {
      ticker: symbol,
      catalyst: null,
      source: null,
      published_at_utc: null,
      url: null,
    };
  });
  return { note: watchlist.note, tickers };
}

export function assembleMorningDigest(parts: MorningDigestParts): MorningDigestBody {
  const eligible = eligibleCandidates(parts);
  const pairs = pairBars(parts.bars, parts.priorSessionDateEt, parts.sessionDateEt);
  const changeByTicker = new Map(pairs.map((pair) => [pair.symbol, pair.changePct]));
  const longs = eligible
    .filter((row) => row.side === "long")
    .sort(comparePicks)
    .slice(0, DIGEST_TOP_PICKS)
    .map((row) => toPick(row, changeByTicker));
  const shorts = eligible
    .filter((row) => row.side === "short")
    .sort(comparePicks)
    .slice(0, DIGEST_TOP_PICKS)
    .map((row) => toPick(row, changeByTicker));
  const movers = pairs
    .filter((pair) => Math.abs(pair.changePct) >= DIGEST_NOTABLE_MOVE_PCT)
    .sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct) || a.symbol.localeCompare(b.symbol))
    .slice(0, DIGEST_TOP_MOVERS)
    .map((pair) => ({
      symbol: pair.symbol,
      change_pct: pair.changePct,
      prior_close: pair.priorClose,
      close: pair.close,
      volume: pair.volume,
      bar_time_utc: toUtcIso(pair.barTimeUtc),
      trading_date_et: pair.tradingDateEt,
    }));

  return {
    built_at_utc: toUtcIso(parts.asOf),
    as_of_utc: toUtcIso(parts.asOf),
    session_date_et: parts.sessionDateEt,
    prior_session_date_et: parts.priorSessionDateEt,
    delivery: "dashboard_only",
    setup_rolling_days: DIGEST_SETUP_ROLLING_DAYS,
    mover_threshold_pct: DIGEST_NOTABLE_MOVE_PCT,
    longs,
    shorts,
    movers,
    setup_performance: selectSetups(parts.setups),
    starred_catalysts: starredCatalysts(parts.watchlist, eligible, parts.news),
  };
}
