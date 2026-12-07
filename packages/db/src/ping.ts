import { getSql } from "./client.js";

export type PostgresPing = {
  ok: boolean;
  extensions: string[];
  hypertables: string[];
  appliedMigrations: string[];
  error: string | null;
};

export async function pingPostgres(databaseUrl?: string): Promise<PostgresPing> {
  try {
    const sql = getSql(databaseUrl);
    const extensions = await sql<{ extname: string }[]>`
      SELECT extname
      FROM pg_extension
      WHERE extname IN ('timescaledb', 'vector')
      ORDER BY extname
    `;
    const hypertables = await sql<{ hypertable_name: string }[]>`
      SELECT hypertable_name
      FROM timescaledb_information.hypertables
      WHERE hypertable_name = 'market_bars'
    `;
    const applied = await sql<{ filename: string }[]>`
      SELECT filename
      FROM schema_migrations
      ORDER BY filename
    `.catch(() => [] as { filename: string }[]);
    return {
      ok: true,
      extensions: extensions.map((row) => row.extname),
      hypertables: hypertables.map((row) => row.hypertable_name),
      appliedMigrations: applied.map((row) => row.filename),
      error: null,
    };
  } catch (error) {
    return {
      ok: false,
      extensions: [],
      hypertables: [],
      appliedMigrations: [],
      error: error instanceof Error ? error.message : "Unknown postgres error",
    };
  }
}
