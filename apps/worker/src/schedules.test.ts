import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Redis } from "ioredis";

const upsertJobScheduler = vi.fn(async () => undefined);
const removeJobScheduler = vi.fn(async () => false);
const close = vi.fn(async () => undefined);

vi.mock("bullmq", () => ({
  Queue: class {
    upsertJobScheduler = upsertJobScheduler;
    removeJobScheduler = removeJobScheduler;
    close = close;
  },
}));

describe("schedules sectors", () => {
  beforeEach(() => {
    upsertJobScheduler.mockClear();
    removeJobScheduler.mockClear();
    close.mockClear();
    delete process.env.ENABLE_HEALTHCARE_UNIVERSE;
    delete process.env.ENABLE_ENERGY_UNIVERSE;
    delete process.env.ENABLE_SMALL_CAP_UNIVERSE;
    delete process.env.ENABLE_OTC_UNIVERSE;
    delete process.env.UNIVERSE_SCAN_HEALTH_CARE_CRON;
    delete process.env.UNIVERSE_SCAN_ENERGY_CRON;
    delete process.env.UNIVERSE_SCAN_PREMARKET_HEALTH_CARE_CRON;
    delete process.env.UNIVERSE_SCAN_PREMARKET_ENERGY_CRON;
    vi.resetModules();
  });

  it("schedules after-close scans after the 15:00 market-data ingest", async () => {
    const { SCHEDULE_PATTERNS } = await import("./schedules.js");
    expect(SCHEDULE_PATTERNS.MARKET_DATA_INGEST).toBe("0 15 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_IT).toBe("5 15 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_HEALTH_CARE).toBe("30 6 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_HEALTH_CARE).toBe("14 15 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_ENERGY).toBe("35 6 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_ENERGY).toBe("17 15 * * 1-5");
    expect(SCHEDULE_PATTERNS.UNIVERSE_SCAN_CONSUMER_DISCRETIONARY).toBe("26 15 * * 1-5");
  });

  it("defaults Health Care and Energy flags on like Small Cap", async () => {
    const { getUniverseFlags } = await import("./schedules.js");
    const flags = getUniverseFlags();
    expect(flags.enableHealthCare).toBe(true);
    expect(flags.enableEnergy).toBe(true);
    expect(flags.enableSmallCap).toBe(true);
    expect(flags.enableOtc).toBe(false);
  });

  it("registers ONE scheduler per sector per window carrying long+short", async () => {
    const { registerSchedules } = await import("./schedules.js");
    const connection = {} as unknown as Redis;
    await registerSchedules(connection, {
      enableScheduledJobs: true,
      enableScheduledUniverseScan: true,
      enableScheduledMarketDataIngest: false,
      enableScheduledSecFilingsIngest: false,
      enableScheduledNewsIngest: false,
    });

    const calls = upsertJobScheduler.mock.calls.map((call) => {
      const args = call as unknown as [string, unknown, { data?: { sector?: string; directions?: string[]; universeRefreshOnly?: boolean }; opts?: { attempts?: number } }];
      return { id: args[0], data: args[2]?.data };
    });
    const ids = calls.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);

    const scans = calls.filter((c) => !c.data?.universeRefreshOnly);
    for (const sector of ["Information Technology", "Small Cap", "Health Care", "Energy", "Financials", "Industrials", "Consumer Discretionary"]) {
      const forSector = scans.filter((c) => c.data?.sector === sector);
      expect(forSector.length, sector).toBe(2); // premarket + after-close
      for (const c of forSector) expect(c.data?.directions).toEqual(["long", "short"]);
    }
    // Legacy per-direction schedulers are removed on boot
    expect(removeJobScheduler).toHaveBeenCalledWith("universe-scan-energy-short-repeatable");
    expect(removeJobScheduler).toHaveBeenCalledWith("universe-scan-premarket-long-repeatable");
  });

  it("sets attempts on scheduled jobs so Worker retries actually run", async () => {
    const { registerSchedules } = await import("./schedules.js");
    const { DEFAULT_JOB_OPTIONS } = await import("./queues/constants.js");
    const connection = {} as unknown as Redis;
    await registerSchedules(connection, {
      enableScheduledJobs: true,
      enableScheduledUniverseScan: true,
      enableScheduledMarketDataIngest: true,
      enableScheduledSecFilingsIngest: true,
      enableScheduledNewsIngest: true,
    });

    expect(upsertJobScheduler.mock.calls.length).toBeGreaterThan(0);
    for (const call of upsertJobScheduler.mock.calls) {
      const args = call as unknown as [string, unknown, { opts?: { attempts?: number } }];
      expect(args[2]?.opts?.attempts, String(args[0])).toBe(DEFAULT_JOB_OPTIONS.attempts);
    }
  });

  it("OTC is a single long-only scheduler per window when enabled", async () => {
    process.env.ENABLE_OTC_UNIVERSE = "true";
    const { getEnabledScanSectors } = await import("./schedules.js");
    const otc = getEnabledScanSectors().find((d) => d.sector === "OTC");
    expect(otc?.directions).toEqual(["long"]);
  });

  it("gates Health Care and Energy when flags are false", async () => {
    process.env.ENABLE_HEALTHCARE_UNIVERSE = "false";
    process.env.ENABLE_ENERGY_UNIVERSE = "false";
    const { registerSchedules } = await import("./schedules.js");
    const connection = {} as unknown as Redis;
    await registerSchedules(connection, {
      enableScheduledJobs: true,
      enableScheduledUniverseScan: true,
      enableScheduledMarketDataIngest: false,
      enableScheduledSecFilingsIngest: false,
      enableScheduledNewsIngest: false,
    });

    const sectors = upsertJobScheduler.mock.calls.map((call) => {
      const args = call as unknown as [string, unknown, { data?: { sector?: string } }];
      return args[2]?.data?.sector;
    });
    expect(sectors).not.toContain("Health Care");
    expect(sectors).not.toContain("Energy");
    expect(sectors).toContain("Information Technology");
  });

  it("registers repeat-catalyst sweeps only when scheduled jobs are enabled", async () => {
    const { registerSchedules, SCHEDULE_PATTERNS } = await import("./schedules.js");
    const connection = {} as never;
    const disabled = await registerSchedules(connection, {
      enableScheduledJobs: false,
      enableScheduledUniverseScan: false,
      enableScheduledMarketDataIngest: false,
      enableScheduledSecFilingsIngest: false,
      enableScheduledNewsIngest: false,
    });
    expect(upsertJobScheduler).not.toHaveBeenCalled();
    expect(disabled.queues).toEqual([]);

    upsertJobScheduler.mockClear();
    await registerSchedules(connection, {
      enableScheduledJobs: true,
      enableScheduledUniverseScan: false,
      enableScheduledMarketDataIngest: false,
      enableScheduledSecFilingsIngest: false,
      enableScheduledNewsIngest: false,
    });
    const ids = upsertJobScheduler.mock.calls.map((call) => (call as unknown as [string])[0]);
    expect(ids).toContain("repeat-catalyst-premarket-repeatable");
    expect(ids).toContain("repeat-catalyst-after-close-repeatable");
    expect(SCHEDULE_PATTERNS.REPEAT_CATALYST_PREMARKET).toBe("5 7 * * 1-5");
    expect(SCHEDULE_PATTERNS.REPEAT_CATALYST_AFTER_CLOSE).toBe("40 15 * * 1-5");
    const sweeps = upsertJobScheduler.mock.calls.filter((call) =>
      String((call as unknown as [string])[0]).startsWith("repeat-catalyst-"),
    );
    for (const call of sweeps) {
      const data = (call as unknown as [string, unknown, { data?: { lookbackDays?: number } }])[2].data;
      expect(data?.lookbackDays).toBe(90);
      expect(data).not.toHaveProperty("webhook");
    }
  });

  it("registers the morning digest at 8:00 America/Denver when scheduled jobs are on", async () => {
    const { registerSchedules, SCHEDULE_PATTERNS } = await import("./schedules.js");
    expect(SCHEDULE_PATTERNS.MORNING_DIGEST).toBe("0 8 * * 1-5");
    const connection = {} as never;
    await registerSchedules(connection, {
      enableScheduledJobs: true,
      enableScheduledUniverseScan: false,
      enableScheduledMarketDataIngest: false,
      enableScheduledSecFilingsIngest: false,
      enableScheduledNewsIngest: false,
    });
    const digest = upsertJobScheduler.mock.calls.find((call) => {
      const args = call as unknown as [string];
      return args[0] === "morning-digest-repeatable";
    });
    const args = digest as unknown as
      | [string, { pattern: string; tz: string }, { opts?: { attempts?: number }; data?: { jobId?: string } }]
      | undefined;
    expect(args?.[1]).toEqual({ pattern: "0 8 * * 1-5", tz: "America/Denver" });
    expect(args?.[2]?.opts?.attempts).toBe(3);
    expect(args?.[2]?.data?.jobId).toBe("morning-digest-scheduled");
  });

  it("does not register the morning digest when scheduled jobs are off", async () => {
    const { registerSchedules } = await import("./schedules.js");
    const connection = {} as never;
    await registerSchedules(connection, {
      enableScheduledJobs: false,
      enableScheduledUniverseScan: true,
      enableScheduledMarketDataIngest: true,
      enableScheduledSecFilingsIngest: true,
      enableScheduledNewsIngest: true,
    });
    expect(upsertJobScheduler).not.toHaveBeenCalled();
  });
});
