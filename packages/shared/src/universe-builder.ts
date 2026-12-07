/**
 * Universe builder for scan universes (static GICS seeds + dynamic Small Cap / OTC).
 *
 * Static seeds: Information Technology, Health Care, Energy (hydrate from packages/shared seed).
 * Dynamic: Small Cap, OTC (built from live market data; weekly refresh).
 */

export type UniverseType =
  | "Information Technology"
  | "Health Care"
  | "Energy"
  | "Financials"
  | "Industrials"
  | "Consumer Discretionary"
  | "Small Cap"
  | "OTC";

export type UniverseConfig = {
  minPrice: number;
  maxPrice?: number;
  minMarketCap?: number;
  maxMarketCap?: number;
  minAvgDollarVolume20d: number;
  maxNames: number;
  exchanges?: string[];
  excludeOtc?: boolean;
  onlyOtc?: boolean;
  secReportingPreferred?: boolean;
};

export const UNIVERSE_CONFIGS: Record<UniverseType, UniverseConfig> = {
  "Information Technology": {
    minPrice: 3.0,
    minAvgDollarVolume20d: 10_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  "Health Care": {
    minPrice: 3.0,
    minAvgDollarVolume20d: 5_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  Energy: {
    minPrice: 3.0,
    minAvgDollarVolume20d: 5_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  Financials: {
    minPrice: 3.0,
    minAvgDollarVolume20d: 5_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  Industrials: {
    minPrice: 3.0,
    minAvgDollarVolume20d: 5_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  "Consumer Discretionary": {
    minPrice: 3.0,
    minAvgDollarVolume20d: 5_000_000,
    maxNames: 300,
    excludeOtc: true,
  },
  "Small Cap": {
    minPrice: 1.0,
    minMarketCap: 50_000_000,
    maxMarketCap: 2_000_000_000,
    minAvgDollarVolume20d: 1_000_000,
    maxNames: 300,
    exchanges: ["NYSE", "NASDAQ", "AMEX"],
    excludeOtc: true,
  },
  OTC: {
    minPrice: 0.01,
    minAvgDollarVolume20d: 100_000,
    maxNames: 150,
    onlyOtc: true,
    secReportingPreferred: true,
  },
};

export const STATIC_UNIVERSE_TYPES: UniverseType[] = [
  "Information Technology",
  "Health Care",
  "Energy",
  "Financials",
  "Industrials",
  "Consumer Discretionary",
];

export function isStaticUniverseType(sector: string): boolean {
  return STATIC_UNIVERSE_TYPES.includes(sector as UniverseType);
}

export type UniverseCandidate = {
  ticker: string;
  securityName: string;
  exchange: string;
  lastPrice: number | null;
  avgDollarVolume20d: number | null;
  marketCap: number | null;
  eligible: boolean;
  exclusionReason: string | null;
  flags: string[];
};

/**
 * Compute market cap from price and shares outstanding.
 * If shares outstanding is unavailable, returns null.
 */
export function computeMarketCap(
  price: number | null,
  sharesOutstanding: number | null,
): number | null {
  if (price === null || sharesOutstanding === null || sharesOutstanding <= 0) {
    return null;
  }
  return price * sharesOutstanding;
}

/**
 * Compute 20-day average dollar volume from bar data.
 */
export function compute20DayAvgDollarVolume(
  bars: Array<{ close: number; volume: number }>,
): number | null {
  if (bars.length === 0) {
    return null;
  }
  const sum = bars.reduce((acc, bar) => acc + bar.close * bar.volume, 0);
  return sum / bars.length;
}

/**
 * Apply universe filters to a candidate.
 */
export function applyUniverseFilters(
  candidate: Omit<UniverseCandidate, "eligible" | "exclusionReason" | "flags">,
  config: UniverseConfig,
): UniverseCandidate {
  const flags: string[] = [];
  let eligible = true;
  let exclusionReason: string | null = null;

  const { lastPrice, avgDollarVolume20d, marketCap, exchange } = candidate;

  // Price filter
  if (lastPrice === null) {
    eligible = false;
    exclusionReason = "no_price_data";
  } else if (lastPrice < config.minPrice) {
    eligible = false;
    exclusionReason = `price_below_min_${config.minPrice}`;
  } else if (config.maxPrice && lastPrice > config.maxPrice) {
    eligible = false;
    exclusionReason = `price_above_max_${config.maxPrice}`;
  }

  // Market cap filter
  if (eligible && config.minMarketCap !== undefined) {
    if (marketCap === null) {
      eligible = false;
      exclusionReason = "no_market_cap_data";
    } else if (marketCap < config.minMarketCap) {
      eligible = false;
      exclusionReason = `market_cap_below_min`;
    } else if (config.maxMarketCap && marketCap > config.maxMarketCap) {
      eligible = false;
      exclusionReason = `market_cap_above_max`;
    }
  }

  // Dollar volume filter
  if (eligible) {
    if (avgDollarVolume20d === null) {
      eligible = false;
      exclusionReason = "no_volume_data";
    } else if (avgDollarVolume20d < config.minAvgDollarVolume20d) {
      eligible = false;
      exclusionReason = `avg_dollar_volume_below_min`;
    }
  }

  // OTC filters (checked before the exchange allow-list so the reason is specific)
  const isOtc = exchange.toUpperCase().startsWith("OTC");
  if (eligible && config.excludeOtc && isOtc) {
    eligible = false;
    exclusionReason = "otc_excluded";
  }
  if (eligible && config.onlyOtc && !isOtc) {
    eligible = false;
    exclusionReason = "non_otc_excluded";
  }

  // Exchange filter
  if (eligible && config.exchanges) {
    if (!config.exchanges.includes(exchange)) {
      eligible = false;
      exclusionReason = `exchange_not_in_allowed_list`;
    }
  }

  // Risk flags
  if (eligible) {
    if (lastPrice !== null && lastPrice < 5.0) {
      flags.push("HIGH_RISK_MICROCAP");
    }
    if (avgDollarVolume20d !== null && avgDollarVolume20d < 5_000_000) {
      flags.push("LIQUIDITY_CAUTION");
    }
    if (isOtc) {
      flags.push("OTC_MARKET");
    }
  }

  return {
    ...candidate,
    eligible,
    exclusionReason,
    flags,
  };
}

/**
 * Rank eligible candidates by liquidity (avg dollar volume descending).
 */
export function rankByLiquidity(candidates: UniverseCandidate[]): UniverseCandidate[] {
  return candidates
    .filter((c) => c.eligible)
    .sort((a, b) => {
      const aVol = a.avgDollarVolume20d ?? 0;
      const bVol = b.avgDollarVolume20d ?? 0;
      return bVol - aVol;
    });
}