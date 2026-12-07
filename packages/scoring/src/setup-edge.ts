/**
 * Historical setup edge from graded picks.
 *
 * Score = (hit rate − 50) + average return. Day-5 stats are used only when at
 * least MIN_SETUP_EDGE_SAMPLE picks have a day-5 exit. Otherwise day 1 is
 * used, and only when that sample is large enough. A single day-5 print does
 * not outrank a full day-1 book. A coin-flip hit rate with a flat average
 * return scores 0.
 */

export const MIN_SETUP_EDGE_SAMPLE = 5;
export const EDGE_SCORE_MIN = 5;
export const WEAK_SCORE_MAX = -5;

export type SetupEdgeStats = {
  /** Graded picks with a day-1 return. */
  count: number;
  /** Graded picks with a day-5 return. Must clear the sample gate on its own. */
  day5Count: number;
  day1HitRate: number | null;
  day1AvgReturn: number | null;
  day5HitRate: number | null;
  day5AvgReturn: number | null;
};

export type SetupEdgePosture = "edge" | "weak" | "flat" | "thin";

export type SetupEdge = {
  score: number | null;
  posture: SetupEdgePosture;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function usable(value: number | null): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sampleReady(sample: number, hitRate: number | null, avgReturn: number | null): boolean {
  return Number.isFinite(sample) && sample >= MIN_SETUP_EDGE_SAMPLE && usable(hitRate) && usable(avgReturn);
}

export function scoreSetupEdge(stats: SetupEdgeStats): SetupEdge {
  const useDay5 = sampleReady(stats.day5Count, stats.day5HitRate, stats.day5AvgReturn);
  const useDay1 = sampleReady(stats.count, stats.day1HitRate, stats.day1AvgReturn);
  const hitRate = useDay5 ? stats.day5HitRate : useDay1 ? stats.day1HitRate : null;
  const avgReturn = useDay5 ? stats.day5AvgReturn : useDay1 ? stats.day1AvgReturn : null;
  if (!usable(hitRate) || !usable(avgReturn)) {
    return { score: null, posture: "thin" };
  }

  const score = round2(hitRate - 50 + avgReturn);
  if (score >= EDGE_SCORE_MIN) {
    return { score, posture: "edge" };
  }
  if (score <= WEAK_SCORE_MAX) {
    return { score, posture: "weak" };
  }
  return { score, posture: "flat" };
}
