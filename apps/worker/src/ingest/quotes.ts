import type { MarketQuote } from "@mrd/providers";

export function bidAskSpreadPct(
  bid: number | null | undefined,
  ask: number | null | undefined,
): number | null {
  if (
    bid === null ||
    bid === undefined ||
    ask === null ||
    ask === undefined ||
    !Number.isFinite(bid) ||
    !Number.isFinite(ask)
  ) {
    return null;
  }
  if (!(bid > 0) || !(ask > 0) || ask < bid) {
    return null;
  }
  const mid = (bid + ask) / 2;
  if (!(mid > 0)) {
    return null;
  }
  return ((ask - bid) / mid) * 100;
}

export function quoteToSpread(quote: MarketQuote): number | null {
  return bidAskSpreadPct(quote.bid, quote.ask);
}
