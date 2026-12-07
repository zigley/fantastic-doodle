# Sector accuracy block (morning picks)

`scripts/sector_accuracy.py` prints a per-sector accuracy table for the sectors in a session's overnight picks, so each morning's picks show how that sector's past picks have done. It is research output only.

What it reports, per sector in that morning's picks:

- Day-1 and day-5 right-direction rate over the trailing 30 days (default), from `pick_gradings` (direction-adjusted return above zero, the same definition as `grade-picks` and `scripts/sector-win-rate.py`).
- Each (ticker, entry date, side) is counted once, so repeat picks from several runs do not inflate n. The graded-row count is shown beside it.
- Day-1 "beat sector ETF" rate and average excess return (sector ETF, SPY for OTC), from the benchmark columns added by migration 0008. Shows n/a until the benchmark backfill has run. See docs/accuracy-honesty.md.
- n, wins, and a Wilson 95% range. Cells with fewer than 30 graded picks are marked `(thin)`. If the 95% range includes 50%, the rate is not distinguishable from a coin flip.
- "no graded picks" when a sector has no graded outcomes (OTC today: no daily bars, so `grade-picks` skips it).

Guarantees:

- Read-only Postgres session. No writes, no schema change.
- No lookahead: a pick counts only if its day-1 (or day-5) exit bar is dated before the session date.
- Does not touch pick logic, scoring, thresholds, schedules, the worker, the API, or the web app.

Run it:

```powershell
python scripts/sector_accuracy.py                      # today (ET)
python scripts/sector_accuracy.py --date 2026-12-03    # a past session
python scripts/sector_accuracy.py --format json        # machine-readable
python -m pytest scripts/tests/test_sector_accuracy.py -q
```

Hook into the morning picks (opt-in, not enabled): the premarket picks routine already pulls the API and writes a Markdown digest. To add the block, have that routine run `python scripts/sector_accuracy.py --date <session date>` after its pull and paste the output under the picks. Nothing in the running desk calls this script, so enabling it is a routine change that needs Zach's OK.

Window choice: 30 days matches `DIGEST_SETUP_ROLLING_DAYS` in `@mrd/scoring`. Fewer than about 100 graded picks per sector gives a 95% range of roughly plus or minus 10 points, so day-to-day changes in these rates are mostly noise.
