/**
 * Deterministic past-pick measurement from stored trade plans and daily bars.
 * Never fabricates a return: missing bars or entry zones are
 * INSUFFICIENT_EVIDENCE, and non-eligible classifications are NO_TRADE.
 * Do not substitute 0 for a missing average.
 */

import { getBarTradingDate } from "@mrd/shared";

export const PICK_OUTCOME_STATUSES = [
  "measured",
  "INSUFFICIENT_EVIDENCE",
  "NO_TRADE",
] as const;
export type PickOutcomeStatus = (typeof PICK_OUTCOME_STATUSES)[number];

export type PickIntent = "long" | "short" | "no_trade";

export type DailyBarSnapshot = {
  close: number;
  high: number;
  low: number;
  barTimeUtc: Date;
};

export type PickOutcome = {
  status: PickOutcomeStatus;
  reason: string;
  entryReference: number | null;
  lastClose: number | null;
  lastBarUtc: Date | null;
  sessionsObserved: number | null;
  returnPct: number | null;
  target1Touched: boolean | null;
  stopTouched: boolean | null;
};

export type PickOutcomeSummary = {
  planCount: number;
  measuredCount: number;
  insufficientEvidenceCount: number;
  noTradeCount: number;
  averageMeasuredReturnPct: number | null;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeClassification(value: string): string {
  return value.trim().toUpperCase().replace(/-/g, "_");
}

export function pickIntent(classification: string): PickIntent {
  const normalized = normalizeClassification(classification);
  if (normalized === "ELIGIBLE_LONG") {
    return "long";
  }
  if (normalized === "ELIGIBLE_BEAR_WATCH") {
    return "short";
  }
  return "no_trade";
}

export function pickCutoffUtc(planCreatedAtUtc: Date, runAsOfUtc: Date): Date {
  return planCreatedAtUtc.getTime() > runAsOfUtc.getTime()
    ? planCreatedAtUtc
    : runAsOfUtc;
}

export function barsAfterCutoff(
  bars: readonly DailyBarSnapshot[],
  cutoffUtc: Date,
): DailyBarSnapshot[] {
  const cutoffSession = getBarTradingDate(cutoffUtc);
  return bars.filter(
    (bar) => getBarTradingDate(bar.barTimeUtc) >= cutoffSession,
  );
}

export function entryReferencePrice(
  low: number | null,
  high: number | null,
): number | null {
  const lowOk = typeof low === "number" && Number.isFinite(low) && low > 0;
  const highOk = typeof high === "number" && Number.isFinite(high) && high > 0;
  if (lowOk && highOk) {
    return (low + high) / 2;
  }
  if (lowOk) {
    return low;
  }
  if (highOk) {
    return high;
  }
  return null;
}

function usableBars(bars: readonly DailyBarSnapshot[]): DailyBarSnapshot[] {
  return bars
    .filter(
      (bar) =>
        Number.isFinite(bar.close) &&
        Number.isFinite(bar.high) &&
        Number.isFinite(bar.low) &&
        bar.close > 0,
    )
    .slice()
    .sort((a, b) => a.barTimeUtc.getTime() - b.barTimeUtc.getTime());
}

function emptyOutcome(
  status: Exclude<PickOutcomeStatus, "measured">,
  reason: string,
  extras: Pick<
    PickOutcome,
    "entryReference" | "lastClose" | "lastBarUtc" | "sessionsObserved"
  > = {
    entryReference: null,
    lastClose: null,
    lastBarUtc: null,
    sessionsObserved: null,
  },
): PickOutcome {
  return {
    status,
    reason,
    entryReference: extras.entryReference,
    lastClose: extras.lastClose,
    lastBarUtc: extras.lastBarUtc,
    sessionsObserved: extras.sessionsObserved,
    returnPct: null,
    target1Touched: null,
    stopTouched: null,
  };
}

export function measurePickOutcome(input: {
  classification: string;
  entryLow: number | null;
  entryHigh: number | null;
  stopPrice: number | null;
  target1: number | null;
  barsAfterPlan: readonly DailyBarSnapshot[];
}): PickOutcome {
  const intent = pickIntent(input.classification);
  if (intent === "no_trade") {
    return emptyOutcome(
      "NO_TRADE",
      "Classification is not an eligible pick.",
    );
  }

  const bars = usableBars(input.barsAfterPlan);
  const last = bars[bars.length - 1];
  const lastClose = last ? last.close : null;
  const lastBarUtc = last ? last.barTimeUtc : null;
  const sessionsObserved = bars.length;

  if (bars.length === 0 || last === undefined) {
    return emptyOutcome(
      "INSUFFICIENT_EVIDENCE",
      "No stored daily bars on or after the plan session.",
      {
        entryReference: entryReferencePrice(input.entryLow, input.entryHigh),
        lastClose: null,
        lastBarUtc: null,
        sessionsObserved: 0,
      },
    );
  }

  const entry = entryReferencePrice(input.entryLow, input.entryHigh);
  if (entry === null) {
    return emptyOutcome(
      "INSUFFICIENT_EVIDENCE",
      "Plan has no entry zone to measure against.",
      {
        entryReference: null,
        lastClose,
        lastBarUtc,
        sessionsObserved,
      },
    );
  }

  const returnFraction =
    intent === "long" ? (last.close - entry) / entry : (entry - last.close) / entry;

  const target1 =
    typeof input.target1 === "number" && Number.isFinite(input.target1)
      ? input.target1
      : null;
  const stop =
    typeof input.stopPrice === "number" && Number.isFinite(input.stopPrice)
      ? input.stopPrice
      : null;

  const target1Touched =
    target1 === null
      ? null
      : bars.some((bar) =>
          intent === "long" ? bar.high >= target1 : bar.low <= target1,
        );
  const stopTouched =
    stop === null
      ? null
      : bars.some((bar) =>
          intent === "long" ? bar.low <= stop : bar.high >= stop,
        );

  return {
    status: "measured",
    reason:
      intent === "long"
        ? "Marked-to-market vs entry-zone midpoint using stored daily bars."
        : "Bear-watch marked-to-market vs entry-zone midpoint using stored daily bars (positive means the short thesis was favored).",
    entryReference: round2(entry),
    lastClose: last.close,
    lastBarUtc: last.barTimeUtc,
    sessionsObserved,
    returnPct: round2(returnFraction * 100),
    target1Touched,
    stopTouched,
  };
}

export function averageMeasuredReturnPct(
  returns: ReadonlyArray<number | null>,
): number | null {
  const measured = returns.filter(
    (value): value is number => typeof value === "number" && Number.isFinite(value),
  );
  if (measured.length === 0) {
    return null;
  }
  const sum = measured.reduce((acc, value) => acc + value, 0);
  return round2(sum / measured.length);
}

export function summarizePickOutcomes(
  statuses: ReadonlyArray<PickOutcomeStatus>,
  returns: ReadonlyArray<number | null>,
): PickOutcomeSummary {
  return {
    planCount: statuses.length,
    measuredCount: statuses.filter((status) => status === "measured").length,
    insufficientEvidenceCount: statuses.filter(
      (status) => status === "INSUFFICIENT_EVIDENCE",
    ).length,
    noTradeCount: statuses.filter((status) => status === "NO_TRADE").length,
    averageMeasuredReturnPct: averageMeasuredReturnPct(returns),
  };
}
