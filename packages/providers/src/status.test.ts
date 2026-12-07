import { afterEach, describe, expect, it } from "vitest";
import { getProviderStatus } from "./status.js";

const secretKeys = [
  "GROK_API_KEY",
  "GEMINI_API_KEY",
  "HERMES_API_KEY",
  "ALPACA_API_KEY_ID",
  "ALPACA_API_SECRET_KEY",
] as const;

describe("provider status", () => {
  afterEach(() => {
    for (const key of secretKeys) {
      delete process.env[key];
    }
  });

  it("reports presence without echoing secret values", () => {
    process.env.GROK_API_KEY = "sk-secret-should-not-leak";
    process.env.ALPACA_API_SECRET_KEY = "alpaca-secret-should-not-leak";
    const status = getProviderStatus();
    const serialized = JSON.stringify(status);
    expect(status.llm.grok_api_key.present).toBe(true);
    expect(status.market_data.alpaca_api_secret_key.present).toBe(true);
    expect(serialized).not.toContain("sk-secret-should-not-leak");
    expect(serialized).not.toContain("alpaca-secret-should-not-leak");
  });
});
