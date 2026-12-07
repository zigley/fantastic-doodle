import { describe, it, expect } from "vitest";
import { sanitizeLlmMetadata, coerceToUuid, coerceToIsoTimestamp } from "./llm-output-sanitizer.js";

describe("llm-output-sanitizer", () => {
  describe("coerceToUuid", () => {
    it("should return valid UUID unchanged", () => {
      const uuid = "550e8400-e29b-41d4-a716-446655440000";
      expect(coerceToUuid(uuid, "fallback")).toBe(uuid);
    });

    it("should return fallback for invalid UUID", () => {
      expect(coerceToUuid("run_20261004_pubm_fund", "fallback-uuid")).toBe("fallback-uuid");
      expect(coerceToUuid("cva_20261004_182413", "fallback-uuid")).toBe("fallback-uuid");
      expect(coerceToUuid("not-a-uuid", "fallback-uuid")).toBe("fallback-uuid");
    });

    it("should return fallback for non-string values", () => {
      expect(coerceToUuid(null, "fallback-uuid")).toBe("fallback-uuid");
      expect(coerceToUuid(undefined, "fallback-uuid")).toBe("fallback-uuid");
      expect(coerceToUuid(123, "fallback-uuid")).toBe("fallback-uuid");
    });
  });

  describe("coerceToIsoTimestamp", () => {
    it("should return valid ISO timestamp unchanged", () => {
      const iso = "2026-10-04T18:00:00.000Z";
      expect(coerceToIsoTimestamp(iso, "fallback")).toBe(iso);
    });

    it("should convert parseable date strings to ISO", () => {
      const result = coerceToIsoTimestamp("2026-10-04", "fallback");
      expect(result).toMatch(/^2026-10-04T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });

    it("should return fallback for invalid dates", () => {
      expect(coerceToIsoTimestamp("not-a-date", "fallback-iso")).toBe("fallback-iso");
      expect(coerceToIsoTimestamp(null, "fallback-iso")).toBe("fallback-iso");
      expect(coerceToIsoTimestamp(undefined, "fallback-iso")).toBe("fallback-iso");
    });
  });

  describe("sanitizeLlmMetadata", () => {
    it("should overwrite invalid run_id with real UUID from context", () => {
      const llmOutput = {
        run_id: "run_20261004_pubm_fund", // Model invented this
        ticker: "AAPL",
        verdict: "approved",
      };

      const realRunId = "550e8400-e29b-41d4-a716-446655440000";
      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: realRunId,
      });

      expect(sanitized.run_id).toBe(realRunId);
      expect(sanitized.ticker).toBe("AAPL");
      expect(sanitized.verdict).toBe("approved");
    });

    it("should overwrite agent_name when provided in context", () => {
      const llmOutput = {
        run_id: "cva_20261004_182413",
        agent_name: "wrong_agent",
      };

      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        agentName: "catalyst_verifier",
      });

      expect(sanitized.agent_name).toBe("catalyst_verifier");
    });

    it("should overwrite model provider and name when provided", () => {
      const llmOutput = {
        run_id: "bad-uuid",
        model_provider: "wrong_provider",
        model_name: "wrong_model",
      };

      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        modelProvider: "grok",
        modelName: "grok-4.3",
      });

      expect(sanitized.model_provider).toBe("grok");
      expect(sanitized.model_name).toBe("grok-4.3");
    });

    it("should coerce as_of_utc when not provided in context", () => {
      const llmOutput = {
        run_id: "bad-uuid",
        as_of_utc: "invalid-timestamp",
      };

      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
      });

      // Should be replaced with current timestamp
      expect(sanitized.as_of_utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });

    it("should use provided as_of_utc from context", () => {
      const llmOutput = {
        run_id: "bad-uuid",
        as_of_utc: "invalid-timestamp",
      };

      const fixedTime = "2026-10-04T18:00:00.000Z";
      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        asOfUtc: fixedTime,
      });

      expect(sanitized.as_of_utc).toBe(fixedTime);
    });

    it("should handle null or undefined output gracefully", () => {
      expect(sanitizeLlmMetadata(null, { researchRunId: "uuid" })).toBeNull();
      expect(sanitizeLlmMetadata(undefined, { researchRunId: "uuid" })).toBeUndefined();
    });

    it("should preserve all other fields", () => {
      const llmOutput = {
        run_id: "bad-uuid",
        ticker: "MSFT",
        confidence: 85,
        nested: { data: true },
        array: [1, 2, 3],
      };

      const sanitized = sanitizeLlmMetadata(llmOutput, {
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
      });

      expect(sanitized.ticker).toBe("MSFT");
      expect(sanitized.confidence).toBe(85);
      expect(sanitized.nested).toEqual({ data: true });
      expect(sanitized.array).toEqual([1, 2, 3]);
    });
  });
});
