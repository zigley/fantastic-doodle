import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("phase 1 workspace additions", () => {
  it("keeps agent instruction files", () => {
    expect(existsSync(join(root, "AGENTS.md"))).toBe(true);
    expect(existsSync(join(root, ".cursor/rules/market-research-desk.mdc"))).toBe(true);
    expect(existsSync(join(root, "packages/prompts/src/orchestrator.ts"))).toBe(true);
    expect(existsSync(join(root, "packages/db/migrations/0001_phase1.sql"))).toBe(true);
  });
});
