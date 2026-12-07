import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  attachScheduledJobOpts,
  DEFAULT_JOB_OPTIONS,
  DEFAULT_QUEUE_OPTIONS,
} from "./constants.ts";

describe("scheduled job retry opts", () => {
  it("attaches three attempts so BullMQ retries a failed cron job", () => {
    const attached = attachScheduledJobOpts({
      name: "universe-scan-v2-scheduled",
      data: { researchRunId: "__PLACEHOLDER__", sector: "Information Technology" },
    });

    assert.equal(DEFAULT_JOB_OPTIONS.attempts, 3);
    assert.equal(DEFAULT_JOB_OPTIONS.backoff.type, "exponential");
    assert.equal(DEFAULT_JOB_OPTIONS.backoff.delay, 2000);
    assert.equal(DEFAULT_QUEUE_OPTIONS.defaultJobOptions, DEFAULT_JOB_OPTIONS);

    assert.equal(attached.opts.attempts, 3);
    assert.equal(attached.opts, DEFAULT_JOB_OPTIONS);
    assert.equal(attached.name, "universe-scan-v2-scheduled");
    assert.equal(attached.data.researchRunId, "__PLACEHOLDER__");
  });

  it("does not drop existing job fields", () => {
    const attached = attachScheduledJobOpts({
      name: "news-ingest-premarket-scheduled",
      data: { tickers: [] as string[], lookbackHours: 72 },
    });
    assert.deepEqual(attached.data, { tickers: [], lookbackHours: 72 });
    assert.equal(attached.opts.attempts, 3);
  });
});
