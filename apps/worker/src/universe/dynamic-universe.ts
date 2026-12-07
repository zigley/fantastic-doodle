import {
  UNIVERSE_CONFIGS,
  compute20DayAvgDollarVolume,
  computeMarketCap,
  applyUniverseFilters,
  rankByLiquidity,
  type UniverseCandidate,
} from "@mrd/shared";
import {
  createMarketDataProvider,
  createSecEdgarClient,
  createMassiveStocksClient,
  isMassiveConfigured,
} from "@mrd/providers";
import { bulkInsertUniverseMembers } from "@mrd/db";

export type DynamicUniverse = "Small Cap" | "OTC";

const LISTED_EXCHANGES = new Set(["NYSE", "NASDAQ", "AMEX"]);
const BAR_BATCH_SIZE = 200;
const MIN_BARS = 10;
const OTC_ADV_SESSIONS = 20;

export function isDynamicUniverse(sector: string): sector is DynamicUniverse {
  return sector === "Small Cap" || sector === "OTC";
}

/**
 * Build a Small Cap or OTC universe from real data and insert it for a run.
 *
 * Small Cap (Alpaca — unchanged):
 * - Exchange comes from Alpaca's asset `exchange` field.
 * - Price and 20d average dollar volume come from SIP (consolidated) daily bars.
 * - Market cap = SEC dei:EntityCommonStockSharesOutstanding x last close. Names
 *   without an SEC share count are excluded (no_market_cap_data), never guessed.
 *
 * OTC (Massive / formerly Polygon — Stocks Basic):
 * - Listed OTC tickers from GET /v3/reference/tickers?market=otc&active=true
 * - Prices and volume from grouped daily bars with include_otc=true
 * - Gated by ENABLE_OTC_UNIVERSE=true AND MASSIVE_API_KEY or POLYGON_API_KEY
 * - Respects Basic 5 req/min; never fabricates prices or volume
 * - Basic is EOD/delayed — suitable for after-close universe build; premarket
 *   gap % from Massive snapshots may be stale (see scout path)
 *
 * Returns the number of eligible members inserted.
 */
export async function buildDynamicUniverse(runId: string, universeType: DynamicUniverse): Promise<number> {
  if (universeType === "OTC" && process.env.ENABLE_OTC_UNIVERSE !== "true") {
    console.warn(`[universe] OTC universe disabled (ENABLE_OTC_UNIVERSE is not "true"); not building`);
    return 0;
  }

  if (universeType === "OTC") {
    return buildOtcUniverseFromMassive(runId);
  }

  return buildSmallCapUniverseFromAlpaca(runId);
}

async function buildSmallCapUniverseFromAlpaca(runId: string): Promise<number> {
  const universeType = "Small Cap" as const;
  const cfg = UNIVERSE_CONFIGS[universeType];
  const provider = createMarketDataProvider();

  const allAssets = (await provider.getAssets()).items;
  const assets = allAssets.filter(
    (a) =>
      a.tradable &&
      a.exchange !== undefined &&
      LISTED_EXCHANGES.has(a.exchange),
  );
  console.log(
    `[universe] ${universeType}: ${assets.length} tradable assets on allowed exchanges (of ${allAssets.length})`,
  );
  if (assets.length === 0) return 0;

  const end = new Date(Date.now() - 16 * 60 * 1000);
  const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  const barsBySymbol = new Map<string, Array<{ close: number; volume: number; t: string }>>();
  let failedBatches = 0;
  const totalBatches = Math.ceil(assets.length / BAR_BATCH_SIZE);
  for (let i = 0; i < assets.length; i += BAR_BATCH_SIZE) {
    const batch = assets.slice(i, i + BAR_BATCH_SIZE).map((a) => a.symbol);
    try {
      const result = await provider.getBars(batch, "1Day", start.toISOString(), end.toISOString(), {
        feed: "sip",
      });
      for (const bar of result.items) {
        let list = barsBySymbol.get(bar.symbol);
        if (!list) {
          list = [];
          barsBySymbol.set(bar.symbol, list);
        }
        list.push({ close: bar.close, volume: bar.volume, t: bar.bar_time_utc });
      }
    } catch (error) {
      failedBatches++;
      console.error(
        `[universe] Bar batch starting at ${batch[0]} failed:`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  if (failedBatches > totalBatches / 2) {
    throw new Error(
      `[universe] ${failedBatches}/${totalBatches} bar batches failed; refusing to build a partial ${universeType} universe`,
    );
  }

  let sharesByTicker = new Map<string, { shares: number; asOf: string }>();
  if (cfg.minMarketCap !== undefined || cfg.maxMarketCap !== undefined) {
    sharesByTicker = await createSecEdgarClient().getSharesOutstandingByTicker();
    console.log(`[universe] SEC shares outstanding available for ${sharesByTicker.size} tickers`);
  }

  const candidates: UniverseCandidate[] = [];
  let insufficientBars = 0;
  for (const asset of assets) {
    const bars = (barsBySymbol.get(asset.symbol) ?? []).sort((a, b) => a.t.localeCompare(b.t));
    if (bars.length < MIN_BARS) {
      insufficientBars++;
      continue;
    }
    const lastPrice = bars[bars.length - 1]!.close;
    const symbol = asset.symbol.toUpperCase();
    const shares = sharesByTicker.get(symbol) ?? sharesByTicker.get(symbol.replace(".", "-"));
    candidates.push(
      applyUniverseFilters(
        {
          ticker: asset.symbol,
          securityName: asset.name,
          exchange: asset.exchange ?? "UNKNOWN",
          lastPrice,
          avgDollarVolume20d: compute20DayAvgDollarVolume(bars.slice(-20)),
          marketCap: computeMarketCap(lastPrice, shares?.shares ?? null),
        },
        cfg,
      ),
    );
  }

  return insertRanked(runId, universeType, candidates, insufficientBars, cfg.maxNames);
}

async function buildOtcUniverseFromMassive(runId: string): Promise<number> {
  const universeType = "OTC" as const;
  const cfg = UNIVERSE_CONFIGS[universeType];

  if (!isMassiveConfigured()) {
    console.warn(
      `[universe] OTC universe requires MASSIVE_API_KEY or POLYGON_API_KEY; ENABLE_OTC_UNIVERSE is true but no key is set — not building (no fabricated data)`,
    );
    return 0;
  }

  const massive = createMassiveStocksClient();
  console.log(
    `[universe] OTC: using Massive Stocks Basic path (grouped daily include_otc=true; 5 req/min). EOD/delayed — not live premarket.`,
  );

  const tickers = await massive.listOtcTickers();
  console.log(`[universe] OTC: ${tickers.length} active tickers from Massive reference (market=otc)`);
  if (tickers.length === 0) return 0;

  const nameByTicker = new Map(tickers.map((t) => [t.ticker.toUpperCase(), t]));
  const barsBySymbol = await massive.getRecentOtcDailyBars(OTC_ADV_SESSIONS);
  console.log(
    `[universe] OTC: grouped-daily history for ${barsBySymbol.size} OTC tickers across up to ${OTC_ADV_SESSIONS} sessions`,
  );

  const candidates: UniverseCandidate[] = [];
  let insufficientBars = 0;
  let noBarData = 0;

  for (const meta of tickers) {
    const bars = barsBySymbol.get(meta.ticker) ?? barsBySymbol.get(meta.ticker.toUpperCase()) ?? [];
    if (bars.length === 0) {
      noBarData++;
      continue;
    }
    if (bars.length < MIN_BARS) {
      insufficientBars++;
      continue;
    }
    const window = bars.slice(-20);
    const lastPrice = window[window.length - 1]!.close;
    candidates.push(
      applyUniverseFilters(
        {
          ticker: meta.ticker,
          securityName: meta.name,
          exchange: "OTC",
          lastPrice,
          avgDollarVolume20d: compute20DayAvgDollarVolume(window),
          marketCap: null,
        },
        cfg,
      ),
    );
  }

  for (const [ticker, bars] of barsBySymbol) {
    if (nameByTicker.has(ticker.toUpperCase())) continue;
    if (bars.length < MIN_BARS) {
      insufficientBars++;
      continue;
    }
    const window = bars.slice(-20);
    const lastPrice = window[window.length - 1]!.close;
    candidates.push(
      applyUniverseFilters(
        {
          ticker,
          securityName: ticker,
          exchange: "OTC",
          lastPrice,
          avgDollarVolume20d: compute20DayAvgDollarVolume(window),
          marketCap: null,
        },
        cfg,
      ),
    );
  }

  console.log(
    `[universe] OTC: skipped no_bar_data=${noBarData}; evaluated ${candidates.length} with price/volume from Massive only`,
  );

  return insertRanked(runId, universeType, candidates, insufficientBars, cfg.maxNames);
}

async function insertRanked(
  runId: string,
  universeType: DynamicUniverse,
  candidates: UniverseCandidate[],
  insufficientBars: number,
  maxNames: number,
): Promise<number> {
  const eligible = rankByLiquidity(candidates).slice(0, maxNames);
  const reasons: Record<string, number> = { insufficient_bars: insufficientBars };
  for (const c of candidates) {
    const key = c.eligible ? "eligible" : (c.exclusionReason ?? "unknown");
    reasons[key] = (reasons[key] ?? 0) + 1;
  }
  console.log(
    `[universe] ${universeType}: evaluated ${candidates.length}; outcome counts ${JSON.stringify(reasons)}; keeping top ${eligible.length} by liquidity (cap ${maxNames})`,
  );

  await bulkInsertUniverseMembers(
    eligible.map((c) => ({
      researchRunId: runId,
      ticker: c.ticker,
      securityName: c.securityName,
      sector: universeType,
      industryGroup: null,
      eligible: true,
      exclusionReason: null,
      avgDollarVolume20d: c.avgDollarVolume20d,
      lastPrice: c.lastPrice,
      flags: c.flags,
    })),
  );
  console.log(`[universe] Inserted ${eligible.length} ${universeType} universe members for run ${runId}`);
  return eligible.length;
}
