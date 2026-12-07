import { describe, expect, it, vi } from "vitest";
import { MORNING_DIGEST_CACHE_KEY, MORNING_DIGEST_CACHE_TTL_SECONDS } from "@mrd/scoring";
import { getMorningDigest } from "./digest.js";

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

const now = new Date("2026-11-30T15:00:00.000Z");

describe("getMorningDigest", () => {
  it("returns a fresh cache hit without rebuilding", async () => {
    const build = vi.fn();
    const writeCache = vi.fn();
    const response = await getMorningDigest({
      now,
      readCache: async () => JSON.stringify(body),
      writeCache,
      build,
    });
    expect(response.cache_status).toBe("hit");
    expect(response.stale).toBe(false);
    expect(build).not.toHaveBeenCalled();
    expect(writeCache).not.toHaveBeenCalled();
  });

  it("rebuilds a stale session and writes the new body", async () => {
    const writeCache = vi.fn(async () => undefined);
    const response = await getMorningDigest({
      now,
      readCache: async () => JSON.stringify({ ...body, session_date_et: "2026-11-27" }),
      writeCache,
      build: async () => body,
    });
    expect(response.cache_status).toBe("miss");
    expect(response.session_date_et).toBe("2026-11-30");
    expect(writeCache).toHaveBeenCalledWith(
      MORNING_DIGEST_CACHE_KEY,
      JSON.stringify(body),
      MORNING_DIGEST_CACHE_TTL_SECONDS,
    );
  });

  it("treats corrupt cache JSON as a miss and still returns the live digest", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await getMorningDigest({
      now,
      readCache: async () => "{",
      writeCache: async () => undefined,
      build: async () => body,
    });
    expect(response.cache_status).toBe("miss");
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("serves the last cache when the live build fails", async () => {
    const stale = { ...body, session_date_et: "2026-11-27" };
    const response = await getMorningDigest({
      now,
      readCache: async () => JSON.stringify(stale),
      writeCache: async () => undefined,
      build: async () => {
        throw new Error("database unavailable");
      },
    });
    expect(response.cache_status).toBe("hit");
    expect(response.stale).toBe(true);
    expect(response.cache_error).toBe("database unavailable");
    expect(response.session_date_et).toBe("2026-11-27");
  });

  it("keeps the live digest when the cache write fails", async () => {
    const response = await getMorningDigest({
      now,
      readCache: async () => null,
      writeCache: async () => {
        throw new Error("redis down");
      },
      build: async () => body,
    });
    expect(response.cache_status).toBe("miss");
    expect(response.cache_error).toBe("redis down");
    expect(response.delivery).toBe("dashboard_only");
  });
});
