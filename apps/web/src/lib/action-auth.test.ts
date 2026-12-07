import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  UNAUTHENTICATED_MUTATION_MESSAGE,
  denyIfUnauthenticated,
} from "./action-auth.js";

const here = dirname(fileURLToPath(import.meta.url));

describe("mutating server action modules", () => {
  it("gate dashboard mutations on denyIfUnauthenticated(getSession())", () => {
    const files = [
      join(here, "../app/dashboard/runs/actions.ts"),
      join(here, "../app/dashboard/actions/actions.ts"),
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("denyIfUnauthenticated");
      expect(source, file).toContain("getSession");
    }
  });
});


describe("denyIfUnauthenticated", () => {
  it("blocks mutations when there is no session", () => {
    expect(denyIfUnauthenticated(null)).toEqual({
      success: false,
      message: UNAUTHENTICATED_MUTATION_MESSAGE,
    });
  });

  it("allows mutations when a session is present", () => {
    expect(
      denyIfUnauthenticated({
        username: "admin",
        expiresAt: Date.now() + 60_000,
      }),
    ).toBeNull();
  });
});
