import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "./client.js";
import { listDigestDailyBars, listDigestNews, listOvernightScoutCandidates } from "./digest-queries.js";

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
    execute: async (...args: unknown[]) => {
      calls.push({ method: "execute", args });
      return result;
    },
  } as ReturnType<typeof getDb>);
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

describe("digest queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps overnight and unlabeled scout runs inside the ET session window", async () => {
    const calls = mockDb([]);
    await listOvernightScoutCandidates({
      priorSessionDateEt: "2026-11-27",
      sessionDateEt: "2026-11-30",
    });
    const where = calls.find((call) => call.method === "where");
    expect(containsString(where?.args, "sector_scout")).toBe(true);
    expect(containsString(where?.args, "fixture")).toBe(true);
    expect(containsString(where?.args, "FIX1")).toBe(true);
    expect(containsString(where?.args, "after_close")).toBe(true);
    expect(containsString(where?.args, "premarket")).toBe(true);
    expect(containsString(where?.args, "overnight")).toBe(true);
    expect(containsString(where?.args, "America/New_York")).toBe(true);
    expect(containsString(where?.args, "2026-11-27")).toBe(true);
    expect(containsString(where?.args, "2026-11-30")).toBe(true);
    expect(calls.some((call) => call.method === "innerJoin")).toBe(true);
  });

  it("reads the last two daily bars from the lookback", async () => {
    const calls = mockDb([
      {
        symbol: "AAPL",
        bar_time_utc: "2026-11-27T05:00:00.000Z",
        close: "101.5",
        volume: "1000",
      },
    ]);
    const bars = await listDigestDailyBars(new Date("2026-11-13T00:00:00.000Z"));
    expect(bars).toEqual([
      {
        symbol: "AAPL",
        barTimeUtc: new Date("2026-11-27T05:00:00.000Z"),
        close: 101.5,
        volume: 1000,
      },
    ]);
    const execute = calls.find((call) => call.method === "execute");
    expect(containsString(execute?.args, "1Day")).toBe(true);
    expect(containsString(execute?.args, "row_number")).toBe(true);
    expect(containsString(execute?.args, "FIX1")).toBe(true);
  });

  it("does not query news when no starred ticker was stored", async () => {
    const calls = mockDb([]);
    await expect(listDigestNews([], "2026-11-27")).resolves.toEqual([]);
    expect(calls).toEqual([]);
  });

  it("filters news by the prior session in Eastern Time", async () => {
    const calls = mockDb([]);
    await listDigestNews(["AAPL"], "2026-11-27");
    const where = calls.find((call) => call.method === "where");
    expect(containsString(where?.args, "America/New_York")).toBe(true);
    expect(containsString(where?.args, "2026-11-27")).toBe(true);
    expect(containsString(where?.args, "AAPL")).toBe(true);
    expect(containsString(where?.args, "aapl")).toBe(true);
    expect(calls.some((call) => call.method === "limit")).toBe(true);
  });
});
