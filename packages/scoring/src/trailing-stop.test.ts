import { describe, expect, it } from "vitest";
import {
  computeAtrFraction,
  evaluateTrailingStop,
  parseTrailingStopEnabled,
  readTrailingStopConfig,
  TRAILING_STOP_DEFAULTS,
  type StopBar,
} from "./trailing-stop.js";

function bar(open: number, high: number, low: number, close: number): StopBar {
  return { open, high, low, close };
}

const longBase = {
  side: "long" as const,
  entryPrice: 100,
  atrFraction: 0.02,
  atrMult: 1.0,
  maxHoldDays: 5,
};

describe("computeAtrFraction", () => {
  it("averages (high - low) / close over the last 14 sessions", () => {
    const flat = Array.from({ length: 14 }, () => bar(100, 103, 99, 100)); // 4% range
    expect(computeAtrFraction(flat)).toBeCloseTo(0.04, 10);
    // older bars beyond 14 are ignored
    expect(computeAtrFraction([bar(100, 200, 50, 100), ...flat])).toBeCloseTo(0.04, 10);
  });

  it("floors at 1%", () => {
    const quiet = Array.from({ length: 14 }, () => bar(100, 100.2, 99.9, 100));
    expect(computeAtrFraction(quiet)).toBe(0.01);
  });

  it("is null with fewer than 14 usable sessions", () => {
    expect(
      computeAtrFraction(Array.from({ length: 13 }, () => bar(100, 102, 98, 100))),
    ).toBeNull();
    const withBad = [
      ...Array.from({ length: 13 }, () => bar(100, 102, 98, 100)),
      bar(1, Number.NaN, 1, 1),
    ];
    expect(computeAtrFraction(withBad)).toBeNull();
  });
});

describe("evaluateTrailingStop trigger logic", () => {
  it("long: stop trails the high-water mark and fills at the stop level when hit intraday", () => {
    // t = 2%. Day 0 rises to 103 (stop was 98 during day 0, not hit). Day 1 stop = 103 * 0.98 = 100.94.
    const result = evaluateTrailingStop({
      ...longBase,
      bars: [bar(100, 103, 99.5, 102), bar(102, 102.5, 100.5, 101)],
    });
    expect(result.status).toBe("exited");
    if (result.status !== "exited") {
      return;
    }
    expect(result.reason).toBe("stop");
    expect(result.barIndex).toBe(1);
    expect(result.exitPrice).toBeCloseTo(100.94, 10);
    expect(result.returnPct).toBeCloseTo(0.94, 10);
  });

  it("long: a gap open through the stop fills at the open, not the stop", () => {
    const result = evaluateTrailingStop({
      ...longBase,
      bars: [bar(100, 103, 99.5, 102), bar(99, 100, 98, 99.5)],
    });
    expect(result).toMatchObject({
      status: "exited",
      reason: "stop",
      barIndex: 1,
      exitPrice: 99,
    });
  });

  it("long: stop is tested before the bar's own high updates the mark", () => {
    // Entry day high 110 and low 95 in the same bar: stop is entry * 0.98 = 98 and the low 95 hits it,
    // even though the high was far above. The mark is not raised first.
    const result = evaluateTrailingStop({
      ...longBase,
      bars: [bar(100, 110, 95, 108)],
    });
    expect(result).toMatchObject({ status: "exited", reason: "stop", barIndex: 0 });
    if (result.status === "exited") {
      expect(result.exitPrice).toBeCloseTo(98, 10);
    }
  });

  it("long: not hit through max hold exits at the day-5 close", () => {
    const bars = [
      bar(100, 101, 99.5, 100.5),
      bar(100.5, 102, 100, 101.5),
      bar(101.5, 103, 101, 102.5),
      bar(102.5, 104, 102.2, 103.5),
      bar(103.5, 105, 103, 104.5),
      bar(104.5, 106, 90, 91), // day 6 is beyond the 5-session hold and must be ignored
    ];
    const result = evaluateTrailingStop({ ...longBase, bars });
    expect(result).toMatchObject({
      status: "exited",
      reason: "max_hold",
      barIndex: 4,
      exitPrice: 104.5,
    });
    if (result.status === "exited") {
      expect(result.returnPct).toBeCloseTo(4.5, 10);
    }
  });

  it("returns open while the stop is not hit and fewer than max-hold sessions exist", () => {
    const result = evaluateTrailingStop({
      ...longBase,
      bars: [bar(100, 101, 99.5, 100.5), bar(100.5, 102, 100, 101.5)],
    });
    expect(result.status).toBe("open");
  });

  it("still reports a stop hit before the max-hold close exists", () => {
    const result = evaluateTrailingStop({
      ...longBase,
      bars: [bar(100, 101, 97, 97.5)],
    });
    expect(result).toMatchObject({ status: "exited", reason: "stop", barIndex: 0 });
  });

  it("short: stop trails the low-water mark and fills at the stop level", () => {
    // t = 2%. Day 0 drops to 96 (stop was 102, not hit). Day 1 stop = 96 * 1.02 = 97.92.
    const result = evaluateTrailingStop({
      ...longBase,
      side: "short",
      bars: [bar(100, 100.5, 96, 97), bar(97, 98.5, 96.5, 98)],
    });
    expect(result.status).toBe("exited");
    if (result.status !== "exited") {
      return;
    }
    expect(result.reason).toBe("stop");
    expect(result.barIndex).toBe(1);
    expect(result.exitPrice).toBeCloseTo(97.92, 10);
    expect(result.returnPct).toBeCloseTo(2.08, 10);
  });

  it("short: a gap up through the stop fills at the open", () => {
    const result = evaluateTrailingStop({
      ...longBase,
      side: "short",
      bars: [bar(100, 100.5, 96, 97), bar(100, 101, 99, 100.5)],
    });
    expect(result).toMatchObject({
      status: "exited",
      reason: "stop",
      barIndex: 1,
      exitPrice: 100,
    });
    if (result.status === "exited") {
      expect(result.returnPct).toBeCloseTo(0, 10);
    }
  });

  it("short: not hit through max hold exits at the day-5 close with a signed return", () => {
    const bars = [
      bar(100, 100.4, 99, 99.2),
      bar(99.2, 99.5, 98, 98.1),
      bar(98.1, 98.4, 97, 97.1),
      bar(97.1, 97.4, 96, 96.2),
      bar(96.2, 96.5, 95, 95.0),
    ];
    const result = evaluateTrailingStop({ ...longBase, side: "short", bars });
    expect(result).toMatchObject({
      status: "exited",
      reason: "max_hold",
      barIndex: 4,
      exitPrice: 95,
    });
    if (result.status === "exited") {
      expect(result.returnPct).toBeCloseTo(5, 10);
    }
  });

  it("scales the stop distance with the ATR multiplier", () => {
    const bars = [bar(100, 100.5, 96.5, 97)];
    expect(evaluateTrailingStop({ ...longBase, atrMult: 1.0, bars }).status).toBe(
      "exited",
    ); // stop 98
    expect(evaluateTrailingStop({ ...longBase, atrMult: 2.0, bars }).status).toBe(
      "open",
    ); // stop 96
  });

  it("is unavailable without ATR or with bad inputs", () => {
    const bars = [bar(100, 101, 99, 100)];
    expect(evaluateTrailingStop({ ...longBase, atrFraction: null, bars }).status).toBe(
      "unavailable",
    );
    expect(evaluateTrailingStop({ ...longBase, entryPrice: 0, bars }).status).toBe(
      "unavailable",
    );
    expect(evaluateTrailingStop({ ...longBase, maxHoldDays: 0, bars }).status).toBe(
      "unavailable",
    );
    expect(
      evaluateTrailingStop({ ...longBase, bars: [bar(100, Number.NaN, 99, 100)] })
        .status,
    ).toBe("unavailable");
  });
});

describe("trailing stop toggle", () => {
  it("defaults to ON when the flag is unset", () => {
    expect(parseTrailingStopEnabled(undefined)).toBe(true);
    expect(readTrailingStopConfig({})).toEqual({
      enabled: true,
      atrMult: 1.0,
      maxHoldDays: 5,
    });
    expect(TRAILING_STOP_DEFAULTS.enabled).toBe(true);
  });

  it("turns ON for true, 1, yes and on in any case", () => {
    for (const value of ["true", "TRUE", " True ", "1", "yes", "on"]) {
      expect(parseTrailingStopEnabled(value)).toBe(true);
    }
  });

  it("turns OFF for an empty value and for false, 0, no, off and disabled", () => {
    for (const value of ["", "   ", "false", "FALSE", "0", "no", "off", "Disabled"]) {
      expect(parseTrailingStopEnabled(value)).toBe(false);
    }
    expect(readTrailingStopConfig({ TRAILING_STOP_ENABLED: "" }).enabled).toBe(false);
    expect(readTrailingStopConfig({ TRAILING_STOP_ENABLED: "false" }).enabled).toBe(
      false,
    );
  });

  it("reads the multiplier and max hold, and falls back on bad values", () => {
    expect(
      readTrailingStopConfig({
        TRAILING_STOP_ATR_MULT: "1.5",
        TRAILING_STOP_MAX_HOLD_DAYS: "3",
      }),
    ).toEqual({ enabled: true, atrMult: 1.5, maxHoldDays: 3 });
    expect(
      readTrailingStopConfig({
        TRAILING_STOP_ATR_MULT: "abc",
        TRAILING_STOP_MAX_HOLD_DAYS: "2.5",
      }),
    ).toEqual({ enabled: true, atrMult: 1.0, maxHoldDays: 5 });
    expect(
      readTrailingStopConfig({
        TRAILING_STOP_ATR_MULT: "-1",
        TRAILING_STOP_MAX_HOLD_DAYS: "0",
      }),
    ).toEqual({ enabled: true, atrMult: 1.0, maxHoldDays: 5 });
  });
});
