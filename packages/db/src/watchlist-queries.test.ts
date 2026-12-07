import { beforeEach, describe, expect, it, vi } from "vitest";
import { watchlist } from "./schema.js";

vi.mock("./client.js", () => ({
  getDb: vi.fn(),
}));

import { getDb } from "./client.js";
import { addWatchlistSymbol, listWatchlist, removeWatchlistSymbol } from "./watchlist-queries.js";

const starredAt = new Date("2026-11-28T15:04:00.000Z");

describe("watchlist queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lists stars newest first, then by symbol", async () => {
    const orderBy = vi.fn().mockResolvedValue([
      { symbol: "MSFT", createdAtUtc: starredAt },
      { symbol: "AAPL", createdAtUtc: starredAt },
    ]);
    const from = vi.fn(() => ({ orderBy }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({ select } as unknown as ReturnType<typeof getDb>);

    const rows = await listWatchlist();

    expect(rows.map((row) => row.symbol)).toEqual(["MSFT", "AAPL"]);
    expect(from).toHaveBeenCalledWith(watchlist);
    expect(orderBy).toHaveBeenCalledTimes(1);
  });

  it("inserts a new star and reports that it was created", async () => {
    const returning = vi.fn().mockResolvedValue([{ symbol: "AAPL", createdAtUtc: starredAt }]);
    const onConflictDoNothing = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));
    vi.mocked(getDb).mockReturnValue({ insert } as unknown as ReturnType<typeof getDb>);

    const result = await addWatchlistSymbol("AAPL");

    expect(values).toHaveBeenCalledWith({ symbol: "AAPL" });
    expect(onConflictDoNothing).toHaveBeenCalledWith({ target: watchlist.symbol });
    expect(result).toEqual({
      created: true,
      row: { symbol: "AAPL", createdAtUtc: starredAt },
    });
  });

  it("keeps the original row when the symbol is already starred", async () => {
    const returning = vi.fn().mockResolvedValue([]);
    const onConflictDoNothing = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));
    const limit = vi.fn().mockResolvedValue([{ symbol: "AAPL", createdAtUtc: starredAt }]);
    const where = vi.fn(() => ({ limit }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({ insert, select } as unknown as ReturnType<typeof getDb>);

    const result = await addWatchlistSymbol("AAPL");

    expect(result.created).toBe(false);
    expect(result.row.symbol).toBe("AAPL");
    expect(where).toHaveBeenCalledTimes(1);
  });

  it("throws when a conflict insert cannot be read back", async () => {
    const returning = vi.fn().mockResolvedValue([]);
    const onConflictDoNothing = vi.fn(() => ({ returning }));
    const values = vi.fn(() => ({ onConflictDoNothing }));
    const insert = vi.fn(() => ({ values }));
    const limit = vi.fn().mockResolvedValue([]);
    const where = vi.fn(() => ({ limit }));
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    vi.mocked(getDb).mockReturnValue({ insert, select } as unknown as ReturnType<typeof getDb>);

    await expect(addWatchlistSymbol("AAPL")).rejects.toThrow(
      "Watchlist row missing after insert for AAPL",
    );
  });

  it("returns the removed row, or null when the symbol was not starred", async () => {
    const returning = vi
      .fn()
      .mockResolvedValueOnce([{ symbol: "NVDA", createdAtUtc: starredAt }])
      .mockResolvedValueOnce([]);
    const where = vi.fn(() => ({ returning }));
    const remove = vi.fn(() => ({ where }));
    vi.mocked(getDb).mockReturnValue({ delete: remove } as unknown as ReturnType<typeof getDb>);

    await expect(removeWatchlistSymbol("NVDA")).resolves.toEqual({
      symbol: "NVDA",
      createdAtUtc: starredAt,
    });
    await expect(removeWatchlistSymbol("NVDA")).resolves.toBeNull();
    expect(remove).toHaveBeenCalledWith(watchlist);
  });
});
