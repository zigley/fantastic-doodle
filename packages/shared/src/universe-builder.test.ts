import { describe, it, expect } from "vitest";
import {
  UNIVERSE_CONFIGS,
  computeMarketCap,
  compute20DayAvgDollarVolume,
  applyUniverseFilters,
  rankByLiquidity,
  type UniverseCandidate,
} from "./universe-builder.js";

describe("universe-builder", () => {
  describe("computeMarketCap", () => {
    it("should compute market cap from price and shares", () => {
      expect(computeMarketCap(50, 10_000_000)).toBe(500_000_000);
      expect(computeMarketCap(2.5, 100_000_000)).toBe(250_000_000);
    });

    it("should return null for missing or invalid data", () => {
      expect(computeMarketCap(null, 10_000_000)).toBeNull();
      expect(computeMarketCap(50, null)).toBeNull();
      expect(computeMarketCap(50, 0)).toBeNull();
      expect(computeMarketCap(50, -1000)).toBeNull();
    });
  });

  describe("compute20DayAvgDollarVolume", () => {
    it("should compute average dollar volume", () => {
      const bars = [
        { close: 10, volume: 100_000 },
        { close: 11, volume: 110_000 },
        { close: 12, volume: 120_000 },
      ];
      const avg = compute20DayAvgDollarVolume(bars);
      expect(avg).toBeCloseTo((10 * 100_000 + 11 * 110_000 + 12 * 120_000) / 3, 2);
    });

    it("should return null for empty bars", () => {
      expect(compute20DayAvgDollarVolume([])).toBeNull();
    });

    it("should handle exactly 20 bars", () => {
      const bars = Array(20).fill({ close: 100, volume: 50_000 });
      const avg = compute20DayAvgDollarVolume(bars);
      expect(avg).toBe(100 * 50_000);
    });
  });

  describe("applyUniverseFilters - Small Cap", () => {
    const config = UNIVERSE_CONFIGS["Small Cap"];

    it("should accept eligible Small Cap stock", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 5.0,
        avgDollarVolume20d: 2_000_000,
        marketCap: 100_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(true);
      expect(result.exclusionReason).toBeNull();
      expect(result.flags).toContain("LIQUIDITY_CAUTION");
    });

    it("should reject stock below min price", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 0.5,
        avgDollarVolume20d: 2_000_000,
        marketCap: 100_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toContain("price_below_min");
    });

    it("should reject stock below min market cap", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 5.0,
        avgDollarVolume20d: 2_000_000,
        marketCap: 30_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toBe("market_cap_below_min");
    });

    it("should reject stock above max market cap", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 50.0,
        avgDollarVolume20d: 5_000_000,
        marketCap: 3_000_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toBe("market_cap_above_max");
    });

    it("should reject stock below min avg dollar volume", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 5.0,
        avgDollarVolume20d: 500_000,
        marketCap: 100_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toContain("avg_dollar_volume_below_min");
    });

    it("should reject OTC exchange for Small Cap", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "OTCQB",
        lastPrice: 5.0,
        avgDollarVolume20d: 2_000_000,
        marketCap: 100_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toBe("otc_excluded");
    });

    it("should add HIGH_RISK_MICROCAP flag for price < $5", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 3.5,
        avgDollarVolume20d: 2_000_000,
        marketCap: 100_000_000,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(true);
      expect(result.flags).toContain("HIGH_RISK_MICROCAP");
    });
  });

  describe("applyUniverseFilters - OTC", () => {
    const config = UNIVERSE_CONFIGS["OTC"];

    it("should accept eligible OTC stock", () => {
      const candidate = {
        ticker: "OTCTEST",
        securityName: "OTC Test Corp",
        exchange: "OTCQB",
        lastPrice: 0.50,
        avgDollarVolume20d: 200_000,
        marketCap: null,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(true);
      expect(result.exclusionReason).toBeNull();
      expect(result.flags).toContain("OTC_MARKET");
    });

    it("should reject non-OTC exchange for OTC universe", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 0.50,
        avgDollarVolume20d: 200_000,
        marketCap: null,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toBe("non_otc_excluded");
    });

    it("should reject stock below $0.01", () => {
      const candidate = {
        ticker: "OTCTEST",
        securityName: "OTC Test Corp",
        exchange: "OTCQB",
        lastPrice: 0.005,
        avgDollarVolume20d: 200_000,
        marketCap: null,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toContain("price_below_min");
    });
  });

  describe("applyUniverseFilters - Information Technology", () => {
    const config = UNIVERSE_CONFIGS["Information Technology"];

    it("should accept eligible IT stock", () => {
      const candidate = {
        ticker: "AAPL",
        securityName: "Apple Inc.",
        exchange: "NASDAQ",
        lastPrice: 150.0,
        avgDollarVolume20d: 50_000_000,
        marketCap: null,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(true);
      expect(result.exclusionReason).toBeNull();
    });

    it("should reject stock below $3", () => {
      const candidate = {
        ticker: "TEST",
        securityName: "Test Corp",
        exchange: "NASDAQ",
        lastPrice: 2.5,
        avgDollarVolume20d: 50_000_000,
        marketCap: null,
      };
      const result = applyUniverseFilters(candidate, config);
      expect(result.eligible).toBe(false);
      expect(result.exclusionReason).toContain("price_below_min");
    });
  });

  describe("rankByLiquidity", () => {
    it("should rank candidates by avg dollar volume descending", () => {
      const candidates: UniverseCandidate[] = [
        {
          ticker: "LOW",
          securityName: "Low Vol",
          exchange: "NYSE",
          lastPrice: 10,
          avgDollarVolume20d: 1_000_000,
          marketCap: null,
          eligible: true,
          exclusionReason: null,
          flags: [],
        },
        {
          ticker: "HIGH",
          securityName: "High Vol",
          exchange: "NYSE",
          lastPrice: 20,
          avgDollarVolume20d: 10_000_000,
          marketCap: null,
          eligible: true,
          exclusionReason: null,
          flags: [],
        },
        {
          ticker: "MID",
          securityName: "Mid Vol",
          exchange: "NYSE",
          lastPrice: 15,
          avgDollarVolume20d: 5_000_000,
          marketCap: null,
          eligible: true,
          exclusionReason: null,
          flags: [],
        },
      ];

      const ranked = rankByLiquidity(candidates);
      expect(ranked.map((c) => c.ticker)).toEqual(["HIGH", "MID", "LOW"]);
    });

    it("should filter out ineligible candidates", () => {
      const candidates: UniverseCandidate[] = [
        {
          ticker: "ELIGIBLE",
          securityName: "Eligible Corp",
          exchange: "NYSE",
          lastPrice: 10,
          avgDollarVolume20d: 5_000_000,
          marketCap: null,
          eligible: true,
          exclusionReason: null,
          flags: [],
        },
        {
          ticker: "INELIGIBLE",
          securityName: "Ineligible Corp",
          exchange: "NYSE",
          lastPrice: 1,
          avgDollarVolume20d: 10_000_000,
          marketCap: null,
          eligible: false,
          exclusionReason: "price_below_min",
          flags: [],
        },
      ];

      const ranked = rankByLiquidity(candidates);
      expect(ranked.length).toBe(1);
      expect(ranked[0]!.ticker).toBe("ELIGIBLE");
    });
  });
});
