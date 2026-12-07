from fastapi import FastAPI
from pydantic import BaseModel, Field

from market_engine import IMPLEMENTATION_PHASE, PACKAGE_NAME
from market_engine.indicators import BarModel, IndicatorRequest, compute_indicators

app = FastAPI(title="market-engine", version="0.9.0")


class BarBody(BaseModel):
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


class IndicatorBody(BaseModel):
    symbol: str
    timeframe: str
    as_of_utc: str
    bars: list[BarBody]
    atr_period: int = Field(default=14, gt=0)
    relative_volume_lookback: int = Field(default=20, gt=0)

    def to_request(self) -> IndicatorRequest:
        return IndicatorRequest(
            symbol=self.symbol,
            timeframe=self.timeframe,
            as_of_utc=self.as_of_utc,
            atr_period=self.atr_period,
            relative_volume_lookback=self.relative_volume_lookback,
            bars=[
                BarModel(
                    symbol=bar.symbol,
                    timeframe=bar.timeframe,
                    bar_time_utc=bar.bar_time_utc,
                    open=bar.open,
                    high=bar.high,
                    low=bar.low,
                    close=bar.close,
                    volume=bar.volume,
                    vwap=bar.vwap,
                    trade_count=bar.trade_count,
                )
                for bar in self.bars
            ],
        )


@app.get("/health")
@app.get("/health/live")
def health() -> dict[str, object]:
    return {
        "status": "ok",
        "service": PACKAGE_NAME,
        "implementation_phase": IMPLEMENTATION_PHASE,
    }


@app.post("/v1/indicators")
def post_indicators(payload: IndicatorBody) -> dict[str, object]:
    """Compute VWAP, ATR, and relative volume from the bars in the request body.

    Missing inputs yield null fields. This endpoint never invents prices.
    """
    result = compute_indicators(payload.to_request())
    return result.model_dump()
