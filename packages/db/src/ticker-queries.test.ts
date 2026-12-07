import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./client.js";
import {
  getCandidateReportsByTicker,
  getIntradayBarsForTicker,
  getMarketBarsForTicker,
  getNewsForTicker,
  getPickGradingsByTicker,
  getSecFilingsForTicker,
  getTickerInfo,
  getTickerScorecardStats,
} from "./queries.js";

vi.mock("./client.js", () => ({
  getDb: vi.fn(),
}));

type Call = { method: string; args: unknown[] };

function mockDb(result: unknown): Call[] {
  const calls: Call[] = [];
  const chain: object = new Proxy(function chain() {}, {
    get(_target, prop) {
      if (prop === "then") {
        return (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(result).then(resolve, reject);
      }
      if (typeof prop !== "string") {
        return undefined;
      }
      return (...args: unknown[]) => {
        calls.push({ method: prop, args });
        return chain;
      };
    },
  });

  vi.mocked(getDb).mockReturnValue({
    select: (...args: unknown[]) => {
      calls.push({ method: "select", args });
      return chain;
    },
  } as unknown as ReturnType<typeof getDb>);
  return calls;
}

function containsString(value: unknown, needle: string, seen = new Set<unknown>()): boolean {
  if (typeof value === "string") {
    return value.includes(needle);
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) {
    return false;
  }
  if (typeof value !== "object") {
    return false;
  }
  if (seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((entry) => containsString(entry, needle, seen));
  }
  const record = value as Record<string, unknown>;
  if ("value" in record && containsString(record.value, needle, seen)) {
    return true;
  }
  return Object.values(record).some((entry) => containsString(entry, needle, seen));
}

function whereCall(calls: Call[]): Call | undefined {
  return calls.find((call) => call.method === "where");
}

describe("ticker queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("queries candidate reports with the uppercased ticker", async () => {
    const calls = mockDb([{ id: "report-1" }]);
    const rows = await getCandidateReportsByTicker(" brk.b ");
    expect(rows).toEqual([{ id: "report-1" }]);
    const where = whereCall(calls);
    expect(containsString(where?.args, "BRK.B")).toBe(true);
    expect(containsString(where?.args, "brk.b")).toBe(false);
  });

  it("queries pick gradings for the normalized ticker", async () => {
    const calls = mockDb([]);
    await getPickGradingsByTicker("aapl");
    expect(containsString(whereCall(calls)?.args, "AAPL")).toBe(true);
  });

  it("returns the aggregate scorecard row or null", async () => {
    mockDb([{ count: 2, day1HitRate: 50 }]);
    await expect(getTickerScorecardStats("AAPL")).resolves.toEqual({
      count: 2,
      day1HitRate: 50,
    });

    mockDb([]);
    await expect(getTickerScorecardStats("MSFT")).resolves.toBeNull();
  });

  it("returns the newest universe row for company info", async () => {
    const row = { ticker: "AAPL", securityName: "Apple Inc" };
    const calls = mockDb([row]);
    await expect(getTickerInfo("aapl")).resolves.toEqual(row);
    expect(containsString(whereCall(calls)?.args, "AAPL")).toBe(true);
    expect(calls.some((call) => call.method === "limit" && call.args[0] === 1)).toBe(true);

    mockDb([]);
    await expect(getTickerInfo("NONE")).resolves.toBeNull();
  });

  it("filters daily bars by symbol and timeframe", async () => {
    const calls = mockDb([]);
    await getMarketBarsForTicker({ ticker: "brk.b", timeframe: "1Day", limit: 90 });
    expect(containsString(whereCall(calls)?.args, "BRK.B")).toBe(true);
    expect(containsString(whereCall(calls)?.args, "1Day")).toBe(true);
    expect(calls.some((call) => call.method === "limit" && call.args[0] === 90)).toBe(true);
  });

  it("loads non-daily bars as intraday and defaults news and filings limits", async () => {
    const intradayCalls = mockDb([]);
    await getIntradayBarsForTicker("nvda");
    expect(containsString(whereCall(intradayCalls)?.args, "NVDA")).toBe(true);
    expect(containsString(whereCall(intradayCalls)?.args, "1Day")).toBe(true);
    expect(intradayCalls.some((call) => call.method === "limit" && call.args[0] === 200)).toBe(true);

    const newsCalls = mockDb([]);
    await getNewsForTicker("nvda");
    expect(newsCalls.some((call) => call.method === "limit" && call.args[0] === 20)).toBe(true);

    const filingCalls = mockDb([]);
    await getSecFilingsForTicker("nvda");
    expect(containsString(whereCall(filingCalls)?.args, "NVDA")).toBe(true);
    expect(filingCalls.some((call) => call.method === "limit" && call.args[0] === 20)).toBe(true);
  });
});
