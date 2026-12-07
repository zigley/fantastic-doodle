import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getAppConfig, loadProjectEnv } from "@mrd/shared";
import postgres from "postgres";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

function splitSqlStatements(sqlText: string): string[] {
  return sqlText
    .split(/;\s*(?:\r?\n|$)/)
    .map((part) => part.trim())
    .filter((part) => {
      if (part.length === 0) {
        return false;
      }
      const withoutComments = part
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("--"));
      return withoutComments.length > 0;
    });
}

export async function migrate(databaseUrl?: string): Promise<string[]> {
  loadProjectEnv();
  const url = databaseUrl ?? getAppConfig().databaseUrl;
  const sql = postgres(url, { max: 1, connect_timeout: 8 });
  const applied: string[] = [];
  try {
    await sql.unsafe(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename text PRIMARY KEY,
        applied_at_utc timestamptz NOT NULL DEFAULT now()
      )
    `);
    const files = (await readdir(migrationsDir))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const existing = await sql<{ filename: string }[]>`
      SELECT filename FROM schema_migrations
    `;
    const done = new Set(existing.map((row) => row.filename));
    for (const filename of files) {
      if (done.has(filename)) {
        continue;
      }
      const body = await readFile(join(migrationsDir, filename), "utf8");
      for (const statement of splitSqlStatements(body)) {
        await sql.unsafe(statement);
      }
      await sql`
        INSERT INTO schema_migrations (filename) VALUES (${filename})
      `;
      applied.push(filename);
    }
    return applied;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function main(): Promise<void> {
  const applied = await migrate();
  if (applied.length === 0) {
    console.log("No pending migrations.");
    return;
  }
  console.log(`Applied migrations: ${applied.join(", ")}`);
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) {
    return false;
  }
  return import.meta.url === pathToFileURL(entry).href;
}

if (isExecutedDirectly()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
