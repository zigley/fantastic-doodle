import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function read(relativePath: string): string {
  return readFileSync(join(root, relativePath), "utf8");
}

describe("phase 0 workspace layout", () => {
  it("keeps required documentation", () => {
    const docs = [
      "docs/architecture.md",
      "docs/agent-contracts.md",
      "docs/data-dictionary.md",
      "docs/runbook.md",
      "docs/decision-log.md",
    ];
    for (const doc of docs) {
      expect(existsSync(join(root, doc)), doc).toBe(true);
    }
  });

  it("defines pnpm workspaces for apps and packages only", () => {
    const workspace = read("pnpm-workspace.yaml");
    expect(workspace).toContain("apps/*");
    expect(workspace).toContain("packages/*");
    expect(workspace).not.toContain("services/*");
  });

  it("lists TypeScript workspace packages", () => {
    const names = [
      "apps/web",
      "apps/api",
      "apps/worker",
      "packages/shared",
      "packages/schemas",
      "packages/prompts",
      "packages/db",
      "packages/providers",
      "packages/scoring",
    ];
    for (const name of names) {
      const manifest = JSON.parse(read(`${name}/package.json`)) as {
        name: string;
      };
      expect(manifest.name.startsWith("@mrd/")).toBe(true);
      // apps/web is a Next.js app (Phase 7), check for Next.js structure
      if (name === "apps/web") {
        expect(existsSync(join(root, name, "src/app/layout.tsx")), name).toBe(true);
      } else {
        expect(existsSync(join(root, name, "src/index.ts")), name).toBe(true);
      }
    }
  });

  it("ships env placeholders without secrets", () => {
    const example = read(".env.example");
    expect(example).toContain("RESEARCH_ONLY=true");
    expect(example).toContain("PAPER_TRADING_ONLY=true");
    expect(example).toContain("KILL_SWITCH_ALERTS=true");
    expect(example).toContain("KILL_SWITCH_EXECUTION=true");
    expect(example).toContain("MARKET_DATA_PROVIDER=mock");
    expect(example).not.toMatch(/sk-[a-zA-Z0-9]{16,}/);
    const gitignore = readFileSync(join(root, ".gitignore"), "utf8");
    expect(gitignore.split(/\r?\n/)).toContain(".env");
    // Local `.env` is fine; it must stay gitignored and never be committed.
  });

  it("uses compose profiles and does not publish databases in the base file", () => {
    const compose = read("infra/docker-compose.yml");
    const overlay = read("infra/docker-compose.dev.yml");
    expect(compose).toContain('profiles: ["dev", "production"]');
    expect(compose).toContain("timescale/timescaledb:2.30.0-pg16");
    expect(compose).toContain("redis:7.4-alpine");
    expect(compose).not.toContain("5432:5432");
    expect(compose).not.toContain("6379:6379");
    expect(overlay).toContain("127.0.0.1");
    expect(overlay).toContain("POSTGRES_PORT:-5433");
    expect(overlay).toContain("REDIS_PORT:-6379");
  });

  it("enables TimescaleDB and pgvector on first boot", () => {
    const sql = read("infra/postgres/init/0001-extensions.sql");
    expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS timescaledb");
    expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS vector");
  });

  it("keeps nginx, backup, and Python service skeletons", () => {
    const paths = [
      "infra/nginx/nginx.conf",
      "infra/nginx/conf.d/research-desk.conf",
      "infra/scripts/backup-postgres.sh",
      "infra/scripts/wait-for-healthy.sh",
      "services/market-engine/pyproject.toml",
      "services/sec-ingestor/pyproject.toml",
      "services/market-engine/src/market_engine/__init__.py",
      "services/sec-ingestor/src/sec_ingestor/__init__.py",
      "services/market-engine/tests/conftest.py",
      "services/sec-ingestor/tests/conftest.py",
      ".nvmrc",
      ".python-version",
    ];
    for (const relativePath of paths) {
      expect(existsSync(join(root, relativePath)), relativePath).toBe(true);
    }
    expect(read(".nvmrc").trim()).toBe("22");
    expect(read(".python-version").trim()).toBe("3.12");
  });
});
