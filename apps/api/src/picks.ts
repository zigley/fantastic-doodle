import {
  listDailyBarsForSymbolsAfter,
  listPastTradePlanRows,
  listPostTradeEvaluationsForPlanIds,
} from "@mrd/db";
import {
  pickPerformanceListResponseSchema,
  pickPerformanceSchema,
  type PickPerformance,
  type PickPerformanceListResponse,
} from "@mrd/schemas";
import {
  barsAfterCutoff,
  measurePickOutcome,
  pickCutoffUtc,
  summarizePickOutcomes,
  type DailyBarSnapshot,
} from "@mrd/scoring";
import { toUtcIso } from "@mrd/shared";

export const PAST_PICK_DATA_NOTES = [
  "Returns use stored 1Day bars from the Eastern session that contains the later of the run as-of time and the plan timestamp, then later sessions. Missing prices are INSUFFICIENT_EVIDENCE, never 0%.",
  "Post-trade evaluation jobs do not write PnL. Recorded evaluation session counts are metadata only.",
  "Classifications other than eligible long / eligible bear watch are NO_TRADE. This desk does not execute trades.",
] as const;

function earliestCutoff(
  rows: Awaited<ReturnType<typeof listPastTradePlanRows>>,
): Date | null {
  let earliest: Date | null = null;
  for (const row of rows) {
    const cutoff = pickCutoffUtc(row.plan.createdAtUtc, row.runAsOfUtc);
    if (earliest === null || cutoff.getTime() < earliest.getTime()) {
      earliest = cutoff;
    }
  }
  return earliest;
}

export function mapMeasuredPick(input: {
  tradePlanId: string;
  researchRunId: string;
  ticker: string;
  sector: string | null;
  classification: string;
  horizon: string;
  planStatus: string;
  planCreatedAtUtc: Date;
  runAsOfUtc: Date;
  entryLow: number | null;
  entryHigh: number | null;
  stopPrice: number | null;
  target1: number | null;
  rewardRisk: number | null;
  bars: readonly DailyBarSnapshot[];
  evaluationHorizonSessions: number[];
}): PickPerformance {
  const cutoff = pickCutoffUtc(input.planCreatedAtUtc, input.runAsOfUtc);
  const outcome = measurePickOutcome({
    classification: input.classification,
    entryLow: input.entryLow,
    entryHigh: input.entryHigh,
    stopPrice: input.stopPrice,
    target1: input.target1,
    barsAfterPlan: barsAfterCutoff(input.bars, cutoff),
  });

  return pickPerformanceSchema.parse({
    trade_plan_id: input.tradePlanId,
    research_run_id: input.researchRunId,
    ticker: input.ticker,
    sector: input.sector,
    classification: input.classification,
    horizon: input.horizon,
    plan_status: input.planStatus,
    plan_created_at_utc: toUtcIso(input.planCreatedAtUtc),
    run_as_of_utc: toUtcIso(input.runAsOfUtc),
    entry_low: input.entryLow,
    entry_high: input.entryHigh,
    stop_price: input.stopPrice,
    target1: input.target1,
    reward_risk: input.rewardRisk,
    outcome_status: outcome.status,
    outcome_reason: outcome.reason,
    entry_reference: outcome.entryReference,
    last_close: outcome.lastClose,
    last_bar_utc: outcome.lastBarUtc ? toUtcIso(outcome.lastBarUtc) : null,
    sessions_observed: outcome.sessionsObserved,
    return_pct: outcome.returnPct,
    target1_touched: outcome.target1Touched,
    stop_touched: outcome.stopTouched,
    evaluation_horizon_sessions: input.evaluationHorizonSessions.slice().sort((a, b) => a - b),
  });
}

export async function listPastPicks(
  limit: number,
  now = new Date(),
): Promise<PickPerformanceListResponse> {
  const rows = await listPastTradePlanRows(limit);
  const planIds = rows.map((row) => row.plan.id);
  const symbols = [
    ...new Set(
      rows.flatMap((row) => {
        const ticker = row.plan.ticker;
        const upper = ticker.toUpperCase();
        return ticker === upper ? [ticker] : [ticker, upper];
      }),
    ),
  ];
  const earliest = earliestCutoff(rows);

  const [evaluations, bars] = await Promise.all([
    listPostTradeEvaluationsForPlanIds(planIds),
    earliest
      ? listDailyBarsForSymbolsAfter(symbols, earliest)
      : Promise.resolve([]),
  ]);

  const evalsByPlan = new Map<string, number[]>();
  for (const evaluation of evaluations) {
    const list = evalsByPlan.get(evaluation.tradePlanId) ?? [];
    list.push(evaluation.sessions);
    evalsByPlan.set(evaluation.tradePlanId, list);
  }

  const barsBySymbol = new Map<string, DailyBarSnapshot[]>();
  for (const bar of bars) {
    const key = bar.symbol.toUpperCase();
    const list = barsBySymbol.get(key) ?? [];
    list.push({
      close: bar.close,
      high: bar.high,
      low: bar.low,
      barTimeUtc: bar.barTimeUtc,
    });
    barsBySymbol.set(key, list);
  }

  const items = rows.map((row) =>
    mapMeasuredPick({
      tradePlanId: row.plan.id,
      researchRunId: row.plan.researchRunId,
      ticker: row.plan.ticker,
      sector: row.runSector,
      classification: row.plan.classification,
      horizon: row.plan.horizon,
      planStatus: row.plan.status,
      planCreatedAtUtc: row.plan.createdAtUtc,
      runAsOfUtc: row.runAsOfUtc,
      entryLow: row.plan.entryLow,
      entryHigh: row.plan.entryHigh,
      stopPrice: row.plan.stopPrice,
      target1: row.plan.target1,
      rewardRisk: row.plan.rewardRisk,
      bars: barsBySymbol.get(row.plan.ticker.toUpperCase()) ?? [],
      evaluationHorizonSessions: evalsByPlan.get(row.plan.id) ?? [],
    }),
  );

  const summary = summarizePickOutcomes(
    items.map((item) => item.outcome_status),
    items.map((item) => item.return_pct),
  );

  return pickPerformanceListResponseSchema.parse({
    items,
    summary: {
      plan_count: summary.planCount,
      measured_count: summary.measuredCount,
      insufficient_evidence_count: summary.insufficientEvidenceCount,
      no_trade_count: summary.noTradeCount,
      average_measured_return_pct: summary.averageMeasuredReturnPct,
    },
    data_notes: [...PAST_PICK_DATA_NOTES],
    as_of_utc: toUtcIso(now),
  });
}
