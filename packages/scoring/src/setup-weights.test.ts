import { describe, test, expect } from "vitest";
import { applySetupWeights, explainWeightAdjustment, DEFAULT_SETUP_WEIGHTS } from "./setup-weights.js";

describe("applySetupWeights", () => {
  test("returns null for null confidence score", () => {
    const result = applySetupWeights(null, "breakout", "long");
    expect(result).toBeNull();
  });

  test("applies no adjustment for baseline setup and direction", () => {
    // 70 is in 60-74 bucket (0.98 weight): 70 * 1.0 * 1.0 * 0.98 = 68.6 → 69
    const result = applySetupWeights(70, "catalyst_setup", "long");
    expect(result).toBe(69);
    expect(Number.isInteger(result)).toBe(true);
  });

  test("boosts high-performing setup types", () => {
    // 70 * 1.15 (setup) * 1.0 (direction) * 0.98 (confidence bucket) = 78.89 → 79
    const result = applySetupWeights(70, "guidance_raise", "long");
    expect(result).toBe(79);
    expect(Number.isInteger(result)).toBe(true);
  });

  test("penalizes underperforming setup types", () => {
    // 70 * 0.70 (setup) * 1.0 (direction) * 0.98 (confidence bucket) = 48.02 → 48
    const result = applySetupWeights(70, "analyst_initiation", "long");
    expect(result).toBe(48);
    expect(Number.isInteger(result)).toBe(true);
  });

  test("adjusts for direction performance", () => {
    // long: 70 * 1.05 * 1.0 * 0.98 = 72.03 → 72
    // downside_watch: 70 * 1.05 * 1.05 * 0.98 = 75.6315 → 76
    const longResult = applySetupWeights(70, "breakout", "long");
    const shortResult = applySetupWeights(70, "breakout", "downside_watch");
    expect(shortResult).toBeGreaterThan(longResult!);
    expect(longResult).toBe(72);
    expect(shortResult).toBe(76);
    expect(Number.isInteger(longResult)).toBe(true);
    expect(Number.isInteger(shortResult)).toBe(true);
  });

  test("applies confidence bucket weights", () => {
    // 80 * 1.05 * 1.0 * 1.0 = 84; 50 * 1.05 * 1.0 * 0.92 = 48.3 → 48
    const highConf = applySetupWeights(80, "breakout", "long");
    const lowConf = applySetupWeights(50, "breakout", "long");
    expect(highConf).toBe(84);
    expect(lowConf).toBe(48);
    expect(Number.isInteger(highConf)).toBe(true);
    expect(Number.isInteger(lowConf)).toBe(true);
  });

  test("combines multiple weight factors multiplicatively", () => {
    // guidance_raise (1.15) * downside_watch (1.05) * mid conf bucket (0.98)
    // 70 * 1.15 * 1.05 * 0.98 = 82.8345 → 83
    const result = applySetupWeights(70, "guidance_raise", "downside_watch");
    expect(result).toBe(83);
    expect(Number.isInteger(result)).toBe(true);
  });

  test("clamps adjusted score to 0-100 range", () => {
    // 95 * 1.15 * 1.05 * 1.0 = 114.7125 → 100
    const veryHigh = applySetupWeights(95, "guidance_raise", "downside_watch");
    expect(veryHigh).toBe(100);

    // 10 * 0.70 * 0.95 * 0.92 = 6.118 → 6
    const veryLow = applySetupWeights(10, "analyst_initiation", "upside_watch");
    expect(veryLow).toBe(6);
  });

  test("handles unknown setup types with default weight", () => {
    // unknown (0.95) * long (1.0) * mid bucket (0.98) = 65.17 → 65
    const result = applySetupWeights(70, "completely_unknown_setup", "long");
    expect(result).toBe(65);
    expect(Number.isInteger(result)).toBe(true);
  });

  test("rounds the DLTR production case to 61", () => {
    // analyst_pt_raise is not in the map, so it uses unknown 0.95.
    // 65 * 0.95 * long 1.00 * mid bucket 0.98 = 60.515 → 61
    const result = applySetupWeights(65, "analyst_pt_raise", "long");
    expect(result).toBe(61);
    expect(Number.isInteger(result)).toBe(true);
  });
});

describe("explainWeightAdjustment", () => {
  test("explains adjustment for null score", () => {
    const explanation = explainWeightAdjustment(null, "breakout", "long");
    expect(explanation).toContain("No confidence score");
  });

  test("explains adjustment (not 'no significant' since bucket applies)", () => {
    // 70 * 1.0 * 1.0 * 0.98 = 68.6, stored as 69, change is -1
    const explanation = explainWeightAdjustment(70, "catalyst_setup", "long");
    expect(explanation).toContain("→");
    expect(explanation).toContain("69.0");
    expect(explanation).not.toContain("no significant");
  });

  test("explains positive adjustment", () => {
    const explanation = explainWeightAdjustment(70, "guidance_raise", "long");
    expect(explanation).toContain("→");
    expect(explanation).toContain("+");
  });

  test("explains negative adjustment", () => {
    const explanation = explainWeightAdjustment(70, "analyst_initiation", "long");
    expect(explanation).toContain("→");
    expect(explanation).toContain("-");
  });

  test("includes weight multiplier in explanation", () => {
    const explanation = explainWeightAdjustment(70, "guidance_raise", "downside_watch");
    expect(explanation).toContain("weight:");
    expect(explanation).toMatch(/\d+\.\d+x/);
  });
});

describe("DEFAULT_SETUP_WEIGHTS configuration", () => {
  test("contains expected high-performing setups", () => {
    expect(DEFAULT_SETUP_WEIGHTS.setupTypeWeights.guidance_raise).toBeGreaterThan(1.0);
    expect(DEFAULT_SETUP_WEIGHTS.setupTypeWeights.earnings_beat_guidance_raise).toBeGreaterThan(1.0);
  });

  test("contains expected underperforming setups", () => {
    expect(DEFAULT_SETUP_WEIGHTS.setupTypeWeights.analyst_initiation).toBeLessThan(1.0);
    expect(DEFAULT_SETUP_WEIGHTS.setupTypeWeights.pt_cut).toBeLessThan(1.0);
  });

  test("has direction weights for all candidate directions", () => {
    expect(DEFAULT_SETUP_WEIGHTS.directionWeights.long).toBeDefined();
    expect(DEFAULT_SETUP_WEIGHTS.directionWeights.upside_watch).toBeDefined();
    expect(DEFAULT_SETUP_WEIGHTS.directionWeights.downside_watch).toBeDefined();
    expect(DEFAULT_SETUP_WEIGHTS.directionWeights.avoid).toBeDefined();
  });

  test("has three confidence buckets", () => {
    expect(DEFAULT_SETUP_WEIGHTS.confidenceWeights).toHaveLength(3);
    expect(DEFAULT_SETUP_WEIGHTS.confidenceWeights[0]?.min).toBe(75);
    expect(DEFAULT_SETUP_WEIGHTS.confidenceWeights[2]?.max).toBe(59);
  });
});
