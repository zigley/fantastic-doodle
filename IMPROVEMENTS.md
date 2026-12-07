# Market Research Desk Improvements

Prioritized list of identified bugs, data quality issues, reliability concerns, security gaps, UX improvements, test coverage, and dev ergonomics enhancements for the market-research-desk repository.

**Last Updated**: 2026-11-27  
**Review Date**: After each merge to main

---

## Priority Legend

- **P0**: Critical — blocks users, causes data corruption, or violates security requirements
- **P1**: High — degrades core functionality, accuracy, or developer experience
- **P2**: Medium — nice-to-have improvements, polish, or technical debt

---

## P0: Critical Issues

### P0-1: SESSION_SECRET startup validation missing
**Problem**: When `SESSION_SECRET` is missing or still set to the `.env.example` placeholder value (`replace-with-at-least-32-random-bytes`), the Next.js web dashboard fails at login with an unclear "Failed to create session" error. Users must debug logs to discover the root cause. Since PR #18, `SESSION_SECRET` is required for all production deploys and when `DASHBOARD_AUTH_DISABLED=false` in development.

**Evidence**:
- File: `apps/web/src/lib/auth.ts:55-57`
- Current behavior: `createSession()` throws at login time: `"SESSION_SECRET must be set to at least 32 characters before issuing a session"`
- File: `apps/web/src/lib/session-token.ts:17-24`
- `getSessionSecret()` returns `null` when secret is too short or matches the example placeholder
- No startup validation in `apps/web` package.json scripts or Next.js config

**Proposed Fix**:
1. Add a startup validation module `apps/web/src/lib/validate-env.ts` that checks `SESSION_SECRET` before the app accepts requests
2. Call this validator from `apps/web/next.config.ts` (synchronously during build/start)
3. Throw a clear error with actionable message: 
   ```
   FATAL: SESSION_SECRET must be set in .env to at least 32 characters.
   Current value is missing or matches the .env.example placeholder.
   Generate a secret: openssl rand -base64 32
   ```
4. Guard: only validate when auth is enabled (`!isDashboardAuthDisabled()` or `NODE_ENV === "production"`)

**Effort**: 1-2 hours (small module + test + integration into Next.js startup)

**Test Coverage**: Unit test for validation logic + startup integration test

---

### P0-2: Gap % never recorded for IT/Small Cap sectors
**Problem**: Premarket gap percentage is never captured for IT and Small Cap sector scans. The `research-sector-scout` processor calls `provider.getSnapshots()` for Alpaca which returns `gap_percent` in the response (see `packages/providers/src/market-data/alpaca.ts:528-541`), but the scout code only uses `latest_price`, `prev_close`, and `premarket_volume` from those snapshots. The `gap_percent` field is ignored, leaving scouts with no premarket gap data for non-OTC sectors.

**Evidence**:
- File: `apps/worker/src/processors/research-sector-scout.ts:270-275`
  ```typescript
  const snap = await provider.getSnapshots(memberTickers);
  const snapshotsBySymbol = new Map(
    snap.map((s) => [
      s.symbol,
      {
        latest_price: s.latest_price,
        gap_percent: s.gap_percent,  // <-- CAPTURED BUT NOT USED IN PROMPT
        premarket_volume: s.premarket_volume,
      },
    ] as const),
  );
  ```
- File: `apps/worker/src/processors/research-sector-scout.ts:625-635`
  - Price info formatting only uses `latest_price` and manually computes a gap from `prev_close` for OTC delayed EOD fallback
  - Live Alpaca snapshots' `gap_percent` is never shown to the LLM
- File: `packages/providers/src/market-data/alpaca.ts:528-541`
  - Alpaca provider correctly computes and returns `gap_percent` when `latestPrice` and `prevClose` are both present

**Proposed Fix**:
1. Update `buildUserPrompt()` in `research-sector-scout.ts` to include `gap_percent` in the price info line when non-null:
   ```typescript
   if (snap && snap.latest_price !== null) {
     const gapStr = snap.gap_percent !== null 
       ? `, Gap: ${snap.gap_percent >= 0 ? '+' : ''}${snap.gap_percent.toFixed(2)}%`
       : '';
     priceInfo = `Latest: $${snap.latest_price.toFixed(2)}${gapStr}`;
   }
   ```
2. Add a data quality flag when gap is unavailable (e.g., `missing_gap_data`)
3. Update tests to verify gap % is included in scout prompt for Alpaca snapshots

**Effort**: 1-2 hours (small code change + test updates)

**Test Coverage**: Extend `research-sector-scout.test.ts` to assert gap % appears in LLM prompt

---

## P1: High Priority Issues

### P1-1: Stale price data handling after market holidays
**Problem**: The `research-sector-scout` processor checks if bars are "stale" using a fixed 4-day threshold (`barAgeDays > 4`). This logic works for normal weekends (Friday market close → Monday premarket = ~3 days) but fails on 3-day holiday weekends (e.g., Friday before MLK Day → Tuesday premarket = ~4.5 days) and can flag fresh data as stale the day after a single holiday. The 4-day cutoff is arbitrary and not calendar-aware.

**Evidence**:
- File: `apps/worker/src/processors/research-sector-scout.ts:188-199`
  ```typescript
  const barAgeMs = newestBar ? now - newestBar.bar_time_utc.getTime() : Infinity;
  const barAgeDays = barAgeMs / (1000 * 60 * 60 * 24);
  const barsAreStale = barAgeDays > 4 || bars.length === 0;
  ```
- Logic does not account for:
  - Market holidays (NYSE/NASDAQ closed, no bars published)
  - 3-day weekends (Memorial Day, Labor Day, etc.)
  - Half-days (early close, but still valid bars)

**Proposed Fix**:
1. Create a `packages/shared/src/market-calendar.ts` module with:
   - `isMarketHoliday(date: Date): boolean` — checks against known NYSE/NASDAQ holidays (MLK, Presidents, Memorial, Independence, Labor, Thanksgiving, Christmas)
   - `getLastMarketDay(asOf: Date): Date` — walks backward from `asOf` to find the most recent non-weekend, non-holiday date
   - `getExpectedMarketDays(from: Date, to: Date): number` — counts expected trading days between two dates
2. Update staleness check in `research-sector-scout.ts`:
   ```typescript
   const lastExpectedMarketDay = getLastMarketDay(new Date());
   const barDate = newestBar?.bar_time_utc ?? new Date(0);
   const barsAreStale = barDate < lastExpectedMarketDay || bars.length === 0;
   ```
3. Add a data quality flag when bars are from before the last expected market day

**Effort**: 3-4 hours (calendar module + tests + integration)

**Test Coverage**:
- Unit tests for `isMarketHoliday()` covering 2024-2026 holidays
- Unit tests for `getLastMarketDay()` on regular weekends, 3-day weekends, mid-week holidays
- Integration test in `research-sector-scout.test.ts` verifying bars from last market day are not marked stale

**Note**: Consider using a lightweight market calendar library (e.g., `date-holidays`) or the existing Alpaca calendar API for production accuracy.

---

### P1-2: Per-ticker source URL deduplication and validation
**Problem**: The scout prompt instructs the LLM to "copy its exact url into catalyst.source_urls" for news items, but there is no server-side validation that ensures each ticker gets unique source URLs. The user reported "the same source URL got recorded for two different tickers (FMCC page used for FNMA)." This suggests the LLM may copy-paste URLs across candidates, or the system does not validate URL-ticker alignment.

**Evidence**:
- File: `apps/worker/src/processors/research-sector-scout.ts:662`
  - Prompt: "When citing a news item, copy its exact url into catalyst.source_urls and source_evidence[].url"
- File: `packages/schemas/src/candidate.ts:21`
  ```typescript
  source_urls: z.array(z.string().min(1)).min(1),
  ```
  - No uniqueness constraint per ticker
- No validation that `source_urls` entries correspond to the specific ticker being researched

**Proposed Fix**:
1. Add a post-processing validation step in `research-sector-scout.ts` after LLM response parsing:
   ```typescript
   function validateSourceUrlsPerTicker(
     candidates: CandidatePacket[],
     newsBySymbol: Map<string, NewsItem[]>
   ): ValidationResult {
     const urlToTickers = new Map<string, Set<string>>();
     for (const candidate of candidates) {
       for (const url of candidate.catalyst.source_urls) {
         if (!urlToTickers.has(url)) {
           urlToTickers.set(url, new Set());
         }
         urlToTickers.get(url)!.add(candidate.ticker);
       }
     }
     const duplicates = Array.from(urlToTickers.entries())
       .filter(([_, tickers]) => tickers.size > 1);
     return { valid: duplicates.length === 0, duplicates };
   }
   ```
2. If duplicates are detected:
   - Add a data quality flag: `duplicate_source_urls`
   - Log a warning with the offending URL and tickers
   - Optionally, reject candidates with duplicate URLs or flag them for manual review
3. Update the scout prompt to explicitly warn: "Each ticker must have its own unique source URLs. Never copy the same URL to multiple tickers."

**Effort**: 2-3 hours (validation function + tests + prompt update)

**Test Coverage**:
- Unit test for `validateSourceUrlsPerTicker()` with cases:
  - All unique URLs → valid
  - One URL shared across two tickers → invalid, returns duplicates
  - Multiple URLs per ticker, all unique → valid

---

### P1-3: OTC sector limited to delayed/EOD data on Massive Basic tier
**Problem**: The OTC universe scout uses Massive Stocks Basic tier, which provides only end-of-day (EOD) delayed daily bars. Live premarket snapshots require Massive Starter tier or higher (see `docs/otc-massive-basic.md`). The current fallback logic (PR #49: `feat(otc): Basic-tier daily-bar gap fallback when snapshots 403`) correctly detects the 403 response and computes gap % from `(last session close - prior session close)`, but this is NOT a live premarket gap. Scouts receive delayed data labeled as such, but users may misinterpret "gap %" as live premarket price movement.

**Evidence**:
- File: `packages/providers/src/market-data/massive.ts:420-510`
  - `getSnapshotsWithEodGapFallback()` fetches grouped daily bars and computes gap from session-to-session close prices
  - Returns `data_basis: "delayed_eod"` to flag this limitation
- File: `apps/worker/src/processors/research-sector-scout.ts:584-593`
  - `describeDelayedEodGap()` labels these as "DELAYED/EOD, NOT live premarket"
- File: `apps/worker/src/processors/research-sector-scout.ts:655`
  - Prompt includes disclaimer: "Data note: 'Delayed EOD gap' figures come from Massive Stocks Basic end-of-day daily bars (last session close vs prior session close). They are NOT live premarket prices or premarket volume."

**Current Mitigation**:
- System correctly flags delayed data with `delayed_eod_gaps` data quality flag
- UI should display this flag prominently on Today dashboard for OTC picks

**Proposed Improvements** (P2 - future):
1. **Upgrade to Massive Starter tier** (5 req/min → 50 req/min, live snapshots) when budget allows
2. **Add a visual indicator on the Today dashboard** for candidates with `delayed_eod_gaps` flag (e.g., "⏱️ Delayed EOD data" badge)
3. **Suppress OTC premarket scans** until live snapshot access is available, or clearly mark them as "After-Hours Research Only" in the UI

**Effort**: No code change needed immediately (documentation/UX polish only). Upgrading Massive tier is a business decision.

**Documentation**: Update `README.md` and `docs/runbook.md` to clarify OTC data limitations and recommended tier.

---

## P2: Medium Priority Improvements

### P2-1: Partial verification and thin news coverage handling
**Problem**: Several picks are flagged as "partially verified" or rely on "thin news coverage". While these are valid data quality flags, the system does not provide clear guidance on how to interpret them or what confidence threshold to use. Users may be unsure whether to act on these picks or treat them as low-priority.

**Evidence**:
- File: `packages/prompts/src/sector-scout.ts:145`
  - Prompt: "Add data quality flags: 'weekend_data', 'limited_intraday_data', 'thin_news_coverage', 'stale_filing_data'"
- File: `packages/prompts/src/catalyst-verifier.ts:42`
  - Catalyst verifier identifies "stale" and "weak" evidence
- User feedback: "several picks are only 'partially verified' or rely on thin news coverage"

**Proposed Improvements**:
1. **Confidence scoring rubric**: Document minimum confidence thresholds for different use cases:
   - Research-only alerts: `confidence >= 0.6`
   - Paper trading candidates: `confidence >= 0.75`
   - Manual review required: `confidence < 0.6`
2. **Dashboard UX**:
   - Add a filter on Today page to show/hide low-confidence picks (`confidence < 0.7`)
   - Display data quality flags prominently with tooltips explaining what each flag means
   - Add a "Verification Status" badge: ✅ Fully Verified | ⚠️ Partially Verified | ❌ Unverified
3. **Prompt engineering**:
   - Update scout prompt to explicitly state: "If news coverage is thin (< 2 articles in 72 hours), add 'thin_news_coverage' flag and reduce confidence by 0.1"
   - Instruct orchestrator to downgrade or reject candidates with multiple data quality flags

**Effort**: 4-5 hours (UX polish + prompt tuning + dashboard filters)

**Test Coverage**: UI snapshot tests for data quality flag badges and filters

---

### P2-2: Test coverage for edge cases and error handling
**Problem**: Current test coverage is focused on happy-path scenarios. Edge cases (e.g., empty universe, all tickers fail to fetch, LLM returns invalid JSON, Alpaca rate limit exceeded) are not systematically tested. This increases the risk of silent failures or unclear error messages in production.

**Evidence**:
- File: `apps/worker/src/processors/research-sector-scout.test.ts`
  - Tests cover fixture mode and basic LLM mocking
  - Missing tests for:
    - Universe with zero members
    - All snapshots return null (no price data)
    - LLM returns empty `candidates` array
    - LLM returns malformed JSON (throws parse error)
    - Alpaca 429 rate limit
    - Massive 403 entitlement error (OTC)
    - Database insert failures

**Proposed Improvements**:
1. Add error scenario tests for each processor:
   - `research-sector-scout.test.ts`: empty universe, all null snapshots, LLM parse failure
   - `research-catalyst-verifier.test.ts`: missing source URLs, inaccessible URLs
   - `research-technical.test.ts`: missing market-engine indicators
2. Add integration tests for queue/worker error handling:
   - Job retries on transient failures (Alpaca 500, Redis connection lost)
   - Dead-letter queue behavior after max retries
   - Alert generation on critical failures

**Effort**: 6-8 hours (comprehensive error test suite across all processors)

**Test Coverage**: Target 85%+ coverage for all `apps/worker/src/processors/**` files

---

### P2-3: Dev ergonomics: worker startup and queue name fixes
**Problem**: 
1. `pnpm dev:worker` references `ts-node` which is not a dependency (should use `tsx` like API)
2. BullMQ 6.x rejects queue names containing `:` (e.g., `research:sector-scout`), causing runtime failures

**Evidence**:
- File: `AGENTS.md:82-87`
  ```
  - `pnpm dev:worker` references `ts-node`, which is not a dependency (unlike
    `apps/api`, which uses `tsx`).
  - BullMQ 6.x rejects queue names containing `:` (e.g. `research:sector-scout`),
    so the worker and the API's `/v1/queue-status` and sector-scout enqueue routes
    fail at runtime with "Queue name cannot contain :". These are application bugs,
    not environment problems.
  ```

**Proposed Fix**:
1. Update `apps/worker/package.json` to use `tsx` instead of `ts-node`:
   ```json
   "scripts": {
     "dev": "tsx watch src/index.ts"
   }
   ```
2. Find all queue name definitions and replace `:` with `-`:
   ```bash
   # Search for queue names
   grep -r "research:" apps/worker apps/api packages
   ```
3. Update queue name constants (e.g., in `apps/worker/src/queues.ts` or `packages/shared/src/constants.ts`)
4. Update API routes that reference queue names
5. Add a test to verify queue names comply with BullMQ 6.x constraints (no `:` characters)

**Effort**: 2-3 hours (dependency change + queue name refactor + tests)

**Test Coverage**: Unit test to validate queue names match `/^[a-zA-Z0-9_-]+$/`

---

### P2-4: Dashboard "Today" page UX improvements
**Problem**: The Today dashboard (Phase 7) is functional but lacks polish:
- No real-time updates (must refresh page to see new picks)
- No sorting/filtering by confidence, sector, or data quality flags
- No "Notify All" button to send bulk alerts for high-confidence picks
- Alert delivery status is only visible on the separate `/dashboard/alerts` page

**Proposed Improvements**:
1. **Real-time updates**: Add WebSocket or SSE to stream new candidates as they arrive
2. **Sorting and filtering**:
   - Sort by: confidence (default), gap %, sector, timestamp
   - Filter by: sector, confidence range, data quality flags, verification status
3. **Bulk actions**:
   - "Notify All High-Confidence" button (confidence >= 0.75)
   - "Export to CSV" for offline analysis
4. **Inline alert status**: Show alert delivery status next to each candidate (✅ Sent | ⏳ Queued | ❌ Failed)

**Effort**: 8-10 hours (significant UI work + API endpoints for filtering/bulk actions)

**Test Coverage**: Playwright end-to-end tests for dashboard interactions

---

### P2-5: Logging and observability improvements
**Problem**: Current logging is primarily `console.log` statements. No structured logging, no request tracing, no performance metrics. Difficult to diagnose production issues or measure system health.

**Evidence**:
- Files: `apps/api/src/server.ts`, `apps/worker/src/processors/*.ts`
  - Extensive use of `console.log()` and `console.error()`
- No request IDs or correlation IDs for tracing
- No OpenTelemetry spans despite `OTEL_*` env vars in `.env.example`

**Proposed Improvements**:
1. **Structured logging**:
   - Add `pino` logger to API and worker
   - Include request ID, job ID, ticker, sector in all log entries
2. **OpenTelemetry instrumentation**:
   - Add spans for LLM calls, database queries, provider API calls
   - Measure latency and error rates
3. **Health check endpoints**:
   - `GET /v1/health` — API health (Postgres, Redis, provider connectivity)
   - `GET /v1/metrics` — Prometheus-compatible metrics (job queue depth, success/failure rates, latency percentiles)

**Effort**: 10-12 hours (significant refactor + telemetry setup)

**Test Coverage**: Unit tests for logger, integration tests for health endpoints

---

## Summary

| Priority | Count | Total Effort Estimate |
|----------|-------|----------------------|
| P0       | 2     | 2-4 hours            |
| P1       | 3     | 8-12 hours           |
| P2       | 5     | 30-40 hours          |
| **Total**| **10**| **40-56 hours**      |

**Recommended Immediate Actions** (this PR):
1. ✅ P0-1: Add SESSION_SECRET startup validation (1-2 hours)
2. ✅ P0-2: Record gap % for IT/Small Cap from Alpaca snapshots (1-2 hours)
3. ✅ P1-1: Improve staleness detection for market holidays (3-4 hours)
4. ✅ P1-2: Add per-ticker source URL validation (2-3 hours)
5. ✅ Write tests for all fixes (included in above estimates)

**Total effort for this PR**: ~8-12 hours

**Left for future PRs**:
- P1-3: OTC data tier upgrade (business decision)
- P2-1 through P2-5: UX polish, error coverage, dev ergonomics, observability (30-40 hours)

---

## Appendix: Testing Standards

All fixes should include:
1. **Unit tests**: Cover the core logic in isolation
2. **Integration tests**: Verify end-to-end behavior with mocked dependencies
3. **Regression tests**: Ensure the specific bug does not recur

Test files should follow existing patterns:
- `apps/worker/src/processors/*.test.ts` — processor logic
- `packages/providers/src/market-data/*.test.ts` — provider behavior
- `apps/web/src/lib/*.test.ts` — web utility functions

Run tests before committing:
```bash
pnpm typecheck
pnpm lint
pnpm test
```

---

## Appendix: Deployment Checklist

Before merging any P0 or P1 fix:
1. ✅ All tests pass locally
2. ✅ CI passes (GitHub Actions)
3. ✅ Manual testing in local dev environment (Docker Compose up, all services running)
4. ✅ Reviewed by at least one maintainer
5. ✅ Documentation updated (README, runbook, or AGENTS.md if applicable)
6. ✅ No secrets committed
7. ✅ `.env.example` updated if new env vars added

---

**End of IMPROVEMENTS.md**
