"use server";

import { revalidatePath } from "next/cache";
import { denyIfUnauthenticated } from "@/lib/action-auth";
import { getSession } from "@/lib/auth";
import { deleteJsonToApi, postJsonToApi } from "@/lib/server-mutations";

export type WatchlistActionResult =
  | { success: true; symbol: string; starred: boolean }
  | { success: false; message: string };

type WatchlistPayload = {
  symbol: string;
  starred: boolean;
};

function isWatchlistPayload(value: unknown): value is WatchlistPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const symbol = "symbol" in value ? value.symbol : undefined;
  const starred = "starred" in value ? value.starred : undefined;
  return typeof symbol === "string" && typeof starred === "boolean";
}

async function mutate(symbol: string, starred: boolean): Promise<WatchlistActionResult> {
  const denied = denyIfUnauthenticated(await getSession());
  if (denied) {
    return denied;
  }

  const result = starred
    ? await postJsonToApi<WatchlistPayload>("/v1/watchlist", { symbol })
    : await deleteJsonToApi<WatchlistPayload>("/v1/watchlist", { symbol });

  if (!result.success || !isWatchlistPayload(result.data)) {
    return {
      success: false,
      message: result.success ? "Watchlist response was empty" : result.message,
    };
  }

  const normalized = result.data.symbol;
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/watchlist");
  revalidatePath(`/dashboard/ticker/${encodeURIComponent(normalized)}`);
  return { success: true, symbol: normalized, starred: result.data.starred };
}

export async function starTicker(symbol: string): Promise<WatchlistActionResult> {
  return mutate(symbol, true);
}

export async function unstarTicker(symbol: string): Promise<WatchlistActionResult> {
  return mutate(symbol, false);
}
