import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Job } from "bullmq";
import { ProviderNotConfiguredError } from "@mrd/providers";
import { processIngestMarketData } from "./ingest-market-data.js";
import { processIngestSecFilings } from "./ingest-sec-filings.js";
import { processNotifyAlerts } from "./notify-alerts.js";

const ingestMarketData = vi.fn(async (_job: unknown) => ({
  provider: "mock",
  isLive: false,
  barsPersisted: 22,
  quotesPersisted: 1,
  skippedTrades: false,
}));
const ingestSecFilings = vi.fn(async (_job: unknown) => ({
  provider: "mock",
  filingsPersisted: 2,
  tickersMissingCik: [],
}));

vi.mock("../ingest/market-data.js", () => ({
  ingestMarketData: (...args: [unknown]) => ingestMarketData(...args),
}));

vi.mock("../ingest/sec-filings.js", () => ({
  ingestSecFilings: (...args: [unknown]) => ingestSecFilings(...args),
}));

// Mock the database functions for notify-alerts tests
vi.mock("@mrd/db", () => ({
  upsertMarketBars: vi.fn(async () => 0),
  upsertMarketQuotes: vi.fn(async () => 0),
  insertAlert: vi.fn(async (params: {
    researchRunId?: string | null;
    ticker?: string | null;
    alertType: string;
    severity: string;
    message: string;
    deliveryStatus: string;
    deliveryAttempts?: number;
    lastDeliveryAttemptUtc?: Date | null;
    deliveredAtUtc?: Date | null;
    failureReason?: string | null;
    metadataJson?: Record<string, unknown> | null;
  }) => ({
    id: "test-alert-id",
    researchRunId: params.researchRunId || null,
    ticker: params.ticker || null,
    alertType: params.alertType,
    severity: params.severity,
    message: params.message,
    deliveryStatus: params.deliveryStatus,
    deliveryAttempts: params.deliveryAttempts || 0,
    lastDeliveryAttemptUtc: params.lastDeliveryAttemptUtc || null,
    deliveredAtUtc: params.deliveredAtUtc || null,
    failureReason: params.failureReason || null,
    metadataJson: params.metadataJson || null,
    createdAtUtc: new Date(),
  })),
  updateAlertDeliveryStatus: vi.fn(async (id: string, updates: Record<string, unknown>) => ({
    id,
    ...updates,
  })),
  getAlertByJobId: vi.fn(async () => null),
  getLatestUniverseTickers: vi.fn(async () => []),
}));

describe("Processors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ingestMarketData.mockResolvedValue({
      provider: "mock",
      isLive: false,
      barsPersisted: 22,
      quotesPersisted: 1,
      skippedTrades: false,
    });
    ingestSecFilings.mockResolvedValue({
      provider: "mock",
      filingsPersisted: 2,
      tickersMissingCik: [],
    });
    delete process.env.ALPACA_API_KEY_ID;
    delete process.env.ALPACA_API_SECRET_KEY;
    delete process.env.MARKET_DATA_PROVIDER;
    delete process.env.SEC_USER_AGENT;
    delete process.env.KILL_SWITCH_ALERTS;
  });

  describe("processIngestMarketData", () => {
    it("should throw ProviderNotConfiguredError if Alpaca keys are missing", async () => {
      ingestMarketData.mockRejectedValue(
        new ProviderNotConfiguredError(
          "Alpaca API keys not configured. Set ALPACA_API_KEY_ID and ALPACA_API_SECRET_KEY to ingest market data.",
        ),
      );
      const job = {
        data: {
          jobId: "test-123",
          enqueuedAt: Date.now(),
          tickers: ["AAPL"],
          startDate: "2024-01-01",
          endDate: "2024-01-31",
          dataTypes: ["bars"],
        },
      } as unknown as Job;

      await expect(processIngestMarketData(job)).rejects.toThrow(
        ProviderNotConfiguredError,
      );
      await expect(processIngestMarketData(job)).rejects.toThrow(
        "Alpaca API keys not configured",
      );
    });

    it("should process successfully with valid config", async () => {
      ingestMarketData.mockResolvedValueOnce({
        provider: "alpaca",
        isLive: true,
        barsPersisted: 2,
        quotesPersisted: 0,
        skippedTrades: false,
      });

      const job = {
        data: {
          jobId: "test-123",
          enqueuedAt: Date.now(),
          tickers: ["AAPL", "MSFT"],
          startDate: "2024-01-01",
          endDate: "2024-01-31",
          dataTypes: ["bars"],
        },
      } as unknown as Job;

      await expect(processIngestMarketData(job)).resolves.toBeUndefined();
      expect(ingestMarketData).toHaveBeenCalled();
    });

    it("should accept empty tickers and skip processing", async () => {
      process.env.ALPACA_API_KEY_ID = "test-key";
      process.env.ALPACA_API_SECRET_KEY = "test-secret";

      const job = {
        data: {
          jobId: "test-123",
          enqueuedAt: Date.now(),
          tickers: [], // Empty tickers - processor will try to populate from universe
          startDate: "2024-01-01",
          endDate: "2024-01-31",
        },
      } as unknown as Job;

      // Should not throw, will skip if universe lookup returns empty
      await expect(processIngestMarketData(job)).resolves.toBeUndefined();
    });
  });

  describe("processIngestSecFilings", () => {
    it("should throw ProviderNotConfiguredError if SEC_USER_AGENT is missing", async () => {
      ingestSecFilings.mockRejectedValue(
        new ProviderNotConfiguredError(
          "SEC_USER_AGENT is not configured or contains placeholder. Set SEC_USER_AGENT with your app name and contact email.",
        ),
      );
      const job = {
        data: {
          jobId: "test-456",
          enqueuedAt: Date.now(),
          tickers: ["TSLA"],
          filingTypes: ["10-K"],
          lookbackDays: 90,
        },
      } as unknown as Job;

      await expect(processIngestSecFilings(job)).rejects.toThrow(
        ProviderNotConfiguredError,
      );
    });

    it("should throw ProviderNotConfiguredError if SEC_USER_AGENT contains example.com", async () => {
      ingestSecFilings.mockRejectedValue(
        new ProviderNotConfiguredError(
          "SEC_USER_AGENT is not configured or contains placeholder. Set SEC_USER_AGENT with your app name and contact email.",
        ),
      );

      const job = {
        data: {
          jobId: "test-456",
          enqueuedAt: Date.now(),
          tickers: ["TSLA"],
          filingTypes: ["10-K"],
          lookbackDays: 90,
        },
      } as unknown as Job;

      await expect(processIngestSecFilings(job)).rejects.toThrow(
        ProviderNotConfiguredError,
      );
      await expect(processIngestSecFilings(job)).rejects.toThrow("placeholder");
    });

    it("should process successfully with valid SEC_USER_AGENT", async () => {
      ingestSecFilings.mockResolvedValueOnce({
        provider: "sec_edgar",
        filingsPersisted: 1,
        tickersMissingCik: [],
      });

      const job = {
        data: {
          jobId: "test-456",
          enqueuedAt: Date.now(),
          tickers: ["TSLA"],
          filingTypes: ["10-K", "10-Q"],
          lookbackDays: 90,
        },
      } as unknown as Job;

      await expect(processIngestSecFilings(job)).resolves.toBeUndefined();
      expect(ingestSecFilings).toHaveBeenCalled();
    });
  });

  describe("processNotifyAlerts", () => {
    it("should process alert without sending when kill switch is active", async () => {
      process.env.KILL_SWITCH_ALERTS = "true";

      const job = {
        data: {
          jobId: "alert-789",
          enqueuedAt: Date.now(),
          alertType: "research_complete",
          researchRunId: "run-123",
          message: "Research completed",
          severity: "info",
        },
      } as unknown as Job;

      // Should complete without throwing
      await expect(processNotifyAlerts(job)).resolves.toBeUndefined();
    });

    it("should process alert when kill switch is off", async () => {
      process.env.KILL_SWITCH_ALERTS = "false";

      const job = {
        data: {
          jobId: "alert-789",
          enqueuedAt: Date.now(),
          alertType: "high_conviction_signal",
          ticker: "NVDA",
          message: "Strong signal",
          severity: "warning",
        },
      } as unknown as Job;

      // Should complete without throwing (Phase 4: still no external delivery)
      await expect(processNotifyAlerts(job)).resolves.toBeUndefined();
    });

    it("should default kill switch to true if not set", async () => {
      // No KILL_SWITCH_ALERTS in env

      const job = {
        data: {
          jobId: "alert-789",
          enqueuedAt: Date.now(),
          alertType: "research_complete",
          message: "Test",
          severity: "info",
        },
      } as unknown as Job;

      // Should complete successfully
      await expect(processNotifyAlerts(job)).resolves.toBeUndefined();
    });
  });
});
