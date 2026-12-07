import { describe, expect, it } from "vitest";
import { pickDisplayResearchRun } from "./display-run.js";

describe("pickDisplayResearchRun", () => {
  const older = { id: "older" };
  const newer = { id: "newer" };
  const newest = { id: "newest" };

  it("prefers the newest run that has a real candidate", () => {
    expect(pickDisplayResearchRun([newest, newer, older], new Set(["older"]))).toEqual(
      older,
    );
    expect(
      pickDisplayResearchRun([newest, newer, older], new Set(["newer", "older"])),
    ).toEqual(newer);
  });

  it("falls back to the newest run when every run is fixture-only", () => {
    expect(pickDisplayResearchRun([newest, older], new Set())).toEqual(newest);
  });

  it("returns null when there are no runs", () => {
    expect(pickDisplayResearchRun([], new Set(["older"]))).toBeNull();
  });
});
