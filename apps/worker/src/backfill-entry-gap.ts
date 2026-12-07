/**
 * Small-gap forward test: fill the logged entry gap for graded picks that do not have it yet.
 *
 *   pnpm --filter @mrd/api exec tsx ../worker/src/backfill-entry-gap.ts [--limit N]
 *
 * Reads only stored Alpaca 1Day bars already in market_bars. It never calls a data vendor, never spends,
 * and only writes entry_gap_pct and small_gap. Rows whose prior-session bar is not stored stay NULL.
 * The nightly grade-picks job does the same work (up to 1,000 rows a run), so this is only needed to fill
 * the history in one pass.
 */

import { loadProjectEnv } from "@mrd/shared";
import { backfillEntryGap } from "./processors/entry-gap.js";

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

async function main(): Promise<void> {
  loadProjectEnv();
  const args = process.argv.slice(2);
  const limit = Number.parseInt(argValue(args, "--limit") ?? "20000", 10);
  const outcome = await backfillEntryGap({ limit, log: (message) => console.warn(`[backfill-entry-gap] ${message}`) });
  console.log(`[backfill-entry-gap] ${JSON.stringify(outcome)}`);
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
