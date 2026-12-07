/**
 * Server-side Today display helpers (may import @mrd/shared).
 * Client components must import from ./today-picks instead.
 */

import { MOCK_MARKET_DATA_TICKERS, isFixtureCandidate } from "@mrd/shared";
import type { CandidateReport, RunUniverse } from "./api";

export * from "./today-picks";
export * from "./today-researched";

export function visibleCandidates(
  candidates: readonly CandidateReport[],
): CandidateReport[] {
  return candidates.filter((candidate) => !isFixtureCandidate(candidate));
}
/** Drop mock market-data symbols (FIX1/FIX2) from a stored universe; null stays null. */
export function visibleUniverse(universe: RunUniverse | null): RunUniverse | null {
  if (universe === null) {
    return null;
  }
  const mock = new Set<string>(MOCK_MARKET_DATA_TICKERS);
  const rawItems = Array.isArray(universe.items) ? universe.items : [];
  const items = rawItems.filter((item) => {
    const ticker = item?.ticker?.trim();
    if (!ticker) {
      return false;
    }
    return !mock.has(ticker.toUpperCase());
  });
  return { ...universe, items, stored: Boolean(universe.stored) && items.length > 0 };
}
