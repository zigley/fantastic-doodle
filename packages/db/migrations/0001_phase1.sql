-- Phase 1 schema. All timestamps are timestamptz (UTC).
-- Raw source payloads are stored separately from normalized documents.

CREATE TABLE IF NOT EXISTS schema_migrations (
  filename text PRIMARY KEY,
  applied_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL UNIQUE,
  password_hash text,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS portfolios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users (id),
  name text NOT NULL,
  account_equity_usd double precision,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS research_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  as_of_utc timestamptz NOT NULL,
  session_window text,
  status text NOT NULL,
  sector text,
  started_at_utc timestamptz NOT NULL,
  finished_at_utc timestamptz,
  failure_summary text,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT research_runs_status_chk
    CHECK (status IN ('queued', 'running', 'complete', 'failed', 'partial')),
  CONSTRAINT research_runs_session_chk
    CHECK (
      session_window IS NULL
      OR session_window IN (
        'premarket',
        'open_reaction',
        'midday',
        'closing',
        'after_close'
      )
    )
);

CREATE TABLE IF NOT EXISTS universe_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id uuid NOT NULL REFERENCES research_runs (id) ON DELETE CASCADE,
  ticker text NOT NULL,
  security_name text NOT NULL,
  sector text NOT NULL,
  industry_group text,
  eligible boolean NOT NULL,
  exclusion_reason text,
  avg_dollar_volume_20d double precision,
  last_price double precision,
  flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  UNIQUE (research_run_id, ticker)
);

CREATE TABLE IF NOT EXISTS source_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type text NOT NULL,
  issuer_ticker text,
  title text NOT NULL,
  url text NOT NULL,
  published_or_filed_at_utc timestamptz,
  ingested_at_utc timestamptz NOT NULL,
  content_sha256 text NOT NULL,
  reliability_score integer,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  UNIQUE (url, content_sha256)
);

CREATE TABLE IF NOT EXISTS source_raw_payloads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_document_id uuid REFERENCES source_documents (id) ON DELETE SET NULL,
  provider text NOT NULL,
  content_type text NOT NULL,
  payload text NOT NULL,
  content_sha256 text NOT NULL,
  fetched_at_utc timestamptz NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sec_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cik text NOT NULL,
  ticker text,
  accession_number text NOT NULL UNIQUE,
  form_type text NOT NULL,
  filed_at_utc timestamptz NOT NULL,
  document_url text NOT NULL,
  source_document_id uuid REFERENCES source_documents (id) ON DELETE SET NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS news_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticker text,
  headline text NOT NULL,
  url text NOT NULL,
  published_at_utc timestamptz NOT NULL,
  ingested_at_utc timestamptz NOT NULL,
  content_sha256 text NOT NULL,
  summary text,
  source_document_id uuid REFERENCES source_documents (id) ON DELETE SET NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  UNIQUE (url, content_sha256)
);

CREATE TABLE IF NOT EXISTS market_bars (
  symbol text NOT NULL,
  timeframe text NOT NULL,
  bar_time_utc timestamptz NOT NULL,
  open double precision NOT NULL,
  high double precision NOT NULL,
  low double precision NOT NULL,
  close double precision NOT NULL,
  volume double precision NOT NULL,
  vwap double precision,
  trade_count integer,
  ingested_at_utc timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, timeframe, bar_time_utc)
);

SELECT create_hypertable(
  'market_bars',
  'bar_time_utc',
  if_not_exists => TRUE
);

CREATE TABLE IF NOT EXISTS market_quotes (
  symbol text PRIMARY KEY,
  last double precision,
  bid double precision,
  ask double precision,
  bid_ask_spread_pct double precision,
  quote_time_utc timestamptz NOT NULL,
  ingested_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS candidate_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id uuid NOT NULL REFERENCES research_runs (id) ON DELETE CASCADE,
  ticker text NOT NULL,
  sector text,
  agent_name text NOT NULL,
  prompt_version text NOT NULL,
  model_provider text NOT NULL,
  model_name text NOT NULL,
  input_hash text NOT NULL,
  output_json jsonb NOT NULL,
  evidence_score integer,
  confidence_score integer,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  UNIQUE (research_run_id, ticker, agent_name)
);

CREATE TABLE IF NOT EXISTS trade_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id uuid NOT NULL REFERENCES research_runs (id) ON DELETE CASCADE,
  ticker text NOT NULL,
  classification text NOT NULL,
  horizon text NOT NULL,
  entry_trigger text NOT NULL,
  entry_low double precision,
  entry_high double precision,
  stop_price double precision,
  target_1 double precision,
  target_2 double precision,
  trailing_rule text,
  time_stop text,
  reward_risk double precision,
  status text NOT NULL,
  invalidation_reason text,
  plan_json jsonb NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agent_llm_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id uuid REFERENCES research_runs (id) ON DELETE SET NULL,
  agent_name text NOT NULL,
  prompt_version text NOT NULL,
  model_provider text NOT NULL,
  model_name text NOT NULL,
  input_hash text NOT NULL,
  raw_response text,
  parsed_ok boolean NOT NULL,
  usage_json jsonb,
  latency_ms integer,
  error_message text,
  created_at_utc timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dead_letter_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_name text NOT NULL,
  job_id text,
  payload jsonb NOT NULL,
  error_message text NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  resolved_at_utc timestamptz
);

CREATE TABLE IF NOT EXISTS post_trade_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_plan_id uuid NOT NULL REFERENCES trade_plans (id) ON DELETE CASCADE,
  evaluation_as_of_utc timestamptz NOT NULL,
  sessions integer NOT NULL,
  output_json jsonb NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trade_plan_id, sessions),
  CONSTRAINT post_trade_sessions_chk CHECK (sessions IN (1, 5, 20, 60))
);

CREATE INDEX IF NOT EXISTS source_documents_ticker_idx
  ON source_documents (issuer_ticker);
CREATE INDEX IF NOT EXISTS source_documents_ingested_idx
  ON source_documents (ingested_at_utc);
CREATE INDEX IF NOT EXISTS sec_filings_ticker_idx ON sec_filings (ticker);
CREATE INDEX IF NOT EXISTS news_events_ticker_idx ON news_events (ticker);
CREATE INDEX IF NOT EXISTS candidate_reports_run_idx
  ON candidate_reports (research_run_id);
CREATE INDEX IF NOT EXISTS trade_plans_run_idx ON trade_plans (research_run_id);
CREATE INDEX IF NOT EXISTS agent_llm_calls_run_idx
  ON agent_llm_calls (research_run_id);
CREATE INDEX IF NOT EXISTS dead_letter_unresolved_idx
  ON dead_letter_jobs (created_at_utc)
  WHERE resolved_at_utc IS NULL;
