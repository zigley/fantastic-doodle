import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MassiveStocksClient,
  resolveMassiveApiKey,
  isMassiveConfigured,
  isMassiveEntitlementError,
  massiveTimestampToIso,
  MASSIVE_BASIC_MIN_INTERVAL_MS,
} from "./massive.js";

describe("resolveMassiveApiKey", () => {
  it("prefers MASSIVE_API_KEY over POLYGON_API_KEY", () => {
    expect(
      resolveMassiveApiKey({ MASSIVE_API_KEY: "m-key", POLYGON_API_KEY: "p-key" }),
    ).toBe("m-key");
  });

  it("falls back to POLYGON_API_KEY", () => {
    expect(resolveMassiveApiKey({ POLYGON_API_KEY: "p-key" })).toBe("p-key");
    expect(isMassiveConfigured({ POLYGON_API_KEY: "p-key" })).toBe(true);
  });

  it("returns null when neither is set", () => {
    expect(resolveMassiveApiKey({})).toBeNull();
    expect(isMassiveConfigured({})).toBe(false);
  });
});

describe("massiveTimestampToIso", () => {
  it("converts snapshot nanosecond timestamps used by Massive/Polygon", () => {
    expect(massiveTimestampToIso(1_700_000_000_000_000_000)).toBe("2023-11-14T22:13:20.000Z");
    expect(massiveTimestampToIso(1_605_195_918_306_274_000)).toBe("2020-11-12T15:45:18.306Z");
  });

  it("converts millisecond aggregate timestamps without inventing a date", () => {
    expect(massiveTimestampToIso(1_700_000_000_000)).toBe("2023-11-14T22:13:20.000Z");
  });

  it("returns null for missing or unrepresentable values instead of throwing", () => {
    expect(massiveTimestampToIso(undefined)).toBeNull();
    expect(massiveTimestampToIso(0)).toBeNull();
    expect(massiveTimestampToIso(Number.POSITIVE_INFINITY)).toBeNull();
    expect(massiveTimestampToIso(1e30)).toBeNull();
  });
});

describe("MassiveStocksClient", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let sleepMock: (ms: number) => Promise<void>;
  let sleepCalls: number[];
  let nowMs: number;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    sleepCalls = [];
    sleepMock = async (ms: number) => { sleepCalls.push(ms); };
    nowMs = 1_000_000;
  });

  function client(minIntervalMs = 0) {
    return new MassiveStocksClient({
      apiKey: "test-key",
      baseUrl: "https://api.massive.com",
      minIntervalMs,
      sleep: sleepMock,
      now: () => nowMs,
    });
  }

  it("sends Authorization Bearer header", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          results: [{ ticker: "ABCD", name: "ABCD Inc", market: "otc", active: true }],
        }),
    });

    const rows = await client().listOtcTickers({ maxPages: 1 });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.ticker).toBe("ABCD");
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(fetchMock.mock.calls[0]![0]).toContain("market=otc");
    expect(fetchMock.mock.calls[0]![0]).toContain("active=true");
  });

  it("paginates OTC tickers via next_url", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            results: [{ ticker: "AAA", name: "A", market: "otc", active: true }],
            next_url: "https://api.massive.com/v3/reference/tickers?cursor=page2",
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            results: [{ ticker: "BBB", name: "B", market: "otc", active: true }],
          }),
      });

    const rows = await client().listOtcTickers({ maxPages: 5 });
    expect(rows.map((r) => r.ticker)).toEqual(["AAA", "BBB"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("filters grouped daily to OTC when building recent bars", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          results: [
            { T: "AAPL", c: 100, v: 1_000_000, t: 1, otc: undefined },
            { T: "OTCX", c: 0.5, v: 2_000_000, t: 1, otc: true },
          ],
        }),
    });

    const map = await client().getRecentOtcDailyBars(1, {
      asOf: new Date("2026-10-05T12:00:00Z"),
      maxCalendarLookback: 1,
    });
    expect([...map.keys()]).toEqual(["OTCX"]);
    expect(map.get("OTCX")?.[0]?.close).toBe(0.5);
    expect(fetchMock.mock.calls[0]![0]).toContain("include_otc=true");
    expect(fetchMock.mock.calls[0]![0]).toContain("/v2/aggs/grouped/locale/us/market/stocks/2026-10-04");
  });

  it("throttles to Basic 5 req/min spacing", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ results: [] }),
    });
    const c = client(MASSIVE_BASIC_MIN_INTERVAL_MS);
    await c.getGroupedDaily("2026-10-01", { includeOtc: true });
    nowMs += 1_000;
    await c.getGroupedDaily("2026-10-02", { includeOtc: true });
    expect(sleepCalls.length).toBeGreaterThan(0);
    expect(sleepCalls[0]).toBeGreaterThanOrEqual(MASSIVE_BASIC_MIN_INTERVAL_MS - 1_000);
  });

  it("maps snapshot gap % and flags missing symbols without fabricating prices", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          tickers: [
            {
              ticker: "OTCX",
              lastTrade: { p: 1.1, t: 1_700_000_000_000_000_000 },
              prevDay: { c: 1.0 },
              day: { c: 1.1, v: 50_000 },
            },
          ],
        }),
    });

    const snaps = await client().getSnapshots(["OTCX", "MISSING"]);
    expect(snaps).toHaveLength(2);
    expect(snaps[0]?.symbol).toBe("OTCX");
    expect(snaps[0]?.latest_price).toBe(1.1);
    expect(snaps[0]?.latest_time).toBe("2023-11-14T22:13:20.000Z");
    expect(snaps[0]?.gap_percent).toBeCloseTo(10, 5);
    expect(snaps[0]?.data_basis).toBe("live");
    expect(snaps[1]?.symbol).toBe("MISSING");
    expect(snaps[1]?.latest_price).toBeNull();
    expect(snaps[1]?.gap_percent).toBeNull();
    expect(fetchMock.mock.calls[0]![0]).toContain("include_otc=true");
  });

  function jsonResponse(status: number, body: unknown) {
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    };
  }

  const notAuthorized = () =>
    jsonResponse(403, { status: "NOT_AUTHORIZED", message: "You are not entitled to this data." });

  // Monday 2026-10-05 premarket (09:00Z ≈ 3 AM MT). Previous sessions: Fri 10-02, Thu 10-01.
  const MONDAY = new Date("2026-10-05T09:00:00Z");
  const FRI_T = Date.parse("2026-10-02T20:00:00Z");
  const THU_T = Date.parse("2026-10-01T20:00:00Z");

  it("falls back to delayed EOD gaps from grouped daily when OTC snapshots 403 (Basic)", async () => {
    fetchMock
      .mockResolvedValueOnce(notAuthorized())
      .mockResolvedValueOnce(
        jsonResponse(200, {
          results: [
            { T: "NSRGY", o: 100, h: 111, l: 99, c: 110, v: 250_000, t: FRI_T, otc: true },
            { T: "RHHBY", o: 40, h: 41, l: 39, c: 40.5, v: 90_000, t: FRI_T, otc: true },
            { T: "AAPL", c: 200, v: 1, t: FRI_T },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          results: [
            { T: "NSRGY", o: 99, h: 101, l: 98, c: 100, v: 200_000, t: THU_T, otc: true },
            // RHHBY has no Thursday bar → no usable prior close → must be skipped, not invented
          ],
        }),
      );

    const snaps = await client().getSnapshots(["NSRGY", "RHHBY"], { asOf: MONDAY });

    expect(snaps).toHaveLength(2);
    const nsrgy = snaps.find((s) => s.symbol === "NSRGY")!;
    expect(nsrgy.latest_price).toBe(110);
    expect(nsrgy.prev_close).toBe(100);
    expect(nsrgy.gap_percent).toBeCloseTo(10, 6);
    expect(nsrgy.data_basis).toBe("delayed_eod");
    expect(nsrgy.as_of_session).toBe("2026-10-02");
    expect(nsrgy.prior_session).toBe("2026-10-01");
    expect(nsrgy.premarket_volume).toBeNull(); // EOD volume is never relabeled as premarket
    expect(nsrgy.session_volume).toBe(250_000);
    expect(nsrgy.latest_time).toBe("2026-10-02T20:00:00.000Z");

    const rhhby = snaps.find((s) => s.symbol === "RHHBY")!;
    expect(rhhby.latest_price).toBeNull();
    expect(rhhby.prev_close).toBeNull();
    expect(rhhby.gap_percent).toBeNull();
    expect(rhhby.data_basis).toBeUndefined();

    // 1 snapshot + 2 grouped-daily calls; weekend (Sat/Sun) skipped without spending requests
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]![0]).toContain("/v2/snapshot/");
    expect(fetchMock.mock.calls[1]![0]).toContain("/v2/aggs/grouped/locale/us/market/stocks/2026-10-02");
    expect(fetchMock.mock.calls[1]![0]).toContain("include_otc=true");
    expect(fetchMock.mock.calls[2]![0]).toContain("/v2/aggs/grouped/locale/us/market/stocks/2026-10-01");
  });

  it("skips holidays (empty grouped day) when computing the EOD gap", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { results: [{ T: "OTCX", c: 2, v: 10, t: FRI_T }] }))
      .mockResolvedValueOnce(jsonResponse(200, { resultsCount: 0, results: [] })) // Thu holiday
      .mockResolvedValueOnce(jsonResponse(200, { results: [{ T: "OTCX", c: 1.6, v: 10, t: 1 }] })); // Wed

    const gaps = await client().getDelayedEodGaps(["OTCX"], { asOf: MONDAY });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.gap_percent).toBeCloseTo(25, 6);
    expect(gaps[0]!.as_of_session).toBe("2026-10-02");
    expect(gaps[0]!.prior_session).toBe("2026-09-30");
  });

  it("skips tickers with zero / non-finite closes instead of fabricating a gap", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          results: [
            { T: "ZERO", c: 1, v: 10, t: FRI_T },
            { T: "GOOD", c: 3, v: 10, t: FRI_T },
          ],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          results: [
            { T: "ZERO", c: 0, v: 10, t: THU_T },
            { T: "GOOD", c: 2, v: 10, t: THU_T },
          ],
        }),
      );
    const gaps = await client().getDelayedEodGaps(["ZERO", "GOOD", "NONE"], { asOf: MONDAY });
    expect(gaps.map((g) => g.symbol)).toEqual(["GOOD"]);
    expect(gaps[0]!.gap_percent).toBeCloseTo(50, 6);
  });

  it("soft-fails when both snapshots and grouped daily are not entitled (no throw, no prices)", async () => {
    fetchMock.mockResolvedValue(notAuthorized());
    const snaps = await client().getSnapshots(["NSRGY", "RHHBY"], {
      asOf: MONDAY,
      maxCalendarLookback: 4,
    });
    expect(snaps).toHaveLength(2);
    expect(snaps.every((s) => s.latest_price === null && s.gap_percent === null)).toBe(true);
  });

  it("soft-fails when the EOD fallback hits a rate limit or network error", async () => {
    fetchMock
      .mockResolvedValueOnce(notAuthorized())
      .mockResolvedValueOnce(jsonResponse(429, "slow down"));
    const rateLimited = await client().getSnapshots(["NSRGY"], { asOf: MONDAY });
    expect(rateLimited).toEqual([
      expect.objectContaining({ symbol: "NSRGY", latest_price: null, gap_percent: null }),
    ]);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(notAuthorized())
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    const networkErr = await client().getSnapshots(["NSRGY"], { asOf: MONDAY });
    expect(networkErr[0]!.latest_price).toBeNull();
  });

  it("does not run the EOD fallback when eodFallback is false", async () => {
    fetchMock.mockResolvedValueOnce(notAuthorized());
    const snaps = await client().getSnapshots(["NSRGY", "RHHBY"], { eodFallback: false });
    expect(snaps).toHaveLength(2);
    expect(snaps.every((s) => s.latest_price === null && s.gap_percent === null)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("soft-fails non-403 snapshot errors without running the fallback", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, "boom"));
    const snaps = await client().getSnapshots(["OTCX"]);
    expect(snaps).toEqual([expect.objectContaining({ symbol: "OTCX", latest_price: null })]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("classifies 403 as MASSIVE_NOT_AUTHORIZED", async () => {
    fetchMock.mockResolvedValueOnce(notAuthorized());
    const err = await client().getGroupedDaily("2026-10-01").catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "MASSIVE_NOT_AUTHORIZED" });
    expect(isMassiveEntitlementError(err)).toBe(true);
    expect(isMassiveEntitlementError(new Error("Massive API error (500): boom"))).toBe(false);
  });

  it("refuses to call Massive without a key (fail closed)", async () => {
    const keyless = new MassiveStocksClient({ apiKey: "", minIntervalMs: 0 });
    await expect(keyless.getSnapshots(["OTCX"])).rejects.toMatchObject({ code: "PROVIDER_NOT_CONFIGURED" });
    await expect(keyless.getDelayedEodGaps(["OTCX"])).rejects.toMatchObject({ code: "PROVIDER_NOT_CONFIGURED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps snapshot prices when only the timestamp is unusable", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          tickers: [
            {
              ticker: "OTCX",
              lastTrade: { p: 2.5, t: 1e30 },
              prevDay: { c: 2.0 },
              day: { c: 2.5, v: 10_000 },
            },
          ],
        }),
    });

    const snaps = await client().getSnapshots(["OTCX"]);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]?.latest_price).toBe(2.5);
    expect(snaps[0]?.gap_percent).toBeCloseTo(25, 5);
    expect(snaps[0]?.latest_time).toBeNull();
  });

  it("surfaces 429 as MASSIVE_RATE_LIMITED", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => "slow down",
    });
    await expect(client().getGroupedDaily("2026-10-01")).rejects.toMatchObject({
      code: "MASSIVE_RATE_LIMITED",
    });
  });
});
