# Small-gap forward test (read-only)

Data collection and reporting only. No scoring, ranking, confidence, pick selection, or published/shown pick changed. No trades, no paper trades. No vendor spend.

## The question

Do picks whose **entry gap** is small hit less often than the rest?

- Entry gap = (entry-day open - prior session close) / prior session close, in percent. The entry-day open is the same open grading already uses as the entry price. The prior close is the last close of the exchange-calendar session just before the entry session, from the desk's own stored Alpaca `1Day` bars in `market_bars`.
- `small_gap` = absolute entry gap strictly under **1%**.
- In the 2026-12-07 read-only cuts of the stored picks (Alpaca-graded, unique picks), small-gap picks hit about 49.3% and the rest about 52.8%. That rule was found by mining the same history (it held across date thirds and a day-cluster test, but it is not monotone across gap deciles), so those picks are **in-sample**. It is a hypothesis, not a finding.

## What was added

- **Migration `0010_pick_grading_entry_gap.sql`**: nullable `pick_gradings.entry_gap_pct` and `pick_gradings.small_gap`. Nothing in grading, scoring, or ranking reads them.
- **Grading time**: `grade-picks` computes the gap for each pick it grades and writes it with the grading (`apps/worker/src/processors/entry-gap.ts`). If it cannot (prior bar not stored), the columns stay NULL; it never guesses from an older bar. If the columns are not migrated yet, the grading is saved without them.
- **Backfill**: the nightly `grade-picks` run fills missing gaps for older graded rows (up to 1,000 a run) from stored bars only. One-pass backfill: `pnpm --filter @mrd/api exec tsx ../worker/src/backfill-entry-gap.ts [--limit N]`.
- **Read-only breakdown**: `GET /v1/accuracy/small-gap` and a section at the bottom of the Accuracy dashboard page (`/dashboard/accuracy`). Logic is `packages/scoring/src/small-gap.ts`.

## How to read it

- Two windows are always shown separately: **Forward** (entry date on or after `2026-12-07`) and **In-sample** (before that). Never read the in-sample gap as evidence; it is where the rule came from.
- Per bucket (small gap, rest): unique picks (same dedupe as the accuracy page), day-1 and day-5 right-direction rate with a Wilson 95% range, average return, and "thin" under 30 picks. "Rest minus small" is the hit-rate difference in points with a Newcombe 95% interval.
- Gaps of 40% or more (either way) are excluded and counted as suspect, because they are almost always unadjusted splits or bad bars. Picks with no logged gap are counted and left out of both buckets.
- The ranges treat picks as independent. Picks cluster by day, so real uncertainty is wider than shown.
- **Status is always UNVERIFIED** until the forward window has at least 20 entry sessions and 300 unique picks in each bucket, and then it stays UNVERIFIED until a second, independent recompute (for example the Databento regular-session rescore) agrees.

## Schedule

- Forward window starts with entries on **2026-12-07**.
- First read: on or after **2026-12-31** (4 weeks; Jan 1 is a market holiday). Window ends **2027-01-15** (6 weeks).
- To stop: nothing needs to be turned off. The columns are inert; stopping just means not reading the section.
