import assert from "node:assert/strict";
import test from "node:test";
import {
  FIXTURE_DAILY_BARS,
  fixtureDailyBarRange,
  fixtureSessionInstants,
} from "./fixtures.ts";

test("fixture range covers every generated FIX1 and FIX2 bar", () => {
    const range = fixtureDailyBarRange();
    assert.equal(FIXTURE_DAILY_BARS.length, 60);
    for (const bar of FIXTURE_DAILY_BARS) {
      assert.ok(bar.bar_time_utc >= range.startUtc);
      assert.ok(bar.bar_time_utc <= range.endUtc);
    }
  });

test("a 2026 calendar window misses bars once the series enters 2027", () => {
    const sessions = fixtureSessionInstants(30, new Date("2027-01-04T15:00:00.000Z"));
    const newest = sessions.at(-1);
    assert.ok(newest);
    assert.equal(newest.getUTCFullYear(), 2027);
    assert.ok(newest.toISOString() > "2026-12-31T23:59:59.000Z");
    const range = fixtureDailyBarRange();
    assert.equal(range.startUtc, FIXTURE_DAILY_BARS[0]?.bar_time_utc);
    const latest = FIXTURE_DAILY_BARS.reduce((max, bar) =>
      bar.bar_time_utc > max ? bar.bar_time_utc : max,
    FIXTURE_DAILY_BARS[0]!.bar_time_utc);
    assert.equal(range.endUtc, latest);
});
