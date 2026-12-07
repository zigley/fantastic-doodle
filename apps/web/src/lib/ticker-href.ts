/** Shareable desk route for one symbol. */
export function tickerHref(symbol: string): string {
  return `/dashboard/ticker/${encodeURIComponent(symbol.trim().toUpperCase())}`;
}
