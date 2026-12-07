/**
 * Benchmark-relative return for a graded pick.
 *
 * - Excess return = the pick's direction-adjusted return minus the same-side
 *   return of its sector ETF (SPY for OTC) over the same entry open and exit
 *   close. Uses the desk's own stored Alpaca daily bars, so it needs no extra
 *   data vendor.
 */

import {
  listGradingsNeedingExtras,
  listMarketBars,
  updatePickGradingExtras,
  type PickGradingExtras,
} from "@mrd/db";
import { benchmarkForSector, excessReturnPct } from "@mrd/scoring";
import { getBarTradingDate } from "@mrd/shared";

export const PICK_EXTRAS_VERSION = "v1";
const DAY_MS = 86_400_000;

type Bar = { barTimeUtc: Date; open: number; close: number };

export type PickExtrasInput = {
  ticker: string;
  sector: string | null;
  side: "long" | "short";
  entryDateUtc: Date;
  day1ExitDateUtc: Date | null;
  day5ExitDateUtc: Date | null;
  day1ReturnPct: number | null;
  day5ReturnPct: number | null;
};

function pctChange(from: number, to: number): number | null {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0) {
    return null;
  }
  return ((to - from) / from) * 100;
}

export async function computePickExtras(input: PickExtrasInput): Promise<PickGradingExtras> {
  const entryDateEt = getBarTradingDate(input.entryDateUtc);

  const benchmarkSymbol = benchmarkForSector(input.sector);
  let day1Benchmark: number | null = null;
  let day5Benchmark: number | null = null;
  const lastExit = input.day5ExitDateUtc ?? input.day1ExitDateUtc ?? input.entryDateUtc;
  const bars = (await listMarketBars({
    symbol: benchmarkSymbol,
    timeframe: "1Day",
    startUtc: new Date(input.entryDateUtc.getTime() - DAY_MS),
    endUtc: new Date(lastExit.getTime() + DAY_MS),
    limit: 40,
  })) as Bar[];
  const byDate = new Map(bars.map((bar) => [getBarTradingDate(bar.barTimeUtc), bar]));
  const entryBar = byDate.get(entryDateEt);
  if (entryBar !== undefined) {
    const day1Bar =
      input.day1ExitDateUtc === null ? undefined : byDate.get(getBarTradingDate(input.day1ExitDateUtc));
    const day5Bar =
      input.day5ExitDateUtc === null ? undefined : byDate.get(getBarTradingDate(input.day5ExitDateUtc));
    day1Benchmark = day1Bar === undefined ? null : pctChange(entryBar.open, day1Bar.close);
    day5Benchmark = day5Bar === undefined ? null : pctChange(entryBar.open, day5Bar.close);
  }

  const day1Excess = excessReturnPct(input.side, input.day1ReturnPct, day1Benchmark);
  const day5Excess = excessReturnPct(input.side, input.day5ReturnPct, day5Benchmark);
  // Mark complete only when the benchmark needs nothing more, so rows whose ETF bars
  // had not been ingested yet are retried instead of staying empty forever.
  const complete =
    day1Benchmark !== null && (input.day5ExitDateUtc === null || day5Benchmark !== null);

  return {
    benchmarkSymbol,
    day1BenchmarkReturnPct: day1Benchmark,
    day5BenchmarkReturnPct: day5Benchmark,
    day1ExcessPct: day1Excess,
    day5ExcessPct: day5Excess,
    extrasVersion: complete ? PICK_EXTRAS_VERSION : null,
  };
}

/**
 * Fill the benchmark for graded rows that do not have them yet.
 * Safe to run any time; only touches the benchmark columns.
 */
export async function backfillPickExtras(params: {
  limit?: number;
  log?: (message: string) => void;
} = {}): Promise<{ examined: number; completed: number; stillIncomplete: number; failed: number }> {
  const log = params.log ?? (() => undefined);
  const rows = await listGradingsNeedingExtras(params.limit ?? 1000);
  let completed = 0;
  let stillIncomplete = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const extras = await computePickExtras({
        ticker: row.ticker,
        sector: row.sector,
        side: row.direction === "short" ? "short" : "long",
        entryDateUtc: row.entryDateUtc,
        day1ExitDateUtc: row.day1ExitDateUtc,
        day5ExitDateUtc: row.day5ExitDateUtc,
        day1ReturnPct: row.day1ReturnPct,
        day5ReturnPct: row.day5ReturnPct,
      });
      await updatePickGradingExtras(row.id, extras);
      if (extras.extrasVersion === null) {
        stillIncomplete += 1;
      } else {
        completed += 1;
      }
    } catch (error) {
      failed += 1;
      log(`pick extras failed for ${row.ticker}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { examined: rows.length, completed, stillIncomplete, failed };
}
