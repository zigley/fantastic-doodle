import assert from "node:assert/strict";
import test from "node:test";
import {
  chronologicalDailyBarsForPickWindow,
  chronologicalFromNewestFirst,
} from "./market-bar-window.ts";

test("newest limited window is returned with the latest bar last", () => {
  const bars = Array.from({ length: 120 }, (_, index) => ({ day: index + 1 }));
  const newestFirst = bars.slice().reverse().slice(0, 80);
  const chronological = chronologicalFromNewestFirst(newestFirst);

  assert.equal(chronological.length, 80);
  assert.equal(chronological[0]?.day, 41);
  assert.equal(chronological.at(-1)?.day, 120);
});

test("a window that already fits stays chronological after the reverse", () => {
  assert.deepEqual(chronologicalFromNewestFirst([{ day: 2 }, { day: 1 }]), [
    { day: 1 },
    { day: 2 },
  ]);
});

test("shared newest-first 8000 drops a thin symbol; full pick window keeps both", () => {
  const aapl = Array.from({ length: 8000 }, (_, index) => ({
    symbol: "AAPL",
    barTimeUtc: new Date(Date.UTC(2026, 0, 1 + index)),
  }));
  const thin = {
    symbol: "THIN",
    barTimeUtc: new Date(Date.UTC(2020, 0, 2)),
  };
  const newestFirstCap = [thin, ...aapl].sort(
    (left, right) => right.barTimeUtc.getTime() - left.barTimeUtc.getTime(),
  ).slice(0, 8000);

  assert.equal(
    newestFirstCap.some((bar) => bar.symbol === "THIN"),
    false,
  );

  const fullWindow = chronologicalDailyBarsForPickWindow([...aapl, thin]);
  assert.equal(fullWindow.length, 8001);
  assert.equal(fullWindow[0]?.symbol, "AAPL");
  assert.equal(fullWindow.at(-1)?.symbol, "THIN");
});
