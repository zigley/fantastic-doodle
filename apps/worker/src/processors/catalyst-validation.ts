import { getNewsForTickerBetween } from "@mrd/db";
import {
  createSecEdgarClient,
  type SecCompanySubmissions,
  type SecEdgarProvider,
} from "@mrd/providers";
import {
  EARNINGS_ANCHOR_LOOKBACK_DAYS,
  applyScoreHaircut,
  headlineMentionsCompany,
  isEarningsLikeCatalyst,
  isEarningsReleaseHeadline,
  resolveStaleScoreHaircut,
  staleHaircutFraction,
  validateCatalystAge,
  type CatalystAgeResult,
  type CatalystAnchor,
} from "@mrd/scoring";
import type { CatalystValidation, SectorCandidate } from "@mrd/schemas";

/**
 * Worker-side catalyst date validation for sector scout candidates.
 *
 * Stamps `catalyst_validation` on the candidate after the scout packet passes
 * its schema. Anchors come from SEC 8-K Item 2.02 filings (free EDGAR API) and
 * the earliest earnings-release article already stored in news_events. Every
 * lookup fails open: a failed lookup leaves the age "unverified" instead of
 * blocking the pick.
 */

const DAY_MS = 86_400_000;
const SEC_LOOKUP_TIMEOUT_MS = 8_000;
const SUBMISSIONS_TTL_MS = 30 * 60_000;
const CIK_MAP_TTL_MS = 24 * 60 * 60_000;

export type StoredNewsRow = { headline: string; url: string; publishedAtUtc: Date };

export type CatalystValidationDeps = {
  loadNews: (
    ticker: string,
    sinceUtc: Date,
    untilUtc: Date,
  ) => Promise<StoredNewsRow[]>;
  loadFilingAnchors: (
    ticker: string,
    sinceUtc: Date,
    untilUtc: Date,
  ) => Promise<CatalystAnchor[]>;
};

/** 8-K filings that carry Item 2.02 (results of operations) inside the window. */
export function extractEarningsFilingAnchors(
  submissions: SecCompanySubmissions,
  sinceUtc: Date,
  untilUtc: Date,
): CatalystAnchor[] {
  const recent = submissions.filings.recent;
  const cikNumeric = String(Number.parseInt(submissions.cik, 10));
  const anchors: CatalystAnchor[] = [];
  for (let i = 0; i < recent.form.length; i++) {
    if (recent.form[i] !== "8-K") {
      continue;
    }
    const items = (recent.items[i] ?? "").split(",").map((item) => item.trim());
    if (!items.includes("2.02")) {
      continue;
    }
    const accepted = recent.acceptanceDateTime[i];
    const filingDate = recent.filingDate[i];
    const parsedAccepted = accepted ? Date.parse(accepted) : Number.NaN;
    // A filing date alone is a calendar day. Noon UTC keeps it on that ET day.
    const atMs = Number.isNaN(parsedAccepted)
      ? filingDate
        ? Date.parse(`${filingDate}T12:00:00.000Z`)
        : Number.NaN
      : parsedAccepted;
    if (Number.isNaN(atMs) || atMs < sinceUtc.getTime() || atMs > untilUtc.getTime()) {
      continue;
    }
    const accession = recent.accessionNumber[i];
    const doc = recent.primaryDocument[i];
    const url =
      accession && cikNumeric !== "NaN"
        ? `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accession.replaceAll("-", "")}/${doc ?? ""}`
        : null;
    anchors.push({ atUtc: new Date(atMs).toISOString(), url, kind: "sec_8k_earnings" });
  }
  return anchors;
}

export function toNewsAnchors(
  rows: ReadonlyArray<{ headline: string; url: string; publishedAtUtc: Date }>,
  companyName: string | null,
): CatalystAnchor[] {
  return rows
    .filter(
      (row) =>
        isEarningsReleaseHeadline(row.headline) &&
        headlineMentionsCompany(row.headline, companyName),
    )
    .map((row) => ({
      atUtc: row.publishedAtUtc.toISOString(),
      url: row.url,
      kind: "news_earnings_release" as const,
    }));
}

function sourceEvidenceFor(candidate: SectorCandidate, url: string | null) {
  if (url === null) {
    return null;
  }
  return candidate.source_evidence.find((item) => item.url === url) ?? null;
}

/** Pure: compute the validation for one candidate from preloaded anchors. */
export function computeCandidateCatalystAge(
  candidate: SectorCandidate,
  anchors: readonly CatalystAnchor[],
  now: Date,
): CatalystAgeResult {
  const sourceUrl = candidate.catalyst.source_urls[0] ?? null;
  const evidence = sourceEvidenceFor(candidate, sourceUrl);
  return validateCatalystAge({
    summary: candidate.catalyst.summary,
    setupType: candidate.setup_type,
    sourceUrl,
    sourceTitle: evidence?.title ?? null,
    articlePublishedAtUtc: evidence?.published_or_filed_utc ?? null,
    scoutEventTimeUtc: candidate.catalyst.event_time,
    asOfUtc: now.toISOString(),
    anchors,
  });
}

/**
 * Pure: write the validation onto the candidate. Stale catalysts are relabelled
 * (novelty becomes "stale", a risk flag is added) and never dropped. They are also
 * score-haircut: `scores.total` and `confidence` are multiplied by (1 - haircut) so
 * stale picks sort lower. The haircut applies to `stale` only (2 or more sessions).
 * `yesterdays_news`, `fresh` and `unverified` are untouched. `haircut` is the fraction
 * from CATALYST_STALE_SCORE_HAIRCUT (default 0.25, 0 disables).
 */
export function applyCatalystValidation(
  candidate: SectorCandidate,
  result: CatalystAgeResult,
  now: Date,
  haircut: number = resolveStaleScoreHaircut(process.env.CATALYST_STALE_SCORE_HAIRCUT),
): SectorCandidate {
  const fraction = staleHaircutFraction(result.freshness, haircut);
  const cut = fraction > 0;
  const haircutNote = cut
    ? ` Ranking scores reduced by ${Math.round(fraction * 100)} percent because the catalyst is stale.`
    : "";
  const validation: CatalystValidation = {
    event_at: result.eventAtUtc,
    event_source_url: result.eventSourceUrl,
    event_basis: result.eventBasis,
    age_sessions: result.ageSessions,
    freshness: result.freshness,
    article_published_at: result.articlePublishedAtUtc,
    scout_event_time: candidate.catalyst.event_time,
    scout_novelty: candidate.catalyst.novelty,
    checked_at: now.toISOString(),
    flags: result.flags,
    note: `${result.note}${haircutNote}`,
    ...(cut
      ? {
          score_haircut: {
            fraction,
            scores_total_before: candidate.scores.total,
            confidence_before: candidate.confidence,
          },
        }
      : {}),
  };
  const anchored =
    result.eventBasis === "sec_8k_earnings" ||
    result.eventBasis === "news_earnings_release";
  const relabel =
    result.freshness === "stale" &&
    (candidate.catalyst.novelty === "new" ||
      candidate.catalyst.novelty === "updated" ||
      candidate.catalyst.novelty === "unknown" ||
      candidate.catalyst.novelty === "unclear");
  const riskFlags =
    result.freshness === "stale" && !candidate.risk_flags.includes("stale_catalyst")
      ? [...candidate.risk_flags, "stale_catalyst"]
      : candidate.risk_flags;
  return {
    ...candidate,
    catalyst: {
      ...candidate.catalyst,
      event_time:
        anchored && result.eventAtUtc
          ? result.eventAtUtc
          : candidate.catalyst.event_time,
      novelty: relabel ? "stale" : candidate.catalyst.novelty,
    },
    scores: cut
      ? {
          ...candidate.scores,
          total: applyScoreHaircut(candidate.scores.total, fraction),
        }
      : candidate.scores,
    confidence: cut
      ? applyScoreHaircut(candidate.confidence, fraction)
      : candidate.confidence,
    risk_flags: riskFlags,
    catalyst_validation: validation,
  };
}

/** Load anchors (fail open) and validate. Only earnings-like catalysts query anchors. */
export async function validateScoutCandidateCatalyst(
  candidate: SectorCandidate,
  deps: CatalystValidationDeps,
  now: Date = new Date(),
  haircut?: number,
): Promise<SectorCandidate> {
  const anchors: CatalystAnchor[] = [];
  const lookupFlags: string[] = [];
  if (isEarningsLikeCatalyst(candidate.catalyst.summary)) {
    const until = now;
    const since = new Date(
      now.getTime() - (EARNINGS_ANCHOR_LOOKBACK_DAYS + 30) * DAY_MS,
    );
    const lookups: Array<[string, () => Promise<CatalystAnchor[]>]> = [
      [
        "news",
        async () =>
          toNewsAnchors(
            await deps.loadNews(candidate.ticker, since, until),
            candidate.company_name,
          ),
      ],
      ["sec", () => deps.loadFilingAnchors(candidate.ticker, since, until)],
    ];
    for (const [name, load] of lookups) {
      try {
        anchors.push(...(await load()));
      } catch (error) {
        lookupFlags.push(`${name}_anchor_lookup_failed`);
        console.warn(
          `[catalyst-validation] ${name} anchor lookup failed for ${candidate.ticker}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  const result = computeCandidateCatalystAge(candidate, anchors, now);
  return applyCatalystValidation(
    candidate,
    { ...result, flags: [...result.flags, ...lookupFlags] },
    now,
    haircut,
  );
}

type Cached<T> = { at: number; value: T };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms),
    ),
  ]);
}

/** Default dependencies: stored news plus (when configured) SEC EDGAR submissions. */
export function createDefaultCatalystValidationDeps(
  options: { sec?: SecEdgarProvider | null } = {},
): CatalystValidationDeps {
  let sec: SecEdgarProvider | null | undefined = options.sec;
  const resolveSec = (): SecEdgarProvider | null => {
    if (sec !== undefined) {
      return sec;
    }
    if (process.env.CATALYST_EDGAR_LOOKUP === "false") {
      sec = null;
      return sec;
    }
    const client = createSecEdgarClient();
    sec =
      client.isUserAgentConfigured() && !client.isUserAgentPlaceholder()
        ? client
        : null;
    return sec;
  };
  let cikMap: Cached<Record<string, string>> | null = null;
  const submissionsCache = new Map<string, Cached<SecCompanySubmissions>>();

  return {
    loadNews: (ticker, sinceUtc, untilUtc) =>
      getNewsForTickerBetween(ticker, sinceUtc, untilUtc),
    loadFilingAnchors: async (ticker, sinceUtc, untilUtc) => {
      const client = resolveSec();
      if (client === null) {
        return [];
      }
      const nowMs = Date.now();
      if (cikMap === null || nowMs - cikMap.at > CIK_MAP_TTL_MS) {
        cikMap = {
          at: nowMs,
          value: await withTimeout(client.getTickerToCikMap(), SEC_LOOKUP_TIMEOUT_MS),
        };
      }
      const cik = cikMap.value[ticker.toUpperCase()];
      if (!cik) {
        return [];
      }
      let cached = submissionsCache.get(cik);
      if (!cached || nowMs - cached.at > SUBMISSIONS_TTL_MS) {
        cached = {
          at: nowMs,
          value: await withTimeout(
            client.getCompanySubmissions(cik),
            SEC_LOOKUP_TIMEOUT_MS,
          ),
        };
        submissionsCache.set(cik, cached);
      }
      return extractEarningsFilingAnchors(cached.value, sinceUtc, untilUtc);
    },
  };
}
