-- Self-grading scorecard: forward returns for past picks
-- Idempotent nightly computation of day-1 and day-5 returns for every report pick

CREATE TABLE IF NOT EXISTS pick_gradings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_report_id UUID NOT NULL REFERENCES candidate_reports(id) ON DELETE CASCADE,
  ticker TEXT NOT NULL,
  direction TEXT NOT NULL, -- long, short (normalized from upside_watch, downside_watch, avoid)
  setup_type TEXT NOT NULL,
  confidence_score INTEGER,
  report_date_utc TIMESTAMP WITH TIME ZONE NOT NULL, -- date of the research run/report
  entry_price DOUBLE PRECISION, -- open of first session after report
  entry_date_utc TIMESTAMP WITH TIME ZONE, -- bar_time_utc of entry bar
  day1_exit_price DOUBLE PRECISION, -- close at day 1
  day1_exit_date_utc TIMESTAMP WITH TIME ZONE,
  day1_return_pct DOUBLE PRECISION, -- (exit - entry) / entry * 100 for long; (entry - exit) / entry * 100 for short
  day5_exit_price DOUBLE PRECISION, -- close at day 5
  day5_exit_date_utc TIMESTAMP WITH TIME ZONE,
  day5_return_pct DOUBLE PRECISION,
  graded_at_utc TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  created_at_utc TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  UNIQUE(candidate_report_id)
);

CREATE INDEX IF NOT EXISTS pick_gradings_ticker_idx ON pick_gradings(ticker);
CREATE INDEX IF NOT EXISTS pick_gradings_report_date_idx ON pick_gradings(report_date_utc DESC);
CREATE INDEX IF NOT EXISTS pick_gradings_direction_idx ON pick_gradings(direction);
CREATE INDEX IF NOT EXISTS pick_gradings_setup_type_idx ON pick_gradings(setup_type);
CREATE INDEX IF NOT EXISTS pick_gradings_confidence_idx ON pick_gradings(confidence_score);
