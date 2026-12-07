# Bugbot Issue Analysis for PR #70

## Issue 1: Async validation in next.config.ts won't block build/dev

**Location**: `apps/web/next.config.ts:55`

```typescript
import("./src/lib/validate-env.js").then((m) => m.validateStartupEnv());
```

**Problem**: The dynamic import with `.then()` is **asynchronous** and doesn't block Next.js config evaluation. If SESSION_SECRET is missing, the validation error is thrown AFTER `next build` or `next dev` has already started, potentially allowing the app to start in a broken state.

**Verdict**: **REAL BUG** ✅

**Impact**: 
- `next build` succeeds even with invalid SESSION_SECRET
- `next dev` starts even with invalid SESSION_SECRET  
- Error is logged to console but doesn't stop the process
- Dashboard could start accepting requests before validation completes

**Fix**: Import and call synchronously at config load time:
```typescript
import { validateStartupEnv } from "./src/lib/validate-env.js";
validateStartupEnv();
```

---

## Issue 2: validate-env.ts doesn't handle base64 padding edge case

**Location**: `apps/web/src/lib/validate-env.ts:34`

```typescript
if (current.length < 32) {
  throw new Error(...);
}
```

**Problem**: The final length check in `validateStartupEnv()` is **redundant** - `getSessionSecret()` already validates length. However, there's a subtle issue: `getSessionSecret()` checks length BEFORE the check in `validateStartupEnv()`, so this code path is never reached when `secret` is not null.

The validation logic has an issue: it only checks length when `getSessionSecret()` returns null, meaning the secret passed length validation but failed the placeholder check. This creates confusing error messages.

**Verdict**: **FALSE ALARM** (but code is redundant) ⚠️

**Impact**: None - the existing checks in `getSessionSecret()` and `session-token.ts` already handle all cases correctly.

**Fix**: Remove redundant validation or clarify the control flow.

---

## Issue 3: market-calendar.ts timezone normalization issue

**Location**: `packages/shared/src/market-calendar.ts:74-76`

```typescript
export function isMarketHoliday(date: Date): boolean {
  const ymd = date.toISOString().slice(0, 10);
  return MARKET_HOLIDAYS.has(ymd);
}
```

**Problem**: The function uses `.toISOString()` which converts to UTC, but market holidays are defined in **Eastern Time** (NYSE/NASDAQ timezone). If someone passes a Date object at 11:59 PM ET on a non-holiday, it's already the next day in UTC (after midnight), potentially causing an off-by-one error.

Example:
- Black Friday 2026-11-27 11:59 PM ET
- Converts to 2026-11-28 04:59 AM UTC
- Gets checked as "2026-11-28" instead of "2026-11-27"

Also: **Black Friday is NOT a full market holiday** (market closes early at 1pm ET but IS open), so it's correctly NOT in MARKET_HOLIDAYS. However, the code doesn't handle early-close days at all.

**Verdict**: **REAL BUG** (timezone issue) ✅

**Impact**:
- Dates near midnight ET can be off by one day
- Could incorrectly identify a trading day as a holiday or vice versa
- Affects staleness detection in `research-sector-scout.ts`

**Fix**: 
1. Convert dates to ET before extracting YYYY-MM-DD
2. Add documentation that dates should be normalized to ET
3. Consider adding early-close day handling (Black Friday, Christmas Eve, July 3)

---

## Summary

| Issue | Location | Verdict | Severity |
|-------|----------|---------|----------|
| 1. Async validation | next.config.ts | **REAL BUG** | High |
| 2. Redundant validation | validate-env.ts | **FALSE ALARM** | Low |
| 3. Timezone normalization | market-calendar.ts | **REAL BUG** | Medium |

**Fixes required**: Issues #1 and #3
**False alarms**: Issue #2
