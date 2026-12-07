-- Small-gap forward test (read-only data collection): two nullable columns on pick_gradings.
-- Nothing reads them for scoring, ranking, confidence, or which picks are shown. They only feed the
-- read-only small-gap-vs-rest accuracy breakdown (GET /v1/accuracy/small-gap and the Accuracy page).
--   entry_gap_pct   (entry-day open - prior session close) / prior session close * 100, from the desk's own
--                   stored Alpaca 1Day bars. NULL when the prior session bar is not stored.
--   small_gap       true when abs(entry_gap_pct) < 1. NULL when entry_gap_pct is NULL.
-- Written when a pick is graded and backfilled for older graded rows from stored bars only (no vendor calls).

ALTER TABLE pick_gradings
  ADD COLUMN IF NOT EXISTS entry_gap_pct DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS small_gap BOOLEAN;
