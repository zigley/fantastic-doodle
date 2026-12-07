import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_WEB_ORIGIN,
  buildDeleteInit,
  buildMutationInit,
  deleteJsonToApi,
  isCrossOriginBrowserCall,
  postJsonToApi,
  resolveApiBaseUrl,
} from "./server-mutations.js";

describe("dashboard API origin", () => {
  it("default web and API URLs are different origins (browser fetch is CORS-blocked)", () => {
    expect(
      isCrossOriginBrowserCall(DEFAULT_WEB_ORIGIN, DEFAULT_API_BASE_URL),
    ).toBe(true);
    expect(new URL(DEFAULT_WEB_ORIGIN).origin).toBe("http://localhost:3000");
    expect(new URL(DEFAULT_API_BASE_URL).origin).toBe("http://127.0.0.1:3001");
  });

  it("treats same host+port as same origin", () => {
    expect(
      isCrossOriginBrowserCall(
        "http://127.0.0.1:3001",
        "http://127.0.0.1:3001/v1",
      ),
    ).toBe(false);
  });

  it("resolveApiBaseUrl uses the documented default when unset", () => {
    expect(resolveApiBaseUrl({})).toBe(DEFAULT_API_BASE_URL);
    expect(resolveApiBaseUrl({ NEXT_PUBLIC_API_BASE_URL: "" })).toBe(
      DEFAULT_API_BASE_URL,
    );
    expect(
      resolveApiBaseUrl({ NEXT_PUBLIC_API_BASE_URL: "http://api.internal:3001" }),
    ).toBe("http://api.internal:3001");
  });

  it("buildMutationInit always sends a JSON body (Fastify rejects empty application/json)", () => {
    const init = buildMutationInit({ sector: "Information Technology" });
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(typeof init.body).toBe("string");
    expect(init.body).toBe(
      JSON.stringify({ sector: "Information Technology" }),
    );
  });

  it("buildDeleteInit sends JSON so Fastify accepts the unstar body", () => {
    const init = buildDeleteInit({ symbol: "AAPL" });
    expect(init.method).toBe("DELETE");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.body).toBe(JSON.stringify({ symbol: "AAPL" }));
  });
});

describe("postJsonToApi", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("POSTs JSON from the server and returns parsed data", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "11111111-1111-1111-1111-111111111111" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await postJsonToApi<{ id: string }>("/v1/research-runs", {
      sector: "Information Technology",
    });

    expect(result.success).toBe(true);
    expect(result.data?.id).toBe("11111111-1111-1111-1111-111111111111");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:3001/v1/research-runs",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sector: "Information Technology" }),
      },
    );
  });

  it("surfaces API error messages without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: "INVALID_REQUEST", message: "sector required" },
        }),
      }),
    );

    const result = await postJsonToApi("/v1/research-runs", {});
    expect(result.success).toBe(false);
    expect(result.message).toBe("sector required");
  });

  it("returns a structured failure when fetch throws (API unreachable)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("fetch failed")),
    );

    const result = await postJsonToApi("/v1/research-runs", {
      sector: "Information Technology",
    });
    expect(result.success).toBe(false);
    expect(result.message).toBe("fetch failed");
  });
});

describe("deleteJsonToApi", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("DELETEs JSON from the server", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ symbol: "AAPL", starred: false, created_at_utc: null }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await deleteJsonToApi<{ symbol: string }>("/v1/watchlist", {
      symbol: "AAPL",
    });

    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:3001/v1/watchlist", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: "AAPL" }),
    });
  });
});
