/**
 * Small-gap forward test (read-only). Pure functions, no I/O.
 *
 * Question: do picks whose entry gap is small (abs(open - prior close) / prior close under 1%) hit less often
 * than the rest? In the 2026-12-07 read-only cuts of the stored picks, small-gap picks hit about 49.3% and the
 * rest about 52.8% (Alpaca-graded). That rule was found by mining the same history, so those picks are
 * IN-SAMPLE. Only picks entered on or after SMALL_GAP_FORWARD_START_ET count as forward.
 *
 * This never changes scoring, ranking, confidence, or which picks are published. It only reports.
 */

import {
  dedupePicks,
  summarizeHorizon,
  wilsonInterval,
  type AccuracyPickRow,
  type HorizonSummary,
} from "./accuracy.js";

/** A pick is "small gap" when its absolute entry gap is strictly under this many percent. */
export const SMALL_GAP_THRESHOLD_PCT = 1;

/** Gaps this large (either way) are almost always an unadjusted split or a bad bar, so they are excluded and counted. */
export const SUSPECT_GAP_PCT = 40;

/** First entry session (ET) that counts as forward. Earlier picks were used to find the rule. */
export const SMALL_GAP_FORWARD_START_ET = "2026-12-07";
/** Earliest entry date for the 4-week check (Jan 1 is a market holiday) and the end of the 6-week window. */
export const SMALL_GAP_REVIEW_FROM_ET = "2026-12-31";
export const SMALL_GAP_WINDOW_END_ET = "2027-01-15";

/** Forward evidence needed before the comparison is even worth reading: sessions and unique picks per bucket. */
export const SMALL_GAP_MIN_FORWARD_DAYS = 20;
export const SMALL_GAP_MIN_BUCKET_PICKS = 300;

/** (entry open - prior close) / prior close, in percent. Null for missing or non-positive inputs. */
export function entryGapPct(priorClose: number | null | undefined, entryOpen: number | null | undefined): number | null {
  if (priorClose === null || priorClose === undefined || entryOpen === null || entryOpen === undefined) {
    return null;
  }
  if (!Number.isFinite(priorClose) || !Number.isFinite(entryOpen) || priorClose <= 0 || entryOpen <= 0) {
    return null;
  }
  return ((entryOpen - priorClose) / priorClose) * 100;
}

export function isSmallGap(gapPct: number): boolean {
  return Math.abs(gapPct) < SMALL_GAP_THRESHOLD_PCT;
}

export type SmallGapPickRow = AccuracyPickRow & {
  /** Logged entry gap in percent; null when it could not be computed from stored bars. */
  entryGapPct: number | null;
};

export type BucketSummary = {
  label: string;
  uniquePicks: number;
  day1: HorizonSummary;
  day5: HorizonSummary;
};

/** Rest minus small, in percentage points of hit rate, with a Newcombe (Wilson-based) 95% interval. */
export type RateDifference = {
  restMinusSmallPts: number | null;
  ciLowPts: number | null;
  ciHighPts: number | null;
  /** True when the interval is entirely on one side of zero. */
  excludesZero: boolean;
};

export type SmallGapWindow = {
  label: string;
  /** Plain-words reading guide for this window. */
  note: string;
  /** Distinct entry sessions with a usable gap. */
  entryDays: number;
  /** Unique picks graded at day 1 in this window, before gap filtering. */
  uniquePicks: number;
  /** Unique picks with no logged gap yet (prior bar not stored). Left out of both buckets. */
  missingGap: number;
  /** Unique picks excluded because the gap was beyond SUSPECT_GAP_PCT. */
  suspectGap: number;
  small: BucketSummary;
  rest: BucketSummary;
  day1Difference: RateDifference;
  day5Difference: RateDifference;
};

export type SmallGapReport = {
  thresholdPct: number;
  forwardStartEt: string;
  reviewFromEt: string;
  windowEndEt: string;
  forward: SmallGapWindow;
  inSample: SmallGapWindow;
  /** Always UNVERIFIED until the forward window is big enough AND a second, independent check is done. */
  verdict: "UNVERIFIED";
  verdictReason: string;
};

function bucket(label: string, rows: readonly SmallGapPickRow[]): BucketSummary {
  return {
    label,
    uniquePicks: rows.length,
    day1: summarizeHorizon(
      rows.map((r) => r.day1ReturnPct),
      rows.map((r) => r.day1ExcessPct),
    ),
    day5: summarizeHorizon(
      rows.map((r) => r.day5ReturnPct),
      rows.map((r) => r.day5ExcessPct),
    ),
  };
}

/** Newcombe hybrid score interval for p1 - p2 (rest minus small), from Wilson intervals. Assumes independent picks. */
export function rateDifference(restWins: number, restN: number, smallWins: number, smallN: number): RateDifference {
  const restCi = wilsonInterval(restWins, restN);
  const smallCi = wilsonInterval(smallWins, smallN);
  if (restCi === null || smallCi === null) {
    return { restMinusSmallPts: null, ciLowPts: null, ciHighPts: null, excludesZero: false };
  }
  const p1 = (100 * restWins) / restN;
  const p2 = (100 * smallWins) / smallN;
  const diff = p1 - p2;
  const low = diff - Math.sqrt((p1 - restCi[0]) ** 2 + (smallCi[1] - p2) ** 2);
  const high = diff + Math.sqrt((restCi[1] - p1) ** 2 + (p2 - smallCi[0]) ** 2);
  const r = (v: number): number => Math.round(v * 10) / 10;
  return { restMinusSmallPts: r(diff), ciLowPts: r(low), ciHighPts: r(high), excludesZero: low > 0 || high < 0 };
}

function buildWindow(label: string, note: string, unique: readonly SmallGapPickRow[]): SmallGapWindow {
  const usable: SmallGapPickRow[] = [];
  let missingGap = 0;
  let suspectGap = 0;
  for (const row of unique) {
    if (row.entryGapPct === null || !Number.isFinite(row.entryGapPct)) {
      missingGap += 1;
    } else if (Math.abs(row.entryGapPct) >= SUSPECT_GAP_PCT) {
      suspectGap += 1;
    } else {
      usable.push(row);
    }
  }
  const small = usable.filter((r) => r.entryGapPct !== null && isSmallGap(r.entryGapPct));
  const rest = usable.filter((r) => r.entryGapPct !== null && !isSmallGap(r.entryGapPct));
  const smallB = bucket(`Small gap (under ${SMALL_GAP_THRESHOLD_PCT}%)`, small);
  const restB = bucket(`Rest (${SMALL_GAP_THRESHOLD_PCT}% or more, under ${SUSPECT_GAP_PCT}%)`, rest);
  return {
    label,
    note,
    entryDays: new Set(usable.map((r) => r.entryDateEt)).size,
    uniquePicks: unique.length,
    missingGap,
    suspectGap,
    small: smallB,
    rest: restB,
    day1Difference: rateDifference(restB.day1.hit.wins, restB.day1.hit.n, smallB.day1.hit.wins, smallB.day1.hit.n),
    day5Difference: rateDifference(restB.day5.hit.wins, restB.day5.hit.n, smallB.day5.hit.wins, smallB.day5.hit.n),
  };
}

export function buildSmallGapReport(
  rows: readonly SmallGapPickRow[],
  options: { forwardStartEt?: string } = {},
): SmallGapReport {
  const forwardStartEt = options.forwardStartEt ?? SMALL_GAP_FORWARD_START_ET;
  const unique = dedupePicks(rows.filter((row) => row.day1ReturnPct !== null));
  const forwardRows = unique.filter((r) => r.entryDateEt !== null && r.entryDateEt >= forwardStartEt);
  const inSampleRows = unique.filter((r) => r.entryDateEt !== null && r.entryDateEt < forwardStartEt);
  const forward = buildWindow(
    `Forward (entered ${forwardStartEt} or later)`,
    "Out-of-sample: these picks came after the rule was written down. This is the only window that can confirm it.",
    forwardRows,
  );
  const inSample = buildWindow(
    `In-sample (entered before ${forwardStartEt})`,
    "The rule was found by mining these picks, so the gap here is expected to look bigger than it really is. Do not treat it as evidence.",
    inSampleRows,
  );

  const enoughDays = forward.entryDays >= SMALL_GAP_MIN_FORWARD_DAYS;
  const enoughPicks =
    forward.small.uniquePicks >= SMALL_GAP_MIN_BUCKET_PICKS && forward.rest.uniquePicks >= SMALL_GAP_MIN_BUCKET_PICKS;
  const verdictReason =
    enoughDays && enoughPicks
      ? `Forward sample is large enough to read (${forward.entryDays} sessions), but it is still UNVERIFIED until a second, independent recompute (for example the Databento RTH rescore) agrees.`
      : `Forward window has ${forward.entryDays} of ${SMALL_GAP_MIN_FORWARD_DAYS} sessions and ${forward.small.uniquePicks} small-gap / ${forward.rest.uniquePicks} rest unique picks (needs ${SMALL_GAP_MIN_BUCKET_PICKS} each). Too early to read. Wilson ranges treat picks as independent, but picks cluster by day, so real uncertainty is wider.`;

  return {
    thresholdPct: SMALL_GAP_THRESHOLD_PCT,
    forwardStartEt,
    reviewFromEt: SMALL_GAP_REVIEW_FROM_ET,
    windowEndEt: SMALL_GAP_WINDOW_END_ET,
    forward,
    inSample,
    verdict: "UNVERIFIED",
    verdictReason,
  };
}
