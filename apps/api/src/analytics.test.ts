import { describe, expect, it } from "vitest";
import type { PaperPerformanceLegRow, SetupAggregateRow } from "@mrd/db";
import {
  performanceQuerySchema,
  setupListQuerySchema,
  setupPicksQuerySchema,
  toPaperPerformanceBody,
  toSetupPicksBody,
  toSetupScorecardBody,
} from "./analytics.js";

function aggregate(overrides: Partial<SetupAggregateRow> & Pick<SetupAggregateRow, "direction">): SetupAggregateRow {
  return {
    setupType: "gap_down",
    count: 20,
    day5Count: 20,
    day1HitRate: 50,
    day1AvgReturn: 0,
    day1Best: 8,
    day1Worst: -6,
    day5HitRate: 50,
    day5AvgReturn: 0,
    day5Best: 12,
    day5Worst: -9,
    ...overrides,
  };
}

describe("setup scorecard body", () => {
  it("separates a gap-down short edge from a gap-down long loss", () => {
    const body = toSetupScorecardBody(
      [
        aggregate({
          direction: "downside_watch",
          day5HitRate: "64" as unknown as number,
          day5AvgReturn: 6,
        }),
        aggregate({
          direction: "long",
          day5HitRate: 35,
          day5AvgReturn: -4,
          day5Best: 2,
          day5Worst: -11,
        }),
        aggregate({
          direction: "upside_watch",
          count: 2,
          day5Count: "1",
          day5HitRate: 100,
          day5AvgReturn: 9,
        }),
      ],
      60,
    );

    expect(body.rolling_days).toBe(60);
    expect(body.min_sample).toBe(5);
    expect(body.items.map((item) => [item.direction, item.edge_posture, item.edge_score])).toEqual([
      ["downside_watch", "edge", 20],
      ["long", "weak", -19],
      ["upside_watch", "thin", null],
    ]);
    expect(body.items[0]?.day1_best).toBe(8);
    expect(body.items[0]?.day1_worst).toBe(-6);
    expect(body.items[2]?.day5_count).toBe(1);
  });

  it("returns an empty list instead of throwing when nothing is graded", () => {
    expect(toSetupScorecardBody([], null)).toEqual({
      rolling_days: null,
      min_sample: 5,
      items: [],
    });
  });

  it("scores day 1 when only one pick has a day-5 exit", () => {
    const body = toSetupScorecardBody(
      [
        aggregate({
          direction: "long",
          count: 20,
          day5Count: 1,
          day1HitRate: 40,
          day1AvgReturn: -2,
          day5HitRate: 100,
          day5AvgReturn: 12,
        }),
      ],
      null,
    );
    expect(body.items[0]).toMatchObject({ edge_posture: "weak", edge_score: -12, day5_count: 1 });
  });

  it("trims setup type and direction so the picks link matches the row", () => {
    const body = toSetupScorecardBody(
      [aggregate({ setupType: " gap_down ", direction: " downside_watch " })],
      null,
    );
    expect(body.items[0]).toMatchObject({ setup_type: "gap_down", direction: "downside_watch" });
  });

  it("drops a row that has no setup type", () => {
    const body = toSetupScorecardBody([aggregate({ setupType: "  ", direction: "long" })], null);
    expect(body.items).toEqual([]);
  });
});

describe("setup picks body", () => {
  it("marks hits from the signed return and skips a row with no report date", () => {
    const body = toSetupPicksBody("gap_down", "downside_watch", [
      {
        id: "33333333-3333-4333-8333-333333333333",
        ticker: "ABC",
        direction: "downside_watch",
        setupType: "gap_down",
        reportDateUtc: new Date("2026-11-02T15:00:00.000Z"),
        entryPrice: 50,
        entryDateUtc: new Date("2026-11-02T14:30:00.000Z"),
        day1ReturnPct: 2.5,
        day5ReturnPct: -1,
      },
      {
        id: "44444444-4444-4444-8444-444444444444",
        ticker: "BAD",
        direction: "downside_watch",
        setupType: "gap_down",
        reportDateUtc: new Date("not-a-date"),
        entryPrice: null,
        entryDateUtc: null,
        day1ReturnPct: 1,
        day5ReturnPct: null,
      },
    ]);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      ticker: "ABC",
      day1_hit: true,
      day5_hit: false,
      entry_price: 50,
      day5_return_pct: -1,
    });
  });
});

describe("setup picks body risk exit", () => {
  const base = {
    id: "55555555-5555-4555-8555-555555555555",
    ticker: "ABC",
    direction: "long",
    setupType: "breakout",
    reportDateUtc: new Date("2026-11-02T15:00:00.000Z"),
    entryPrice: 50,
    entryDateUtc: new Date("2026-11-03T14:30:00.000Z"),
    day1ReturnPct: 2,
    day5ReturnPct: -3,
  };

  it("passes through the optional trailing-stop exit without touching the existing fields", () => {
    const body = toSetupPicksBody("breakout", "long", [
      {
        ...base,
        riskExitReturnPct: 1.5,
        riskExitReason: "stop",
        riskExitDateUtc: new Date("2026-11-04T05:00:00.000Z"),
      },
    ]);
    expect(body.items[0]).toMatchObject({
      day1_return_pct: 2,
      day5_return_pct: -3,
      day5_hit: false,
      risk_exit_return_pct: 1.5,
      risk_exit_reason: "stop",
      risk_exit_date_utc: "2026-11-04T05:00:00.000Z",
    });
  });

  it("is null for older picks that have no risk exit", () => {
    const body = toSetupPicksBody("breakout", "long", [base]);
    expect(body.items[0]).toMatchObject({
      risk_exit_return_pct: null,
      risk_exit_reason: null,
      risk_exit_date_utc: null,
      day5_return_pct: -3,
    });
  });
});

describe("paper performance body", () => {
  it("builds both horizons and stays empty when there are no exits", () => {
    const empty = toPaperPerformanceBody([], 1000);
    expect(empty.paper_only).toBe(true);
    expect(empty.d1.trade_count).toBe(0);
    expect(empty.d5.trade_count).toBe(0);
    expect(empty.d5.total_return_pct).toBeNull();
    expect(empty.d5.points).toEqual([]);
  });

  it("profits a short on the day-5 exit when price falls", () => {
    const row: PaperPerformanceLegRow = {
      direction: "avoid",
      entryPrice: 80,
      day1ExitPrice: 76,
      day1ExitDateUtc: new Date("2026-11-02T15:00:00.000Z"),
      day1ReturnPct: 5,
      day5ExitPrice: 64,
      day5ExitDateUtc: new Date("2026-11-06T15:00:00.000Z"),
      day5ReturnPct: 20,
    };
    const body = toPaperPerformanceBody([row], 1000);
    expect(body.d5.total_pnl).toBe(200);
    expect(body.d5.win_rate).toBe(100);
    expect(body.d5.points[0]?.date_et).toBe("2026-11-06");
    expect(body.d1.total_pnl).toBe(50);
  });
});

describe("analytics query schemas", () => {
  it("defaults an omitted window to all history and a notional of 1000", () => {
    expect(setupListQuerySchema.parse({}).rolling_days).toBeNull();
    expect(performanceQuerySchema.parse({}).notional).toBe(1000);
  });

  it("rejects a non-numeric window and a blank setup", () => {
    expect(setupListQuerySchema.safeParse({ rolling_days: "soon" }).success).toBe(false);
    expect(setupPicksQuerySchema.safeParse({ setup_type: "  ", direction: "long" }).success).toBe(
      false,
    );
  });
});
