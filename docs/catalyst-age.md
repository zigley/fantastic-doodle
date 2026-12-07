# Catalyst age validation and stale score haircut

Why: the sector scout copied a news article's publish time into `catalyst.event_time`, so a recap of an old event (for example agilon health's Nov 4, 2026 Q3 report, cited through a Dec 2 recap newsletter on the Dec 3 book) looked new.

## What the worker does (apps/worker/src/processors/catalyst-validation.ts)

After the scout packet validates, the worker dates the catalyst and writes `output_json.catalyst_validation`:

- Earnings-like catalysts are dated from the real report: SEC EDGAR 8-K Item 2.02 (free API, `SecEdgarClient`) or a stored earnings-release headline within 45 days. The anchor headline must name the company.
- Other catalysts are dated from the cited article. Recaps with no anchor are `unverified`.
- Age is counted in NYSE sessions between the event session and the pick session.

| Label | Sessions | Relabel | Score haircut |
|---|---|---|---|
| fresh | 0 | no | no |
| yesterdays_news | 1 | no | no |
| stale | 2 or more | yes (`novelty` becomes `stale`, risk flag `stale_catalyst`) | yes |
| unverified | no usable date | no (flag only) | no (fails safe) |

## Stale picks are both relabeled and score-haircut

Stale picks are never dropped. They keep their place on the book, are relabeled, and their ranking scores are multiplied by (1 - haircut):

- `scores.total` (the Today page rank score and `candidate_reports.evidence_score`)
- `confidence` and `candidate_reports.confidence_score` (the digest rank)

This DOES change pick ranking going forward. That is intended. Old rows are not rewritten. The cut is recorded in `catalyst_validation.score_haircut` with the before values so it can be audited or undone.

Tuning (env var on the worker): `CATALYST_STALE_SCORE_HAIRCUT`

- Default `0.25` (minus 25 percent). Example: 70 becomes 53 (rounded).
- `0` turns the haircut off. The relabel and age chip stay.
- Bounded to 0 through 0.5. Bad or empty values fall back to the default.
- Revert: set the var to `0` and restart the worker. New picks stop being cut.

Related switch: `CATALYST_EDGAR_LOOKUP=false` skips the EDGAR calls. All lookups fail open.

## Known limits

- The Today page applies a setup-edge sort (`apps/web/src/lib/setup-rank.ts`) after the score sort. The haircut moves a stale pick down among picks of the same setup edge. A stale pick in a high-edge setup can still sit above a fresh pick in a low-edge setup.
- `pick_gradings.confidence_score` copies the stored confidence, so stale picks now land in lower confidence buckets in accuracy stats from this change onward.
- Earnings detection is a headline heuristic. A genuinely new guidance change within 45 days of a report can be marked stale.
