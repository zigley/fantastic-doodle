# Market Research Desk

Self-hosted, evidence-first U.S. equities market-research system.

**Phase 9** persists Alpaca bars/quotes and SEC filing metadata, computes VWAP/ATR/relative volume in `market-engine` from stored bars, and overlays those numbers onto technical analysis. Builds on **Phase 8** (persistent alerts), **Phase 7** (Next.js App Router private review dashboard), **Phase 6** (catalyst verification, fundamental/technical/risk analysis agents, orchestrator classification), **Phase 5** (repeatable scheduled jobs, Technology Sector Scout, queue/job status APIs), and **Phase 4** (BullMQ workers). Builds on Phase 3 HTTP transports (Alpaca, SEC EDGAR, LLMs).

This project starts in **research-only** and **paper-trading-only** mode. It does not place live trades and must not include brokerage execution code in this phase.

## Non-negotiable rules

- Never fabricate news, SEC filings, quotes, prices, indicators, fundamentals, sources, or trade outcomes.
- Never calculate market indicators with an LLM. Indicators are computed in code from timestamped market data.
- `INSUFFICIENT_EVIDENCE`, `NO_TRADE`, and `REJECTED` are valid successful outcomes.
- Provider keys live in environment variables only. Do not commit `.env` files.

## Repository layout

| Path                     | Role                                        |
| ------------------------ | ------------------------------------------- |
| `apps/web`               | Next.js private dashboard (Phase 7)         |
| `apps/api`               | Fastify health + read-only research APIs    |
| `apps/worker`            | BullMQ workers and schedules (Phase 4+)     |
| `packages/schemas`       | Shared Zod contracts                        |
| `packages/prompts`       | Versioned prompts                           |
| `packages/db`            | Drizzle schema and SQL migrations           |
| `packages/providers`     | LLM, SEC, and market-data interfaces        |
| `packages/scoring`       | Deterministic scoring formulas              |
| `packages/shared`        | Config, dates, logging, errors              |
| `services/market-engine` | Python indicators / replay                  |
| `services/sec-ingestor`  | Python SEC EDGAR fetch/parse                |
| `infra/`                 | Docker Compose, Nginx, scripts              |
| `docs/`                  | Architecture and operations                 |

## Prerequisites

- Node.js 22+
- pnpm 9+ (repo pins `pnpm@11.18.0`)
- Docker Engine with Compose v2
- Python 3.12+ for later service work (Docker will use 3.12)

## Phase 9 commands

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm test:python
pnpm infra:up      # Starts Postgres & Redis
pnpm db:migrate
pnpm dev:api       # Fastify API server
pnpm dev:worker    # BullMQ workers (requires Redis)
pnpm dev:web       # Next.js dashboard (requires API running)
```

Copy `.env.example` to `.env` before using real provider credentials. Compose will start Postgres and Redis with the documented local defaults even without a `.env` file.

Postgres and Redis are bound to `127.0.0.1` in the `dev` profile and are not published on all interfaces.

Empty research lists (`[]`, `{ run: null }`) are successful outcomes. Fixture market data is served only when `ENABLE_DEV_FIXTURES=true`, and only for labeled tickers `FIX1` / `FIX2`.

**Scheduled jobs** (universe scan, market data ingest, SEC filings ingest) are **disabled by default**. Set `ENABLE_SCHEDULED_JOBS=true` plus individual job flags to enable. See `.env.example` and `docs/runbook.md` for configuration details.

## Dashboard (Phase 7+)

The Next.js dashboard at `http://localhost:3000` (default `WEB_PORT`) provides:
- Single-admin login (uses `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`)
- Research runs list and detail views
- Candidate reports with verification, scoring, and classification
- Queue status monitoring
- Alert notification inbox (Phase 8) - lists all persisted alerts with delivery status
- Action buttons to enqueue research jobs and send alerts
- Kill-switch banner showing research/execution posture

The dashboard is read-only and does not execute trades. External alert delivery (webhook/telegram/smtp) only occurs when `KILL_SWITCH_ALERTS=false`.

### Creating research runs

The dashboard shows no data until you create at least one research run. Research runs are the unit of work for the system. Each run:
- Scans a sector (default: Technology) for candidate securities
- Applies sector scouts, catalyst verification, and analysis agents
- Produces trade plans and orchestrator classifications
- Can optionally target a specific session window (premarket, open_reaction, etc.)

**To create a research run:**
1. Navigate to the "Research Runs" page in the dashboard
2. Click the "New Research Run" button
3. The run will be created with status `queued` and you'll be redirected to its detail page

Alternatively, create a run via the API:
```bash
curl -X POST http://localhost:3001/v1/research-runs \
  -H "Content-Type: application/json" \
  -d '{"sector": "Technology"}'
```

Scheduled jobs remain disabled by default (`ENABLE_SCHEDULED_JOBS=false`). Research runs are created manually or via external automation until scheduling is enabled.

## Alert system (Phase 8)

Alerts are **always persisted** to the database. External delivery only occurs when:
- `KILL_SWITCH_ALERTS=false` (default is `true`)
- `ALERT_WEBHOOK_URL` is configured (for webhook delivery)
- `ALERT_DRY_RUN=false` (default is `false`)

Alert delivery statuses:
- `queued` - waiting for delivery
- `suppressed_by_kill_switch` - persisted but not delivered due to kill switch
- `delivered` - successfully delivered via webhook/telegram/smtp
- `failed` - delivery failed, will retry
- `dry_run` - test mode, not delivered

See `.env.example` for configuration options and `docs/runbook.md` for operational details.

## Evidence pipeline (Phase 9)

- `ingest-market-data` persists Alpaca (or labeled `FIX1`/`FIX2` fixture) bars and quotes. Live mode without keys fails closed.
- `ingest-sec-filings` persists EDGAR filing metadata and raw payloads. Placeholder `SEC_USER_AGENT` values are rejected.
- `services/market-engine` computes VWAP, ATR-14, and relative volume from stored bars. Missing bars stay `null`.
- `research-technical` overlays those numbers in code. The LLM does not calculate them.

Still stubbed: news ingest, macro processor, post-trade evaluation, Telegram/SMTP delivery, orchestrator auto-alerts, trade execution.

## Documentation

- [Architecture](docs/architecture.md)
- [Agent contracts](docs/agent-contracts.md)
- [Data dictionary](docs/data-dictionary.md)
- [Runbook](docs/runbook.md)
- [Decision log](docs/decision-log.md)
