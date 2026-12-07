import { describe, it, expect, vi, beforeEach } from "vitest";

const alpacaGetSnapshots = vi.fn();
const massiveGetSnapshots = vi.fn();
const createMassiveStocksClient = vi.fn(() => ({ getSnapshots: massiveGetSnapshots }));

vi.mock("./factory.js", () => ({
  createMarketDataProvider: vi.fn(() => ({ getSnapshots: alpacaGetSnapshots })),
}));

vi.mock("./massive.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./massive.js")>();
  return {
    ...actual,
    createMassiveStocksClient: (...args: unknown[]) => createMassiveStocksClient(...(args as [])),
  };
});

import { fetchScoutSnapshots } from "./scout-snapshots.js";
import { createMarketDataProvider } from "./factory.js";

const alpacaRow = {
  symbol: "AAPL",
  latest_price: 155,
  latest_time: "2026-10-05T09:00:00Z",
  prev_close: 151,
  gap_percent: 2.65,
  premarket_volume: 5_000_000,
};

describe("fetchScoutSnapshots", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    alpacaGetSnapshots.mockResolvedValue([alpacaRow]);
    massiveGetSnapshots.mockResolvedValue([]);
  });

  it("IT path is unchanged: Alpaca provider, no Massive client even when OTC env is set", async () => {
    const env = { ENABLE_OTC_UNIVERSE: "true", MASSIVE_API_KEY: "k" } as NodeJS.ProcessEnv;
    const rows = await fetchScoutSnapshots("Information Technology", ["AAPL"], env);
    expect(rows).toEqual([alpacaRow]);
    expect(createMarketDataProvider).toHaveBeenCalledTimes(1);
    expect(alpacaGetSnapshots).toHaveBeenCalledWith(["AAPL"]);
    expect(createMassiveStocksClient).not.toHaveBeenCalled();
  });

  it("Small Cap stays on Alpaca", async () => {
    await fetchScoutSnapshots("Small Cap", ["ABCD"], { MASSIVE_API_KEY: "k" } as NodeJS.ProcessEnv);
    expect(alpacaGetSnapshots).toHaveBeenCalledWith(["ABCD"]);
    expect(createMassiveStocksClient).not.toHaveBeenCalled();
  });

  it("OTC fails closed when ENABLE_OTC_UNIVERSE is not true (even with a key)", async () => {
    for (const flag of [undefined, "false", "1"]) {
      const env = { MASSIVE_API_KEY: "k" } as NodeJS.ProcessEnv;
      if (flag !== undefined) env.ENABLE_OTC_UNIVERSE = flag;
      expect(await fetchScoutSnapshots("OTC", ["NSRGY"], env)).toEqual([]);
    }
    expect(createMassiveStocksClient).not.toHaveBeenCalled();
    expect(alpacaGetSnapshots).not.toHaveBeenCalled();
  });

  it("OTC fails closed without MASSIVE_API_KEY / POLYGON_API_KEY", async () => {
    const rows = await fetchScoutSnapshots("OTC", ["NSRGY"], { ENABLE_OTC_UNIVERSE: "true" } as NodeJS.ProcessEnv);
    expect(rows).toEqual([]);
    expect(createMassiveStocksClient).not.toHaveBeenCalled();
    expect(alpacaGetSnapshots).not.toHaveBeenCalled();
  });

  it("OTC with flag + key goes to Massive (never Alpaca) and passes through delayed EOD rows", async () => {
    const delayed = {
      symbol: "NSRGY",
      latest_price: 110,
      latest_time: "2026-10-02T20:00:00.000Z",
      prev_close: 100,
      gap_percent: 10,
      premarket_volume: null,
      data_basis: "delayed_eod" as const,
      as_of_session: "2026-10-02",
      prior_session: "2026-10-01",
      session_volume: 250_000,
    };
    massiveGetSnapshots.mockResolvedValue([delayed]);
    const env = { ENABLE_OTC_UNIVERSE: "true", POLYGON_API_KEY: "legacy" } as NodeJS.ProcessEnv;
    const rows = await fetchScoutSnapshots("OTC", ["NSRGY"], env);
    expect(rows).toEqual([delayed]);
    expect(createMassiveStocksClient).toHaveBeenCalledWith(env);
    expect(massiveGetSnapshots).toHaveBeenCalledWith(["NSRGY"]);
    expect(alpacaGetSnapshots).not.toHaveBeenCalled();
  });

  it("returns [] for an empty ticker list without touching any provider", async () => {
    expect(await fetchScoutSnapshots("OTC", [], { ENABLE_OTC_UNIVERSE: "true", MASSIVE_API_KEY: "k" } as NodeJS.ProcessEnv)).toEqual([]);
    expect(createMassiveStocksClient).not.toHaveBeenCalled();
    expect(createMarketDataProvider).not.toHaveBeenCalled();
  });
});