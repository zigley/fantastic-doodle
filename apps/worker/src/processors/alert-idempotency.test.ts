import { describe, it, expect } from "vitest";
import {
  isTerminalAlertDeliveryStatus,
  nextDeliveryAttemptCount,
} from "./alert-idempotency.js";

describe("alert-idempotency helpers", () => {
  it("skips retries for terminal delivery statuses", () => {
    expect(isTerminalAlertDeliveryStatus("delivered")).toBe(true);
    expect(isTerminalAlertDeliveryStatus("dry_run")).toBe(true);
    expect(isTerminalAlertDeliveryStatus("suppressed_by_kill_switch")).toBe(
      true,
    );
    expect(isTerminalAlertDeliveryStatus("failed")).toBe(false);
    expect(isTerminalAlertDeliveryStatus("queued")).toBe(false);
  });

  it("increments delivery attempts from the persisted count", () => {
    expect(nextDeliveryAttemptCount(0)).toBe(1);
    expect(nextDeliveryAttemptCount(2)).toBe(3);
    expect(nextDeliveryAttemptCount(null)).toBe(1);
  });
});
