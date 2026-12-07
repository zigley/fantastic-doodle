import type {
  MorningDigestResponse,
  PickPerformanceListResponse,
} from "@mrd/schemas";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:3001";

export async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({
      error: {
        code: "UNKNOWN_ERROR",
        message: response.statusText,
      },
    }));
    throw new Error(error.error?.message || response.statusText);
  }

  return response.json();
}

export type ResearchRun = {
  id: string;
  as_of_utc: string;
  session_window: string | null;
  status: string;
  sector: string | null;
  started_at_utc: string;
  finished_at_utc: string | null;
  failure_summary: string | null;
};

export type CandidateReport = {
  research_run_id: string;
  ticker: string;
  sector: string | null;
  agent_name: string;
  prompt_version: string;
  model_provider: string;
  confidence_score: number | null;
  created_at_utc: string;
  // Extended fields (optional, from outputJson if available)
  company_name?: string | null;
  direction?: "long" | "upside_watch" | "downside_watch" | "avoid" | null;
  horizon?: string | null;
  catalyst_summary?: string | null;
  catalyst_verified?: boolean | null;
  catalyst_event_at?: string | null;
  catalyst_event_source_url?: string | null;
  catalyst_event_basis?:
    "sec_8k_earnings" | "news_earnings_release" | "primary_release_article" | "source_article" | "unknown" | null;
  catalyst_age_sessions?: number | null;
  catalyst_freshness?: "fresh" | "yesterdays_news" | "stale" | "unverified" | null;
  catalyst_age_label?: string | null;
  catalyst_verification_status?:
    "verified" | "partially_verified" | "insufficient_evidence" | "rejected" | null;
  why_not_to_trade?: string | null;
  score_total?: number | null;
  setup_type?: string | null;
};

export type SourceDocument = {
  id: string;
  ticker: string | null;
  source_type: string;
  source_url: string;
  published_at_utc: string | null;
  ingested_at_utc: string;
};

export type QueueStatus = {
  queue_name: string;
  waiting: number;
  active: number;
  completed: number;
  failed: number;
  delayed?: number;
  paused?: boolean;
};

export type Alert = {
  id: string;
  research_run_id: string | null;
  ticker: string | null;
  alert_type: string;
  severity: string;
  message: string;
  delivery_status: string;
  delivery_attempts: number;
  last_delivery_attempt_utc: string | null;
  delivered_at_utc: string | null;
  failure_reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at_utc: string;
};

export type HealthReport = {
  status: "ok" | "degraded" | "error";
  implementation_phase: number;
  schema_version: string;
  as_of_utc: string;
  kill_switches: {
    research_only: boolean;
    paper_trading_only: boolean;
    kill_switch_alerts: boolean;
    kill_switch_execution: boolean;
  };
  checks: {
    postgres: {
      ok: boolean;
      extensions: string[];
      hypertables: string[];
      applied_migrations: string[];
      error: string | null;
    };
    redis: {
      ok: boolean;
      error: string | null;
    };
  };
};

export async function getHealth(): Promise<HealthReport> {
  return fetchApi<HealthReport>("/health");
}

export async function listResearchRuns(limit = 20): Promise<ResearchRun[]> {
  const response = await fetchApi<{ items: ResearchRun[] }>(
    `/v1/research-runs?limit=${limit}`,
  );
  return response.items;
}

export async function getLatestResearchRun(): Promise<ResearchRun | null> {
  const response = await fetchApi<{ run: ResearchRun | null }>(
    "/v1/research-runs/latest",
  );
  return response.run;
}

export type TodayResearch = {
  run: ResearchRun | null;
  candidates: CandidateReport[];
};

export type WatchlistItem = {
  symbol: string;
  created_at_utc: string;
};

export async function getWatchlist(): Promise<{ items: WatchlistItem[] }> {
  return fetchApi<{ items: WatchlistItem[] }>("/v1/watchlist");
}

export type WatchlistCatalystAlert = {
  id: string;
  symbol: string;
  research_run_id: string | null;
  candidate_report_id: string | null;
  reason: "new_setup" | "earnings_or_news" | "reappeared_in_picks";
  setup_type: string | null;
  catalyst_summary: string | null;
  session_date_et: string;
  prior_session_date_et: string | null;
  severity: "info" | "warning";
  message: string;
  created_at_utc: string;
};

/** On-dashboard repeat catalysts for starred tickers. Nothing is sent outbound. */
export async function getWatchlistCatalystAlerts(): Promise<{
  delivery: "dashboard_only";
  items: WatchlistCatalystAlert[];
}> {
  return fetchApi("/v1/watchlist/alerts");
}

export async function getTodayResearch(): Promise<TodayResearch> {
  const response = await fetchApi<{
    run: ResearchRun | null;
    items: CandidateReport[];
  }>("/v1/research-runs/latest-with-candidates");
  return {
    run: response.run,
    candidates: response.items,
  };
}

export type RunUniverseMember = {
  ticker: string;
  security_name: string | null;
  sector: string;
  eligible: boolean;
  exclusion_reason: string | null;
};

/** Stored universe rows for one run. stored=false: nothing persisted for this run. */
export type RunUniverse = {
  run_id: string;
  run_sector: string | null;
  stored: boolean;
  items: RunUniverseMember[];
};

export async function getRunUniverse(runId: string): Promise<RunUniverse> {
  return fetchApi<RunUniverse>(
    `/v1/research-runs/${encodeURIComponent(runId)}/universe`,
  );
}

export type ProviderStatus = {
  market_data: {
    selected: string;
    recognized: boolean;
    live: boolean;
  };
};

export async function getProviderStatus(): Promise<ProviderStatus> {
  return fetchApi<ProviderStatus>("/v1/providers/status");
}

export async function getResearchRunById(id: string): Promise<ResearchRun | null> {
  try {
    const runs = await listResearchRuns(100);
    return runs.find((run) => run.id === id) || null;
  } catch {
    return null;
  }
}

export async function listCandidates(runId?: string): Promise<CandidateReport[]> {
  const params = runId ? `?run_id=${runId}` : "";
  const response = await fetchApi<{ items: CandidateReport[]; run_id: string | null }>(
    `/v1/candidates${params}`,
  );
  return response.items;
}

export async function listSources(limit = 20): Promise<SourceDocument[]> {
  const response = await fetchApi<{ items: SourceDocument[] }>(
    `/v1/sources?limit=${limit}`,
  );
  return response.items;
}

export async function getQueueStatus(): Promise<QueueStatus[]> {
  const response = await fetchApi<{ queues: QueueStatus[] }>("/v1/queue-status");
  return response.queues;
}

export async function getAlerts(params?: {
  limit?: number;
  researchRunId?: string;
  ticker?: string;
  severity?: string;
  deliveryStatus?: string;
}): Promise<Alert[]> {
  const queryParams = new URLSearchParams();
  if (params?.limit) queryParams.append("limit", params.limit.toString());
  if (params?.researchRunId)
    queryParams.append("research_run_id", params.researchRunId);
  if (params?.ticker) queryParams.append("ticker", params.ticker);
  if (params?.severity) queryParams.append("severity", params.severity);
  if (params?.deliveryStatus)
    queryParams.append("delivery_status", params.deliveryStatus);

  const query = queryParams.toString();
  const response = await fetchApi<{ items: Alert[] }>(
    `/v1/alerts${query ? `?${query}` : ""}`,
  );
  return response.items;
}

export async function getAlertById(id: string): Promise<Alert> {
  return fetchApi<Alert>(`/v1/alerts/${id}`);
}

export type { PickPerformance, PickPerformanceListResponse } from "@mrd/schemas";

export async function listPastPicks(
  limit = 50,
): Promise<PickPerformanceListResponse> {
  return fetchApi<PickPerformanceListResponse>(`/v1/picks?limit=${limit}`);
}

export type SetupEdgePosture = "edge" | "weak" | "flat" | "thin";

export type SetupScorecardRow = {
  setup_type: string;
  direction: string;
  count: number;
  day5_count: number;
  day1_hit_rate: number | null;
  day1_avg_return: number | null;
  day1_best: number | null;
  day1_worst: number | null;
  day5_hit_rate: number | null;
  day5_avg_return: number | null;
  day5_best: number | null;
  day5_worst: number | null;
  edge_score: number | null;
  edge_posture: SetupEdgePosture;
};

export type SetupScorecard = {
  rolling_days: number | null;
  min_sample: number;
  items: SetupScorecardRow[];
};

export type ScorecardData = {
  overall: {
    count: number;
    day5Count?: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  };
  byCategory: Array<{
    category: string;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
  bySetupType: Array<{
    setupType: string;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
  byConfidenceBucket: Array<{
    bucket: string;
    minConfidence: number;
    maxConfidence: number;
    count: number;
    day1HitRate: number | null;
    day1AvgReturn: number | null;
    day5HitRate: number | null;
    day5AvgReturn: number | null;
  }>;
};

export async function getPickScorecard(rollingDays: number): Promise<ScorecardData> {
  return fetchApi<ScorecardData>(
    `/v1/scorecard?rolling_days=${encodeURIComponent(String(rollingDays))}`,
  );
}

export async function getSetupScorecard(rollingDays?: number): Promise<SetupScorecard> {
  const query =
    rollingDays === undefined ? "" : `?rolling_days=${encodeURIComponent(String(rollingDays))}`;
  return fetchApi<SetupScorecard>(`/v1/setups${query}`);
}

export type SetupPickRow = {
  id: string;
  ticker: string;
  setup_type: string;
  direction: string;
  report_date_utc: string;
  entry_price: number | null;
  entry_date_utc: string | null;
  day1_return_pct: number | null;
  day1_hit: boolean | null;
  day5_return_pct: number | null;
  day5_hit: boolean | null;
  risk_exit_return_pct?: number | null;
  risk_exit_reason?: "stop" | "max_hold" | null;
  risk_exit_date_utc?: string | null;
};

export type SetupPicks = {
  setup_type: string;
  direction: string;
  items: SetupPickRow[];
};

export async function getSetupPicks(params: {
  setupType: string;
  direction: string;
  rollingDays?: number;
}): Promise<SetupPicks> {
  const query = new URLSearchParams({
    setup_type: params.setupType,
    direction: params.direction,
  });
  if (params.rollingDays !== undefined) {
    query.set("rolling_days", String(params.rollingDays));
  }
  return fetchApi<SetupPicks>(`/v1/setups/picks?${query.toString()}`);
}

export type PaperEquityPoint = {
  date_et: string;
  cumulative_pnl: number;
  equity: number;
};

export type PaperHorizon = {
  trade_count: number;
  total_pnl: number;
  total_return_pct: number | null;
  win_rate: number | null;
  avg_win: number | null;
  avg_loss: number | null;
  max_drawdown: number | null;
  max_drawdown_pct: number | null;
  points: PaperEquityPoint[];
};

export type PaperPerformance = {
  notional: number;
  paper_only: true;
  d1: PaperHorizon;
  d5: PaperHorizon;
};

export async function getPaperPerformance(rollingDays?: number): Promise<PaperPerformance> {
  const query =
    rollingDays === undefined ? "" : `?rolling_days=${encodeURIComponent(String(rollingDays))}`;
  return fetchApi<PaperPerformance>(`/v1/performance${query}`);
}

export type { MorningDigestResponse };

export async function getMorningDigest(): Promise<MorningDigestResponse> {
  return fetchApi<MorningDigestResponse>("/v1/digest");
}

export type AccuracyRate = {
  n: number;
  wins: number;
  ratePct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  thin: boolean;
  includesCoinFlip: boolean;
};

export type AccuracyHorizon = {
  hit: AccuracyRate;
  avgReturnPct: number | null;
  hitVsEtf: AccuracyRate;
  avgExcessPct: number | null;
};

export type AccuracyGroup = {
  label: string;
  rawRows: number;
  uniquePicks: number;
  day1: AccuracyHorizon;
  day5: AccuracyHorizon;
};

export type AccuracyReport = {
  generatedFor: { rollingDays: number | null };
  overall: AccuracyGroup;
  bySector: AccuracyGroup[];
};

export async function getAccuracyReport(): Promise<AccuracyReport> {
  return fetchApi<AccuracyReport>("/v1/accuracy");
}

export type SmallGapBucket = {
  label: string;
  uniquePicks: number;
  day1: AccuracyHorizon;
  day5: AccuracyHorizon;
};

export type SmallGapDifference = {
  restMinusSmallPts: number | null;
  ciLowPts: number | null;
  ciHighPts: number | null;
  excludesZero: boolean;
};

export type SmallGapWindow = {
  label: string;
  note: string;
  entryDays: number;
  uniquePicks: number;
  missingGap: number;
  suspectGap: number;
  small: SmallGapBucket;
  rest: SmallGapBucket;
  day1Difference: SmallGapDifference;
  day5Difference: SmallGapDifference;
};

export type SmallGapReport = {
  thresholdPct: number;
  forwardStartEt: string;
  reviewFromEt: string;
  windowEndEt: string;
  forward: SmallGapWindow;
  inSample: SmallGapWindow;
  verdict: "UNVERIFIED";
  verdictReason: string;
};

export async function getSmallGapReport(): Promise<SmallGapReport> {
  return fetchApi<SmallGapReport>("/v1/accuracy/small-gap");
}
