-- Repeat-catalyst alerts for starred symbols.
-- Dashboard-only. This table is not read by notify-alerts and is never delivered
-- by email, SMS, webhook, Telegram, or SMTP.

CREATE TABLE IF NOT EXISTS watchlist_catalyst_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text NOT NULL,
  research_run_id uuid REFERENCES research_runs (id) ON DELETE SET NULL,
  candidate_report_id uuid REFERENCES candidate_reports (id) ON DELETE SET NULL,
  reason text NOT NULL,
  setup_type text,
  catalyst_summary text,
  catalyst_fingerprint text NOT NULL,
  session_date_et text NOT NULL,
  prior_session_date_et text,
  severity text NOT NULL,
  message text NOT NULL,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT watchlist_catalyst_alerts_reason_chk CHECK (
    reason IN ('new_setup', 'earnings_or_news', 'reappeared_in_picks')
  ),
  CONSTRAINT watchlist_catalyst_alerts_severity_chk CHECK (
    severity IN ('info', 'warning')
  ),
  CONSTRAINT watchlist_catalyst_alerts_symbol_fingerprint_uidx
    UNIQUE (symbol, catalyst_fingerprint)
);

CREATE INDEX IF NOT EXISTS watchlist_catalyst_alerts_created_idx
  ON watchlist_catalyst_alerts (created_at_utc DESC);

CREATE INDEX IF NOT EXISTS watchlist_catalyst_alerts_symbol_idx
  ON watchlist_catalyst_alerts (symbol);

CREATE INDEX IF NOT EXISTS candidate_reports_ticker_agent_created_idx
  ON candidate_reports (ticker, agent_name, created_at_utc DESC);
