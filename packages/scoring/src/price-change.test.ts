import { describe, expect, it } from "vitest";
import { closeToCloseChangePct } from "./price-change.js";

describe("closeToCloseChangePct", () => {
  it("computes a signed percent from two closes", () => {
    expect(closeToCloseChangePct(100, 101)).toBe(1);
    expect(closeToCloseChangePct(100, 97.5)).toBe(-2.5);
    expect(closeToCloseChangePct(50, 50)).toBe(0);
  });

  it("stays null when a close is missing or the prior close is zero", () => {
    expect(closeToCloseChangePct(null, 10)).toBeNull();
    expect(closeToCloseChangePct(10, null)).toBeNull();
    expect(closeToCloseChangePct(0, 10)).toBeNull();
    expect(closeToCloseChangePct(Number.NaN, 10)).toBeNull();
  });
});
