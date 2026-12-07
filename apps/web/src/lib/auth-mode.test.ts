import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isDashboardAuthDisabled } from "./auth-mode.js";

const TRUE_VALUES = new Set(["true", "1", "yes", "on"]);
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

function assignedEnvFromExample(relativePath: string): Record<string, string> {
  const text = readFileSync(join(repoRoot, relativePath), "utf8");
  const env: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

describe("isDashboardAuthDisabled", () => {
  it("honours explicit true values", () => {
    for (const v of ["true", "TRUE", "1", "yes", "on"]) {
      expect(
        isDashboardAuthDisabled({ DASHBOARD_AUTH_DISABLED: v, NODE_ENV: "production" }),
      ).toBe(true);
    }
  });

  it("honours explicit false values", () => {
    for (const v of ["false", "0", "no", "off"]) {
      expect(
        isDashboardAuthDisabled({ DASHBOARD_AUTH_DISABLED: v, NODE_ENV: "development" }),
      ).toBe(false);
    }
  });

  it("defaults to disabled for local/dev and enabled for production", () => {
    expect(isDashboardAuthDisabled({ NODE_ENV: "development" })).toBe(true);
    expect(isDashboardAuthDisabled({})).toBe(true);
    expect(isDashboardAuthDisabled({ NODE_ENV: "production" })).toBe(false);
  });

  it("does not let .env.example force auth off in production", () => {
    for (const relativePath of [".env.example", "apps/web/.env.example"]) {
      const fromExample = assignedEnvFromExample(relativePath);
      const raw = fromExample.DASHBOARD_AUTH_DISABLED?.trim().toLowerCase();
      expect(raw && TRUE_VALUES.has(raw), relativePath).toBeFalsy();
      expect(
        isDashboardAuthDisabled({ ...fromExample, NODE_ENV: "production" }),
        relativePath,
      ).toBe(false);
    }
  });
});
