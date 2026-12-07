import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { getAppConfig, type AppConfig } from "@mrd/shared";
import * as watchlistQueries from "../../../packages/db/src/watchlist-queries.js";
import * as catalystQueries from "../../../packages/db/src/watchlist-catalyst-queries.js";
import { parseWatchlistSymbol } from "./watchlist.js";

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

const starredAt = new Date("2026-11-28T15:04:00.000Z");

describe("parseWatchlistSymbol", () => {
  it("uppercases a body symbol and prefers it over the query", () => {
    expect(
      parseWatchlistSymbol({
        body: { symbol: " brk.b " },
        query: { symbol: "AAPL" },
      }),
    ).toEqual({ ok: true, symbol: "BRK.B" });
  });

  it("reads a DELETE query symbol when the body has none", () => {
    expect(parseWatchlistSymbol({ body: {}, query: { symbol: "msft" } })).toEqual({
      ok: true,
      symbol: "MSFT",
    });
  });

  it("rejects blank, spaced, and oversized symbols", () => {
    expect(parseWatchlistSymbol({ body: {}, query: {} }).ok).toBe(false);
    expect(parseWatchlistSymbol({ body: { symbol: "AA PL" }, query: {} }).ok).toBe(false);
    expect(
      parseWatchlistSymbol({ body: { symbol: "ABCDEFGHIJKLMNOPQ" }, query: {} }).ok,
    ).toBe(false);
  });
});

describe("watchlist routes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists starred symbols", async () => {
    vi.spyOn(watchlistQueries, "listWatchlist").mockResolvedValue([
      { symbol: "AAPL", createdAtUtc: starredAt },
    ]);
    const app = await buildApp(testConfig());
    const response = await app.inject({ method: "GET", url: "/v1/watchlist" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [{ symbol: "AAPL", created_at_utc: "2026-11-28T15:04:00.000Z" }],
    });
    await app.close();
  });

  it("creates a star and returns 201", async () => {
    const add = vi.spyOn(watchlistQueries, "addWatchlistSymbol").mockResolvedValue({
      created: true,
      row: { symbol: "AAPL", createdAtUtc: starredAt },
    });
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "POST",
      url: "/v1/watchlist",
      payload: { symbol: "aapl" },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      symbol: "AAPL",
      starred: true,
      created_at_utc: "2026-11-28T15:04:00.000Z",
    });
    expect(add).toHaveBeenCalledWith("AAPL");
    await app.close();
  });

  it("returns 200 when the symbol is already starred", async () => {
    vi.spyOn(watchlistQueries, "addWatchlistSymbol").mockResolvedValue({
      created: false,
      row: { symbol: "AAPL", createdAtUtc: starredAt },
    });
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "POST",
      url: "/v1/watchlist",
      payload: { symbol: "AAPL" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ symbol: "AAPL", starred: true });
    await app.close();
  });

  it("rejects an invalid symbol before touching the database", async () => {
    const add = vi.spyOn(watchlistQueries, "addWatchlistSymbol").mockResolvedValue({
      created: true,
      row: { symbol: "AAPL", createdAtUtc: starredAt },
    });
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "POST",
      url: "/v1/watchlist",
      payload: { symbol: "AA PL" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_SYMBOL" } });
    expect(add).not.toHaveBeenCalled();
    await app.close();
  });

  it("unstars from a JSON body or a query symbol", async () => {
    const remove = vi.spyOn(watchlistQueries, "removeWatchlistSymbol").mockResolvedValue(null);
    const app = await buildApp(testConfig());
    const byBody = await app.inject({
      method: "DELETE",
      url: "/v1/watchlist",
      payload: { symbol: "nvda" },
    });
    const byQuery = await app.inject({
      method: "DELETE",
      url: "/v1/watchlist?symbol=brk.b",
    });
    expect(byBody.statusCode).toBe(200);
    expect(byBody.json()).toEqual({
      symbol: "NVDA",
      starred: false,
      created_at_utc: null,
    });
    expect(byQuery.statusCode).toBe(200);
    expect(byQuery.json()).toMatchObject({ symbol: "BRK.B", starred: false });
    expect(remove).toHaveBeenNthCalledWith(1, "NVDA");
    expect(remove).toHaveBeenNthCalledWith(2, "BRK.B");
    await app.close();
  });

  it("rejects DELETE without a symbol", async () => {
    const remove = vi.spyOn(watchlistQueries, "removeWatchlistSymbol").mockResolvedValue(null);
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "DELETE",
      url: "/v1/watchlist",
      payload: {},
    });
    expect(response.statusCode).toBe(400);
    expect(remove).not.toHaveBeenCalled();
    await app.close();
  });

  it("lists dashboard-only repeat-catalyst alerts", async () => {
    vi.spyOn(catalystQueries, "listWatchlistCatalystAlerts").mockResolvedValue([
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        symbol: "AAPL",
        researchRunId: "11111111-1111-4111-8111-111111111111",
        candidateReportId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        reason: "new_setup",
        setupType: "gap_and_go",
        catalystSummary: "Prior product launch",
        catalystFingerprint: "setup:gap_and_go:2026-11-24",
        sessionDateEt: "2026-11-24",
        priorSessionDateEt: "2026-11-20",
        severity: "warning",
        message: "AAPL is on the watchlist and appeared again with a new setup.",
        createdAtUtc: starredAt,
      },
    ]);
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: "/v1/watchlist/alerts?symbol=aapl",
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      delivery: "dashboard_only",
      items: [
        {
          symbol: "AAPL",
          reason: "new_setup",
          session_date_et: "2026-11-24",
          created_at_utc: "2026-11-28T15:04:00.000Z",
        },
      ],
    });
    expect(catalystQueries.listWatchlistCatalystAlerts).toHaveBeenCalledWith({
      limit: 50,
      symbol: "AAPL",
    });
    await app.close();
  });

  it("rejects a bad watchlist alert symbol", async () => {
    const list = vi.spyOn(catalystQueries, "listWatchlistCatalystAlerts").mockResolvedValue([]);
    const app = await buildApp(testConfig());
    const response = await app.inject({
      method: "GET",
      url: "/v1/watchlist/alerts?symbol=AA%20PL",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_SYMBOL" } });
    expect(list).not.toHaveBeenCalled();
    await app.close();
  });
});
