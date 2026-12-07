import type { ComputedIndicators, TechnicalTradePlan } from "@mrd/schemas";
import { computeRewardRisk } from "@mrd/scoring";

/**
 * Overwrite LLM/fixture snapshot numbers with code-computed indicators.
 * Fields this slice does not compute are set to null rather than invented.
 */
export function overlayTechnicalWithComputed(
  plan: TechnicalTradePlan,
  indicators: ComputedIndicators,
  bidAskSpreadPct: number | null,
): TechnicalTradePlan {
  const reward = computeRewardRisk({
    entry: plan.entry_plan.entry_zone_low ?? plan.entry_plan.entry_zone_high,
    invalidationStop: plan.risk_plan.invalidation_stop,
    target: plan.exit_plan.target_1,
  });

  const missingBars = indicators.bar_count === 0;
  const noTrade = missingBars
    ? [
        ...plan.no_trade_conditions,
        "No stored market bars; VWAP/ATR/relative volume are missing",
      ]
    : plan.no_trade_conditions;

  const qualityFlags = [
    ...plan.data_quality_flags,
    ...indicators.data_quality_flags,
  ];

  return {
    ...plan,
    setup_status: missingBars ? "insufficient_data" : plan.setup_status,
    data_quality_flags: [...new Set(qualityFlags)],
    market_snapshot: {
      ...plan.market_snapshot,
      last_price: indicators.last_close,
      day_change_pct: indicators.day_change_pct,
      relative_volume: indicators.relative_volume,
      avg_dollar_volume_20d: indicators.avg_dollar_volume_20d,
      bid_ask_spread_pct: bidAskSpreadPct,
      atr_14: indicators.atr_14,
      vwap: indicators.vwap,
      premarket_high: null,
      premarket_low: null,
      prior_day_high: indicators.prior_day_high,
      prior_day_low: indicators.prior_day_low,
      sector_relative_strength: null,
    },
    reward_risk_estimate: reward.rewardRisk,
    no_trade_conditions: noTrade,
  };
}
