/**
 * Optional starred-ticker probe. The desk schema has no watchlist table.
 * Identifiers are a fixed allowlist. Nothing is interpolated into SQL.
 */

export type WatchlistSql = (
  strings: TemplateStringsArray,
  ...values: readonly unknown[]
) => Promise<unknown>;

export type WatchlistProbe =
  | { available: false }
  | { available: true; tickers: string[]; note: string | null };

const TABLES = ["watchlist", "starred_tickers", "ticker_watchlist"] as const;
const TICKER_COLUMNS = ["ticker", "symbol"] as const;
const STAR_COLUMNS = ["starred", "is_starred", "star"] as const;

type WatchlistTable = (typeof TABLES)[number];
type TickerColumn = (typeof TICKER_COLUMNS)[number];
type StarColumn = (typeof STAR_COLUMNS)[number];
type StarredKey = `${WatchlistTable}:${TickerColumn}:${StarColumn}`;
type AllKey = `${WatchlistTable}:${TickerColumn}:all`;

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (!Array.isArray(result)) {
    throw new Error("Watchlist probe expected a row list");
  }
  return result.map((row) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      throw new Error("Watchlist probe expected object rows");
    }
    return row as Record<string, unknown>;
  });
}

function normalizeTickers(result: unknown): string[] {
  const seen = new Set<string>();
  const tickers: string[] = [];
  for (const row of rowsOf(result)) {
    const raw = row.ticker ?? row.symbol;
    if (typeof raw !== "string") {
      continue;
    }
    const ticker = raw.trim().toUpperCase();
    if (!ticker || seen.has(ticker)) {
      continue;
    }
    seen.add(ticker);
    tickers.push(ticker);
    if (tickers.length >= 20) {
      break;
    }
  }
  return tickers;
}

async function selectStarred(
  sql: WatchlistSql,
  table: WatchlistTable,
  ticker: TickerColumn,
  star: StarColumn,
): Promise<string[]> {
  const key: StarredKey = `${table}:${ticker}:${star}`;
  switch (key) {
    case "watchlist:ticker:starred":
      return normalizeTickers(await sql`SELECT ticker FROM watchlist WHERE starred IS TRUE LIMIT 20`);
    case "watchlist:ticker:is_starred":
      return normalizeTickers(await sql`SELECT ticker FROM watchlist WHERE is_starred IS TRUE LIMIT 20`);
    case "watchlist:ticker:star":
      return normalizeTickers(await sql`SELECT ticker FROM watchlist WHERE star IS TRUE LIMIT 20`);
    case "watchlist:symbol:starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM watchlist WHERE starred IS TRUE LIMIT 20`,
      );
    case "watchlist:symbol:is_starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM watchlist WHERE is_starred IS TRUE LIMIT 20`,
      );
    case "watchlist:symbol:star":
      return normalizeTickers(await sql`SELECT symbol AS ticker FROM watchlist WHERE star IS TRUE LIMIT 20`);
    case "starred_tickers:ticker:starred":
      return normalizeTickers(
        await sql`SELECT ticker FROM starred_tickers WHERE starred IS TRUE LIMIT 20`,
      );
    case "starred_tickers:ticker:is_starred":
      return normalizeTickers(
        await sql`SELECT ticker FROM starred_tickers WHERE is_starred IS TRUE LIMIT 20`,
      );
    case "starred_tickers:ticker:star":
      return normalizeTickers(await sql`SELECT ticker FROM starred_tickers WHERE star IS TRUE LIMIT 20`);
    case "starred_tickers:symbol:starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM starred_tickers WHERE starred IS TRUE LIMIT 20`,
      );
    case "starred_tickers:symbol:is_starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM starred_tickers WHERE is_starred IS TRUE LIMIT 20`,
      );
    case "starred_tickers:symbol:star":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM starred_tickers WHERE star IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:ticker:starred":
      return normalizeTickers(
        await sql`SELECT ticker FROM ticker_watchlist WHERE starred IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:ticker:is_starred":
      return normalizeTickers(
        await sql`SELECT ticker FROM ticker_watchlist WHERE is_starred IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:ticker:star":
      return normalizeTickers(
        await sql`SELECT ticker FROM ticker_watchlist WHERE star IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:symbol:starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM ticker_watchlist WHERE starred IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:symbol:is_starred":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM ticker_watchlist WHERE is_starred IS TRUE LIMIT 20`,
      );
    case "ticker_watchlist:symbol:star":
      return normalizeTickers(
        await sql`SELECT symbol AS ticker FROM ticker_watchlist WHERE star IS TRUE LIMIT 20`,
      );
    default: {
      const unexpected: never = key;
      throw new Error(`Unsupported starred watchlist shape ${unexpected}`);
    }
  }
}

async function selectAll(sql: WatchlistSql, table: WatchlistTable, ticker: TickerColumn): Promise<string[]> {
  const key: AllKey = `${table}:${ticker}:all`;
  switch (key) {
    case "watchlist:ticker:all":
      return normalizeTickers(await sql`SELECT ticker FROM watchlist LIMIT 20`);
    case "watchlist:symbol:all":
      return normalizeTickers(await sql`SELECT symbol AS ticker FROM watchlist LIMIT 20`);
    case "starred_tickers:ticker:all":
      return normalizeTickers(await sql`SELECT ticker FROM starred_tickers LIMIT 20`);
    case "starred_tickers:symbol:all":
      return normalizeTickers(await sql`SELECT symbol AS ticker FROM starred_tickers LIMIT 20`);
    case "ticker_watchlist:ticker:all":
      return normalizeTickers(await sql`SELECT ticker FROM ticker_watchlist LIMIT 20`);
    case "ticker_watchlist:symbol:all":
      return normalizeTickers(await sql`SELECT symbol AS ticker FROM ticker_watchlist LIMIT 20`);
    default: {
      const unexpected: never = key;
      throw new Error(`Unsupported watchlist shape ${unexpected}`);
    }
  }
}

export async function readStarredWatchlist(sql: WatchlistSql): Promise<WatchlistProbe> {
  for (const table of TABLES) {
    const exists = rowsOf(await sql`SELECT to_regclass(${`public.${table}`}) AS reg`);
    const reg = exists[0]?.reg;
    if (reg === null || reg === undefined) {
      continue;
    }

    const columns = rowsOf(await sql`
      SELECT column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${table}
    `);
    const types = new Map<string, string>();
    for (const row of columns) {
      if (typeof row.column_name === "string") {
        types.set(row.column_name, typeof row.data_type === "string" ? row.data_type : "");
      }
    }

    const tickerColumn = TICKER_COLUMNS.find((column) => types.has(column));
    if (!tickerColumn) {
      return {
        available: true,
        tickers: [],
        note: `Watchlist table ${table} has no ticker column, so starred catalysts were skipped.`,
      };
    }

    const starColumn = STAR_COLUMNS.find((column) => types.has(column)) ?? null;
    if (starColumn !== null && types.get(starColumn) !== "boolean") {
      return {
        available: true,
        tickers: await selectAll(sql, table, tickerColumn),
        note: `Watchlist flag ${starColumn} is not boolean, so every stored row was included.`,
      };
    }

    const tickers =
      starColumn === null
        ? await selectAll(sql, table, tickerColumn)
        : await selectStarred(sql, table, tickerColumn, starColumn);
    return { available: true, tickers, note: null };
  }

  return { available: false };
}
