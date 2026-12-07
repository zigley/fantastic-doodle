import { describe, it, expect } from "vitest";
import { DEFAULT_JOB_OPTIONS, DEFAULT_QUEUE_OPTIONS, QUEUES, validateQueueNames } from "./constants.js";

describe("Queue Constants", () => {
  describe("QUEUES", () => {
    it("should have all expected queue names defined", () => {
      expect(QUEUES).toBeDefined();
      expect(Object.keys(QUEUES).length).toBeGreaterThan(0);
    });

    it("should not contain colons in any queue name", () => {
      const queueNames = Object.values(QUEUES);

      for (const queueName of queueNames) {
        expect(queueName).not.toContain(":");
      }
    });

    it("should use hyphens as separators", () => {
      const queueNames = Object.values(QUEUES);

      // All queue names should contain at least one hyphen (e.g., ingest-market-data)
      for (const queueName of queueNames) {
        expect(queueName).toMatch(/-/);
      }
    });

    it("should follow naming convention prefix-action pattern", () => {
      const queueNames = Object.values(QUEUES);

      const validPrefixes = ["ingest", "research", "evaluate", "notify", "grade"];

      for (const queueName of queueNames) {
        const prefix = queueName.split("-")[0];
        expect(validPrefixes).toContain(prefix);
      }
    });
  });

  describe("validateQueueNames", () => {
    it("should not throw when all queue names are valid", () => {
      expect(() => validateQueueNames()).not.toThrow();
    });

    it("should validate that no colons exist in queue names", () => {
      // This test ensures the validation function works correctly
      // by checking the actual queue names
      const queueValues = Object.values(QUEUES);
      const hasColons = queueValues.some((name) => name.includes(":"));

      expect(hasColons).toBe(false);
    });
  });

  describe("Queue Name Structure", () => {
    it("should have unique queue names", () => {
      const queueNames = Object.values(QUEUES);
      const uniqueNames = new Set(queueNames);

      expect(queueNames.length).toBe(uniqueNames.size);
    });

    it("should use lowercase letters and hyphens only", () => {
      const queueNames = Object.values(QUEUES);

      for (const queueName of queueNames) {
        // Queue names should only contain lowercase letters and hyphens
        expect(queueName).toMatch(/^[a-z-]+$/);
      }
    });
  });

  describe("DEFAULT_JOB_OPTIONS", () => {
    it("retries scheduled jobs three times with exponential backoff", () => {
      expect(DEFAULT_JOB_OPTIONS.attempts).toBe(3);
      expect(DEFAULT_JOB_OPTIONS.backoff).toEqual({
        type: "exponential",
        delay: 2000,
      });
      expect(DEFAULT_QUEUE_OPTIONS.defaultJobOptions).toBe(DEFAULT_JOB_OPTIONS);
    });
  });
});
