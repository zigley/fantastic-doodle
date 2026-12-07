import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isTerminalAlertDeliveryStatus,
  nextDeliveryAttemptCount,
} from "./alert-idempotency.ts";

describe("alert idempotency", () => {
  it("treats delivered, dry_run, and kill-switch rows as terminal", () => {
    assert.equal(isTerminalAlertDeliveryStatus("delivered"), true);
    assert.equal(isTerminalAlertDeliveryStatus("dry_run"), true);
    assert.equal(
      isTerminalAlertDeliveryStatus("suppressed_by_kill_switch"),
      true,
    );
  });

  it("retries failed and queued rows instead of inserting another alert", () => {
    assert.equal(isTerminalAlertDeliveryStatus("failed"), false);
    assert.equal(isTerminalAlertDeliveryStatus("queued"), false);
  });

  it("increments delivery attempts across BullMQ retries of the same job", () => {
    let attempts = 0;
    attempts = nextDeliveryAttemptCount(attempts);
    attempts = nextDeliveryAttemptCount(attempts);
    attempts = nextDeliveryAttemptCount(attempts);
    assert.equal(attempts, 3);
    assert.equal(nextDeliveryAttemptCount(null), 1);
    assert.equal(nextDeliveryAttemptCount(undefined), 1);
  });

  it("inserts one alert row across three failed webhook retries", () => {
    const rows: { jobId: string; status: string; attempts: number }[] = [];
    let webhookPosts = 0;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = rows.find((row) => row.jobId === "retry-job") ?? null;
      if (existing && isTerminalAlertDeliveryStatus(existing.status)) {
        continue;
      }
      if (!existing) {
        rows.push({ jobId: "retry-job", status: "queued", attempts: 0 });
      }
      const row = rows[0];
      assert.ok(row);
      webhookPosts += 1;
      row.status = "failed";
      row.attempts = nextDeliveryAttemptCount(row.attempts);
    }

    assert.equal(rows.length, 1);
    assert.equal(webhookPosts, 3);
    assert.equal(rows[0]?.attempts, 3);
    assert.equal(isTerminalAlertDeliveryStatus(rows[0]?.status ?? ""), false);
  });

  it("does not insert or re-POST after a delivered row exists for the jobId", () => {
    const rows = [
      { jobId: "done-job", status: "delivered", attempts: 1 },
    ];
    let inserts = 0;
    let webhookPosts = 0;

    const existing = rows.find((row) => row.jobId === "done-job") ?? null;
    if (existing && isTerminalAlertDeliveryStatus(existing.status)) {
      // skip
    } else if (!existing) {
      inserts += 1;
      webhookPosts += 1;
    }

    assert.equal(inserts, 0);
    assert.equal(webhookPosts, 0);
    assert.equal(rows.length, 1);
  });
});
