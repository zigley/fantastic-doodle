import { describe, it, expect, vi, beforeEach } from "vitest";
import { AlpacaMarketDataProvider } from "./alpaca.js";

type FetchJsonHost = {
  fetchJson: (url: string) => Promise<unknown>;
};

function spyOnFetchJson(provider: AlpacaMarketDataProvider) {
  return vi.spyOn(provider as unknown as FetchJsonHost, "fetchJson");
}

describe("AlpacaMarketDataProvider", () => {
  describe("getBars pagination", () => {
    let provider: AlpacaMarketDataProvider;
    let fetchJsonSpy: ReturnType<typeof spyOnFetchJson>;

    beforeEach(() => {
      provider = new AlpacaMarketDataProvider({
        apiKeyId: "test-key-id",
        apiSecretKey: "test-secret-key",
        dataBaseUrl: "https://data.alpaca.markets",
        paperBaseUrl: "https://paper-api.alpaca.markets",
        feed: "iex",
      });

      // Spy on the private fetchJson method
      fetchJsonSpy = spyOnFetchJson(provider);
    });

    it("should handle single-page response without next_page_token", async () => {
      const mockResponse = {
        bars: {
          AAPL: [
            {
              t: "2026-10-01T04:00:00Z",
              o: 150.0,
              h: 152.0,
              l: 149.0,
              c: 151.0,
              v: 1000000,
              vw: 150.5,
              n: 5000,
            },
          ],
        },
        next_page_token: null,
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getBars(
        ["AAPL"],
        "1Day",
        "2026-10-01T00:00:00Z",
        "2026-10-02T00:00:00Z"
      );

      expect(fetchJsonSpy).toHaveBeenCalledTimes(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.symbol).toBe("AAPL");
      expect(result.items[0]?.close).toBe(151.0);
    });

    it("should paginate through multiple pages with next_page_token", async () => {
      // First page with next_page_token
      const page1Response = {
        bars: {
          AAPL: [
            {
              t: "2026-10-01T04:00:00Z",
              o: 150.0,
              h: 152.0,
              l: 149.0,
              c: 151.0,
              v: 1000000,
              vw: 150.5,
              n: 5000,
            },
          ],
          MSFT: [
            {
              t: "2026-10-01T04:00:00Z",
              o: 350.0,
              h: 352.0,
              l: 349.0,
              c: 351.0,
              v: 500000,
              vw: 350.5,
              n: 3000,
            },
          ],
        },
        next_page_token: "page2token",
      };

      // Second page without next_page_token
      const page2Response = {
        bars: {
          NVDA: [
            {
              t: "2026-10-01T04:00:00Z",
              o: 450.0,
              h: 452.0,
              l: 449.0,
              c: 451.0,
              v: 750000,
              vw: 450.5,
              n: 4000,
            },
          ],
        },
        next_page_token: null,
      };

      fetchJsonSpy
        .mockResolvedValueOnce(page1Response)
        .mockResolvedValueOnce(page2Response);

      const result = await provider.getBars(
        ["AAPL", "MSFT", "NVDA"],
        "1Day",
        "2026-10-01T00:00:00Z",
        "2026-10-02T00:00:00Z"
      );

      // Should have called fetchJson twice (2 pages)
      expect(fetchJsonSpy).toHaveBeenCalledTimes(2);

      // First call should not have page_token
      expect(fetchJsonSpy.mock.calls[0]?.[0]).not.toContain("page_token");

      // Second call should have page_token=page2token
      expect(fetchJsonSpy.mock.calls[1]?.[0]).toContain("page_token=page2token");

      // Should have all 3 bars from both pages
      expect(result.items).toHaveLength(3);
      
      const symbols = result.items.map(b => b.symbol).sort();
      expect(symbols).toEqual(["AAPL", "MSFT", "NVDA"]);
      
      // Verify bar data
      const aaplBar = result.items.find(b => b.symbol === "AAPL");
      expect(aaplBar?.close).toBe(151.0);
      
      const msftBar = result.items.find(b => b.symbol === "MSFT");
      expect(msftBar?.close).toBe(351.0);
      
      const nvdaBar = result.items.find(b => b.symbol === "NVDA");
      expect(nvdaBar?.close).toBe(451.0);
    });

    it("should handle empty bars response", async () => {
      const mockResponse = {
        bars: {},
        next_page_token: null,
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getBars(
        ["UNKNOWN"],
        "1Day",
        "2026-10-01T00:00:00Z",
        "2026-10-02T00:00:00Z"
      );

      expect(result.items).toHaveLength(0);
      expect(result.data_quality_flags).toContain("empty_bars_response");
    });

    it("should stop pagination after max pages safety limit", async () => {
      // Mock infinite pagination scenario
      const mockResponse = {
        bars: {
          AAPL: [
            {
              t: "2026-10-01T04:00:00Z",
              o: 150.0,
              h: 152.0,
              l: 149.0,
              c: 151.0,
              v: 1000,
              vw: 150.5,
              n: 50,
            },
          ],
        },
        next_page_token: "always-has-token",
      };

      // Always return a response with next_page_token
      fetchJsonSpy.mockResolvedValue(mockResponse);

      const result = await provider.getBars(
        ["AAPL"],
        "1Day",
        "2026-10-01T00:00:00Z",
        "2026-10-02T00:00:00Z"
      );

      // Should stop at 100 pages (safety limit)
      expect(fetchJsonSpy).toHaveBeenCalledTimes(100);
      
      // Should have accumulated bars from all pages
      expect(result.items.length).toBeGreaterThan(0);
    });
  });

  describe("getSnapshots", () => {
    let provider: AlpacaMarketDataProvider;
    let fetchJsonSpy: ReturnType<typeof spyOnFetchJson>;

    beforeEach(() => {
      provider = new AlpacaMarketDataProvider({
        apiKeyId: "test-key-id",
        apiSecretKey: "test-secret-key",
        dataBaseUrl: "https://data.alpaca.markets",
        paperBaseUrl: "https://paper-api.alpaca.markets",
        feed: "iex",
      });

      fetchJsonSpy = spyOnFetchJson(provider);
    });

    it("should fetch snapshots and calculate gap %", async () => {
      const mockResponse = {
        AAPL: {
          latestTrade: {
            t: "2026-10-04T12:00:00Z",
            p: 155.0,
            s: 100,
          },
          prevDailyBar: {
            t: "2026-10-03T04:00:00Z",
            o: 150.0,
            h: 152.0,
            l: 149.0,
            c: 151.0,
            v: 1000000,
          },
          minuteBar: {
            t: "2026-10-04T12:00:00Z",
            o: 154.0,
            h: 155.5,
            l: 154.0,
            c: 155.0,
            v: 5000,
          },
        },
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getSnapshots(["AAPL"]);

      expect(result).toHaveLength(1);
      expect(result[0]?.symbol).toBe("AAPL");
      expect(result[0]?.latest_price).toBe(155.0);
      expect(result[0]?.prev_close).toBe(151.0);
      expect(result[0]?.gap_percent).toBeCloseTo(2.649, 2); // (155-151)/151 * 100
      expect(result[0]?.premarket_volume).toBe(5000);
    });

    it("should batch snapshots requests at 100 symbols", async () => {
      const symbols = Array.from({ length: 150 }, (_, i) => `SYM${i}`);
      
      const mockResponse1: Record<string, unknown> = {};
      for (let i = 0; i < 100; i++) {
        mockResponse1[`SYM${i}`] = {
          latestTrade: { t: "2026-10-04T12:00:00Z", p: 100 + i, s: 100 },
          prevDailyBar: { t: "2026-10-03T04:00:00Z", o: 100, h: 100, l: 100, c: 100, v: 1000 },
        };
      }
      
      const mockResponse2: Record<string, unknown> = {};
      for (let i = 100; i < 150; i++) {
        mockResponse2[`SYM${i}`] = {
          latestTrade: { t: "2026-10-04T12:00:00Z", p: 100 + i, s: 100 },
          prevDailyBar: { t: "2026-10-03T04:00:00Z", o: 100, h: 100, l: 100, c: 100, v: 1000 },
        };
      }

      fetchJsonSpy.mockResolvedValueOnce(mockResponse1).mockResolvedValueOnce(mockResponse2);

      const result = await provider.getSnapshots(symbols);

      expect(fetchJsonSpy).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(150);
      expect(result[0]?.symbol).toBe("SYM0");
      expect(result[149]?.symbol).toBe("SYM149");
    });

    it("should handle missing data gracefully", async () => {
      const mockResponse = {
        AAPL: {
          // No latestTrade, no minuteBar, no prevDailyBar
        },
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getSnapshots(["AAPL"]);

      expect(result).toHaveLength(1);
      expect(result[0]?.symbol).toBe("AAPL");
      expect(result[0]?.latest_price).toBeNull();
      expect(result[0]?.gap_percent).toBeNull();
    });

    it("should handle fetch errors and return null snapshots", async () => {
      fetchJsonSpy.mockRejectedValueOnce(new Error("Network error"));

      const result = await provider.getSnapshots(["AAPL", "MSFT"]);

      expect(result).toHaveLength(2);
      expect(result[0]?.symbol).toBe("AAPL");
      expect(result[0]?.latest_price).toBeNull();
      expect(result[1]?.symbol).toBe("MSFT");
      expect(result[1]?.latest_price).toBeNull();
    });

    it("should use dailyBar.c as gap base when dailyBar is before today (ET)", async () => {
      // Simulate a premarket scenario where dailyBar is the prior session's close.
      // Pin the clock (Mon 2026-10-05 08:15 ET) so the test doesn't depend on the UTC/ET date split.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-05T12:15:00Z"));
      const yesterdayStr = "2026-10-02T20:00:00Z"; // Friday's close
      try {

      const mockResponse = {
        AAPL: {
          latestTrade: { t: "2026-10-04T10:00:00Z", p: 155.0, s: 100 },
          dailyBar: { t: yesterdayStr, o: 150, h: 152, l: 149, c: 151, v: 10000000 }, // Yesterday
          prevDailyBar: { t: "2026-10-02T20:00:00Z", o: 148, h: 150, l: 147, c: 149, v: 10000000 }, // Day before
        },
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getSnapshots(["AAPL"]);

      expect(result).toHaveLength(1);
      expect(result[0]?.symbol).toBe("AAPL");
      expect(result[0]?.prev_close).toBe(151); // Should use dailyBar.c (yesterday's close)
      expect(result[0]?.gap_percent).toBeCloseTo(2.649, 2); // (155-151)/151 * 100
      } finally {
        vi.useRealTimers();
      }
    });

    it("should use prevDailyBar.c as gap base when dailyBar is today or missing", async () => {
      // Simulate intraday scenario where dailyBar is today
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0] + "T14:00:00Z"; // Today intraday

      const mockResponse = {
        AAPL: {
          latestTrade: { t: "2026-10-04T14:30:00Z", p: 155.0, s: 100 },
          dailyBar: { t: todayStr, o: 151, h: 156, l: 150, c: 155, v: 5000000 }, // Today's partial bar
          prevDailyBar: { t: "2026-10-03T20:00:00Z", o: 150, h: 152, l: 149, c: 151, v: 10000000 }, // Yesterday
        },
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse);

      const result = await provider.getSnapshots(["AAPL"]);

      expect(result).toHaveLength(1);
      expect(result[0]?.symbol).toBe("AAPL");
      expect(result[0]?.prev_close).toBe(151); // Should use prevDailyBar.c (yesterday's close)
      expect(result[0]?.gap_percent).toBeCloseTo(2.649, 2); // (155-151)/151 * 100
    });

    it("should handle ET date boundary correctly at 23:30 UTC", async () => {
      // At 23:30 UTC (19:30 ET), it's still the same day in ET
      // Mock current time as 2026-10-04 23:30 UTC = 2026-10-04 19:30 ET
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-10-04T23:30:00Z"));

      try {
        // DailyBar timestamp is from same day (2026-10-04) but earlier
        const mockResponse = {
          AAPL: {
            latestTrade: { t: "2026-10-04T23:25:00Z", p: 155.0, s: 100 },
            dailyBar: { t: "2026-10-04T14:00:00Z", o: 151, h: 156, l: 150, c: 154, v: 8000000 }, // Same day
            prevDailyBar: { t: "2026-10-03T20:00:00Z", o: 150, h: 152, l: 149, c: 151, v: 10000000 },
          },
        };

        fetchJsonSpy.mockResolvedValueOnce(mockResponse);

        const result = await provider.getSnapshots(["AAPL"]);

        expect(result).toHaveLength(1);
        // At 23:30 UTC (19:30 ET), dailyBar from earlier same day is NOT "before today"
        // so should use prevDailyBar.c
        expect(result[0]?.prev_close).toBe(151);
        expect(result[0]?.gap_percent).toBeCloseTo(2.649, 2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("getNews", () => {
    let provider: AlpacaMarketDataProvider;
    let fetchJsonSpy: ReturnType<typeof spyOnFetchJson>;

    beforeEach(() => {
      provider = new AlpacaMarketDataProvider({
        apiKeyId: "test-key-id",
        apiSecretKey: "test-secret-key",
        dataBaseUrl: "https://data.alpaca.markets",
        paperBaseUrl: "https://paper-api.alpaca.markets",
        feed: "iex",
      });

      fetchJsonSpy = spyOnFetchJson(provider);
    });

    it("should fetch news articles with pagination", async () => {
      const mockResponse1 = {
        news: [
          {
            id: 1,
            headline: "Apple announces new product",
            author: "John Doe",
            created_at: "2026-10-04T10:00:00Z",
            updated_at: "2026-10-04T10:00:00Z",
            summary: "Apple announced a new product today",
            url: "https://example.com/article1",
            symbols: ["AAPL"],
            source: "Example News",
          },
        ],
        next_page_token: "page2token",
      };

      const mockResponse2 = {
        news: [
          {
            id: 2,
            headline: "Microsoft earnings beat",
            author: "Jane Smith",
            created_at: "2026-10-04T09:00:00Z",
            updated_at: "2026-10-04T09:00:00Z",
            summary: "Microsoft reported strong earnings",
            url: "https://example.com/article2",
            symbols: ["MSFT"],
            source: "Financial Times",
          },
        ],
        next_page_token: null,
      };

      fetchJsonSpy.mockResolvedValueOnce(mockResponse1).mockResolvedValueOnce(mockResponse2);

      const result = await provider.getNews(["AAPL", "MSFT"], "2026-10-03T00:00:00Z", 50);

      expect(fetchJsonSpy).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(2);
      expect(result[0]?.headline).toBe("Apple announces new product");
      expect(result[1]?.headline).toBe("Microsoft earnings beat");
    });

    it("should handle empty symbols array", async () => {
      const result = await provider.getNews([], "2026-10-03T00:00:00Z", 50);
      expect(result).toEqual([]);
      expect(fetchJsonSpy).not.toHaveBeenCalled();
    });

    it("should handle fetch errors gracefully", async () => {
      fetchJsonSpy.mockRejectedValueOnce(new Error("Network error"));

      const result = await provider.getNews(["AAPL"], "2026-10-03T00:00:00Z", 50);

      expect(result).toEqual([]);
    });
  });
});
