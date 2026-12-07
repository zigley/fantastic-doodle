import { describe, expect, it } from "vitest";
import {
  bindScheduledRunId,
  isScheduledRunPlaceholder,
  isScheduledScoutOrigin,
  SCHEDULED_RUN_PLACEHOLDER,
} from "./placeholder-run.js";

describe("bindScheduledRunId", () => {
  it("reuses a real run id without creating or persisting", async () => {
    const runId = "77777777-7777-4777-a777-777777777777";
    let creates = 0;
    let persists = 0;
    const bound = await bindScheduledRunId({
      researchRunId: runId,
      createRun: async () => {
        creates += 1;
        return { id: "should-not-create" };
      },
      persistJobRunId: async () => {
        persists += 1;
      },
    });
    expect(bound.runId).toBe(runId);
    expect(bound.createdFromPlaceholder).toBe(false);
    expect(creates).toBe(0);
    expect(persists).toBe(0);
  });

  it("creates once from the placeholder and retries reuse the persisted id", async () => {
    const createdId = "88888888-8888-4888-a888-888888888888";
    const jobData = { researchRunId: SCHEDULED_RUN_PLACEHOLDER as string };
    const createdIds: string[] = [];

    async function processAttempt() {
      return bindScheduledRunId({
        researchRunId: jobData.researchRunId,
        createRun: async () => {
          createdIds.push(createdId);
          return { id: createdId };
        },
        persistJobRunId: async (runId) => {
          jobData.researchRunId = runId;
        },
      });
    }

    const first = await processAttempt();
    expect(isScheduledRunPlaceholder(SCHEDULED_RUN_PLACEHOLDER)).toBe(true);
    expect(first.createdFromPlaceholder).toBe(true);
    expect(first.runId).toBe(createdId);
    expect(jobData.researchRunId).toBe(createdId);
    expect(createdIds).toHaveLength(1);

    const retry = await processAttempt();
    expect(retry.createdFromPlaceholder).toBe(false);
    expect(retry.runId).toBe(createdId);
    expect(createdIds).toHaveLength(1);
    expect(isScheduledRunPlaceholder(jobData.researchRunId)).toBe(false);
  });

  it("throws when persistJobRunId fails after createRun", async () => {
    const createdId = "99999999-9999-4999-a999-999999999999";
    let actualRunId: string = SCHEDULED_RUN_PLACEHOLDER;
    await expect(
      bindScheduledRunId({
        researchRunId: SCHEDULED_RUN_PLACEHOLDER,
        createRun: async () => {
          actualRunId = createdId;
          return { id: createdId };
        },
        persistJobRunId: async () => {
          throw new Error("redis unavailable");
        },
      }),
    ).rejects.toThrow("redis unavailable");
    expect(actualRunId).toBe(createdId);
    expect(isScheduledRunPlaceholder(actualRunId)).toBe(false);
  });

  it("treats a persisted retry as scheduled origin so universe seed/refresh still run", async () => {
    const createdId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const jobData: {
      researchRunId: string;
      boundFromPlaceholder?: boolean;
    } = { researchRunId: SCHEDULED_RUN_PLACEHOLDER };

    const first = await bindScheduledRunId({
      researchRunId: jobData.researchRunId,
      createRun: async () => ({ id: createdId }),
      persistJobRunId: async (runId) => {
        jobData.researchRunId = runId;
        jobData.boundFromPlaceholder = true;
      },
    });
    expect(
      isScheduledScoutOrigin(
        jobData.boundFromPlaceholder === undefined
          ? { createdFromPlaceholder: first.createdFromPlaceholder }
          : {
              createdFromPlaceholder: first.createdFromPlaceholder,
              boundFromPlaceholder: jobData.boundFromPlaceholder,
            },
      ),
    ).toBe(true);

    const retry = await bindScheduledRunId({
      researchRunId: jobData.researchRunId,
      createRun: async () => ({ id: "should-not-create" }),
      persistJobRunId: async () => {
        throw new Error("should not persist on retry");
      },
    });
    expect(retry.createdFromPlaceholder).toBe(false);
    expect(retry.runId).toBe(createdId);
    expect(
      isScheduledScoutOrigin(
        jobData.boundFromPlaceholder === undefined
          ? { createdFromPlaceholder: retry.createdFromPlaceholder }
          : {
              createdFromPlaceholder: retry.createdFromPlaceholder,
              boundFromPlaceholder: jobData.boundFromPlaceholder,
            },
      ),
    ).toBe(true);
    expect(
      isScheduledScoutOrigin({
        createdFromPlaceholder: false,
      }),
    ).toBe(false);
  });
});
