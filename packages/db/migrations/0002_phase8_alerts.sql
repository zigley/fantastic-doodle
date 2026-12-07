-- Phase 8: Alert notification system
-- Alerts are persisted always; external delivery only when KILL_SWITCH_ALERTS=false

CREATE TABLE IF NOT EXISTS alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_run_id uuid REFERENCES research_runs (id) ON DELETE SET NULL,
  ticker text,
  alert_type text NOT NULL,
  severity text NOT NULL,
  message text NOT NULL,
  delivery_status text NOT NULL,
  delivery_attempts integer NOT NULL DEFAULT 0,
  last_delivery_attempt_utc timestamptz,
  delivered_at_utc timestamptz,
  failure_reason text,
  metadata_json jsonb,
  created_at_utc timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT alerts_type_chk CHECK (
    alert_type IN (
      'research_complete',
      'high_conviction_signal',
      'risk_threshold_breach',
      'trade_executed'
    )
  ),
  CONSTRAINT alerts_severity_chk CHECK (
    severity IN ('info', 'warning', 'critical')
  ),
  CONSTRAINT alerts_delivery_status_chk CHECK (
    delivery_status IN (
      'queued',
      'suppressed_by_kill_switch',
      'delivered',
      'failed',
      'dry_run'
    )
  )
);

-- Index for listing alerts by status and creation time
CREATE INDEX IF NOT EXISTS alerts_status_created_idx
  ON alerts (delivery_status, created_at_utc DESC);

-- Index for querying alerts by research run
CREATE INDEX IF NOT EXISTS alerts_run_idx
  ON alerts (research_run_id)
  WHERE research_run_id IS NOT NULL;

-- Index for querying alerts by ticker
CREATE INDEX IF NOT EXISTS alerts_ticker_idx
  ON alerts (ticker)
  WHERE ticker IS NOT NULL;
