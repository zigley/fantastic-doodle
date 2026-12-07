/**
 * Idempotency helpers for notify-alerts.
 *
 * BullMQ retries the same job payload. Inserting a new alerts row on every
 * attempt duplicates the audit trail and can re-POST a webhook that already
 * succeeded. Terminal statuses must be skipped; failed/queued rows are reused.
 */
export const TERMINAL_ALERT_DELIVERY_STATUSES = [
  "delivered",
  "dry_run",
  "suppressed_by_kill_switch",
] as const;

export type TerminalAlertDeliveryStatus =
  (typeof TERMINAL_ALERT_DELIVERY_STATUSES)[number];

export function isTerminalAlertDeliveryStatus(
  status: string,
): status is TerminalAlertDeliveryStatus {
  return (TERMINAL_ALERT_DELIVERY_STATUSES as readonly string[]).includes(
    status,
  );
}

export function nextDeliveryAttemptCount(
  previousAttempts: number | null | undefined,
): number {
  return (previousAttempts ?? 0) + 1;
}
