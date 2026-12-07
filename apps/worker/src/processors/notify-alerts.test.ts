import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { Job } from "bullmq";
import { processNotifyAlerts } from "./notify-alerts.js";
import type { NotifyAlertsJob } from "../queues/payloads.js";

type InsertAlertParams = {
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
};

// Mock the database functions
vi.mock("@mrd/db", () => ({
  insertAlert: vi.fn(async (params: InsertAlertParams) => ({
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
}));

describe("processNotifyAlerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Clear environment variables
    delete process.env.KILL_SWITCH_ALERTS;
    delete process.env.ALERT_DRY_RUN;
    delete process.env.ALERT_WEBHOOK_URL;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should persist alert when kill switch is active (default)", async () => {
    const job = {
      data: {
        jobId: "test-job-1",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
        researchRunId: "run-123",
        ticker: "AAPL",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    const { insertAlert } = await import("@mrd/db");
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
        deliveryStatus: "suppressed_by_kill_switch",
      }),
    );
  });

  it("should persist alert when kill switch is explicitly on", async () => {
    process.env.KILL_SWITCH_ALERTS = "true";

    const job = {
      data: {
        jobId: "test-job-2",
        enqueuedAt: Date.now(),
        alertType: "high_conviction_signal",
        severity: "warning",
        message: "High conviction signal detected",
        ticker: "MSFT",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    const { insertAlert } = await import("@mrd/db");
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        alertType: "high_conviction_signal",
        severity: "warning",
        deliveryStatus: "suppressed_by_kill_switch",
      }),
    );
  });

  it("should persist and deliver alert when kill switch is off and webhook is configured", async () => {
    process.env.KILL_SWITCH_ALERTS = "false";
    process.env.ALERT_WEBHOOK_URL = "https://webhook.example.com/alert";

    // Mock fetch
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
    })) as unknown as typeof fetch;

    const job = {
      data: {
        jobId: "test-job-3",
        enqueuedAt: Date.now(),
        alertType: "risk_threshold_breach",
        severity: "critical",
        message: "Risk threshold breached",
        ticker: "TSLA",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    const { insertAlert, updateAlertDeliveryStatus } =
      await import("@mrd/db");

    // Should insert with queued status
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        alertType: "risk_threshold_breach",
        severity: "critical",
        deliveryStatus: "queued",
      }),
    );

    // Should call webhook
    expect(fetch).toHaveBeenCalledWith(
      "https://webhook.example.com/alert",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          "Content-Type": "application/json",
        }),
      }),
    );

    // Should update to delivered
    expect(updateAlertDeliveryStatus).toHaveBeenCalledWith(
      "test-alert-id",
      expect.objectContaining({
        deliveryStatus: "delivered",
        deliveryAttempts: 1,
      }),
    );
  });

  it("should mark as failed when webhook delivery fails", async () => {
    process.env.KILL_SWITCH_ALERTS = "false";
    process.env.ALERT_WEBHOOK_URL = "https://webhook.example.com/alert";

    // Mock fetch to fail
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    })) as unknown as typeof fetch;

    const job = {
      data: {
        jobId: "test-job-4",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await expect(processNotifyAlerts(job)).rejects.toThrow();

    const { updateAlertDeliveryStatus } = await import("@mrd/db");

    // Should update to failed
    expect(updateAlertDeliveryStatus).toHaveBeenCalledWith(
      "test-alert-id",
      expect.objectContaining({
        deliveryStatus: "failed",
        deliveryAttempts: 1,
        failureReason: expect.stringContaining("500"),
      }),
    );
  });

  it("should mark as dry_run when dry run mode is enabled", async () => {
    process.env.ALERT_DRY_RUN = "true";

    const job = {
      data: {
        jobId: "test-job-5",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    const { insertAlert } = await import("@mrd/db");
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryStatus: "dry_run",
      }),
    );
  });

  it("should mark as delivered even without webhook when kill switch is off", async () => {
    process.env.KILL_SWITCH_ALERTS = "false";
    // No ALERT_WEBHOOK_URL set

    const job = {
      data: {
        jobId: "test-job-6",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    const { insertAlert, updateAlertDeliveryStatus } =
      await import("@mrd/db");

    // Should insert with queued status
    expect(insertAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryStatus: "queued",
      }),
    );

    // Should update to delivered with failure reason
    expect(updateAlertDeliveryStatus).toHaveBeenCalledWith(
      "test-alert-id",
      expect.objectContaining({
        deliveryStatus: "delivered",
        failureReason: "No webhook URL configured",
      }),
    );
  });

  it("should reuse the same alert row when BullMQ retries a failed delivery", async () => {
    process.env.KILL_SWITCH_ALERTS = "false";
    process.env.ALERT_WEBHOOK_URL = "https://webhook.example.com/alert";

    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    })) as unknown as typeof fetch;

    const { insertAlert, getAlertByJobId, updateAlertDeliveryStatus } =
      await import("@mrd/db");

    type AlertRow = {
      id: string;
      researchRunId: string | null;
      ticker: string | null;
      alertType: string;
      severity: string;
      message: string;
      deliveryStatus: string;
      deliveryAttempts: number;
      lastDeliveryAttemptUtc: Date | null;
      deliveredAtUtc: Date | null;
      failureReason: string | null;
      metadataJson: Record<string, unknown> | null;
      createdAtUtc: Date;
    };

    const rows: AlertRow[] = [];

    vi.mocked(getAlertByJobId).mockImplementation(async (jobId: string) => {
      return (
        rows.find((row) => row.metadataJson?.["jobId"] === jobId) ?? null
      );
    });

    vi.mocked(insertAlert).mockImplementation(async (params) => {
      const row: AlertRow = {
        id: "alert-once",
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
      };
      rows.push(row);
      return row;
    });

    vi.mocked(updateAlertDeliveryStatus).mockImplementation(
      async (id, updates) => {
        const row = rows.find((candidate) => candidate.id === id);
        if (!row) return null;
        Object.assign(row, updates);
        return row;
      },
    );

    const job = {
      data: {
        jobId: "retry-job-1",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await expect(processNotifyAlerts(job)).rejects.toThrow();
    await expect(processNotifyAlerts(job)).rejects.toThrow();
    await expect(processNotifyAlerts(job)).rejects.toThrow();

    expect(insertAlert).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(updateAlertDeliveryStatus).toHaveBeenLastCalledWith(
      "alert-once",
      expect.objectContaining({
        deliveryStatus: "failed",
        deliveryAttempts: 3,
      }),
    );
  });

  it("should not insert or re-POST when the jobId was already delivered", async () => {
    process.env.KILL_SWITCH_ALERTS = "false";
    process.env.ALERT_WEBHOOK_URL = "https://webhook.example.com/alert";

    global.fetch = vi.fn() as unknown as typeof fetch;

    const { insertAlert, getAlertByJobId, updateAlertDeliveryStatus } =
      await import("@mrd/db");

    vi.mocked(getAlertByJobId).mockResolvedValueOnce({
      id: "already-delivered",
      researchRunId: null,
      ticker: null,
      alertType: "research_complete",
      severity: "info",
      message: "Test alert",
      deliveryStatus: "delivered",
      deliveryAttempts: 1,
      lastDeliveryAttemptUtc: new Date(),
      deliveredAtUtc: new Date(),
      failureReason: null,
      metadataJson: { jobId: "test-job-delivered" },
      createdAtUtc: new Date(),
    });

    const job = {
      data: {
        jobId: "test-job-delivered",
        enqueuedAt: Date.now(),
        alertType: "research_complete",
        severity: "info",
        message: "Test alert",
      },
    } as unknown as Job<NotifyAlertsJob>;

    await processNotifyAlerts(job);

    expect(insertAlert).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(updateAlertDeliveryStatus).not.toHaveBeenCalled();
  });
});
