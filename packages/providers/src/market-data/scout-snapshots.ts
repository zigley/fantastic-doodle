import { createMarketDataProvider } from "./factory.js";
import { createMassiveStocksClient, isMassiveConfigured } from "./massive.js";
import type { MarketSnapshot } from "./alpaca.js";

/**
 * Snapshots for sector scout prompts.
 * - IT / Small Cap → Alpaca via MARKET_DATA_PROVIDER (unchanged)
 * - OTC → Massive. Fail-closed: returns [] (no Massive calls) unless ENABLE_OTC_UNIVERSE=true
 *   AND MASSIVE_API_KEY / POLYGON_API_KEY is set.
 *   On Stocks Basic (free) the live snapshot endpoint returns 403; the Massive client then
 *   falls back to delayed/EOD gaps from grouped daily bars (data_basis="delayed_eod").
 *   Those are last close vs prior close — NOT live premarket.
 */
export async function fetchScoutSnapshots(
  sector: string,
  tickers: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<MarketSnapshot[]> {
  if (tickers.length === 0) return [];

  if (sector === "OTC") {
    if (env.ENABLE_OTC_UNIVERSE !== "true") {
      console.warn(
        `[scout-snapshots] OTC snapshots skipped: ENABLE_OTC_UNIVERSE is not "true"`,
      );
      return [];
    }
    if (!isMassiveConfigured(env)) {
      console.warn(
        `[scout-snapshots] OTC snapshots skipped: MASSIVE_API_KEY / POLYGON_API_KEY not set`,
      );
      return [];
    }
    console.log(
      `[scout-snapshots] OTC snapshots from Massive (live snapshots need Starter+; Basic falls back to delayed EOD gaps from daily bars)`,
    );
    return createMassiveStocksClient(env).getSnapshots(tickers);
  }

  return createMarketDataProvider().getSnapshots(tickers);
}