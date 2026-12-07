/**
 * `ORDER BY bar_time_utc DESC LIMIT n` returns newest-first rows.
 * Indicator math treats the last row as the current session, so reverse
 * back to chronological order before callers compute VWAP, ATR, or volume.
 */
export function chronologicalFromNewestFirst<T>(rowsNewestFirst: readonly T[]): T[] {
  return rowsNewestFirst.slice().reverse();
}

type DailyBarForPickWindow = {
  symbol: string;
  barTimeUtc: Date;
};

/**
 * Sort a date-bounded 1Day series for pick measurement. Never slice:
 * a shared newest-first cap drops older target/stop prints and starves
 * thinner symbols whose bars sit earlier than a crowded ticker's window.
 */
export function chronologicalDailyBarsForPickWindow<T extends DailyBarForPickWindow>(
  rows: readonly T[],
): T[] {
  return rows.slice().sort((left, right) => {
    const symbolCompare = left.symbol.localeCompare(right.symbol);
    if (symbolCompare !== 0) {
      return symbolCompare;
    }
    return left.barTimeUtc.getTime() - right.barTimeUtc.getTime();
  });
}
