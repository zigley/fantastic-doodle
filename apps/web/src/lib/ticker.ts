import { tickerDetailResponseSchema, type TickerDetailResponse } from "@mrd/schemas";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:3001";

export async function getTicker(symbol: string): Promise<TickerDetailResponse | null> {
  const response = await fetch(
    `${API_BASE_URL}/v1/tickers/${encodeURIComponent(symbol)}`,
    { cache: "no-store" },
  );
  if (response.status === 404 || response.status === 400) {
    return null;
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      body &&
      typeof body === "object" &&
      "error" in body &&
      body.error &&
      typeof body.error === "object" &&
      "message" in body.error &&
      typeof body.error.message === "string"
        ? body.error.message
        : response.statusText;
    throw new Error(message || `Ticker request failed (${response.status})`);
  }
  const payload: unknown = await response.json();
  return tickerDetailResponseSchema.parse(payload);
}
