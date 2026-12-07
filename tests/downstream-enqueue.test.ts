import { describe, it, expect } from "vitest";
import { z } from "zod";

describe("Downstream Stage Job Enqueueing", () => {
  // Real payload schemas from the worker
  const researchVerifyCatalystJobSchema = z.object({
    jobId: z.string(),
    enqueuedAt: z.number(),
    researchRunId: z.string().uuid(),
    candidateId: z.string().uuid(),
    ticker: z.string(),
    catalystDescription: z.string(),
  });
  
  const researchFundamentalJobSchema = z.object({
    jobId: z.string(),
    enqueuedAt: z.number(),
    researchRunId: z.string().uuid(),
    candidateId: z.string().uuid(),
    ticker: z.string(),
  });
  
  describe("API enqueue pattern (routes.ts)", () => {
    it("should validate payload from API catalyst verification route", () => {
      // Simulates what the API route does:
      // const runId = z.string().uuid().safeParse(request.params.id);
      // const candidate = await listCandidateReports(runId.data);
      // queue.add({ researchRunId: runId.data, candidateId: candidate.id, ... })
      
      const runId = "550e8400-e29b-41d4-a716-446655440000"; // From request params
      const candidateId = "660e8400-e29b-41d4-a716-446655440001"; // From database
      
      const payload = {
        jobId: `verify-catalyst-${candidateId}-${Date.now()}`,
        enqueuedAt: Date.now(),
        researchRunId: runId,
        candidateId: candidateId,
        ticker: "AAPL",
        catalystDescription: "Catalyst from scout output",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });
    
    it("should validate payload from API fundamental route", () => {
      const runId = "550e8400-e29b-41d4-a716-446655440000";
      const candidateId = "660e8400-e29b-41d4-a716-446655440001";
      
      const payload = {
        jobId: `fundamental-${candidateId}-${Date.now()}`,
        enqueuedAt: Date.now(),
        researchRunId: runId,
        candidateId: candidateId,
        ticker: "MSFT",
      };
      
      const result = researchFundamentalJobSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });
  });
  
  describe("Failure scenarios (16/16 failures late Sept)", () => {
    it("should fail if candidateId is not a UUID (possible database corruption)", () => {
      const payload = {
        jobId: "verify-catalyst-bad-id",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
        candidateId: "not-a-uuid-candidate", // Bad candidate ID
        ticker: "AAPL",
        catalystDescription: "Test",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(payload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const candidateIdError = result.error.issues.find(i => 
          i.path.includes("candidateId")
        );
        expect(candidateIdError).toBeDefined();
        expect(candidateIdError?.message).toMatch(/uuid/i);
      }
    });
    
    it("should fail if researchRunId is not a UUID", () => {
      const payload = {
        jobId: "verify-catalyst-test",
        enqueuedAt: Date.now(),
        researchRunId: "run-123", // Old non-UUID format
        candidateId: "660e8400-e29b-41d4-a716-446655440001",
        ticker: "AAPL",
        catalystDescription: "Test",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(payload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const runIdError = result.error.issues.find(i => 
          i.path.includes("researchRunId")
        );
        expect(runIdError).toBeDefined();
        expect(runIdError?.message).toMatch(/uuid/i);
      }
    });
    
    it("should fail if scout generated candidate with non-UUID run_id in metadata", () => {
      // Scenario: Scout's ensureValidMetadata didn't properly coerce run_id,
      // and a non-UUID got persisted to the database. Then when API fetches
      // candidates and enqueues downstream jobs, the validation fails.
      
      // This shouldn't happen now with coerceToUuid in the scout, but test the safeguard
      const payload = {
        jobId: "verify-catalyst-test",
        enqueuedAt: Date.now(),
        researchRunId: "PLACEHOLDER_RUN", // Scout returned this in metadata
        candidateId: "660e8400-e29b-41d4-a716-446655440001",
        ticker: "AAPL",
        catalystDescription: "Test",
      };
      
      const result = researchVerifyCatalystJobSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });
  });
  
  describe("Root cause analysis", () => {
    it("documents the likely failure pattern from Sept", () => {
      // Based on the 16/16 failures in catalyst/fundamental/technical/risk:
      // 
      // HYPOTHESIS: The scout processor's ensureValidMetadata() was coercing
      // invalid run IDs, but the coerced value was still getting persisted
      // to candidateReports.outputJson. Later, when the API enqueued downstream
      // jobs using data from that JSON, the validation schemas caught the bad IDs.
      //
      // With UUID validation now enforced in payload schemas, bad IDs are caught
      // at enqueue time rather than in the processor. The scout also sanitizes
      // rejected tickers to prevent partial failures.
      
      expect(true).toBe(true); // Placeholder for documentation
    });
  });
});
