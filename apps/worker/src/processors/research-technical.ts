import type { Job } from "bullmq";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  getDb,
  getCandidateReportById,
  getMarketQuoteBySymbol,
  listMarketBars,
  updateCandidateReport,
  insertAgentLlmCall,
} from "@mrd/db";
import { getAppConfig, sanitizeLlmMetadata, toUtcIso } from "@mrd/shared";
import {
  emptyComputedIndicators,
  marketBarSchema,
  technicalTradePlanSchema,
  type ComputedIndicators,
  type TechnicalTradePlan,
} from "@mrd/schemas";
import {
  buildTechnicalPrompt,
  TECHNICAL_PROMPT_VERSION,
} from "@mrd/prompts";
import { createLlmProvider } from "@mrd/providers";
import type { ResearchTechnicalJob } from "../queues/payloads.js";
import { researchTechnicalJobSchema } from "../queues/payloads.js";
import {
  createMarketEngineClient,
  type IndicatorClient,
} from "../indicators/client.js";
import { overlayTechnicalWithComputed } from "../indicators/overlay.js";
import { bidAskSpreadPct } from "../ingest/quotes.js";

export type ResearchTechnicalDeps = {
  indicatorClient?: IndicatorClient;
};

function barsToContract(
  rows: Awaited<ReturnType<typeof listMarketBars>>,
): z.infer<typeof marketBarSchema>[] {
  return rows.map((row) =>
    marketBarSchema.parse({
      symbol: row.symbol,
      timeframe: row.timeframe,
      bar_time_utc: toUtcIso(row.barTimeUtc),
      open: row.open,
      high: row.high,
      low: row.low,
      close: row.close,
      volume: row.volume,
      vwap: row.vwap,
      trade_count: row.tradeCount,
    }),
  );
}

async function loadComputedIndicators(
  ticker: string,
  asOfUtc: string,
  client: IndicatorClient,
): Promise<{
  indicators: ComputedIndicators;
  dailyOhlcv: string;
  spreadPct: number | null;
}> {
  const startUtc = new Date(Date.parse(asOfUtc) - 180 * 24 * 60 * 60 * 1000);
  const rows = await listMarketBars({
    symbol: ticker,
    timeframe: "1Day",
    startUtc,
    endUtc: new Date(asOfUtc),
    // Newest 80 daily bars. listMarketBars applies the limit from the end.
    limit: 80,
  });
  const bars = barsToContract(rows);
  const quote = await getMarketQuoteBySymbol(ticker);
  const spreadPct = quote
    ? bidAskSpreadPct(quote.bid, quote.ask)
    : null;

  if (bars.length === 0) {
    return {
      indicators: emptyComputedIndicators({
        symbol: ticker,
        timeframe: "1Day",
        as_of_utc: asOfUtc,
      }),
      dailyOhlcv: "[]",
      spreadPct,
    };
  }

  const indicators = await client.compute({
    symbol: ticker,
    timeframe: "1Day",
    as_of_utc: asOfUtc,
    atr_period: 14,
    relative_volume_lookback: 20,
    bars,
  });

  return {
    indicators,
    dailyOhlcv: JSON.stringify(bars),
    spreadPct,
  };
}

function fixtureTechnicalPlan(
  ticker: string,
  asOfUtc: string,
  runId: string,
): TechnicalTradePlan {
  return {
    schema_version: "1.0.0",
    prompt_version: TECHNICAL_PROMPT_VERSION,
    agent_name: "technical",
    model_provider: "none",
    model_name: "fixture",
    as_of_utc: asOfUtc,
    data_freshness_utc: asOfUtc,
    run_id: runId,
    confidence_0_100: 40,
    data_quality_flags: ["development_fixture"],
    ticker,
    setup_status: "watch_only",
    setup_type: "no_trade",
    trade_horizon: "intraday",
    market_regime_compatibility: "unknown",
    market_snapshot: {
      last_price: null,
      day_change_pct: null,
      relative_volume: null,
      avg_dollar_volume_20d: null,
      bid_ask_spread_pct: null,
      atr_14: null,
      vwap: null,
      premarket_high: null,
      premarket_low: null,
      prior_day_high: null,
      prior_day_low: null,
      sector_relative_strength: null,
    },
    levels: {
      support_1: null,
      support_2: null,
      resistance_1: null,
      resistance_2: null,
    },
    entry_plan: {
      trigger: "Fixture mode: wait for computed indicators from stored bars",
      entry_zone_low: null,
      entry_zone_high: null,
      do_not_chase_above: null,
    },
    risk_plan: {
      invalidation_stop: null,
      invalidation_condition: "Missing computed structure",
      time_stop: "End of day",
      event_risk: [],
    },
    exit_plan: {
      target_1: null,
      target_1_rationale: "Not computed in fixture narrative",
      target_2: null,
      target_2_rationale: "Not computed in fixture narrative",
      trailing_exit_rule: "None",
    },
    reward_risk_estimate: null,
    technical_evidence: ["Development fixture; indicators come from market-engine"],
    execution_risks: [],
    no_trade_conditions: [],
  };
}

/**
 * Technical analysis consumes VWAP/ATR/relative volume from market-engine.
 * The LLM may narrate only. Missing bars stay missing.
 */
export async function processResearchTechnical(
  job: Job<ResearchTechnicalJob>,
  deps: ResearchTechnicalDeps = {},
): Promise<void> {
  const data = researchTechnicalJobSchema.parse(job.data);
  const config = getAppConfig();
  const asOfUtc = toUtcIso(new Date());
  const indicatorClient =
    deps.indicatorClient ?? createMarketEngineClient(config.marketEngineBaseUrl);

  console.log(
    `[research-technical] Processing job ${data.jobId} for ${data.ticker}`,
  );

  if (!config.enableDevFixtures) {
    const provider = createLlmProvider();
    if (!provider) {
      throw new Error(
        "No LLM provider configured. Set GROK_API_KEY, GEMINI_API_KEY, or HERMES_API_KEY, or enable ENABLE_DEV_FIXTURES=true for fixture mode.",
      );
    }
  }

  const db = getDb();
  const candidate = await getCandidateReportById(db, data.candidateId);

  if (!candidate) {
    throw new Error(
      `Candidate report ${data.candidateId} not found for technical analysis`,
    );
  }

  const { indicators, dailyOhlcv, spreadPct } = await loadComputedIndicators(
    candidate.ticker,
    asOfUtc,
    indicatorClient,
  );
  const computedIndicatorsJson = JSON.stringify(indicators, null, 2);

  if (config.enableDevFixtures) {
    console.log("[research-technical] Running in fixture mode");
    const mockTechnical = overlayTechnicalWithComputed(
      fixtureTechnicalPlan(candidate.ticker, asOfUtc, candidate.researchRunId),
      indicators,
      spreadPct,
    );
    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        technical_analysis: mockTechnical,
        computed_indicators: indicators,
      },
    });
    console.log(
      `[research-technical] Job ${data.jobId} completed (fixture mode)`,
    );
    return;
  }

  const outputJson = candidate.outputJson as Record<string, unknown>;
  const systemPrompt = buildTechnicalPrompt({
    asOfUtc,
    candidatePacket: JSON.stringify(candidate.outputJson, null, 2),
    verificationReport: JSON.stringify(
      outputJson.catalyst_verification || {},
      null,
      2,
    ),
    fundamentalReport: JSON.stringify(
      outputJson.fundamental_analysis || {},
      null,
      2,
    ),
    computedIndicators: computedIndicatorsJson,
    intradayOhlcv: "[]",
    dailyOhlcv,
    liquidityData: JSON.stringify({
      bid_ask_spread_pct: spreadPct,
      quote_available: spreadPct !== null,
    }),
    benchmarkData: "[]",
    optionsData: "{}",
    marketRegime: "{}",
  });

  const userPrompt = `Analyze the technical setup and tradeability for ${data.ticker}. Use only the supplied computed_indicators for VWAP, ATR, and relative volume. Do not calculate those numbers.`;

  const provider = createLlmProvider();
  if (!provider) {
    throw new Error("LLM provider disappeared between check and use");
  }

  const modelName =
    provider.providerName === "grok"
      ? "grok-2-1212"
      : provider.providerName === "gemini"
        ? "gemini-2.0-flash-exp"
        : "hermes-3-llama-3.1-70b";

  console.log(
    `[research-technical] Calling ${provider.providerName} (${modelName}) for analysis`,
  );

  const startTime = Date.now();
  const inputContent = `${systemPrompt}\n\n${userPrompt}`;
  const inputHash = createHash("sha256").update(inputContent).digest("hex");

  try {
    const report = (await provider.generateStructured({
      schema: technicalTradePlanSchema,
      systemPrompt,
      userPrompt,
      promptVersion: TECHNICAL_PROMPT_VERSION,
      agentName: "technical",
      modelName,
      sanitizeOutput: (raw: unknown) =>
        sanitizeLlmMetadata(raw, {
          researchRunId: data.researchRunId,
          agentName: "technical",
        }),
    })) as z.infer<typeof technicalTradePlanSchema>;

    const latencyMs = Date.now() - startTime;
    const overlaid = overlayTechnicalWithComputed(report, indicators, spreadPct);

    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "technical",
      promptVersion: TECHNICAL_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: JSON.stringify(report),
      parsedOk: true,
      usageJson: {},
      latencyMs,
    });

    // Patch only this agent's keys. A spread of the pre-LLM snapshot rewrites
    // catalyst/fundamental/risk with stale values because SQL `jsonb ||`
    // replaces every key present in the patch.
    await updateCandidateReport(db, data.candidateId, {
      outputJson: {
        technical_analysis: overlaid,
        computed_indicators: indicators,
      },
    });

    console.log(
      `[research-technical] Job ${data.jobId} completed - Setup: ${overlaid.setup_status}`,
    );
  } catch (error) {
    const latencyMs = Date.now() - startTime;
    await insertAgentLlmCall(db, {
      researchRunId: data.researchRunId,
      agentName: "technical",
      promptVersion: TECHNICAL_PROMPT_VERSION,
      modelProvider: provider.providerName,
      modelName,
      inputHash,
      rawResponse: "",
      parsedOk: false,
      usageJson: {},
      latencyMs,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

/** BullMQ processor. Tests call processResearchTechnical with an injected indicator client. */
export async function processResearchTechnicalJob(
  job: Job<ResearchTechnicalJob>,
): Promise<void> {
  await processResearchTechnical(job);
}
