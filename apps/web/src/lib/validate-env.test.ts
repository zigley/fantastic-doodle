import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { validateStartupEnv } from "./validate-env";
import { EXAMPLE_SESSION_SECRET } from "./session-token";

describe("validateStartupEnv", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("passes when auth is disabled (development mode)", () => {
    process.env.NODE_ENV = "development";
    process.env.DASHBOARD_AUTH_DISABLED = undefined; // defaults to disabled in dev
    delete process.env.SESSION_SECRET;

    expect(() => validateStartupEnv()).not.toThrow();
  });

  it("passes when auth is explicitly disabled via DASHBOARD_AUTH_DISABLED=true", () => {
    process.env.NODE_ENV = "production";
    process.env.DASHBOARD_AUTH_DISABLED = "true";
    delete process.env.SESSION_SECRET;

    expect(() => validateStartupEnv()).not.toThrow();
  });

  it("throws when SESSION_SECRET is missing in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.DASHBOARD_AUTH_DISABLED;
    delete process.env.SESSION_SECRET;

    expect(() => validateStartupEnv()).toThrow(
      /FATAL: SESSION_SECRET must be set in \.env to at least 32 characters/
    );
  });

  it("throws when SESSION_SECRET is the example placeholder", () => {
    process.env.NODE_ENV = "production";
    delete process.env.DASHBOARD_AUTH_DISABLED;
    process.env.SESSION_SECRET = EXAMPLE_SESSION_SECRET;

    expect(() => validateStartupEnv()).toThrow(
      /FATAL: SESSION_SECRET is still set to the \.env\.example placeholder/
    );
  });

  it("throws when SESSION_SECRET is too short", () => {
    process.env.NODE_ENV = "production";
    delete process.env.DASHBOARD_AUTH_DISABLED;
    process.env.SESSION_SECRET = "short";

    expect(() => validateStartupEnv()).toThrow(
      /FATAL: SESSION_SECRET must be at least 32 characters \(current: 5\)/
    );
  });

  it("passes when SESSION_SECRET is valid and auth is enabled", () => {
    process.env.NODE_ENV = "production";
    delete process.env.DASHBOARD_AUTH_DISABLED;
    process.env.SESSION_SECRET = "a".repeat(32); // 32+ characters

    expect(() => validateStartupEnv()).not.toThrow();
  });

  it("passes when DASHBOARD_AUTH_DISABLED=false and SESSION_SECRET is valid", () => {
    process.env.NODE_ENV = "development";
    process.env.DASHBOARD_AUTH_DISABLED = "false";
    process.env.SESSION_SECRET = "b".repeat(40);

    expect(() => validateStartupEnv()).not.toThrow();
  });
});
