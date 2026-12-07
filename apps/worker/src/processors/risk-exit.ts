/**
 * Optional trailing-stop risk-managed exit for a graded pick (TRAILING_STOP_ENABLED, default on).
 *
 * Additive and research-only: it fills the risk_exit_* columns and never changes the day-1 and day-5 returns, hit
 * rates, scoring or which picks are published. The desk places no orders. See packages/scoring/src/trailing-stop.ts
 * for the stop rules, which follow the verified timing study (PR #102).
 */

import { listMarketBars, type PickRiskExit } from "@mrd/db";
import {
  computeAtrFraction,
  evaluateTrailingStop,
  readTrailingStopConfig,
  TRAILING_STOP_ATR_LOOKBACK,
  type StopBar,
  type TrailingStopConfig,
} from "@mrd/scoring";
import { ensureEnvLoaded } from "@mrd/shared";

const DAY_MS = 86_400_000;
/** Calendar days of history to fetch so at least 14 sessions exist before entry, holidays included. */
const ATR_FETCH_DAYS = 28;

type DailyBar = {
  barTimeUtc: Date;
  open: number;
  high: number;
  low: number;
  close: number;
};

export function loadTrailingStopConfig(
  env: NodeJS.ProcessEnv = process.env,
): TrailingStopConfig {
  ensureEnvLoaded();
  return readTrailingStopConfig(env);
}

export function riskExitConfigLabel(config: TrailingStopConfig): string {
  return `atr${config.atrMult}_hold${config.maxHoldDays}`;
}

function toStopBar(bar: DailyBar): StopBar {
  return { open: bar.open, high: bar.high, low: bar.low, close: bar.close };
}

/**
 * Returns the final risk-managed exit, or undefined when the guard is off, ATR14 is unavailable, or the stop has not
 * fired and the max hold is not reached yet (the next grading pass retries because day-5 is still incomplete).
 */
export async function computePickRiskExit(input: {
  config: TrailingStopConfig;
  ticker: string;
  side: "long" | "short";
  entryPrice: number;
  entryDateUtc: Date;
  /** Daily bars from the entry session on, ascending. Index 0 is the entry session. */
  entryAlignedBars: readonly DailyBar[];
}): Promise<PickRiskExit | undefined> {
  const { config } = input;
  if (!config.enabled) {
    return undefined;
  }
  const priorBars = (await listMarketBars({
    symbol: input.ticker,
    timeframe: "1Day",
    startUtc: new Date(input.entryDateUtc.getTime() - ATR_FETCH_DAYS * DAY_MS),
    endUtc: new Date(input.entryDateUtc.getTime() - 1),
    limit: TRAILING_STOP_ATR_LOOKBACK + 10,
  })) as DailyBar[];
  const atrFraction = computeAtrFraction(priorBars.map(toStopBar));
  const result = evaluateTrailingStop({
    bars: input.entryAlignedBars.map(toStopBar),
    side: input.side,
    entryPrice: input.entryPrice,
    atrFraction,
    atrMult: config.atrMult,
    maxHoldDays: config.maxHoldDays,
  });
  if (result.status !== "exited") {
    return undefined;
  }
  const exitBar = input.entryAlignedBars[result.barIndex];
  if (exitBar === undefined) {
    return undefined;
  }
  return {
    riskExitPrice: result.exitPrice,
    riskExitDateUtc: exitBar.barTimeUtc,
    riskExitReturnPct: result.returnPct,
    riskExitReason: result.reason,
    riskExitStopPct: result.stopFraction * 100,
    riskExitConfig: riskExitConfigLabel(config),
  };
}
