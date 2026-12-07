import type { Job } from "bullmq";
import { z } from "zod";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { 
  getDb, 
  getUniverseMembersByRunAndSector, 
  insertCandidateReport,
  getResearchRunById,
  updateResearchRunStatus,
  insertResearchRun,
  insertAgentLlmCall,
  candidateReports,
} from "@mrd/db";
import {
  formatNyDate,
  getAppConfig,
  getLastCompletedMarketSessionDate,
  isCompletedDailyBarStale,
  isDailyBarFromCompletedSession,
  toUtcIso,
} from "@mrd/shared";
import { CONTRACT_SCHEMA_VERSION, type SectorCandidate } from "@mrd/schemas";

type ScoutCandidate = SectorCandidate & { data_quality_flags?: string[] };

function asUnknownArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
import {
  buildSectorScoutPrompt,
  SECTOR_SCOUT_PROMPT_VERSION,
  type SectorScoutPromptInput,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchSectorScoutJob } from "../queues/payloads.js";
import { researchSectorScoutJobSchema } from "../queues/payloads.js";
import {
  bindScheduledRunId,
  isScheduledRunPlaceholder,
  isScheduledScoutOrigin,
} from "./placeholder-run.js";
import { recordRepeatCatalystsForRun } from "./repeat-catalyst-alerts.js";
import {
  createDefaultCatalystValidationDeps,
  validateScoutCandidateCatalyst,
  type CatalystValidationDeps,
} from "./catalyst-validation.js";

let catalystValidationDeps: CatalystValidationDeps | null = null;

/**
 * Processor for sector scout research jobs.
 * Phase 5: Real implementation using LLM provider and database persistence.
 * 
 * Workflow:
 * 1. Load eligible universe members for the sector
 * 2. Build sector scout prompt with market context
 * 3. Call LLM provider with structured output
 * 4. Persist candidate reports to database
 * 5. Cap at max 5 upside + 5 downside candidates per architecture
 */
export async function processResearchSectorScout(
  job: Job<ResearchSectorScoutJob>,
): Promise<void> {
  const parsed = researchSectorScoutJobSchema.parse(job.data);
  // Scheduled scans carry `directions` so long + short share ONE research run
  // (previously two schedulers fired at the same minute and created two runs per sector).
  const directions = parsed.directions?.length ? parsed.directions : [parsed.direction];
  let runId = parsed.researchRunId;
  for (let i = 0; i < directions.length; i++) {
    const data: ResearchSectorScoutJob = { ...parsed, direction: directions[i]!, researchRunId: runId };
    await processSingleDirection(job, data, i === directions.length - 1);
    runId = data.researchRunId;
  }
  if (!isScheduledRunPlaceholder(runId)) {
    await recordRepeatCatalystsForRun(runId);
  }
}

async function processSingleDirection(
  job: Job<ResearchSectorScoutJob>,
  data: ResearchSectorScoutJob,
  isLastDirection: boolean,
): Promise<void> {
  const config = getAppConfig();
  const db = getDb();

  console.log(
    `[research-sector-scout] Processing job ${data.jobId} for run ${data.researchRunId}`,
  );
  console.log(
    `[research-sector-scout] Sector: ${data.sector}, Direction: ${data.direction}, Max: ${data.maxCandidates}`,
  );

  // Capture the created id inside createRun so catch can fail that run
  // even if persistJobRunId (job.updateData) throws.
  let actualRunId = data.researchRunId;

  try {
    const boundRun = await bindScheduledRunId({
      researchRunId: data.researchRunId,
      createRun: async () => {
        console.log(`[research-sector-scout] Creating new run for scheduled scan (sector: ${data.sector})`);
        const newRun = await insertResearchRun({
          sector: data.sector,
        });
        actualRunId = newRun.id;
        console.log(`[research-sector-scout] Created run ${newRun.id} for scheduled scan`);
        return newRun;
      },
      persistJobRunId: async (runId) => {
        data.researchRunId = runId;
        data.boundFromPlaceholder = true;
        await job.updateData({
          ...job.data,
          researchRunId: runId,
          boundFromPlaceholder: true,
        });
      },
    });
    actualRunId = boundRun.runId;
    // createdFromPlaceholder is only true on the attempt that inserts the run.
    // After job.updateData, retries carry a real UUID — keep the scheduled-origin
    // bit so we still seed/refresh instead of completing an empty universe.
    const wasPlaceholder = isScheduledScoutOrigin({
      createdFromPlaceholder: boundRun.createdFromPlaceholder,
      ...(data.boundFromPlaceholder === true ? { boundFromPlaceholder: true } : {}),
    });
    
    // Weekly refresh: force a fresh live build (never copy) and skip the scout LLM call.
    // Later scheduled runs copy from this run, so the universe is rebuilt at least weekly.
    // Do not gate on wasPlaceholder: universeRefreshOnly is only set on these
    // scheduled jobs, and a retry after persist must still rebuild.
    if (data.universeRefreshOnly && (data.sector === "Small Cap" || data.sector === "OTC")) {
      const { buildDynamicUniverse } = await import("../universe/dynamic-universe.js");
      const built = await buildDynamicUniverse(actualRunId, data.sector);
      await updateResearchRunStatus(actualRunId, {
        status: built > 0 ? "complete" : "failed",
        finishedAtUtc: new Date(),
        failureSummary: built > 0 ? null : `${data.sector} universe refresh produced 0 eligible members`,
      });
      console.log(`[research-sector-scout] Universe refresh for ${data.sector}: ${built} eligible members (run ${actualRunId})`);
      return;
    }

    // For scheduled jobs, populate universe after run creation
    const run = await getResearchRunById(actualRunId);
    // Only scheduled (placeholder) runs are seeded here; API-created runs get their
    // universe at creation time and must never be re-seeded by the scout.
    if (wasPlaceholder && run && run.status === "queued") {
      const existingMembers = await getUniverseMembersByRunAndSector(db, actualRunId, data.sector, false);
      
      if (!existingMembers || existingMembers.length === 0) {
        console.log(`[research-sector-scout] Populating universe for new scheduled run ${actualRunId}`);
        const { populateUniverseForRun } = await import("@mrd/db");
        let populatedCount = await populateUniverseForRun(actualRunId, data.sector);
        if (populatedCount === 0 && (data.sector === "Small Cap" || data.sector === "OTC")) {
          const { buildDynamicUniverse } = await import("../universe/dynamic-universe.js");
          populatedCount = await buildDynamicUniverse(actualRunId, data.sector);
        }
        console.log(`[research-sector-scout] Populated ${populatedCount} universe members for ${actualRunId}`);
      }
    }

  // Transition run status to running if queued or failed (retry case)
  // This ensures retries can recover from previous failures
  if (run && (run.status === "queued" || run.status === "failed")) {
    console.log(`[research-sector-scout] Transitioning run ${actualRunId} from ${run.status} to running (attempt ${job.attemptsMade + 1})`);
    await updateResearchRunStatus(actualRunId, {
      status: "running",
      failureSummary: null, // Clear previous failure summary on retry
    });
  }

  // Fail closed: check if we have fixture mode or real providers
  if (!config.enableDevFixtures) {
    const provider = createLlmProvider();
    if (!provider) {
      throw new Error(
        "No LLM provider configured. Set GROK_API_KEY, GEMINI_API_KEY, or HERMES_API_KEY, or enable ENABLE_DEV_FIXTURES=true for fixture mode.",
      );
    }
  }

  // Load eligible universe members for this sector
  const members = await getUniverseMembersByRunAndSector(
    db,
    data.researchRunId,
    data.sector,
    true, // eligible only
  );

  if (members.length === 0) {
    console.log(
      `[research-sector-scout] No eligible members found for sector ${data.sector} in run ${data.researchRunId}`,
    );
    // Mark run complete if no members to scout and run is still running
    if (isLastDirection) await markRunCompleteIfAppropriate(data.researchRunId);
    return;
  }

  console.log(
    `[research-sector-scout] Found ${members.length} eligible universe members for ${data.sector}`,
  );

  // Fetch latest market bars for context
  const { getLatestBarPerSymbol, upsertMarketBars } = await import("@mrd/db");
  const tickers = members.map(m => m.ticker);
  let bars = await getLatestBarPerSymbol(tickers);

  // Stale only when we are missing the last *completed* NYSE session.
  // Alpaca 1Day bars include the in-progress day; treating "today" as expected
  // before 16:00 ET would upsert partial OHLC/volume into market_bars.
  const newestBar = bars.length > 0 ? bars.reduce((max, b) => 
    !max || b.bar_time_utc > max.bar_time_utc ? b : max
  ) : undefined;
  const asOf = new Date();
  const lastCompletedSession = getLastCompletedMarketSessionDate(asOf);
  const barsAreStale = isCompletedDailyBarStale(newestBar?.bar_time_utc, asOf);
  
  if (barsAreStale && !config.enableDevFixtures) {
    const barDateStr = newestBar ? formatNyDate(newestBar.bar_time_utc) : 'none';
    console.log(`[research-sector-scout] Bars are stale (newest: ${barDateStr}, last completed session: ${lastCompletedSession}), refreshing from Alpaca...`);
    
    try {
      const { createMarketDataProvider } = await import("@mrd/providers");
      const provider = createMarketDataProvider();
      
      const endDate = new Date();
      const startDate = new Date(endDate);
      startDate.setDate(startDate.getDate() - 30); // Last 30 days
      
      const result = await provider.getBars(
        tickers,
        "1Day",
        startDate.toISOString(),
        endDate.toISOString()
      );
      
      const barsToInsert = result.items
        .filter((bar) => isDailyBarFromCompletedSession(new Date(bar.bar_time_utc), asOf))
        .map((bar) => ({
          symbol: bar.symbol,
          timeframe: bar.timeframe,
          barTimeUtc: new Date(bar.bar_time_utc),
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          vwap: bar.vwap ?? null,
          tradeCount: bar.trade_count ?? null,
        }));
      
      if (barsToInsert.length > 0) {
        await upsertMarketBars(barsToInsert);
        console.log(`[research-sector-scout] Refreshed ${barsToInsert.length} bars from Alpaca`);
        
        // Reload bars after refresh
        bars = await getLatestBarPerSymbol(tickers);
      }
    } catch (error) {
      console.error(`[research-sector-scout] Failed to refresh bars:`, error);
      console.log(`[research-sector-scout] Continuing with stale bars...`);
    }
  }
  
  const barsBySymbol = new Map<string, typeof bars[0]>(bars.map(b => [b.symbol, b] as const));
  console.log(
    `[research-sector-scout] Loaded ${bars.length} market bars (newest: ${newestBar?.bar_time_utc?.toISOString().split('T')[0] ?? 'none'})`,
  );

  // Fetch recent news for context
  const { getRecentNewsForSymbols } = await import("@mrd/db");
  const newsItems = await getRecentNewsForSymbols(tickers, 72); // Last 72 hours
  const newsBySymbol = new Map<string, Array<typeof newsItems[0]>>();
  for (const news of newsItems) {
    if (!news.ticker) continue;
    if (!newsBySymbol.has(news.ticker)) {
      newsBySymbol.set(news.ticker, []);
    }
    newsBySymbol.get(news.ticker)!.push(news);
  }
  console.log(
    `[research-sector-scout] Loaded ${newsItems.length} news items across ${newsBySymbol.size} symbols`,
  );

  // Fetch snapshots for premarket context.
  // IT / Small Cap: Alpaca (unchanged). OTC: Massive — on Basic the live snapshot endpoint 403s and
  // the client falls back to delayed EOD gaps from daily bars (data_basis="delayed_eod").
  const snapshotsBySymbol = new Map<string, ScoutSnapshot>();
  if (!config.enableDevFixtures) {
    try {
      const { fetchScoutSnapshots } = await import("@mrd/providers");
      const snapshots = await fetchScoutSnapshots(data.sector, tickers);
      for (const snap of snapshots) {
        const entry: ScoutSnapshot = {
          latest_price: snap.latest_price,
          gap_percent: snap.gap_percent,
          premarket_volume: snap.premarket_volume,
        };
        if (snap.data_basis === "delayed_eod") {
          entry.data_basis = "delayed_eod";
          entry.as_of_session = snap.as_of_session ?? null;
          entry.prior_session = snap.prior_session ?? null;
          entry.session_volume = snap.session_volume ?? null;
        }
        snapshotsBySymbol.set(snap.symbol, entry);
      }
      const delayedCount = [...snapshotsBySymbol.values()].filter(
        (s) => s.data_basis === "delayed_eod" && s.latest_price !== null,
      ).length;
      console.log(
        `[research-sector-scout] Loaded ${snapshots.length} snapshots (${snapshotsBySymbol.size} valid)` +
          (delayedCount > 0 ? `; ${delayedCount} are DELAYED EOD gaps (not live premarket)` : ""),
      );
    } catch (error) {
      console.error(`[research-sector-scout] Failed to fetch snapshots:`, error);
      console.log(`[research-sector-scout] Continuing without snapshot data...`);
    }
  }

  // Build prompt inputs
  const promptInput: SectorScoutPromptInput = {
    sectorName: data.sector,
    sectorEtf: getSectorBenchmark(data.sector),
    horizon: "swing_1_10d", // Default for Phase 5 - use canonical form
    sectorMacroDrivers: getSectorMacroDrivers(data.sector),
    sectorDrivers: getSectorDrivers(data.sector),
  };

  const systemPrompt = buildSectorScoutPrompt(promptInput);
  const userPrompt = buildUserPrompt(members, barsBySymbol, newsBySymbol, snapshotsBySymbol, data.direction);

  // In fixture mode, return mock candidates
  if (config.enableDevFixtures) {
    console.log("[research-sector-scout] Running in fixture mode");
    await persistFixtureCandidates(db, data);
    console.log(`[research-sector-scout] Job ${data.jobId} completed (fixture mode)`);
    // Mark run complete if appropriate after persisting candidates
    if (isLastDirection) await markRunCompleteIfAppropriate(data.researchRunId);
    return;
  }

  // Call LLM provider with structured output
  const provider = createLlmProvider();
  if (!provider) {
    throw new Error("LLM provider disappeared between check and use");
  }

  // Get model name from provider configuration (respects GROK_MODEL, GEMINI_MODEL, HERMES_MODEL env vars)
  const modelName = await getProviderModelName(provider);
  console.log(`[research-sector-scout] Calling ${provider.providerName} (${modelName}) for scout report`);
  
  // Build enhanced user prompt with run_id constraint
  const enhancedUserPrompt = buildEnhancedUserPrompt(userPrompt, data.researchRunId);
  
  // Use a loose schema for LLM generation, then force-correct metadata and strict-parse.
  // Models frequently omit/mangle schema_version/agent_name; validating first caused hard failures.
  const rawReport = await provider.generateStructured({
    schema: z.record(z.unknown()),
    systemPrompt,
    userPrompt: enhancedUserPrompt,
    promptVersion: SECTOR_SCOUT_PROMPT_VERSION,
    agentName: "sector_scout",
    modelName,
    runId: data.researchRunId,
    onCallRecord: async (record) => {
      try {
        // Build call record, omitting undefined keys for exactOptionalPropertyTypes
        const callRecord: Parameters<typeof insertAgentLlmCall>[1] = {
          agentName: record.agent_name,
          promptVersion: record.prompt_version,
          modelProvider: record.model_provider,
          modelName: record.model_name,
          inputHash: createHash("sha256")
            .update(`${systemPrompt}\n\n${enhancedUserPrompt}`)
            .digest("hex"),
          rawResponse: record.raw_response ?? "",
          parsedOk: record.parsed_ok,
          usageJson: record.usage ?? {},
          latencyMs: record.latency_ms,
        };
        if (record.run_id !== null && record.run_id !== undefined) {
          callRecord.researchRunId = record.run_id;
        }
        if (record.error_message !== null && record.error_message !== undefined) {
          callRecord.errorMessage = record.error_message;
        }
        await insertAgentLlmCall(db, callRecord);
        console.log(`[research-sector-scout] Logged LLM call for ${record.agent_name} (${record.model_provider}/${record.model_name})`);
      } catch (error) {
        console.error(`[research-sector-scout] Failed to log LLM call:`, error);
      }
    },
  });

  // Parse envelope first, then validate candidates individually
  const normalizedReport = ensureValidMetadata(rawReport as Record<string, unknown>, {
    researchRunId: data.researchRunId,
    providerName: provider.providerName,
    modelName,
  });

  // Parse envelope without candidates to check basic structure
  const envelopeSchema = z.object({
    schema_version: z.string(),
    prompt_version: z.string(),
    agent_name: z.string(),
    model_provider: z.string(),
    model_name: z.string(),
    run_id: z.string().uuid(),
    as_of_utc: z.string(),
    data_freshness_utc: z.string(),
    confidence_0_100: z.number(),
    data_quality_flags: z.array(z.string()),
    sector: z.string(),
    sector_benchmark: z.string(),
    horizon: z.string(),
    sector_conditions: z.object({
      sector_trend: z.enum(["risk_on", "risk_off", "neutral", "mixed"]),
      benchmark_performance: z.record(z.unknown()),
      major_drivers: z.array(z.string()),
      key_upcoming_events: z.array(z.string()),
    }),
    excluded_or_rejected: z.array(z.unknown()),
  });

  try {
    envelopeSchema.parse(normalizedReport);
  } catch (error) {
    console.error(`[research-sector-scout] Invalid report envelope from ${provider.providerName}:`, error);
    // Rethrow; the outer catch marks the run failed only on the final attempt.
    throw new Error(
      `Scout returned invalid report envelope: ${error instanceof Error ? error.message : "unknown error"}`,
      { cause: error },
    );
  }

  // Validate candidates one by one
  const rawCandidates = asUnknownArray(
    data.direction === "long"
      ? normalizedReport.top_upside_candidates
      : normalizedReport.top_downside_candidates,
  );

  const validCandidates: ScoutCandidate[] = [];
  const invalidCandidates: Array<{ ticker: string | unknown; error: string }> = [];

  const { sectorCandidateSchema } = await import("@mrd/schemas");

  for (const rawCandidate of rawCandidates) {
    try {
      const validCandidate = sectorCandidateSchema.parse(rawCandidate);
      validCandidates.push(validCandidate);
    } catch (error) {
      const ticker = typeof rawCandidate === 'object' && rawCandidate !== null && 'ticker' in rawCandidate
        ? rawCandidate.ticker
        : 'unknown';
      const errorMsg = error instanceof Error ? error.message : 'unknown error';
      invalidCandidates.push({ ticker, error: errorMsg });
      console.warn(
        `[research-sector-scout] Dropping invalid candidate ${ticker}: ${errorMsg}`,
      );
    }
  }

  console.log(
    `[research-sector-scout] Scout returned ${rawCandidates.length} ${data.direction} candidates: ${validCandidates.length} valid, ${invalidCandidates.length} invalid`,
  );

  if (invalidCandidates.length > 0) {
    console.warn(
      `[research-sector-scout] Dropped candidates: ${invalidCandidates.map(c => `${c.ticker} (${c.error.slice(0, 100)})`).join('; ')}`,
    );
  }

  // Validate source URL uniqueness per ticker
  const duplicateUrls = validateSourceUrlsPerTicker(validCandidates);
  if (duplicateUrls.length > 0) {
    for (const { url, tickers } of duplicateUrls) {
      console.warn(
        `[research-sector-scout] Duplicate source URL across tickers: ${url} used by [${tickers.join(', ')}]`
      );
      // Add data quality flag to affected candidates
      for (const candidate of validCandidates) {
        if (tickers.includes(candidate.ticker)) {
          const flags = candidate.data_quality_flags ?? [];
          if (!flags.includes("duplicate_source_urls")) {
            flags.push("duplicate_source_urls");
          }
          candidate.data_quality_flags = flags;
        }
      }
    }
  }

  // If envelope is valid but all candidates dropped, complete with zero candidates
  if (validCandidates.length === 0 && rawCandidates.length > 0) {
    console.warn(
      `[research-sector-scout] All ${rawCandidates.length} candidates were invalid, completing run with zero candidates`,
    );
    if (isLastDirection) await markRunCompleteIfAppropriate(data.researchRunId);
    return;
  }

  // Persist valid candidates to database
  for (const candidate of validCandidates.slice(0, data.maxCandidates)) {
    await persistCandidate(
      db,
      data.researchRunId,
      data.sector,
      candidate,
      provider.providerName,
      modelName,
    );
  }

    console.log(`[research-sector-scout] Job ${data.jobId} completed successfully with ${validCandidates.length} valid candidates`);
    
    // Mark run complete if appropriate after persisting candidates
    if (isLastDirection) await markRunCompleteIfAppropriate(data.researchRunId);
  } catch (error) {
    // Handle errors based on retry status
    const maxAttempts = job.opts?.attempts || 1;
    const currentAttempt = job.attemptsMade + 1;
    const isFinalAttempt = currentAttempt >= maxAttempts;
    
    console.error(
      `[research-sector-scout] Error in job ${data.jobId} (attempt ${currentAttempt}/${maxAttempts}):`,
      error
    );
    
    // Only mark run as failed on the final attempt.
    // Earlier attempts leave the run in 'running' so a successful retry can complete it.
    if (!isFinalAttempt) {
      console.warn(`[research-sector-scout] Non-final attempt failed, leaving run ${actualRunId} in running state for retry`);
    } else if (isScheduledRunPlaceholder(actualRunId)) {
      console.error(
        `[research-sector-scout] Final attempt failed before a real run id was bound; not writing status onto ${actualRunId}`,
      );
    } else {
      console.error(`[research-sector-scout] Final attempt failed, marking run ${actualRunId} as failed`);
      try {
        await updateResearchRunStatus(actualRunId, {
          status: "failed",
          finishedAtUtc: new Date(),
          failureSummary: error instanceof Error ? error.message : String(error),
        });
      } catch (updateError) {
        console.error(`[research-sector-scout] Failed to mark run as failed:`, updateError);
      }
    }
    
    throw error;
  }
}

function getSectorBenchmark(sector: string): string {
  const benchmarks: Record<string, string> = {
    Technology: "XLK",
    "Information Technology": "XLK",
    "Health Care": "XLV",
    "Financials": "XLF",
    "Consumer Discretionary": "XLY",
    "Communication Services": "XLC",
    "Industrials": "XLI",
    "Consumer Staples": "XLP",
    "Energy": "XLE",
    "Utilities": "XLU",
    "Real Estate": "XLRE",
    "Materials": "XLB",
    "Small Cap": "IWM",
    "OTC": "OTCM", // OTC Markets Composite Index
  };
  return benchmarks[sector] ?? "SPY";
}

function getSectorMacroDrivers(sector: string): string {
  const drivers: Record<string, string> = {
    Technology: "AI trends, semiconductor demand, cloud adoption, rates",
    "Information Technology": "AI trends, semiconductor demand, cloud adoption, rates",
    "Health Care": "PDUFA/FDA calendar, clinical trial readouts, dilution/ATM offerings, M&A, pricing pressure",
    "Financials": "Fed path / yield curve, credit spreads, deposit flows, loan growth, capital rules (Basel endgame), stress tests",
    "Consumer Discretionary": "consumer spending, employment, real wages, housing, tariffs, retail sales prints",
    "Communication Services": "ad spending, streaming subscriptions, regulatory",
    "Industrials": "ISM/PMI, capex cycle, freight volumes, aerospace/defense budgets, infrastructure spending, tariffs",
    "Consumer Staples": "input costs, pricing power, volume trends",
    "Energy": "oil/gas/uranium prices, EIA inventory, OPEC+/geopolitics, production, commodity beta",
    "Utilities": "rates, weather, regulatory",
    "Real Estate": "rates, occupancy, commercial vs residential",
    "Materials": "commodity prices, China demand, USD",
    "Small Cap": "rates, credit availability, M&A appetite, retail sentiment, liquidity conditions",
    "OTC": "fraud risk, regulatory actions, dilution events, promoter activity, SEC enforcement",
  };
  return drivers[sector] ?? "sector-specific macro drivers";
}

function getSectorDrivers(sector: string): string {
  const drivers: Record<string, string> = {
    Technology: "chip cycle, cloud capex, enterprise IT spending, AI adoption",
    "Information Technology": "chip cycle, cloud capex, enterprise IT spending, AI adoption",
    "Health Care": "PDUFA dates, binary trials, ATM/dilution filings, FDA actions, M&A, pricing",
    "Financials": "net interest margin, credit quality/charge-offs, capital returns, trading/IB fees, earnings beats/misses",
    "Consumer Discretionary": "same-store sales, guidance, e-commerce share, inventory/markdowns, auto deliveries",
    "Communication Services": "subscriber growth, ARPU, content costs",
    "Industrials": "order backlogs, book-to-bill, aerospace deliveries, freight rates, defense contract awards",
    "Consumer Staples": "volume/price mix, private label, margin",
    "Energy": "inventory prints, geopolitics, commodity beta, rig counts, refining margins, midstream volumes",
    "Utilities": "regulated returns, renewable transition",
    "Real Estate": "cap rates, NOI growth, development pipeline",
    "Materials": "pricing, demand, capacity utilization",
    "Small Cap": "dilution/offerings (S-1, S-3, 424B filings), reverse splits, low float, volume spikes, borrow availability for shorts",
    "OTC": "pump-and-dump schemes, toxic convertibles, shell-company red flags, reverse-split history, caveat-emptor status, no-information/Expert Market listings",
  };
  return drivers[sector] ?? "sector-specific drivers";
}

type ScoutSnapshot = {
  latest_price: number | null;
  gap_percent: number | null;
  premarket_volume: number | null;
  /** Set only for Massive Basic fallback rows (daily bars: last close vs prior close). */
  data_basis?: "delayed_eod";
  as_of_session?: string | null;
  prior_session?: string | null;
  session_volume?: number | null;
};

function formatScoutPrice(price: number): string {
  return price >= 1 ? price.toFixed(2) : price.toFixed(4);
}

/** Label for a delayed EOD gap row. Never presented as a live premarket print. */
function describeDelayedEodGap(snap: ScoutSnapshot): string | null {
  if (snap.data_basis !== "delayed_eod" || snap.latest_price === null || snap.gap_percent === null) {
    return null;
  }
  const sign = snap.gap_percent >= 0 ? "+" : "";
  const sessions = snap.prior_session && snap.as_of_session
    ? `${snap.as_of_session} close vs ${snap.prior_session} close`
    : "last close vs prior close";
  return `Delayed EOD gap: ${sign}${snap.gap_percent.toFixed(2)}% (${sessions}; DELAYED/EOD, NOT live premarket)`;
}

function buildUserPrompt(
  members: Array<{ ticker: string; security_name: string }>,
  barsBySymbol: Map<string, { symbol: string; bar_time_utc: Date; close: number; volume: number; open: number; high: number; low: number; vwap: number | null }>,
  newsBySymbol: Map<string, Array<{ ticker: string | null; headline: string; url: string; publishedAtUtc: Date; summary: string | null }>>,
  snapshotsBySymbol: Map<string, ScoutSnapshot>,
  direction: "long" | "short",
): string {
  let hasDelayedEod = false;
  const membersWithData = members.map(m => {
    const bar = barsBySymbol.get(m.ticker);
    const delayedSnap = snapshotsBySymbol.get(m.ticker);
    const delayedLabel = delayedSnap ? describeDelayedEodGap(delayedSnap) : null;
    if (!bar) {
      if (delayedSnap && delayedLabel && delayedSnap.latest_price !== null) {
        // OTC on Massive Basic: no stored bars, but real EOD closes from grouped daily.
        hasDelayedEod = true;
        const vol = delayedSnap.session_volume != null
          ? `${(delayedSnap.session_volume / 1_000_000).toFixed(2)}M (session ${delayedSnap.as_of_session ?? "n/a"})`
          : "n/a";
        return `${m.ticker} (${m.security_name}) - Last close: $${formatScoutPrice(delayedSnap.latest_price)}, ${delayedLabel}, Volume: ${vol}`;
      }
      return `${m.ticker} (${m.security_name}) - [No recent price data available]`;
    }
    if (delayedLabel) {
      hasDelayedEod = true;
      const changeStrEod = ((bar.close - bar.open) / bar.open * 100).toFixed(2);
      return `${m.ticker} (${m.security_name}) - Last: $${formatScoutPrice(bar.close)}, Day Change: ${changeStrEod}%, ${delayedLabel}, Volume: ${(bar.volume / 1_000_000).toFixed(1)}M, Bar date: ${bar.bar_time_utc.toISOString().slice(0, 10)}`;
    }
    
    const daysSinceBar = Math.floor((Date.now() - bar.bar_time_utc.getTime()) / (1000 * 60 * 60 * 24));
    const dataAge = daysSinceBar === 0 ? "today" : daysSinceBar === 1 ? "yesterday" : `${daysSinceBar}d ago`;
    const changeStr = ((bar.close - bar.open) / bar.open * 100).toFixed(2);
    
    const snap = snapshotsBySymbol.get(m.ticker);
    let priceInfo = `Last: $${bar.close.toFixed(2)}, Day Change: ${changeStr}%`;
    if (snap && snap.latest_price !== null) {
      const gapStr = snap.gap_percent !== null 
        ? `, Gap: ${snap.gap_percent >= 0 ? '+' : ''}${snap.gap_percent.toFixed(2)}%`
        : '';
      priceInfo = `Latest: $${formatScoutPrice(snap.latest_price)}${gapStr}`;
    }
    
    return `${m.ticker} (${m.security_name}) - ${priceInfo}, Volume: ${(bar.volume / 1_000_000).toFixed(1)}M, Data as of: ${dataAge}`;
  }).join("\n");
  
  let newsSection = "";
  if (newsBySymbol.size > 0) {
    const newsLines: string[] = [];
    for (const [ticker, articles] of newsBySymbol) {
      const recentArticles = articles.slice(0, 3); // Top 3 per symbol
      for (const article of recentArticles) {
        const hoursAgo = Math.floor((Date.now() - article.publishedAtUtc.getTime()) / (1000 * 60 * 60));
        const timeAgo = hoursAgo < 24 ? `${hoursAgo}h ago` : `${Math.floor(hoursAgo / 24)}d ago`;
        newsLines.push(`${ticker}: "${article.headline}" (${timeAgo}; published_utc: ${article.publishedAtUtc.toISOString()}; url: ${article.url})`);
      }
    }
    
    if (newsLines.length > 0) {
      newsSection = `\n\nRecent News (last 72h):\n${newsLines.join("\n")}`;
    }
  }
  
  const delayedNote = hasDelayedEod
    ? `\n\nData note: "Delayed EOD gap" figures come from Massive Stocks Basic end-of-day daily bars (last session close vs prior session close). They are NOT live premarket prices or premarket volume. Add "delayed_eod_gaps" to data_quality_flags and do not describe these as premarket moves.`
    : "";

  return `Find the strongest ${direction === "long" ? "upside" : "downside"} candidates from this approved universe:

${membersWithData}${newsSection}${delayedNote}

Use the price and volume data provided above${newsBySymbol.size > 0 ? ' and the recent news headlines. When citing a news item, copy its exact url into catalyst.source_urls and source_evidence[].url, and its published_utc into source_evidence[].published_or_filed_utc' : ''}. If data is stale (>5 days old), note this in data_quality_flags and adjust confidence accordingly.

Return a structured sector scout report with evidence-backed candidate packets. Base recommendations on real, verifiable catalysts - never fabricate sources.`;
}

function buildEnhancedUserPrompt(basePrompt: string, researchRunId: string): string {
  return `${basePrompt}

CRITICAL: In your JSON response, the "run_id" field MUST be exactly this UUID (no substitutions, no increments):
${researchRunId}

Include the full metadata block with these exact values:
- run_id: ${researchRunId}
- agent_name: "sector_scout"
- model_provider and model_name will be set by the system
- schema_version: "1.0.0"
- as_of_utc: current UTC timestamp in ISO-8601 format
- data_freshness_utc: same as as_of_utc unless you know data is stale

REQUIRED: Each candidate MUST follow the full CANDIDATE EVIDENCE PACKET shape in the system prompt, with every key present.
Every candidate needs at least one real source URL (catalyst.source_urls) and every source_evidence item needs a non-null url; a candidate you cannot source belongs in excluded_or_rejected.

Do NOT return abbreviated candidates with only ticker and catalyst. Incomplete candidates will be rejected.

When evidence is thin (weekend, no recent filings, limited news), you may still propose candidates if:
1. A widely-known catalyst exists (e.g. upcoming product launch, known regulatory decision, publicized M&A discussion)
2. Source URLs point to real public investor relations pages, news outlets, or SEC filings (not fabricated)
3. Confidence score reflects data limitations (lower confidence is acceptable)
4. Data quality flags note "limited_intraday_data", "weekend_data", or "thin_news_coverage"

Never fabricate SEC filing URLs or company IR links. If evidence is genuinely insufficient, populate excluded_or_rejected with clear reasons rather than inventing source URLs.`;
}

async function getProviderModelName(provider: ReturnType<typeof createLlmProvider>): Promise<string> {
  if (!provider) {
    throw new Error("Provider is null");
  }
  // Provider instances already have the model name from env (GROK_MODEL, GEMINI_MODEL, HERMES_MODEL)
  // We need to extract it. Since the provider type doesn't expose modelName directly,
  // we'll use a fallback approach: try to get it from the provider's options
  // For now, we'll infer from the provider name and check env directly
  const envVars: Record<string, string | undefined> = {
    grok: process.env.GROK_MODEL,
    gemini: process.env.GEMINI_MODEL,
    hermes: process.env.HERMES_MODEL,
  };

  const modelName = envVars[provider.providerName.toLowerCase()];
  if (modelName && modelName.length > 0) {
    return modelName;
  }

  // Fallback to sensible defaults if env var not set
  const defaults: Record<string, string> = {
    grok: "grok-2-1212",
    gemini: "gemini-2.0-flash-exp",
    hermes: "hermes-3-llama-3.1-405b-fp8",
  };
  return defaults[provider.providerName.toLowerCase()] ?? "default-model";
}

/**
 * Validates that source URLs are not shared across multiple tickers.
 * Returns an array of { url, tickers } for URLs used by more than one ticker.
 */
function validateSourceUrlsPerTicker(
  candidates: Array<{ ticker: string; catalyst: { source_urls: string[] } }>
): Array<{ url: string; tickers: string[] }> {
  const urlToTickers = new Map<string, Set<string>>();

  for (const candidate of candidates) {
    for (const url of candidate.catalyst.source_urls) {
      if (!urlToTickers.has(url)) {
        urlToTickers.set(url, new Set());
      }
      urlToTickers.get(url)!.add(candidate.ticker);
    }
  }

  const duplicates: Array<{ url: string; tickers: string[] }> = [];
  for (const [url, tickers] of urlToTickers.entries()) {
    if (tickers.size > 1) {
      duplicates.push({ url, tickers: Array.from(tickers).sort() });
    }
  }

  return duplicates;
}

/**
 * Normalize horizon aliases to canonical schema values.
 * Models sometimes return shorthand like "swing" instead of "swing_1_10d".
 */
function normalizeHorizon(horizon: unknown): string {
  if (typeof horizon !== "string") {
    return "swing_1_10d"; // Safe default
  }
  
  const normalized = horizon.toLowerCase().trim();
  
  // Map common aliases to canonical values
  const aliases: Record<string, string> = {
    "swing": "swing_1_10d",
    "intraday": "intraday",
    "scalp": "intraday_scalp",
    "position": "position_1_12w",
    // Add canonical forms too for idempotency
    "swing_1_10d": "swing_1_10d",
    "intraday_scalp": "intraday_scalp",
    "position_1_12w": "position_1_12w",
  };
  
  return aliases[normalized] || "swing_1_10d"; // Default to swing if unrecognized
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCandidateRecord(value: unknown, asOfUtc: string): Record<string, unknown> {
  if (!isRecord(value)) {
    return {
      horizon: normalizeHorizon(undefined),
      as_of_utc: asOfUtc,
    };
  }
  return {
    ...value,
    horizon: normalizeHorizon(value.horizon),
    as_of_utc: coerceToIsoTimestamp(value.as_of_utc ?? value.asOfUtc, asOfUtc),
  };
}

function sanitizeRejectedEntry(
  value: unknown,
): { ticker: string; reason: string } | null {
  if (!isRecord(value)) {
    return null;
  }
  const ticker = sanitizeTicker(value.ticker);
  if (ticker === null) {
    return null;
  }
  return {
    ticker,
    reason: typeof value.reason === "string" ? value.reason : "Invalid ticker format",
  };
}

function firstNonEmptyString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

function coerceConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 70;
  }
  // Models sometimes emit 0-1 confidence instead of 0-100.
  const scaled = value > 0 && value <= 1 ? value * 100 : value;
  const rounded = Math.round(scaled);
  if (rounded < 0 || rounded > 100) {
    return 70;
  }
  return rounded;
}

/**
 * Sanitize ticker to match schema requirements: uppercase A-Z, 0-9, dots, hyphens, 1-16 chars.
 * Returns sanitized ticker or null if unsalvageable.
 */
function sanitizeTicker(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  
  // Convert to uppercase and keep only valid characters
  const cleaned = value.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
  
  // Must be 1-16 characters after cleaning
  if (cleaned.length === 0 || cleaned.length > 16) {
    return null;
  }
  
  return cleaned;
}

/**
 * Validate and coerce a value to a valid ISO-8601 timestamp.
 * Returns the value if it's a valid ISO-8601 string, otherwise returns the fallback.
 * Normalizes valid dates through toUtcIso to ensure strict format compliance.
 */
function coerceToIsoTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  // Try to parse as Date and normalize through toUtcIso for strict format
  try {
    const date = new Date(value);
    if (isNaN(date.getTime())) {
      return fallback;
    }
    // Normalize through toUtcIso to ensure strict ISO-8601 format compliance
    // This ensures the output always matches parseUtcIso's regex requirements
    return toUtcIso(date);
  } catch {
    return fallback;
  }
}

function ensureValidMetadata(
  report: Record<string, unknown>,
  context: {
    researchRunId: string;
    providerName: string;
    modelName: string;
  },
): Record<string, unknown> {
  // Models omit or invent metadata. Identity fields must come from the job
  // context — trusting the LLM here reintroduced Zod failures (invalid run_id,
  // agent_name, schema_version, model_provider) after the original overwrite fix.
  const now = new Date().toISOString();
  const asOfUtc = coerceToIsoTimestamp(
    firstNonEmptyString(report.as_of_utc, report.asOfUtc, report.timestamp) ?? now,
    now,
  );
  const dataFreshnessUtc = coerceToIsoTimestamp(
    firstNonEmptyString(
      report.data_freshness_utc,
      report.dataFreshnessUtc,
      report.data_freshness,
      asOfUtc,
    ) ?? asOfUtc,
    asOfUtc,
  );
  const dataQualityFlags = Array.isArray(report.data_quality_flags)
    ? report.data_quality_flags
    : Array.isArray(report.dataQualityFlags)
      ? report.dataQualityFlags
      : Array.isArray(report.flags)
        ? report.flags
        : [];

  const normalizedReport: Record<string, unknown> = {
    ...report,
    horizon: normalizeHorizon(report.horizon),
  };
  
  // Normalize horizon and timestamps in each candidate
  if (Array.isArray(normalizedReport.top_upside_candidates)) {
    normalizedReport.top_upside_candidates = normalizedReport.top_upside_candidates.map(
      (candidate) => normalizeCandidateRecord(candidate, asOfUtc),
    );
  }
  if (Array.isArray(normalizedReport.top_downside_candidates)) {
    normalizedReport.top_downside_candidates = normalizedReport.top_downside_candidates.map(
      (candidate) => normalizeCandidateRecord(candidate, asOfUtc),
    );
  }

  // Sanitize excluded_or_rejected tickers to prevent validation failures.
  // Models sometimes return invalid ticker formats (lowercase, special chars, too long).
  if (Array.isArray(normalizedReport.excluded_or_rejected)) {
    normalizedReport.excluded_or_rejected = normalizedReport.excluded_or_rejected
      .map((item) => sanitizeRejectedEntry(item))
      .filter((item): item is { ticker: string; reason: string } => item !== null);
  }
  
  return {
    ...normalizedReport,
    schema_version: CONTRACT_SCHEMA_VERSION,
    prompt_version:
      firstNonEmptyString(report.prompt_version, report.promptVersion, report.prompt) ??
      SECTOR_SCOUT_PROMPT_VERSION,
    agent_name: "sector_scout",
    model_provider: context.providerName,
    model_name: context.modelName,
    run_id: context.researchRunId,
    as_of_utc: asOfUtc,
    data_freshness_utc: dataFreshnessUtc,
    confidence_0_100: coerceConfidence(report.confidence_0_100 ?? report.confidence),
    data_quality_flags: dataQualityFlags,
  };
}

async function persistCandidate(
  _db: ReturnType<typeof getDb>,
  runId: string,
  sector: string,
  candidate: SectorCandidate,
  providerName: string,
  modelName: string,
): Promise<void> {
  // Create input hash for deduplication
  const inputHash = createHash("sha256")
    .update(JSON.stringify({ runId, sector, ticker: candidate.ticker, direction: candidate.direction }))
    .digest("hex")
    .slice(0, 16);

  try {
    // Apply setup weights to confidence score
    const { applySetupWeights, applyScoreHaircut } = await import("@mrd/scoring");
    const rawConfidence = candidate.confidence ?? null;
    const setupWeightedConfidence = applySetupWeights(
      rawConfidence,
      candidate.setup_type,
      candidate.direction,
    );

    // Check the scout's catalyst date against SEC 8-K / earnings-release anchors. Fails open.
    let validated: SectorCandidate = candidate;
    try {
      catalystValidationDeps ??= createDefaultCatalystValidationDeps();
      validated = await validateScoutCandidateCatalyst(candidate, catalystValidationDeps);
    } catch (validationError) {
      console.warn(
        `[research-sector-scout] Catalyst date validation skipped for ${candidate.ticker}:`,
        validationError,
      );
    }

    // Stale catalysts (2 or more sessions) are score-haircut so they rank lower.
    // CATALYST_STALE_SCORE_HAIRCUT tunes it (default 0.25, 0 disables). Fresh,
    // yesterdays_news and unverified picks get a fraction of 0 and are unchanged.
    const haircutFraction = validated.catalyst_validation?.score_haircut?.fraction ?? 0;
    const adjustedConfidence = applyScoreHaircut(setupWeightedConfidence, haircutFraction);

    const report = await insertCandidateReport({
      researchRunId: runId,
      ticker: candidate.ticker,
      sector,
      agentName: "sector_scout",
      promptVersion: SECTOR_SCOUT_PROMPT_VERSION,
      modelProvider: providerName,
      modelName,
      inputHash,
      outputJson: validated as Record<string, unknown>,
      evidenceScore: validated.scores.total ?? null,
      confidenceScore: adjustedConfidence,
    });

    if (!report) {
      // Unique (run, ticker, agent) already exists from a parallel or prior scout job.
      // This is expected when both long and short scouts emit the same ticker.
      // Skip gracefully to allow the job to complete other candidates.
      console.log(
        `[research-sector-scout] Candidate ${candidate.ticker} (${candidate.direction}) already persisted for run ${runId}, skipping duplicate`,
      );
      return;
    }

    console.log(
      `[research-sector-scout] Persisted candidate: ${candidate.ticker} (${candidate.direction}) with id ${report.id}`,
    );
  } catch (error) {
    // If onConflictDoNothing fails to catch a unique constraint violation,
    // log and skip rather than failing the entire job.
    if (error instanceof Error && error.message.includes("unique constraint")) {
      console.log(
        `[research-sector-scout] Caught unique constraint on ${candidate.ticker} for run ${runId}, skipping (long/short both emitted this ticker)`,
      );
      return;
    }
    // One bad row must not fail the sector scan. Log it and continue with the
    // remaining candidates. onConflictDoNothing stays in place so the first
    // long/short report for a ticker is not overwritten.
    console.error(
      `[research-sector-scout] Skipping candidate ${candidate.ticker} (${candidate.direction}) for run ${runId} after persist failed:`,
      error,
    );
  }
}

async function persistFixtureCandidates(
  db: ReturnType<typeof getDb>,
  data: ResearchSectorScoutJob,
): Promise<void> {
  console.log(
    `[research-sector-scout] Fixture mode: Generating ${data.maxCandidates} ${data.direction} candidates for ${data.sector}`,
  );

  // Get some eligible members to use as fixture tickers
  const members = await getUniverseMembersByRunAndSector(
    db,
    data.researchRunId,
    data.sector,
    true,
  );

  if (members.length === 0) {
    console.log("[research-sector-scout] No eligible members for fixtures");
    return;
  }

  const tickersToUse = members
    .slice(0, data.maxCandidates)
    .map((m) => m.ticker);

  for (const ticker of tickersToUse) {
    // Map job direction to candidate direction enum
    const candidateDirection = data.direction === "long" ? "long" : "downside_watch";

    const fixtureCandidate: SectorCandidate = {
      as_of_utc: new Date().toISOString(),
      sector: data.sector,
      ticker,
      company_name: "Fixture Company",
      direction: candidateDirection,
      horizon: "swing_1_10d",
      setup_type: "fixture_setup",
      catalyst: {
        summary: "Fixture catalyst for testing",
        event_time: null,
        novelty: "new",
        source_urls: ["https://example.com/fixture"],
        source_quality: 3,
        verification_status: "verified",
      },
      market_data: {
        last: 100.0,
        premarket_change_pct: 0.5,
        day_change_pct: 1.2,
        relative_volume: 1.5,
        average_dollar_volume_20d: 50000000,
        market_cap: 5000000000,
        atr14: 2.5,
        sector_relative_strength_5d: 1.1,
      },
      fundamentals: {
        revenue_growth_yoy: 15.0,
        margin_trend: "expanding",
        free_cash_flow_trend: "positive",
        net_debt_to_ebitda: 2.0,
        dilution_risk: null,
        guidance_change: "raised",
      },
      technicals: {
        vwap: 99.5,
        support: [95.0, 90.0],
        resistance: [105.0, 110.0],
        entry_trigger: "break above $102 on volume",
        invalidation: "break below $95 closes below 20-day MA",
      },
      risk_flags: ["high_beta"],
      scores: {
        catalyst: 75,
        fundamental: 70,
        technical: 80,
        liquidity: 85,
        risk: 65,
        total: 75,
      },
      confidence: 70,
      why_not_to_trade: "This is a fixture candidate for testing only",
      verified_facts: ["This is a fixture"],
      inferences: ["Testing inference"],
      source_evidence: [
        {
          source_type: "company_IR",
          title: "Fixture Evidence",
          url: "https://example.com/fixture",
          published_or_filed_utc: null,
          supporting_fact: "Fixture fact for testing",
        },
      ],
    };

    const inputHash = createHash("sha256")
      .update(JSON.stringify({ runId: data.researchRunId, sector: data.sector, ticker, direction: data.direction }))
      .digest("hex")
      .slice(0, 16);

    // Apply setup weights to confidence score (even for fixtures)
    const { applySetupWeights } = await import("@mrd/scoring");
    const rawConfidence = fixtureCandidate.confidence;
    const adjustedConfidence = applySetupWeights(
      rawConfidence,
      fixtureCandidate.setup_type,
      fixtureCandidate.direction,
    );
    
    const report = await insertCandidateReport({
      researchRunId: data.researchRunId,
      ticker,
      sector: data.sector,
      agentName: "sector_scout",
      promptVersion: SECTOR_SCOUT_PROMPT_VERSION,
      modelProvider: "fixture",
      modelName: "fixture-model",
      inputHash,
      outputJson: fixtureCandidate as Record<string, unknown>,
      evidenceScore: fixtureCandidate.scores.total,
      confidenceScore: adjustedConfidence,
    });

    if (!report) {
      console.log(
        `[research-sector-scout] Fixture candidate already persisted, skipping ${ticker}`,
      );
      continue;
    }

    console.log(
      `[research-sector-scout] Persisted fixture candidate: ${ticker} with id ${report.id}`,
    );
  }
}

/**
 * Mark the research run complete after scout execution.
 * 
 * The scout processor marks the run complete when its work is done, regardless
 * of whether it found candidates. This prevents runs from staying stuck in
 * "queued" or "running" indefinitely.
 * 
 * A run with zero candidates is a valid outcome (e.g., no catalyst-driven setups
 * in the current market environment) and should reach "complete" status.
 * 
 * Note: In a multi-scout architecture (multiple sectors/directions per run),
 * this may complete the run before all scouts finish. The orchestrator can
 * also independently mark runs complete after final classification.
 */
async function markRunCompleteIfAppropriate(researchRunId: string): Promise<void> {
  const db = getDb();
  const run = await getResearchRunById(researchRunId);
  
  if (!run) {
    console.log(`[research-sector-scout] Run ${researchRunId} not found, skipping completion check`);
    return;
  }
  
  // Only transition from running to complete (never revert from complete or failed)
  if (run.status !== "running") {
    console.log(`[research-sector-scout] Run ${researchRunId} status is ${run.status}, not marking complete`);
    return;
  }
  
  // Check if we have any persisted candidates (scout may have found zero, which is valid)
  const candidates = await db.select().from(candidateReports)
    .where(eq(candidateReports.researchRunId, researchRunId))
    .limit(1);
  
  const hasCandidates = candidates.length > 0;
  console.log(`[research-sector-scout] Marking run ${researchRunId} as complete (${hasCandidates ? 'has candidates' : 'zero candidates - valid outcome'})`);
  
  await updateResearchRunStatus(researchRunId, {
    status: "complete",
    finishedAtUtc: new Date(),
  });
}
