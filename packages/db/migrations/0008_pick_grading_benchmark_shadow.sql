-- Benchmark-relative grading and shadow tags for pick_gradings.
-- All columns are nullable and additive: existing grading and scorecards keep working.
--   benchmark_symbol            sector ETF (SPY for OTC) used for the excess return
--   day{1,5}_benchmark_return_pct  the ETF's long-side return over the same entry open to exit close
--   day{1,5}_excess_pct         direction-adjusted pick return minus the ETF's same-side return
--   mom5_aligned                side-aligned 5-day momentum from closes before the entry session
--   shadow_tags                 JSON array of shadow tags (scored only, they never filter picks)
--   extras_version              set once benchmark and tags are complete for the row

ALTER TABLE pick_gradings
  ADD COLUMN IF NOT EXISTS benchmark_symbol TEXT,
  ADD COLUMN IF NOT EXISTS day1_benchmark_return_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS day5_benchmark_return_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS day1_excess_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS day5_excess_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS mom5_aligned DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS shadow_tags JSONB,
  ADD COLUMN IF NOT EXISTS extras_version TEXT;

CREATE INDEX IF NOT EXISTS pick_gradings_extras_version_idx ON pick_gradings(extras_version);
