/**
 * Optional trailing-stop risk guard for pick tracking. Research and grading only: the desk places no orders.
 *
 * Semantics follow the verified entry/exit timing study (PR #102, docs/entry-exit-timing.md), exit X2:
 *   - Stop distance = mult x ATR14, where ATR14 is the mean of (high - low) / close over the 14 sessions before
 *     entry, floored at 1% (0.01).
 *   - The stop trails the high-water mark (long) or low-water mark (short), starting at the entry price.
 *   - A bar that opens through the stop fills at its open (gap). Otherwise a bar whose range touches the stop fills
 *     at the stop level.
 *   - The mark is updated with a bar's own extreme only AFTER the stop test for that bar.
 *   - Max hold of N sessions: if never stopped, exit at the close of session N.
 *
 * Difference from the study: the study replayed one-minute bars, so its mark ratcheted inside each session. The
 * desk stores daily bars only, so here the mark moves once per session. A daily-bar stop therefore fires less often
 * and can fill differently than the minute-bar numbers in the study. Treat the display as a risk-managed exit
 * estimate, not a reproduction of the study's exact fills.
 *
 * This is a risk control, not an edge. The study found no distinguishable change in mean return.
 */

export const TRAILING_STOP_DEFAULTS = {
  enabled: true,
  atrMult: 1.0,
  maxHoldDays: 5,
} as const;

export const TRAILING_STOP_ATR_LOOKBACK = 14;
export const TRAILING_STOP_ATR_FLOOR = 0.01;

export type TrailingStopConfig = {
  enabled: boolean;
  atrMult: number;
  maxHoldDays: number;
};

export type TrailingStopEnv = {
  TRAILING_STOP_ENABLED?: string | undefined;
  TRAILING_STOP_ATR_MULT?: string | undefined;
  TRAILING_STOP_MAX_HOLD_DAYS?: string | undefined;
};

const OFF_WORDS = new Set(["false", "0", "no", "off", "disabled"]);

/**
 * TRAILING_STOP_ENABLED: unset => ON (default). Empty or whitespace => OFF. false, 0, no, off or disabled => OFF.
 * Anything else (true, 1, yes, on) => ON.
 */
export function parseTrailingStopEnabled(raw: string | undefined): boolean {
  if (raw === undefined) {
    return TRAILING_STOP_DEFAULTS.enabled;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "") {
    return false;
  }
  return !OFF_WORDS.has(normalized);
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = parsePositiveNumber(raw, fallback);
  return Number.isInteger(parsed) ? parsed : fallback;
}

export function readTrailingStopConfig(env: TrailingStopEnv): TrailingStopConfig {
  return {
    enabled: parseTrailingStopEnabled(env.TRAILING_STOP_ENABLED),
    atrMult: parsePositiveNumber(
      env.TRAILING_STOP_ATR_MULT,
      TRAILING_STOP_DEFAULTS.atrMult,
    ),
    maxHoldDays: parsePositiveInt(
      env.TRAILING_STOP_MAX_HOLD_DAYS,
      TRAILING_STOP_DEFAULTS.maxHoldDays,
    ),
  };
}

export type StopBar = { open: number; high: number; low: number; close: number };

function validBar(bar: StopBar): boolean {
  return [bar.open, bar.high, bar.low, bar.close].every(
    (v) => Number.isFinite(v) && v > 0,
  );
}

/**
 * ATR14 as a fraction of price: mean of (high - low) / close over the last 14 sessions before entry, floor 1%.
 * Returns null unless exactly 14 usable prior sessions are available (the study dropped picks without ATR14).
 */
export function computeAtrFraction(priorBars: readonly StopBar[]): number | null {
  if (priorBars.length < TRAILING_STOP_ATR_LOOKBACK) {
    return null;
  }
  const window = priorBars.slice(-TRAILING_STOP_ATR_LOOKBACK);
  if (!window.every(validBar)) {
    return null;
  }
  const mean =
    window.reduce((sum, bar) => sum + (bar.high - bar.low) / bar.close, 0) /
    window.length;
  return Math.max(mean, TRAILING_STOP_ATR_FLOOR);
}

export type RiskExitReason = "stop" | "max_hold";

export type RiskExit =
  | {
      status: "exited";
      reason: RiskExitReason;
      /** Zero-based index into the bars passed in (0 = entry session). */
      barIndex: number;
      exitPrice: number;
      returnPct: number;
      stopFraction: number;
    }
  | { status: "open"; stopFraction: number }
  | { status: "unavailable" };

/**
 * Walk the sessions from entry (bars[0] is the entry session; the pick enters at entryPrice, the entry open) and
 * return the risk-managed exit. `open` means the stop has not fired and the max hold has not been reached yet, so
 * there is no final exit.
 */
export function evaluateTrailingStop(input: {
  bars: readonly StopBar[];
  side: "long" | "short";
  entryPrice: number;
  atrFraction: number | null;
  atrMult: number;
  maxHoldDays: number;
}): RiskExit {
  const { bars, side, entryPrice, atrFraction, atrMult, maxHoldDays } = input;
  if (
    atrFraction === null ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(atrMult) ||
    atrMult <= 0 ||
    !Number.isInteger(maxHoldDays) ||
    maxHoldDays < 1
  ) {
    return { status: "unavailable" };
  }
  const t = atrMult * atrFraction;
  const sign = side === "long" ? 1 : -1;
  let mark = entryPrice;
  const lastIndex = Math.min(bars.length, maxHoldDays) - 1;
  for (let i = 0; i <= lastIndex; i += 1) {
    const bar = bars[i];
    if (bar === undefined || !validBar(bar)) {
      return { status: "unavailable" };
    }
    if (side === "long") {
      const stop = mark * (1 - t);
      if (bar.low <= stop) {
        const price = Math.min(bar.open, stop);
        return exited("stop", i, price, entryPrice, sign, t);
      }
      mark = Math.max(mark, bar.high);
    } else {
      const stop = mark * (1 + t);
      if (bar.high >= stop) {
        const price = Math.max(bar.open, stop);
        return exited("stop", i, price, entryPrice, sign, t);
      }
      mark = Math.min(mark, bar.low);
    }
  }
  if (bars.length >= maxHoldDays) {
    const last = bars[maxHoldDays - 1];
    if (last === undefined) {
      return { status: "unavailable" };
    }
    return exited("max_hold", maxHoldDays - 1, last.close, entryPrice, sign, t);
  }
  return { status: "open", stopFraction: t };
}

function exited(
  reason: RiskExitReason,
  barIndex: number,
  exitPrice: number,
  entryPrice: number,
  sign: 1 | -1,
  stopFraction: number,
): RiskExit {
  return {
    status: "exited",
    reason,
    barIndex,
    exitPrice,
    returnPct: sign * (exitPrice / entryPrice - 1) * 100,
    stopFraction,
  };
}
