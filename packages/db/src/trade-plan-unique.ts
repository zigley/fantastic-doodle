export type TradePlanInsert = {
  researchRunId: string;
  ticker: string;
  classification: string;
  horizon: string;
  entryTrigger: string;
  entryLow: number | null;
  entryHigh: number | null;
  stopPrice: number | null;
  target1: number | null;
  target2: number | null;
  trailingRule: string | null;
  timeStop: string | null;
  rewardRisk: number | null;
  status: string;
  invalidationReason: string | null;
  planJson: Record<string, unknown>;
};

/**
 * Last write for a ticker wins so a caller that still has duplicates
 * cannot trip `trade_plans (research_run_id, ticker)`.
 */
export function uniqueTradePlansByTicker(
  plans: TradePlanInsert[],
): TradePlanInsert[] {
  const byTicker = new Map<string, TradePlanInsert>();
  for (const plan of plans) {
    byTicker.set(plan.ticker, plan);
  }
  return [...byTicker.values()];
}
