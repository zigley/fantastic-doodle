/**
 * Small-gap forward test: log each graded pick's entry gap. DATA COLLECTION ONLY.
 *
 *   entry gap = (entry-day open - prior session close) / prior session close, in percent
 *   small_gap = abs(entry gap) < 1
 *
 * The prior close comes from the desk's own stored Alpaca 1Day bars, the same bars grading uses, so no vendor
 * call or spend is involved. The prior session must be the exchange-calendar session right before the entry
 * session; if that bar is not stored the gap stays NULL (never guessed from an older bar) and is retried later.
 * Nothing here changes grading, scoring, ranking, confidence, or which picks are shown.
 */

import {
  listGradingsNeedingEntryGap,
  listMarketBars,
  updatePickGradingEntryGap,
  type PickEntryGap,
} from "@mrd/db";
import { entryGapPct, isSmallGap } from "@mrd/scoring";
import { getBarTradingDate, previousTradingDateET } from "@mrd/shared";

const DAY_MS = 86_400_000;

type Bar = { barTimeUtc: Date; close: number };

/** Entry gap for a pick, or null when the immediately preceding session's bar is not stored. */
export async function computeEntryGap(input: {
  ticker: string;
  entryPrice: number;
  entryDateUtc: Date;
}): Promise<PickEntryGap | null> {
  const entryDateEt = getBarTradingDate(input.entryDateUtc);
  const priorDateEt = previousTradingDateET(entryDateEt);
  const bars = (await listMarketBars({
    symbol: input.ticker,
    timeframe: "1Day",
    startUtc: new Date(input.entryDateUtc.getTime() - 10 * DAY_MS),
    endUtc: new Date(input.entryDateUtc.getTime() - 1),
    limit: 20,
  })) as Bar[];
  const prior = bars.find((bar) => getBarTradingDate(bar.barTimeUtc) === priorDateEt);
  if (prior === undefined) {
    return null;
  }
  const gap = entryGapPct(prior.close, input.entryPrice);
  if (gap === null) {
    return null;
  }
  return { entryGapPct: gap, smallGap: isSmallGap(gap) };
}

/**
 * Fill the entry gap for graded rows that do not have it yet, from stored bars only.
 * Safe to run any time; only touches entry_gap_pct and small_gap.
 */
export async function backfillEntryGap(params: {
  limit?: number;
  log?: (message: string) => void;
} = {}): Promise<{ examined: number; filled: number; noPriorBar: number; failed: number }> {
  const log = params.log ?? (() => undefined);
  const rows = await listGradingsNeedingEntryGap(params.limit ?? 1000);
  let filled = 0;
  let noPriorBar = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const gap = await computeEntryGap(row);
      if (gap === null) {
        noPriorBar += 1;
        continue;
      }
      await updatePickGradingEntryGap(row.id, gap);
      filled += 1;
    } catch (error) {
      failed += 1;
      log(`entry gap failed for ${row.ticker}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { examined: rows.length, filled, noPriorBar, failed };
}
