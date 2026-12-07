import { describe, expect, it } from "vitest";
import { mapMeasuredPick } from "./picks.js";

const PLAN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RUN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("mapMeasuredPick", () => {
  it("measures a long plan against bars from the plan session", () => {
    const pick = mapMeasuredPick({
      tradePlanId: PLAN_ID,
      researchRunId: RUN_ID,
      ticker: "AAPL",
      sector: "Information Technology",
      classification: "eligible_long",
      horizon: "swing_1_10d",
      planStatus: "active",
      planCreatedAtUtc: new Date("2026-09-11T16:00:00.000Z"),
      runAsOfUtc: new Date("2026-09-11T16:00:00.000Z"),
      entryLow: 100,
      entryHigh: 100,
      stopPrice: 90,
      target1: 120,
      rewardRisk: 2,
      bars: [
        {
          close: 100,
          high: 101,
          low: 99,
          barTimeUtc: new Date("2026-09-11T04:00:00.000Z"),
        },
        {
          close: 110,
          high: 111,
          low: 105,
          barTimeUtc: new Date("2026-09-14T04:00:00.000Z"),
        },
      ],
      evaluationHorizonSessions: [5, 1],
    });
    expect(pick.outcome_status).toBe("measured");
    expect(pick.return_pct).toBe(10);
    expect(pick.sessions_observed).toBe(2);
    expect(pick.evaluation_horizon_sessions).toEqual([1, 5]);
    expect(pick.last_bar_utc).toBe("2026-09-14T04:00:00.000Z");
  });

  it("measures from the midnight-ET bar of the plan session", () => {
    const pick = mapMeasuredPick({
      tradePlanId: PLAN_ID,
      researchRunId: RUN_ID,
      ticker: "NVDA",
      sector: "Information Technology",
      classification: "eligible_long",
      horizon: "swing_1_10d",
      planStatus: "active",
      planCreatedAtUtc: new Date("2026-09-11T16:00:00.000Z"),
      runAsOfUtc: new Date("2026-09-11T16:00:00.000Z"),
      entryLow: 100,
      entryHigh: 100,
      stopPrice: 90,
      target1: 105,
      rewardRisk: 2,
      bars: [
        {
          close: 106,
          high: 107,
          low: 99,
          barTimeUtc: new Date("2026-09-11T04:00:00.000Z"),
        },
      ],
      evaluationHorizonSessions: [],
    });
    expect(pick.outcome_status).toBe("measured");
    expect(pick.return_pct).toBe(6);
    expect(pick.sessions_observed).toBe(1);
    expect(pick.target1_touched).toBe(true);
    expect(pick.stop_touched).toBe(false);
  });

  it("does not invent a return when later bars are missing", () => {
    const pick = mapMeasuredPick({
      tradePlanId: PLAN_ID,
      researchRunId: RUN_ID,
      ticker: "MSFT",
      sector: null,
      classification: "eligible_long",
      horizon: "swing_1_10d",
      planStatus: "active",
      planCreatedAtUtc: new Date("2026-09-12T16:00:00.000Z"),
      runAsOfUtc: new Date("2026-09-12T16:00:00.000Z"),
      entryLow: 10,
      entryHigh: 12,
      stopPrice: 9,
      target1: 14,
      rewardRisk: null,
      bars: [],
      evaluationHorizonSessions: [],
    });
    expect(pick.outcome_status).toBe("INSUFFICIENT_EVIDENCE");
    expect(pick.return_pct).toBeNull();
  });
});
