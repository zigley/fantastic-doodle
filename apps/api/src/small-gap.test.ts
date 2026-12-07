import { describe, expect, it, vi } from "vitest";
import type { PickSmallGapRow } from "@mrd/db";

vi.mock("@mrd/db", () => ({ listPickSmallGapRows: vi.fn() }));

import { getSmallGapReport, toSmallGapPickRow } from "./small-gap.js";

function row(overrides: Partial<PickSmallGapRow> = {}): PickSmallGapRow {
  return {
    ticker: "AAA",
    sector: "Energy",
    side: "long",
    entryDateEt: "2026-12-08",
    setupType: " analyst_upgrade ",
    day1ReturnPct: 1,
    day5ReturnPct: null,
    day1ExcessPct: 0.4,
    day5ExcessPct: null,
    reportDateUtc: new Date("2026-12-08T13:00:00Z"),
    entryGapPct: 0.3,
    ...overrides,
  };
}

describe("small-gap API mapping", () => {
  it("trims setup types and carries the logged gap", () => {
    const mapped = toSmallGapPickRow(row());
    expect(mapped.setupType).toBe("analyst_upgrade");
    expect(mapped.entryGapPct).toBe(0.3);
    expect(mapped.createdAtMs).toBe(new Date("2026-12-08T13:00:00Z").getTime());
  });

  it("builds a forward vs in-sample report from database rows and labels it UNVERIFIED", async () => {
    const { listPickSmallGapRows } = await import("@mrd/db");
    (listPickSmallGapRows as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      row(),
      row({ reportDateUtc: new Date("2026-12-08T14:00:00Z") }), // repeat from a later run, counted once
      row({ ticker: "BBB", entryGapPct: 3, day1ReturnPct: -1 }),
      row({ ticker: "OLD", entryDateEt: "2026-12-04", entryGapPct: 0.1 }),
    ]);
    const report = await getSmallGapReport();
    expect(report.forward.uniquePicks).toBe(2);
    expect(report.forward.small.day1.hit).toMatchObject({ n: 1, wins: 1 });
    expect(report.forward.rest.day1.hit).toMatchObject({ n: 1, wins: 0 });
    expect(report.inSample.small.uniquePicks).toBe(1);
    expect(report.verdict).toBe("UNVERIFIED");
  });
});
