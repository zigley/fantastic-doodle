import { watchlistMutationRequestSchema } from "@mrd/schemas";

const INVALID_SYMBOL =
  "Symbol must be 1-16 characters and contain only letters, numbers, dots, or dashes";

export type ParsedWatchlistSymbol =
  | { ok: true; symbol: string }
  | { ok: false; message: string };

function readSymbol(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || !("symbol" in value)) {
    return undefined;
  }
  const symbol = value.symbol;
  if (typeof symbol !== "string" || symbol.trim().length === 0) {
    return undefined;
  }
  return symbol;
}

/**
 * POST and DELETE accept `{ symbol }` in the JSON body. DELETE also accepts
 * `?symbol=` so a client can unstar without a body. A non-empty body symbol
 * wins over the query string.
 */
export function parseWatchlistSymbol(source: {
  body: unknown;
  query: unknown;
}): ParsedWatchlistSymbol {
  const raw = readSymbol(source.body) ?? readSymbol(source.query) ?? "";
  const parsed = watchlistMutationRequestSchema.safeParse({ symbol: raw });
  if (!parsed.success) {
    return { ok: false, message: INVALID_SYMBOL };
  }
  return { ok: true, symbol: parsed.data.symbol };
}
