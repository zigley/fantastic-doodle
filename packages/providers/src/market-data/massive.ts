import { ProviderCapabilityError, ProviderNotConfiguredError } from "../errors.js";
import type { MarketSnapshot } from "./alpaca.js";

/**
 * Massive (formerly Polygon.io) client for OTC universe building.
 *
 * Auth: Authorization: Bearer <key>
 * Bases: https://api.massive.com (preferred) and https://api.polygon.io (legacy alias)
 * Env: MASSIVE_API_KEY (preferred) or POLYGON_API_KEY (legacy)
 *
 * Stocks Basic (free): 5 REST requests/minute, end-of-day / delayed recency.
 * OTC is opt-in via market=otc (tickers) and include_otc=true (grouped daily / snapshots).
 *
 * Basic entitlements (verified on Zach's Mini):
 * - /v3/reference/tickers?market=otc            → OK
 * - /v2/aggs/grouped/...?include_otc=true       → OK (EOD daily bars)
 * - /v2/snapshot/...?include_otc=true           → 403 NOT_AUTHORIZED (needs Starter+)
 *
 * When snapshots are not entitled, getSnapshots() falls back to a delayed/EOD gap computed
 * from the two most recent grouped-daily sessions (last close vs prior close). Those rows are
 * marked data_basis="delayed_eod" and must never be presented as live premarket prints.
 */

export const MASSIVE_DEFAULT_BASE_URL = "https://api.massive.com";
export const MASSIVE_LEGACY_BASE_URL = "https://api.polygon.io";
/** Basic free tier: 5 requests per minute → one every 12s with a small safety margin. */
export const MASSIVE_BASIC_MIN_INTERVAL_MS = 12_500;
/** Calendar days to walk back when looking for the two most recent sessions (covers long weekends + holidays). */
export const MASSIVE_EOD_GAP_MAX_LOOKBACK_DAYS = 10;

export const MASSIVE_NOT_AUTHORIZED_CODE = "MASSIVE_NOT_AUTHORIZED";
export const MASSIVE_RATE_LIMITED_CODE = "MASSIVE_RATE_LIMITED";

export type MassiveClientConfig = {
  apiKey: string;
  baseUrl?: string;
  /** Minimum ms between REST calls. Default respects Stocks Basic 5 req/min. */
  minIntervalMs?: number;
  /** Injected sleep for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected clock for tests. */
  now?: () => number;
};

export type MassiveOtcTicker = {
  ticker: string;
  name: string;
  market: string;
  primaryExchange: string | null;
  active: boolean;
  type: string | null;
  cik: string | null;
};

export type MassiveDailyBar = {
  ticker: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap: number | null;
  tradeCount: number | null;
  /** True when Massive marks the aggregate as OTC. */
  otc: boolean;
  /** Unix ms end of the aggregate window. */
  timestampMs: number;
};

export type MassiveSnapshotOptions = {
  /**
   * When the snapshot endpoint is not entitled (403 on Stocks Basic), compute a delayed/EOD
   * gap from grouped daily bars instead. Default true.
   */
  eodFallback?: boolean;
  /** Reference "now" for the EOD fallback (tests). Default: current time. */
  asOf?: Date;
  /** Max calendar days the EOD fallback walks back. Default MASSIVE_EOD_GAP_MAX_LOOKBACK_DAYS. */
  maxCalendarLookback?: number;
};

type TickersPage = {
  results?: Array<{
    ticker?: string;
    name?: string;
    market?: string;
    primary_exchange?: string;
    active?: boolean;
    type?: string;
    cik?: string;
  }>;
  next_url?: string;
  status?: string;
  error?: string;
};

type GroupedDailyResponse = {
  results?: Array<{
    T?: string;
    o?: number;
    h?: number;
    l?: number;
    c?: number;
    v?: number;
    vw?: number;
    n?: number;
    t?: number;
    otc?: boolean;
  }>;
  resultsCount?: number;
  status?: string;
  error?: string;
};

type SnapshotAllResponse = {
  tickers?: Array<{
    ticker?: string;
    day?: { o?: number; h?: number; l?: number; c?: number; v?: number; vw?: number };
    prevDay?: { o?: number; h?: number; l?: number; c?: number; v?: number; vw?: number };
    lastTrade?: { p?: number; t?: number };
    lastQuote?: { P?: number; p?: number; t?: number };
    updated?: number;
    todaysChangePerc?: number;
  }>;
  status?: string;
  error?: string;
};

export function resolveMassiveApiKey(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const massive = (env.MASSIVE_API_KEY ?? "").trim();
  if (massive.length > 0) return massive;
  const polygon = (env.POLYGON_API_KEY ?? "").trim();
  if (polygon.length > 0) return polygon;
  return null;
}

export function isMassiveConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveMassiveApiKey(env) !== null;
}

/** True when Massive rejected the call because the plan is not entitled to the data (HTTP 403 / NOT_AUTHORIZED). */
export function isMassiveEntitlementError(error: unknown): boolean {
  if (error instanceof ProviderCapabilityError && error.code === MASSIVE_NOT_AUTHORIZED_CODE) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes("NOT_AUTHORIZED") || msg.includes("(403)");
}

/**
 * Convert a Massive/Polygon Unix timestamp to ISO-8601 UTC.
 *
 * Snapshot `lastTrade.t`, `lastQuote.t`, and `updated` are nanoseconds.
 * Aggregate `t` fields are milliseconds. Older payloads may use seconds.
 * Returns null instead of throwing when the value is missing or not a
 * representable Date — callers must not lose valid prices over a bad clock.
 */
export function massiveTimestampToIso(
  timestamp: number | null | undefined,
): string | null {
  if (timestamp == null || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  let ms: number;
  if (timestamp > 1e16) {
    ms = timestamp / 1e6;
  } else if (timestamp > 1e14) {
    ms = timestamp / 1e3;
  } else if (timestamp > 1e11) {
    ms = timestamp;
  } else if (timestamp > 1e8) {
    ms = timestamp * 1000;
  } else {
    return null;
  }

  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function emptySnapshot(symbol: string): MarketSnapshot {
  return {
    symbol,
    latest_price: null,
    latest_time: null,
    prev_close: null,
    gap_percent: null,
    premarket_volume: null,
  };
}

function isUsableClose(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isUtcWeekend(d: Date): boolean {
  const day = d.getUTCDay();
  return day === 0 || day === 6;
}

/** Convert Massive/Polygon epoch times (ns, us, ms, or s) to ISO-8601, or null if invalid. */
export function polygonTimeToIso(t: number): string | null {
  if (!Number.isFinite(t)) return null;
  let ms = t;
  if (t > 1e16) ms = t / 1e6; // nanoseconds
  else if (t > 1e14) ms = t / 1e3; // microseconds
  else if (t < 1e11) ms = t * 1000; // seconds
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export class MassiveStocksClient {
  readonly name = "massive" as const;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly minIntervalMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private lastRequestAt = 0;

  constructor(config: MassiveClientConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? MASSIVE_DEFAULT_BASE_URL).replace(/\/$/, "");
    this.minIntervalMs = config.minIntervalMs ?? MASSIVE_BASIC_MIN_INTERVAL_MS;
    this.sleep = config.sleep ?? defaultSleep;
    this.now = config.now ?? (() => Date.now());
  }

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  private requireConfigured(method: string): void {
    if (!this.isConfigured()) {
      throw new ProviderNotConfiguredError(
        `MassiveStocksClient.${method} requires MASSIVE_API_KEY or POLYGON_API_KEY`,
      );
    }
  }

  private async throttle(): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const elapsed = this.now() - this.lastRequestAt;
    if (this.lastRequestAt > 0 && elapsed < this.minIntervalMs) {
      await this.sleep(this.minIntervalMs - elapsed);
    }
    this.lastRequestAt = this.now();
  }

  private async fetchJson<T>(pathOrUrl: string): Promise<T> {
    await this.throttle();
    const url = pathOrUrl.startsWith("http")
      ? pathOrUrl
      : `${this.baseUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: "application/json",
      },
    });

    const text = await response.text();
    let body: unknown;
    try {
      body = text.length > 0 ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }

    if (response.status === 429) {
      throw new ProviderCapabilityError(
        `Massive API rate limited (429): ${text}. Stocks Basic allows 5 requests/minute.`,
        MASSIVE_RATE_LIMITED_CODE,
      );
    }

    if (response.status === 403) {
      throw new ProviderCapabilityError(
        `Massive API error (403): ${text}`,
        MASSIVE_NOT_AUTHORIZED_CODE,
      );
    }

    if (!response.ok) {
      throw new ProviderCapabilityError(
        `Massive API error (${response.status}): ${text}`,
        "MASSIVE_API_ERROR",
      );
    }

    return body as T;
  }

  /**
   * List active OTC tickers via GET /v3/reference/tickers?market=otc&active=true.
   * Paginates with next_url and respects Basic rate limits.
   */
  async listOtcTickers(options?: { maxPages?: number; limit?: number }): Promise<MassiveOtcTicker[]> {
    this.requireConfigured("listOtcTickers");
    const limit = options?.limit ?? 1000;
    const maxPages = options?.maxPages ?? 50;
    const out: MassiveOtcTicker[] = [];
    let url: string | null =
      `/v3/reference/tickers?market=otc&active=true&limit=${limit}&order=asc&sort=ticker`;
    let pages = 0;

    while (url && pages < maxPages) {
      const page: TickersPage = await this.fetchJson(url);
      pages++;
      for (const row of page.results ?? []) {
        if (!row.ticker || !row.name) continue;
        out.push({
          ticker: row.ticker,
          name: row.name,
          market: row.market ?? "otc",
          primaryExchange: row.primary_exchange ?? null,
          active: row.active !== false,
          type: row.type ?? null,
          cik: row.cik ?? null,
        });
      }
      url = page.next_url ?? null;
    }

    return out;
  }

  /**
   * One trading day's OHLC/volume for all US stocks, optionally including OTC.
   * GET /v2/aggs/grouped/locale/us/market/stocks/{date}?include_otc=true
   */
  async getGroupedDaily(
    dateYmd: string,
    options?: { includeOtc?: boolean; adjusted?: boolean },
  ): Promise<MassiveDailyBar[]> {
    this.requireConfigured("getGroupedDaily");
    const includeOtc = options?.includeOtc ?? true;
    const adjusted = options?.adjusted ?? true;
    const path =
      `/v2/aggs/grouped/locale/us/market/stocks/${dateYmd}` +
      `?adjusted=${adjusted ? "true" : "false"}&include_otc=${includeOtc ? "true" : "false"}`;
    const response = await this.fetchJson<GroupedDailyResponse>(path);
    const bars: MassiveDailyBar[] = [];
    for (const row of response?.results ?? []) {
      if (!row.T || row.c === undefined || row.v === undefined) continue;
      bars.push({
        ticker: row.T,
        open: row.o ?? row.c,
        high: row.h ?? row.c,
        low: row.l ?? row.c,
        close: row.c,
        volume: row.v,
        vwap: row.vw ?? null,
        tradeCount: row.n ?? null,
        otc: row.otc === true,
        timestampMs: row.t ?? 0,
      });
    }
    return bars;
  }

  /**
   * Walk calendar days backward until `tradingDays` non-empty sessions are collected.
   * Filters to OTC aggregates (otc=true).
   * Respects Basic rate limits between each day request.
   */
  async getRecentOtcDailyBars(
    tradingDays: number,
    options?: { asOf?: Date; maxCalendarLookback?: number },
  ): Promise<Map<string, Array<{ close: number; volume: number; t: string; date: string }>>> {
    this.requireConfigured("getRecentOtcDailyBars");
    const asOf = options?.asOf ?? new Date();
    const maxLookback = options?.maxCalendarLookback ?? Math.max(tradingDays * 3, 45);
    const byTicker = new Map<string, Array<{ close: number; volume: number; t: string; date: string }>>();
    let sessions = 0;
    const cursor = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()));

    for (let i = 0; i < maxLookback && sessions < tradingDays; i++) {
      cursor.setUTCDate(cursor.getUTCDate() - 1);
      const ymd = cursor.toISOString().slice(0, 10);
      const bars = await this.getGroupedDaily(ymd, { includeOtc: true });
      const otcBars = bars.filter((b) => b.otc);
      if (otcBars.length === 0) continue;
      sessions++;
      for (const bar of otcBars) {
        let list = byTicker.get(bar.ticker);
        if (!list) {
          list = [];
          byTicker.set(bar.ticker, list);
        }
        list.push({
          close: bar.close,
          volume: bar.volume,
          t: new Date(bar.timestampMs || cursor.getTime()).toISOString(),
          date: ymd,
        });
      }
    }

    for (const [ticker, list] of byTicker) {
      byTicker.set(ticker, list.reverse());
    }

    return byTicker;
  }

  /**
   * Delayed / end-of-day gap for the given symbols, built only from grouped daily bars
   * (which Stocks Basic is entitled to). For each symbol:
   *
   *   gap_percent = (last session close − prior session close) / prior session close × 100
   *
   * - Rows are marked data_basis="delayed_eod" with as_of_session / prior_session dates.
   *   They are NOT live premarket prints; premarket_volume is always null.
   * - A symbol without a usable (finite, > 0) close in BOTH sessions is omitted — prices are
   *   never fabricated or carried forward.
   * - Weekends are skipped without spending a request; holidays (empty sessions) are skipped.
   * - Soft-fails: entitlement (403) on a given day moves on to the previous day; rate-limit or
   *   other errors stop the walk and return whatever is complete (usually []). Never throws
   *   for API errors.
   */
  async getDelayedEodGaps(
    symbols: string[],
    options?: { asOf?: Date; maxCalendarLookback?: number },
  ): Promise<MarketSnapshot[]> {
    this.requireConfigured("getDelayedEodGaps");
    if (symbols.length === 0) return [];

    const wanted = new Set(symbols.map((s) => s.toUpperCase()));
    const asOf = options?.asOf ?? new Date(this.now());
    const maxLookback = options?.maxCalendarLookback ?? MASSIVE_EOD_GAP_MAX_LOOKBACK_DAYS;
    const cursor = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()));
    const sessions: Array<{ date: string; bars: Map<string, MassiveDailyBar> }> = [];

    for (let i = 0; i < maxLookback && sessions.length < 2; i++) {
      // Basic is EOD: start at the previous calendar day so we never ask for an unfinished session.
      cursor.setUTCDate(cursor.getUTCDate() - 1);
      if (isUtcWeekend(cursor)) continue;
      const ymd = cursor.toISOString().slice(0, 10);

      let bars: MassiveDailyBar[];
      try {
        bars = await this.getGroupedDaily(ymd, { includeOtc: true });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (isMassiveEntitlementError(error)) {
          console.warn(`[massive] Grouped daily ${ymd} not entitled (403); trying the previous session. ${msg.slice(0, 200)}`);
          continue;
        }
        console.warn(`[massive] EOD gap fallback stopped at ${ymd}: ${msg.slice(0, 200)}`);
        break;
      }

      if (bars.length === 0) continue; // market holiday / no data published
      const byTicker = new Map<string, MassiveDailyBar>();
      for (const bar of bars) {
        const key = bar.ticker.toUpperCase();
        if (wanted.has(key)) byTicker.set(key, bar);
      }
      sessions.push({ date: ymd, bars: byTicker });
    }

    if (sessions.length < 2) {
      console.warn(
        `[massive] EOD gap fallback found ${sessions.length}/2 sessions within ${maxLookback} calendar days; no delayed gaps produced`,
      );
      return [];
    }

    const [latest, prior] = sessions as [
      { date: string; bars: Map<string, MassiveDailyBar> },
      { date: string; bars: Map<string, MassiveDailyBar> },
    ];
    const out: MarketSnapshot[] = [];
    let skipped = 0;
    for (const symbol of symbols) {
      const key = symbol.toUpperCase();
      const last = latest.bars.get(key);
      const prev = prior.bars.get(key);
      if (!last || !prev || !isUsableClose(last.close) || !isUsableClose(prev.close)) {
        skipped++;
        continue;
      }
      out.push({
        symbol,
        latest_price: last.close,
        latest_time: last.timestampMs > 0 ? polygonTimeToIso(last.timestampMs) : null,
        prev_close: prev.close,
        gap_percent: ((last.close - prev.close) / prev.close) * 100,
        premarket_volume: null,
        data_basis: "delayed_eod",
        as_of_session: latest.date,
        prior_session: prior.date,
        session_volume: Number.isFinite(last.volume) ? last.volume : null,
      });
    }

    console.log(
      `[massive] EOD gap fallback (Basic grouped daily ${prior.date} → ${latest.date}): ${out.length} delayed gaps, ${skipped} skipped (no usable closes). DELAYED/EOD — not live premarket.`,
    );
    return out;
  }

  /**
   * Snapshot endpoint with include_otc=true.
   *
   * Stocks Basic (free) is NOT entitled to this endpoint (403 NOT_AUTHORIZED). In that case the
   * client soft-fails and, unless options.eodFallback === false, fills the affected symbols from
   * getDelayedEodGaps() (grouped daily: last close vs prior close, data_basis="delayed_eod").
   * Symbols without usable closes keep null fields. Never throws for API errors.
   */
  async getSnapshots(symbols: string[], options?: MassiveSnapshotOptions): Promise<MarketSnapshot[]> {
    this.requireConfigured("getSnapshots");
    if (symbols.length === 0) return [];

    const snapshots: MarketSnapshot[] = [];
    const notEntitled: string[] = [];
    const batchSize = 250;
    for (let i = 0; i < symbols.length; i += batchSize) {
      const batch = symbols.slice(i, i + batchSize);
      const path =
        `/v2/snapshot/locale/us/markets/stocks/tickers` +
        `?tickers=${encodeURIComponent(batch.join(","))}&include_otc=true`;
      try {
        const response = await this.fetchJson<SnapshotAllResponse>(path);
        const bySymbol = new Map(
          (response?.tickers ?? [])
            .filter((t) => t.ticker)
            .map((t) => [t.ticker!.toUpperCase(), t] as const),
        );
        for (const symbol of batch) {
          const row = bySymbol.get(symbol.toUpperCase());
          if (!row) {
            snapshots.push(emptySnapshot(symbol));
            continue;
          }
          const latestPrice =
            row.lastTrade?.p ??
            row.day?.c ??
            row.lastQuote?.P ??
            row.lastQuote?.p ??
            null;
          const latestTime =
            massiveTimestampToIso(row.lastTrade?.t) ?? massiveTimestampToIso(row.updated);
          const prevClose = row.prevDay?.c ?? null;
          const gapPercent =
            latestPrice !== null && prevClose !== null && prevClose > 0
              ? ((latestPrice - prevClose) / prevClose) * 100
              : (row.todaysChangePerc ?? null);
          snapshots.push({
            symbol,
            latest_price: latestPrice,
            latest_time: latestTime,
            prev_close: prevClose,
            gap_percent: gapPercent,
            premarket_volume: row.day?.v ?? null,
            data_basis: "live",
          });
        }
      } catch (error) {
        if (error instanceof ProviderNotConfiguredError) throw error;
        const msg = error instanceof Error ? error.message : String(error);
        if (isMassiveEntitlementError(error)) {
          // Stocks Basic (free) is not entitled to /v2/snapshot...include_otc=true. Do not throw;
          // the EOD fallback below fills what Basic can support.
          console.warn(
            `[massive] OTC snapshots not entitled on this Massive plan (403; live snapshots need Starter+). Falling back to delayed EOD gaps from grouped daily. Batch starting at ${batch[0]}`,
          );
          notEntitled.push(...batch);
        } else {
          console.error(
            `[massive] Failed to fetch OTC snapshots for batch starting at ${batch[0]} (continuing without snapshot data): ${msg.slice(0, 300)}`,
          );
        }
        for (const symbol of batch) snapshots.push(emptySnapshot(symbol));
      }
    }

    if (notEntitled.length > 0 && options?.eodFallback !== false) {
      let fallback: MarketSnapshot[] = [];
      try {
        const fallbackOptions: { asOf?: Date; maxCalendarLookback?: number } = {};
        if (options?.asOf) fallbackOptions.asOf = options.asOf;
        if (options?.maxCalendarLookback !== undefined) {
          fallbackOptions.maxCalendarLookback = options.maxCalendarLookback;
        }
        fallback = await this.getDelayedEodGaps(notEntitled, fallbackOptions);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        console.error(`[massive] EOD gap fallback failed (continuing without gaps): ${msg.slice(0, 300)}`);
      }
      const bySymbol = new Map(fallback.map((s) => [s.symbol.toUpperCase(), s] as const));
      for (let i = 0; i < snapshots.length; i++) {
        const replacement = bySymbol.get(snapshots[i]!.symbol.toUpperCase());
        if (replacement && snapshots[i]!.latest_price === null) snapshots[i] = replacement;
      }
    }

    return snapshots;
  }
}

export function createMassiveStocksClient(
  env: NodeJS.ProcessEnv = process.env,
): MassiveStocksClient {
  const apiKey = resolveMassiveApiKey(env);
  if (!apiKey) {
    return new MassiveStocksClient({ apiKey: "" });
  }
  const baseUrl = (env.MASSIVE_API_BASE_URL ?? MASSIVE_DEFAULT_BASE_URL).trim() || MASSIVE_DEFAULT_BASE_URL;
  return new MassiveStocksClient({ apiKey, baseUrl });
}