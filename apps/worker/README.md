# Worker

BullMQ scheduled jobs and agent workflows.

**Phase 9:** `ingest-market-data` and `ingest-sec-filings` persist Alpaca bars/quotes and EDGAR filing metadata (raw payloads included). `research-technical` overlays VWAP, ATR-14, and relative volume from `market-engine`. Remaining stubs: macro, post-trade evaluation, Telegram/SMTP delivery.

## Universes and schedules

Canonical static sectors (seed-hydrated): `Information Technology`, `Health Care`, `Energy`.
Dynamic: `Small Cap`, `OTC` (weekly refresh only).

Flags (defaults): `ENABLE_HEALTHCARE_UNIVERSE=true`, `ENABLE_ENERGY_UNIVERSE=true`, `ENABLE_SMALL_CAP_UNIVERSE=true`, `ENABLE_OTC_UNIVERSE=false`.

America/Denver weekday scouts (after OTC): Health Care 6:30 / 14:45, Energy 6:35 / 14:50. Cron overrides: `UNIVERSE_SCAN_HEALTH_CARE_CRON`, `UNIVERSE_SCAN_PREMARKET_HEALTH_CARE_CRON`, `UNIVERSE_SCAN_ENERGY_CRON`, `UNIVERSE_SCAN_PREMARKET_ENERGY_CRON`.
