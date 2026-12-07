from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any


def _finite_or_none(value: float | None) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)) and math.isfinite(float(value)):
        return float(value)
    return None


def _round_or_none(value: float | None, digits: int = 6) -> float | None:
    rounded = _finite_or_none(value)
    if rounded is None:
        return None
    return round(rounded, digits)


@dataclass(frozen=True)
class BarModel:
    symbol: str
    timeframe: str
    bar_time_utc: str
    open: float
    high: float
    low: float
    close: float
    volume: float
    vwap: float | None = None
    trade_count: int | None = None


@dataclass
class IndicatorRequest:
    symbol: str
    timeframe: str
    as_of_utc: str
    bars: list[BarModel]
    atr_period: int = 14
    relative_volume_lookback: int = 20


@dataclass
class IndicatorResponse:
    symbol: str
    timeframe: str
    as_of_utc: str
    vwap: float | None
    atr_14: float | None
    relative_volume: float | None
    avg_dollar_volume_20d: float | None
    last_close: float | None
    day_change_pct: float | None
    prior_day_high: float | None
    prior_day_low: float | None
    bar_count: int
    missing: list[str]
    data_quality_flags: list[str] = field(default_factory=list)

    def model_dump(self) -> dict[str, Any]:
        return asdict(self)


def empty_indicators(
    symbol: str,
    timeframe: str,
    as_of_utc: str,
    flags: list[str] | None = None,
) -> IndicatorResponse:
    return IndicatorResponse(
        symbol=symbol,
        timeframe=timeframe,
        as_of_utc=as_of_utc,
        vwap=None,
        atr_14=None,
        relative_volume=None,
        avg_dollar_volume_20d=None,
        last_close=None,
        day_change_pct=None,
        prior_day_high=None,
        prior_day_low=None,
        bar_count=0,
        missing=[
            "vwap",
            "atr_14",
            "relative_volume",
            "avg_dollar_volume_20d",
            "last_close",
            "day_change_pct",
            "prior_day_high",
            "prior_day_low",
        ],
        data_quality_flags=flags or ["missing_bars"],
    )


def _parse_ts(value: str) -> datetime:
    normalized = value.replace("Z", "+00:00")
    parsed = datetime.fromisoformat(normalized)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def parse_indicator_request(payload: dict[str, Any]) -> IndicatorRequest:
    """Validate a JSON body without requiring Pydantic at import time."""
    if not isinstance(payload, dict):
        raise ValueError("indicator request must be an object")
    symbol = str(payload.get("symbol") or "")
    timeframe = str(payload.get("timeframe") or "")
    as_of_utc = str(payload.get("as_of_utc") or "")
    if not symbol or not timeframe or not as_of_utc:
        raise ValueError("symbol, timeframe, and as_of_utc are required")
    _parse_ts(as_of_utc)
    atr_period = int(payload.get("atr_period", 14))
    lookback = int(payload.get("relative_volume_lookback", 20))
    if atr_period <= 0 or lookback <= 0:
        raise ValueError("atr_period and relative_volume_lookback must be positive")
    raw_bars = payload.get("bars")
    if not isinstance(raw_bars, list):
        raise ValueError("bars must be an array")
    bars: list[BarModel] = []
    for item in raw_bars:
        if not isinstance(item, dict):
            raise ValueError("each bar must be an object")
        bars.append(
            BarModel(
                symbol=str(item["symbol"]),
                timeframe=str(item["timeframe"]),
                bar_time_utc=str(item["bar_time_utc"]),
                open=float(item["open"]),
                high=float(item["high"]),
                low=float(item["low"]),
                close=float(item["close"]),
                volume=float(item["volume"]),
                vwap=_finite_or_none(item.get("vwap") if item.get("vwap") is not None else None),
                trade_count=int(item["trade_count"]) if item.get("trade_count") is not None else None,
            )
        )
    return IndicatorRequest(
        symbol=symbol,
        timeframe=timeframe,
        as_of_utc=as_of_utc,
        bars=bars,
        atr_period=atr_period,
        relative_volume_lookback=lookback,
    )


def _session_vwap(session: list[dict[str, Any]]) -> float | None:
    if not session:
        return None
    # A daily bar already carries the provider session VWAP. One 1Day row would
    # otherwise collapse to (H+L+C)/3 and ignore that stored print.
    source = [row for row in session if row.get("vwap") is not None]
    if len(source) == len(session):
        weighted = 0.0
        total_volume = 0.0
        for row in source:
            volume = float(row["volume"])
            weighted += float(row["vwap"]) * volume
            total_volume += volume
        if (
            math.isfinite(total_volume)
            and total_volume > 0
            and math.isfinite(weighted)
        ):
            return weighted / total_volume
    weighted = 0.0
    total_volume = 0.0
    for row in session:
        typical = (row["high"] + row["low"] + row["close"]) / 3.0
        volume = float(row["volume"])
        weighted += typical * volume
        total_volume += volume
    if not math.isfinite(total_volume) or total_volume <= 0:
        return None
    if not math.isfinite(weighted):
        return None
    return weighted / total_volume


def _wilder_atr(rows: list[dict[str, Any]], period: int) -> float | None:
    if len(rows) < period + 1:
        return None
    true_ranges: list[float] = []
    for index in range(1, len(rows)):
        high = float(rows[index]["high"])
        low = float(rows[index]["low"])
        prev_close = float(rows[index - 1]["close"])
        true_ranges.append(
            max(high - low, abs(high - prev_close), abs(low - prev_close))
        )
    if len(true_ranges) < period:
        return None
    atr = sum(true_ranges[:period]) / period
    for value in true_ranges[period:]:
        atr = (atr * (period - 1) + float(value)) / period
    return atr if math.isfinite(atr) else None


def compute_indicators(request: IndicatorRequest) -> IndicatorResponse:
    matching = [
        bar
        for bar in request.bars
        if bar.symbol == request.symbol and bar.timeframe == request.timeframe
    ]
    if not matching:
        flags = ["missing_bars"]
        if request.bars:
            flags = ["symbol_not_in_supplied_bars"]
        return empty_indicators(
            request.symbol,
            request.timeframe,
            request.as_of_utc,
            flags=flags,
        )

    as_of = _parse_ts(request.as_of_utc)
    rows: list[dict[str, Any]] = []
    for bar in matching:
        ts = _parse_ts(bar.bar_time_utc)
        if ts > as_of:
            continue
        rows.append(
            {
                "bar_time_utc": bar.bar_time_utc,
                "ts": ts,
                "open": bar.open,
                "high": bar.high,
                "low": bar.low,
                "close": bar.close,
                "volume": bar.volume,
                "vwap": bar.vwap,
            }
        )
    rows.sort(key=lambda row: row["ts"])
    if not rows:
        return empty_indicators(
            request.symbol,
            request.timeframe,
            request.as_of_utc,
            flags=["bars_after_as_of_utc"],
        )

    last = rows[-1]
    last_close = _round_or_none(float(last["close"]))
    last_date = last["ts"].date()
    session = [row for row in rows if row["ts"].date() == last_date]
    vwap = _round_or_none(_session_vwap(session))
    atr_14 = _round_or_none(_wilder_atr(rows, request.atr_period))

    relative_volume = None
    lookback = request.relative_volume_lookback
    if len(rows) >= lookback + 1:
        last_volume = float(last["volume"])
        prior = [float(row["volume"]) for row in rows[-(lookback + 1) : -1]]
        mean_prior = float(sum(prior) / lookback) if prior else 0.0
        if mean_prior > 0 and math.isfinite(last_volume) and math.isfinite(mean_prior):
            relative_volume = _round_or_none(last_volume / mean_prior)

    avg_dollar_volume_20d = None
    if len(rows) >= 20:
        window = rows[-20:]
        dollars = [float(row["close"]) * float(row["volume"]) for row in window]
        avg_dollar_volume_20d = _round_or_none(float(sum(dollars) / 20))

    day_change_pct = None
    prior_day_high = None
    prior_day_low = None
    if len(rows) >= 2:
        previous = rows[-2]
        prev_close = float(previous["close"])
        if prev_close > 0 and last_close is not None:
            day_change_pct = _round_or_none(((last_close - prev_close) / prev_close) * 100)
        prior_day_high = _round_or_none(float(previous["high"]))
        prior_day_low = _round_or_none(float(previous["low"]))

    missing: list[str] = []
    if vwap is None:
        missing.append("vwap")
    if atr_14 is None:
        missing.append("atr_14")
    if relative_volume is None:
        missing.append("relative_volume")
    if avg_dollar_volume_20d is None:
        missing.append("avg_dollar_volume_20d")
    if last_close is None:
        missing.append("last_close")
    if day_change_pct is None:
        missing.append("day_change_pct")
    if prior_day_high is None:
        missing.append("prior_day_high")
    if prior_day_low is None:
        missing.append("prior_day_low")

    flags: list[str] = []
    if missing:
        flags.append("incomplete_indicators")
    if len(rows) < 15:
        flags.append("insufficient_bars_for_atr_14")
    if len(rows) < 21:
        flags.append("insufficient_bars_for_relative_volume_20")

    return IndicatorResponse(
        symbol=request.symbol,
        timeframe=request.timeframe,
        as_of_utc=request.as_of_utc,
        vwap=vwap,
        atr_14=atr_14,
        relative_volume=relative_volume,
        avg_dollar_volume_20d=avg_dollar_volume_20d,
        last_close=last_close,
        day_change_pct=day_change_pct,
        prior_day_high=prior_day_high,
        prior_day_low=prior_day_low,
        bar_count=len(rows),
        missing=missing,
        data_quality_flags=flags,
    )
