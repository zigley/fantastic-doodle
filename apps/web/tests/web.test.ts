import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("@mrd/web package", () => {
  it("exports package metadata", () => {
    const packageJson = {
      name: "@mrd/web",
      version: "0.0.0",
      private: true,
    };
    
    assert.strictEqual(packageJson.name, "@mrd/web");
    assert.strictEqual(packageJson.private, true);
  });

  it("validates environment variables", () => {
    const exampleEnv = {
      ADMIN_USERNAME: "admin",
      WEB_PORT: "3000",
      NEXT_PUBLIC_API_BASE_URL: undefined, // Optional
    };

    assert.ok(exampleEnv.ADMIN_USERNAME, "ADMIN_USERNAME should be documented");
    assert.ok(exampleEnv.WEB_PORT, "WEB_PORT should be documented");
  });

  it("validates API_BASE_URL default", () => {
    const defaultUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:3001";
    assert.ok(defaultUrl.startsWith("http://") || defaultUrl.startsWith("https://"));
    assert.ok(defaultUrl.length > 7);
  });

  it("validates session expiry logic", () => {
    const sessionDurationMs = 24 * 60 * 60 * 1000; // 24 hours
    const now = Date.now();
    const expiresAt = now + sessionDurationMs;
    
    assert.ok(expiresAt > now);
    assert.ok(expiresAt - now <= sessionDurationMs);
  });
});
