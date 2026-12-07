from datetime import datetime, timedelta, timezone

import pytest

from market_engine import IMPLEMENTATION_PHASE, PACKAGE_NAME
from market_engine.indicators import IndicatorRequest, BarModel, compute_indicators


def _bar(
    symbol: str,
    ts: str,
    high: float,
    low: float,
    close: float,
    volume: float,
    open_: float | None = None,
    timeframe: str = "1Min",
) -> BarModel:
    open_px = close if open_ is None else open_
    return BarModel(
        symbol=symbol,
        timeframe=timeframe,
        bar_time_utc=ts,
        open=open_px,
        high=high,
        low=low,
        close=close,
        volume=volume,
    )


def _daily_stamps(count: int, start: datetime | None = None) -> list[str]:
    cursor = start or datetime(2026, 1, 2, 21, 0, tzinfo=timezone.utc)
    stamps: list[str] = []
    while len(stamps) < count:
        stamps.append(cursor.strftime("%Y-%m-%dT21:00:00.000Z"))
        cursor = cursor + timedelta(days=1)
    return stamps


def test_package_identity() -> None:
    assert PACKAGE_NAME == "market-engine"
    assert IMPLEMENTATION_PHASE == 9


def test_health_reports_phase_9() -> None:
    pytest.importorskip("fastapi")
    pytest.importorskip("pydantic")
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient
    from market_engine.app import app
    client = TestClient(app)
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["implementation_phase"] == 9


def test_daily_bar_prefers_stored_session_vwap() -> None:
    typical = (12 + 8 + 10) / 3
    bar = BarModel(
        symbol="AAPL",
        timeframe="1Day",
        bar_time_utc="2026-11-20T21:00:00.000Z",
        open=9,
        high=12,
        low=8,
        close=10,
        volume=1000,
        vwap=10.4,
    )
    result = compute_indicators(
        IndicatorRequest(
            symbol="AAPL",
            timeframe="1Day",
            as_of_utc="2026-11-20T22:00:00.000Z",
            bars=[bar],
        )
    )
    assert typical != 10.4
    assert result.vwap == 10.4
    assert result.last_close == 10


def test_vwap_from_supplied_session_bars() -> None:
    bars = [
        _bar("FIX1", "2026-01-05T14:30:00.000Z", high=10, low=8, close=9, volume=100, open_=9),
        _bar("FIX1", "2026-01-05T15:30:00.000Z", high=12, low=10, close=11, volume=300, open_=10),
    ]
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Min",
            as_of_utc="2026-01-05T16:00:00.000Z",
            bars=bars,
        )
    )
    # typical 9*100 + 11*300 = 4200; volume 400; VWAP 10.5
    assert result.vwap == 10.5
    assert result.last_close == 11
    assert result.bar_count == 2
    assert "vwap" not in result.missing


def test_missing_bars_do_not_become_zero() -> None:
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Day",
            as_of_utc="2026-01-05T21:00:00.000Z",
            bars=[],
        )
    )
    assert result.vwap is None
    assert result.atr_14 is None
    assert result.relative_volume is None
    assert result.avg_dollar_volume_20d is None
    assert result.last_close is None
    assert result.bar_count == 0
    assert "vwap" in result.missing
    assert "atr_14" in result.missing
    assert "relative_volume" in result.missing
    assert 0 not in (
        result.vwap,
        result.atr_14,
        result.relative_volume,
        result.avg_dollar_volume_20d,
    )


def test_zero_volume_session_vwap_is_null() -> None:
    bars = [
        _bar("FIX1", "2026-01-05T14:30:00.000Z", high=10, low=8, close=9, volume=0, open_=9),
    ]
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Min",
            as_of_utc="2026-01-05T16:00:00.000Z",
            bars=bars,
        )
    )
    assert result.vwap is None
    assert "vwap" in result.missing
    assert result.last_close == 9


def test_atr_14_from_constant_true_range() -> None:
    stamps = _daily_stamps(15)
    bars = [
        _bar(
            "FIX1",
            stamp,
            high=2.0,
            low=1.0,
            close=1.5,
            volume=1_000,
            open_=1.5,
            timeframe="1Day",
        )
        for stamp in stamps
    ]
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Day",
            as_of_utc="2026-01-20T21:00:00.000Z",
            bars=bars,
        )
    )
    # 14 true ranges of 1.0 after the first bar → ATR-14 = 1.0
    assert result.atr_14 == 1.0
    assert "atr_14" not in result.missing


def test_atr_insufficient_bars_is_null_not_zero() -> None:
    bars = [
        _bar(
            "FIX1",
            "2026-01-02T21:00:00.000Z",
            high=2,
            low=1,
            close=1.5,
            volume=1000,
            open_=1.5,
            timeframe="1Day",
        ),
        _bar(
            "FIX1",
            "2026-01-05T21:00:00.000Z",
            high=2,
            low=1,
            close=1.5,
            volume=1000,
            open_=1.5,
            timeframe="1Day",
        ),
    ]
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Day",
            as_of_utc="2026-01-05T21:00:00.000Z",
            bars=bars,
        )
    )
    assert result.atr_14 is None
    assert result.relative_volume is None
    assert "atr_14" in result.missing
    assert "insufficient_bars_for_atr_14" in result.data_quality_flags


def test_relative_volume_uses_prior_lookback_mean() -> None:
    stamps = _daily_stamps(21)
    bars = []
    for index, stamp in enumerate(stamps):
        volume = 30.0 if index == 20 else 10.0
        bars.append(
            _bar(
                "FIX1",
                stamp,
                high=11,
                low=9,
                close=10,
                volume=volume,
                open_=10,
                timeframe="1Day",
            )
        )
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Day",
            as_of_utc="2026-01-31T21:00:00.000Z",
            bars=bars,
        )
    )
    assert result.relative_volume == 3.0
    # Last 20 of 21 bars: 19×10 + 1×30 volume at close 10 → 110
    assert result.avg_dollar_volume_20d == 110.0


def test_future_bars_after_as_of_are_ignored() -> None:
    bars = [
        _bar(
            "FIX1",
            "2026-09-20T21:00:00.000Z",
            high=12,
            low=10,
            close=11,
            volume=100,
            open_=11,
            timeframe="1Day",
        ),
    ]
    result = compute_indicators(
        IndicatorRequest(
            symbol="FIX1",
            timeframe="1Day",
            as_of_utc="2026-09-15T21:00:00.000Z",
            bars=bars,
        )
    )
    assert result.bar_count == 0
    assert result.vwap is None
    assert "bars_after_as_of_utc" in result.data_quality_flags


def test_http_indicators_round_trip() -> None:
    pytest.importorskip("fastapi")
    pytest.importorskip("pydantic")
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient
    from market_engine.app import app
    client = TestClient(app)
    payload = {
        "symbol": "FIX1",
        "timeframe": "1Min",
        "as_of_utc": "2026-01-05T16:00:00.000Z",
        "bars": [
            {
                "symbol": "FIX1",
                "timeframe": "1Min",
                "bar_time_utc": "2026-01-05T14:30:00.000Z",
                "open": 9,
                "high": 10,
                "low": 8,
                "close": 9,
                "volume": 100,
                "vwap": None,
                "trade_count": None,
            },
            {
                "symbol": "FIX1",
                "timeframe": "1Min",
                "bar_time_utc": "2026-01-05T15:30:00.000Z",
                "open": 10,
                "high": 12,
                "low": 10,
                "close": 11,
                "volume": 300,
                "vwap": None,
                "trade_count": None,
            },
        ],
    }
    response = client.post("/v1/indicators", json=payload)
    assert response.status_code == 200
    body = response.json()
    assert body["vwap"] == 10.5
    assert body["symbol"] == "FIX1"
    assert body["bar_count"] == 2
