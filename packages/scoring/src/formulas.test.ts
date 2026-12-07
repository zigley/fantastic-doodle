import { describe, expect, it } from "vitest";
import {
  computeCrashScore,
  computeLongScore,
  computePositionSize,
  computeRewardRisk,
} from "./formulas.js";

describe("long score", () => {
  it("applies published weights and subtracts the risk penalty", () => {
    const result = computeLongScore({
      catalystQuality: 100,
      fundamentalQuality: 100,
      marketConfirmation: 100,
      technicalQuality: 100,
      liquidityQuality: 100,
      optionsConfirmation: 100,
      riskPenalty: 10,
    });
    expect(result).toEqual({
      status: "complete",
      missing: [],
      score: 90,
    });
  });

  it("does not substitute zero for a missing options input", () => {
    const result = computeLongScore({
      catalystQuality: 80,
      fundamentalQuality: 80,
      marketConfirmation: 80,
      technicalQuality: 80,
      liquidityQuality: 80,
      optionsConfirmation: null,
      riskPenalty: 5,
    });
    expect(result.status).toBe("incomplete");
    expect(result.score).toBeNull();
    expect(result.missing).toEqual(["optionsConfirmation"]);
  });
});

describe("crash score", () => {
  it("uses independent downside weights", () => {
    const result = computeCrashScore({
      debtStress: 80,
      financialDeterioration: 70,
      liquidityDilution: 60,
      regulatoryLegalProduct: 50,
      positioning: 40,
      negativeMarketReaction: 30,
    });
    expect(result.status).toBe("complete");
    expect(result.score).toBe(59.5);
  });

  it("marks missing financial-stress input instead of filling zero", () => {
    const result = computeCrashScore({
      debtStress: 80,
      financialDeterioration: undefined,
      liquidityDilution: 60,
      regulatoryLegalProduct: 50,
      positioning: 40,
      negativeMarketReaction: 30,
    });
    expect(result.score).toBeNull();
    expect(result.missing).toContain("financialDeterioration");
  });
});

describe("position size", () => {
  it("sizes from account risk and stop distance", () => {
    const result = computePositionSize({
      accountEquity: 25_000,
      riskPerTradePct: 0.5,
      entryPrice: 20,
      invalidationStop: 18.75,
    });
    expect(result.maxDollarRisk).toBe(125);
    expect(result.riskPerShare).toBe(1.25);
    expect(result.maxShares).toBe(100);
  });

  it("refuses to size when stop equals entry", () => {
    const result = computePositionSize({
      accountEquity: 25_000,
      riskPerTradePct: 0.5,
      entryPrice: 20,
      invalidationStop: 20,
    });
    expect(result.maxShares).toBeNull();
    expect(result.reason).toMatch(/Stop distance/);
  });
});

describe("reward/risk", () => {
  it("computes reward/risk from entry, stop, and target in code", () => {
    const result = computeRewardRisk({
      entry: 100,
      invalidationStop: 98,
      target: 104,
    });
    expect(result).toEqual({
      status: "complete",
      missing: [],
      rewardRisk: 2,
    });
  });

  it("does not substitute zero for a missing target", () => {
    const result = computeRewardRisk({
      entry: 100,
      invalidationStop: 98,
      target: null,
    });
    expect(result.status).toBe("incomplete");
    expect(result.rewardRisk).toBeNull();
    expect(result.missing).toEqual(["target"]);
  });
});
