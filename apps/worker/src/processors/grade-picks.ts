/**
 * Nightly pick grading: compute forward returns for all past picks.
 * Entry = open of first session after report date.
 * Exit = close at day 1 and day 5.
 * Long/upside_watch count as long; downside_watch/avoid count as short.
 * Optional additive risk-managed exit (trailing stop, TRAILING_STOP_ENABLED, default on): fills risk_exit_* columns
 * only. It never changes the day-1 and day-5 returns above.
 */

import type { Job } from "bullmq";
import {
  listMarketBars,
  listUngradedCandidateReports,
  upsertPickGrading,
  type PickEntryGap,
  type PickGradingExtras,
  type PickRiskExit,
} from "@mrd/db";
import { nextTradingDateET, getBarTradingDate } from "@mrd/shared";
import { backfillEntryGap, computeEntryGap } from "./entry-gap.js";
import { backfillPickExtras, computePickExtras } from "./pick-extras.js";
import { computePickRiskExit, loadTrailingStopConfig } from "./risk-exit.js";

export type GradePicksJob = {
  jobId: string;
  enqueuedAt: number;
  lookbackDays?: number; // How far back to grade (default 90)
};

function normalizeDirection(candidateDirection: string): "long" | "short" {
  const dir = candidateDirection.toLowerCase();
  if (dir === "long" || dir === "upside_watch") {
    return "long";
  }
  if (dir === "downside_watch" || dir === "avoid") {
    return "short";
  }
  // Fallback
  return "long";
}

function extractSetupType(outputJson: Record<string, unknown>): string {
  if (typeof outputJson.setup_type === "string") {
    return outputJson.setup_type;
  }
  return "unknown";
}

function extractDirection(outputJson: Record<string, unknown>): string {
  if (typeof outputJson.direction === "string") {
    return outputJson.direction;
  }
  return "long";
}

function calculateReturn(
  entryPrice: number,
  exitPrice: number,
  direction: "long" | "short",
): number {
  if (direction === "long") {
    return ((exitPrice - entryPrice) / entryPrice) * 100;
  }
  // Short
  return ((entryPrice - exitPrice) / entryPrice) * 100;
}

/**
 * Determines the entry session for pick grading.
 * - If report is before 9:30 AM ET market open: same trading day (or next if weekend/holiday)
 * - If report is at/after market open: next trading day
 * Uses string-based logic to avoid Date round-tripping issues.
 */
function getEntryTradingSession(reportDateUtc: Date): string {
  // Get report date and time in ET using Intl
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
  });
  const timeFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  
  const reportDateET = dateFormatter.format(reportDateUtc); // YYYY-MM-DD in ET
  const timeParts = timeFormatter.formatToParts(reportDateUtc);
  const hour = parseInt(timeParts.find(p => p.type === "hour")?.value ?? "0");
  const minute = parseInt(timeParts.find(p => p.type === "minute")?.value ?? "0");
  
  // Market opens at 9:30 AM ET
  const beforeMarketOpen = hour < 9 || (hour === 9 && minute < 30);
  
  if (beforeMarketOpen) {
    // Report before market open - enter same trading day (advancing if weekend/holiday)
    return nextTradingDateET(reportDateET, { inclusive: true });
  } else {
    // Report at/after market open - enter next trading day
    return nextTradingDateET(reportDateET, { inclusive: false });
  }
}

export async function processGradePicks(job: Job<GradePicksJob>): Promise<string> {
  const { lookbackDays = 90 } = job.data;

  console.log(`[grade-picks] Starting pick grading job, lookback=${lookbackDays} days`);

  const ungraded = await listUngradedCandidateReports(lookbackDays);
  console.log(`[grade-picks] Found ${ungraded.length} ungraded/incomplete candidate reports`);

  let graded = 0;
  let skipped = 0;
  const trailingStop = loadTrailingStopConfig();
  console.log(
    `[grade-picks] Trailing stop risk guard ${trailingStop.enabled ? `ON (${trailingStop.atrMult} x ATR14, max hold ${trailingStop.maxHoldDays} sessions)` : "OFF"}`,
  );

  for (const candidate of ungraded) {
    const ticker = candidate.ticker;
    const direction = normalizeDirection(extractDirection(candidate.outputJson));
    const setupType = extractSetupType(candidate.outputJson);
    const confidenceScore = candidate.confidenceScore;
    const reportDate = candidate.createdAtUtc;

    // Determine entry session: before 9:30 AM ET uses same day, after uses next trading day
    const entrySessionDate = getEntryTradingSession(reportDate);
    
    // Fetch bars from a few days before to ensure we have the entry session
    const startUtc = new Date(reportDate);
    startUtc.setUTCDate(startUtc.getUTCDate() - 2);
    
    const endUtc = new Date(reportDate);
    endUtc.setUTCDate(endUtc.getUTCDate() + 20);

    let bars;
    try {
      bars = await listMarketBars({
        symbol: ticker,
        timeframe: "1Day",
        startUtc,
        endUtc,
        limit: 20,
      });
    } catch (error) {
      console.warn(
        `[grade-picks] Failed to fetch bars for ${ticker}: ${error instanceof Error ? error.message : String(error)}`,
      );
      skipped++;
      continue;
    }

    if (bars.length === 0) {
      skipped++;
      continue;
    }

    // Sort bars ascending by time
    bars.sort((a, b) => a.barTimeUtc.getTime() - b.barTimeUtc.getTime());
    
    // Find the entry bar by matching ET trading date
    // getBarTradingDate converts bar UTC time to ET date correctly
    const entryBarIndex = bars.findIndex(bar => 
      getBarTradingDate(bar.barTimeUtc) === entrySessionDate
    );
    
    if (entryBarIndex === -1 || bars.length < entryBarIndex + 1) {
      skipped++;
      continue;
    }
    
    const entryAlignedBars = bars.slice(entryBarIndex);

    // Entry bar is the first bar in aligned sequence.
    // noUncheckedIndexedAccess still types [0] as possibly missing after the length check.
    const entryBar = entryAlignedBars[0];
    if (!entryBar) {
      skipped++;
      continue;
    }
    const entryPrice = entryBar.open;
    const entryDateUtc = entryBar.barTimeUtc;

    // Day 1 exit = close of entry bar
    const day1ExitPrice = entryBar.close;
    const day1ExitDateUtc = entryBar.barTimeUtc;
    const day1ReturnPct = calculateReturn(entryPrice, day1ExitPrice, direction);

    // Day 5 exit = close of 5th bar (index 4)
    let day5ExitPrice: number | null = null;
    let day5ExitDateUtc: Date | null = null;
    let day5ReturnPct: number | null = null;

    if (entryAlignedBars.length >= 5) {
      const day5Bar = entryAlignedBars[4];
      if (day5Bar) {
        day5ExitPrice = day5Bar.close;
        day5ExitDateUtc = day5Bar.barTimeUtc;
        day5ReturnPct = calculateReturn(entryPrice, day5ExitPrice, direction);
      }
    }

    // Benchmark-relative return. Never blocks grading itself.
    let extras: PickGradingExtras | undefined;
    try {
      extras = await computePickExtras({
        ticker,
        sector: candidate.sector ?? null,
        side: direction,
        entryDateUtc,
        day1ExitDateUtc,
        day5ExitDateUtc,
        day1ReturnPct,
        day5ReturnPct,
      });
    } catch (error) {
      console.warn(
        `[grade-picks] Benchmark skipped for ${ticker}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // Small-gap forward test: log the entry gap (data collection only). Never blocks grading and never alters the returns.
    let entryGap: PickEntryGap | undefined;
    try {
      entryGap =
        (await computeEntryGap({ ticker, entryPrice, entryDateUtc })) ?? undefined;
    } catch (error) {
      console.warn(
        `[grade-picks] Entry gap skipped for ${ticker}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // Optional risk-managed exit. Never blocks grading and never alters the returns above.
    let riskExit: PickRiskExit | undefined;
    try {
      riskExit = await computePickRiskExit({
        config: trailingStop,
        ticker,
        side: direction,
        entryPrice,
        entryDateUtc,
        entryAlignedBars,
      });
    } catch (error) {
      console.warn(
        `[grade-picks] Trailing stop skipped for ${ticker}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const gradingParams = {
      candidateReportId: candidate.id,
      ticker,
      direction,
      setupType,
      confidenceScore,
      reportDateUtc: reportDate,
      entryPrice,
      entryDateUtc,
      day1ExitPrice,
      day1ExitDateUtc,
      day1ReturnPct,
      day5ExitPrice,
      day5ExitDateUtc,
      day5ReturnPct,
      ...(extras === undefined ? {} : { extras }),
    };
    try {
      await upsertPickGrading({
        ...gradingParams,
        ...(riskExit === undefined ? {} : { riskExit }),
        ...(entryGap === undefined ? {} : { entryGap }),
      });
    } catch (error) {
      // If the risk_exit or entry_gap columns are not migrated yet, still save the normal grading.
      const message = String(error instanceof Error ? error.message : error);
      const optionalColumnsMissing =
        (riskExit !== undefined && message.includes("risk_exit")) ||
        (entryGap !== undefined && message.includes("entry_gap"));
      if (!optionalColumnsMissing) {
        throw error;
      }
      console.warn(`[grade-picks] optional risk_exit/entry_gap columns missing, saved grading without them for ${ticker}`);
      await upsertPickGrading(gradingParams);
    }

    graded++;
  }

  // Fill the benchmark for older graded rows that are still missing it.
  try {
    const filled = await backfillPickExtras({ log: (message) => console.warn(`[grade-picks] ${message}`) });
    if (filled.examined > 0) {
      console.log(
        `[grade-picks] Extras backfill examined ${filled.examined}: completed ${filled.completed}, retry later ${filled.stillIncomplete}, failed ${filled.failed}`,
      );
    }
  } catch (error) {
    console.warn(
      `[grade-picks] Extras backfill skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // Small-gap forward test: fill the entry gap for older graded rows from stored bars (no vendor calls).
  try {
    const filled = await backfillEntryGap({ log: (message) => console.warn(`[grade-picks] ${message}`) });
    if (filled.examined > 0) {
      console.log(
        `[grade-picks] Entry gap backfill examined ${filled.examined}: filled ${filled.filled}, no prior bar ${filled.noPriorBar}, failed ${filled.failed}`,
      );
    }
  } catch (error) {
    console.warn(
      `[grade-picks] Entry gap backfill skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const summary = `Graded ${graded} picks, skipped ${skipped} (no bars yet)`;
  console.log(`[grade-picks] ${summary}`);
  return summary;
}
