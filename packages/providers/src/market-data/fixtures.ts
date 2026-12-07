import type { MarketBar } from "@mrd/schemas";
import type { MarketAsset } from "./types.js";

export const FIXTURE_DISCLAIMER =
  "Development fixture only. Not live market data, not a real issuer, and not evidence for ranking.";

export const FIXTURE_DATA_QUALITY_FLAGS = [
  "development_fixture",
  "not_live_market_data",
  "not_for_production_screens",
] as const;

export const FIXTURE_ASSETS: MarketAsset[] = [
  {
    symbol: "FIX1",
    name: "Fixture Technology One",
    asset_class: "us_equity",
    tradable: true,
    status: "fixture",
  },
  {
    symbol: "FIX2",
    name: "Fixture Technology Two",
    asset_class: "us_equity",
    tradable: true,
    status: "fixture",
  },
];

export function ohlcAverageVwap(bar: {
  open: number;
  high: number;
  low: number;
  close: number;
}): number {
  return Math.round(((bar.open + bar.high + bar.low + bar.close) / 4) * 10000) / 10000;
}

function isWeekdayUtc(date: Date): boolean {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6;
}

function sessionBarTimeUtc(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day, 21, 0, 0, 0)).toISOString();
}

/** Weekday sessions ending today, so a rolling 30-day ingest still stores them. */
const FIXTURE_WEEKDAY_COUNT = 30;

/**
 * Last `count` weekday session instants at 21:00 UTC, ending on the most
 * recent weekday on or before `now`. Synthetic only. Not a market calendar.
 */
export function fixtureSessionInstants(count: number, now = new Date()): Date[] {
  const cursor = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 21, 0, 0, 0),
  );
  const instants: Date[] = [];
  while (instants.length < count) {
    if (isWeekdayUtc(cursor)) {
      instants.push(new Date(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return instants.reverse();
}

/**
 * Weekday session bars ending on the current UTC date so empty-date ingest
 * (the last 30 days) persists them. Prices are a fixed drift from `startClose`,
 * labeled FIX1/FIX2. VWAP on each bar is the OHLC average computed in code,
 * not an exchange VWAP.
 */
function generateFixtureDailyBars(
  symbol: string,
  startClose: number,
  baseVolume: number,
  sessions: readonly Date[],
): MarketBar[] {
  const bars: MarketBar[] = [];
  let previousClose = startClose;
  for (const session of sessions) {
    const drift = ((bars.length % 5) - 2) * 0.12;
    const open = previousClose;
    const close = Math.round((open + drift) * 10000) / 10000;
    const high = Math.round((Math.max(open, close) + 0.35) * 10000) / 10000;
    const low = Math.round((Math.min(open, close) - 0.3) * 10000) / 10000;
    const volume = baseVolume + bars.length * 10_000;
    bars.push({
      symbol,
      timeframe: "1Day",
      bar_time_utc: sessionBarTimeUtc(
        session.getUTCFullYear(),
        session.getUTCMonth() + 1,
        session.getUTCDate(),
      ),
      open,
      high,
      low,
      close,
      volume,
      vwap: ohlcAverageVwap({ open, high, low, close }),
      trade_count: 700 + bars.length * 10,
    });
    previousClose = close;
  }
  return bars;
}

const fixtureSessions = fixtureSessionInstants(FIXTURE_WEEKDAY_COUNT);

/** Synthetic FIX1/FIX2 daily bars anchored to the current UTC date. */
export const FIXTURE_DAILY_BARS: MarketBar[] = [
  ...generateFixtureDailyBars("FIX1", 20, 1_000_000, fixtureSessions),
  ...generateFixtureDailyBars("FIX2", 10, 800_000, fixtureSessions),
];

/**
 * Inclusive UTC bounds of the generated fixture bars. Callers that filter by
 * a calendar year miss the series once it rolls past that year.
 */
export function fixtureDailyBarRange(
  bars: readonly MarketBar[] = FIXTURE_DAILY_BARS,
): { startUtc: string; endUtc: string } {
  const first = bars[0];
  if (first === undefined) {
    throw new Error("fixture daily bars are empty");
  }
  let startUtc = first.bar_time_utc;
  let endUtc = first.bar_time_utc;
  for (const bar of bars) {
    if (bar.bar_time_utc < startUtc) {
      startUtc = bar.bar_time_utc;
    }
    if (bar.bar_time_utc > endUtc) {
      endUtc = bar.bar_time_utc;
    }
  }
  return { startUtc, endUtc };
}
