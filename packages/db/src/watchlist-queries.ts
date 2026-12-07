import { asc, desc, eq } from "drizzle-orm";
import { getDb } from "./client.js";
import { watchlist } from "./schema.js";

export type WatchlistRow = typeof watchlist.$inferSelect;

/** Newest stars first. Symbol breaks ties so the list is stable. */
export async function listWatchlist(): Promise<WatchlistRow[]> {
  return getDb()
    .select()
    .from(watchlist)
    .orderBy(desc(watchlist.createdAtUtc), asc(watchlist.symbol));
}

/**
 * Insert a symbol. A second star for the same symbol keeps the original row.
 * Callers must pass an already-normalized ticker.
 */
export async function addWatchlistSymbol(
  symbol: string,
): Promise<{ row: WatchlistRow; created: boolean }> {
  const inserted = await getDb()
    .insert(watchlist)
    .values({ symbol })
    .onConflictDoNothing({ target: watchlist.symbol })
    .returning();
  const created = inserted[0];
  if (created) {
    return { row: created, created: true };
  }

  const existing = await getDb()
    .select()
    .from(watchlist)
    .where(eq(watchlist.symbol, symbol))
    .limit(1);
  const row = existing[0];
  if (!row) {
    throw new Error(`Watchlist row missing after insert for ${symbol}`);
  }
  return { row, created: false };
}

/** Remove a star. Returns null when the symbol was not starred. */
export async function removeWatchlistSymbol(symbol: string): Promise<WatchlistRow | null> {
  const removed = await getDb()
    .delete(watchlist)
    .where(eq(watchlist.symbol, symbol))
    .returning();
  return removed[0] ?? null;
}
