import { describe, expect, it } from "vitest";
import { isFixtureCandidate } from "./fixtures.js";

describe("isFixtureCandidate", () => {
  it("hides scout fixtures that reuse live tickers", () => {
    expect(isFixtureCandidate({ ticker: "NVDA", model_provider: "fixture" })).toBe(
      true,
    );
  });

  it("hides mock market-data symbols", () => {
    expect(isFixtureCandidate({ ticker: "FIX1", model_provider: "grok" })).toBe(true);
    expect(isFixtureCandidate({ ticker: "FIX2", model_provider: "none" })).toBe(true);
  });

  it("keeps real candidates whose tickers merely start with FIX", () => {
    expect(isFixtureCandidate({ ticker: "FIX", model_provider: "grok" })).toBe(false);
    expect(isFixtureCandidate({ ticker: "NVDA", model_provider: "grok" })).toBe(false);
  });
});
