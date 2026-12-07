# Runbook

Status: **Phase 9**. Local Postgres/Redis, SQL migrations, health endpoints, provider transports, research APIs, BullMQ workers with typed queues, repeatable scheduled jobs (environment-gated), real Technology Sector Scout/Catalyst Verify/Fundamental/Technical/Risk/Orchestrator processors, persisted market bars/quotes and SEC filings, market-engine indicator math, queue/job status APIs, Next.js App Router private dashboard, and alert persistence with human-triggered notifications (external delivery gated).

## Local development

### One-time

1. Install Node.js 22+ and enable pnpm (`corepack enable` is fine; this repo pins `pnpm@11.18.0`).
2. Install Docker Engine with Compose v2.
3. From the repo root:

```bash
copy .env.example .env   # Windows
# cp .env.example .env  # macOS/Linux
pnpm install
```

Do not put real API keys in git. `.env` is gitignored. Copy `.env.example` to `.env` and override `POSTGRES_PASSWORD`, `SESSION_SECRET`, and provider keys before production or network exposure.

### Verify tooling

```bash
pnpm typecheck
pnpm lint
pnpm test
```

### Start data stores and migrate

```bash
pnpm infra:up
pnpm infra:ps
pnpm db:migrate
```

This starts the **dev** Compose profile using `infra/docker-compose.yml` plus `infra/docker-compose.dev.yml`:

- PostgreSQL 16 with TimescaleDB and pgvector, published on `127.0.0.1:5433`
- Redis 7, published on `127.0.0.1:6379`

Then apply `packages/db/migrations/0001_phase1.sql`.

### API health

```bash
pnpm dev:api
```

- `GET http://127.0.0.1:3001/health/live` — process up
- `GET http://127.0.0.1:3001/health/ready` — Postgres + Redis
- `GET http://127.0.0.1:3001/health` — extensions, hypertables, migrations, kill switches

Health is unauthenticated and bound to `127.0.0.1` by default.

### BullMQ workers (Phase 4)

Workers require Redis to be running. Start infra first (`pnpm infra:up`).

```bash
pnpm dev:worker
```

This starts 12 BullMQ workers:

**Ingestion queues** (concurrency: 2):
- `ingest-market-data` — Alpaca (or FIX1/FIX2 fixtures) bars/quotes into `market_bars` / `market_quotes` plus raw payloads; fails closed without keys
- `ingest-sec-filings` — EDGAR metadata into `sec_filings` / `source_documents` / `source_raw_payloads`; fails closed without a real `SEC_USER_AGENT`
- `ingest-news` — stub, logs intent

**Research queues** (concurrency: 1):
- `research-macro` — stub, logs intent
- `research-sector-scout` — real (Phase 5), generates LLM evidence packets, persists to `candidateReports`
- `research-verify-catalyst` — real (Phase 6), validates catalysts, updates `candidateReports`
- `research-fundamental` — real (Phase 6), LLM fundamental analysis, updates `candidateReports`
- `research-technical` — real (Phase 6/9), overlays VWAP/ATR/relative volume from market-engine; LLM narrates only
- `research-risk` — real (Phase 6), LLM downside risk assessment, updates `candidateReports`
- `research-orchestrator` — real (Phase 6), classifies candidates, persists to `tradePlans`

**Evaluation queue** (concurrency: 1):
- `evaluate-post-trade` — stub, logs intent

**Notification queue** (concurrency: 1):
- `notify-alerts` — validates payload, respects `KILL_SWITCH_ALERTS`, **does NOT send external notifications** (Phase 5+)

Workers fail closed:
- If `REDIS_URL` is missing or Redis is unreachable, worker startup throws `RedisConnectionError`
- If provider keys are missing/invalid, ingestion processors throw `ProviderNotConfiguredError`
- Workers shut down gracefully on SIGTERM/SIGINT

### Scheduled jobs (Phase 5)

**Disabled by default.** Scheduled jobs require explicit environment flags to prevent API spam in CI/local environments.

Environment variables (see `.env.example`):

```bash
# Master switch - all individual job flags are ignored when this is false
ENABLE_SCHEDULED_JOBS=false

# Individual job flags (only active when ENABLE_SCHEDULED_JOBS=true)
ENABLE_SCHEDULED_UNIVERSE_SCAN=false
ENABLE_SCHEDULED_MARKET_DATA_INGEST=false
ENABLE_SCHEDULED_SEC_FILINGS_INGEST=false

# Optional universes (Health Care / Energy / Small Cap default on; OTC default off)
ENABLE_HEALTHCARE_UNIVERSE=true
ENABLE_ENERGY_UNIVERSE=true
ENABLE_SMALL_CAP_UNIVERSE=true
ENABLE_OTC_UNIVERSE=false
```

**Schedule patterns (America/Denver, weekdays unless noted):**
- Premarket scouts: IT 6:15, Small Cap 6:20, OTC 6:25, Health Care 6:30, Energy 6:35, Financials 6:40, Industrials 6:45, Consumer Discretionary 6:50
- After-close scouts (after 15:00 market-data ingest): IT 15:05, Small Cap 15:08, OTC 15:11, Health Care 15:14, Energy 15:17, Financials 15:20, Industrials 15:23, Consumer Discretionary 15:26. One scheduler per sector per window; long+short run inside a single research run.
- Market data ingest: 15:00 MT; SEC filings: 16:00 MT; weekly dynamic refresh (Small Cap/OTC): Sunday 20:00 MT

Canonical sector strings: `"Information Technology"`, `"Health Care"`, `"Energy"` (GICS), plus `"Small Cap"` / `"OTC"` (dynamic).

To enable scheduled jobs on Mini / VPS:

1. Set `ENABLE_SCHEDULED_JOBS=true` and `ENABLE_SCHEDULED_UNIVERSE_SCAN=true` in `.env`
2. Leave `ENABLE_HEALTHCARE_UNIVERSE` / `ENABLE_ENERGY_UNIVERSE` at true (or set explicitly)
3. Restart the worker process

Scheduled jobs are BullMQ repeatable jobs and appear in the queue alongside manually enqueued jobs.

### Technology Sector Scout (Phase 5)

The sector scout processor (`research-sector-scout`) is the first real research agent implementation:

- **Input:** A completed research run ID, sector (e.g., "Technology"), direction ("long" or "short"), and max candidates (default 5)
- **Process:** Loads eligible universe members, builds sector-specific prompts, calls LLM provider for structured evidence packets
- **Output:** Up to 5 upside (long) or 5 downside (short) candidates with evidence, persisted to `candidateReports` table

**Enqueue via API:**
```bash
POST /v1/research-runs/:id/sector-scout
{
  "sector": "Technology",
  "direction": "long",
  "max_candidates": 5
}
```

**List results:**
```bash
GET /v1/research-runs/:id/sector-scout
```

Scout respects fixture mode (`ENABLE_DEV_FIXTURES=true`) and fails closed when LLM providers are not configured.

### Next.js dashboard (Phase 7)

Requires the API to be running. Start API first (`pnpm dev:api`), then:

```bash
pnpm dev:web
```

Dashboard at `http://localhost:3000` (default `WEB_PORT`). Login uses `ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env`.

Features:
- Research runs list and detail views with candidate reports
- Verification, fundamental, technical, and risk scores
- Orchestrator classifications (intraday, swing, avoid)
- Queue status monitoring
- Action buttons to enqueue research jobs
- Kill-switch banner showing research-only posture

The dashboard is read-only and does not execute trades or send external alerts.

### Alert system (Phase 8)

The alert notification system persists alerts to the database and supports external delivery via webhook when configured. All alerts are **always persisted** regardless of delivery configuration.

**Environment variables** (see `.env.example`):

```bash
# External delivery is disabled by default
KILL_SWITCH_ALERTS=true

# Dry run mode - alerts are persisted but marked as dry_run
ALERT_DRY_RUN=false

# Webhook URL for alert delivery (optional)
ALERT_WEBHOOK_URL=

# Telegram delivery (stub - not implemented)
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=

# SMTP delivery (stub - not implemented)
ALERT_SMTP_HOST=
ALERT_SMTP_PORT=587
ALERT_SMTP_USER=
ALERT_SMTP_PASSWORD=
ALERT_SMTP_FROM=
ALERT_SMTP_TO=
```

**Alert delivery behavior:**

1. **Kill switch enabled** (`KILL_SWITCH_ALERTS=true`, default): Alerts are persisted with status `suppressed_by_kill_switch`, no external delivery attempted
2. **Kill switch disabled** (`KILL_SWITCH_ALERTS=false`):
   - If `ALERT_DRY_RUN=true`: Alerts are persisted with status `dry_run`, no external delivery
   - If `ALERT_WEBHOOK_URL` is configured: Attempts webhook delivery via HTTP POST with JSON payload
   - If webhook delivery succeeds: Status updated to `delivered`
   - If webhook delivery fails: Status updated to `failed` with `failure_reason`
3. **Telegram/SMTP**: Configuration variables present but delivery not implemented (stubs log clear status messages)

**Alert types:**
- `research_complete` — Research run finished
- `high_conviction_signal` — High-confidence trading signal
- `risk_threshold_breach` — Risk limit exceeded
- `trade_executed` — Trade completed (unused until execution phase)

**Severities:**
- `info` — Informational
- `warning` — Attention needed
- `critical` — Immediate action required

**Dashboard:**
- Alerts inbox at `/dashboard/alerts` shows all alerts with delivery status and severity filtering
- Research run detail page includes "Notify" button to manually trigger `research_complete` alert

**API endpoints:**
- `GET /v1/alerts` — list alerts (optional filters: researchRunId, ticker, severity, deliveryStatus, limit)
- `GET /v1/alerts/:id` — get single alert
- `POST /v1/research-runs/:id/alerts` — enqueue alert for a research run

**Human-triggered only:** Alerts are explicitly enqueued from the dashboard or API. The orchestrator does not auto-spam alerts on every run.

## Read-only research APIs (Phase 2)

Empty lists are success. These routes query Postgres; start infra and migrate first.

- `GET /v1/providers/status` — boolean secret presence only, never key values
- `GET /v1/research-runs`
- `GET /v1/research-runs/latest` — `{ "run": null }` when none exist
- `GET /v1/sources`
- `GET /v1/candidates` — optional `run_id`; empty when no run exists
- `GET /v1/dev/fixtures/market` — 404 unless `ENABLE_DEV_FIXTURES=true`; labeled `FIX1`/`FIX2` only

**Phase 5 APIs:**

- `GET /v1/queue-status` — queue waiting/active/completed/failed counts for key queues (requires Redis)
- `POST /v1/research-runs/:id/sector-scout` — enqueue sector scout job (requires Redis)
- `GET /v1/research-runs/:id/sector-scout` — list sector scout results (candidate reports) for a research run

Stop data stores:

```bash
pnpm infra:down
```

### Compose profiles

| Profile      | Command              | What runs                                            |
| ------------ | -------------------- | ---------------------------------------------------- |
| `dev`        | `pnpm infra:up`      | Postgres + Redis, host ports on loopback             |
| `production` | `pnpm infra:prod:up` | Postgres + Redis (no host ports) + Nginx placeholder |

Postgres and Redis must not be published on `0.0.0.0`.

## Python market-engine indicators

```bash
pip install -e "services/market-engine[dev]"
python -m market_engine
```

Target runtime is Python 3.12 in Docker. Local 3.12+ is acceptable.

- `GET http://127.0.0.1:8001/health` — process liveness; `implementation_phase` is `9`
- `POST http://127.0.0.1:8001/v1/indicators` — session VWAP, Wilder ATR-14, relative volume from the bars in the body. Missing inputs stay `null`.

Set `MARKET_ENGINE_BASE_URL` (default `http://127.0.0.1:8001`) so the worker can reach the engine. Technical analysis fails closed if the engine is unreachable when bars exist.

Python tests:

```bash
python -m pip install pytest httpx pydantic fastapi
pnpm test:python
```

## SEC User-Agent

EDGAR requires a descriptive User-Agent (`SEC_USER_AGENT`) with contact information. `ingest-sec-filings` fails closed on placeholders (`example.com`). Fixture filings (`FIX1`/`FIX2`) are used only when `ENABLE_DEV_FIXTURES=true`.

## Kill switches

`KILL_SWITCH_ALERTS=true` and `KILL_SWITCH_EXECUTION=true` are the default. Keep both true. No execution module exists.

## Failure handling

Do not swallow Docker, install, or typecheck failures. If Postgres is unhealthy, inspect `pnpm infra:logs` rather than pointing apps at a half-ready database.
