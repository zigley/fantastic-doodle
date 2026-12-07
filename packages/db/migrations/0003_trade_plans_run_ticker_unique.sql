-- One trade plan per ticker per research run.
-- Retries and double-enqueues previously inserted duplicate rows.

DELETE FROM trade_plans
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY research_run_id, ticker
             ORDER BY created_at_utc DESC, id DESC
           ) AS rn
    FROM trade_plans
  ) ranked
  WHERE rn > 1
);

CREATE UNIQUE INDEX IF NOT EXISTS trade_plans_research_run_ticker_uidx
  ON trade_plans (research_run_id, ticker);
