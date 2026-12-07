import { beforeEach, describe, expect, it, vi } from "vitest";
import { candidateReports, watchlistCatalystAlerts } from "./schema.js";

vi.mock("./client.js", () => ({
  getDb: vi.fn(),
}));

import { getDb } from "./client.js";
import {
  insertWatchlistCatalystAlerts,
  listSectorScoutReportsForTickers,
  listWatchlistCatalystAlerts,
  listWatchlistCatalystFingerprints,
} from "./watchlist-catalyst-queries.js";

describe("watchlist catalyst alert queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists newest alerts and can filter by symbol", async () => {
    const limit = vi.fn().mockResolvedValue([]);
    const orderBy = vi.fn(() => ({ limit }));
    const where = vi.fn(() => ({ orderBy }));
    const from = vi.fn(() => ({ where, orderBy }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({ select } as unknown as ReturnType<typeof getDb>);

    await listWatchlistCatalystAlerts({ limit: 25 });
    expect(from).toHaveBeenCalledWith(watchlistCatalystAlerts);
    expect(where).not.toHaveBeenCalled();
    expect(orderBy).toHaveBeenCalledTimes(1);
    expect(limit).toHaveBeenCalledWith(25);

    await listWatchlistCatalystAlerts({ limit: 10, symbol: "AAPL" });
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("skips fingerprint and report reads when no symbols are starred", async () => {
    const select = vi.fn();
    vi.mocked(getDb).mockReturnValue({ select } as unknown as ReturnType<typeof getDb>);

    await expect(listWatchlistCatalystFingerprints([])).resolves.toEqual([]);
    await expect(
      listSectorScoutReportsForTickers([], new Date("2026-08-01T00:00:00.000Z")),
    ).resolves.toEqual([]);
    expect(select).not.toHaveBeenCalled();
  });

  it("reads sector-scout reports for the starred tickers", async () => {
    const orderBy = vi.fn().mockResolvedValue([
      {
        id: "report-1",
        researchRunId: "run-1",
        ticker: "AAPL",
        createdAtUtc: new Date("2026-11-24T21:00:00.000Z"),
        outputJson: { setup_type: "breakout" },
      },
    ]);
    const where = vi.fn(() => ({ orderBy }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({ select } as unknown as ReturnType<typeof getDb>);

    const rows = await listSectorScoutReportsForTickers(
      ["AAPL"],
      new Date("2026-08-26T00:00:00.000Z"),
    );

    expect(from).toHaveBeenCalledWith(candidateReports);
    expect(rows[0]?.ticker).toBe("AAPL");
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("inserts nothing for an empty batch and skips an existing fingerprint", async () => {
    const insert = vi.fn();
    vi.mocked(getDb).mockReturnValue({ insert } as unknown as ReturnType<typeof getDb>);
    await expect(insertWatchlistCatalystAlerts([])).resolves.toBe(0);
    expect(insert).not.toHaveBeenCalled();

    const returning = vi.fn().mockResolvedValue([{ id: "alert-1" }]);
    const onConflictDoNothing = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoNothing }));
    insert.mockReturnValue({ values });
    const recorded = await insertWatchlistCatalystAlerts([
      {
        symbol: "AAPL",
        researchRunId: "run-1",
        candidateReportId: "report-1",
        reason: "reappeared_in_picks",
        setupType: "breakout",
        catalystSummary: "Prior product launch",
        catalystFingerprint: "reappear:2026-11-24",
        sessionDateEt: "2026-11-24",
        priorSessionDateEt: "2026-11-20",
        severity: "info",
        message: "AAPL reappeared in scan picks on 2026-11-24 ET.",
      },
    ]);
    expect(recorded).toBe(1);
    expect(onConflictDoNothing).toHaveBeenCalledWith({
      target: [watchlistCatalystAlerts.symbol, watchlistCatalystAlerts.catalystFingerprint],
    });
  });
});