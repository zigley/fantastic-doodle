/**
 * Guard: Databento EQUS.MINI `ohlcv-1d` bars span ALL hours (4:00 AM to 8:00 PM ET), not the
 * regular session. Their open is a premarket print and their close is an after-hours print, so
 * using them as a session open/close misgrades picks (the 2026-12-03 daily_open backtest did).
 * Regular-session prices must be rebuilt from `ohlcv-1m` (first bar at or after 09:30 ET, last
 * bar before 16:00 ET). See docs/databento-rescore.md and docs/databento-data-rules.md.
 *
 * This test fails if tracked source mentions both EQUS.MINI and ohlcv-1d without the marker
 * `databento-allow-all-hours-daily: <reason>` on a line of that file. The research scripts under
 * scripts/databento_rescore/ document and verify the problem, so they are exempt.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const SCAN_DIRS = ["apps", "packages", "services", "scripts", "tests"];
const SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", "coverage", ".venv", "__pycache__", ".turbo"]);
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".py"]);
const MARKER = "databento-allow-all-hours-daily:";
const EXEMPT_PREFIX = ["scripts", "databento_rescore"].join(sep) + sep;
const SELF = join("tests", "databento-all-hours-guard.test.ts");

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      yield* walk(full);
    } else if (EXTENSIONS.has(name.slice(name.lastIndexOf(".")))) {
      yield full;
    }
  }
}

export function violatesAllHoursRule(source: string): boolean {
  return /EQUS\.MINI/i.test(source) && /ohlcv-1d/i.test(source) && !source.includes(MARKER);
}

describe("Databento EQUS.MINI all-hours daily bar guard", () => {
  it("flags EQUS.MINI plus ohlcv-1d unless explicitly allowed", () => {
    expect(violatesAllHoursRule('dataset: "EQUS.MINI", schema: "ohlcv-1d"')).toBe(true);
    expect(violatesAllHoursRule('dataset: "EQUS.MINI", schema: "ohlcv-1m"')).toBe(false);
    expect(violatesAllHoursRule('dataset: "EQUS.SUMMARY", schema: "ohlcv-1d"')).toBe(false);
    expect(
      violatesAllHoursRule('// databento-allow-all-hours-daily: only used for volume totals\nEQUS.MINI ohlcv-1d'),
    ).toBe(false);
  });

  it("no tracked source uses EQUS.MINI daily bars as session open/close", () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      let start: string;
      try {
        start = join(ROOT, dir);
        statSync(start);
      } catch {
        continue;
      }
      for (const file of walk(start)) {
        const rel = relative(ROOT, file);
        if (rel === SELF || rel.startsWith(EXEMPT_PREFIX)) continue;
        if (violatesAllHoursRule(readFileSync(file, "utf8"))) {
          offenders.push(rel);
        }
      }
    }
    expect(offenders, "Rebuild regular-session bars from ohlcv-1m, or add the allow marker with a reason").toEqual([]);
  });
});
