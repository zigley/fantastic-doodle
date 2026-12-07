import type { PickPerformance, PickOutcomeStatus } from "@mrd/schemas";

export type PastPickSide = "long" | "short" | "no_trade";
export type OutcomeFilterId = "all" | PickOutcomeStatus;
export type SideFilterId = "all" | PastPickSide;

export const OUTCOME_FILTERS = [
  { id: "all", label: "All" },
  { id: "measured", label: "Measured" },
  { id: "INSUFFICIENT_EVIDENCE", label: "Insufficient" },
  { id: "NO_TRADE", label: "No trade" },
] as const satisfies ReadonlyArray<{ id: OutcomeFilterId; label: string }>;

export const SIDE_FILTERS = [
  { id: "all", label: "All" },
  { id: "long", label: "Long" },
  { id: "short", label: "Short" },
  { id: "no_trade", label: "No trade" },
] as const satisfies ReadonlyArray<{ id: SideFilterId; label: string }>;

export function toMountainTime(utcString: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(utcString));
}

export function toCompactMountainTime(utcString: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(utcString));
}

export function formatClassification(value: string): string {
  return value.replace(/_/g, " ");
}

function normalizeClassification(value: string): string {
  return value.trim().toUpperCase().replace(/-/g, "_");
}

/** Mirrors scoring pickIntent without pulling Node scoring into the client bundle. */
export function pickSide(classification: string): PastPickSide {
  const normalized = normalizeClassification(classification);
  if (normalized === "ELIGIBLE_LONG") {
    return "long";
  }
  if (normalized === "ELIGIBLE_BEAR_WATCH") {
    return "short";
  }
  return "no_trade";
}

export function formatPickSide(side: PastPickSide): "LONG" | "SHORT" | "NO TRADE" {
  switch (side) {
    case "long":
      return "LONG";
    case "short":
      return "SHORT";
    case "no_trade":
      return "NO TRADE";
    default: {
      const exhaustive: never = side;
      return exhaustive;
    }
  }
}

export function pickSideChipClass(side: PastPickSide): string {
  switch (side) {
    case "long":
      return "side-long";
    case "short":
      return "side-short";
    case "no_trade":
      return "side-avoid";
    default: {
      const exhaustive: never = side;
      return exhaustive;
    }
  }
}

export function formatPct(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatPrice(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return value.toFixed(2);
}

export function formatTouched(value: boolean | null): string {
  if (value === null) {
    return "—";
  }
  return value ? "Yes" : "No";
}

export function outcomeBadgeClass(status: PickPerformance["outcome_status"]): string {
  switch (status) {
    case "measured":
      return "badge-success";
    case "INSUFFICIENT_EVIDENCE":
      return "badge-warning";
    case "NO_TRADE":
      return "badge-secondary";
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

export function returnColor(value: number | null): string | undefined {
  if (value === null) {
    return undefined;
  }
  if (value > 0) {
    return "var(--long)";
  }
  if (value < 0) {
    return "var(--short)";
  }
  return "var(--text-muted)";
}

export function returnClassName(value: number | null): string {
  if (value === null) {
    return "return-flat";
  }
  if (value > 0) {
    return "return-up";
  }
  if (value < 0) {
    return "return-down";
  }
  return "return-flat";
}

export function uniqueSectors(items: readonly PickPerformance[]): string[] {
  const sectors = new Set<string>();
  for (const item of items) {
    if (item.sector) {
      sectors.add(item.sector);
    }
  }
  return [...sectors].sort((left, right) => left.localeCompare(right));
}

export function matchesPastPickFilters(
  pick: PickPerformance,
  filters: {
    outcomeId: OutcomeFilterId;
    sideId: SideFilterId;
    sector: string | null;
  },
): boolean {
  if (filters.outcomeId !== "all" && pick.outcome_status !== filters.outcomeId) {
    return false;
  }
  if (filters.sideId !== "all" && pickSide(pick.classification) !== filters.sideId) {
    return false;
  }
  if (filters.sector !== null && pick.sector !== filters.sector) {
    return false;
  }
  return true;
}

export function emptyFilterCopy(input: {
  outcomeId: OutcomeFilterId;
  sideId: SideFilterId;
  sector: string | null;
  totalCount: number;
}): string {
  if (input.totalCount === 0) {
    return "No orchestrator trade plans stored yet. Enqueue a research run from Actions, then return after daily bars have been ingested.";
  }
  const parts: string[] = [];
  if (input.outcomeId !== "all") {
    parts.push(
      input.outcomeId === "INSUFFICIENT_EVIDENCE"
        ? "insufficient evidence"
        : input.outcomeId === "NO_TRADE"
          ? "no-trade"
          : "measured",
    );
  }
  if (input.sideId !== "all") {
    parts.push(input.sideId === "no_trade" ? "no-trade side" : input.sideId);
  }
  if (input.sector !== null) {
    parts.push(input.sector);
  }
  return `No past picks match the ${parts.join(" · ")} filter.`;
}
