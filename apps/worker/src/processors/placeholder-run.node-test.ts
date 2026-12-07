import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bindScheduledRunId,
  isScheduledRunPlaceholder,
  isScheduledScoutOrigin,
  SCHEDULED_RUN_PLACEHOLDER,
} from "./placeholder-run.ts";

describe("scheduled scout origin after persist", () => {
  it("keeps scheduled origin on retry once the run id is bound", async () => {
    const createdId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const jobData: {
      researchRunId: string;
      boundFromPlaceholder?: boolean;
      universeRefreshOnly?: boolean;
    } = {
      researchRunId: SCHEDULED_RUN_PLACEHOLDER,
      universeRefreshOnly: true,
    };

    const first = await bindScheduledRunId({
      researchRunId: jobData.researchRunId,
      createRun: async () => ({ id: createdId }),
      persistJobRunId: async (runId) => {
        jobData.researchRunId = runId;
        jobData.boundFromPlaceholder = true;
      },
    });
    assert.equal(first.createdFromPlaceholder, true);
    assert.equal(jobData.boundFromPlaceholder, true);

    const retry = await bindScheduledRunId({
      researchRunId: jobData.researchRunId,
      createRun: async () => ({ id: "should-not-create" }),
      persistJobRunId: async () => {
        throw new Error("should not persist on retry");
      },
    });
    assert.equal(retry.createdFromPlaceholder, false);
    assert.equal(retry.runId, createdId);
    assert.equal(isScheduledRunPlaceholder(retry.runId), false);
    assert.equal(
      isScheduledScoutOrigin(
        jobData.boundFromPlaceholder === undefined
          ? { createdFromPlaceholder: retry.createdFromPlaceholder }
          : {
              createdFromPlaceholder: retry.createdFromPlaceholder,
              boundFromPlaceholder: jobData.boundFromPlaceholder,
            },
      ),
      true,
    );
  });

  it("does not treat API-created jobs as scheduled origin", () => {
    assert.equal(
      isScheduledScoutOrigin({
        createdFromPlaceholder: false,
      }),
      false,
    );
  });
});
