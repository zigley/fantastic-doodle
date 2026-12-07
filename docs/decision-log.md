# Decision log

Append-only. Newest entry first. Do not rewrite history; add a superseding entry instead.

## 2026-11-22 — Indicator window, Alpaca feed, and daily VWAP source

**Decision:** `listMarketBars` returns the newest `limit` rows in chronological order. Live market ingest passes `ALPACA_DATA_FEED` (default `iex`). Session VWAP uses the provider `vwap` on every bar in the session when those values are present; otherwise it stays the volume-weighted typical price. Technical persist writes only `technical_analysis` and `computed_indicators`.

**Why:** Phase 9's squash onto main kept `ORDER BY bar_time_utc ASC LIMIT 80`, so a 180-day history computed VWAP, ATR, and last close from the oldest 80 sessions. Ingest built Alpaca URLs with `feed=undefined`. A single daily bar then replaced Alpaca's stored session VWAP with `(H+L+C)/3`, and the live technical patch re-sent sibling analysis keys read before the LLM call.

**Also decided:** FIX1/FIX2 daily fixtures are synthetic bars ending on the current UTC date, so a 30-day fixture ingest still persists them. They are not live prices.

## 2026-11-22 — Dev fixture route uses the generated bar span

**Decision:** `/v1/dev/fixtures/market` requests `fixtureDailyBarRange()`, the inclusive timestamps of the generated FIX1/FIX2 bars.

**Why:** The route still asked for 1 Jan 2026 through 31 Dec 2026. That contains the current series, and it drops the newest bars once the rolling window enters 2027.

## 2026-10-05 -- OTC on Massive Basic: delayed EOD gap fallback when snapshots 403

**Decision:** Stay on Massive Stocks Basic (free). When the OTC snapshot endpoint returns 403 `NOT_AUTHORIZED` (Basic is not entitled), compute a delayed/EOD gap from grouped daily bars instead: last session close vs prior session close, labeled `data_basis: "delayed_eod"` and presented to the scout as "Delayed EOD gap … NOT live premarket".

**Why:** Mini testing showed Basic builds the ~150-name OTC/ADR universe fine, but snapshots 403 and the OTC scout kept 0 candidates with no OTC price/gap context in its prompt (OTC names have no stored bars). Zach chose to keep Basic rather than upgrade to Starter.

**Also decided:**

- 403 is classified as `MASSIVE_NOT_AUTHORIZED`; entitlement, rate-limit, and network errors in the snapshot/fallback path soft-fail (null rows) and never fail the scout job.
- Tickers without usable closes in both sessions are skipped; no carried-forward or invented prices. `premarket_volume` stays null for EOD rows.
- `fetchScoutSnapshots("OTC")` now also requires `ENABLE_OTC_UNIVERSE=true` (fail closed), not just a key.
- IT / Small Cap snapshot path (Alpaca) unchanged. Alpaca news does not cover OTC names.

**Not done:** Starter upgrade / live OTC premarket snapshots; enabling `ENABLE_OTC_UNIVERSE` in production; merging PR #49.
## 2026-10-05 -- OTC universe via Massive Stocks Basic (keep Alpaca for IT/Small Cap)

**Decision:** Build the OTC scan universe from Massive (formerly Polygon.io) Stocks Basic instead of Alpaca. Leave Alpaca as the market-data path for Information Technology and Small Cap.

**Why:** Alpaca coverage of OTC listings/volume is incomplete for a liquidity-ranked OTC universe. Zach chose Massive Basic (free): 5 req/min, EOD/delayed, OTC available via `market=otc` and `include_otc=true` with no extra subscription.

**Also decided:**

- New `MassiveStocksClient` in `@mrd/providers` (`packages/providers/src/market-data/massive.ts`): Bearer auth against `api.massive.com` (override via `MASSIVE_API_BASE_URL`; `api.polygon.io` remains valid).
- Env: prefer `MASSIVE_API_KEY`, accept `POLYGON_API_KEY` as legacy alias. `ENABLE_OTC_UNIVERSE` stays default `false` until a key is present; builder no-ops (no fabricated data) if the flag is on without a key.
- OTC builder lists tickers with `market=otc`, prices/volume from grouped daily `include_otc=true`, throttled to Basic 5 req/min.
- Sector scout uses Massive snapshots for OTC only; Alpaca snapshots unchanged for IT/Small Cap. Document that Basic is EOD/delayed so premarket gap % may be stale.
- Schedules unchanged: OTC long-only at 6:25 AM / 2:40 PM America/Denver.
- Docs: `docs/otc-massive-basic.md`, `.env.example`, this entry.

**Not done:** Paid Massive tiers for live premarket OTC prints; trading OTC; merging/enabling the flag in production without an operator-set key.

## 2026-09-16 — Phase 9: evidence pipeline (bars, filings, indicators)

**Decision:** Persist Alpaca bars/quotes and SEC EDGAR filing metadata, compute VWAP/ATR/relative volume in `services/market-engine` from stored bars, and overlay those numbers onto `research-technical`. Research-only. No trade execution.

**Why:** Phase 8 can review runs and send human-triggered alerts, but ingest jobs still logged-and-completed and market-engine was health-only. Technical analysis therefore could not consume computed indicators.

**Also decided:**

- **Market ingest:** `ingest-market-data` writes `source_raw_payloads` plus upserts `market_bars` / `market_quotes`. Idempotent on `(symbol, timeframe, bar_time_utc)`. Live mode without `ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY` fails closed. Fixture mode (`ENABLE_DEV_FIXTURES=true`) persists labeled `FIX1`/`FIX2` bars only. Trades are skipped (no `market_trades` table); nothing is invented.
- **SEC ingest:** `ingest-sec-filings` writes `source_documents`, `source_raw_payloads`, and `sec_filings` unique on accession number. Live mode requires a real `SEC_USER_AGENT` (placeholder `example.com` rejected). Missing CIKs are skipped, not fabricated.
- **Indicators:** `POST /v1/indicators` on market-engine computes session VWAP, Wilder ATR-14, and relative volume (20 prior bars) in Python from the supplied bars. Missing bars yield `null`, never `0`. Bars after `as_of_utc` are ignored.
- **Technical agent:** Reads stored bars, calls market-engine, and overwrites snapshot VWAP/ATR/relative volume in code. The LLM may narrate only. Reward/risk stays in `@mrd/scoring`.
- **Not this PR:** Analysis overwrite (#17), signed sessions (#18), queue crash / kill-switch banner (#19). News ingest, macro, post-trade evaluation, Telegram/SMTP delivery, auto-alerts, and execution remain out of scope.

**Not done:** News ingest, macro processor, post-trade evaluation, Telegram/SMTP alert delivery, orchestrator auto-alerts, multi-user RBAC, trade execution.

## 2026-09-14 — Redis Connection Options for BullMQ Workers

**Decision:** Add a `forWorker` parameter to `createRedisConnection()` that sets `maxRetriesPerRequest: null` when creating connections for BullMQ Workers, while keeping the default value of `3` for other uses.

**Why:** BullMQ version 6.3.4 Workers require `maxRetriesPerRequest: null` in Redis connection options for blocking operations (BRPOP), but our shared Redis connection factory was setting it to `3`, causing fatal crashes at worker registration with error `BullMQ: Your redis options maxRetriesPerRequest must be null`.

**Also decided:**

- Modified `createRedisConnection(redisUrl, forWorker)` in `apps/worker/src/redis/connection.ts` to conditionally set `maxRetriesPerRequest` based on the `forWorker` parameter.
- Updated worker initialization in `apps/worker/src/index.ts` to pass `forWorker: true` when creating the Redis connection for workers.
- Added unit tests in `apps/worker/src/redis/connection.test.ts` to verify both connection modes set correct options.
- BullMQ Queues (producers/consumers) tolerate both `null` and numeric values, so they remain unaffected.
- API queue clients in `apps/api/src/routes.ts` continue using their own connection instances with `maxRetriesPerRequest: 2`, which is compatible with Queue operations.

**Not done:** The API does not share the worker's Redis connection factory, so no changes were needed in the API package.

## 2026-09-14 — Queue Naming Convention

**Decision:** Standardize all BullMQ queue names to use hyphens (`-`) as separators instead of colons (`:`).

**Why:** BullMQ version 6.3.4 rejects queue names containing colon characters, which caused fatal crashes in our worker processes during queue registration.

**Also decided:**

- Updated all queue name constants in `apps/worker/src/queues/constants.ts` from `prefix:name` format to `prefix-name` format (e.g., `ingest:market-data` → `ingest-market-data`).
- Added runtime validation (`validateQueueNames()`) to prevent future colon usage in queue names.
- Updated all log messages throughout processor files to use hyphenated queue names for consistency.
- Updated API queue references in `apps/api/src/routes.ts` to use hyphenated names for all `new Queue()` instantiations and queue-status checks.
- Updated web dashboard in `apps/web/src/app/dashboard/queue/page.tsx` to filter queue categories using hyphenated prefixes.
- Updated all documentation files (`AGENTS.md`, `docs/runbook.md`, `docs/architecture.md`, `docs/decision-log.md`) to reflect the new hyphenated queue naming convention.
- Added unit tests in `apps/worker/src/queues/constants.test.ts` to enforce the naming convention (no colons, hyphen usage, prefix patterns, uniqueness, lowercase).

**Impact:** Existing Redis keys with old colon-separated queue names will not be automatically cleaned up. For local development, consider running `FLUSHDB` on the development Redis instance to clear old queue keys. Production deployments should monitor for orphaned keys.

## 2026-09-14 — Phase 8: Alert persistence and human-triggered notifications

**Decision:** Implement Phase 8: Add alert persistence to database and human-triggered notification system with external delivery gated behind kill switches. Research-only and paper-trading-only remain in effect. No automatic alert spam.

**Why:** Phase 7 added dashboard UI for reviewing research runs. Phase 8 completes the notification pipeline by allowing humans to trigger alerts from the dashboard, with all alerts persisted to the database and external delivery controlled via `KILL_SWITCH_ALERTS`.

**Also decided:**

- **Database**: Added `alerts` table to schema with migration `0002_phase8_alerts.sql`. Table includes `id`, `research_run_id` (nullable FK), `ticker`, `alert_type`, `severity`, `message`, `delivery_status`, `delivery_attempts`, timestamps, `failure_reason`, and `metadata_json`.
- **Alert types**: `research_complete`, `high_conviction_signal`, `risk_threshold_breach`, `trade_executed` (last one unused until execution phase).
- **Severities**: `info`, `warning`, `critical`.
- **Delivery statuses**: `queued`, `suppressed_by_kill_switch`, `delivered`, `failed`, `dry_run`.
- **Database queries**: Added `insertAlert`, `listAlerts`, `getAlertById`, `updateAlertDeliveryStatus` functions to `@mrd/db/queries.ts`.
- **notify-alerts processor**: Real implementation in `apps/worker/src/processors/notify-alerts.ts`:
  - Always persists alerts to database regardless of delivery configuration
  - Checks `KILL_SWITCH_ALERTS` (default `true`) — if enabled, marks alert as `suppressed_by_kill_switch` and skips external delivery
  - Checks `ALERT_DRY_RUN` — if enabled, marks alert as `dry_run` and skips external delivery
  - When kill switch is off and `ALERT_WEBHOOK_URL` is configured, attempts webhook delivery via HTTP POST with JSON payload
  - Updates delivery status to `delivered` on success or `failed` with reason on error
  - Telegram and SMTP delivery are stubs with clear configuration checks and status messages (fail closed)
- **API endpoints**: Added three endpoints in `apps/api/src/routes.ts`:
  - `GET /v1/alerts` — list alerts with optional filters (researchRunId, ticker, severity, deliveryStatus, limit)
  - `GET /v1/alerts/:id` — get single alert by ID
  - `POST /v1/research-runs/:id/alerts` — enqueue alert for a research run (human-triggered from dashboard)
- **API schemas**: Added `alertSummarySchema`, `alertListResponseSchema`, `alertResponseSchema`, `createAlertRequestSchema`, `createAlertResponseSchema` to `@mrd/schemas/src/api.ts`.
- **Dashboard**: Added `/dashboard/alerts` inbox page (`apps/web/src/app/dashboard/alerts/page.tsx`) showing all alerts with delivery status, severity filtering, and metrics.
- **Dashboard action**: Added `NotifyButton` component (`apps/web/src/app/dashboard/runs/[id]/NotifyButton.tsx`) to research run detail page for human-triggered alert creation.
- **Web API client**: Added `getAlerts`, `getAlertById`, `createAlert` functions to `apps/web/src/lib/api.ts`.
- **Environment variables**: Added to `.env.example`:
  - `ALERT_DRY_RUN` (default `false`) — dry run mode for testing without external delivery
  - `ALERT_WEBHOOK_URL` — webhook endpoint for JSON POST delivery
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — Telegram delivery (stub, not implemented)
  - `ALERT_SMTP_HOST`, `ALERT_SMTP_PORT`, `ALERT_SMTP_USER`, `ALERT_SMTP_PASSWORD`, `ALERT_SMTP_FROM`, `ALERT_SMTP_TO` — SMTP delivery (stub, not implemented)
- **Tests**: Added `apps/worker/tests/notify-alerts.test.ts` covering kill-switch suppression, webhook delivery success/failure, dry run mode, and persistence in all cases.
- **Documentation**: Updated `README.md`, `docs/architecture.md`, `docs/decision-log.md` (this entry), `docs/runbook.md`, `AGENTS.md` with Phase 8 details.

**Not done:** Automatic alert triggering from orchestrator (intentionally deferred — alerts are human-triggered only), Telegram/SMTP delivery implementations (stubs present), real-time alert dashboard updates (static page refresh), multi-user alert routing, trade execution. Deferred to Phase 9+.

## 2026-09-14 — Phase 7: Next.js App Router private review dashboard

**Decision:** Implement Phase 7: Replace the `apps/web` stub with a real Next.js App Router private dashboard for reviewing research runs, candidates, and queue status. Research-only and paper-trading-only remain in effect. No trade execution. No external alert delivery.

**Why:** Phase 6 completed orchestrator and scoring workflows. Phase 7 adds the human review interface so admins can inspect research outputs before any later decision on paper trades or alerts.

**Also decided:**

- Next.js App Router (not Pages Router) in `apps/web`, TypeScript strict mode
- Single-admin cookie session auth using `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `SESSION_SECRET` from env
- Pages: `/login`, `/dashboard` (home), `/dashboard/runs` (list), `/dashboard/runs/[id]` (detail), `/dashboard/queue` (status), `/dashboard/actions` (enqueue jobs)
- Kill-switch banner surfaces `RESEARCH_ONLY`, `PAPER_TRADING_ONLY`, `KILL_SWITCH_ALERTS`, `KILL_SWITCH_EXECUTION` on every dashboard page
- Calls existing Fastify API (`/health`, `/v1/research-runs`, `/v1/candidates`, `/v1/sources`) over HTTP via `NEXT_PUBLIC_API_BASE_URL` (defaults to `http://127.0.0.1:3001`)
- Action buttons enqueue research jobs via real API endpoints
- Queue status fetches from real `/v1/queue-status` endpoint
- Basic CSS (dense desk UI, readable tables, no design system)
- Web package includes `@mrd/schemas`, `@mrd/shared` workspace deps; imports shared contracts
- Added `pnpm dev:web` script to root `package.json`; documents `WEB_PORT` env var (defaults to `3000`)
- Smoke tests for auth, session logic, and API default URL

**Not done:** Multi-user RBAC, real alert delivery, trade execution UI, fancy charting, production TLS/hardening. These remain research-only constraints until Phase 8+.

## 2026-09-14 — Phase 6: Catalyst verification, analysis agents, orchestrator

**Decision:** Implement Phase 6: Advance past sector scout by implementing catalyst verification, fundamental/technical/risk analysis agents, and orchestrator classification. Add API endpoints for enqueuing and reading Phase 6 workflow results.

**Why:** Phase 5 implemented the Technology Sector Scout which generates candidate reports. Phase 6 completes the research workflow (architecture steps 5–8) by implementing real processors that consume scout outputs, verify catalysts, perform analysis, and classify candidates into intraday/swing/avoid lists.

**Also decided:**

- **Catalyst verification** (`research-verify-catalyst`): Real processor that loads candidate reports from scout output, builds prompts with catalyst-verification context, calls LLM provider structured generation against `catalystVerificationSchema`, and persists verification status/evidence by updating the `candidateReports` table. Respects fixture mode. Fails closed if evidence sources unavailable and fixtures off.
- **Fundamental analysis** (`research-fundamental`): Real processor consuming verified candidates, building prompts with fundamental-analyst context, calling LLM provider structured generation against `fundamentalReportSchema`, and persisting outputs to `candidateReports` via structured JSON. Records LLM calls in `agentLlmCalls` table. Respects fixture mode.
- **Technical analysis** (`research-technical`): Real processor consuming verified candidates, building prompts with technical-analyst context, calling LLM provider structured generation against `technicalTradePlanSchema`, and persisting trade plan details to `tradePlans` table. Records LLM calls in `agentLlmCalls`. Respects fixture mode.
- **Risk analysis** (`research-risk`): Real processor consuming verified candidates, building prompts with downside-risk-analyst context, calling LLM provider structured generation against `downsideRiskReportSchema`, and persisting risk assessments to `candidateReports` via structured JSON. Records LLM calls in `agentLlmCalls`. Respects fixture mode.
- **Orchestrator** (`research-orchestrator`): Real processor that loads research run with all candidates, applies evidence and data-quality gates, builds prompts with orchestrator context, calls LLM provider structured generation against `orchestratorDecisionSchema`, and persists classifications to `tradePlans` table with separate records for `eligible_long_watchlist`, `eligible_short_watchlist`, `consider_longer_window`, `revisit_post_earnings`, `research_only`, and `rejected` classifications. Each classification includes horizon (`intraday` / `swing` / `n/a`), entry/exit/risk plan details, and invalidation reasons. Records LLM calls in `agentLlmCalls`. Respects fixture mode. Does not enqueue external notifications.
- **Database extensions**: Added `getCandidateReportById`, `updateCandidateReport`, `insertAgentLlmCall`, `insertTradePlan`, and `listTradePlans` query functions to `@mrd/db` for Phase 6 workflow persistence.
- **API schemas**: Added `triggerVerifyCatalystRequestSchema`, `triggerAnalysisRequestSchema`, `triggerJobResponseSchema`, `tradePlanSummarySchema`, and `tradePlanListResponseSchema` to `@mrd/schemas` for Phase 6 API payloads.
- **API endpoints**: Added `POST` and `GET` endpoints at `/v1/research-runs/:id/verify-catalyst`, `/v1/research-runs/:id/fundamental`, `/v1/research-runs/:id/technical`, `/v1/research-runs/:id/risk`, and `/v1/research-runs/:id/orchestrator`. Each `POST` enqueues the respective BullMQ job. Each `GET` returns relevant persisted outputs (verification status from `candidateReports`, analysis results from `candidateReports`, or trade plans from `tradePlans`).
- **Fixture mode**: All Phase 6 processors support `ENABLE_DEV_FIXTURES=true` for local development and CI without requiring live LLM provider keys.
- All processors validate payloads with Zod schemas, fail closed on missing providers when fixtures are off, record LLM interactions in `agentLlmCalls`, and maintain existing `AgentName` enum values for audit trails.
- Agent names in LLM calls match the strict `AgentName` enum: `catalyst_verifier`, `fundamental`, `technical`, `downside_risk`, `orchestrator`.
- All processors pass `promptVersion` and `agentName` explicitly to `provider.generateStructured` as required by the `StructuredGenerationRequest` interface.

**Not done:** Dashboard UI, real alert delivery, trade execution, opening-reaction specialist (deferred), portfolio-risk filter as separate feature (thin gates in orchestrator are acceptable), comprehensive integration tests for all Phase 6 workflows end-to-end. Fix for `tests/api-phase2.test.ts` database mocking issue deferred (not Phase 6 specific).

## 2026-09-14 — Phase 5: Scheduled jobs, real sector scout, queue APIs

**Decision:** Implement Phase 5: Add BullMQ repeatable scheduled jobs (cron-style) for universe scan, market data ingest, and SEC filings ingest. Implement the first real Technology Sector Scout processor consuming eligible universe members and generating LLM-driven evidence packets. Add queue/job status API endpoints and API to enqueue sector scout jobs.

**Why:** Phase 4 established BullMQ workers but left processors as stubs and provided no scheduling or job management APIs. Phase 5 advances the architecture workflow past universe scan by implementing the first real research agent and providing the infrastructure to run jobs on a schedule.

**Also decided:**

- **Scheduled jobs** implemented in `apps/worker/src/schedules.ts` with three cron patterns: universe scan (weekdays 4:30pm UTC), market data ingest (weekdays 8pm UTC), SEC filings ingest (weekdays 10pm UTC).
- **Environment flags** gate all scheduled jobs: `ENABLE_SCHEDULED_JOBS=true` is the master switch, plus individual flags `ENABLE_SCHEDULED_UNIVERSE_SCAN`, `ENABLE_SCHEDULED_MARKET_DATA_INGEST`, `ENABLE_SCHEDULED_SEC_FILINGS_INGEST`. All default to `false` to prevent API spam in CI/local environments.
- **Sector scout processor** (`apps/worker/src/processors/research-sector-scout.ts`) is the first real implementation:
  - Loads eligible universe members from completed research runs using new `getUniverseMembersByRunAndSector` query.
  - Builds prompts for technology sector scouting with sector-specific context (benchmark tickers, macro drivers, sector themes).
  - Calls LLM provider (`createLlmProvider().generateStructured`) to generate `sectorScoutReportSchema`-validated output (up to 10 upside and 10 downside candidates with evidence).
  - Caps results at configured `maxCandidates` (default 5 each direction per architecture).
  - Respects fixture mode (`ENABLE_DEV_FIXTURES=true`) with labeled mock candidates.
  - **Persistence:** Real inserts to `candidateReports` table via new `insertCandidateReport` query. Each candidate report stores full evidence packet as JSON, ticker, sector, agent metadata (name, prompt version, model provider/name), input hash, and extracted evidence/confidence scores. Works in both fixture mode and LLM mode.
- **Queue status API** (`GET /v1/queue-status`) returns waiting/active/completed/failed counts for key queues.
- **Sector scout API endpoints**:
  - `POST /v1/research-runs/:id/sector-scout` enqueues a sector scout job for a research run with sector, direction, and max candidates.
  - `GET /v1/research-runs/:id/sector-scout` lists scout results (candidate reports) for a research run.
- **Database query** `getUniverseMembersByRunAndSector` added to `@mrd/db` to fetch eligible universe members for scout processing.
- **API schemas** added to `@mrd/schemas` for trigger/response and queue status payloads.
- Graceful shutdown: schedules are closed alongside workers on SIGTERM/SIGINT.
- Documentation updated: `README.md`, `docs/architecture.md` (Phase 5 status), `docs/runbook.md` (schedule/flag docs).

**Not done:** Catalyst verification job (optional), comprehensive unit/integration tests for new functionality, Next.js dashboard, real alert delivery, trade execution. Catalyst verification and full test coverage deferred to Phase 5 continuation or Phase 6.

## 2026-09-14 — Phase 4: BullMQ workers with Redis-backed queueing

**Decision:** Implement Phase 4: Stand up BullMQ + Redis workers in `apps/worker` for 12 queues: `ingest-market-data`, `ingest-sec-filings`, `ingest-news`, `research-macro`, `research-sector-scout`, `research-verify-catalyst`, `research-fundamental`, `research-technical`, `research-risk`, `research-orchestrator`, `evaluate-post-trade`, `notify-alerts`. Processors are stub implementations that validate payloads and enforce fail-closed behavior when providers are unconfigured. Research-only and paper-trading-only remain in effect.

**Why:** Phase 3 added live HTTP transports but no job queueing or scheduling infrastructure. Phase 4 adds the worker foundation that will enable asynchronous ingestion, multi-agent research workflows, and scheduled jobs in later phases.

**Also decided:**

- Queue constants and typed job payloads defined with Zod schemas in `apps/worker/src/queues/`.
- Redis connection utility (`apps/worker/src/redis/connection.ts`) implements fail-closed behavior: throws `RedisConnectionError` when `REDIS_URL` is missing or Redis is unreachable.
- All 12 BullMQ workers registered in `apps/worker/src/workers.ts` with queue-specific concurrency limits (ingestion: 2, research: 1, evaluation: 1, notifications: 1).
- Ingestion processors (`ingest-market-data`, `ingest-sec-filings`) check for required provider keys and throw `ProviderNotConfiguredError` when missing — never fabricating data.
- Notification processor (`notify-alerts`) validates payload and respects `KILL_SWITCH_ALERTS` but explicitly does NOT send external notifications (email/SMS/webhook) — logs only, with Phase 5+ comment.
- Research and evaluation processors are safe stubs that log job details and mark completion.
- Graceful shutdown: workers close cleanly on SIGTERM/SIGINT.
- Unit tests cover Redis connection (fail-closed), payload validation (Zod), and processor behavior (fail-closed on missing keys, no external notifications).
- Added `pnpm dev:worker` script to root package.json.

**Not done:** Repeatable scheduled jobs, API endpoints for queue/job status or job enqueuing, Next.js dashboard, real alert delivery, trade execution. Deferred to Phase 5+.

## 2026-09-13 — Phase 3: live HTTP transports for Alpaca, SEC EDGAR, and LLMs

**Decision:** Implement Phase 3: Add live HTTP transports for Alpaca (market data, broker connectivity), SEC EDGAR (filings, facts), and LLM providers (Grok, Gemini, Hermes) with structured output generation.

**Why:** Phase 2 established labeled fixture data but left provider interfaces as stubs. Phase 3 wires up real external services, enabling us to fetch current market data, SEC filings, and generate LLM-driven research outputs.

**Also decided:**

- **Alpaca**: Implemented Alpaca broker provider (`@mrd/providers/src/broker/alpaca.ts`) with HTTP client for market data (bars, quotes, latest trade, multi-ticker snapshots), broker connectivity (account, positions, orders), and asset search by symbol. Uses `ALPACA_API_KEY`, `ALPACA_SECRET_KEY`, and `ALPACA_BASE_URL` (defaults to `https://data.alpaca.markets`). Typed with Zod validation.
- **SEC EDGAR**: Implemented SEC provider (`@mrd/providers/src/sec/sec-edgar.ts`) with HTTP client for CIK-to-ticker mapping, company submissions (10-K/Q forms), and company facts (XBRL data). Uses `SEC_USER_AGENT` (required by data.sec.gov). Typed with Zod validation.
- **LLMs**: Implemented LLM provider factory (`@mrd/providers/src/llm/index.ts`) supporting three providers:
  - **Grok** (`@mrd/providers/src/llm/grok.ts`): Uses x.ai API with `GROK_API_KEY` and `GROK_BASE_URL`. Supports structured output via `json_schema` response format.
  - **Gemini** (`@mrd/providers/src/llm/gemini.ts`): Uses Google Generative AI with `GEMINI_API_KEY`. Supports structured generation via `response_mime_type: "application/json"` and `response_schema`.
  - **Hermes** (`@mrd/providers/src/llm/hermes.ts`): Uses OpenAI-compatible API with `HERMES_API_KEY` and `HERMES_BASE_URL`. Structured output via `response_format: { type: "json_schema" }`.
- All LLM providers implement `generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<StructuredGenerationResponse<T>>` with Zod schema-based validation.
- Provider factory (`createLlmProvider()`) selects the first configured provider from environment (checks `GROK_API_KEY`, `GEMINI_API_KEY`, `HERMES_API_KEY` in that order).
- Each provider validates structured responses against the provided Zod schema and throws `LlmProviderError` on validation failure or network/API errors.
- Fail-closed behavior: if no LLM provider is configured and fixtures are disabled, requests throw `LlmProviderError`.
- Added `ENABLE_DEV_FIXTURES` environment flag to support fixture-only development without requiring live API keys.
- Health endpoint (`/health`) includes provider status (alpaca_connected, sec_edgar_connected, llm_available) and kill switches.
- All provider clients use typed payloads and responses with Zod validation.

**Not done:** BullMQ workers, scheduled jobs, Next.js dashboard, real alert delivery, trade execution. Deferred to Phase 4+.

## 2026-09-10 — Phase 2: Fastify API + read-only endpoints

**Decision:** Implement Phase 2: Add Fastify HTTP API with read-only endpoints for research runs, sources, candidates, and provider status. Serve labeled fixture data when `ENABLE_DEV_FIXTURES=true`.

**Why:** Phase 1 established contracts, schema, and health checks. Phase 2 adds the first external interface (HTTP API) so a later dashboard can list and inspect research outputs.

**Also decided:**

- Read-only API endpoints at `/v1` for research runs, source documents, candidate reports, and latest run.
- Labeled fixture data (`FIX1`, `FIX2`) for development and CI without requiring external provider connectivity.
- `ENABLE_DEV_FIXTURES` environment flag gates fixture serving (defaults `false` in production).
- `API_PORT` defaults to `3001`; documented in `.env.example`.
- Provider status in `/health` response (placeholder keys; no live transport yet).
- Tests cover fixture mode, empty-list success, and that fixtures are gated by the flag.

**Not done:** Write endpoints, BullMQ, Next.js dashboard, real alert delivery, trade execution, live HTTP transports for Alpaca/SEC/LLMs. Deferred to Phase 3+.

## 2026-09-09 — Phase 1: Contracts, scoring, database schema

**Decision:** Implement Phase 1: Establish shared contracts (`@mrd/schemas`), scoring logic (`@mrd/scoring`), database schema (`@mrd/db`), health endpoints for API and Python services, and repository hygiene. Research-only and paper-trading-only from the start.

**Why:** We need a typed, testable, fail-closed foundation before adding HTTP transports, queuing, or UI.

**Also decided:**

- Zod 3 for contracts; strict version `1.0.0`
- Drizzle ORM for Postgres + TimescaleDB + pgvector
- Long score (0–100), crash score (1–10), position size (% of buying power)
- UTC-first with `DISPLAY_TIMEZONE` for rendering
- Kill switches: `RESEARCH_ONLY`, `PAPER_TRADING_ONLY`, `KILL_SWITCH_ALERTS`, `KILL_SWITCH_EXECUTION`
- Agent/prompt version tracking
- Hash-based duplicate detection
- No fabrication of news, filings, or market data; missing scores are recorded as missing
- Source records store raw payloads plus parsed/normalized fields

**Not done:** Live HTTP transports, BullMQ, scheduled jobs, Next.js dashboard, real alert delivery, trade execution. Deferred to Phase 2+.

## 2026-09-08 — Repository scaffolding

**Decision:** Scaffold the monorepo with pnpm workspaces, Docker Compose for Postgres + Redis, TypeScript strict mode, Vitest, and Drizzle.

**Why:** Establish the technical foundation for all later phases.

**Also decided:**

- Node.js 22+, pnpm 9+, Python 3.12
- Docker Compose `dev` profile binds Postgres/Redis to `127.0.0.1` only
- Fastify for Node HTTP, FastAPI for Python services
- TimescaleDB for hypertables, pgvector for embeddings
- BullMQ over Redis for later job queueing
- No LangGraph; keep BullMQ for workflow orchestration unless explicit decision to change
- `.env.example` for local defaults; `.env` git-ignored

**Not done:** Live providers, research agents, Next.js dashboard, trade execution. Deferred to Phase 1+.
