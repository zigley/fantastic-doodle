/** Mock market-data symbols. They are not issuers and are not research evidence. */
export const MOCK_MARKET_DATA_TICKERS = ["FIX1", "FIX2"] as const;

/**
 * Scout fixtures reuse live universe tickers and set model_provider to "fixture".
 * FIX1 and FIX2 are the only mock market-data symbols.
 */
export function isFixtureCandidate(candidate: {
  ticker: string;
  model_provider: string;
}): boolean {
  if (candidate.model_provider === "fixture") {
    return true;
  }
  return (MOCK_MARKET_DATA_TICKERS as readonly string[]).includes(candidate.ticker);
}
