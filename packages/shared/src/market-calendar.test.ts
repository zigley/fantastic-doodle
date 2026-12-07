import { describe, it, expect } from "vitest";
import {
  addCalendarDaysET,
  formatNyDate,
  getLastCompletedMarketSessionDate,
  getLastMarketDay,
  isCompletedDailyBarStale,
  isDailyBarFromCompletedSession,
  isMarketHoliday,
  isWeekend,
  isTradingDay,
  getBarTradingDate,
  dailyBarWindowStartUtc,
  lastTradingDateET,
  nextTradingDateET,
  previousTradingDateET,
  subtractUtcHours,
  tradingDayStartUtc,
} from "./market-calendar.js";

describe("market-calendar", () => {
  describe("nextTradingDateET", () => {
    it("returns same day if already a trading day (inclusive)", () => {
      // Monday Nov 2, 2026
      expect(nextTradingDateET("2026-11-02", { inclusive: true })).toBe("2026-11-02");
    });

    it("skips to next day when inclusive is false", () => {
      // Monday Nov 2, 2026 -> Tuesday Nov 3
      expect(nextTradingDateET("2026-11-02", { inclusive: false })).toBe("2026-11-03");
    });

    it("skips weekend to Monday", () => {
      // Saturday Nov 7, 2026 -> Monday Nov 9
      expect(nextTradingDateET("2026-11-07", { inclusive: true })).toBe("2026-11-09");
    });

    it("premarket on Saturday advances to Monday", () => {
      // Saturday Nov 7, 2026 -> Monday Nov 9
      expect(nextTradingDateET("2026-11-07", { inclusive: true })).toBe("2026-11-09");
    });

    it("premarket on Thanksgiving 2026 advances to Friday", () => {
      // Thursday Nov 26, 2026 (Thanksgiving) -> Friday Nov 27
      expect(nextTradingDateET("2026-11-26", { inclusive: true })).toBe("2026-11-27");
    });

    it("skips Juneteenth 2026", () => {
      // Friday June 19, 2026 (Juneteenth) -> Monday June 22
      expect(nextTradingDateET("2026-06-19", { inclusive: true })).toBe("2026-06-22");
    });

    it("skips Thanksgiving 2027", () => {
      // Thursday Nov 25, 2027 (Thanksgiving) -> Friday Nov 26
      expect(nextTradingDateET("2027-11-25", { inclusive: true })).toBe("2027-11-26");
    });

    it("Friday after-close goes to Monday (non-inclusive)", () => {
      // Friday Nov 20, 2026 -> Monday Nov 23
      expect(nextTradingDateET("2026-11-20", { inclusive: false })).toBe("2026-11-23");
    });

    it("Wednesday Nov 25 2026 after-close goes to Friday Nov 27", () => {
      // Wednesday Nov 25, 2026 (day before Thanksgiving) -> Friday Nov 27
      expect(nextTradingDateET("2026-11-25", { inclusive: false })).toBe("2026-11-27");
    });

    it("Friday Oct 30 2026 after-close goes to Monday Nov 2", () => {
      // Friday Oct 30, 2026 -> Monday Nov 2 (DST ends Nov 1)
      expect(nextTradingDateET("2026-10-30", { inclusive: false })).toBe("2026-11-02");
    });
  });

  describe("previousTradingDateET", () => {
    it("steps from Monday back to Friday", () => {
      expect(previousTradingDateET("2026-11-30")).toBe("2026-11-27");
    });

    it("skips Thanksgiving when leaving the Friday after", () => {
      expect(previousTradingDateET("2026-11-27")).toBe("2026-11-25");
    });

    it("rejects a date that is not YYYY-MM-DD", () => {
      expect(() => previousTradingDateET("11/30/2026")).toThrow(/YYYY-MM-DD/);
    });
  });

  describe("tradingDayStartUtc", () => {
    it("returns midnight UTC of that session when the ET date is a trading day", () => {
      expect(tradingDayStartUtc("2026-11-13").toISOString()).toBe("2026-11-13T00:00:00.000Z");
    });

    it("walks a holiday back to the previous session", () => {
      expect(tradingDayStartUtc("2026-11-26").toISOString()).toBe("2026-11-25T00:00:00.000Z");
    });
  });

  describe("getBarTradingDate", () => {
    it("returns correct ET date for EDT bar (04:00 UTC)", () => {
      // June 11, 2026 at 04:00 UTC is midnight June 11 EDT (UTC-4)
      const bar = new Date("2026-06-11T04:00:00Z");
      expect(getBarTradingDate(bar)).toBe("2026-06-11");
    });

    it("returns correct ET date for EST bar (05:00 UTC)", () => {
      // December 10, 2026 at 05:00 UTC is midnight Dec 10 EST (UTC-5)
      const bar = new Date("2026-12-10T05:00:00Z");
      expect(getBarTradingDate(bar)).toBe("2026-12-10");
    });

    it("handles EDT bar at 03:00 UTC (11 PM prior day)", () => {
      // June 11, 2026 at 03:00 UTC is 11 PM June 10 EDT
      const bar = new Date("2026-06-11T03:00:00Z");
      expect(getBarTradingDate(bar)).toBe("2026-06-10");
    });

    it("handles EST bar at 04:00 UTC (11 PM prior day)", () => {
      // December 10, 2026 at 04:00 UTC is 11 PM Dec 9 EST (UTC-5)
      const bar = new Date("2026-12-10T04:00:00Z");
      expect(getBarTradingDate(bar)).toBe("2026-12-09");
    });

    it("matches Monday Nov 2 bar after DST ends", () => {
      // November 2, 2026 at 05:00 UTC is midnight Nov 2 EST (DST ended Nov 1)
      const bar = new Date("2026-11-02T05:00:00Z");
      expect(getBarTradingDate(bar)).toBe("2026-11-02");
    });
  });

  describe("dailyBarWindowStartUtc", () => {
    it("floors an EDT afternoon cutoff to UTC midnight of that ET date", () => {
      const start = dailyBarWindowStartUtc(new Date("2026-09-11T16:00:00.000Z"));
      expect(start.toISOString()).toBe("2026-09-11T00:00:00.000Z");
      expect(start.getTime()).toBeLessThan(
        new Date("2026-09-11T04:00:00.000Z").getTime(),
      );
      expect(start.getTime()).toBeGreaterThan(
        new Date("2026-09-10T04:00:00.000Z").getTime(),
      );
    });

    it("floors an EST afternoon cutoff without pulling the prior session", () => {
      const start = dailyBarWindowStartUtc(new Date("2026-12-10T16:00:00.000Z"));
      expect(start.toISOString()).toBe("2026-12-10T00:00:00.000Z");
      expect(start.getTime()).toBeLessThan(
        new Date("2026-12-10T05:00:00.000Z").getTime(),
      );
      expect(start.getTime()).toBeGreaterThan(
        new Date("2026-12-09T05:00:00.000Z").getTime(),
      );
    });

    it("does not walk a Saturday cutoff back to Friday", () => {
      const saturday = new Date("2026-09-12T16:00:00.000Z");
      expect(dailyBarWindowStartUtc(saturday).toISOString()).toBe(
        "2026-09-12T00:00:00.000Z",
      );
      expect(tradingDayStartUtc("2026-09-12").toISOString()).toBe(
        "2026-09-11T00:00:00.000Z",
      );
    });
  });

  describe("existing functionality", () => {
    it("detects Thanksgiving 2026 as holiday", () => {
      const thanksgiving = new Date("2026-11-26T12:00:00Z");
      expect(isMarketHoliday(thanksgiving)).toBe(true);
      expect(isTradingDay(thanksgiving)).toBe(false);
    });

    it("detects Juneteenth 2026 as holiday", () => {
      const juneteenth = new Date("2026-06-19T12:00:00Z");
      expect(isMarketHoliday(juneteenth)).toBe(true);
      expect(isTradingDay(juneteenth)).toBe(false);
    });

    it("detects weekend as non-trading day", () => {
      const saturday = new Date("2026-11-07T12:00:00Z");
      expect(isWeekend(saturday)).toBe(true);
      expect(isTradingDay(saturday)).toBe(false);
    });

    it("detects regular weekday as trading day", () => {
      const monday = new Date("2026-11-02T12:00:00Z");
      expect(isWeekend(monday)).toBe(false);
      expect(isMarketHoliday(monday)).toBe(false);
      expect(isTradingDay(monday)).toBe(true);
    });
  });

  describe("formatNyDate", () => {
    it("maps Alpaca 1Day session-start timestamps to the NYSE calendar date", () => {
      expect(formatNyDate(new Date("2026-01-16T05:00:00Z"))).toBe("2026-01-16");
      expect(formatNyDate(new Date("2026-07-02T04:00:00Z"))).toBe("2026-07-02");
    });
  });

  describe("getLastCompletedMarketSessionDate", () => {
    it("returns the previous trading day before the 16:00 ET close", () => {
      // Tuesday 2026-01-20 10:00 ET (EST = UTC-5), after MLK Monday
      expect(getLastCompletedMarketSessionDate(new Date("2026-01-20T15:00:00Z"))).toBe(
        "2026-01-16",
      );
    });

    it("returns today after the 16:00 ET close on a trading day", () => {
      // Tuesday 2026-01-20 16:30 ET
      expect(getLastCompletedMarketSessionDate(new Date("2026-01-20T21:30:00Z"))).toBe(
        "2026-01-20",
      );
    });

    it("does not treat an in-progress session as complete during RTH in EDT", () => {
      // Thursday 2026-07-02 10:00 ET (EDT = UTC-4)
      expect(getLastCompletedMarketSessionDate(new Date("2026-07-02T14:00:00Z"))).toBe(
        "2026-07-01",
      );
    });

    it("returns today after the close in EDT", () => {
      // Thursday 2026-07-02 16:05 ET
      expect(getLastCompletedMarketSessionDate(new Date("2026-07-02T20:05:00Z"))).toBe(
        "2026-07-02",
      );
    });

    it("walks over a holiday to the prior completed session", () => {
      // Friday 2026-07-03 is Independence Day observed; 11:00 ET
      expect(getLastCompletedMarketSessionDate(new Date("2026-07-03T15:00:00Z"))).toBe(
        "2026-07-02",
      );
    });

    it("returns Friday on Saturday after the weekly close", () => {
      expect(getLastCompletedMarketSessionDate(new Date("2026-01-17T18:00:00Z"))).toBe(
        "2026-01-16",
      );
    });
  });

  describe("isCompletedDailyBarStale", () => {
    it("keeps Friday's official 1Day bar on Tuesday morning after a Monday holiday", () => {
      const fridaySessionStart = new Date("2026-01-16T05:00:00Z");
      const tuesdayPremarket = new Date("2026-01-20T13:15:00Z"); // 08:15 ET
      expect(isCompletedDailyBarStale(fridaySessionStart, tuesdayPremarket)).toBe(false);
    });

    it("flags Thursday's bar as stale when Friday's completed session is missing", () => {
      const thursdaySessionStart = new Date("2026-01-15T05:00:00Z");
      const tuesdayPremarket = new Date("2026-01-20T13:15:00Z");
      expect(isCompletedDailyBarStale(thursdaySessionStart, tuesdayPremarket)).toBe(true);
    });

    it("does not refresh yesterday's complete bar during today's RTH", () => {
      const wednesdaySessionStart = new Date("2026-07-01T04:00:00Z");
      const thursdayRth = new Date("2026-07-02T15:00:00Z"); // 11:00 ET
      expect(isCompletedDailyBarStale(wednesdaySessionStart, thursdayRth)).toBe(false);
    });

    it("treats missing bars as stale", () => {
      expect(isCompletedDailyBarStale(undefined, new Date("2026-01-20T15:00:00Z"))).toBe(
        true,
      );
    });

    it("old getLastMarketDay UTC-midnight compare would refresh during RTH; completed-session does not", () => {
      const wednesdaySessionStart = new Date("2026-07-01T04:00:00Z");
      const thursdayRth = new Date("2026-07-02T15:00:00Z"); // 11:00 ET
      const lastExpected = getLastMarketDay(thursdayRth);
      lastExpected.setUTCHours(0, 0, 0, 0);
      const barDate = new Date(wednesdaySessionStart);
      barDate.setUTCHours(0, 0, 0, 0);
      expect(barDate < lastExpected).toBe(true);
      expect(isCompletedDailyBarStale(wednesdaySessionStart, thursdayRth)).toBe(false);
    });
  });

  describe("isDailyBarFromCompletedSession", () => {
    it("drops Alpaca's in-progress Thursday bar during Thursday RTH", () => {
      const inProgressThursday = new Date("2026-07-02T04:00:00Z");
      const thursdayRth = new Date("2026-07-02T15:00:00Z"); // 11:00 ET
      expect(isDailyBarFromCompletedSession(inProgressThursday, thursdayRth)).toBe(false);
    });

    it("keeps Wednesday's completed bar during Thursday RTH", () => {
      const wednesday = new Date("2026-07-01T04:00:00Z");
      const thursdayRth = new Date("2026-07-02T15:00:00Z");
      expect(isDailyBarFromCompletedSession(wednesday, thursdayRth)).toBe(true);
    });

    it("keeps today's bar after the 16:00 ET close", () => {
      const thursday = new Date("2026-07-02T04:00:00Z");
      const afterClose = new Date("2026-07-02T20:05:00Z"); // 16:05 ET
      expect(isDailyBarFromCompletedSession(thursday, afterClose)).toBe(true);
    });
  });

  describe("ET calendar dates", () => {
    it("keeps a weekday session and walks a Saturday back to Friday", () => {
      expect(lastTradingDateET(new Date("2026-11-04T15:00:00.000Z"))).toBe("2026-11-04");
      expect(lastTradingDateET(new Date("2026-11-07T15:00:00.000Z"))).toBe("2026-11-06");
    });

    it("walks Thanksgiving back to the prior session", () => {
      expect(lastTradingDateET(new Date("2026-11-26T15:00:00.000Z"))).toBe("2026-11-25");
    });

    it("shifts calendar days without treating UTC midnight as the session", () => {
      expect(addCalendarDaysET("2026-11-04", -10)).toBe("2026-10-25");
      expect(addCalendarDaysET("2026-03-01", -1)).toBe("2026-02-28");
      expect(addCalendarDaysET("2026-11-04", 1)).toBe("2026-11-05");
    });

    it("rejects dates that are not ET calendar days", () => {
      expect(() => addCalendarDaysET("11/04/2026", 1)).toThrow(/YYYY-MM-DD/);
    });

    it("subtracts elapsed UTC hours without using the local timezone", () => {
      const asOf = new Date("2026-11-29T07:28:00.000Z");
      expect(subtractUtcHours(asOf, 24).toISOString()).toBe("2026-11-28T07:28:00.000Z");
      expect(subtractUtcHours(asOf, 72).toISOString()).toBe("2026-11-26T07:28:00.000Z");
      expect(subtractUtcHours(asOf, 0).toISOString()).toBe("2026-11-29T07:28:00.000Z");
    });
  });
});
