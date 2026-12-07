import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { getAppConfig } from "@mrd/shared";
import { schema } from "./schema.js";

let sql: ReturnType<typeof postgres> | undefined;
let db: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function getSql(databaseUrl?: string): ReturnType<typeof postgres> {
  if (!sql) {
    const url = databaseUrl ?? getAppConfig().databaseUrl;
    sql = postgres(url, { max: 8, idle_timeout: 20, connect_timeout: 8 });
  }
  return sql;
}

export function getDb(databaseUrl?: string) {
  if (!db) {
    db = drizzle(getSql(databaseUrl), { schema });
  }
  return db;
}

export async function closeDb(): Promise<void> {
  if (sql) {
    await sql.end({ timeout: 5 });
    sql = undefined;
    db = undefined;
  }
}
