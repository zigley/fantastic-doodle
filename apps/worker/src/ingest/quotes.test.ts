import { describe, expect, it } from "vitest";
import { bidAskSpreadPct } from "./quotes.js";

describe("bidAskSpreadPct", () => {
  it("computes spread from bid and ask", () => {
    expect(bidAskSpreadPct(10, 10.2)).toBeCloseTo((0.2 / 10.1) * 100);
  });

  it("returns null instead of zero when a side is missing", () => {
    expect(bidAskSpreadPct(null, 10)).toBeNull();
    expect(bidAskSpreadPct(10, null)).toBeNull();
  });
});
