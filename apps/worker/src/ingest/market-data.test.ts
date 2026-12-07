import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderNotConfiguredError } from "@mrd/providers";
import { getAppConfig } from "@mrd/shared";
import { insertSourceRawPayload, upsertMarketBars } from "@mrd/db";
import type { IngestMarketDataJob } from "../queues/payloads.js";

vi.mock("@mrd/db", () => ({
  insertSourceRawPayload: vi.fn(async () => ({ id: "raw-1" })),
  upsertMarketBars: vi.fn(async (rows: unknown[]) => rows.length),
  upsertMarketQuote: vi.fn(async () => ({ symbol: "FIX1" })),
}));

vi.mock("@mrd/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mrd/shared")>();
  return {
    ...actual,
    getAppConfig: vi.fn(),
  };
});

import { ingestMarketData } from "./market-data.js";

function job(overrides: Partial<IngestMarketDataJob> = {}): IngestMarketDataJob {
  const end = new Date();
  const start = new Date(end.getTime() - 45 * 24 * 60 * 60 * 1000);
  return {
    jobId: "job-market-1",
    enqueuedAt: Date.now(),
    tickers: ["FIX1"],
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    dataTypes: ["bars", "quotes"],
    ...overrides,
  };
}

describe("ingestMarketData", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.ALPACA_API_KEY_ID;
    delete process.env.ALPACA_API_SECRET_KEY;
  });

  it("fails closed without Alpaca keys when fixtures are off", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: false } as ReturnType<
      typeof getAppConfig
    >);
    await expect(ingestMarketData(job())).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
    expect(upsertMarketBars).not.toHaveBeenCalled();
  });

  it("persists labeled FIX1 fixture bars without live Alpaca when fixtures are on", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: true } as ReturnType<
      typeof getAppConfig
    >);
    const result = await ingestMarketData(job());
    expect(result.provider).toBe("mock");
    expect(result.isLive).toBe(false);
    expect(result.barsPersisted).toBeGreaterThan(14);
    expect(insertSourceRawPayload).toHaveBeenCalled();
    expect(upsertMarketBars).toHaveBeenCalled();
    const rows = vi.mocked(upsertMarketBars).mock.calls[0]?.[0];
    expect(rows?.every((row) => row.symbol === "FIX1")).toBe(true);
  });

  it("sends ALPACA_DATA_FEED on live bar requests", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: false } as ReturnType<
      typeof getAppConfig
    >);
    process.env.ALPACA_API_KEY_ID = "test-key";
    process.env.ALPACA_API_SECRET_KEY = "test-secret";
    process.env.ALPACA_DATA_FEED = "iex";
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ bars: {}, next_page_token: null }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await ingestMarketData(
      job({ tickers: ["AAPL"], dataTypes: ["bars"] }),
    );

    expect(result.provider).toBe("alpaca");
    const requestedUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(requestedUrl).toContain("feed=iex");
    expect(requestedUrl).not.toContain("feed=undefined");
    vi.unstubAllGlobals();
  });

  it("skips trades without inventing prints", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: true } as ReturnType<
      typeof getAppConfig
    >);
    const result = await ingestMarketData(
      job({ dataTypes: ["trades"], tickers: ["FIX1"] }),
    );
    expect(result.skippedTrades).toBe(true);
    expect(result.barsPersisted).toBe(0);
    expect(upsertMarketBars).not.toHaveBeenCalled();
  });
});
