import { describe, expect, it } from "vitest";
import { digestBarSinceUtc, digestSessions } from "./digest-window.js";

describe("digestSessions", () => {
  it("uses Monday's session and the Friday before it at 8:00 AM Denver", () => {
    const sessions = digestSessions(new Date("2026-11-30T15:00:00.000Z"));
    expect(sessions).toEqual({
      sessionDateEt: "2026-11-30",
      priorSessionDateEt: "2026-11-27",
    });
  });

  it("stays on Friday when the clock is Sunday morning in Denver", () => {
    const sessions = digestSessions(new Date("2026-11-29T15:00:00.000Z"));
    expect(sessions).toEqual({
      sessionDateEt: "2026-11-27",
      priorSessionDateEt: "2026-11-25",
    });
  });
});

describe("digestBarSinceUtc", () => {
  it("opens the bar lookback on the session 14 calendar days before the prior session", () => {
    expect(digestBarSinceUtc("2026-11-27").toISOString()).toBe("2026-11-13T00:00:00.000Z");
  });
});
