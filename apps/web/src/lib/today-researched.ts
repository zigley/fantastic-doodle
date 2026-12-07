/**
 * Client-safe helpers for the Today "Stocks researched (N)" disclosure.
 * No Node-only imports — safe for "use client" bundles.
 *
 * Honesty rules: rows come only from the run's stored universe rows plus the
 * run's stored candidate reports. Nothing is invented — no per-ticker score or
 * skip reason is shown unless the API returned it.
 */

import type { CandidateReport, RunUniverse, RunUniverseMember } from "./api";
import { SECTOR_FILTERS, type SectorFilterId } from "./today-picks";

export type ResearchedStatus = "PICKED" | "PASSED";

export type ResearchedRow = {
  ticker: string;
  companyName: string | null;
  sector: string | null;
  status: ResearchedStatus;
  /** score_total, else confidence_score — same rule as PickRow. Picked rows only. */
  score: number | null;
  /** Stored universe exclusion reason, if the member was filtered out pre-scout. */
  reason: string | null;
};

/** Legacy run/universe sector strings that mean the same canonical sector. */
const SECTOR_ALIASES: Record<string, string> = {
  Technology: "Information Technology",
};

function canonicalSector(sector: string | null | undefined): string | null {
  if (!sector) {
    return null;
  }
  return SECTOR_ALIASES[sector] ?? sector;
}

function normalizeTicker(ticker: string): string {
  return ticker.trim().toUpperCase();
}

/** Stable DOM id for a PickRow so researched rows can link/scroll to it. */
export function pickRowAnchorId(ticker: string): string {
  const safe = normalizeTicker(ticker).replace(/[^A-Z0-9_-]/g, "-");
  return `pick-${safe}`;
}

function candidateScore(candidate: CandidateReport): number | null {
  if (typeof candidate.score_total === "number" && Number.isFinite(candidate.score_total)) {
    return candidate.score_total;
  }
  if (
    typeof candidate.confidence_score === "number" &&
    Number.isFinite(candidate.confidence_score)
  ) {
    return candidate.confidence_score;
  }
  return null;
}

function cleanName(name: string | null | undefined, ticker: string): string | null {
  const trimmed = name?.trim();
  if (!trimmed || trimmed.toUpperCase() === ticker) {
    return null;
  }
  return trimmed;
}

/** Best (highest-score) candidate per ticker; a run can hold one row per agent. */
function bestCandidateByTicker(
  candidates: readonly CandidateReport[],
): Map<string, CandidateReport> {
  const byTicker = new Map<string, CandidateReport>();
  for (const candidate of candidates) {
    const ticker = normalizeTicker(candidate.ticker);
    const existing = byTicker.get(ticker);
    if (!existing) {
      byTicker.set(ticker, candidate);
      continue;
    }
    const nextScore = candidateScore(candidate);
    const existingScore = candidateScore(existing);
    if (nextScore !== null && (existingScore === null || nextScore > existingScore)) {
      byTicker.set(ticker, candidate);
    }
  }
  return byTicker;
}

/**
 * Join stored universe members with stored candidates.
 * - Universe member with a candidate -> PICKED (with that candidate's score).
 * - Universe member without one -> PASSED (exclusion_reason if stored).
 * - Candidate whose ticker is missing from the stored universe -> still PICKED,
 *   because the API returned it; it is never dropped.
 */
export function deriveResearchedRows(
  members: readonly RunUniverseMember[],
  candidates: readonly CandidateReport[],
): ResearchedRow[] {
  const picks = bestCandidateByTicker(candidates);
  const seen = new Set<string>();
  const rows: ResearchedRow[] = [];

  for (const member of members) {
    const ticker = normalizeTicker(member.ticker);
    if (!ticker || seen.has(ticker)) {
      continue;
    }
    seen.add(ticker);
    const pick = picks.get(ticker);
    const reason = member.exclusion_reason?.trim() || null;
    rows.push({
      ticker,
      companyName: cleanName(pick?.company_name, ticker) ?? cleanName(member.security_name, ticker),
      sector: canonicalSector(member.sector) ?? canonicalSector(pick?.sector),
      status: pick ? "PICKED" : "PASSED",
      score: pick ? candidateScore(pick) : null,
      reason,
    });
  }

  for (const [ticker, pick] of picks) {
    if (seen.has(ticker)) {
      continue;
    }
    seen.add(ticker);
    rows.push({
      ticker,
      companyName: cleanName(pick.company_name, ticker),
      sector: canonicalSector(pick.sector),
      status: "PICKED",
      score: candidateScore(pick),
      reason: null,
    });
  }

  return rows;
}

/** Picked first, then score desc (missing scores last), then ticker A–Z. */
export function sortResearchedRows(rows: readonly ResearchedRow[]): ResearchedRow[] {
  return [...rows].sort((left, right) => {
    if (left.status !== right.status) {
      return left.status === "PICKED" ? -1 : 1;
    }
    if (left.score !== right.score) {
      if (left.score === null) {
        return 1;
      }
      if (right.score === null) {
        return -1;
      }
      return right.score - left.score;
    }
    return left.ticker.localeCompare(right.ticker);
  });
}

/** Same sector chip semantics as PickRow filtering (All shows everything). */
export function filterResearchedRows(
  rows: readonly ResearchedRow[],
  sectorId: SectorFilterId,
): ResearchedRow[] {
  const filter = SECTOR_FILTERS.find((item) => item.id === sectorId);
  if (!filter || filter.match === null) {
    return [...rows];
  }
  return rows.filter((row) => row.sector === filter.match);
}

export type ResearchedListState =
  | { kind: "unavailable" }
  | { kind: "not_stored" }
  | { kind: "rows"; rows: ResearchedRow[] };

/**
 * Resolve what the disclosure should show for the selected sector chip.
 * `universe === null` means the API call failed (show unavailable, not empty).
 */
export function researchedListState(
  universe: RunUniverse | null,
  candidates: readonly CandidateReport[],
  sectorId: SectorFilterId,
): ResearchedListState {
  if (universe === null) {
    return { kind: "unavailable" };
  }
  if (!universe.stored || universe.items.length === 0) {
    return { kind: "not_stored" };
  }
  const rows = deriveResearchedRows(universe.items, candidates);
  return { kind: "rows", rows: sortResearchedRows(filterResearchedRows(rows, sectorId)) };
}

export function summarizeResearchedRows(rows: readonly ResearchedRow[]): {
  total: number;
  picked: number;
  passed: number;
} {
  let picked = 0;
  for (const row of rows) {
    if (row.status === "PICKED") {
      picked += 1;
    }
  }
  return { total: rows.length, picked, passed: rows.length - picked };
}

/** Human label for stored snake_case exclusion reasons; unknown text passes through. */
export function formatSkipReason(reason: string | null): string | null {
  if (!reason) {
    return null;
  }
  const trimmed = reason.trim();
  if (!trimmed) {
    return null;
  }
  if (/^[a-z0-9]+(_[a-z0-9]+)+$/.test(trimmed)) {
    const words = trimmed.replace(/_/g, " ");
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return trimmed;
}
