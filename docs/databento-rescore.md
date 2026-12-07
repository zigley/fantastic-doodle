# Databento rescore of desk pick accuracy (2026-12-06)

Research only. No desk logic changed. Data: Databento EQUS.MINI (consolidated US equities, mini feed), 4,612 picks, entries 2026-09-21 to 2026-12-04.
Cost: $0.7994 total of the Databento credit (guard ledger, `data/databento/guard_ledger.jsonl`), every pull checked with `metadata.get_cost` first, no pull near the $5 cap.

## Warning: EQUS.MINI `ohlcv-1d` bars are all-hours, not regular session

The daily bar covers 4:00 AM to 8:00 PM ET. Its open is a premarket print and its close is an after-hours print. Any backtest that uses it as "open of the session" or "close of the session"
(including the earlier Databento `daily_open` backtest, 50.7% day-1 / 49.7% day-5 on 3,189 picks) is measuring the wrong thing. `verify_daily_bar.py` shows this directly.
Correct regular-session prices must be built from `ohlcv-1m`: open = first bar at or after 9:30 ET, close = last bar before 16:00 ET (13:00 on 2026-11-27). The closing-auction print is
approximated by the 15:59 bar close (not verified against the official close).

## Rescored accuracy (regular-session open to close, win = direction-adjusted return > 0)

| set | n | day-1 hit (95% CI) | day-5 hit | day-1 vs sector ETF |
|---|---|---|---|---|
| all scored rows (as the desk grades) | 4,364 | 52.0% (50.6-53.5; day-cluster 50.1-54.0) | 50.7% (n 3,921) | 53.8% |
| deduped on ticker, entry date, direction | 3,649 | 51.4% (49.8-53.1) | 50.5% (n 3,274) | 53.1% |

Gap-inclusive (prior close to close) day-1: 53.0% all rows, 53.2% deduped. 177 OTC picks and 38 other tickers (ADRs, symbols not in the feed) are unscorable. 4 rows with suspect split moves are dropped.
Duplicates (the same ticker, day and direction picked by several runs) are 16% of rows, so per-sector counts on the desk page overstate sample size.

By sector (all rows, day-1 hit; vs sector ETF): Consumer Discretionary 47.6 (46.8), Energy 55.1 (57.6), Financials 53.2 (56.1), Health Care 52.9 (57.1), Industrials 55.9 (53.4),
Information Technology 49.4 (52.6), Small Cap 51.5 (53.0). Every sector interval includes 50%.

Reconciliation with the desk's own Alpaca-based grading on the same 4,360 picks: day-1 hit 52.2% vs 52.0%, sign agreement 95.5% day-1 and 98.8% day-5, return correlation 0.989.
The desk's grading is sound. The bad number was the all-hours Databento bars.

## Signals

No pick filter survives out of sample. Details in `scripts/databento_rescore/` outputs:

- Walk-forward ridge logistic on gap, premarket gap, rel volume, dollar ADV, price band, ATR, momentum, confidence, sector, setup family: raw-win AUC 0.486 (null 95% 0.473-0.518), so no skill.
- Same model on win vs sector ETF: AUC 0.526, above the within-day label-shuffle null (0.478-0.519, p about 0.005), top-half minus bottom-half 3.2 pts (null p 0.05). Weak, relative-only, not shown to be tradable.
- Dropping the bottom third by side-aligned 5-day momentum: raw win 51.6% to 53.3% walk-forward, but day-cluster CI of the gain is -1.5 to +5.0 pts, the day-5 result reverses (kept 45.9%, removed 55.2%), and it beats baseline in 3 of 6 weeks. Not recommended.
- Price band, Consumer Discretionary avoid rule, gap size, relative volume: flips between train and test halves or no gain.
- Setups worth shadow tracking only (many setups tested, so treat as leads): earnings_beat_guidance_raise 67.9% (57/84, long, consistent train 64% / test 74%, only 18 entry dates); analyst_initiation 34.5% (29/84 long, train 53% / test 20%).

## Critic pass (independent code path, `critic_c1.py`, `critic_null.py`)

- 300 random deduped picks re-derived from raw 1m parquet with separate entry-date logic: entry date, open, day-1 close, day-5 return, prior close all matched 300 of 300; 20-day ADV matched within 3% on 300 of 300.
- 0 of 4,368 scored picks have an entry open at or before the pick timestamp (no lookahead). 0 entered before the pick date.
- Within-day label-shuffle null (200 runs) centered at AUC 0.499 / 0.498, confirming the walk-forward pipeline has no built-in bias.
- Not cross-checked (UNVERIFIED): 15:59 bar close vs official closing auction, suspect-split threshold choices, and whether picks created in-session were gradeable at the first listed price.
