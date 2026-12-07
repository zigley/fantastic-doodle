# Architecture

Status: **Phase 9**. Contracts, scoring, schema, health, provider interfaces, labeled fixtures, research APIs, live HTTP transports for Alpaca, SEC EDGAR, and LLMs (Grok/Gemini/Hermes), BullMQ workers with Redis-backed queueing, a private review dashboard, and human-triggered alerts exist. **Phase 9** persists Alpaca bars/quotes and SEC filing metadata, computes VWAP/ATR/relative volume in `market-engine` from stored bars, and overlays those numbers onto technical analysis. No execution.

## Purpose

A private, self-hosted research-and-risk-ranking desk. Sector scouts emit standardized evidence packets. Independent agents score those packets. The orchestrator only ranks candidates that clear evidence and data-quality gates. Research-only and paper-trading-only until an explicit later decision.

## Runtime topology

```
Browser (private dashboard later)
        |
     Nginx (production profile only)
        |
   +----+----+
   |         |
apps/web   apps/api  ---- packages/{db,schemas,shared,scoring,providers,prompts}
               |
          apps/worker (BullMQ Phase 4+) ---- Redis
               |
     +---------+---------+
     |                   |
services/market-engine   services/sec-ingestor
     |                   |
PostgreSQL 16 + TimescaleDB + pgvector
```

Local development uses Docker Compose for Postgres and Redis. The Fastify API and Python health server run on the host.

## Applications

| Unit                     | Stack                  | Phase 9 state                                                                                                    |
| ------------------------ | ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `apps/web`               | Next.js App Router     | Private dashboard with login, runs list/detail, queue status, action buttons, alerts inbox, notify actions       |
| `apps/api`               | Fastify                | Health plus `/v1` provider status, research-run/source/candidate reads, fixtures, sector-scout trigger/read, queue status, verify-catalyst/fundamental/technical/risk/orchestrator trigger/read, alert list/detail/enqueue |
| `apps/worker`            | BullMQ workers         | 12 queues registered; market and SEC ingest persist raw + normalized rows; technical overlay uses market-engine indicators; remaining stubs: news, macro, post-trade, Telegram/SMTP |
| `services/market-engine` | FastAPI                | `/health` plus `POST /v1/indicators` (VWAP, ATR-14, relative volume from supplied bars)                          |
| `services/sec-ingestor`  | SEC EDGAR Python client | HTTP client for data.sec.gov (submissions, facts, ticker-to-CIK map)                                             |

## Shared packages

- `@mrd/schemas` — Zod 3 contracts (version `1.0.0`)
- `@mrd/db` — Drizzle schema, SQL migrations, typed access
- `@mrd/providers` — LLM, market-data, SEC interfaces with live HTTP transports (Alpaca bars/quotes/assets, SEC EDGAR submissions/facts, Grok/Gemini/Hermes structured output)
- `@mrd/prompts` — versioned prompt builders (`1.0.0`)
- `@mrd/scoring` — long score, crash score, position size, reward/risk
- `@mrd/shared` — UTC helpers, env loading, kill switches

## Data rules

- Store raw source payloads and parsed records separately.
- Persist UTC timestamps; render in `DISPLAY_TIMEZONE`.
- Every material claim keeps source URL, type, ticker, published/filing time, ingestion time, content hash, and agent/model/prompt versions.
- Missing score inputs are marked missing. Do not silently substitute zero.

## Workflow (first implementation, later phases)

Keep BullMQ for v1 scheduling. Do not add LangGraph unless the stack change is approved.

1. Technology universe scan
2. Ingest/normalize market and SEC data (**Phase 9 implemented**; news still stubbed)
3. Identify candidate events
4. Technology Sector Scout (max 5 upside, 5 downside) — **real, Phase 5**
5. Catalyst verification — **real, Phase 6**
6. Fundamental, technical, and downside-risk analysis — **real, Phase 6**; technical consumes market-engine indicators in **Phase 9**
7. Portfolio-risk filter — *thin gates in orchestrator, Phase 6*
8. Orchestrator classification with separate intraday, swing, and avoid lists — **real, Phase 6**
9. Persist the research run
10. **Dashboard review (Phase 7 implemented)**
11. **Human-triggered alert notifications (Phase 8 implemented)** — Alerts are always persisted to the database; external delivery via webhook only when `KILL_SWITCH_ALERTS=false` and `ALERT_WEBHOOK_URL` is configured
12. No trade execution

## Queues (Phase 6)

`ingest-market-data`, `ingest-sec-filings`, `ingest-news`, `research-macro`, `research-sector-scout`, `research-verify-catalyst`, `research-fundamental`, `research-technical`, `research-risk`, `research-orchestrator`, `evaluate-post-trade`, `notify-alerts`

**Real processors** (Phase 9): `ingest-market-data`, `ingest-sec-filings`, `research-sector-scout`, `research-verify-catalyst`, `research-fundamental`, `research-technical`, `research-risk`, `research-orchestrator`, `notify-alerts`. Ingest persists raw + normalized rows and fails closed without keys. Technical overlays VWAP/ATR/relative volume from market-engine. All research processors validate payloads, persist outputs, record LLM calls, support fixture mode, and fail closed.

**Scheduled jobs** (Phase 5): Universe scan (weekdays 4:30pm UTC), market data ingest (weekdays 8pm UTC), SEC filings ingest (weekdays 10pm UTC). All schedules are disabled by default and require explicit environment flags (`ENABLE_SCHEDULED_JOBS=true` plus individual job flags). See `.env.example` and `docs/runbook.md`.

## Alert system (Phase 8)

Alerts are **always persisted** to the database regardless of delivery configuration. External delivery only occurs when:
1. `KILL_SWITCH_ALERTS=false` (default is `true` to suppress external delivery)
2. `ALERT_WEBHOOK_URL` is configured for webhook delivery

Alert types: `research_complete`, `high_conviction_signal`, `risk_threshold_breach`, `trade_executed` (last one unused until execution phase).

Severities: `info`, `warning`, `critical`.

Delivery statuses: `queued`, `suppressed_by_kill_switch`, `delivered`, `failed`, `dry_run`.

The system supports:
- **Webhook delivery**: POST JSON to `ALERT_WEBHOOK_URL` when kill switch is off
- **Dry run mode**: `ALERT_DRY_RUN=true` marks alerts as `dry_run` without external delivery
- **Telegram/SMTP stubs**: Configuration variables present but delivery not implemented (fail closed with clear status messages)

Alerts are human-triggered from the dashboard `/dashboard/alerts` inbox or via API (`POST /v1/research-runs/:id/alerts`). The orchestrator does not auto-spam alerts on every run.

## Security posture

- Secrets only in environment variables
- Postgres and Redis not exposed publicly
- Kill switches disable alerts and any future execution module
- Single admin session cookie in a later phase; health endpoints are unauthenticated on loopback
