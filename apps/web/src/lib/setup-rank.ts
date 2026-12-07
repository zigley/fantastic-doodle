/**
 * Order Today's picks by the historical edge of their setup × direction.
 * Missing history sorts as neutral (0) so new setups keep their original
 * relative order while proven winners float and losers sink.
 */

import type { CandidateReport, SetupEdgePosture, SetupScorecardRow } from "./api";

export type RankedCandidate = CandidateReport & {
  edge_score: number | null;
  edge_posture: SetupEdgePosture | null;
};

export function setupEdgeKey(setupType: string, direction: string): string {
  return `${setupType}\n${direction}`;
}

export function attachSetupEdge(
  candidates: readonly CandidateReport[],
  setups: readonly Pick<
    SetupScorecardRow,
    "setup_type" | "direction" | "edge_score" | "edge_posture"
  >[],
): RankedCandidate[] {
  const byKey = new Map<string, { score: number | null; posture: SetupEdgePosture }>();
  for (const setup of setups) {
    byKey.set(setupEdgeKey(setup.setup_type, setup.direction), {
      score: setup.edge_score,
      posture: setup.edge_posture,
    });
  }

  return candidates.map((candidate) => {
    const setupType = candidate.setup_type?.trim() ?? "";
    const direction = candidate.direction ?? "";
    const match =
      setupType.length > 0 && direction.length > 0
        ? byKey.get(setupEdgeKey(setupType, direction))
        : undefined;
    if (!match) {
      return { ...candidate, edge_score: null, edge_posture: null };
    }
    return { ...candidate, edge_score: match.score, edge_posture: match.posture };
  });
}

function neutralScore(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function sortCandidatesByEdge<T extends { edge_score?: number | null }>(
  candidates: readonly T[],
): T[] {
  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort((left, right) => {
      const delta = neutralScore(right.candidate.edge_score) - neutralScore(left.candidate.edge_score);
      if (delta !== 0) {
        return delta;
      }
      return left.index - right.index;
    })
    .map((entry) => entry.candidate);
}
