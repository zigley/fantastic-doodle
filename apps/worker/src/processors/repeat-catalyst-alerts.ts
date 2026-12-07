/**
 * Records repeat-catalyst alerts for starred symbols.
 * Rows go to watchlist_catalyst_alerts and stay on the dashboard.
 * This module does not enqueue delivery and does not contact any external channel.
 */

import type { Job } from "bullmq";
import {
  insertWatchlistCatalystAlerts,
  listSectorScoutReportsForTickers,
  listWatchlist,
  listWatchlistCatalystFingerprints,
} from "@mrd/db";
import {
  REPEAT_CATALYST_LOOKBACK_CALENDAR_DAYS,
  findRepeatCatalysts,
  parseSectorScoutSighting,
  repeatCatalystLookbackStart,
} from "@mrd/scoring";
import type { RepeatCatalystAlertsJob } from "../queues/payloads.js";
import { repeatCatalystAlertsJobSchema } from "../queues/payloads.js";

export async function recordRepeatCatalystAlerts(options?: {
  focusRunId?: string;
  asOf?: Date;
  lookbackCalendarDays?: number;
}): Promise<{ recorded: number; considered: number }> {
  const starred = await listWatchlist();
  const symbols = starred.map((row) => row.symbol);
  if (symbols.length === 0) {
    return { recorded: 0, considered: 0 };
  }

  const asOf = options?.asOf ?? new Date();
  const lookback = options?.lookbackCalendarDays ?? REPEAT_CATALYST_LOOKBACK_CALENDAR_DAYS;
  const createdAfterUtc = repeatCatalystLookbackStart(asOf, lookback);
  const [reports, priorAlerts] = await Promise.all([
    listSectorScoutReportsForTickers(symbols, createdAfterUtc),
    listWatchlistCatalystFingerprints(symbols),
  ]);
  const sightings = reports.flatMap((report) => {
    const sighting = parseSectorScoutSighting(report);
    return sighting ? [sighting] : [];
  });
  const hits = findRepeatCatalysts({
    watchlistSymbols: symbols,
    sightings,
    priorAlerts: priorAlerts.map((alert) => ({
      symbol: alert.symbol,
      fingerprint: alert.catalystFingerprint,
    })),
    ...(options?.focusRunId ? { focusRunId: options.focusRunId } : {}),
  });
  const recorded = await insertWatchlistCatalystAlerts(
    hits.map((hit) => ({
      symbol: hit.symbol,
      researchRunId: hit.researchRunId,
      candidateReportId: hit.candidateReportId,
      reason: hit.reason,
      setupType: hit.setupType,
      catalystSummary: hit.catalystSummary.length > 0 ? hit.catalystSummary : null,
      catalystFingerprint: hit.fingerprint,
      sessionDateEt: hit.sessionDateEt,
      priorSessionDateEt: hit.priorSessionDateEt,
      severity: hit.severity,
      message: hit.message,
    })),
  );
  return { recorded, considered: symbols.length };
}

/** Scout hook. A detection failure must not fail the scan that just finished. */
export async function recordRepeatCatalystsForRun(researchRunId: string): Promise<void> {
  try {
    const result = await recordRepeatCatalystAlerts({ focusRunId: researchRunId });
    console.log(
      `[repeat-catalyst] Run ${researchRunId}: recorded ${result.recorded} dashboard alert(s) for ${result.considered} starred symbol(s). No outbound delivery.`,
    );
  } catch (error) {
    console.error(
      `[repeat-catalyst] Dashboard check failed for run ${researchRunId}:`,
      error,
    );
  }
}

export async function processRepeatCatalystAlerts(
  job: Job<RepeatCatalystAlertsJob>,
): Promise<void> {
  const data = repeatCatalystAlertsJobSchema.parse(job.data);
  console.log(
    `[repeat-catalyst] Processing job ${data.jobId}. Dashboard only; no email, SMS, or webhook.`,
  );
  const result = await recordRepeatCatalystAlerts({
    asOf: new Date(),
    lookbackCalendarDays: data.lookbackDays,
    ...(data.researchRunId ? { focusRunId: data.researchRunId } : {}),
  });
  console.log(
    `[repeat-catalyst] Job ${data.jobId} recorded ${result.recorded} dashboard alert(s).`,
  );
}
