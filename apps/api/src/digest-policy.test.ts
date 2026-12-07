import { describe, expect, it } from "vitest";
import { chooseDigestDelivery, freshCachedDigest } from "./digest-policy.js";

const friday = { session_date_et: "2026-11-27" };
const monday = { session_date_et: "2026-11-30" };

describe("freshCachedDigest", () => {
  it("returns the cache only when the session matches", () => {
    expect(freshCachedDigest(monday, "2026-11-30")).toBe(monday);
    expect(freshCachedDigest(friday, "2026-11-30")).toBeNull();
    expect(freshCachedDigest(null, "2026-11-30")).toBeNull();
  });
});

describe("chooseDigestDelivery", () => {
  it("serves a live build as a miss and records a cache write failure", () => {
    const choice = chooseDigestDelivery({
      built: monday,
      cached: friday,
      sessionDateEt: "2026-11-30",
      readFailed: false,
      writeError: "redis down",
      buildError: null,
    });
    expect(choice).toEqual({
      kind: "serve",
      body: monday,
      delivery: { cache_status: "miss", stale: false, cache_error: "redis down" },
    });
  });

  it("bypasses the cache when the read failed", () => {
    const choice = chooseDigestDelivery({
      built: monday,
      cached: null,
      sessionDateEt: "2026-11-30",
      readFailed: true,
      writeError: "read failed",
      buildError: null,
    });
    expect(choice.kind === "serve" && choice.delivery.cache_status).toBe("bypass");
  });

  it("falls back to a stale cache when the live build throws", () => {
    const choice = chooseDigestDelivery({
      built: null,
      cached: friday,
      sessionDateEt: "2026-11-30",
      readFailed: false,
      writeError: null,
      buildError: "database unavailable",
    });
    expect(choice).toEqual({
      kind: "serve",
      body: friday,
      delivery: { cache_status: "hit", stale: true, cache_error: "database unavailable" },
    });
  });

  it("fails when nothing can be served", () => {
    const choice = chooseDigestDelivery({
      built: null,
      cached: null,
      sessionDateEt: "2026-11-30",
      readFailed: true,
      writeError: "read failed",
      buildError: null,
    });
    expect(choice).toEqual({ kind: "fail", message: "Morning digest could not be built" });
  });
});
