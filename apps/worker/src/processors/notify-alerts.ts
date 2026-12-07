import type { Job } from "bullmq";
import type { NotifyAlertsJob } from "../queues/payloads.js";
import { notifyAlertsJobSchema } from "../queues/payloads.js";
import { getAlertByJobId, insertAlert, updateAlertDeliveryStatus } from "@mrd/db";
import {
  isTerminalAlertDeliveryStatus,
  nextDeliveryAttemptCount,
} from "./alert-idempotency.js";

/**
 * Processor for alert notification jobs.
 * Phase 8: PERSIST ALWAYS + send external notifications when kill switch is OFF.
 *
 * IMPORTANT: This processor respects KILL_SWITCH_ALERTS and research-only posture.
 * - Alerts are ALWAYS persisted to the database
 * - External delivery (webhook/telegram/smtp) only when KILL_SWITCH_ALERTS=false
 * - Supports ALERT_DRY_RUN=true for testing without real delivery
 */
export async function processNotifyAlerts(
  job: Job<NotifyAlertsJob>,
): Promise<void> {
  const data = notifyAlertsJobSchema.parse(job.data);

  console.log(
    `[notify-alerts] Processing job ${data.jobId} - ${data.alertType}`,
  );

  // Check kill switch
  const killSwitchAlerts =
    process.env.KILL_SWITCH_ALERTS?.toLowerCase() !== "false";
  const dryRun = process.env.ALERT_DRY_RUN?.toLowerCase() === "true";
  const webhookUrl = process.env.ALERT_WEBHOOK_URL;

  // Determine delivery status
  let deliveryStatus: string;
  if (dryRun) {
    deliveryStatus = "dry_run";
  } else if (killSwitchAlerts) {
    deliveryStatus = "suppressed_by_kill_switch";
  } else {
    deliveryStatus = "queued";
  }

  const existing = await getAlertByJobId(data.jobId);
  if (existing && isTerminalAlertDeliveryStatus(existing.deliveryStatus)) {
    console.log(
      `[notify-alerts] Alert ${existing.id} already ${existing.deliveryStatus} for job ${data.jobId}; skipping retry`,
    );
    return;
  }

  // Persist once per job. BullMQ retries must reuse the same row so a failed
  // webhook cannot multiply alert records or fire duplicate deliveries after
  // a later success.
  let alert = existing;
  if (!alert) {
    const insertParams: {
      alertType: string;
      severity: string;
      message: string;
      deliveryStatus: string;
      deliveryAttempts: number;
      metadataJson: Record<string, unknown>;
      researchRunId?: string;
      ticker?: string;
    } = {
      alertType: data.alertType,
      severity: data.severity,
      message: data.message,
      deliveryStatus,
      deliveryAttempts: 0,
      metadataJson: {
        jobId: data.jobId,
        enqueuedAt: data.enqueuedAt,
      },
    };

    if (data.researchRunId) {
      insertParams.researchRunId = data.researchRunId;
    }
    if (data.ticker) {
      insertParams.ticker = data.ticker;
    }

    const inserted = await insertAlert(insertParams);
    if (!inserted) {
      throw new Error("Failed to persist alert to database");
    }
    alert = inserted;

    console.log(
      `[notify-alerts] Alert ${alert.id} persisted with status: ${deliveryStatus}`,
    );
  } else {
    console.log(
      `[notify-alerts] Reusing alert ${alert.id} for job ${data.jobId} (status: ${alert.deliveryStatus})`,
    );
  }

  // Log alert details
  console.log(`[notify-alerts] Alert details:`, {
    id: alert.id,
    type: data.alertType,
    severity: data.severity,
    message: data.message,
    ticker: data.ticker,
    researchRunId: data.researchRunId,
  });

  // If kill switch is on or dry run, we're done
  if (killSwitchAlerts) {
    console.log(
      `[notify-alerts] KILL_SWITCH_ALERTS is active - alert logged but not delivered`,
    );
    return;
  }

  if (dryRun) {
    console.log(
      `[notify-alerts] ALERT_DRY_RUN is active - alert logged but not delivered`,
    );
    return;
  }

  // Attempt external delivery
  const deliveryAttempts = nextDeliveryAttemptCount(alert.deliveryAttempts);
  const lastDeliveryAttemptUtc = new Date();
  
  try {
    // Webhook delivery
    if (webhookUrl) {
      const webhookPayload: {
        id: string;
        type: string;
        severity: string;
        message: string;
        ticker?: string;
        researchRunId?: string;
        createdAt: string;
      } = {
        id: alert.id,
        type: data.alertType,
        severity: data.severity,
        message: data.message,
        createdAt: alert.createdAtUtc.toISOString(),
      };
      
      // Only include optional fields if they exist
      if (data.ticker) {
        webhookPayload.ticker = data.ticker;
      }
      if (data.researchRunId) {
        webhookPayload.researchRunId = data.researchRunId;
      }
      
      await deliverWebhook(webhookUrl, webhookPayload);

      // Update as delivered
      await updateAlertDeliveryStatus(alert.id, {
        deliveryStatus: "delivered",
        deliveryAttempts,
        lastDeliveryAttemptUtc,
        deliveredAtUtc: new Date(),
      });

      console.log(`[notify-alerts] Alert ${alert.id} delivered via webhook`);
    } else {
      // No webhook configured - mark as delivered anyway (fail open for non-critical alerts)
      await updateAlertDeliveryStatus(alert.id, {
        deliveryStatus: "delivered",
        deliveryAttempts,
        lastDeliveryAttemptUtc,
        deliveredAtUtc: new Date(),
        failureReason: "No webhook URL configured",
      });

      console.log(
        `[notify-alerts] Alert ${alert.id} marked delivered (no webhook configured)`,
      );
    }

    // Telegram delivery (stub - fail closed)
    if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
      console.log(
        `[notify-alerts] Telegram delivery not implemented - would send to chat ${process.env.TELEGRAM_CHAT_ID}`,
      );
    }

    // SMTP delivery (stub - fail closed)
    if (process.env.ALERT_SMTP_HOST && process.env.ALERT_SMTP_TO) {
      console.log(
        `[notify-alerts] SMTP delivery not implemented - would send to ${process.env.ALERT_SMTP_TO}`,
      );
    }
  } catch (error) {
    // Update as failed
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";

    await updateAlertDeliveryStatus(alert.id, {
      deliveryStatus: "failed",
      deliveryAttempts,
      lastDeliveryAttemptUtc,
      failureReason: errorMessage,
    });

    console.error(
      `[notify-alerts] Alert ${alert.id} delivery failed:`,
      errorMessage,
    );
    throw error; // Re-throw to let BullMQ retry
  }

  console.log(`[notify-alerts] Job ${data.jobId} completed`);
}

/**
 * Deliver alert via webhook.
 */
async function deliverWebhook(
  url: string,
  payload: {
    id: string;
    type: string;
    severity: string;
    message: string;
    ticker?: string;
    researchRunId?: string;
    createdAt: string;
  },
): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "market-research-desk/0.1",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(
      `Webhook delivery failed: ${response.status} ${response.statusText}`,
    );
  }
}
