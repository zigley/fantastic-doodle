/**
 * Paper equity curve for graded picks.
 *
 * Each pick is an independent flat-notional position. It is entered at the
 * graded entry and closed at the day-1 or day-5 exit. Long and upside-watch
 * profit when price rises. Short, downside-watch, and avoid profit when price
 * falls. This is research math only — it never creates an order.
 *
 * Equity starts at the flat notional (a reference, not shared buying power)
 * and adds realized P&L on the Eastern Time exit session. Overlapping
 * positions are not capital-constrained. Total return is P&L divided by
 * capital deployed (trade count × notional).
 */

import { getBarTradingDate } from "@mrd/shared";

export const DEFAULT_PAPER_NOTIONAL = 1000;

export type PaperHorizon = "d1" | "d5";

export type PaperLeg = {
  direction: string;
  entryPrice: number | null;
  day1ExitPrice: number | null;
  day1ExitAtUtc: Date | string | null;
  day1ReturnPct: number | null;
  day5ExitPrice: number | null;
  day5ExitAtUtc: Date | string | null;
  day5ReturnPct: number | null;
};

export type PaperEquityPoint = {
  dateEt: string;
  cumulativePnl: number;
  equity: number;
};

export type PaperHorizonResult = {
  tradeCount: number;
  totalPnl: number;
  totalReturnPct: number | null;
  winRate: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  maxDrawdown: number | null;
  maxDrawdownPct: number | null;
  points: PaperEquityPoint[];
};

type PaperSide = "long" | "short";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function finiteOrNull(value: number | null): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function paperSide(direction: string): PaperSide | null {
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

/**
 * Direction-adjusted percent return. Null when the side is unknown or the
 * entry price cannot be a denominator.
 */
export function signedPaperReturnPct(
  entryPrice: number,
  exitPrice: number,
  direction: string,
): number | null {
  const side = paperSide(direction);
  if (side === null) {
    return null;
  }
  if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice) || entryPrice <= 0) {
    return null;
  }
  const raw = ((exitPrice - entryPrice) / entryPrice) * 100;
  return side === "short" ? -raw : raw;
}

function asDate(value: Date | string | null): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

type ClosedLeg = {
  exitAt: Date;
  returnPct: number;
};

function unexpectedHorizon(horizon: never): never {
  throw new Error(`Unexpected paper horizon ${String(horizon)}`);
}

function emptyResult(): PaperHorizonResult {
  return {
    tradeCount: 0,
    totalPnl: 0,
    totalReturnPct: null,
    winRate: null,
    avgWin: null,
    avgLoss: null,
    maxDrawdown: null,
    maxDrawdownPct: null,
    points: [],
  };
}

/**
 * Prefer a price-based signed return. When prices are missing, use the stored
 * graded return, which the grader already signed for long vs short.
 */
function horizonExit(leg: PaperLeg, horizon: PaperHorizon): {
  price: number | null;
  at: Date | string | null;
  stored: number | null;
} {
  switch (horizon) {
    case "d1":
      return {
        price: leg.day1ExitPrice,
        at: leg.day1ExitAtUtc,
        stored: leg.day1ReturnPct,
      };
    case "d5":
      return {
        price: leg.day5ExitPrice,
        at: leg.day5ExitAtUtc,
        stored: leg.day5ReturnPct,
      };
    default: {
      return unexpectedHorizon(horizon);
    }
  }
}

function resolveReturnPct(leg: PaperLeg, horizon: PaperHorizon): number | null {
  const exit = horizonExit(leg, horizon);
  const entry = finiteOrNull(leg.entryPrice);
  const exitPrice = finiteOrNull(exit.price);
  if (entry !== null && exitPrice !== null) {
    const signed = signedPaperReturnPct(entry, exitPrice, leg.direction);
    if (signed !== null) {
      return signed;
    }
  }
  return finiteOrNull(exit.stored);
}

function closeLeg(leg: PaperLeg, horizon: PaperHorizon): ClosedLeg | null {
  const exitAt = asDate(horizonExit(leg, horizon).at);
  if (exitAt === null) {
    return null;
  }
  const returnPct = resolveReturnPct(leg, horizon);
  if (returnPct === null) {
    return null;
  }
  return { exitAt, returnPct };
}

export function buildPaperPerformance(
  legs: readonly PaperLeg[],
  options: { notional: number; horizon: PaperHorizon },
): PaperHorizonResult {
  const { notional, horizon } = options;
  if (!Number.isFinite(notional) || notional <= 0) {
    throw new Error("Paper notional must be a positive number");
  }
  switch (horizon) {
    case "d1":
    case "d5":
      break;
    default: {
      unexpectedHorizon(horizon);
    }
  }

  const closed: ClosedLeg[] = [];
  for (const leg of legs) {
    const outcome = closeLeg(leg, horizon);
    if (outcome !== null) {
      closed.push(outcome);
    }
  }
  if (closed.length === 0) {
    return emptyResult();
  }

  const pnlByDate = new Map<string, number>();
  const pnls: number[] = [];
  for (const outcome of closed) {
    const pnl = (notional * outcome.returnPct) / 100;
    pnls.push(pnl);
    const dateEt = getBarTradingDate(outcome.exitAt);
    pnlByDate.set(dateEt, (pnlByDate.get(dateEt) ?? 0) + pnl);
  }

  const dates = [...pnlByDate.keys()].sort();
  let equity = notional;
  let peak = notional;
  let maxDrawdown = 0;
  const points: PaperEquityPoint[] = [];
  for (const dateEt of dates) {
    equity += pnlByDate.get(dateEt) ?? 0;
    if (equity > peak) {
      peak = equity;
    }
    const drawdown = peak - equity;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
    }
    points.push({
      dateEt,
      cumulativePnl: round2(equity - notional),
      equity: round2(equity),
    });
  }

  const totalPnl = pnls.reduce((sum, value) => sum + value, 0);
  const wins = pnls.filter((value) => value > 0);
  const losses = pnls.filter((value) => value < 0);
  const deployed = closed.length * notional;

  return {
    tradeCount: closed.length,
    totalPnl: round2(totalPnl),
    totalReturnPct: round2((totalPnl / deployed) * 100),
    winRate: round2((wins.length / closed.length) * 100),
    avgWin: wins.length === 0 ? null : round2(wins.reduce((sum, value) => sum + value, 0) / wins.length),
    avgLoss:
      losses.length === 0
        ? null
        : round2(losses.reduce((sum, value) => sum + value, 0) / losses.length),
    maxDrawdown: round2(maxDrawdown),
    maxDrawdownPct: peak > 0 ? round2((maxDrawdown / peak) * 100) : null,
    points,
  };
}
