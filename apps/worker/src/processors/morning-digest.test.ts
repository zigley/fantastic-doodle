import { beforeEach, describe, expect, it, vi } from "vitest";
import { MORNING_DIGEST_CACHE_KEY, MORNING_DIGEST_CACHE_TTL_SECONDS } from "@mrd/scoring";
import { buildMorningDigest } from "../digest/build.js";
import { createRedisConnection } from "../redis/connection.js";
import { processMorningDigest } from "./morning-digest.js";

vi.mock("../digest/build.js", () => ({
  buildMorningDigest: vi.fn(),
}));

vi.mock("../redis/connection.js", () => ({
  createRedisConnection: vi.fn(),
  closeRedisConnection: vi.fn(),
}));

const body = {
  built_at_utc: "2026-11-30T15:00:00.000Z",
  as_of_utc: "2026-11-30T15:00:00.000Z",
  session_date_et: "2026-11-30",
  prior_session_date_et: "2026-11-27",
  delivery: "dashboard_only" as const,
  setup_rolling_days: 30,
  mover_threshold_pct: 1,
  longs: [],
  shorts: [],
  movers: [],
  setup_performance: [],
  starred_catalysts: null,
};

describe("processMorningDigest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(buildMorningDigest).mockResolvedValue(body);
  });

  it("writes the dashboard cache through an injected writer and does not open Redis", async () => {
    const writer = vi.fn(async () => undefined);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await processMorningDigest(
      { data: { jobId: "morning-digest-scheduled", enqueuedAt: 1 } },
      writer,
    );
    expect(writer).toHaveBeenCalledWith(body);
    expect(createRedisConnection).not.toHaveBeenCalled();
    expect(result).toEqual({
      delivery: "dashboard_only",
      emailed: false,
      session_date_et: "2026-11-30",
      long_count: 0,
      short_count: 0,
    });
    expect(JSON.stringify(result).includes("smtp")).toBe(false);
    log.mockRestore();
  });

  it("uses Redis when BullMQ passes a lock token instead of a writer", async () => {
    const set = vi.fn(async (..._args: unknown[]) => "OK");
    vi.mocked(createRedisConnection).mockResolvedValue({ set } as never);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await processMorningDigest(
      { data: { jobId: "morning-digest-scheduled", enqueuedAt: 1 } },
      "lock-token",
    );
    expect(set).toHaveBeenCalledWith(
      MORNING_DIGEST_CACHE_KEY,
      JSON.stringify(body),
      "EX",
      MORNING_DIGEST_CACHE_TTL_SECONDS,
    );
    const payload = String(set.mock.calls[0]?.[1]);
    expect(payload.includes("smtp")).toBe(false);
    expect(payload.includes("dashboard_only")).toBe(true);
    log.mockRestore();
  });
});
