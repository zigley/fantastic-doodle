import { describe, expect, it } from "vitest";
import { readStarredWatchlist, type WatchlistSql } from "./digest-watchlist.js";

function sqlFrom(handler: (text: string, values: readonly unknown[]) => unknown): WatchlistSql {
  return async (strings, ...values) => handler(strings.join("?"), values);
}

describe("readStarredWatchlist", () => {
  it("reports no watchlist when none of the known tables exist", async () => {
    const probe = await readStarredWatchlist(sqlFrom(() => [{ reg: null }]));
    expect(probe).toEqual({ available: false });
  });

  it("reads starred tickers from an allowlisted boolean column", async () => {
    const statements: string[] = [];
    const probe = await readStarredWatchlist(
      sqlFrom((text) => {
        statements.push(text);
        if (text.includes("to_regclass")) {
          return [{ reg: "watchlist" }];
        }
        if (text.includes("information_schema.columns")) {
          return [
            { column_name: "ticker", data_type: "text" },
            { column_name: "starred", data_type: "boolean" },
          ];
        }
        return [{ ticker: "aapl" }, { ticker: " aapl " }, { ticker: "msft" }];
      }),
    );
    expect(probe).toEqual({ available: true, tickers: ["AAPL", "MSFT"], note: null });
    expect(statements.some((text) => text.includes("WHERE starred IS TRUE"))).toBe(true);
    expect(statements.some((text) => text.includes("FROM watchlist"))).toBe(true);
  });

  it("skips catalysts when the table has no ticker column", async () => {
    const probe = await readStarredWatchlist(
      sqlFrom((text, values) => {
        if (text.includes("to_regclass")) {
          return [{ reg: values[0] === "public.starred_tickers" ? "starred_tickers" : null }];
        }
        return [{ column_name: "name", data_type: "text" }];
      }),
    );
    expect(probe).toEqual({
      available: true,
      tickers: [],
      note: "Watchlist table starred_tickers has no ticker column, so starred catalysts were skipped.",
    });
  });

  it("includes every row when the star flag is not boolean", async () => {
    const probe = await readStarredWatchlist(
      sqlFrom((text) => {
        if (text.includes("to_regclass")) {
          return [{ reg: "ticker_watchlist" }];
        }
        if (text.includes("information_schema.columns")) {
          return [
            { column_name: "symbol", data_type: "text" },
            { column_name: "star", data_type: "text" },
          ];
        }
        return [{ ticker: "nvda" }];
      }),
    );
    expect(probe.available).toBe(true);
    if (probe.available) {
      expect(probe.tickers).toEqual(["NVDA"]);
      expect(probe.note).toMatch(/not boolean/);
    }
  });
});
