import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("phase 2 provider layout", () => {
  it("keeps market-data, LLM, and SEC provider modules", () => {
    const paths = [
      "packages/providers/src/market-data/mock.ts",
      "packages/providers/src/market-data/alpaca.ts",
      "packages/providers/src/llm/structured.ts",
      "packages/providers/src/llm/providers.ts",
      "packages/providers/src/sec/edgar.ts",
      "apps/api/src/routes.ts",
    ];
    for (const relativePath of paths) {
      expect(existsSync(join(root, relativePath)), relativePath).toBe(true);
    }
  });
});
