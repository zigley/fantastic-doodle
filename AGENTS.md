# Market Research Desk

## Purpose

A self-hosted, evidence-first U.S. equities research-and-risk-ranking system. Sector scouts emit standardized evidence packets. Quantitative and risk agents score those packets independently. The orchestrator ranks only candidates whose evidence and data quality clear hard gates.

The system is research-only and paper-trading-only until a separately approved execution phase.

## Stack

- TypeScript, Node.js, pnpm workspace
- Next.js, Fastify, BullMQ, Redis
- PostgreSQL, TimescaleDB, pgvector, Drizzle
- Python FastAPI, Polars, Pandas, NumPy, pandas-ta
- Docker Compose
- SEC EDGAR direct ingestion
- LLM provider abstractions: Grok, Gemini, Hermes

## Commands

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm infra:up
pnpm db:migrate
pnpm --filter @mrd/api dev
pnpm --filter @mrd/worker dev
pnpm --filter @mrd/web dev
```

## Core rules

- All external inputs must be validated.
- All agent outputs must validate against shared Zod schemas.
- All timestamps are UTC.
- Never fabricate market data, source documents, SEC filing details, or trade outcomes.
- Compute indicators and sizing in code, not with LLMs.
- Preserve raw and normalized source data.
- Do not add trade execution in this project phase.
- Prefer primary-source evidence for material claims.
- A valid decision can be `NO_TRADE`, `INSUFFICIENT_EVIDENCE`, or `REJECTED`.
- Do not silently substitute `0` for a missing score.

## Repository conventions

- Shared contracts: `packages/schemas`
- Prompts: `packages/prompts`
- Database: `packages/db`
- Providers: `packages/providers`
- Scoring logic: `packages/scoring`
- Web app: `apps/web`
- API: `apps/api`
- Worker jobs/workflows: `apps/worker`
- Python analytics: `services/market-engine`
- SEC ingestion: `services/sec-ingestor`
- Infrastructure: `infra`

## Before coding

1. Read this file and relevant package README files.
2. Identify existing types and contracts before creating new ones.
3. Make the smallest coherent change.
4. Run type checks and tests relevant to changed code.
5. State any missing credentials, unavailable market data, or source limitations clearly in code documentation and UI status.

## Cursor Cloud Agent instructions

**Environment setup:**
- The Cloud Agent environment (`.cursor/environment.json`) provisions Docker and
  starts Postgres + Redis (`pnpm infra:up`) and applies migrations on boot via
  `.cursor/start.sh`. Dependencies, the Python venv, and Docker are installed in
  `.cursor/install.sh`.
- `pnpm test` requires the infra to be up: the Phase-5 API test asserts empty
  research lists by querying Postgres, so it fails without a live database.
- Use mocked providers and `ENABLE_DEV_FIXTURES=true` for market-data/LLM paths;
  no live provider keys are required for tests or local development.
- Validate setup with `pnpm typecheck`, `pnpm test`, and `pnpm test:python`.

**Known issues (pre-existing, code-level):**
- `pnpm dev:worker` references `ts-node`, which is not a dependency (unlike
  `apps/api`, which uses `tsx`).
- BullMQ 6.x rejects queue names containing `:` (e.g. `research:sector-scout`),
- BullMQ 6.x rejects queue names containing `:` (e.g. `research-sector-scout`),
  so the worker and the API's `/v1/queue-status` and sector-scout enqueue routes
  fail at runtime with "Queue name cannot contain :". These are application bugs,
  not environment problems.

**Key commands:**
```bash
pnpm install          # Install dependencies
pnpm typecheck        # Validate TypeScript
pnpm test             # Run test suite (uses mocks)
pnpm lint             # Check code style
```

**Local development (with Docker):**
```bash
pnpm infra:up         # Start Redis + Postgres + pgAdmin
pnpm db:migrate       # Apply database migrations
pnpm --filter @mrd/api dev        # Start API server
pnpm --filter @mrd/worker dev     # Start worker (processes queues)
```

**Product posture (non-negotiable):**
- **Research-only, paper-trading-only** - No real trade execution
- **Alert system (Phase 8)** - Alerts always persist to database; external delivery only when `KILL_SWITCH_ALERTS=false` and `ALERT_WEBHOOK_URL` configured
- **Evidence pipeline (Phase 9)** - Persist Alpaca bars/quotes and SEC filings; compute VWAP/ATR/relative volume in market-engine; overlay onto technical analysis. Never invent prices.
- **Human-triggered notifications** - Alerts enqueued manually from dashboard/API, not auto-spam from orchestrator
- **Kill switches respected** - Check `KILL_SWITCH_ALERTS` and other kill switches
- **Fail closed** - Missing keys/data → typed errors, never fabricate data
- **Scheduled jobs default OFF** - Set `ENABLE_SCHEDULED_JOBS=true` to enable cron jobs

**Secrets management:**
- **Never commit API keys or secrets** to the repository
- Use Cursor Cloud Secrets for:
  - `ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY` - Market data provider
  - `GROK_API_KEY` / `GEMINI_API_KEY` / `HERMES_API_KEY` - LLM providers
  - `SEC_API_USER_AGENT` - SEC EDGAR API (required by SEC)
- See `.env.example` for all available configuration flags

**Phase 6 requirements:**
- **All research processors must persist to database** - Not log-only stubs
- Sector scout candidates stored in `candidateReports` table via `insertCandidateReport` query
- Catalyst/fundamental/technical/risk analyses update `candidateReports` via `updateCandidateReport`
- Orchestrator classifications persist to `tradePlans` table via `insertTradePlan` query
- All LLM interactions logged to `agentLlmCalls` table via `insertAgentLlmCall` query
- Agent names match strict `AgentName` enum: `catalyst_verifier`, `fundamental`, `technical`, `downside_risk`, `orchestrator`
- All processors pass `promptVersion` and `agentName` to `provider.generateStructured`
- Evidence packets include full structured JSON + metadata
- Tests verify persistence with mocked database and LLM providers

**Phase 8 requirements:**
- **Alerts always persist to database** - `insertAlert` called in all cases, regardless of delivery configuration
- **Database migration** - `0002_phase8_alerts.sql` creates `alerts` table with proper constraints and indices
- **Delivery statuses** - `queued`, `suppressed_by_kill_switch`, `delivered`, `failed`, `dry_run`
- **Kill switch respected** - `KILL_SWITCH_ALERTS` (default `true`) prevents external delivery
- **Webhook delivery** - When kill switch off + `ALERT_WEBHOOK_URL` configured, POST JSON to webhook
- **Dry run mode** - `ALERT_DRY_RUN=true` marks alerts as `dry_run` without external delivery
- **Telegram/SMTP stubs** - Configuration present but delivery not implemented (fail closed with clear messages)
- **API endpoints** - `GET /v1/alerts`, `GET /v1/alerts/:id`, `POST /v1/research-runs/:id/alerts`
- **Dashboard** - Alerts inbox at `/dashboard/alerts`, Notify button on run detail page
- **Human-triggered** - Alerts enqueued manually, not automatically from orchestrator
- Tests verify kill-switch suppression, webhook delivery success/failure, and persistence in all cases

**Phase 9 requirements:**
- **Market ingest persists bars/quotes** - `source_raw_payloads` plus `market_bars` / `market_quotes`; idempotent on `(symbol, timeframe, bar_time_utc)`
- **SEC ingest persists filings** - `source_documents`, `source_raw_payloads`, `sec_filings` unique on accession number
- **Fail closed without keys** - missing Alpaca keys or placeholder `SEC_USER_AGENT` throw `ProviderNotConfiguredError`
- **Fixtures only when enabled** - labeled `FIX1`/`FIX2` bars and filings when `ENABLE_DEV_FIXTURES=true`
- **Indicators in Python** - VWAP, ATR-14, relative volume from supplied bars; missing stays `null`, never `0`
- **Technical overlay** - `research-technical` overwrites LLM snapshot numbers with market-engine output; reward/risk in `@mrd/scoring`
- **No trade execution** - do not add brokerage order placement in this phase
