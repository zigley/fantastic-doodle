/**
 * Honest accuracy reporting for graded picks. Pure functions, no I/O.
 *
 * What it fixes versus the raw scorecard:
 * - Repeat picks (same ticker, same entry date, same side, from several runs)
 *   are counted once. About 16% of graded rows were repeats in the 2026-12-06
 *   Databento rescore, which overstated every n.
 * - Every hit rate carries a Wilson 95% interval, so a 52% rate with a wide
 *   range is not read as an edge.
 * - Excess return versus the pick's sector ETF is reported next to the raw hit
 *   rate, so a day when the whole market rose is not credited to the picks.
 *
 * It never fabricates a number: missing returns stay out of the counts.
 */

export const ACCURACY_THIN_SAMPLE = 30;

/**
 * Sector ETF used as the day-1 and day-5 benchmark. OTC has no sector ETF, so SPY. Any other
 * sector name (including legacy names and missing sectors) falls back to SPY via
 * benchmarkForSector, so no graded pick is left without a benchmark.
 */
export const SECTOR_BENCHMARK_ETF: Readonly<Record<string, string>> = {
  "Information Technology": "XLK",
  "Health Care": "XLV",
  Energy: "XLE",
  Financials: "XLF",
  Industrials: "XLI",
  "Consumer Discretionary": "XLY",
  "Small Cap": "IWM",
  OTC: "SPY",
};

/** Older or alternate sector spellings seen in stored reports, mapped to a desk sector. */
const SECTOR_ALIASES: Readonly<Record<string, string>> = {
  technology: "Information Technology",
  tech: "Information Technology",
  healthcare: "Health Care",
  "health care": "Health Care",
  financial: "Financials",
  "financial services": "Financials",
  industrial: "Industrials",
  "consumer cyclical": "Consumer Discretionary",
  "small cap": "Small Cap",
  "small-cap": "Small Cap",
  smallcap: "Small Cap",
};

export const FALLBACK_BENCHMARK_ETF = "SPY";

/** Every benchmark symbol the daily bar ingest must keep fresh. */
export const BENCHMARK_SYMBOLS: readonly string[] = [
  ...new Set([...Object.values(SECTOR_BENCHMARK_ETF), "SPY"]),
];

/** Sector ETF for a sector name; SPY when the sector is missing or has no ETF. */
export function benchmarkForSector(sector: string | null | undefined): string {
  const name = (sector ?? "").trim();
  const direct = SECTOR_BENCHMARK_ETF[name];
  if (direct !== undefined) {
    return direct;
  }
  const alias = SECTOR_ALIASES[name.toLowerCase()];
  const viaAlias = alias === undefined ? undefined : SECTOR_BENCHMARK_ETF[alias];
  return viaAlias ?? FALLBACK_BENCHMARK_ETF;
}

export type Rate = {
  n: number;
  wins: number;
  ratePct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  /** True when n is under ACCURACY_THIN_SAMPLE. Read the rate as noise. */
  thin: boolean;
  /** True when the 95% interval includes 50%, i.e. not distinguishable from a coin flip. */
  includesCoinFlip: boolean;
};

export function wilsonInterval(wins: number, n: number, z = 1.96): [number, number] | null {
  if (!Number.isFinite(wins) || !Number.isFinite(n) || n <= 0) {
    return null;
  }
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [100 * (centre - half), 100 * (centre + half)];
}

export function makeRate(wins: number, n: number): Rate {
  if (n <= 0) {
    return {
      n: 0,
      wins: 0,
      ratePct: null,
      ciLowPct: null,
      ciHighPct: null,
      thin: true,
      includesCoinFlip: true,
    };
  }
  const ci = wilsonInterval(wins, n);
  const low = ci === null ? null : round1(ci[0]);
  const high = ci === null ? null : round1(ci[1]);
  return {
    n,
    wins,
    ratePct: round1((100 * wins) / n),
    ciLowPct: low,
    ciHighPct: high,
    thin: n < ACCURACY_THIN_SAMPLE,
    includesCoinFlip: low === null || high === null ? true : low <= 50 && high >= 50,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type AccuracyPickRow = {
  ticker: string;
  sector: string | null;
  /** Graded side: long or short. */
  side: string;
  /** Entry session date, YYYY-MM-DD in ET. */
  entryDateEt: string | null;
  setupType: string;
  /** Direction-adjusted returns in percent. */
  day1ReturnPct: number | null;
  day5ReturnPct: number | null;
  /** Direction-adjusted return minus the benchmark's same-side return, percent. */
  day1ExcessPct: number | null;
  day5ExcessPct: number | null;
  /** Used to keep the earliest report when several runs picked the same name. */
  createdAtMs: number;
};

export function pickKey(row: Pick<AccuracyPickRow, "ticker" | "entryDateEt" | "side">): string | null {
  if (row.entryDateEt === null) {
    return null;
  }
  return `${row.ticker.trim().toUpperCase()}|${row.entryDateEt}|${row.side.trim().toLowerCase()}`;
}

/**
 * Keep one row per (ticker, entry date, side). Rows with the same key share the
 * same bars, so their returns are identical; the earliest report is kept.
 */
export function dedupePicks<T extends AccuracyPickRow>(rows: readonly T[]): T[] {
  const kept = new Map<string, T>();
  for (const row of rows) {
    const key = pickKey(row);
    if (key === null) {
      continue;
    }
    const existing = kept.get(key);
    if (existing === undefined || row.createdAtMs < existing.createdAtMs) {
      kept.set(key, row);
    }
  }
  return [...kept.values()];
}

function hits(values: ReadonlyArray<number | null>): Rate {
  let n = 0;
  let wins = 0;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) {
      continue;
    }
    n += 1;
    if (value > 0) {
      wins += 1;
    }
  }
  return makeRate(wins, n);
}

function mean(values: ReadonlyArray<number | null>): number | null {
  let sum = 0;
  let n = 0;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) {
      continue;
    }
    sum += value;
    n += 1;
  }
  return n === 0 ? null : round2(sum / n);
}

export type HorizonSummary = {
  /** Raw right-direction rate: direction-adjusted return above zero. */
  hit: Rate;
  avgReturnPct: number | null;
  /** Share of picks that beat their sector ETF (excess return above zero). */
  hitVsEtf: Rate;
  avgExcessPct: number | null;
};

export function summarizeHorizon(
  returns: ReadonlyArray<number | null>,
  excess: ReadonlyArray<number | null>,
): HorizonSummary {
  return {
    hit: hits(returns),
    avgReturnPct: mean(returns),
    hitVsEtf: hits(excess),
    avgExcessPct: mean(excess),
  };
}

export type GroupSummary = {
  label: string;
  /** Graded rows before dedupe. */
  rawRows: number;
  /** Unique (ticker, entry date, side) picks. */
  uniquePicks: number;
  day1: HorizonSummary;
  day5: HorizonSummary;
};

export function summarizeGroup(label: string, rawRows: number, unique: readonly AccuracyPickRow[]): GroupSummary {
  return {
    label,
    rawRows,
    uniquePicks: unique.length,
    day1: summarizeHorizon(
      unique.map((r) => r.day1ReturnPct),
      unique.map((r) => r.day1ExcessPct),
    ),
    day5: summarizeHorizon(
      unique.map((r) => r.day5ReturnPct),
      unique.map((r) => r.day5ExcessPct),
    ),
  };
}

export type AccuracyReport = {
  generatedFor: { rollingDays: number | null };
  overall: GroupSummary;
  bySector: GroupSummary[];
};

export function buildAccuracyReport(
  rows: readonly AccuracyPickRow[],
  options: { rollingDays?: number | null } = {},
): AccuracyReport {
  const unique = dedupePicks(rows.filter((row) => row.day1ReturnPct !== null));
  const overall = summarizeGroup("All sectors", rows.filter((r) => r.day1ReturnPct !== null).length, unique);

  const rawBySector = new Map<string, number>();
  for (const row of rows) {
    if (row.day1ReturnPct === null) continue;
    const key = row.sector?.trim() || "(no sector)";
    rawBySector.set(key, (rawBySector.get(key) ?? 0) + 1);
  }
  const uniqueBySector = new Map<string, AccuracyPickRow[]>();
  for (const row of unique) {
    const key = row.sector?.trim() || "(no sector)";
    const list = uniqueBySector.get(key) ?? [];
    list.push(row);
    uniqueBySector.set(key, list);
  }
  const bySector = [...rawBySector.keys()]
    .sort((a, b) => a.localeCompare(b))
    .map((sector) => summarizeGroup(sector, rawBySector.get(sector) ?? 0, uniqueBySector.get(sector) ?? []));

  return {
    generatedFor: { rollingDays: options.rollingDays ?? null },
    overall,
    bySector,
  };
}

/** Direction-adjusted pick return minus the benchmark's same-side return (percent). */
export function excessReturnPct(
  side: "long" | "short",
  pickReturnPct: number | null,
  benchmarkLongReturnPct: number | null,
): number | null {
  if (pickReturnPct === null || benchmarkLongReturnPct === null) {
    return null;
  }
  if (!Number.isFinite(pickReturnPct) || !Number.isFinite(benchmarkLongReturnPct)) {
    return null;
  }
  return pickReturnPct - (side === "long" ? 1 : -1) * benchmarkLongReturnPct;
}
