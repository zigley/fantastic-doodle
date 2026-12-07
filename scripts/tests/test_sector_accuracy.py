"""Pure-function tests for scripts/sector_accuracy.py (no database needed)."""
import importlib.util
import sys
from datetime import date
from pathlib import Path

spec = importlib.util.spec_from_file_location("sector_accuracy", Path(__file__).resolve().parents[1] / "sector_accuracy.py")
sa = importlib.util.module_from_spec(spec)
sys.modules["sector_accuracy"] = sa  # dataclasses need the module registered
spec.loader.exec_module(sa)


def test_wilson_known_value():
    # 1616 of 3189 is the Dec 3 backtest day-1 headline; interval 48.9 to 52.4.
    assert sa.wilson_interval(1616, 3189) == (48.9, 52.4)
    assert sa.wilson_interval(0, 0) is None


def test_thin_marker_and_empty():
    assert sa.make_rate(10, 20, 30).thin is True
    assert sa.make_rate(20, 40, 30).thin is False
    empty = sa.make_rate(0, 0, 30)
    assert empty.rate_pct is None and empty.thin is True


def test_session_bounds_monday_reaches_back_to_friday_close():
    start, end = sa.session_bounds_utc(date(2026, 11, 30))  # Monday
    assert start.isoformat() == "2026-11-27T21:00:00+00:00"  # Fri 16:00 ET
    assert end.isoformat() == "2026-11-30T14:30:00+00:00"    # Mon 09:30 ET


def test_render_includes_every_sector_and_no_graded_note():
    rows = sa.build_rows({"OTC": 3, "Energy": 5}, {"Energy": {"d1_n": 64, "d1_wins": 42, "d5_n": 0, "d5_wins": 0}}, 30)
    md = sa.render_markdown(date(2026, 12, 3), 30, 30, rows)
    assert "| Energy | 5 | 64 | 65.6% of 64" in md
    assert "| OTC | 3 | 0 | no graded picks | n/a | n/a | no graded picks |" in md


def test_dedupe_counts_and_etf_columns_render():
    trailing = {
        "Energy": {
            "raw_n": 120, "d1_n": 100, "d1_wins": 55,
            "d1x_n": 100, "d1x_wins": 56, "d1_avg_excess": 0.1234,
            "d5_n": 90, "d5_wins": 45,
        }
    }
    row = sa.build_rows({"Energy": 4}, trailing, 30)[0]
    assert row.graded_rows == 120 and row.day1.n == 100
    assert row.day1_vs_etf.rate_pct == 56.0 and row.day1_avg_excess_pct == 0.12
    md = sa.render_markdown(date(2026, 12, 3), 30, 30, [row])
    assert "| Energy | 4 | 120 | 55.0% of 100" in md
    assert "56.0% of 100" in md and "+0.12%" in md


def test_trailing_sql_handles_missing_benchmark_columns():
    assert "pg.day1_excess_pct" in sa.trailing_sql(True)
    sql = sa.trailing_sql(False)
    assert "pg.day1_excess_pct" not in sql and "NULL::double precision" in sql
    assert "DISTINCT ON (tkr, entry_et, direction)" in sql
