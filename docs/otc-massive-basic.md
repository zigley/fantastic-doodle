# OTC universe via Massive Stocks Basic (free)

Zach selected **Massive Basic (free)** for OTC on this desk and is staying on Basic (no Starter upgrade). Polygon.io rebranded to Massive; both API hosts accept the same keys.

## What Basic gives us (and what it does not)

| Capability | Massive Basic (free) | Needs Starter+ |
| --- | --- | --- |
| OTC/ADR universe (~150 names): reference tickers + grouped daily `include_otc=true` | Yes (5 req/min) | — |
| OTC gap % for scouts | **Delayed / EOD only**: last session close vs prior session close, from grouped daily bars | Live / premarket snapshot gap |
| Snapshot endpoint `/v2/snapshot/...include_otc=true` | **No — 403 `NOT_AUTHORIZED`** | Yes |
| Premarket price / premarket volume for OTC | No | Yes |
| News for OTC names | Not from Massive here; **Alpaca news does not cover OTC** either, so OTC scouts usually see thin/no news | — |

**Bottom line:** Basic = universe + delayed EOD gaps. Live OTC snapshots (true premarket gap %) require a paid Massive plan (Starter or higher).

## Env vars

| Var | Role |
| --- | --- |
| `MASSIVE_API_KEY` | Preferred Stocks API key |
| `POLYGON_API_KEY` | Legacy alias (accepted if `MASSIVE_API_KEY` is empty) |
| `MASSIVE_API_BASE_URL` | Optional; default `https://api.massive.com` (`https://api.polygon.io` still works) |
| `ENABLE_OTC_UNIVERSE` | Must be `true` **and** a Massive/Polygon key must be set before OTC builds, schedules, or OTC scout snapshot calls activate. Default `false`. |

IT and Small Cap keep using Alpaca (`MARKET_DATA_PROVIDER=alpaca` + Alpaca keys) for universe, bars, snapshots, and news. OTC does **not** go through Alpaca for snapshots.

## Signup (free key)

1. Create an account: https://massive.com/dashboard/signup  
2. Copy the key: https://massive.com/dashboard/keys  
3. Put it in `.env` as `MASSIVE_API_KEY=...` (never commit the real value)

## Mini enable steps

```bash
# in .env (local) or host secrets (VPS) — never commit the key
MASSIVE_API_KEY=your_key_here
ENABLE_OTC_UNIVERSE=true
# leave Small Cap / Alpaca as-is
ENABLE_SMALL_CAP_UNIVERSE=true
MARKET_DATA_PROVIDER=alpaca   # or mock for CI
```

Restart the worker after changing env. OTC schedules stay long-only at **6:25 AM MT** (premarket) and **2:40 PM MT** (after close) when `ENABLE_SCHEDULED_JOBS` + `ENABLE_SCHEDULED_UNIVERSE_SCAN` are on. On Basic the 6:25 AM run sees the **previous session's** close-to-close gap, not the morning's premarket move.

## API map (Basic)

- Auth: `Authorization: Bearer <key>` (query `apiKey=` also works; desk uses Bearer)
- Tickers: `GET /v3/reference/tickers?market=otc&active=true`
- Prices / volume: `GET /v2/aggs/grouped/locale/us/market/stocks/{date}?include_otc=true`
- Snapshots: `GET /v2/snapshot/locale/us/markets/stocks/tickers?...&include_otc=true`
  - **Not entitled on Stocks Basic (free)** — returns 403 `NOT_AUTHORIZED` (`MASSIVE_NOT_AUTHORIZED`).
- Rate limit: **5 requests/minute** on free Basic; client spaces calls (~12.5s)
- Recency: **end-of-day / delayed** on Basic

## Scout snapshot flow for OTC

1. `fetchScoutSnapshots("OTC", tickers)` fails closed (returns `[]`, no Massive calls) unless `ENABLE_OTC_UNIVERSE=true` and a key is set.
2. `MassiveStocksClient.getSnapshots()` tries the snapshot endpoint (1 request per 250 tickers).
3. On **403 / NOT_AUTHORIZED** it does not throw. It calls `getDelayedEodGaps()`, which:
   - walks back from yesterday (UTC), **skipping weekends without spending a request** and skipping empty (holiday) sessions, up to 10 calendar days;
   - fetches grouped daily `include_otc=true` for the two most recent sessions (typically 2–3 requests, ~25–40 s at 5 req/min);
   - computes `gap_percent = (last close − prior close) / prior close × 100`;
   - marks rows `data_basis: "delayed_eod"` with `as_of_session` / `prior_session` dates and `session_volume`; `premarket_volume` stays `null`.
4. Any ticker without a usable (finite, > 0) close in **both** sessions is skipped (null fields) — nothing is fabricated or carried forward.
5. Rate limits (429), network errors, or a 403 on grouped daily too → warning logged, null snapshots returned, scout job continues.
6. The scout prompt labels these rows `Delayed EOD gap: … (YYYY-MM-DD close vs YYYY-MM-DD close; DELAYED/EOD, NOT live premarket)` and asks the model to add `delayed_eod_gaps` to `data_quality_flags`. IT / Small Cap prompts are unchanged.

## No fabricated data

If `ENABLE_OTC_UNIVERSE=true` but no Massive/Polygon key is set, the OTC builder returns 0 members and logs a warning, and the OTC scout gets no snapshots. Missing bars exclude names; prices and volumes are never invented.