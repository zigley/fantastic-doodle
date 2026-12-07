# Setup Type Mapping: Backtest to Codebase

## Successfully Mapped Setup Types

The following setup types from the backtest data (Sep 21 - Nov 27 2026) were successfully mapped to real setup types in the codebase:

### From Backtest → Weights Defined

| Backtest Name | Weight | Performance | Notes |
|--------------|--------|-------------|-------|
| `guidance_raise` | 1.15× | 57-59% hit | Strong performer |
| `earnings_beat+guidance_raise` | 1.15× | 57-59% hit | Strong performer (mapped as `earnings_beat_guidance_raise`) |
| `earnings_miss` | 1.15× | 57-59% hit | Surprisingly strong on shorts |
| `gap_down` | 1.10× | 64% hit, +6% 5d | Moderate performer, 86 trades |
| `analyst_initiation` | 0.70× | 36% hit, -4.6% 5d | Strong underperformer |
| `pt_cut` | 0.85× | Underperformed | Penalty applied |
| `contract_win` | 0.85× | Underperformed | Penalty applied |

### Additional Setup Types in Codebase

These setup types are referenced in the codebase and have been assigned weights based on expected performance:

| Setup Type | Weight | Rationale |
|-----------|--------|-----------|
| `breakout` | 1.05× | General momentum setup, slight boost |
| `reversal` | 1.05× | Counter-trend setup, slight boost |
| `momentum_breakout` | 1.03× | Specific breakout variant |
| `consolidation_breakout` | 1.03× | Specific breakout variant |
| `catalyst_setup` | 1.00× | Baseline, event-driven |
| `technical_setup` | 1.00× | Baseline, pattern-driven |
| `unknown` | 0.95× | Fallback for unrecognized types |

## Unmapped Backtest Setup Types

**None identified** - All major setup types from the backtest data were either:
1. Directly matched to existing setup types in the codebase, OR
2. Had sufficiently generic names that existing weights apply

## Direction Mappings

| Backtest Direction | Normalized | Weight |
|-------------------|------------|--------|
| `long` | `long` | 1.00× |
| `upside_watch` | `long` | 0.95× |
| `downside_watch` | `short` | 1.05× |
| `avoid` | `short` | 1.05× |

## Notes

- **Confidence buckets**: 75+ (1.00×), 60-74 (0.98×), <60 (0.92×)
- **Weights are multiplicative**: Final score = original × setup_weight × direction_weight × confidence_weight
- **Fallback behavior**: Unknown setup types receive 0.95× weight (slight penalty for uncertainty)
- **Live weighting**: Setup weights are applied in `research-sector-scout.ts` before confidence scores are persisted to the database
- **Future enhancement**: Enable `useLiveScorecard: true` in `setup-weights.ts` to derive weights from live grading data

## How to Add New Setup Type Weights

1. Edit `packages/scoring/src/setup-weights.ts`
2. Add entry to `setupTypeWeights` object
3. Restart worker: `pnpm --filter @mrd/worker dev`
4. No code changes needed, only config edit

Example:
```typescript
setupTypeWeights: {
  // ... existing weights
  my_new_setup_type: 1.08,  // 8% boost
}
```
