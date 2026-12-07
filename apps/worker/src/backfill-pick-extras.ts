/**
 * One-off and repeatable: fill benchmark-relative returns for graded picks.
 *
 *   pnpm --filter @mrd/api exec tsx ../worker/src/backfill-pick-extras.ts [--ingest-since YYYY-MM-DD] [--limit N]
 *
 * --ingest-since first loads daily bars for the sector ETFs and SPY from the desk's Alpaca
 * provider (idempotent upsert). Then every graded row without complete extras is updated.
 * Only the benchmark columns are written. Pick grading itself is untouched.
 * The nightly grade-picks job does the same work (up to 1,000 rows a run), so this is only
 * needed to backfill history in one pass.
 */

import { BENCHMARK_SYMBOLS } from "@mrd/scoring";
import { loadProjectEnv } from "@mrd/shared";
import { ingestMarketData } from "./ingest/market-data.js";
import { backfillPickExtras } from "./processors/pick-extras.js";

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

async function main(): Promise<void> {
  loadProjectEnv();
  const args = process.argv.slice(2);
  const since = argValue(args, "--ingest-since");
  const limit = Number.parseInt(argValue(args, "--limit") ?? "20000", 10);

  if (since !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) {
      throw new Error("--ingest-since must be YYYY-MM-DD");
    }
    const endDate = new Date().toISOString().slice(0, 10);
    const result = await ingestMarketData({
      jobId: `benchmark-backfill-${Date.now()}`,
      enqueuedAt: Date.now(),
      tickers: [...BENCHMARK_SYMBOLS],
      startDate: since,
      endDate,
      dataTypes: ["bars"],
    });
    console.log(
      `[backfill-pick-extras] Ingested benchmark bars ${since}..${endDate}: provider=${result.provider} bars=${result.barsPersisted}`,
    );
  }

  const outcome = await backfillPickExtras({ limit, log: (message) => console.warn(`[backfill-pick-extras] ${message}`) });
  console.log(`[backfill-pick-extras] ${JSON.stringify(outcome)}`);
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
