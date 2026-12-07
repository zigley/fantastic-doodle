import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EXAMPLE_ADMIN_PASSWORD,
  resolveAdminLogin,
} from "./admin-credentials.js";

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

describe("resolveAdminLogin", () => {
  it("returns null when ADMIN_PASSWORD is missing or empty", () => {
    expect(resolveAdminLogin({})).toBeNull();
    expect(resolveAdminLogin({ ADMIN_PASSWORD: "" })).toBeNull();
  });

  it("rejects the published example password in production", () => {
    expect(
      resolveAdminLogin({
        ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD,
        NODE_ENV: "production",
      }),
    ).toBeNull();
  });

  it("allows the example password outside production for local login", () => {
    expect(
      resolveAdminLogin({
        ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD,
        NODE_ENV: "development",
      }),
    ).toEqual({
      username: "admin",
      password: EXAMPLE_ADMIN_PASSWORD,
    });
  });

  it("accepts a non-example password in production", () => {
    expect(
      resolveAdminLogin({
        ADMIN_USERNAME: "zach",
        ADMIN_PASSWORD: "a-real-operator-password",
        NODE_ENV: "production",
      }),
    ).toEqual({
      username: "zach",
      password: "a-real-operator-password",
    });
  });
});

describe(".env.example admin secrets", () => {
  it("does not assign published example password or session secret (loadProjectEnv copies assigned keys)", () => {
    const rootExample = assignedEnvFromExample(".env.example");
    expect(rootExample.ADMIN_PASSWORD).toBeUndefined();
    expect(rootExample.SESSION_SECRET).toBeUndefined();
    const webExample = assignedEnvFromExample("apps/web/.env.example");
    expect(webExample.ADMIN_PASSWORD).toBeUndefined();
  });

  it("does not hardcode the example password as a login fallback", () => {
    const source = readFileSync(
      join(repoRoot, "apps/web/src/app/login/actions.ts"),
      "utf8",
    );
    expect(source).not.toContain(EXAMPLE_ADMIN_PASSWORD);
    expect(source).toContain("resolveAdminLogin");
  });
});
