import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getLatestBarPerSymbol,
  insertCandidateReport,
  insertNewsEvents,
  listDailyBarsForSymbolsAfter,
} from "./queries.js";
import { candidateReports, newsEvents } from "./schema.js";

// Mock getDb from ./client.js (where queries.ts actually imports it)
vi.mock("./client.js", () => ({
  getDb: vi.fn(() => ({
    execute: vi.fn(),
    insert: vi.fn(),
  })),
}));

import { getDb } from "./client.js";

describe("getLatestBarPerSymbol", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should convert postgres-js string timestamps to Date objects", async () => {
    // postgres-js returns timestamps as strings, not Date objects
    const mockExecute = vi.fn().mockResolvedValue([
      {
        symbol: "AAPL",
        bar_time_utc: "2026-09-22 04:00:00+00",
        close: "150.25",
        volume: "50000000",
        open: "149.50",
        high: "151.00",
        low: "149.00",
        vwap: "150.10",
      },
      {
        symbol: "MSFT",
        bar_time_utc: "2026-09-22 04:00:00+00",
        close: "350.75",
        volume: "30000000",
        open: "349.00",
        high: "352.00",
        low: "348.50",
        vwap: null,
      },
    ]);

    vi.mocked(getDb).mockReturnValue({
      execute: mockExecute,
    } as unknown as ReturnType<typeof getDb>);

    const result = await getLatestBarPerSymbol(["AAPL", "MSFT"]);

    expect(result).toHaveLength(2);
    
    // Verify Date conversion
    expect(result[0]?.bar_time_utc).toBeInstanceOf(Date);
    expect(result[0]?.bar_time_utc.toISOString()).toBe("2026-09-22T04:00:00.000Z");
    expect(result[0]?.bar_time_utc.getTime()).toBeGreaterThan(0);
    
    // Verify number conversion
    expect(result[0]?.close).toBe(150.25);
    expect(result[0]?.volume).toBe(50000000);
    expect(result[0]?.open).toBe(149.50);
    expect(result[0]?.high).toBe(151.00);
    expect(result[0]?.low).toBe(149.00);
    expect(result[0]?.vwap).toBe(150.10);
    
    // Verify null handling
    expect(result[1]?.vwap).toBe(null);
  });

  it("should return empty array for empty symbol list", async () => {
    const result = await getLatestBarPerSymbol([]);
    expect(result).toEqual([]);
    expect(getDb).not.toHaveBeenCalled();
  });
});

describe("insertNewsEvents", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("dedupes on url, content hash, and ticker so multi-symbol articles keep every ticker", async () => {
    let conflictTarget: unknown;
    const returning = vi.fn().mockResolvedValue([{ id: "event-aapl" }, { id: "event-msft" }]);
    const onConflictDoNothing = vi.fn((opts: { target: unknown }) => {
      conflictTarget = opts.target;
      return { returning };
    });
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));

    vi.mocked(getDb).mockReturnValue({
      insert,
    } as unknown as ReturnType<typeof getDb>);

    const publishedAtUtc = new Date("2026-10-04T16:00:00.000Z");
    const result = await insertNewsEvents([
      {
        ticker: "AAPL",
        headline: "Tech sector roundup",
        url: "https://example.com/news-multi",
        publishedAtUtc,
        contentSha256: "same-hash",
        summary: "Apple and Microsoft both saw gains.",
        sourceDocumentId: "doc-1",
      },
      {
        ticker: "MSFT",
        headline: "Tech sector roundup",
        url: "https://example.com/news-multi",
        publishedAtUtc,
        contentSha256: "same-hash",
        summary: "Apple and Microsoft both saw gains.",
        sourceDocumentId: "doc-1",
      },
    ]);

    expect(values).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ ticker: "AAPL", contentSha256: "same-hash" }),
        expect.objectContaining({ ticker: "MSFT", contentSha256: "same-hash" }),
      ]),
    );
    expect(conflictTarget).toEqual([
      newsEvents.url,
      newsEvents.contentSha256,
      newsEvents.ticker,
    ]);
    expect(result).toEqual([{ id: "event-aapl" }, { id: "event-msft" }]);
  });
});

describe("insertCandidateReport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function mockInsert() {
    const returning = vi.fn().mockResolvedValue([{ id: "report-1" }]);
    const onConflictDoNothing = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));
    vi.mocked(getDb).mockReturnValue({ insert } as unknown as ReturnType<typeof getDb>);
    return { values, onConflictDoNothing };
  }

  const baseParams = {
    researchRunId: "22222222-2222-4222-a222-222222222222",
    ticker: "DLTR",
    sector: "Consumer Staples",
    agentName: "sector_scout",
    promptVersion: "v1",
    modelProvider: "grok",
    modelName: "grok",
    inputHash: "abc",
    outputJson: {},
  };

  it("rounds fractional scores to integers and keeps onConflictDoNothing", async () => {
    const { values, onConflictDoNothing } = mockInsert();

    await insertCandidateReport({
      ...baseParams,
      evidenceScore: 84.6,
      confidenceScore: 60.515,
    });

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        ticker: "DLTR",
        evidenceScore: 85,
        confidenceScore: 61,
      }),
    );
    expect(onConflictDoNothing).toHaveBeenCalledWith({
      target: [
        candidateReports.researchRunId,
        candidateReports.ticker,
        candidateReports.agentName,
      ],
    });
  });

  it("clamps out-of-range scores and preserves null", async () => {
    const { values } = mockInsert();

    await insertCandidateReport({
      ...baseParams,
      evidenceScore: -3.2,
      confidenceScore: 140.2,
    });

    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        evidenceScore: 0,
        confidenceScore: 100,
      }),
    );

    await insertCandidateReport({
      ...baseParams,
      ticker: "WMT",
      evidenceScore: null,
      confidenceScore: Number.NaN,
    });

    expect(values).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ticker: "WMT",
        evidenceScore: null,
        confidenceScore: null,
      }),
    );
  });
});

describe("listDailyBarsForSymbolsAfter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("skips the database when no symbols are given", async () => {
    const result = await listDailyBarsForSymbolsAfter(
      [],
      new Date("2020-01-02T00:00:00.000Z"),
    );
    expect(result).toEqual([]);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("does not apply a shared newest-first row cap", async () => {
    const orderBy = vi.fn().mockResolvedValue([]);
    const where = vi.fn(() => ({ orderBy }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({
      execute: vi.fn(),
      insert: vi.fn(),
      select,
    } as never);

    await listDailyBarsForSymbolsAfter(
      ["AAPL", "THIN"],
      new Date("2020-01-02T00:00:00.000Z"),
    );

    expect(select).toHaveBeenCalled();
    expect(where).toHaveBeenCalled();
    expect(orderBy).toHaveBeenCalled();
  });
});
