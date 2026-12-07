import { describe, expect, it } from "vitest";
import { morningDigestBodySchema, morningDigestResponseSchema } from "./api.js";

const body = {
  built_at_utc: "2026-11-30T15:00:00.000Z",
  as_of_utc: "2026-11-30T15:00:00.000Z",
  session_date_et: "2026-11-30",
  prior_session_date_et: "2026-11-27",
  delivery: "dashboard_only",
  setup_rolling_days: 30,
  mover_threshold_pct: 1,
  longs: [],
  shorts: [],
  movers: [],
  setup_performance: [],
  starred_catalysts: null,
};

describe("morning digest schema", () => {
  it("accepts a dashboard-only body and response", () => {
    expect(morningDigestBodySchema.parse(body).delivery).toBe("dashboard_only");
    expect(
      morningDigestResponseSchema.parse({
        ...body,
        cache_status: "miss",
        stale: false,
        cache_error: null,
      }).cache_status,
    ).toBe("miss");
  });

  it("rejects an outbound field on the body", () => {
    const parsed = morningDigestBodySchema.safeParse({ ...body, email: "desk@example.com" });
    expect(parsed.success).toBe(false);
  });
});
