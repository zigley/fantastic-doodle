import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./client.js";
import {
  gradingWindowStartET,
  listGradedPicksForSetup,
  listPaperPerformanceLegs,
  listSetupScorecardAggregates,
} from "./analytics-queries.js";

vi.mock("./client.js", () => ({
  getDb: vi.fn(),
}));

type Call = { method: string; args: unknown[] };

function mockDb(result: unknown): Call[] {
  const calls: Call[] = [];
  const chain: object = new Proxy(function chain() {}, {
    get(_target, prop) {
      if (prop === "then") {
        return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject);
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

describe("grading window", () => {
  it("starts a rolling window on the ET calendar, including across a weekend anchor", () => {
    expect(gradingWindowStartET(10, new Date("2026-11-04T15:00:00.000Z"))).toBe("2026-10-25");
    expect(gradingWindowStartET(1, new Date("2026-11-07T15:00:00.000Z"))).toBe("2026-11-05");
  });
});

describe("analytics queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns setup aggregates and filters the window in Eastern Time", async () => {
    const calls = mockDb([
      {
        setupType: "gap_down",
        direction: "downside_watch",
        count: 3,
        day5Count: 2,
        day1HitRate: 60,
        day1AvgReturn: 1,
        day1Best: 4,
        day1Worst: -1,
        day5HitRate: 50,
        day5AvgReturn: 0.5,
        day5Best: 2,
        day5Worst: -1,
      },
    ]);
    const rows = await listSetupScorecardAggregates({
      rollingDays: 10,
      asOf: new Date("2026-11-04T15:00:00.000Z"),
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.setupType).toBe("gap_down");
    const where = calls.find((call) => call.method === "where");
    expect(containsString(where?.args, "America/New_York")).toBe(true);
    expect(containsString(where?.args, "2026-10-25")).toBe(true);
    expect(calls.some((call) => call.method === "groupBy")).toBe(true);
    expect(calls.some((call) => call.method === "leftJoin")).toBe(true);
  });

  it("returns an empty aggregate list when nothing is graded", async () => {
    mockDb([]);
    await expect(listSetupScorecardAggregates()).resolves.toEqual([]);
  });

  it("filters graded picks by setup type and display direction", async () => {
    const calls = mockDb([]);
    await listGradedPicksForSetup({
      setupType: "gap_down",
      direction: "downside_watch",
      limit: 25,
    });
    const where = calls.find((call) => call.method === "where");
    expect(containsString(where?.args, "btrim")).toBe(true);
    expect(containsString(where?.args, "gap_down")).toBe(true);
    expect(containsString(where?.args, "downside_watch")).toBe(true);
    expect(calls.some((call) => call.method === "limit" && call.args[0] === 25)).toBe(true);
  });

  it("returns paper legs, including an empty book", async () => {
    mockDb([]);
    await expect(listPaperPerformanceLegs()).resolves.toEqual([]);
  });
});
