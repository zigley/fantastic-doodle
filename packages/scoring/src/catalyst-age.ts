import { formatNyDate, lastTradingDateET, previousTradingDateET } from "@mrd/shared";

/**
 * Catalyst age validation.
 *
 * The sector scout copies the news article's `created_at` into
 * `catalyst.event_time`, so a recap or analyst note about an old event looks
 * new. This module is pure (no I/O): it finds the real event date when an
 * independent anchor exists (SEC 8-K Item 2.02, or the earliest earnings
 * release article for the same ticker) and labels how old the catalyst is in
 * NYSE sessions. Callers load the anchors; tests use fixtures only.
 *
 * Anchor choice is in `pickEarningsAnchor`.
 *
 * Freshness labels (sessions between the event session and the pick session):
 * - fresh: same session as the pick (0)
 * - yesterdays_news: previous session (1)
 * - stale: 2 or more sessions old
 * - unverified: no usable event date, or only a recap source with no anchor
 */

export type CatalystFreshness = "fresh" | "yesterdays_news" | "stale" | "unverified";

export type CatalystEventBasis =
  | "sec_8k_earnings"
  | "news_earnings_release"
  | "primary_release_article"
  | "source_article"
  | "unknown";

export type CatalystAnchor = {
  atUtc: string;
  url: string | null;
  kind: "sec_8k_earnings" | "news_earnings_release";
};

export type CatalystAgeInput = {
  summary: string;
  setupType: string | null;
  /** First source URL the scout cited, if any. */
  sourceUrl: string | null;
  /** Title of the cited article when known (used for recap detection). */
  sourceTitle: string | null;
  /** When the cited article was published or created. This is NOT the event date. */
  articlePublishedAtUtc: string | null;
  /** Scout-provided event_time (normally a copy of the article timestamp). */
  scoutEventTimeUtc: string | null;
  /** Pick time. Session ages are measured against this. */
  asOfUtc: string;
  anchors: readonly CatalystAnchor[];
};

export type CatalystAgeResult = {
  eventAtUtc: string | null;
  eventSourceUrl: string | null;
  eventBasis: CatalystEventBasis;
  ageSessions: number | null;
  freshness: CatalystFreshness;
  articlePublishedAtUtc: string | null;
  flags: string[];
  note: string;
};

/** Earnings anchors older than this window cannot be the event behind a new article. */
export const EARNINGS_ANCHOR_LOOKBACK_DAYS = 45;
const MAX_SESSION_WALK = 400;
const DAY_MS = 86_400_000;

/**
 * The catalyst is the earnings report itself. Analyst actions, dividends, deals and
 * clinical or regulatory news are other event types: they get dated from their own
 * article, never remapped to an earnings anchor.
 */
const EARNINGS_REPORT_RE =
  /\b(earnings|eps\b.{0,20}(beats?|misses?|estimates?|guidance|\$)|q[1-4] (adj\.? )?(eps|earnings|results|sales|revenue)|(first|second|third|fourth)[- ]quarter|quarterly (results|earnings)|fiscal (q[1-4]|20\d\d)|(reports?|reported|posts?|posted|announces?)\b.{0,40}\b(results|earnings)|results (showed|beat|missed)|(beat|beats|missed|misses)\b.{0,30}\b(estimates?|expectations|consensus)|(raises?|raised|cuts?|lowers?|withdr[a-z]+|issues?|introduces?)\b.{0,30}\b(guidance|outlook))/i;
const NOT_EARNINGS_EVENT_RE =
  /\b(price targets?|pt\b|upgrades?|downgrades?|maintains?|initiates?|reiterates?|ratings?|overweight|underweight|outperform|underperform|dividend|repurchase|buyback|acquir\w*|acquisition|merger|phase (i{1,3}|[123])|topline|offering|at-the-market|convertible notes|shelf|fda|nda\b|clinical|trial|monthly)\b/i;
const EARNINGS_HEADLINE_RES: readonly RegExp[] = [
  /\b(reports?|announces?|posts?|reported)\b.*\b(first|second|third|fourth|q[1-4]|quarter|full[- ]year|fiscal)\b.*\b(results|earnings)\b/i,
  /\beps\b.*\b(beats?|misses?|estimates?|vs\.?)\b/i,
  /\bearnings (beat|miss)\b/i,
];

/** Previews and schedules mention results but are not the release itself. */
const EARNINGS_PREVIEW_RE =
  /\b(ahead of|preview|to report|will report|schedules?|to announce|set to|upcoming|what to expect|expected to|estimates? for|transcripts?|earnings call|conference call|webcast|preliminary|potential impact|price targets?|upgrades?|downgrades?|joins|and other|release date|earnings date|investor conference|announces? date|date for|to host)\b/i;

const RECAP_RE =
  /\b(recap|round-?up|week in review|weekly|monthly|newsletter|digest|wrap-?up)\b/i;

const PRIMARY_HOST_RE =
  /(^|\.)(sec\.gov|businesswire\.com|prnewswire\.com|globenewswire\.com|accesswire\.com|newsfilecorp\.com)$/i;

export function isEarningsLikeCatalyst(summary: string): boolean {
  return !NOT_EARNINGS_EVENT_RE.test(summary) && EARNINGS_REPORT_RE.test(summary);
}

/**
 * News tags are noisy (an Air Liquide release can arrive tagged AI). An anchor headline
 * must name the company, by its first word, before it can date the company's catalyst.
 * Without a company name nothing can be confirmed, so the anchor is refused.
 */
export function headlineMentionsCompany(
  headline: string,
  companyName: string | null,
): boolean {
  const first =
    companyName
      ?.trim()
      .split(/[\s,.]+/)[0]
      ?.toLowerCase() ?? "";
  return first.length >= 3 && headline.toLowerCase().includes(first);
}
export function isEarningsReleaseHeadline(headline: string): boolean {
  if (EARNINGS_PREVIEW_RE.test(headline)) {
    return false;
  }
  return EARNINGS_HEADLINE_RES.some((re) => re.test(headline));
}

export function isRecapSource(url: string | null, title: string | null): boolean {
  return RECAP_RE.test(`${url ?? ""} ${title ?? ""}`);
}

export function isPrimarySourceUrl(url: string | null): boolean {
  if (!url) {
    return false;
  }
  try {
    return PRIMARY_HOST_RE.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function toMs(iso: string | null): number | null {
  if (iso === null) {
    return null;
  }
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** Trading session an event belongs to: its ET date, or the last session before it. */
export function eventSessionET(eventUtc: Date): string {
  return lastTradingDateET(eventUtc);
}

/** Session a pick generated at `asOf` is for: its ET date, or the last session before it. */
export function pickSessionET(asOf: Date): string {
  return lastTradingDateET(asOf);
}

/**
 * Number of NYSE sessions between the event session and the pick session.
 * 0 = same session, 1 = previous session. Returns 0 for events after the pick.
 */
export function sessionsBetween(eventUtc: Date, asOf: Date): number {
  const eventSession = eventSessionET(eventUtc);
  let session = pickSessionET(asOf);
  let count = 0;
  while (session > eventSession && count < MAX_SESSION_WALK) {
    session = previousTradingDateET(session);
    count += 1;
  }
  return count;
}

export function freshnessForSessions(sessions: number): CatalystFreshness {
  if (sessions <= 0) {
    return "fresh";
  }
  return sessions === 1 ? "yesterdays_news" : "stale";
}

/**
 * The earnings event behind an article, from independent anchors.
 *
 * Anchors outside the 45 day window, after the article, or equal to the cited
 * article itself are ignored. Quarterly reports are at least ~80 days apart (the window is 45 days to keep fresh-report false positives low), so
 * one window holds at most one real earnings event; recaps and analyst notes
 * about it can trail by weeks. When an SEC 8-K Item 2.02 filing is in the window
 * the latest one at or before the article wins. Otherwise the earliest earnings
 * release article wins.
 */
export function pickEarningsAnchor(
  anchors: readonly CatalystAnchor[],
  articleMs: number,
  excludeUrls: readonly string[] = [],
): CatalystAnchor | null {
  const lowerMs = articleMs - EARNINGS_ANCHOR_LOOKBACK_DAYS * DAY_MS;
  const usable = anchors
    .map((anchor) => ({ anchor, ms: toMs(anchor.atUtc) }))
    .filter(
      (row): row is { anchor: CatalystAnchor; ms: number } =>
        row.ms !== null &&
        row.ms <= articleMs &&
        row.ms >= lowerMs &&
        !(row.anchor.url !== null && excludeUrls.includes(row.anchor.url)),
    )
    .sort((a, b) => a.ms - b.ms);
  const filings = usable.filter((row) => row.anchor.kind === "sec_8k_earnings");
  if (filings.length > 0) {
    return filings[filings.length - 1]!.anchor;
  }
  return usable[0]?.anchor ?? null;
}
function formatEtDay(ms: number): string {
  return formatNyDate(new Date(ms));
}

export function validateCatalystAge(input: CatalystAgeInput): CatalystAgeResult {
  const asOfMs = toMs(input.asOfUtc);
  if (asOfMs === null) {
    throw new Error(`validateCatalystAge: invalid asOfUtc ${input.asOfUtc}`);
  }
  const asOf = new Date(asOfMs);
  const articleMs = toMs(input.articlePublishedAtUtc) ?? toMs(input.scoutEventTimeUtc);
  const articleIso = articleMs === null ? null : new Date(articleMs).toISOString();
  const flags: string[] = [];
  const recap = isRecapSource(input.sourceUrl, input.sourceTitle);
  if (recap) {
    flags.push("recap_source");
  }

  const earningsLike = isEarningsLikeCatalyst(input.summary);
  // An official release or filing is first-hand: its own date is the event date.
  if (earningsLike && articleMs !== null && !isPrimarySourceUrl(input.sourceUrl)) {
    const anchor = pickEarningsAnchor(
      input.anchors,
      articleMs,
      input.sourceUrl ? [input.sourceUrl] : [],
    );
    if (anchor !== null) {
      const anchorMs = toMs(anchor.atUtc)!;
      // Same ET calendar day as the article means the article is the first coverage, so
      // the anchor only refines the time. An earlier day means the article re-reports it.
      const olderThanArticle = formatEtDay(anchorMs) < formatEtDay(articleMs);
      if (olderThanArticle) {
        flags.push("article_reports_older_event");
      }
      const sessions = sessionsBetween(new Date(anchorMs), asOf);
      return {
        eventAtUtc: new Date(anchorMs).toISOString(),
        eventSourceUrl: anchor.url,
        eventBasis:
          anchor.kind === "sec_8k_earnings"
            ? "sec_8k_earnings"
            : "news_earnings_release",
        ageSessions: sessions,
        freshness: freshnessForSessions(sessions),
        articlePublishedAtUtc: articleIso,
        flags,
        note: olderThanArticle
          ? `Earnings event dated ${formatEtDay(anchorMs)} ET (${anchor.kind === "sec_8k_earnings" ? "SEC 8-K Item 2.02" : "earnings release article"}); the cited article is from ${formatEtDay(articleMs)} ET.`
          : `Earnings event dated ${formatEtDay(anchorMs)} ET (${anchor.kind === "sec_8k_earnings" ? "SEC 8-K Item 2.02" : "earnings release article"}).`,
      };
    }
  }

  if (articleMs === null) {
    flags.push("no_event_date");
    return {
      eventAtUtc: null,
      eventSourceUrl: input.sourceUrl,
      eventBasis: "unknown",
      ageSessions: null,
      freshness: "unverified",
      articlePublishedAtUtc: null,
      flags,
      note: "No event date or article timestamp is available, so the catalyst age is unverified.",
    };
  }

  const primary = isPrimarySourceUrl(input.sourceUrl);
  const sessions = sessionsBetween(new Date(articleMs), asOf);
  if (recap && !primary) {
    // A recap article says nothing reliable about when its subject happened.
    flags.push("event_date_unverified");
    return {
      eventAtUtc: articleIso,
      eventSourceUrl: input.sourceUrl,
      eventBasis: "source_article",
      ageSessions: sessions,
      freshness: "unverified",
      articlePublishedAtUtc: articleIso,
      flags,
      note: "The cited source is a recap or newsletter and no earnings anchor was found, so the real event date is unverified.",
    };
  }
  if (!primary) {
    flags.push("article_date_only");
  }
  return {
    eventAtUtc: articleIso,
    eventSourceUrl: input.sourceUrl,
    eventBasis: primary ? "primary_release_article" : "source_article",
    ageSessions: sessions,
    freshness: freshnessForSessions(sessions),
    articlePublishedAtUtc: articleIso,
    flags,
    note: primary
      ? "Dated from an official release or filing."
      : "Dated from the article timestamp only. The event itself may be older.",
  };
}

/** Short dashboard label such as "stale, 20 sessions" or "yesterday's news". */
export function formatCatalystAgeLabel(
  freshness: CatalystFreshness | null | undefined,
  ageSessions: number | null | undefined,
): string | null {
  switch (freshness) {
    case "fresh":
      return "today";
    case "yesterdays_news":
      return "yesterday's news";
    case "stale":
      return typeof ageSessions === "number"
        ? `stale, ${ageSessions} sessions old`
        : "stale";
    case "unverified":
      return "age unverified";
    default:
      return null;
  }
}

export type StoredCatalystAge = {
  eventAtUtc: string | null;
  eventSourceUrl: string | null;
  eventBasis: CatalystEventBasis;
  ageSessions: number | null;
  freshness: CatalystFreshness;
  label: string | null;
};

const FRESHNESS_VALUES: readonly string[] = [
  "fresh",
  "yesterdays_news",
  "stale",
  "unverified",
];
const BASIS_VALUES: readonly string[] = [
  "sec_8k_earnings",
  "news_earnings_release",
  "primary_release_article",
  "source_article",
  "unknown",
];

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Catalyst age for a stored candidate packet, for API and dashboard reads.
 * Uses the worker's stored `catalyst_validation` when present. Older rows have none,
 * so they are dated from the scout's own event_time (the article timestamp) against
 * `referenceUtc`, which is flagged as article-date-only. Returns null without a catalyst.
 */
export function readCatalystAge(
  output: unknown,
  referenceUtc: string,
): StoredCatalystAge | null {
  const packet = recordOf(output);
  const catalyst = recordOf(packet?.catalyst);
  if (packet === null || catalyst === null) {
    return null;
  }
  const stored = recordOf(packet.catalyst_validation);
  if (
    stored !== null &&
    typeof stored.freshness === "string" &&
    FRESHNESS_VALUES.includes(stored.freshness)
  ) {
    const freshness = stored.freshness as CatalystFreshness;
    const ageSessions =
      typeof stored.age_sessions === "number" && Number.isInteger(stored.age_sessions)
        ? stored.age_sessions
        : null;
    const basis =
      typeof stored.event_basis === "string" &&
      BASIS_VALUES.includes(stored.event_basis)
        ? (stored.event_basis as CatalystEventBasis)
        : "unknown";
    return {
      eventAtUtc: stringOrNull(stored.event_at),
      eventSourceUrl: stringOrNull(stored.event_source_url),
      eventBasis: basis,
      ageSessions,
      freshness,
      label: formatCatalystAgeLabel(freshness, ageSessions),
    };
  }
  const summary = stringOrNull(catalyst.summary);
  if (summary === null || Number.isNaN(Date.parse(referenceUtc))) {
    return null;
  }
  const urls = Array.isArray(catalyst.source_urls) ? catalyst.source_urls : [];
  const sourceUrl = stringOrNull(urls[0]);
  const evidence = Array.isArray(packet.source_evidence)
    ? (packet.source_evidence
        .map(recordOf)
        .find((item) => item !== null && stringOrNull(item.url) === sourceUrl) ?? null)
    : null;
  const result = validateCatalystAge({
    summary,
    setupType: stringOrNull(packet.setup_type),
    sourceUrl,
    sourceTitle: stringOrNull(evidence?.title),
    articlePublishedAtUtc: stringOrNull(evidence?.published_or_filed_utc),
    scoutEventTimeUtc: stringOrNull(catalyst.event_time),
    asOfUtc: referenceUtc,
    anchors: [],
  });
  return {
    eventAtUtc: result.eventAtUtc,
    eventSourceUrl: result.eventSourceUrl,
    eventBasis: result.eventBasis,
    ageSessions: result.ageSessions,
    freshness: result.freshness,
    label: formatCatalystAgeLabel(result.freshness, result.ageSessions),
  };
}

/**
 * Stale catalyst score haircut.
 *
 * A pick whose catalyst is stale (2 or more sessions old) keeps its place on the book
 * but its ranking scores are multiplied by (1 - haircut). Only `stale` is cut:
 * `yesterdays_news` (1 session) and `fresh` are unchanged, and `unverified` (no usable
 * date) is never cut so a missing date fails safe.
 *
 * The haircut is a fraction (0.25 means minus 25 percent). Env var:
 * CATALYST_STALE_SCORE_HAIRCUT. 0 turns the haircut off. Values are bounded to
 * [0, MAX_STALE_SCORE_HAIRCUT]. An unset or unreadable value uses the default.
 */
export const DEFAULT_STALE_SCORE_HAIRCUT = 0.25;
export const MAX_STALE_SCORE_HAIRCUT = 0.5;

export function resolveStaleScoreHaircut(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return DEFAULT_STALE_SCORE_HAIRCUT;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return DEFAULT_STALE_SCORE_HAIRCUT;
  }
  return Math.min(MAX_STALE_SCORE_HAIRCUT, Math.max(0, value));
}

/** Fraction to cut for this freshness label. Zero for everything except stale. */
export function staleHaircutFraction(
  freshness: CatalystFreshness,
  haircut: number,
): number {
  if (freshness !== "stale") {
    return 0;
  }
  return Math.min(MAX_STALE_SCORE_HAIRCUT, Math.max(0, haircut));
}

/** Apply a haircut fraction to a 0-100 score. Null stays null. Integer result. */
export function applyScoreHaircut(
  score: number | null,
  fraction: number,
): number | null {
  if (score === null || !Number.isFinite(score)) {
    return null;
  }
  if (fraction <= 0) {
    return score;
  }
  return Math.round(Math.max(0, Math.min(100, score * (1 - fraction))));
}
