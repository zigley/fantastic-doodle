import { describe, expect, it } from "vitest";
import { parseUtcIso, toUtcIso } from "./utc.js";

describe("parseUtcIso", () => {
  it("accepts a Zulu timestamp", () => {
    const parsed = parseUtcIso("2026-09-11T16:50:00.000Z");
    expect(parsed.toISOString()).toBe("2026-09-11T16:50:00.000Z");
  });

  it("rejects a timezone-less local datetime", () => {
    expect(() => parseUtcIso("2026-09-11T16:50:00")).toThrow(
      /Invalid UTC ISO-8601 timestamp/,
    );
  });
});

describe("toUtcIso", () => {
  it("emits ISO-8601 UTC", () => {
    const date = new Date("2026-09-11T16:50:00.000Z");
    expect(toUtcIso(date)).toBe("2026-09-11T16:50:00.000Z");
  });
});
