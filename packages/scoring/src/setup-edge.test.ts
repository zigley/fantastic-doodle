import { describe, expect, it } from "vitest";
import { MIN_SETUP_EDGE_SAMPLE, scoreSetupEdge } from "./setup-edge.js";

describe("scoreSetupEdge", () => {
  it("scores a day-5 edge from hit rate and average return", () => {
    expect(
      scoreSetupEdge({
        count: 20,
        day5Count: 20,
        day1HitRate: 40,
        day1AvgReturn: -2,
        day5HitRate: 64,
        day5AvgReturn: 6,
      }),
    ).toEqual({ score: 20, posture: "edge" });
  });

  it("marks a losing setup weak", () => {
    expect(
      scoreSetupEdge({
        count: 18,
        day5Count: 18,
        day1HitRate: 42,
        day1AvgReturn: -1,
        day5HitRate: 35,
        day5AvgReturn: -4,
      }),
    ).toEqual({ score: -19, posture: "weak" });
  });

  it("keeps a coin-flip setup flat", () => {
    expect(
      scoreSetupEdge({
        count: MIN_SETUP_EDGE_SAMPLE,
        day5Count: MIN_SETUP_EDGE_SAMPLE,
        day1HitRate: null,
        day1AvgReturn: null,
        day5HitRate: 51,
        day5AvgReturn: 0.5,
      }),
    ).toEqual({ score: 1.5, posture: "flat" });
  });

  it("does not treat a thin sample as an edge", () => {
    expect(
      scoreSetupEdge({
        count: MIN_SETUP_EDGE_SAMPLE - 1,
        day5Count: MIN_SETUP_EDGE_SAMPLE - 1,
        day1HitRate: 100,
        day1AvgReturn: 12,
        day5HitRate: 100,
        day5AvgReturn: 12,
      }),
    ).toEqual({ score: null, posture: "thin" });
  });

  it("falls back to day 1 when the day-5 sample is still thin", () => {
    expect(
      scoreSetupEdge({
        count: 8,
        day5Count: 1,
        day1HitRate: 62,
        day1AvgReturn: 1.5,
        day5HitRate: 100,
        day5AvgReturn: 12,
      }),
    ).toEqual({ score: 13.5, posture: "edge" });
  });

  it("keeps a single day-5 print from replacing the day-1 book", () => {
    expect(
      scoreSetupEdge({
        count: 20,
        day5Count: 1,
        day1HitRate: 40,
        day1AvgReturn: -2,
        day5HitRate: 100,
        day5AvgReturn: 12,
      }),
    ).toEqual({ score: -12, posture: "weak" });
  });

  it("stays thin when the preferred window has no return", () => {
    expect(
      scoreSetupEdge({
        count: 8,
        day5Count: 0,
        day1HitRate: 60,
        day1AvgReturn: null,
        day5HitRate: null,
        day5AvgReturn: null,
      }).posture,
    ).toBe("thin");
  });
});
