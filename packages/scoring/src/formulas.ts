export const LONG_SCORE_WEIGHTS = {
  catalystQuality: 0.25,
  fundamentalQuality: 0.2,
  marketConfirmation: 0.2,
  technicalQuality: 0.15,
  liquidityQuality: 0.1,
  optionsConfirmation: 0.1,
} as const;

export const CRASH_SCORE_WEIGHTS = {
  debtStress: 0.25,
  financialDeterioration: 0.2,
  liquidityDilution: 0.15,
  regulatoryLegalProduct: 0.15,
  positioning: 0.15,
  negativeMarketReaction: 0.1,
} as const;

export const DEFAULT_MIN_PRICE_USD = 3;
export const DEFAULT_MIN_AVG_DOLLAR_VOLUME_20D_USD = 10_000_000;
export const DEFAULT_MIN_REWARD_RISK = 2;
export const DEFAULT_MIN_VALIDATION_AGREEMENT = 2;
export const VALIDATION_AGENTS = [
  "catalyst_verifier",
  "fundamental",
  "technical",
] as const;

export type ScoreValue = number | null | undefined;

export function isMissingScore(value: ScoreValue): boolean {
  return value === null || value === undefined || Number.isNaN(value);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export type LongScoreInputs = {
  catalystQuality: ScoreValue;
  fundamentalQuality: ScoreValue;
  marketConfirmation: ScoreValue;
  technicalQuality: ScoreValue;
  liquidityQuality: ScoreValue;
  optionsConfirmation: ScoreValue;
  riskPenalty: ScoreValue;
};

export type CrashScoreInputs = {
  debtStress: ScoreValue;
  financialDeterioration: ScoreValue;
  liquidityDilution: ScoreValue;
  regulatoryLegalProduct: ScoreValue;
  positioning: ScoreValue;
  negativeMarketReaction: ScoreValue;
};

export type ScoreResult = {
  status: "complete" | "incomplete";
  missing: string[];
  score: number | null;
};

function collectMissing(
  entries: ReadonlyArray<readonly [string, ScoreValue]>,
): string[] {
  return entries.filter(([, value]) => isMissingScore(value)).map(([name]) => name);
}

function present(value: ScoreValue): number {
  if (typeof value !== "number" || Number.isNaN(value)) {
    throw new Error("Score input was missing after completeness check");
  }
  return value;
}

export function computeLongScore(inputs: LongScoreInputs): ScoreResult {
  const missing = collectMissing([
    ["catalystQuality", inputs.catalystQuality],
    ["fundamentalQuality", inputs.fundamentalQuality],
    ["marketConfirmation", inputs.marketConfirmation],
    ["technicalQuality", inputs.technicalQuality],
    ["liquidityQuality", inputs.liquidityQuality],
    ["optionsConfirmation", inputs.optionsConfirmation],
    ["riskPenalty", inputs.riskPenalty],
  ]);
  if (missing.length > 0) {
    return { status: "incomplete", missing, score: null };
  }
  const score =
    LONG_SCORE_WEIGHTS.catalystQuality * present(inputs.catalystQuality) +
    LONG_SCORE_WEIGHTS.fundamentalQuality * present(inputs.fundamentalQuality) +
    LONG_SCORE_WEIGHTS.marketConfirmation * present(inputs.marketConfirmation) +
    LONG_SCORE_WEIGHTS.technicalQuality * present(inputs.technicalQuality) +
    LONG_SCORE_WEIGHTS.liquidityQuality * present(inputs.liquidityQuality) +
    LONG_SCORE_WEIGHTS.optionsConfirmation * present(inputs.optionsConfirmation) -
    present(inputs.riskPenalty);
  return { status: "complete", missing: [], score: round2(score) };
}

export function computeCrashScore(inputs: CrashScoreInputs): ScoreResult {
  const missing = collectMissing([
    ["debtStress", inputs.debtStress],
    ["financialDeterioration", inputs.financialDeterioration],
    ["liquidityDilution", inputs.liquidityDilution],
    ["regulatoryLegalProduct", inputs.regulatoryLegalProduct],
    ["positioning", inputs.positioning],
    ["negativeMarketReaction", inputs.negativeMarketReaction],
  ]);
  if (missing.length > 0) {
    return { status: "incomplete", missing, score: null };
  }
  const score =
    CRASH_SCORE_WEIGHTS.debtStress * present(inputs.debtStress) +
    CRASH_SCORE_WEIGHTS.financialDeterioration *
      present(inputs.financialDeterioration) +
    CRASH_SCORE_WEIGHTS.liquidityDilution * present(inputs.liquidityDilution) +
    CRASH_SCORE_WEIGHTS.regulatoryLegalProduct *
      present(inputs.regulatoryLegalProduct) +
    CRASH_SCORE_WEIGHTS.positioning * present(inputs.positioning) +
    CRASH_SCORE_WEIGHTS.negativeMarketReaction * present(inputs.negativeMarketReaction);
  return { status: "complete", missing: [], score: round2(score) };
}

export type PositionSizeInputs = {
  accountEquity: number;
  riskPerTradePct: number;
  entryPrice: number;
  invalidationStop: number;
};

export type PositionSizeResult = {
  maxDollarRisk: number;
  riskPerShare: number | null;
  maxShares: number | null;
  maxPositionNotionalUsd: number | null;
  reason: string | null;
};

export function computePositionSize(inputs: PositionSizeInputs): PositionSizeResult {
  const maxDollarRisk = inputs.accountEquity * (inputs.riskPerTradePct / 100);
  const riskPerShare = Math.abs(inputs.entryPrice - inputs.invalidationStop);
  if (!(riskPerShare > 0) || !Number.isFinite(riskPerShare)) {
    return {
      maxDollarRisk,
      riskPerShare: null,
      maxShares: null,
      maxPositionNotionalUsd: null,
      reason: "Stop distance is zero or invalid; cannot size the position.",
    };
  }
  const maxShares = Math.floor(maxDollarRisk / riskPerShare);
  return {
    maxDollarRisk,
    riskPerShare,
    maxShares,
    maxPositionNotionalUsd: maxShares * inputs.entryPrice,
    reason: null,
  };
}

export type RewardRiskInputs = {
  entry: ScoreValue;
  invalidationStop: ScoreValue;
  target: ScoreValue;
};

export type RewardRiskResult = {
  status: "complete" | "incomplete";
  missing: string[];
  rewardRisk: number | null;
};

/**
 * Reward/risk from entry, stop, and first target. Missing inputs stay missing.
 * Never substitutes 0 for a null field.
 */
export function computeRewardRisk(inputs: RewardRiskInputs): RewardRiskResult {
  const missing = collectMissing([
    ["entry", inputs.entry],
    ["invalidationStop", inputs.invalidationStop],
    ["target", inputs.target],
  ]);
  if (missing.length > 0) {
    return { status: "incomplete", missing, rewardRisk: null };
  }
  const entry = present(inputs.entry);
  const stop = present(inputs.invalidationStop);
  const target = present(inputs.target);
  const risk = Math.abs(entry - stop);
  const reward = Math.abs(target - entry);
  if (!(risk > 0) || !Number.isFinite(risk) || !Number.isFinite(reward)) {
    return {
      status: "incomplete",
      missing: ["stopDistance"],
      rewardRisk: null,
    };
  }
  return { status: "complete", missing: [], rewardRisk: round2(reward / risk) };
}
