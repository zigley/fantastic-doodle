/**
 * Setup type re-weighting map for pick ranking/confidence adjustment.
 * 
 * Based on backtest of 3,189 picks from Sep 21 to Nov 27 2026:
 * - guidance_raise, earnings_beat+guidance_raise, earnings_miss: 57-59% day-1 hit (boost)
 * - gap_down shorts: 64% hit, +6% avg over 5 days (moderate boost)
 * - analyst_initiation: 36% hit, -4.6% 5d (strong penalty)
 * - pt_cut, contract_win: underperformed (penalty)
 * - downside_watch: 54.9% 5d hit +1.6% avg (slight boost for shorts)
 * - long: 46.5% -1.25% (baseline, no adjustment)
 * - upside_watch: 39.6% -2.5% (slight penalty)
 * 
 * Multipliers applied to confidence scores: 1.0 = no change, >1.0 = boost, <1.0 = penalty.
 * Missing setup types default to 1.0 (no adjustment).
 */

export type SetupWeightConfig = {
  setupTypeWeights: Record<string, number>;
  directionWeights: Record<string, number>;
  confidenceWeights: Array<{ min: number; max: number; weight: number }>;
  useLiveScorecard: boolean; // When true, derive weights from live scorecard (not implemented yet)
};

/**
 * Default setup weight configuration.
 * Edit this map to adjust pick ranking without code changes.
 */
export const DEFAULT_SETUP_WEIGHTS: SetupWeightConfig = {
  setupTypeWeights: {
    // Strong performers (boost)
    guidance_raise: 1.15,
    earnings_beat_guidance_raise: 1.15,
    earnings_miss: 1.15, // Surprisingly strong on shorts
    
    // Moderate performers (moderate boost)
    gap_down: 1.10, // For shorts
    breakout: 1.05,
    reversal: 1.05,
    
    // Underperformers (penalty)
    analyst_initiation: 0.70, // Strong underperformer
    pt_cut: 0.85,
    contract_win: 0.85,
    
    // Other common setups (slight adjustments based on historical data)
    momentum_breakout: 1.03,
    consolidation_breakout: 1.03,
    catalyst_setup: 1.00,
    technical_setup: 1.00,
    
    // Fallback
    unknown: 0.95,
  },
  
  directionWeights: {
    // Based on backtest results
    long: 1.00, // Baseline
    upside_watch: 0.95, // Slight underperformance
    downside_watch: 1.05, // Slight outperformance
    avoid: 1.05, // Also shorts, slight outperformance
  },
  
  confidenceWeights: [
    { min: 75, max: 100, weight: 1.00 }, // High confidence performed best, no adjustment needed
    { min: 60, max: 74, weight: 0.98 },
    { min: 0, max: 59, weight: 0.92 }, // Low confidence underperformed
  ],
  
  useLiveScorecard: false, // Set to true to derive from scorecard (future feature)
};

/**
 * Apply setup weights to a confidence score.
 * Returns an integer in 0-100. candidate_reports.confidence_score is an
 * INTEGER column; a fractional product (for example 65 * 0.95 * 1 * 0.98 = 60.515)
 * is rejected by Postgres and fails the sector-scout job.
 */
export function applySetupWeights(
  confidenceScore: number | null,
  setupType: string,
  direction: string,
  config: SetupWeightConfig = DEFAULT_SETUP_WEIGHTS,
): number | null {
  if (confidenceScore === null) {
    return null;
  }
  
  // Get weights
  const setupWeight = config.setupTypeWeights[setupType] ?? config.setupTypeWeights.unknown ?? 0.95;
  const directionWeight = config.directionWeights[direction] ?? 1.0;
  
  // Find confidence bucket weight
  let confidenceWeight = 1.0;
  for (const bucket of config.confidenceWeights) {
    if (confidenceScore >= bucket.min && confidenceScore <= bucket.max) {
      confidenceWeight = bucket.weight;
      break;
    }
  }
  
  // Apply all weights multiplicatively, then store an integer 0-100.
  const adjustedScore = confidenceScore * setupWeight * directionWeight * confidenceWeight;
  
  return Math.round(Math.max(0, Math.min(100, adjustedScore)));
}

/**
 * Get a human-readable explanation of weight adjustments.
 */
export function explainWeightAdjustment(
  originalScore: number | null,
  setupType: string,
  direction: string,
  config: SetupWeightConfig = DEFAULT_SETUP_WEIGHTS,
): string {
  if (originalScore === null) {
    return "No confidence score available";
  }
  
  const adjustedScore = applySetupWeights(originalScore, setupType, direction, config);
  if (adjustedScore === null) {
    return "Weight adjustment failed";
  }
  
  const setupWeight = config.setupTypeWeights[setupType] ?? config.setupTypeWeights.unknown ?? 0.95;
  const directionWeight = config.directionWeights[direction] ?? 1.0;
  
  let confidenceWeight = 1.0;
  for (const bucket of config.confidenceWeights) {
    if (originalScore >= bucket.min && originalScore <= bucket.max) {
      confidenceWeight = bucket.weight;
      break;
    }
  }
  
  const totalWeight = setupWeight * directionWeight * confidenceWeight;
  const change = adjustedScore - originalScore;
  
  if (Math.abs(change) < 0.5) {
    return `${originalScore.toFixed(1)} → ${adjustedScore.toFixed(1)} (no significant adjustment)`;
  }
  
  return `${originalScore.toFixed(1)} → ${adjustedScore.toFixed(1)} (${change >= 0 ? "+" : ""}${change.toFixed(1)} pts, weight: ${totalWeight.toFixed(2)}x)`;
}
