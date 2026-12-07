import { describe, expect, it } from "vitest";
import { applyEnvFile, envBool, findRepoRoot } from "./env.js";
import { writeFileSync, mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { tmpdir } from "node:os";

describe("env helpers", () => {
  it("finds the repo root from nested packages", () => {
    const root = findRepoRoot();
    // Assert root is a non-empty absolute path
    expect(root).toBeTruthy();
    expect(isAbsolute(root)).toBe(true);
    // Assert expected monorepo markers exist
    expect(existsSync(join(root, "pnpm-workspace.yaml"))).toBe(true);
    const pkgPath = join(root, "package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    expect(pkg.name).toBe("market-research-desk");
  });

  it("fills missing keys from a file and does not override existing env", () => {
    const dir = mkdtempSync(join(tmpdir(), "mrd-env-"));
    const file = join(dir, ".env");
    writeFileSync(file, "MRD_TEST_NEW=from-file\nMRD_TEST_EXISTING=from-file\n");
    process.env.MRD_TEST_EXISTING = "from-process";
    delete process.env.MRD_TEST_NEW;
    applyEnvFile(file);
    expect(process.env.MRD_TEST_EXISTING).toBe("from-process");
    expect(process.env.MRD_TEST_NEW).toBe("from-file");
    delete process.env.MRD_TEST_EXISTING;
    delete process.env.MRD_TEST_NEW;
    rmSync(dir, { recursive: true, force: true });
  });

  it("parses boolean env values", () => {
    process.env.MRD_TEST_BOOL = "true";
    expect(envBool("MRD_TEST_BOOL", false)).toBe(true);
    process.env.MRD_TEST_BOOL = "no";
    expect(envBool("MRD_TEST_BOOL", true)).toBe(false);
    delete process.env.MRD_TEST_BOOL;
    expect(envBool("MRD_TEST_BOOL", true)).toBe(true);
  });
});
