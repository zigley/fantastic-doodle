import { describe, it, expect } from "vitest";
import { z } from "zod";

describe("Downstream Stage Run ID Validation", () => {
  describe("Payload validation with UUID enforcement", () => {
    // Schema matching the actual payload schemas with UUID validation
    const researchVerifyCatalystJobSchema = z.object({
      jobId: z.string(),
      enqueuedAt: z.number(),
      researchRunId: z.string().uuid(),
      candidateId: z.string().uuid(),
      ticker: z.string(),
      catalystDescription: z.string(),
    });
    
    it("should reject invalid UUID in researchRunId", () => {
      const invalidPayload = {
        jobId: "test-job-1",
        enqueuedAt: Date.now(),
        researchRunId: "not-a-uuid", // Invalid
        candidateId: "550e8400-e29b-41d4-a716-446655440000",
        ticker: "AAPL",
        catalystDescription: "Earnings beat",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
        expect(result.error.issues[0]?.path).toContain("researchRunId");
        expect(result.error.issues[0]?.message).toMatch(/uuid/i);
      }
    });
    
    it("should reject invalid UUID in candidateId", () => {
      const invalidPayload = {
        jobId: "test-job-2",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        candidateId: "invalid-candidate-id", // Invalid
        ticker: "MSFT",
        catalystDescription: "Product launch",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.length).toBeGreaterThan(0);
        expect(result.error.issues[0]?.path).toContain("candidateId");
      }
    });
    
    it("should accept valid UUIDs", () => {
      const validPayload = {
        jobId: "test-job-3",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        candidateId: "660e8400-e29b-41d4-a716-446655440001",
        ticker: "NVDA",
        catalystDescription: "AI chip demand",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(validPayload);
      expect(result.success).toBe(true);
    });
    
    it("should reject empty string as UUID", () => {
      const invalidPayload = {
        jobId: "test-job-4",
        enqueuedAt: Date.now(),
        researchRunId: "", // Invalid - empty string
        candidateId: "550e8400-e29b-41d4-a716-446655440000",
        ticker: "AMD",
        catalystDescription: "Market share gain",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });
    
    it("should reject placeholder strings that aren't UUIDs", () => {
      const invalidPayload = {
        jobId: "test-job-5",
        enqueuedAt: Date.now(),
        researchRunId: "PLACEHOLDER_RUN_ID", // Invalid - not a UUID
        candidateId: "550e8400-e29b-41d4-a716-446655440000",
        ticker: "INTC",
        catalystDescription: "Foundry strategy",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });
  });
  
  describe("Scout placeholder pattern exception", () => {
    // Scout schema allows __PLACEHOLDER__ for scheduled jobs
    const researchSectorScoutJobSchema = z.object({
      jobId: z.string(),
      enqueuedAt: z.number(),
      researchRunId: z.string().uuid().or(z.literal("__PLACEHOLDER__")),
      sector: z.string(),
      maxCandidates: z.number().int().positive().default(10),
      direction: z.enum(["long", "short"]),
    });
    
    it("should accept __PLACEHOLDER__ for scheduled scout jobs", () => {
      const scheduledPayload = {
        jobId: "scheduled-scan",
        enqueuedAt: Date.now(),
        researchRunId: "__PLACEHOLDER__", // Valid for scout
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long" as const,
      };
      
      const result = researchSectorScoutJobSchema.safeParse(scheduledPayload);
      expect(result.success).toBe(true);
    });
    
    it("should accept valid UUID for scout jobs", () => {
      const manualPayload = {
        jobId: "manual-scan",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "short" as const,
      };
      
      const result = researchSectorScoutJobSchema.safeParse(manualPayload);
      expect(result.success).toBe(true);
    });
    
    it("should reject other placeholder strings", () => {
      const invalidPayload = {
        jobId: "invalid-scan",
        enqueuedAt: Date.now(),
        researchRunId: "SOME_OTHER_PLACEHOLDER",
        sector: "Information Technology",
        maxCandidates: 5,
        direction: "long" as const,
      };
      
      const result = researchSectorScoutJobSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
    });
  });
  
  describe("Ticker sanitization for excluded_or_rejected", () => {
    function sanitizeTicker(value: unknown): string | null {
      if (typeof value !== "string" || value.length === 0) {
        return null;
      }
      
      const cleaned = value.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
      
      if (cleaned.length === 0 || cleaned.length > 16) {
        return null;
      }
      
      return cleaned;
    }
    
    it("should sanitize lowercase tickers", () => {
      expect(sanitizeTicker("aapl")).toBe("AAPL");
      expect(sanitizeTicker("msft")).toBe("MSFT");
    });
    
    it("should remove invalid characters", () => {
      expect(sanitizeTicker("AAPL@#$")).toBe("AAPL");
      expect(sanitizeTicker("MS FT")).toBe("MSFT");
      expect(sanitizeTicker("NV_DA")).toBe("NVDA");
    });
    
    it("should preserve valid special characters", () => {
      expect(sanitizeTicker("BRK.B")).toBe("BRK.B");
      expect(sanitizeTicker("some-ticker")).toBe("SOME-TICKER");
    });
    
    it("should reject empty results", () => {
      expect(sanitizeTicker("@#$%")).toBe(null);
      expect(sanitizeTicker("")).toBe(null);
      expect(sanitizeTicker("   ")).toBe(null);
    });
    
    it("should reject too long tickers", () => {
      expect(sanitizeTicker("THISTICKERISTOOLONG")).toBe(null);
    });
    
    it("should reject non-string values", () => {
      expect(sanitizeTicker(null)).toBe(null);
      expect(sanitizeTicker(undefined)).toBe(null);
      expect(sanitizeTicker(123)).toBe(null);
    });
  });
});
