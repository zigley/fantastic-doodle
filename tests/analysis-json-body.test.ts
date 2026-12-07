import { describe, expect, it } from "vitest";
import { triggerAnalysisRequestSchema } from "../packages/schemas/src/index.js";
import { parseOptionalJsonBody } from "../apps/api/src/json-body.js";

describe("parseOptionalJsonBody", () => {
  it("treats missing, null, and empty object bodies as all-candidates", () => {
    for (const body of [undefined, null, {}]) {
      const parsed = parseOptionalJsonBody(triggerAnalysisRequestSchema, body);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        expect(parsed.data.candidate_ids).toBeUndefined();
      }
    }
  });

  it("rejects invalid candidate_ids instead of coercing them", () => {
    const parsed = parseOptionalJsonBody(triggerAnalysisRequestSchema, {
      candidate_ids: ["not-a-uuid"],
    });
    expect(parsed.success).toBe(false);
  });
});
