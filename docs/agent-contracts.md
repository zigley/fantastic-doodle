# Agent contracts

Status: **Phase 9**. Zod schemas live in `@mrd/schemas`. Prompt versions live in `@mrd/prompts` (`1.0.0`). Model output cannot advance until it validates. VWAP, ATR, and relative volume are computed in `services/market-engine` and overlaid in `research-technical`; the LLM must not calculate them.

Every agent is a workflow stage with a prompt version and a strict JSON contract. Invalid structured output is retried once with a repair prompt, then written to a dead-letter record. Live LLM HTTP transports are not implemented yet; the mock provider only returns scripted payloads.

## Common metadata

Present on every agent output (schema version 1.0.0):

| Field                | Type     | Notes                                 |
| -------------------- | -------- | ------------------------------------- |
| `schema_version`     | string   | Contract version                      |
| `prompt_version`     | string   | Prompt builder version                |
| `agent_name`         | string   | Stable agent id                       |
| `model_provider`     | string   | `grok` / `gemini` / `hermes` / `none` |
| `model_name`         | string   | Provider model id                     |
| `as_of_utc`          | string   | Decision timestamp, UTC ISO-8601      |
| `data_freshness_utc` | string   | Oldest critical input timestamp       |
| `run_id`             | string   | Research run id                       |
| `confidence_0_100`   | number   | Integer 0–100                         |
| `data_quality_flags` | string[] | Includes missing-evidence flags       |

## Agents

| Agent                             | Responsibility                                                       | Must not                                                  |
| --------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------- |
| Universe Manager                  | Liquid, sector-labeled U.S. equity universe                          | Include OTC/preferreds/rights/warrants or incomplete rows |
| Macro and Market-Regime           | Regime, sector leadership, scheduled risks                           | Forecast macro outcomes                                   |
| Sector Scout                      | Max 5 upside and 5 downside candidates per GICS sector               | Make a final recommendation                               |
| Special situations (event-driven) | Cross-sector binary/small-cap events                                 | Bypass liquidity flags silently                           |
| Special situations (macro)        | Rates, commodities, tariff, credit cross-asset events                | Forecast macro outcomes                                   |
| Catalyst Verification             | Validate sources; prefer SEC, IR, regulators, exchanges, transcripts | Pass stale, duplicated, unrelated, or unsupported claims  |
| Fundamental and Dilution-Risk     | Filings-based financial and dilution analysis                        | Invent fundamentals                                       |
| Technical and Market-Structure    | Setup and conditional plan from computed indicators                  | Invent prices or levels; compute indicators in the LLM    |
| Opening-Reaction                  | 9:30–10:30 ET follow-through vs fade                                 | Combine intraday and overnight advice                     |
| Downside and Crash-Risk           | Confirmed vs speculative risk; squeeze/reversal                      | Treat high short interest as a short by itself            |
| Options and Positioning           | Optional confirmation input                                          | Block the rest of the pipeline when unavailable           |
| Portfolio Risk Manager            | Limits, correlation, sizing rules                                    | Decide conviction                                         |
| Orchestrator                      | Gates, ranking, final classification                                 | Require a non-empty eligible set                          |
| Post-Trade Evaluator              | 1/5/20/60 session scoring of the original plan                       | Rewrite the original plan with hindsight                  |
| Ingestion bot                     | Fetch, normalize, dedupe, queue                                      | Classify trades or send alerts                            |
| Document extractor                | Primary-source field extraction                                      | Use outside facts not in the document                     |

## Session windows

`premarket` 05:00–09:25 ET, `open_reaction` 09:30–10:30, `midday` 11:30–13:30, `closing` 15:15–16:15, `after_close` 16:00–20:00.

After close, keep **intraday**, **swing**, and **avoid/short-watch** lists separate.

## Orchestrator classifications

`ELIGIBLE_LONG`, `ELIGIBLE_BEAR_WATCH`, `WATCH_ONLY`, `AVOID`, `RESEARCH_ONLY`, `REJECTED`

## Scoring

Implemented in `@mrd/scoring`. Options confirmation is required for a complete long score; if it is missing, the score is `incomplete` and `null`, not zero.

## Provider policy

Provider choice is configuration, not agent logic.

| Work                                             | Default provider                   |
| ------------------------------------------------ | ---------------------------------- |
| Sector scan / headline triage                    | Grok                               |
| Long filings / transcripts / second verification | Gemini                             |
| Background worker / fallback                     | Hermes                             |
| Final classification                             | Configurable; independently logged |
