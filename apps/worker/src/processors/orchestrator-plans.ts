import type { OrchestratorDecision } from "@mrd/schemas";

type ClassifiedTicker = OrchestratorDecision["eligible_long_watchlist"][number];
type RejectedTicker = OrchestratorDecision["rejected"][number];

export type CollapsedOrchestratorPlan =
  | { ticker: string; kind: "classified"; classified: ClassifiedTicker }
  | { ticker: string; kind: "rejected"; rejected: RejectedTicker };

const CLASSIFIED_LIST_KEYS = [
  "eligible_long_watchlist",
  "eligible_bear_watchlist",
  "intraday_candidates",
  "swing_candidates",
  "watch_only",
  "avoid",
  "research_only",
] as const;

/**
 * One plan per ticker. Rejected wins when the LLM lists a ticker in both
 * a classified bucket and `rejected`, so retries and messy model output
 * cannot persist conflicting rows for the same run.
 */
export function collapseOrchestratorPlans(
  report: Pick<
    OrchestratorDecision,
    | "eligible_long_watchlist"
    | "eligible_bear_watchlist"
    | "intraday_candidates"
    | "swing_candidates"
    | "watch_only"
    | "avoid"
    | "research_only"
    | "rejected"
  >,
): CollapsedOrchestratorPlan[] {
  const byTicker = new Map<string, CollapsedOrchestratorPlan>();

  for (const key of CLASSIFIED_LIST_KEYS) {
    for (const classified of report[key] ?? []) {
      if (!byTicker.has(classified.ticker)) {
        byTicker.set(classified.ticker, {
          ticker: classified.ticker,
          kind: "classified",
          classified,
        });
      }
    }
  }

  for (const rejected of report.rejected ?? []) {
    byTicker.set(rejected.ticker, {
      ticker: rejected.ticker,
      kind: "rejected",
      rejected,
    });
  }

  return [...byTicker.values()];
}
