import { envString } from "@mrd/shared";
import { ProviderCapabilityError, ProviderNotConfiguredError } from "../errors.js";
import type { SecEdgarProvider, SecCompanySubmissions, SecCompanyFacts } from "./types.js";

const PLACEHOLDER_MARKERS = ["contact@example.com", "example.com"];
const EDGAR_BASE_URL = "https://data.sec.gov";
// company_tickers.json is served from www.sec.gov, not data.sec.gov (404 NoSuchKey there).
const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";

export class SecEdgarClient implements SecEdgarProvider {
  constructor(private readonly userAgent: string) {}

  isUserAgentConfigured(): boolean {
    return this.userAgent.trim().length > 0;
  }

  isUserAgentPlaceholder(): boolean {
    const lowered = this.userAgent.toLowerCase();
    return PLACEHOLDER_MARKERS.some((marker) => lowered.includes(marker));
  }

  getUserAgent(): string {
    return this.userAgent;
  }

  private async fetchJsonAndRaw<T>(url: string): Promise<{ data: T; raw: string }> {
    if (this.isUserAgentPlaceholder()) {
      throw new ProviderNotConfiguredError(
        "SEC_USER_AGENT contains placeholder value; must use real app name and contact",
      );
    }

    const response = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent": this.userAgent,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(20_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      throw new ProviderCapabilityError(
        `SEC EDGAR API error (${response.status}): ${raw}`,
        "SEC_API_ERROR",
      );
    }

    return { data: JSON.parse(raw) as T, raw };
  }

  private async fetchJson<T>(url: string): Promise<T> {
    const { data } = await this.fetchJsonAndRaw<T>(url);
    return data;
  }

  async getCompanySubmissionsWithRaw(
    cik: string,
  ): Promise<{ data: SecCompanySubmissions; raw: string }> {
    this.requireReady("getCompanySubmissions");

    try {
      const paddedCik = cik.padStart(10, "0");
      const url = `${EDGAR_BASE_URL}/submissions/CIK${paddedCik}.json`;
      return await this.fetchJsonAndRaw<SecCompanySubmissions>(url);
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch company submissions: ${error instanceof Error ? error.message : String(error)}`,
        "SEC_FETCH_ERROR",
      );
    }
  }

  async getTickerToCikMap(): Promise<Record<string, string>> {
    this.requireReady("getTickerToCikMap");

    try {
      const url = SEC_TICKERS_URL;
      const response = await this.fetchJson<
        Record<
          string,
          {
            cik_str: number;
            ticker: string;
            title: string;
          }
        >
      >(url);

      const map: Record<string, string> = {};
      for (const entry of Object.values(response)) {
        // Pad CIK to 10 digits with leading zeros
        const cik = String(entry.cik_str).padStart(10, "0");
        map[entry.ticker.toUpperCase()] = cik;
      }
      return map;
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch ticker-to-CIK map: ${error instanceof Error ? error.message : String(error)}`,
        "SEC_FETCH_ERROR",
      );
    }
  }

  async getCompanySubmissions(cik: string): Promise<SecCompanySubmissions> {
    return (await this.getCompanySubmissionsWithRaw(cik)).data;
  }

  async getCompanyFacts(cik: string): Promise<SecCompanyFacts> {
    this.requireReady("getCompanyFacts");

    try {
      // Pad CIK to 10 digits with leading zeros
      const paddedCik = cik.padStart(10, "0");
      const url = `${EDGAR_BASE_URL}/api/xbrl/companyfacts/CIK${paddedCik}.json`;
      return await this.fetchJson<SecCompanyFacts>(url);
    } catch (error) {
      if (error instanceof ProviderCapabilityError || error instanceof ProviderNotConfiguredError) {
        throw error;
      }
      throw new ProviderCapabilityError(
        `Failed to fetch company facts: ${error instanceof Error ? error.message : String(error)}`,
        "SEC_FETCH_ERROR",
      );
    }
  }

  /**
   * Latest cover-page shares outstanding (dei:EntityCommonStockSharesOutstanding) per ticker,
   * from SEC XBRL frames for the last four calendar quarters. Real filed data only; tickers
   * without a recent filing are simply absent from the map.
   */
  async getSharesOutstandingByTicker(now: Date = new Date()): Promise<Map<string, { shares: number; asOf: string }>> {
    this.requireReady("getSharesOutstandingByTicker");

    const tickers = await this.fetchJson<Record<string, { cik_str: number; ticker: string }>>(
      SEC_TICKERS_URL,
    );

    const frames: string[] = [];
    let year = now.getUTCFullYear();
    let quarter = Math.floor(now.getUTCMonth() / 3) + 1;
    for (let i = 0; i < 4; i++) {
      frames.push(`CY${year}Q${quarter}I`);
      quarter--;
      if (quarter === 0) {
        quarter = 4;
        year--;
      }
    }

    const byCik = new Map<number, { shares: number; asOf: string }>();
    for (const frame of frames) {
      let response: { data: Array<{ cik: number; val: number; end: string }> };
      try {
        response = await this.fetchJson(`${EDGAR_BASE_URL}/api/xbrl/frames/dei/EntityCommonStockSharesOutstanding/shares/${frame}.json`);
      } catch (error) {
        // Frames for the current quarter may not exist yet
        if (error instanceof ProviderCapabilityError && error.message.includes("(404)")) continue;
        throw error;
      }
      for (const row of response.data) {
        if (!(row.val > 0)) continue;
        const previous = byCik.get(row.cik);
        if (!previous || row.end > previous.asOf) byCik.set(row.cik, { shares: row.val, asOf: row.end });
      }
    }

    const result = new Map<string, { shares: number; asOf: string }>();
    for (const entry of Object.values(tickers)) {
      const shares = byCik.get(entry.cik_str);
      if (shares) result.set(entry.ticker.toUpperCase(), shares);
    }
    return result;
  }

  private requireReady(method: string): void {
    if (!this.isUserAgentConfigured()) {
      throw new ProviderNotConfiguredError(
        `SecEdgarClient.${method} requires SEC_USER_AGENT (app name + contact)`,
      );
    }
  }
}

export function createSecEdgarClient(): SecEdgarClient {
  return new SecEdgarClient(envString("SEC_USER_AGENT", ""));
}
