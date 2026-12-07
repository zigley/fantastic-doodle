/**
 * Client-safe Today pick filters. Searches and setup/direction checks run on
 * rows the page already loaded. They do not invent company names or sides.
 */

import type { CandidateDirection } from "@mrd/schemas";
import { SECTOR_FILTERS, SESSION_FILTERS, type SectorFilterId, type SessionFilterId } from "./today-picks";

export const DIRECTION_FILTERS = [
  { id: "all", label: "All" },
  { id: "long", label: "Long" },
  { id: "short", label: "Short" },
] as const;

export type DirectionFilterId = (typeof DIRECTION_FILTERS)[number]["id"];

export const ALL_SETUPS = "all";

/** A stored name that is only the ticker is not a company name. */
export function meaningfulCompanyName(
  name: string | null | undefined,
  ticker: string,
): string | null {
  const trimmed = name?.trim() ?? "";
  if (trimmed.length === 0 || trimmed.toUpperCase() === ticker.trim().toUpperCase()) {
    return null;
  }
  return trimmed;
}

export function resolvePickCompanyName(
  candidate: { ticker: string; company_name?: string | null },
  namesByTicker: ReadonlyMap<string, string | null>,
): string | null {
  const direct = meaningfulCompanyName(candidate.company_name, candidate.ticker);
  if (direct) {
    return direct;
  }
  const stored = namesByTicker.get(candidate.ticker.trim().toUpperCase());
  return meaningfulCompanyName(stored, candidate.ticker);
}

export function matchesPickSearch(
  ticker: string,
  companyName: string | null | undefined,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  if (ticker.toLowerCase().includes(needle)) {
    return true;
  }
  const name = meaningfulCompanyName(companyName, ticker);
  return name !== null && name.toLowerCase().includes(needle);
}

/**
 * Long is the stored `long` direction. Short is `downside_watch`, the same
 * map the side chip already uses. Scout and avoid stay visible under All.
 */
export function matchesDirectionFilter(
  direction: CandidateDirection | null | undefined,
  filterId: DirectionFilterId,
): boolean {
  switch (filterId) {
    case "all":
      return true;
    case "long":
      return direction === "long";
    case "short":
      return direction === "downside_watch";
    default: {
      const unexpected: never = filterId;
      return unexpected;
    }
  }
}

export function matchesSetupFilter(
  setupType: string | null | undefined,
  setupId: string,
): boolean {
  if (setupId === ALL_SETUPS) {
    return true;
  }
  return (setupType?.trim() ?? "") === setupId;
}

export function listSetupTypes(
  candidates: readonly { setup_type?: string | null }[],
): string[] {
  const setups = new Set<string>();
  for (const candidate of candidates) {
    const setup = candidate.setup_type?.trim() ?? "";
    if (setup.length > 0) {
      setups.add(setup);
    }
  }
  return [...setups].sort((left, right) => left.localeCompare(right));
}

export function todayFilterEmptyMessage(input: {
  sectorId: SectorFilterId;
  sessionId: SessionFilterId | null;
  directionId: DirectionFilterId;
  setupId: string;
  query: string;
}): string {
  const parts: string[] = [];
  const query = input.query.trim();
  if (query.length > 0) {
    parts.push(`"${query}"`);
  }
  const sector = SECTOR_FILTERS.find((item) => item.id === input.sectorId);
  if (sector && sector.match) {
    parts.push(sector.label);
  }
  const session = SESSION_FILTERS.find((item) => item.id === input.sessionId);
  if (session) {
    parts.push(session.label);
  }
  switch (input.directionId) {
    case "all":
      break;
    case "long":
      parts.push("Long");
      break;
    case "short":
      parts.push("Short");
      break;
    default: {
      const unexpected: never = input.directionId;
      return unexpected;
    }
  }
  if (input.setupId !== ALL_SETUPS) {
    parts.push(input.setupId.replaceAll("_", " "));
  }
  if (parts.length === 0) {
    return "No research picks for today yet.";
  }
  return `No picks for ${parts.join(" · ")}.`;
}
