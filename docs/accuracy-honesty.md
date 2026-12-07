# Accuracy honesty: unique picks, ranges, sector ETF

Display and measurement only. No pick, score, threshold, schedule, or filter changed.

## What it adds

- **Dashboard page `/dashboard/accuracy`** (API `GET /v1/accuracy`). Per sector and overall:
  - Graded rows and unique picks. A pick is a unique (ticker, entry date ET, side); repeat picks from several runs count once (about 16% of graded rows in the 2026-12-06 rescore).
  - Day-1 and day-5 right-direction rate with a Wilson 95% range. A range that includes 50% is not distinguishable from a coin flip. Fewer than 30 picks is marked thin.
  - Day-1 and day-5 "beat sector ETF" rate and average excess return. Excess is the pick's direction-adjusted return minus the same-side return of its sector ETF over the same entry open and exit close. Benchmarks: XLK, XLV, XLE, XLF, XLI, XLY, IWM; SPY for OTC and any sector without an ETF.
- **Scorecard card on Today**: day-1 and day-5 hit rates now show a 95% range and a note that counts there are graded rows.
- **`scripts/sector_accuracy.py`** (the premarket-picks block): unique-pick counts with the graded-row count beside them, plus a day-1 beat-sector-ETF column and average excess.
- **Grading data**: migration `0008` adds benchmark columns to `pick_gradings`. `grade-picks` fills them for new picks and backfills older rows (up to 1,000 per nightly run). Benchmark bars come from the desk's own Alpaca daily bars; the daily market-data ingest now always includes the 8 benchmark symbols. No Databento needed live.

## Removed: shadow tags

PR #101 also stored three quiet-tracking shadow tags (`momentum_bottom_third`, `earnings_beat_guidance_raise`, `analyst_initiation`) and scored them on the accuracy page. They were removed on 2026-12-07 at Zach's request: the tagging code, the accuracy page section, and the API `shadow` block are gone, and the stored tags were cleared. The nullable `shadow_tags` and `mom5_aligned` columns from migration `0008` still exist in the database but are unused and empty, so no migration was needed. The setup-type weights in `packages/scoring/src/setup-weights.ts` are a separate, older feature and were not touched.

## Small-gap forward test

Migration `0010` logs each graded pick's entry gap and a `small_gap` flag (under 1%), and the Accuracy page has a read-only small-gap-vs-rest section with forward and in-sample windows labeled separately and a standing UNVERIFIED label. Data collection only. See `docs/small-gap-forward-test.md`.

## Reading the numbers

The 2026-12-06 rescore (Databento regular-session bars, `docs/databento-rescore.md`) found day-1 hit 52.0% on 4,364 graded rows (51.4% on 3,649 unique picks), with a 95% range that is close to 50%. Treat it as roughly a coin flip with a small, unproven tilt.
