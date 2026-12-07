import { addCalendarDaysET, lastTradingDateET } from "@mrd/shared";

/**
 * Dashboard-only repeat-catalyst detection.
 * Compares a new sector-scout sighting with earlier sightings of the same
 * watchlist symbol and with fingerprints already recorded. It does not
 * price anything and it does not send notifications.
 *
 * Sector scouts validate the live model payload with `sectorCandidateSchema`
 * before insert. This parser re-checks the stored fields the comparison uses
 * and drops a row that does not have a setup and a catalyst object.
 */

export const REPEAT_CATALYST_LOOKBACK_CALENDAR_DAYS = 90;

const FRESH_NOVELTY = new Set(["new", "updated"]);

export type RepeatCatalystReason = "new_setup" | "earnings_or_news" | "reappeared_in_picks";

export type CatalystSighting = {
  symbol: string;
  researchRunId: string;
  candidateReportId: string;
  /** Candidate market timestamp. Session dates use this. */
  asOfUtc: string;
  /** When the report row was stored. Recency uses this, not the model as-of. */
  recordedAtUtc: string;
  setupType: string;
  catalystSummary: string;
  eventTimeUtc: string | null;
  novelty: string;
  sourceUrls: string[];
  direction: string | null;
};

export type SectorScoutReportRow = {
  id: string;
  researchRunId: string;
  ticker: string;
  createdAtUtc: Date;
  outputJson: Record<string, unknown>;
};

export type PriorCatalystAlert = {
  symbol: string;
  fingerprint: string;
};

export type RepeatCatalystHit = {
  symbol: string;
  researchRunId: string;
  candidateReportId: string;
  reason: RepeatCatalystReason;
  fingerprint: string;
  sessionDateEt: string;
  priorSessionDateEt: string;
  setupType: string;
  catalystSummary: string;
  severity: "info" | "warning";
  message: string;
};

export function repeatCatalystLookbackStart(
  asOf: Date = new Date(),
  lookbackCalendarDays: number = REPEAT_CATALYST_LOOKBACK_CALENDAR_DAYS,
): Date {
  if (!Number.isInteger(lookbackCalendarDays) || lookbackCalendarDays < 1) {
    throw new Error(
      `repeatCatalystLookbackStart: lookbackCalendarDays must be a positive integer, received ${lookbackCalendarDays}`,
    );
  }
  const session = lastTradingDateET(asOf);
  const start = addCalendarDaysET(session, -lookbackCalendarDays);
  return new Date(`${start}T00:00:00.000Z`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Stored sector-scout rows without a setup and catalyst object are skipped. */
export function parseSectorScoutSighting(row: SectorScoutReportRow): CatalystSighting | null {
  if (!isRecord(row.outputJson)) {
    return null;
  }
  const setupType = row.outputJson.setup_type;
  const catalyst = row.outputJson.catalyst;
  if (typeof setupType !== "string" || setupType.trim().length === 0 || !isRecord(catalyst)) {
    return null;
  }
  const summary = typeof catalyst.summary === "string" ? catalyst.summary.trim() : "";
  const novelty = typeof catalyst.novelty === "string" ? catalyst.novelty : "unknown";
  const direction =
    typeof row.outputJson.direction === "string" ? row.outputJson.direction : null;
  const sourceUrls = Array.isArray(catalyst.source_urls)
    ? catalyst.source_urls.filter(
        (url): url is string => typeof url === "string" && url.trim().length > 0,
      )
    : [];
  const eventRaw = catalyst.event_time;
  const asOfRaw = row.outputJson.as_of_utc;
  const recordedAtUtc = row.createdAtUtc.toISOString();
  return {
    symbol: row.ticker.trim().toUpperCase(),
    researchRunId: row.researchRunId,
    candidateReportId: row.id,
    asOfUtc: validIso(typeof asOfRaw === "string" ? asOfRaw : null) ?? recordedAtUtc,
    recordedAtUtc,
    setupType: setupType.trim(),
    catalystSummary: summary,
    eventTimeUtc: validIso(typeof eventRaw === "string" ? eventRaw : null),
    novelty,
    sourceUrls,
    direction,
  };
}

/**
 * Latest stored sighting per watchlist symbol that repeats an earlier run and
 * carries a catalyst the desk has not already recorded.
 * Recency is the report insert time. A model `as_of_utc` only dates the session.
 * `focusRunId` limits hits to symbols whose newest stored sighting is that run.
 */
export function findRepeatCatalysts(input: {
  watchlistSymbols: readonly string[];
  sightings: readonly CatalystSighting[];
  priorAlerts: readonly PriorCatalystAlert[];
  focusRunId?: string;
}): RepeatCatalystHit[] {
  const starred = new Set(input.watchlistSymbols.map((symbol) => symbol.trim().toUpperCase()));
  const alreadyRecorded = new Set(
    input.priorAlerts.map((alert) => `${alert.symbol.trim().toUpperCase()}|${alert.fingerprint}`),
  );
  const bySymbol = new Map<string, CatalystSighting[]>();
  for (const sighting of input.sightings) {
    const symbol = sighting.symbol.trim().toUpperCase();
    if (!starred.has(symbol)) {
      continue;
    }
    const group = bySymbol.get(symbol) ?? [];
    group.push(sighting);
    bySymbol.set(symbol, group);
  }

  const hits: RepeatCatalystHit[] = [];
  for (const [symbol, group] of bySymbol) {
    const ordered = [...group].sort(compareSightings);
    const latest = ordered[ordered.length - 1];
    if (!latest) {
      continue;
    }
    if (input.focusRunId !== undefined && latest.researchRunId !== input.focusRunId) {
      continue;
    }
    const history = ordered.filter(
      (sighting) => sighting !== latest && sighting.researchRunId !== latest.researchRunId,
    );
    const prior = history[history.length - 1];
    if (!prior) {
      continue;
    }
    const hit = classifyRepeat(symbol, latest, prior, history);
    if (!hit) {
      continue;
    }
    if (alreadyRecorded.has(`${symbol}|${hit.fingerprint}`)) {
      continue;
    }
    hits.push(hit);
  }

  hits.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.reason.localeCompare(b.reason));
  return hits;
}

function classifyRepeat(
  symbol: string,
  latest: CatalystSighting,
  prior: CatalystSighting,
  history: readonly CatalystSighting[],
): RepeatCatalystHit | null {
  const sessionDateEt = sessionOf(latest.asOfUtc);
  const priorSessionDateEt = sessionOf(prior.asOfUtc);
  const laterSession = sessionDateEt > priorSessionDateEt;
  const setupChanged = normalizeToken(latest.setupType) !== normalizeToken(prior.setupType);
  const freshNews = isFreshNews(latest, history);

  const reason = pickReason({ freshNews, setupChanged, laterSession });
  if (!reason) {
    return null;
  }

  const fingerprint = fingerprintFor(reason, latest, history, sessionDateEt);
  return {
    symbol,
    researchRunId: latest.researchRunId,
    candidateReportId: latest.candidateReportId,
    reason,
    fingerprint,
    sessionDateEt,
    priorSessionDateEt,
    setupType: latest.setupType,
    catalystSummary: latest.catalystSummary,
    severity: severityFor(reason),
    message: messageFor(reason, {
      symbol,
      sessionDateEt,
      priorSessionDateEt,
      setupType: latest.setupType,
      priorSetupType: prior.setupType,
      catalystSummary: latest.catalystSummary,
      direction: latest.direction,
    }),
  };
}

function pickReason(input: {
  freshNews: boolean;
  setupChanged: boolean;
  laterSession: boolean;
}): RepeatCatalystReason | null {
  if (input.freshNews) {
    return "earnings_or_news";
  }
  if (input.setupChanged) {
    return "new_setup";
  }
  if (input.laterSession) {
    return "reappeared_in_picks";
  }
  return null;
}

function severityFor(reason: RepeatCatalystReason): "info" | "warning" {
  switch (reason) {
    case "earnings_or_news":
    case "new_setup":
      return "warning";
    case "reappeared_in_picks":
      return "info";
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

function fingerprintFor(
  reason: RepeatCatalystReason,
  latest: CatalystSighting,
  history: readonly CatalystSighting[],
  sessionDateEt: string,
): string {
  switch (reason) {
    case "earnings_or_news":
      return `news:${newsIdentity(latest, history)}:${eventSession(latest) ?? sessionDateEt}`;
    case "new_setup":
      return `setup:${normalizeToken(latest.setupType)}:${sessionDateEt}`;
    case "reappeared_in_picks":
      return `reappear:${sessionDateEt}`;
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

function messageFor(
  reason: RepeatCatalystReason,
  details: {
    symbol: string;
    sessionDateEt: string;
    priorSessionDateEt: string;
    setupType: string;
    priorSetupType: string;
    catalystSummary: string;
    direction: string | null;
  },
): string {
  const direction =
    details.direction && details.direction.trim().length > 0
      ? `, ${details.direction.trim()}`
      : "";
  switch (reason) {
    case "new_setup":
      return (
        `${details.symbol} is on the watchlist and appeared again on ${details.sessionDateEt} ET ` +
        `with a new setup (${details.setupType}${direction}). ` +
        `Prior session ${details.priorSessionDateEt} ET used ${details.priorSetupType}.`
      );
    case "earnings_or_news": {
      const label = looksLikeEarnings(details.catalystSummary, details.setupType)
        ? "earnings"
        : "news";
      const summary =
        details.catalystSummary.length > 0 ? details.catalystSummary : "a new source";
      return (
        `${details.symbol} is on the watchlist and has a fresh ${label} catalyst on ` +
        `${details.sessionDateEt} ET: ${summary}`
      );
    }
    case "reappeared_in_picks":
      return (
        `${details.symbol} reappeared in scan picks on ${details.sessionDateEt} ET ` +
        `(${details.setupType}${direction}). Last seen ${details.priorSessionDateEt} ET.`
      );
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

function isFreshNews(latest: CatalystSighting, history: readonly CatalystSighting[]): boolean {
  if (!FRESH_NOVELTY.has(latest.novelty)) {
    return false;
  }
  const priorUrls = new Set(history.flatMap((sighting) => sighting.sourceUrls.map(normalizeUrl)));
  const hasNewUrl = latest.sourceUrls.some((url) => {
    const normalized = normalizeUrl(url);
    return normalized.length > 0 && !priorUrls.has(normalized);
  });
  const summary = normalizeSummary(latest.catalystSummary);
  const summaryIsNew =
    summary.length > 0 &&
    history.every((sighting) => normalizeSummary(sighting.catalystSummary) !== summary);
  const event = eventSession(latest);
  const priorEvents = history
    .map((sighting) => (sighting.eventTimeUtc ? sessionOf(sighting.eventTimeUtc) : null))
    .filter((session): session is string => session !== null);
  const laterEvent =
    event !== null && priorEvents.length > 0 && priorEvents.every((session) => event > session);
  return hasNewUrl || summaryIsNew || laterEvent;
}

function newsIdentity(latest: CatalystSighting, history: readonly CatalystSighting[]): string {
  const priorUrls = new Set(history.flatMap((sighting) => sighting.sourceUrls.map(normalizeUrl)));
  const freshUrl = latest.sourceUrls
    .map(normalizeUrl)
    .find((url) => url.length > 0 && !priorUrls.has(url));
  if (freshUrl) {
    return freshUrl.slice(0, 180);
  }
  const summary = normalizeSummary(latest.catalystSummary);
  return summary.length > 0 ? summary.slice(0, 160) : "event";
}

function looksLikeEarnings(summary: string, setupType: string): boolean {
  return /\b(earnings?|guidance|8-k)\b/i.test(`${summary} ${setupType}`);
}

function eventSession(sighting: CatalystSighting): string | null {
  return sighting.eventTimeUtc ? sessionOf(sighting.eventTimeUtc) : null;
}

function sessionOf(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`sessionOf: expected a UTC timestamp, received ${isoUtc}`);
  }
  return lastTradingDateET(date);
}

function compareSightings(a: CatalystSighting, b: CatalystSighting): number {
  const byRecorded = a.recordedAtUtc.localeCompare(b.recordedAtUtc);
  if (byRecorded !== 0) {
    return byRecorded;
  }
  return a.candidateReportId.localeCompare(b.candidateReportId);
}

function normalizeSummary(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeUrl(value: string): string {
  return value.trim().toLowerCase().replace(/\/+$/, "");
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function validIso(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}
