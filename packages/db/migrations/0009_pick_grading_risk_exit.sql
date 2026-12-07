-- Optional trailing-stop risk guard: additive risk-managed exit columns for pick_gradings.
-- All columns are nullable. Existing day-1 and day-5 grading, hit rates and scorecards do not read them.
-- Written only for picks graded after the guard is enabled (TRAILING_STOP_ENABLED). Old rows stay NULL.
--   risk_exit_price        exit price of the stop (or the max-hold close)
--   risk_exit_date_utc     bar_time_utc of the exit session
--   risk_exit_return_pct   direction-adjusted return from the entry open to the risk-managed exit
--   risk_exit_reason       'stop' (stop was hit) or 'max_hold' (held to the max-hold close)
--   risk_exit_stop_pct     stop distance used, percent of price (ATR14 x multiplier)
--   risk_exit_config       e.g. 'atr1.0_hold5'

ALTER TABLE pick_gradings
  ADD COLUMN IF NOT EXISTS risk_exit_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS risk_exit_date_utc TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS risk_exit_return_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS risk_exit_reason TEXT,
  ADD COLUMN IF NOT EXISTS risk_exit_stop_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS risk_exit_config TEXT;
