import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  uniqueTradePlansByTicker,
  type TradePlanInsert,
} from "./trade-plan-unique.js";

const transaction = vi.fn();

vi.mock("./client.js", () => ({
  getDb: () => ({ transaction }),
}));

import { replaceTradePlansForRun } from "./queries.js";

function plan(ticker: string, classification: string): TradePlanInsert {
  return {
    researchRunId: "run-1",
    ticker,
    classification,
    horizon: "swing_1_10d",
    entryTrigger: "breakout",
    entryLow: 1,
    entryHigh: 2,
    stopPrice: 0.5,
    target1: 3,
    target2: null,
    trailingRule: null,
    timeStop: null,
    rewardRisk: 2,
    status: "active",
    invalidationReason: null,
    planJson: { ticker },
  };
}

describe("uniqueTradePlansByTicker", () => {
  it("keeps one row per ticker so a unique (run, ticker) insert cannot collide", () => {
    const plans = uniqueTradePlansByTicker([
      plan("AAPL", "eligible_long"),
      plan("MSFT", "watch_only"),
      plan("AAPL", "rejected"),
    ]);

    expect(plans.map((row) => `${row.ticker}:${row.classification}`)).toEqual([
      "AAPL:rejected",
      "MSFT:watch_only",
    ]);
  });
});

describe("replaceTradePlansForRun", () => {
  beforeEach(() => {
    transaction.mockReset();
  });

  it("locks the research run, then deletes and inserts in the same transaction", async () => {
    const steps: string[] = [];
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => {
              steps.push("lock");
              return [{ id: "run-1" }];
            },
          }),
        }),
      }),
      delete: () => ({
        where: async () => {
          steps.push("delete");
        },
      }),
      insert: () => ({
        values: async (values: TradePlanInsert[]) => {
          steps.push(`insert:${values.map((row) => row.ticker).join(",")}`);
        },
      }),
    };
    type PlanTx = typeof tx;

    transaction.mockImplementation((async (fn: (db: PlanTx) => Promise<void>) =>
      fn(tx)) as never);

    await replaceTradePlansForRun("run-1", [
      plan("AAPL", "eligible_long"),
      plan("MSFT", "watch_only"),
      plan("AAPL", "avoid"),
    ]);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(steps).toEqual(["lock", "delete", "insert:AAPL,MSFT"]);
  });

  it("does not delete existing plans when the replacement set is empty", async () => {
    await replaceTradePlansForRun("run-1", []);

    expect(transaction).not.toHaveBeenCalled();
  });

  it("does not delete or insert when the research run lock misses", async () => {
    const tx = {
      select: () => ({
        from: () => ({
          where: () => ({
            for: async () => [],
          }),
        }),
      }),
      delete: vi.fn(),
      insert: vi.fn(),
    };
    type MissingRunTx = typeof tx;

    transaction.mockImplementation((async (fn: (db: MissingRunTx) => Promise<void>) =>
      fn(tx)) as never);

    await expect(replaceTradePlansForRun("missing", [plan("AAPL", "eligible_long")])).rejects.toThrow(
      "Research run missing not found",
    );
    expect(tx.delete).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });
});
