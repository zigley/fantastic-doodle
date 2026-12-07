import { describe, expect, it } from "vitest";
import { closeChartPoints } from "./ticker-chart";

describe("closeChartPoints", () => {
  it("places the low close at the bottom and the high close at the top", () => {
    const points = closeChartPoints([10, 20], 100, 50, 10);
    expect(points).toEqual([
      { x: 10, y: 40 },
      { x: 90, y: 10 },
    ]);
  });

  it("centers a single close", () => {
    const points = closeChartPoints([5], 100, 50, 10);
    expect(points[0]?.x).toBe(50);
    expect(points[0]?.y).toBe(40);
  });

  it("returns no points for an empty series", () => {
    expect(closeChartPoints([], 100, 50, 10)).toEqual([]);
  });
});
