import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Job } from "bullmq";
import type { MarketDataProvider } from "@mrd/providers";
import { subtractUtcHours } from "@mrd/shared";
import type { IngestNewsJob } from "../queues/payloads.js";
import { processIngestNews } from "./ingest-news.js";

function asMock<T>(value: unknown): T {
  return value as T;
}

vi.mock("@mrd/providers", () => ({
  createMarketDataProvider: vi.fn(),
  ProviderNotConfiguredError: class ProviderNotConfiguredError extends Error {},
}));

const { mockGetLatestUniverseTickers } = vi.hoisted(() => ({
  mockGetLatestUniverseTickers: vi.fn((_sector: string) => Promise.resolve(["AAPL", "MSFT"])),
}));

vi.mock("@mrd/db", () => ({
  insertSourceDocuments: vi.fn(),
  insertNewsEvents: vi.fn(),
  getLatestUniverseTickers: mockGetLatestUniverseTickers,
}));

vi.mock("@mrd/shared", async () => {
  const actual = await vi.importActual<typeof import("@mrd/shared")>("@mrd/shared");
  return {
    ...actual,
    getTechnologySectorUniverse: vi.fn(() => [
      { ticker: "AAPL", securityName: "Apple Inc.", sector: "Information Technology", eligible: true },
      { ticker: "MSFT", securityName: "Microsoft Corporation", sector: "Information Technology", eligible: true },
    ]),
  };
});

describe("processIngestNews", () => {
  const mockJob = {
    data: {
      jobId: "test-job-1",
      enqueuedAt: Date.now(),
      tickers: ["AAPL", "MSFT"],
      lookbackHours: 24,
    },
  } as unknown as Job<IngestNewsJob>;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.ALPACA_API_KEY_ID = "test-key-id";
    process.env.ALPACA_API_SECRET_KEY = "test-secret-key";
  });

  afterEach(() => {
    delete process.env.ALPACA_API_KEY_ID;
    delete process.env.ALPACA_API_SECRET_KEY;
  });

  it("should fetch news and store in database", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { insertSourceDocuments, insertNewsEvents } = await import("@mrd/db");

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([
        {
          id: "news-1",
          headline: "Apple announces new product",
          summary: "Apple Inc. announced a new product today.",
          author: "John Doe",
          url: "https://example.com/news-1",
          published_at: "2026-10-04T12:00:00Z",
          symbols: ["AAPL"],
          source: "Example News",
        },
        {
          id: "news-2",
          headline: "Microsoft quarterly results",
          summary: "Microsoft reported strong quarterly results.",
          author: "Jane Smith",
          url: "https://example.com/news-2",
          published_at: "2026-10-04T14:00:00Z",
          symbols: ["MSFT"],
          source: "Business Wire",
        },
      ]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));
    vi.mocked(insertSourceDocuments).mockResolvedValue([
      { id: "doc-1", url: "https://example.com/news-1", contentSha256: "hash1" },
      { id: "doc-2", url: "https://example.com/news-2", contentSha256: "hash2" },
    ]);
    vi.mocked(insertNewsEvents).mockResolvedValue([
      { id: "event-1" },
      { id: "event-2" },
    ]);

    await processIngestNews(mockJob);

    expect(createMarketDataProvider).toHaveBeenCalledWith("alpaca");
    const start: unknown = mockProvider.getNews.mock.calls[0]?.[1];
    if (typeof start !== "string") {
      throw new Error("getNews start must be an ISO timestamp");
    }
    const startMs = Date.parse(start);
    const expectedMs = subtractUtcHours(new Date(), mockJob.data.lookbackHours).getTime();
    expect(Number.isNaN(startMs)).toBe(false);
    expect(Math.abs(startMs - expectedMs)).toBeLessThan(5_000);
    expect(mockProvider.getNews).toHaveBeenCalledWith(["AAPL", "MSFT"], start, 50);
    expect(insertSourceDocuments).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          sourceType: "news",
          title: "Apple announces new product",
          url: "https://example.com/news-1",
        }),
        expect.objectContaining({
          sourceType: "news",
          title: "Microsoft quarterly results",
          url: "https://example.com/news-2",
        }),
      ]),
    );
    expect(insertNewsEvents).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          ticker: "AAPL",
          headline: "Apple announces new product",
        }),
        expect.objectContaining({
          ticker: "MSFT",
          headline: "Microsoft quarterly results",
        }),
      ]),
    );
  });

  it("should populate tickers from universe if empty", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { getLatestUniverseTickers } = await import("@mrd/db");

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));
    vi.mocked(getLatestUniverseTickers).mockResolvedValue(["AAPL", "MSFT"]);

    const jobWithEmptyTickers = {
      data: {
        jobId: "test-job-2",
        enqueuedAt: Date.now(),
        tickers: [],
        lookbackHours: 24,
      },
    } as unknown as Job<IngestNewsJob>;

    await processIngestNews(jobWithEmptyTickers);

    expect(getLatestUniverseTickers).toHaveBeenCalledWith("Information Technology");
    expect(mockProvider.getNews).toHaveBeenCalledWith(
      ["AAPL", "MSFT"],
      expect.any(String),
      50,
    );
  });

  it("should handle multi-symbol articles", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { insertSourceDocuments, insertNewsEvents } = await import("@mrd/db");

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([
        {
          id: "news-multi",
          headline: "Tech sector roundup",
          summary: "Apple and Microsoft both saw gains.",
          author: "Tech Reporter",
          url: "https://example.com/news-multi",
          published_at: "2026-10-04T16:00:00Z",
          symbols: ["AAPL", "MSFT"],
          source: "Tech News",
        },
      ]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));
    vi.mocked(insertSourceDocuments).mockResolvedValue([
      { id: "doc-multi", url: "https://example.com/news-multi", contentSha256: "hash-multi" },
    ]);
    vi.mocked(insertNewsEvents).mockResolvedValue([
      { id: "event-aapl" },
      { id: "event-msft" },
    ]);

    await processIngestNews(mockJob);

    expect(insertNewsEvents).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          ticker: "AAPL",
          headline: "Tech sector roundup",
          sourceDocumentId: "doc-multi",
        }),
        expect.objectContaining({
          ticker: "MSFT",
          headline: "Tech sector roundup",
          sourceDocumentId: "doc-multi",
        }),
      ]),
    );
  });

  it("should skip if no tickers after population", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { getLatestUniverseTickers } = await import("@mrd/db");

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));
    vi.mocked(getLatestUniverseTickers).mockResolvedValue([]);

    const jobWithEmptyTickers = {
      data: {
        jobId: "test-job-3",
        enqueuedAt: Date.now(),
        tickers: [],
        sectors: ["Healthcare"], // Not supported
        lookbackHours: 24,
      },
    } as unknown as Job<IngestNewsJob>;

    await expect(processIngestNews(jobWithEmptyTickers)).resolves.not.toThrow();
    expect(mockProvider.getNews).not.toHaveBeenCalled();
  });

  it("should throw if Alpaca keys not configured", async () => {
    delete process.env.ALPACA_API_KEY_ID;
    delete process.env.ALPACA_API_SECRET_KEY;

    await expect(processIngestNews(mockJob)).rejects.toThrow(
      "Alpaca API keys not configured",
    );
  });

  it("should skip if no news articles fetched", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { insertSourceDocuments } = await import("@mrd/db");

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));

    await processIngestNews(mockJob);

    expect(mockProvider.getNews).toHaveBeenCalled();
    expect(insertSourceDocuments).not.toHaveBeenCalled();
  });

  it("should populate tickers from all active universes when empty", async () => {
    const { createMarketDataProvider } = await import("@mrd/providers");
    const { getLatestUniverseTickers } = await import("@mrd/db");

    // Mock multiple universe responses
    mockGetLatestUniverseTickers.mockImplementation((sector: string) => {
      if (sector === "Information Technology") return Promise.resolve(["AAPL", "MSFT", "NVDA"]);
      if (sector === "Health Care") return Promise.resolve(["LLY", "UNH"]);
      if (sector === "Energy") return Promise.resolve(["XOM", "CVX"]);
      if (sector === "Small Cap") return Promise.resolve(["SMOL", "TINY"]);
      if (sector === "OTC") return Promise.resolve(["OTCX"]);
      return Promise.resolve([]);
    });

    const mockProvider = {
      name: "alpaca",
      getNews: vi.fn().mockResolvedValue([]),
    };

    vi.mocked(createMarketDataProvider).mockReturnValue(asMock<MarketDataProvider>(mockProvider));

    const jobWithEmptyTickers = {
      data: {
        jobId: "test-job-multi-universe",
        enqueuedAt: Date.now(),
        tickers: [],
        lookbackHours: 24,
      },
    } as unknown as Job<IngestNewsJob>;

    process.env.ENABLE_SMALL_CAP_UNIVERSE = "true";
    process.env.ENABLE_OTC_UNIVERSE = "false";
    process.env.ENABLE_HEALTHCARE_UNIVERSE = "true";
    process.env.ENABLE_ENERGY_UNIVERSE = "true";

    await processIngestNews(jobWithEmptyTickers);

    expect(getLatestUniverseTickers).toHaveBeenCalledWith("Information Technology");
    expect(getLatestUniverseTickers).toHaveBeenCalledWith("Health Care");
    expect(getLatestUniverseTickers).toHaveBeenCalledWith("Energy");
    expect(getLatestUniverseTickers).toHaveBeenCalledWith("Small Cap");
    expect(getLatestUniverseTickers).not.toHaveBeenCalledWith("OTC");
    
    // Should dedupe and call getNews with combined tickers
    expect(mockProvider.getNews).toHaveBeenCalledWith(
      expect.arrayContaining(["AAPL", "MSFT", "NVDA", "LLY", "UNH", "XOM", "CVX", "SMOL", "TINY"]),
      expect.any(String),
      50,
    );

    delete process.env.ENABLE_SMALL_CAP_UNIVERSE;
    delete process.env.ENABLE_OTC_UNIVERSE;
    delete process.env.ENABLE_HEALTHCARE_UNIVERSE;
    delete process.env.ENABLE_ENERGY_UNIVERSE;
  });
});
