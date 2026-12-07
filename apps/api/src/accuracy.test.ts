import { describe, expect, it, vi } from "vitest";
import type { PickAccuracyRow } from "@mrd/db";

vi.mock("@mrd/db", () => ({ listPickAccuracyRows: vi.fn() }));

import { getAccuracy, toAccuracyPickRow } from "./accuracy.js";

function row(overrides: Partial<PickAccuracyRow> = {}): PickAccuracyRow {
  return {
    ticker: "AAA",
    sector: "Energy",
    side: "long",
    entryDateEt: "2026-12-07",
    setupType: " analyst_upgrade ",
    day1ReturnPct: 1,
    day5ReturnPct: null,
    day1ExcessPct: 0.4,
    day5ExcessPct: null,
    reportDateUtc: new Date("2026-12-07T13:00:00Z"),
    ...overrides,
  };
}

describe("accuracy API mapping", () => {
  it("trims setup types", () => {
    expect(toAccuracyPickRow(row()).setupType).toBe("analyst_upgrade");
  });

  it("builds the report from de-duplicated database rows", async () => {
    const { listPickAccuracyRows } = await import("@mrd/db");
    (listPickAccuracyRows as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      row(),
      row({ reportDateUtc: new Date("2026-12-07T14:00:00Z") }), // repeat from a later run
      row({ ticker: "BBB", sector: "Financials", day1ReturnPct: -1, day1ExcessPct: -0.5 }),
    ]);
    const report = await getAccuracy(null);
    expect(report.overall.rawRows).toBe(3);
    expect(report.overall.uniquePicks).toBe(2);
    expect(report.overall.day1.hit).toMatchObject({ n: 2, wins: 1 });
    expect(report.overall.day1.hitVsEtf).toMatchObject({ n: 2, wins: 1 });
    expect(report.bySector.map((s) => s.label)).toEqual(["Energy", "Financials"]);
    expect(listPickAccuracyRows).toHaveBeenCalledWith({});
  });
});
