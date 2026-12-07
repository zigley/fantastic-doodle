# Market engine

Python FastAPI service for indicators, feature calculation, and replay/backtest utilities.

**Phase 9:** `POST /v1/indicators` computes session VWAP, Wilder ATR-14, and relative volume from the bars in the request body. Missing bars stay `null`. This service never invents prices and never asks an LLM to do market math.

```bash
pip install -e ".[dev]"
python -m market_engine
```

- `GET http://127.0.0.1:8001/health` — process liveness; `implementation_phase` is `9`
- `POST http://127.0.0.1:8001/v1/indicators` — deterministic indicators from supplied bars

Identity and indicator tests from the repo root:

```bash
python -m pip install pytest httpx pydantic fastapi
pnpm test:python
```
