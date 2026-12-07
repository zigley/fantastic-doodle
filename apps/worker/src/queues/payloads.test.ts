import { describe, it, expect } from "vitest";
import {
  ingestMarketDataJobSchema,
  ingestSecFilingsJobSchema,
  researchSectorScoutJobSchema,
  notifyAlertsJobSchema,
} from "./payloads.js";

describe("Queue Payloads", () => {
  describe("ingestMarketDataJobSchema", () => {
    it("should validate valid market data job", () => {
      const validJob = {
        jobId: "test-123",
        enqueuedAt: Date.now(),
        tickers: ["AAPL", "MSFT"],
        startDate: "2024-01-01",
        endDate: "2024-01-31",
        dataTypes: ["bars"],
      };

      const result = ingestMarketDataJobSchema.safeParse(validJob);
      expect(result.success).toBe(true);
    });

    it("should allow empty tickers for scheduled jobs", () => {
      const jobWithEmptyTickers = {
        jobId: "test-123",
        enqueuedAt: Date.now(),
        tickers: [],
        startDate: "",
        endDate: "",
      };

      const result = ingestMarketDataJobSchema.safeParse(jobWithEmptyTickers);
      expect(result.success).toBe(true);
    });

    it("should use default dataTypes if not provided", () => {
      const job = {
        jobId: "test-123",
        enqueuedAt: Date.now(),
        tickers: ["AAPL"],
        startDate: "2024-01-01",
        endDate: "2024-01-31",
      };

      const result = ingestMarketDataJobSchema.parse(job);
      expect(result.dataTypes).toEqual(["bars"]);
    });
  });

  describe("ingestSecFilingsJobSchema", () => {
    it("should validate valid SEC filings job", () => {
      const validJob = {
        jobId: "test-456",
        enqueuedAt: Date.now(),
        tickers: ["TSLA"],
        filingTypes: ["10-K", "10-Q"],
        lookbackDays: 180,
      };

      const result = ingestSecFilingsJobSchema.safeParse(validJob);
      expect(result.success).toBe(true);
    });

    it("should use default values", () => {
      const job = {
        jobId: "test-456",
        enqueuedAt: Date.now(),
        tickers: ["TSLA"],
      };

      const result = ingestSecFilingsJobSchema.parse(job);
      expect(result.filingTypes).toEqual(["10-K", "10-Q", "8-K"]);
      expect(result.lookbackDays).toBe(90);
    });
  });

  describe("researchSectorScoutJobSchema", () => {
    it("should validate valid sector scout job", () => {
      const validJob = {
        jobId: "test-789",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long",
      };

      const result = researchSectorScoutJobSchema.safeParse(validJob);
      expect(result.success).toBe(true);
    });

    it("should require research run ID", () => {
      const invalidJob = {
        jobId: "test-789",
        enqueuedAt: Date.now(),
        sector: "Information Technology",
        direction: "long",
      };

      const result = researchSectorScoutJobSchema.safeParse(invalidJob);
      expect(result.success).toBe(false);
    });

    it("should only allow valid directions", () => {
      const invalidJob = {
        jobId: "test-789",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        sector: "Information Technology",
        direction: "sideways", // Invalid
      };

      const result = researchSectorScoutJobSchema.safeParse(invalidJob);
      expect(result.success).toBe(false);
    });

    it("keeps boundFromPlaceholder on a persisted scheduled retry payload", () => {
      const result = researchSectorScoutJobSchema.safeParse({
        jobId: "scheduled-it-long",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long",
        boundFromPlaceholder: true,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.boundFromPlaceholder).toBe(true);
      }
    });
  });

  describe("notifyAlertsJobSchema", () => {
    it("should validate valid alert job", () => {
      const validJob = {
        jobId: "alert-123",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        researchRunId: "run-456",
        message: "Research completed successfully",
        severity: "info",
      };

      const result = notifyAlertsJobSchema.safeParse(validJob);
      expect(result.success).toBe(true);
    });

    it("should use default severity", () => {
      const job = {
        jobId: "alert-123",
        enqueuedAt: Date.now(),
        alertType: "high_conviction_signal",
        ticker: "NVDA",
        message: "Strong signal detected",
      };

      const result = notifyAlertsJobSchema.parse(job);
      expect(result.severity).toBe("info");
    });

    it("should only allow valid alert types", () => {
      const invalidJob = {
        jobId: "alert-123",
        enqueuedAt: Date.now(),
        alertType: "invalid_type",
        message: "Test message",
      };

      const result = notifyAlertsJobSchema.safeParse(invalidJob);
      expect(result.success).toBe(false);
    });
  });
});
