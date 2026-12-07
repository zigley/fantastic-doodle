import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const timestamptz = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash"),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const portfolios = pgTable("portfolios", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").references(() => users.id),
  name: text("name").notNull(),
  accountEquityUsd: doublePrecision("account_equity_usd"),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const researchRuns = pgTable("research_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  asOfUtc: timestamptz("as_of_utc").notNull(),
  sessionWindow: text("session_window"),
  status: text("status").notNull(),
  sector: text("sector"),
  startedAtUtc: timestamptz("started_at_utc").notNull(),
  finishedAtUtc: timestamptz("finished_at_utc"),
  failureSummary: text("failure_summary"),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const universeMembers = pgTable(
  "universe_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchRunId: uuid("research_run_id")
      .notNull()
      .references(() => researchRuns.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    securityName: text("security_name").notNull(),
    sector: text("sector").notNull(),
    industryGroup: text("industry_group"),
    eligible: boolean("eligible").notNull(),
    exclusionReason: text("exclusion_reason"),
    avgDollarVolume20d: doublePrecision("avg_dollar_volume_20d"),
    lastPrice: doublePrecision("last_price"),
    flags: jsonb("flags").$type<string[]>().notNull().default([]),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [unique().on(table.researchRunId, table.ticker)],
);

export const sourceDocuments = pgTable(
  "source_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceType: text("source_type").notNull(),
    issuerTicker: text("issuer_ticker"),
    title: text("title").notNull(),
    url: text("url").notNull(),
    publishedOrFiledAtUtc: timestamptz("published_or_filed_at_utc"),
    ingestedAtUtc: timestamptz("ingested_at_utc").notNull(),
    contentSha256: text("content_sha256").notNull(),
    reliabilityScore: integer("reliability_score"),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.url, table.contentSha256),
    index("source_documents_ticker_idx").on(table.issuerTicker),
  ],
);

export const sourceRawPayloads = pgTable("source_raw_payloads", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id, {
    onDelete: "set null",
  }),
  provider: text("provider").notNull(),
  contentType: text("content_type").notNull(),
  payload: text("payload").notNull(),
  contentSha256: text("content_sha256").notNull(),
  fetchedAtUtc: timestamptz("fetched_at_utc").notNull(),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const secFilings = pgTable("sec_filings", {
  cik: text("cik").notNull(),
  id: uuid("id").defaultRandom().primaryKey(),
  ticker: text("ticker"),
  accessionNumber: text("accession_number").notNull().unique(),
  formType: text("form_type").notNull(),
  filedAtUtc: timestamptz("filed_at_utc").notNull(),
  documentUrl: text("document_url").notNull(),
  sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id, {
    onDelete: "set null",
  }),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const newsEvents = pgTable(
  "news_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticker: text("ticker"),
    headline: text("headline").notNull(),
    url: text("url").notNull(),
    publishedAtUtc: timestamptz("published_at_utc").notNull(),
    ingestedAtUtc: timestamptz("ingested_at_utc").notNull(),
    contentSha256: text("content_sha256").notNull(),
    summary: text("summary"),
    sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id, {
      onDelete: "set null",
    }),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [
    unique("news_events_url_hash_ticker_uidx").on(
      table.url,
      table.contentSha256,
      table.ticker,
    ),
  ],
);

export const marketBars = pgTable(
  "market_bars",
  {
    symbol: text("symbol").notNull(),
    timeframe: text("timeframe").notNull(),
    barTimeUtc: timestamptz("bar_time_utc").notNull(),
    open: doublePrecision("open").notNull(),
    high: doublePrecision("high").notNull(),
    low: doublePrecision("low").notNull(),
    close: doublePrecision("close").notNull(),
    volume: doublePrecision("volume").notNull(),
    vwap: doublePrecision("vwap"),
    tradeCount: integer("trade_count"),
    ingestedAtUtc: timestamptz("ingested_at_utc").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.symbol, table.timeframe, table.barTimeUtc] }),
  ],
);

export const marketQuotes = pgTable("market_quotes", {
  symbol: text("symbol").primaryKey(),
  last: doublePrecision("last"),
  bid: doublePrecision("bid"),
  ask: doublePrecision("ask"),
  bidAskSpreadPct: doublePrecision("bid_ask_spread_pct"),
  quoteTimeUtc: timestamptz("quote_time_utc").notNull(),
  ingestedAtUtc: timestamptz("ingested_at_utc").notNull().defaultNow(),
});

export const candidateReports = pgTable(
  "candidate_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchRunId: uuid("research_run_id")
      .notNull()
      .references(() => researchRuns.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    sector: text("sector"),
    agentName: text("agent_name").notNull(),
    promptVersion: text("prompt_version").notNull(),
    modelProvider: text("model_provider").notNull(),
    modelName: text("model_name").notNull(),
    inputHash: text("input_hash").notNull(),
    outputJson: jsonb("output_json").$type<Record<string, unknown>>().notNull(),
    evidenceScore: integer("evidence_score"),
    confidenceScore: integer("confidence_score"),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [unique().on(table.researchRunId, table.ticker, table.agentName)],
);

export const tradePlans = pgTable(
  "trade_plans",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    researchRunId: uuid("research_run_id")
      .notNull()
      .references(() => researchRuns.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    classification: text("classification").notNull(),
    horizon: text("horizon").notNull(),
    entryTrigger: text("entry_trigger").notNull(),
    entryLow: doublePrecision("entry_low"),
    entryHigh: doublePrecision("entry_high"),
    stopPrice: doublePrecision("stop_price"),
    target1: doublePrecision("target_1"),
    target2: doublePrecision("target_2"),
    trailingRule: text("trailing_rule"),
    timeStop: text("time_stop"),
    rewardRisk: doublePrecision("reward_risk"),
    status: text("status").notNull(),
    invalidationReason: text("invalidation_reason"),
    planJson: jsonb("plan_json").$type<Record<string, unknown>>().notNull(),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [unique().on(table.researchRunId, table.ticker)],
);

export const agentLlmCalls = pgTable("agent_llm_calls", {
  id: uuid("id").defaultRandom().primaryKey(),
  researchRunId: uuid("research_run_id").references(() => researchRuns.id, {
    onDelete: "set null",
  }),
  agentName: text("agent_name").notNull(),
  promptVersion: text("prompt_version").notNull(),
  modelProvider: text("model_provider").notNull(),
  modelName: text("model_name").notNull(),
  inputHash: text("input_hash").notNull(),
  rawResponse: text("raw_response"),
  parsedOk: boolean("parsed_ok").notNull(),
  usageJson: jsonb("usage_json").$type<Record<string, unknown>>(),
  latencyMs: integer("latency_ms"),
  errorMessage: text("error_message"),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

export const deadLetterJobs = pgTable("dead_letter_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  queueName: text("queue_name").notNull(),
  jobId: text("job_id"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  errorMessage: text("error_message").notNull(),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  resolvedAtUtc: timestamptz("resolved_at_utc"),
});

export const postTradeEvaluations = pgTable(
  "post_trade_evaluations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tradePlanId: uuid("trade_plan_id")
      .notNull()
      .references(() => tradePlans.id, { onDelete: "cascade" }),
    evaluationAsOfUtc: timestamptz("evaluation_as_of_utc").notNull(),
    sessions: integer("sessions").notNull(),
    outputJson: jsonb("output_json").$type<Record<string, unknown>>().notNull(),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [unique().on(table.tradePlanId, table.sessions)],
);

export const alerts = pgTable("alerts", {
  id: uuid("id").defaultRandom().primaryKey(),
  researchRunId: uuid("research_run_id").references(() => researchRuns.id, {
    onDelete: "set null",
  }),
  ticker: text("ticker"),
  alertType: text("alert_type").notNull(),
  severity: text("severity").notNull(),
  message: text("message").notNull(),
  deliveryStatus: text("delivery_status").notNull(),
  deliveryAttempts: integer("delivery_attempts").notNull().default(0),
  lastDeliveryAttemptUtc: timestamptz("last_delivery_attempt_utc"),
  deliveredAtUtc: timestamptz("delivered_at_utc"),
  failureReason: text("failure_reason"),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>(),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

/** User-starred symbols. Research bookmarks only — not orders or positions. */
export const watchlist = pgTable("watchlist", {
  symbol: text("symbol").primaryKey(),
  createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
});

/**
 * Repeat-catalyst rows for starred symbols. Dashboard-only.
 * notify-alerts does not read this table, and nothing here is delivered outbound.
 */
export const watchlistCatalystAlerts = pgTable(
  "watchlist_catalyst_alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    symbol: text("symbol").notNull(),
    researchRunId: uuid("research_run_id").references(() => researchRuns.id, {
      onDelete: "set null",
    }),
    candidateReportId: uuid("candidate_report_id").references(() => candidateReports.id, {
      onDelete: "set null",
    }),
    reason: text("reason").notNull(),
    setupType: text("setup_type"),
    catalystSummary: text("catalyst_summary"),
    catalystFingerprint: text("catalyst_fingerprint").notNull(),
    sessionDateEt: text("session_date_et").notNull(),
    priorSessionDateEt: text("prior_session_date_et"),
    severity: text("severity").notNull(),
    message: text("message").notNull(),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [
    unique("watchlist_catalyst_alerts_symbol_fingerprint_uidx").on(
      table.symbol,
      table.catalystFingerprint,
    ),
    index("watchlist_catalyst_alerts_created_idx").on(table.createdAtUtc),
    index("watchlist_catalyst_alerts_symbol_idx").on(table.symbol),
  ],
);

export const pickGradings = pgTable(
  "pick_gradings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    candidateReportId: uuid("candidate_report_id")
      .notNull()
      .references(() => candidateReports.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    direction: text("direction").notNull(),
    setupType: text("setup_type").notNull(),
    confidenceScore: integer("confidence_score"),
    reportDateUtc: timestamptz("report_date_utc").notNull(),
    entryPrice: doublePrecision("entry_price"),
    entryDateUtc: timestamptz("entry_date_utc"),
    day1ExitPrice: doublePrecision("day1_exit_price"),
    day1ExitDateUtc: timestamptz("day1_exit_date_utc"),
    day1ReturnPct: doublePrecision("day1_return_pct"),
    day5ExitPrice: doublePrecision("day5_exit_price"),
    day5ExitDateUtc: timestamptz("day5_exit_date_utc"),
    day5ReturnPct: doublePrecision("day5_return_pct"),
    benchmarkSymbol: text("benchmark_symbol"),
    day1BenchmarkReturnPct: doublePrecision("day1_benchmark_return_pct"),
    day5BenchmarkReturnPct: doublePrecision("day5_benchmark_return_pct"),
    day1ExcessPct: doublePrecision("day1_excess_pct"),
    day5ExcessPct: doublePrecision("day5_excess_pct"),
    extrasVersion: text("extras_version"),
    riskExitPrice: doublePrecision("risk_exit_price"),
    riskExitDateUtc: timestamptz("risk_exit_date_utc"),
    riskExitReturnPct: doublePrecision("risk_exit_return_pct"),
    riskExitReason: text("risk_exit_reason"),
    riskExitStopPct: doublePrecision("risk_exit_stop_pct"),
    riskExitConfig: text("risk_exit_config"),
    entryGapPct: doublePrecision("entry_gap_pct"),
    smallGap: boolean("small_gap"),
    gradedAtUtc: timestamptz("graded_at_utc").notNull().defaultNow(),
    createdAtUtc: timestamptz("created_at_utc").notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.candidateReportId),
    index("pick_gradings_ticker_idx").on(table.ticker),
    index("pick_gradings_report_date_idx").on(table.reportDateUtc),
    index("pick_gradings_direction_idx").on(table.direction),
    index("pick_gradings_setup_type_idx").on(table.setupType),
    index("pick_gradings_confidence_idx").on(table.confidenceScore),
  ],
);

export const schema = {
  users,
  portfolios,
  researchRuns,
  universeMembers,
  sourceDocuments,
  sourceRawPayloads,
  secFilings,
  newsEvents,
  marketBars,
  marketQuotes,
  candidateReports,
  tradePlans,
  agentLlmCalls,
  deadLetterJobs,
  postTradeEvaluations,
  alerts,
  watchlist,
  watchlistCatalystAlerts,
  pickGradings,
};
