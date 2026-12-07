"""Per-sector accuracy block for the morning picks output (read-only, research only).

For each sector that appears in a session's overnight picks, report the trailing
right-direction rate from pick_gradings:

* day-1: share of graded picks with day1_return_pct > 0 (direction-adjusted,
  same definition as apps/worker grade-picks and scripts/sector-win-rate.py)
* day-5: same on day5_return_pct
* each (ticker, entry date, direction) is counted once, so repeat picks from
  several runs do not inflate n; the graded-row count is shown beside it
* day-1 "beat sector ETF": share of picks whose day-1 return beat the same-side
  return of their sector ETF (SPY for OTC or a sector without an ETF), from pick_gradings.day1_excess_pct
  (needs migration 0008 and the benchmark backfill; "n/a" until then)
* n, wins, and a Wilson 95% interval; cells under --min-n graded picks are
  marked as small samples ("thin") and should be read as noise

No lookahead: only picks whose exit bar is dated before the session date count
(day-1 uses day1_exit_date_utc, day-5 uses day5_exit_date_utc).

This module does not change pick logic, scoring, thresholds, schedules, or the
database. It opens a read-only Postgres session and prints Markdown or JSON.

Usage:
  python scripts/sector_accuracy.py                     # today's session (ET)
  python scripts/sector_accuracy.py --date 2026-12-03   # a past session
  python scripts/sector_accuracy.py --format json --window-days 30 --min-n 30
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from dataclasses import asdict, dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
DEFAULT_WINDOW_DAYS = 30  # matches DIGEST_SETUP_ROLLING_DAYS in @mrd/scoring
DEFAULT_MIN_N = 30

# Overnight picks for a session: scout reports created after the prior weekday's
# 16:00 ET close and before this session's 09:30 ET open. Fixture rows excluded,
# mirroring packages/db digest-queries.
SESSION_PICKS_SQL = """
SELECT COALESCE(NULLIF(btrim(cr.sector), ''), '(no sector)') AS sector, count(*)::int AS picks
FROM candidate_reports cr
WHERE cr.agent_name = 'sector_scout'
  AND cr.model_provider <> 'fixture'
  AND upper(cr.ticker) NOT IN ('FIX1', 'FIX2')
  AND cr.created_at_utc >= %(start_utc)s
  AND cr.created_at_utc <  %(end_utc)s
GROUP BY 1
ORDER BY 1
"""

# One row per (ticker, entry date ET, direction): repeat picks share the same bars, so the
# earliest report is kept. raw_n counts graded rows before that de-duplication.
# {excess1} / {excess5} are the benchmark-relative columns, or NULL when migration 0008 is absent.
TRAILING_SQL_TEMPLATE = """
WITH scoped AS (
  SELECT COALESCE(NULLIF(btrim(cr.sector), ''), '(no sector)') AS sector,
         upper(pg.ticker) AS tkr,
         (pg.entry_date_utc AT TIME ZONE 'America/New_York')::date AS entry_et,
         pg.direction,
         pg.report_date_utc,
         pg.entry_date_utc,
         pg.day1_return_pct, pg.day1_exit_date_utc,
         pg.day5_return_pct, pg.day5_exit_date_utc,
         {excess1} AS day1_excess_pct,
         {excess5} AS day5_excess_pct
  FROM pick_gradings pg
  JOIN candidate_reports cr ON cr.id = pg.candidate_report_id
  WHERE cr.model_provider <> 'fixture'
    AND upper(pg.ticker) NOT IN ('FIX1', 'FIX2')
    AND pg.entry_date_utc IS NOT NULL
), unique_picks AS (
  SELECT DISTINCT ON (tkr, entry_et, direction) *
  FROM scoped
  ORDER BY tkr, entry_et, direction, report_date_utc
), raw AS (
  SELECT sector,
         count(*) FILTER (WHERE day1_return_pct IS NOT NULL
                            AND day1_exit_date_utc < %(cutoff_utc)s
                            AND entry_date_utc >= %(window_start_utc)s)::int AS raw_n
  FROM scoped
  GROUP BY 1
)
SELECT u.sector,
       max(raw.raw_n)::int AS raw_n,
       count(*) FILTER (WHERE u.day1_return_pct IS NOT NULL
                          AND u.day1_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d1_n,
       count(*) FILTER (WHERE u.day1_return_pct > 0
                          AND u.day1_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d1_wins,
       count(*) FILTER (WHERE u.day1_excess_pct IS NOT NULL
                          AND u.day1_return_pct IS NOT NULL
                          AND u.day1_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d1x_n,
       count(*) FILTER (WHERE u.day1_excess_pct > 0
                          AND u.day1_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d1x_wins,
       avg(u.day1_excess_pct) FILTER (WHERE u.day1_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s) AS d1_avg_excess,
       count(*) FILTER (WHERE u.day5_return_pct IS NOT NULL
                          AND u.day5_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d5_n,
       count(*) FILTER (WHERE u.day5_return_pct > 0
                          AND u.day5_exit_date_utc < %(cutoff_utc)s
                          AND u.entry_date_utc >= %(window_start_utc)s)::int AS d5_wins
FROM unique_picks u
JOIN raw ON raw.sector = u.sector
GROUP BY u.sector
"""

BENCHMARK_COLUMNS_SQL = """
SELECT count(*) FROM information_schema.columns
WHERE table_name = 'pick_gradings' AND column_name IN ('day1_excess_pct', 'day5_excess_pct')
"""


def trailing_sql(has_benchmark_columns: bool) -> str:
    return TRAILING_SQL_TEMPLATE.format(
        excess1="pg.day1_excess_pct" if has_benchmark_columns else "NULL::double precision",
        excess5="pg.day5_excess_pct" if has_benchmark_columns else "NULL::double precision",
    )


@dataclass(frozen=True)
class Rate:
    n: int
    wins: int
    rate_pct: float | None
    ci_low_pct: float | None
    ci_high_pct: float | None
    thin: bool


@dataclass(frozen=True)
class SectorAccuracy:
    sector: str
    picks_today: int
    graded_rows: int  # graded rows before de-duplication
    day1: Rate  # unique picks
    day1_vs_etf: Rate  # unique picks that beat their sector ETF
    day1_avg_excess_pct: float | None
    day5: Rate


def wilson_interval(wins: int, n: int, z: float = 1.96) -> tuple[float, float] | None:
    """Wilson score interval in percent, or None when n is 0."""
    if n <= 0:
        return None
    p = wins / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (round(100 * (centre - half), 1), round(100 * (centre + half), 1))


def make_rate(wins: int, n: int, min_n: int) -> Rate:
    if n <= 0:
        return Rate(n=0, wins=0, rate_pct=None, ci_low_pct=None, ci_high_pct=None, thin=True)
    ci = wilson_interval(wins, n)
    assert ci is not None
    return Rate(n=n, wins=wins, rate_pct=round(100 * wins / n, 1), ci_low_pct=ci[0], ci_high_pct=ci[1], thin=n < min_n)


def prior_weekday(d: date) -> date:
    d -= timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def session_bounds_utc(session: date) -> tuple[datetime, datetime]:
    """Prior weekday 16:00 ET to session 09:30 ET, as aware UTC datetimes.

    Market holidays are not skipped; a holiday simply widens the overnight window.
    """
    start = datetime.combine(prior_weekday(session), datetime.min.time(), ET).replace(hour=16)
    end = datetime.combine(session, datetime.min.time(), ET).replace(hour=9, minute=30)
    return start.astimezone(ZoneInfo("UTC")), end.astimezone(ZoneInfo("UTC"))


def build_rows(session_picks: dict[str, int], trailing: dict[str, dict[str, int]], min_n: int) -> list[SectorAccuracy]:
    rows = []
    for sector in sorted(session_picks):
        t = trailing.get(sector, {})
        rows.append(
            SectorAccuracy(
                sector=sector,
                picks_today=session_picks[sector],
                graded_rows=t.get("raw_n", t.get("d1_n", 0)),
                day1=make_rate(t.get("d1_wins", 0), t.get("d1_n", 0), min_n),
                day1_vs_etf=make_rate(t.get("d1x_wins", 0), t.get("d1x_n", 0), min_n),
                day1_avg_excess_pct=(
                    None if t.get("d1_avg_excess") is None else round(float(t["d1_avg_excess"]), 2)
                ),
                day5=make_rate(t.get("d5_wins", 0), t.get("d5_n", 0), min_n),
            )
        )
    return rows


def _fmt(rate: Rate, empty: str = "no graded picks") -> str:
    if rate.n == 0:
        return empty
    mark = " (thin)" if rate.thin else ""
    return f"{rate.rate_pct}% of {rate.n} (95% CI {rate.ci_low_pct} to {rate.ci_high_pct}){mark}"


def render_markdown(session: date, window_days: int, min_n: int, rows: list[SectorAccuracy]) -> str:
    out = [
        f"### Sector accuracy, trailing {window_days} days (as of {session.isoformat()} open)",
        "",
        "Right direction = direction-adjusted return above zero, from the desk's own graded picks. "
        "Each ticker, entry day, and side is counted once (repeat picks from several runs are not stacked); "
        "the graded-row count is shown for comparison. "
        "'Beat sector ETF' counts a pick only if it beat its sector ETF (SPY for OTC or a sector without an ETF) over the same window, "
        "so a rising market gets no credit. "
        f"'(thin)' means fewer than {min_n} graded picks, so treat that rate as noise. "
        "A 95% range that includes 50% is not distinguishable from a coin flip.",
        "",
        "| Sector | Picks today | Graded rows | Day-1 right direction (unique picks) | Day-1 beat sector ETF | Day-1 avg excess | Day-5 right direction |",
        "|---|---|---|---|---|---|---|",
    ]
    if not rows:
        out.append("| (no overnight picks found for this session) | 0 | | | | | |")
    for r in rows:
        excess = "n/a" if r.day1_avg_excess_pct is None else f"{r.day1_avg_excess_pct:+.2f}%"
        out.append(
            f"| {r.sector} | {r.picks_today} | {r.graded_rows} | {_fmt(r.day1)} | "
            f"{_fmt(r.day1_vs_etf, 'n/a')} | {excess} | {_fmt(r.day5)} |"
        )
    return "\n".join(out) + "\n"


def load_database_url() -> str:
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    env_path = Path(__file__).resolve().parents[1] / ".env"
    if env_path.is_file():
        for raw in env_path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line.startswith("DATABASE_URL=") and not line.startswith("#"):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL is not set in the environment or the desk .env file.")


def fetch(session: date, window_days: int) -> tuple[dict[str, int], dict[str, dict[str, int]]]:
    import psycopg2
    from psycopg2.extras import RealDictCursor

    start_utc, end_utc = session_bounds_utc(session)
    cutoff_utc = datetime.combine(session, datetime.min.time(), ET).astimezone(ZoneInfo("UTC"))
    window_start_utc = cutoff_utc - timedelta(days=window_days)
    conn = psycopg2.connect(load_database_url())
    conn.set_session(readonly=True)
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(SESSION_PICKS_SQL, {"start_utc": start_utc, "end_utc": end_utc})
            picks = {r["sector"]: r["picks"] for r in cur.fetchall()}
            cur.execute(BENCHMARK_COLUMNS_SQL)
            has_benchmark = cur.fetchone()["count"] == 2
            cur.execute(trailing_sql(has_benchmark), {"cutoff_utc": cutoff_utc, "window_start_utc": window_start_utc})
            trailing = {r["sector"]: dict(r) for r in cur.fetchall()}
    finally:
        conn.close()
    return picks, trailing


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--date", help="Session date YYYY-MM-DD in ET (default: today in ET)")
    ap.add_argument("--window-days", type=int, default=DEFAULT_WINDOW_DAYS)
    ap.add_argument("--min-n", type=int, default=DEFAULT_MIN_N)
    ap.add_argument("--format", choices=("md", "json"), default="md")
    args = ap.parse_args(argv)
    session = date.fromisoformat(args.date) if args.date else datetime.now(ET).date()
    picks, trailing = fetch(session, args.window_days)
    rows = build_rows(picks, trailing, args.min_n)
    if args.format == "json":
        print(json.dumps({"session_date_et": session.isoformat(), "window_days": args.window_days,
                          "min_n": args.min_n, "sectors": [asdict(r) for r in rows]}, indent=2))
    else:
        sys.stdout.write(render_markdown(session, args.window_days, args.min_n, rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
