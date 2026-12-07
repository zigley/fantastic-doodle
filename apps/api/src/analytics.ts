/**
 * Setup scorecard and paper-performance responses.
 * Financial scoring lives in @mrd/scoring. This module only loads graded rows
 * and validates the HTTP payload. It does not place orders.
 */

import { z } from "zod";
import {
  listGradedPicksForSetup,
  listPaperPerformanceLegs,
  listSetupScorecardAggregates,
  type GradedPickRow,
  type PaperPerformanceLegRow,
  type SetupAggregateRow,
} from "@mrd/db";
import {
  DEFAULT_PAPER_NOTIONAL,
  MIN_SETUP_EDGE_SAMPLE,
  buildPaperPerformance,
  scoreSetupEdge,
  type PaperHorizonResult as ScoredHorizon,
  type PaperLeg,
} from "@mrd/scoring";
import {
  paperPerformanceResponseSchema,
  setupPicksResponseSchema,
  setupScorecardResponseSchema,
  type PaperHorizonResult,
  type PaperPerformanceResponse,
  type SetupPicksResponse,
  type SetupScorecardResponse,
  type SetupScorecardRow,
} from "@mrd/schemas";
import { toUtcIso } from "@mrd/shared";

const rollingDaysSchema = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined || value.trim() === "") {
      return null;
    }
    return Number.parseInt(value, 10);
  })
  .pipe(z.number().int().min(1).max(3650).nullable());

export const setupListQuerySchema = z.object({
  rolling_days: rollingDaysSchema,
});

export const setupPicksQuerySchema = z.object({
  setup_type: z.string().trim().min(1).max(120),
  direction: z.string().trim().min(1).max(64),
  rolling_days: rollingDaysSchema,
  limit: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value.trim() === "") {
        return 200;
      }
      return Number.parseInt(value, 10);
    })
    .pipe(z.number().int().min(1).max(500)),
});

export const performanceQuerySchema = z.object({
  rolling_days: rollingDaysSchema,
  notional: z
    .string()
    .optional()
    .transform((value) => {
      if (value === undefined || value.trim() === "") {
        return DEFAULT_PAPER_NOTIONAL;
      }
      return Number(value);
    })
    .pipe(z.number().positive().max(1_000_000)),
});

function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function hitFlag(returnPct: number | null): boolean | null {
  if (returnPct === null) {
    return null;
  }
  return returnPct > 0;
}

export function toSetupScorecardBody(
  rows: readonly SetupAggregateRow[],
  rollingDays: number | null,
): SetupScorecardResponse {
  const items: SetupScorecardRow[] = [];
  for (const row of rows) {
    const setupType = row.setupType.trim();
    const direction = row.direction.trim();
    const count = finite(row.count);
    if (setupType.length === 0 || direction.length === 0 || count === null || count < 0) {
      continue;
    }
    const day5Count = finite(row.day5Count);
    const stats = {
      count: Math.trunc(count),
      day5Count: day5Count === null ? 0 : Math.max(0, Math.trunc(day5Count)),
      day1HitRate: finite(row.day1HitRate),
      day1AvgReturn: finite(row.day1AvgReturn),
      day5HitRate: finite(row.day5HitRate),
      day5AvgReturn: finite(row.day5AvgReturn),
    };
    const edge = scoreSetupEdge(stats);
    items.push({
      setup_type: setupType,
      direction,
      count: stats.count,
      day5_count: stats.day5Count,
      day1_hit_rate: stats.day1HitRate,
      day1_avg_return: stats.day1AvgReturn,
      day1_best: finite(row.day1Best),
      day1_worst: finite(row.day1Worst),
      day5_hit_rate: stats.day5HitRate,
      day5_avg_return: stats.day5AvgReturn,
      day5_best: finite(row.day5Best),
      day5_worst: finite(row.day5Worst),
      edge_score: edge.score,
      edge_posture: edge.posture,
    });
  }

  items.sort((left, right) => {
    if (left.edge_score === null && right.edge_score === null) {
      return right.count - left.count;
    }
    if (left.edge_score === null) {
      return 1;
    }
    if (right.edge_score === null) {
      return -1;
    }
    if (left.edge_score !== right.edge_score) {
      return right.edge_score - left.edge_score;
    }
    return right.count - left.count;
  });

  return {
    rolling_days: rollingDays,
    min_sample: MIN_SETUP_EDGE_SAMPLE,
    items,
  };
}

export function toSetupPicksBody(
  setupType: string,
  direction: string,
  rows: readonly GradedPickRow[],
): SetupPicksResponse {
  const items: SetupPicksResponse["items"] = [];
  for (const row of rows) {
    const reportDate = asDate(row.reportDateUtc);
    const entryDate = asDate(row.entryDateUtc);
    if (reportDate === null) {
      continue;
    }
    const day1 = finite(row.day1ReturnPct);
    const day5 = finite(row.day5ReturnPct);
    const riskExitDate = asDate(row.riskExitDateUtc);
    items.push({
      id: row.id,
      ticker: row.ticker,
      setup_type: row.setupType,
      direction: row.direction,
      report_date_utc: toUtcIso(reportDate),
      entry_price: finite(row.entryPrice),
      entry_date_utc: entryDate === null ? null : toUtcIso(entryDate),
      day1_return_pct: day1,
      day1_hit: hitFlag(day1),
      day5_return_pct: day5,
      day5_hit: hitFlag(day5),
      risk_exit_return_pct: finite(row.riskExitReturnPct ?? null),
      risk_exit_reason:
        row.riskExitReason === "stop" || row.riskExitReason === "max_hold" ? row.riskExitReason : null,
      risk_exit_date_utc: riskExitDate === null ? null : toUtcIso(riskExitDate),
    });
  }
  return { setup_type: setupType, direction, items };
}

function toHorizon(result: ScoredHorizon): PaperHorizonResult {
  return {
    trade_count: result.tradeCount,
    total_pnl: result.totalPnl,
    total_return_pct: result.totalReturnPct,
    win_rate: result.winRate,
    avg_win: result.avgWin,
    avg_loss: result.avgLoss,
    max_drawdown: result.maxDrawdown,
    max_drawdown_pct: result.maxDrawdownPct,
    points: result.points.map((point) => ({
      date_et: point.dateEt,
      cumulative_pnl: point.cumulativePnl,
      equity: point.equity,
    })),
  };
}

function toPaperLeg(row: PaperPerformanceLegRow): PaperLeg {
  return {
    direction: row.direction,
    entryPrice: finite(row.entryPrice),
    day1ExitPrice: finite(row.day1ExitPrice),
    day1ExitAtUtc: row.day1ExitDateUtc,
    day1ReturnPct: finite(row.day1ReturnPct),
    day5ExitPrice: finite(row.day5ExitPrice),
    day5ExitAtUtc: row.day5ExitDateUtc,
    day5ReturnPct: finite(row.day5ReturnPct),
  };
}

export function toPaperPerformanceBody(
  rows: readonly PaperPerformanceLegRow[],
  notional: number,
): PaperPerformanceResponse {
  const legs = rows.map(toPaperLeg);
  return {
    notional,
    paper_only: true,
    d1: toHorizon(buildPaperPerformance(legs, { notional, horizon: "d1" })),
    d5: toHorizon(buildPaperPerformance(legs, { notional, horizon: "d5" })),
  };
}

function rollingQuery(rollingDays: number | null): { rollingDays: number } | Record<string, never> {
  return rollingDays === null ? {} : { rollingDays };
}

export async function getSetupScorecard(input: {
  rollingDays: number | null;
}): Promise<SetupScorecardResponse> {
  const rows = await listSetupScorecardAggregates(rollingQuery(input.rollingDays));
  return setupScorecardResponseSchema.parse(toSetupScorecardBody(rows, input.rollingDays));
}

export async function getSetupPicks(input: {
  setupType: string;
  direction: string;
  rollingDays: number | null;
  limit: number;
}): Promise<SetupPicksResponse> {
  const rows = await listGradedPicksForSetup({
    setupType: input.setupType,
    direction: input.direction,
    ...rollingQuery(input.rollingDays),
    limit: input.limit,
  });
  return setupPicksResponseSchema.parse(
    toSetupPicksBody(input.setupType, input.direction, rows),
  );
}

export async function getPaperPerformance(input: {
  rollingDays: number | null;
  notional: number;
}): Promise<PaperPerformanceResponse> {
  const rows = await listPaperPerformanceLegs(rollingQuery(input.rollingDays));
  return paperPerformanceResponseSchema.parse(toPaperPerformanceBody(rows, input.notional));
}
