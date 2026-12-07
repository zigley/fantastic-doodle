# Data dictionary

Status: **Phase 1 schema implemented**; Phase 9 writes `market_bars`, `market_quotes`, `sec_filings`, `source_documents`, and `source_raw_payloads` from ingest jobs. All timestamps are UTC. Display timezone is `DISPLAY_TIMEZONE`.

## Tables

| Table                    | Purpose                    | Notes                                    |
| ------------------------ | -------------------------- | ---------------------------------------- |
| `schema_migrations`      | Applied SQL filenames      | Custom migrator                          |
| `users`                  | Minimal account rows       | Auth lands later; no plaintext passwords |
| `portfolios`             | Paper portfolio skeleton   | Equity used later for sizing             |
| `research_runs`          | One research cycle         | Optional session window                  |
| `universe_members`       | Eligible symbols for a run | Unique `(research_run_id, ticker)`       |
| `source_documents`       | Normalized source ledger   | Unique `(url, content_sha256)`           |
| `source_raw_payloads`    | Unparsed provider payloads | Separate from parsed records             |
| `sec_filings`            | EDGAR metadata             | Unique accession number                  |
| `news_events`            | Normalized news items      | Deduped by URL + hash                    |
| `market_bars`            | OHLCV                      | TimescaleDB hypertable on `bar_time_utc` |
| `market_quotes`          | Latest quotes              | Freshness used by health                 |
| `candidate_reports`      | Agent JSON outputs         | Unique `(run, ticker, agent_name)`       |
| `trade_plans`            | Conditional plans          | Levels come from computed data           |
| `agent_llm_calls`        | Raw + parsed LLM I/O       | Usage, latency, prompt version           |
| `dead_letter_jobs`       | Failed ingest or JSON      | Unresolved index                         |
| `post_trade_evaluations` | 1/5/20/60 outcomes         | Original plan frozen                     |

## Source ledger required fields

- `source_url`
- `source_type`
- `issuer_ticker` (nullable when unknown)
- `published_or_filed_at_utc`
- `ingested_at_utc`
- `content_sha256`
- `agent_name`, `model_provider`, `model_name`, `prompt_version` when an agent used it

## Market-data bars (Timescale)

`market_bars` is a hypertable partitioned by `bar_time_utc`. Primary key is `(symbol, timeframe, bar_time_utc)`. Session VWAP, Wilder ATR-14, and relative volume are computed in `services/market-engine` from these rows, never by an LLM.

## Embeddings (pgvector)

Document chunks and embeddings are not created in Phase 1. The `vector` extension is enabled so later migrations do not require a database rebuild.
