import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { ScheduledJobSettings } from "@mrd/shared";
import { attachScheduledJobOpts, DEFAULT_JOB_OPTIONS, QUEUES } from "./queues/constants.js";
import type { IngestMarketDataJob, IngestSecFilingsJob, IngestNewsJob } from "./queues/payloads.js";

function createScheduleQueue<T>(queueName: string, connection: Redis): Queue<T> {
  return new Queue<T>(queueName, {
    connection,
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
  });
}

/**
 * Schedule configurations for each repeatable job.
 * 
 * US market hours: 9:30 AM - 4:00 PM ET (2:30 PM - 9:00 PM UTC EDT, 3:30 PM - 10:00 PM UTC EST)
 * MT market hours: 7:30 AM - 2:00 PM MT (1:30 PM - 8:00 PM UTC MDT, 2:30 PM - 9:00 PM UTC MST)
 * 
 * Environment overrides (America/Denver):
 * - UNIVERSE_SCAN_CRON / UNIVERSE_SCAN_PREMARKET_CRON: IT after-close / premarket
 * - UNIVERSE_SCAN_SMALL_CAP_CRON / UNIVERSE_SCAN_PREMARKET_SMALL_CAP_CRON
 * - UNIVERSE_SCAN_OTC_CRON / UNIVERSE_SCAN_PREMARKET_OTC_CRON
 * - UNIVERSE_SCAN_HEALTH_CARE_CRON / UNIVERSE_SCAN_PREMARKET_HEALTH_CARE_CRON
 * - UNIVERSE_SCAN_ENERGY_CRON / UNIVERSE_SCAN_PREMARKET_ENERGY_CRON
 * All cron patterns (and their *_CRON overrides) are interpreted in America/Denver.
 */
/**
 * Cron patterns are interpreted in America/Denver.
 * Env overrides follow UNIVERSE_SCAN_*_CRON naming.
 */
export const SCHEDULE_PATTERNS = {
  // After-close universe scans run AFTER the 3:00 PM MT market-data ingest so the
  // day's bars/quotes (price moves) are populated. Staggered 3 minutes apart.
  UNIVERSE_SCAN_IT: process.env.UNIVERSE_SCAN_CRON || "5 15 * * 1-5",
  UNIVERSE_SCAN_SMALL_CAP: process.env.UNIVERSE_SCAN_SMALL_CAP_CRON || "8 15 * * 1-5",
  UNIVERSE_SCAN_OTC: process.env.UNIVERSE_SCAN_OTC_CRON || "11 15 * * 1-5",
  UNIVERSE_SCAN_HEALTH_CARE: process.env.UNIVERSE_SCAN_HEALTH_CARE_CRON || "14 15 * * 1-5",
  UNIVERSE_SCAN_ENERGY: process.env.UNIVERSE_SCAN_ENERGY_CRON || "17 15 * * 1-5",
  UNIVERSE_SCAN_FINANCIALS: process.env.UNIVERSE_SCAN_FINANCIALS_CRON || "20 15 * * 1-5",
  UNIVERSE_SCAN_INDUSTRIALS: process.env.UNIVERSE_SCAN_INDUSTRIALS_CRON || "23 15 * * 1-5",
  UNIVERSE_SCAN_CONSUMER_DISCRETIONARY:
    process.env.UNIVERSE_SCAN_CONSUMER_DISCRETIONARY_CRON || "26 15 * * 1-5",

  // Premarket universe scans (staggered by universe, after 6:00 AM news ingest)
  UNIVERSE_SCAN_PREMARKET_IT: process.env.UNIVERSE_SCAN_PREMARKET_CRON || "15 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_SMALL_CAP: process.env.UNIVERSE_SCAN_PREMARKET_SMALL_CAP_CRON || "20 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_OTC: process.env.UNIVERSE_SCAN_PREMARKET_OTC_CRON || "25 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_HEALTH_CARE: process.env.UNIVERSE_SCAN_PREMARKET_HEALTH_CARE_CRON || "30 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_ENERGY: process.env.UNIVERSE_SCAN_PREMARKET_ENERGY_CRON || "35 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_FINANCIALS: process.env.UNIVERSE_SCAN_PREMARKET_FINANCIALS_CRON || "40 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_INDUSTRIALS: process.env.UNIVERSE_SCAN_PREMARKET_INDUSTRIALS_CRON || "45 6 * * 1-5",
  UNIVERSE_SCAN_PREMARKET_CONSUMER_DISCRETIONARY:
    process.env.UNIVERSE_SCAN_PREMARKET_CONSUMER_DISCRETIONARY_CRON || "50 6 * * 1-5",

  // News ingest: every weekday at 6:00 AM MT (before premarket scan)
  NEWS_INGEST_PREMARKET: process.env.NEWS_INGEST_PREMARKET_CRON || "0 6 * * 1-5",

  // Market data ingest: every trading day at 3:00 PM MT (after daily bar finalization)
  MARKET_DATA_INGEST: process.env.MARKET_DATA_INGEST_CRON || "0 15 * * 1-5",

  // SEC filings ingest: every weekday at 4:00 PM MT
  SEC_FILINGS_INGEST: process.env.SEC_FILINGS_INGEST_CRON || "0 16 * * 1-5",

  // Weekly universe refresh: Sunday evening at 8:00 PM MT (rebuild dynamic Small Cap and OTC only)
  UNIVERSE_REFRESH: process.env.UNIVERSE_REFRESH_CRON || "0 20 * * 0",

  // Nightly pick grading: every day at 11:00 PM MT (after market close and bar ingestion)
  GRADE_PICKS: process.env.GRADE_PICKS_CRON || "0 23 * * *",

  // Repeat-catalyst sweeps run after the premarket and after-close universe scans.
  REPEAT_CATALYST_PREMARKET: process.env.REPEAT_CATALYST_PREMARKET_CRON || "5 7 * * 1-5",
  REPEAT_CATALYST_AFTER_CLOSE: process.env.REPEAT_CATALYST_AFTER_CLOSE_CRON || "40 15 * * 1-5",
  /** Weekday 8:00 AM America/Denver. Dashboard cache only; no outbound send. */
  MORNING_DIGEST: process.env.MORNING_DIGEST_CRON || "0 8 * * 1-5",
} as const;

/** Feature flags for optional universes. Defaults match Small Cap (on) unless noted. */
export function getUniverseFlags() {
  return {
    enableSmallCap: process.env.ENABLE_SMALL_CAP_UNIVERSE !== "false",
    enableOtc: process.env.ENABLE_OTC_UNIVERSE === "true",
    enableHealthCare: process.env.ENABLE_HEALTHCARE_UNIVERSE !== "false",
    enableEnergy: process.env.ENABLE_ENERGY_UNIVERSE !== "false",
    enableFinancials: process.env.ENABLE_FINANCIALS_UNIVERSE !== "false",
    enableIndustrials: process.env.ENABLE_INDUSTRIALS_UNIVERSE !== "false",
    enableConsumerDiscretionary: process.env.ENABLE_CONSUMER_DISCRETIONARY_UNIVERSE !== "false",
  };
}

export type ScanSectorDef = {
  sector: string;
  /** Scheduler id slug. Empty string = legacy IT ids (universe-scan-repeatable / universe-scan-premarket-repeatable). */
  slug: string;
  directions: readonly ("long" | "short")[];
  premarketPattern: string;
  afterClosePattern: string;
};

/** Ordered sector scan definitions honoring feature flags. */
export function getEnabledScanSectors(): ScanSectorDef[] {
  const f = getUniverseFlags();
  const both = ["long", "short"] as const;
  const defs: Array<ScanSectorDef & { enabled: boolean }> = [
    { sector: "Information Technology", slug: "", directions: both, enabled: true,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_IT, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_IT },
    { sector: "Small Cap", slug: "small-cap", directions: both, enabled: f.enableSmallCap,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_SMALL_CAP, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_SMALL_CAP },
    // OTC is long-only (shorting OTC is rarely possible)
    { sector: "OTC", slug: "otc", directions: ["long"], enabled: f.enableOtc,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_OTC, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_OTC },
    { sector: "Health Care", slug: "health-care", directions: both, enabled: f.enableHealthCare,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_HEALTH_CARE, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_HEALTH_CARE },
    { sector: "Energy", slug: "energy", directions: both, enabled: f.enableEnergy,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_ENERGY, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_ENERGY },
    { sector: "Financials", slug: "financials", directions: both, enabled: f.enableFinancials,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_FINANCIALS, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_FINANCIALS },
    { sector: "Industrials", slug: "industrials", directions: both, enabled: f.enableIndustrials,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_INDUSTRIALS, afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_INDUSTRIALS },
    { sector: "Consumer Discretionary", slug: "consumer-discretionary", directions: both, enabled: f.enableConsumerDiscretionary,
      premarketPattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_PREMARKET_CONSUMER_DISCRETIONARY,
      afterClosePattern: SCHEDULE_PATTERNS.UNIVERSE_SCAN_CONSUMER_DISCRETIONARY },
  ];
  return defs.filter((d) => d.enabled).map(({ enabled: _e, ...d }) => d);
}

export function scanSchedulerId(def: Pick<ScanSectorDef, "slug">, window: "premarket" | "after_close"): string {
  const parts = ["universe-scan"];
  if (window === "premarket") parts.push("premarket");
  if (def.slug) parts.push(def.slug);
  return `${parts.join("-")}-v2-repeatable`;
}

/** Old one-scheduler-per-direction ids, removed on boot so each sector fires once. */
export const LEGACY_DIRECTION_SCHEDULER_IDS: string[] = (() => {
  const slugs = ["", "small-cap", "otc", "health-care", "energy"];
  const ids: string[] = [];
  for (const window of ["", "premarket-"]) {
    for (const slug of slugs) {
      for (const dir of ["long", "short"]) {
        ids.push(`universe-scan-${window}${slug ? `${slug}-` : ""}${dir}-repeatable`);
      }
    }
  }
  return ids;
})();

export type ScheduleRegistry = {
  queues: Queue[];
  shutdown: () => Promise<void>;
};

/**
 * Register BullMQ repeatable jobs based on environment flags.
 * Jobs are only scheduled when ENABLE_SCHEDULED_JOBS=true and the specific job flag is true.
 * 
 * @param connection - Redis connection instance
 * @param settings - Scheduled job settings from app config
 * @returns Schedule registry with shutdown function
 */
export async function registerSchedules(
  connection: Redis,
  settings: ScheduledJobSettings,
): Promise<ScheduleRegistry> {
  if (!settings.enableScheduledJobs) {
    console.log("[schedules] Scheduled jobs disabled (ENABLE_SCHEDULED_JOBS=false)");
    return { queues: [], shutdown: async () => {} };
  }

  console.log("[schedules] Registering scheduled jobs...");
  const queues: Queue[] = [];

  // Remove stale schedulers from previous deployments (idempotent)
  const staleSchedulers = [
    { queueName: QUEUES.RESEARCH_SECTOR_SCOUT, schedulerId: "universe-scan-repeatable" },
    { queueName: QUEUES.RESEARCH_MACRO, schedulerId: "universe-scan-repeatable" },
    // Pre-dedupe per-direction schedulers (two runs per sector at the same minute)
    ...LEGACY_DIRECTION_SCHEDULER_IDS.map((schedulerId) => ({
      queueName: QUEUES.RESEARCH_SECTOR_SCOUT,
      schedulerId,
    })),
  ];

  for (const { queueName, schedulerId } of staleSchedulers) {
    const q = new Queue(queueName, { connection });
    try {
      const removed = await q.removeJobScheduler(schedulerId);
      if (removed) {
        console.log(`[schedules] Removed stale scheduler: ${schedulerId} on ${queueName}`);
      }
    } catch (error: unknown) {
      // Idempotent: if it doesn't exist, that's fine
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes("does not exist")) {
        console.warn(`[schedules] Failed to remove ${schedulerId} on ${queueName}:`, message);
      }
    } finally {
      await q.close();
    }
  }

  // Universe scans (premarket + after-close). ONE scheduler per sector per window;
  // each scheduled job runs long then short inside a single research run.
  if (settings.enableScheduledUniverseScan) {
    const queue = createScheduleQueue(QUEUES.RESEARCH_SECTOR_SCOUT, connection);
    for (const def of getEnabledScanSectors()) {
      for (const window of ["premarket", "after_close"] as const) {
        const schedulerId = scanSchedulerId(def, window);
        const pattern = window === "premarket" ? def.premarketPattern : def.afterClosePattern;
        await queue.upsertJobScheduler(
          schedulerId,
          { pattern, tz: "America/Denver" },
          attachScheduledJobOpts({
            name: schedulerId.replace(/-repeatable$/, "-scheduled"),
            data: {
              jobId: schedulerId.replace(/-repeatable$/, "-scheduled"),
              enqueuedAt: Date.now(),
              researchRunId: "__PLACEHOLDER__",
              sector: def.sector,
              direction: def.directions[0],
              directions: [...def.directions],
              maxCandidates: 5,
            },
          }),
        );
        console.log(
          `[schedules] Registered ${window} ${def.sector} scan (${def.directions.join("+")}, cron: ${pattern} America/Denver)`,
        );
      }
    }
    queues.push(queue);
  }

  // News ingest - runs before premarket scan to provide fresh overnight news
  if (settings.enableScheduledNewsIngest) {
    const queue = createScheduleQueue<IngestNewsJob>(QUEUES.INGEST_NEWS, connection);
    await queue.upsertJobScheduler(
      "news-ingest-premarket-repeatable",
      {
        pattern: SCHEDULE_PATTERNS.NEWS_INGEST_PREMARKET,
        tz: "America/Denver",
      },
      attachScheduledJobOpts({
        name: "news-ingest-premarket-scheduled",
        data: {
          jobId: "news-ingest-premarket-scheduled",
          enqueuedAt: Date.now(),
          tickers: [], // Empty; processor will populate from universe at runtime
          lookbackHours: 72, // 72h window to catch overnight and weekend news
        },
      }),
    );
    queues.push(queue);
    console.log(
      `[schedules] Registered premarket news ingest (cron: ${SCHEDULE_PATTERNS.NEWS_INGEST_PREMARKET} America/Denver = 6:00 AM MT)`,
    );
  }
  
  // Market data ingest schedule - fetches daily bars for universe
  if (settings.enableScheduledMarketDataIngest) {
    const queue = createScheduleQueue<IngestMarketDataJob>(QUEUES.INGEST_MARKET_DATA, connection);
    await queue.upsertJobScheduler(
      "market-data-ingest-repeatable",
      {
        pattern: SCHEDULE_PATTERNS.MARKET_DATA_INGEST,
        tz: "America/Denver",
      },
      attachScheduledJobOpts({
        name: "market-data-ingest-scheduled",
        data: {
          jobId: "market-data-ingest-scheduled",
          enqueuedAt: Date.now(),
          tickers: [], // Empty; processor will populate from universe at runtime
          startDate: "", // Empty; processor will compute at runtime
          endDate: "", // Empty; processor will compute at runtime
          // Quotes too, so market_quotes (live last/bid/ask) refreshes daily instead of only on manual runs.
          dataTypes: ["bars", "quotes"],
        } satisfies IngestMarketDataJob,
      }),
    );
    queues.push(queue);
    console.log(
      `[schedules] Registered market data ingest (cron: ${SCHEDULE_PATTERNS.MARKET_DATA_INGEST} America/Denver = 3:00 PM MT)`,
    );
  }

  // SEC filings ingest schedule
  if (settings.enableScheduledSecFilingsIngest) {
    const queue = createScheduleQueue<IngestSecFilingsJob>(QUEUES.INGEST_SEC_FILINGS, connection);
    await queue.upsertJobScheduler(
      "sec-filings-ingest-repeatable",
      {
        pattern: SCHEDULE_PATTERNS.SEC_FILINGS_INGEST,
        tz: "America/Denver",
      },
      attachScheduledJobOpts({
        name: "sec-filings-ingest-scheduled",
        data: {
          jobId: "sec-filings-ingest-scheduled",
          enqueuedAt: Date.now(),
          tickers: ["AAPL"], // Placeholder; processor will populate from universe
          filingTypes: ["10-K", "10-Q", "8-K"],
          lookbackDays: 7,
        } satisfies IngestSecFilingsJob,
      }),
    );
    queues.push(queue);
    console.log(
      `[schedules] Registered SEC filings ingest (cron: ${SCHEDULE_PATTERNS.SEC_FILINGS_INGEST} America/Denver = 4:00 PM MT)`,
    );
  }

  // Weekly universe refresh - rebuilds Small Cap and OTC universes from live data
  // Runs Sunday evening MT so Monday premarket scan has fresh data
  if (settings.enableScheduledUniverseScan) {
    const { enableSmallCap, enableOtc } = getUniverseFlags();
    
    if (enableSmallCap || enableOtc) {
      const queue = createScheduleQueue(QUEUES.RESEARCH_SECTOR_SCOUT, connection);
      
      if (enableSmallCap) {
        await queue.upsertJobScheduler(
          `universe-refresh-small-cap-repeatable`,
          {
            pattern: SCHEDULE_PATTERNS.UNIVERSE_REFRESH,
            tz: "America/Denver",
          },
          attachScheduledJobOpts({
            name: `universe-refresh-small-cap-scheduled`,
            data: {
              jobId: `universe-refresh-small-cap-scheduled`,
              enqueuedAt: Date.now(),
              researchRunId: "__PLACEHOLDER__",
              sector: "Small Cap",
              direction: "long",
              maxCandidates: 5,
              universeRefreshOnly: true,
            },
          }),
        );
        console.log(
          `[schedules] Registered weekly Small Cap universe refresh (cron: ${SCHEDULE_PATTERNS.UNIVERSE_REFRESH} America/Denver = Sunday 8:00 PM MT)`,
        );
      }
      
      if (enableOtc) {
        await queue.upsertJobScheduler(
          `universe-refresh-otc-repeatable`,
          {
            pattern: SCHEDULE_PATTERNS.UNIVERSE_REFRESH,
            tz: "America/Denver",
          },
          attachScheduledJobOpts({
            name: `universe-refresh-otc-scheduled`,
            data: {
              jobId: `universe-refresh-otc-scheduled`,
              enqueuedAt: Date.now(),
              researchRunId: "__PLACEHOLDER__",
              sector: "OTC",
              direction: "long",
              maxCandidates: 5,
              universeRefreshOnly: true,
            },
          }),
        );
        console.log(
          `[schedules] Registered weekly OTC universe refresh (cron: ${SCHEDULE_PATTERNS.UNIVERSE_REFRESH} America/Denver = Sunday 8:00 PM MT)`,
        );
      }
      
      queues.push(queue);
    }
  }

  // Watchlist repeat-catalyst sweeps. Gated by the master scheduled-jobs switch.
  // The processor writes dashboard rows and does not enqueue notify-alerts.
  if (settings.enableScheduledJobs) {
    const queue = createScheduleQueue(QUEUES.RESEARCH_REPEAT_CATALYSTS, connection);
    const sweeps = [
      {
        id: "repeat-catalyst-premarket-repeatable",
        name: "repeat-catalyst-premarket-scheduled",
        pattern: SCHEDULE_PATTERNS.REPEAT_CATALYST_PREMARKET,
        label: "7:05 AM MT, after premarket scans",
      },
      {
        id: "repeat-catalyst-after-close-repeatable",
        name: "repeat-catalyst-after-close-scheduled",
        pattern: SCHEDULE_PATTERNS.REPEAT_CATALYST_AFTER_CLOSE,
        label: "3:40 PM MT, after after-close scans",
      },
    ] as const;
    for (const sweep of sweeps) {
      await queue.upsertJobScheduler(
        sweep.id,
        { pattern: sweep.pattern, tz: "America/Denver" },
        attachScheduledJobOpts({
          name: sweep.name,
          data: {
            jobId: sweep.name,
            enqueuedAt: Date.now(),
            lookbackDays: 90,
          },
        }),
      );
      console.log(
        `[schedules] Registered repeat-catalyst sweep (cron: ${sweep.pattern} America/Denver = ${sweep.label})`,
      );
    }
    queues.push(queue);
  }

  // Nightly pick grading - runs every day to compute forward returns
  if (settings.enableScheduledJobs) {
    const queue = createScheduleQueue(QUEUES.GRADE_PICKS, connection);
    await queue.upsertJobScheduler(
      "grade-picks-repeatable",
      {
        pattern: SCHEDULE_PATTERNS.GRADE_PICKS,
        tz: "America/Denver",
      },
      attachScheduledJobOpts({
        name: "grade-picks-scheduled",
        data: {
          jobId: "grade-picks-scheduled",
          enqueuedAt: Date.now(),
          lookbackDays: 90, // Grade picks from last 90 days
        },
      }),
    );
    queues.push(queue);
    console.log(
      `[schedules] Registered nightly pick grading (cron: ${SCHEDULE_PATTERNS.GRADE_PICKS} America/Denver = 11:00 PM MT)`,
    );
  }

  // Weekday morning digest. Cached for the dashboard. No email and no other outbound send.
  if (settings.enableScheduledJobs) {
    const queue = createScheduleQueue(QUEUES.MORNING_DIGEST, connection);
    await queue.upsertJobScheduler(
      "morning-digest-repeatable",
      {
        pattern: SCHEDULE_PATTERNS.MORNING_DIGEST,
        tz: "America/Denver",
      },
      attachScheduledJobOpts({
        name: "morning-digest-scheduled",
        data: {
          jobId: "morning-digest-scheduled",
          enqueuedAt: Date.now(),
        },
      }),
    );
    queues.push(queue);
    console.log(
      `[schedules] Registered morning digest (cron: ${SCHEDULE_PATTERNS.MORNING_DIGEST} America/Denver = 8:00 AM MT, dashboard only)`,
    );
  }

  const shutdown = async (): Promise<void> => {
    console.log("[schedules] Shutting down schedule queues...");
    await Promise.all(queues.map((q) => q.close()));
    console.log("[schedules] All schedule queues closed");
  };

  return { queues, shutdown };
}
