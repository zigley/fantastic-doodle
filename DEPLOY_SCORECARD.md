# Deployment Guide: Pick Grading Scorecard & Setup Re-weighting

## Overview

This PR adds:
1. **Self-grading scorecard**: Nightly worker job computes forward returns (day 1, day 5) for all past picks
2. **Setup re-weighting**: Config-driven multipliers adjust pick confidence scores based on historical performance

## Changes Summary

### Database
- **New table**: `pick_gradings` (migration `0005_pick_grading.sql`)
- Tracks entry/exit prices and returns for each candidate report
- Indexed on ticker, report_date, direction, setup_type, confidence

### Worker
- **New processor**: `grade-picks.ts` - computes forward returns
- **New schedule**: Runs nightly at 11:00 PM MT (after market data ingest)
- **New queue**: `GRADE_PICKS` (single-threaded to avoid DB contention)

### API
- **New endpoint**: `GET /v1/scorecard?rolling_days=60`
- Returns overall hit rates, avg returns, breakdowns by direction and confidence bucket

### Scoring
- **New module**: `packages/scoring/src/setup-weights.ts`
- Config-driven weights based on backtest (3,189 picks, Sep 21 - Nov 27 2026)
- `applySetupWeights()` function adjusts confidence scores
- Edit weights in setup-weights.ts without code changes

## Deployment Steps (Windows Mini)

### 1. Pull Changes
```bash
cd C:\path\to\market-research-desk
git pull origin cursor/scorecard-and-weighting-07ba
```

### 2. Install Dependencies
```bash
pnpm install
```

### 3. Run Database Migration
```bash
# Start Postgres if not running
pnpm infra:up

# Apply migration
pnpm db:migrate
```

Expected output:
```
✓ 0005_pick_grading.sql applied successfully
```

### 4. Verify Migration
```bash
# Connect to Postgres and verify table exists
docker exec -it mrd-postgres psql -U postgres -d market_research_desk -c "\d pick_gradings"
```

Should show table structure with columns: id, candidate_report_id, ticker, direction, setup_type, etc.

### 5. Restart Services

#### Stop existing services:
```bash
# Stop worker (Ctrl+C in terminal or Task Manager)
# Stop API (Ctrl+C in terminal or Task Manager)
```

#### Start services:
```bash
# Terminal 1: Worker
pnpm --filter @mrd/worker dev

# Terminal 2: API
pnpm --filter @mrd/api dev

# Terminal 3: Web (optional, if running)
pnpm --filter @mrd/web dev
```

### 6. Verify Worker Schedule
Check worker logs for:
```
[schedules] Registered nightly pick grading (cron: 0 23 * * * America/Denver = 11:00 PM MT)
```

### 7. Test API Endpoint
```bash
curl http://localhost:3001/v1/scorecard?rolling_days=30
```

Expected response (initially empty until picks are graded):
```json
{
  "overall": {
    "count": 0,
    "day1HitRate": null,
    "day1AvgReturn": null,
    "day5HitRate": null,
    "day5AvgReturn": null
  },
  "byDirection": [],
  "bySetupType": [],
  "byConfidenceBucket": []
}
```

### 8. Manually Trigger Grading Job (Optional)
To grade existing picks immediately without waiting for nightly schedule:

```bash
# Using curl to trigger via API (if job trigger endpoint exists)
# OR connect to Redis and enqueue manually
docker exec -it mrd-redis redis-cli

# In redis-cli:
> ZADD "bull:grade-picks:repeat:grade-picks-repeatable:delayed" <unix-timestamp-ms> <job-data-json>
```

Alternatively, wait for the nightly schedule (11:00 PM MT).

## Configuration

### Adjust Setup Weights
Edit `packages/scoring/src/setup-weights.ts`:

```typescript
export const DEFAULT_SETUP_WEIGHTS: SetupWeightConfig = {
  setupTypeWeights: {
    guidance_raise: 1.15,  // Boost by 15%
    analyst_initiation: 0.70,  // Penalty: reduce by 30%
    // Add more setup types as needed
  },
  directionWeights: {
    long: 1.00,  // Baseline
    downside_watch: 1.05,  // Slight boost for shorts
  },
  // ...
};
```

After editing, restart the worker:
```bash
# Ctrl+C to stop
pnpm --filter @mrd/worker dev
```

### Adjust Grading Schedule
Set environment variable `GRADE_PICKS_CRON`:

```bash
# In .env or environment
GRADE_PICKS_CRON="0 2 * * *"  # Run at 2:00 AM MT instead
```

Restart worker after changing.

## Monitoring

### Check Grading Job Status
1. View worker logs for `[grade-picks]` entries
2. Query database:
```sql
SELECT COUNT(*) FROM pick_gradings;
SELECT direction, COUNT(*), AVG(day1_return_pct) 
FROM pick_gradings 
WHERE day1_return_pct IS NOT NULL 
GROUP BY direction;
```

### Check API Response
```bash
curl http://localhost:3001/v1/scorecard?rolling_days=60
```

Should show populated stats once picks are graded.

## Troubleshooting

### No picks being graded
- Check worker logs for errors
- Verify market_bars table has data for tickers
- Check candidate_reports table has non-fixture picks

### Migration fails
- Ensure Postgres is running: `docker ps | grep mrd-postgres`
- Check for existing table: `\d pick_gradings` in psql
- If table exists, migration is idempotent and safe to re-run

### API returns empty stats
- Picks need to be graded first (wait for nightly job or trigger manually)
- Check `pick_gradings` table: `SELECT COUNT(*) FROM pick_gradings;`

### Worker won't start
- Check Redis is running: `docker ps | grep mrd-redis`
- Check for port conflicts on 6379 (Redis)
- Review worker error logs

## Rollback

If needed, rollback the migration:

```sql
-- Connect to Postgres
docker exec -it mrd-postgres psql -U postgres -d market_research_desk

-- Drop table
DROP TABLE IF EXISTS pick_gradings CASCADE;
```

Then:
```bash
git checkout main
pnpm install
# Restart services
```

## Future Enhancements

- **Live scorecard UI**: Add scorecard card to Today page (apps/web)
- **Dynamic weights**: Enable `useLiveScorecard: true` to derive weights from live data
- **More breakdowns**: Add by-setup-type stats to scorecard API
- **Export**: Download graded picks as CSV for analysis

## Testing

Run tests after deployment:
```bash
# Unit tests
pnpm test packages/scoring/src/setup-weights.test.ts
pnpm test apps/worker/src/processors/grade-picks.test.ts

# Integration test: verify grading job
# (Requires test database with fixture data)
pnpm test
```
