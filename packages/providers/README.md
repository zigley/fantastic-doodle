# @mrd/providers

Interfaces for market data, LLMs, and SEC EDGAR. Domain code depends on these
types, not on Alpaca, Grok, Gemini, Hermes, or SEC HTTP clients.

**Phase 9:** live Alpaca bars/quotes (with raw payload capture) and SEC EDGAR
submissions are persisted by worker ingest jobs. Mock/fixture adapters remain
for `ENABLE_DEV_FIXTURES=true`.

- Mock market data uses tickers `FIX1` / `FIX2` and is labeled
  `development_fixture` / `not_live_market_data`. Fixture VWAP is an OHLC
  average computed in code, not an exchange VWAP. Fixture SEC filings are
  labeled `not_a_real_sec_filing`.
- Alpaca, Grok, Gemini, Hermes, and SEC throw `ProviderNotConfiguredError`
  when keys are missing. Live HTTP is used only with real credentials.
  They do not invent prices, filings, or research.
- Databento is reserved and not implemented.
- Structured LLM output is Zod-validated with one repair retry, then dead-lettered.
- Provider status reports boolean secret presence only. Never log key values.
