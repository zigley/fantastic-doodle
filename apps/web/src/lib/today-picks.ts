/**
 * Client-safe Today pick display helpers.
 * No Node-only imports — safe for "use client" bundles.
 * Maps only existing API/schema fields — never invents scout or gap values.
 */

import type { CandidateDirection, Horizon, VerificationStatus } from "@mrd/schemas";
import type { CandidateReport, QueueStatus, ResearchRun } from "./api";

const HORIZON_LABELS: Record<Horizon, string> = {
  intraday: "Same-day trade",
  intraday_scalp: "Intraday scalp",
  swing_1_10d: "1-10 day swing",
  position_1_12w: "1-12 week position",
};

const DIRECTION_LABELS: Record<CandidateDirection, string> = {
  long: "Long",
  upside_watch: "Upside watch",
  downside_watch: "Downside watch",
  avoid: "Avoid",
};

/** Compact side chips for dense PickRow — honest map of existing directions only. */
export type SideChip = "LONG" | "SHORT" | "SCOUT" | "AVOID";

const SIDE_CHIP_LABELS: Record<CandidateDirection, SideChip> = {
  long: "LONG",
  upside_watch: "SCOUT",
  downside_watch: "SHORT",
  avoid: "AVOID",
};

const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  partially_verified: "Partially verified",
  insufficient_evidence: "Insufficient evidence",
  rejected: "Rejected",
};

/** Sector filter chips for Today. Values match canonical run/candidate sector strings. */
export const SECTOR_FILTERS = [
  { id: "all", label: "All", match: null },
  { id: "it", label: "IT", match: "Information Technology" },
  { id: "small_cap", label: "Small Cap", match: "Small Cap" },
  { id: "otc", label: "OTC", match: "OTC" },
  { id: "health_care", label: "Health Care", match: "Health Care" },
  { id: "energy", label: "Energy", match: "Energy" },
  { id: "financials", label: "Financials", match: "Financials" },
  { id: "industrials", label: "Industrials", match: "Industrials" },
  { id: "consumer_discretionary", label: "Cons. Disc.", match: "Consumer Discretionary" },
] as const;

export type SectorFilterId = (typeof SECTOR_FILTERS)[number]["id"];

/**
 * Session chips — only because ResearchRun.session_window already exists
 * (premarket | open_reaction | midday | closing | after_close).
 */
export const SESSION_FILTERS = [
  {
    id: "premarket",
    label: "Premarket",
    windows: ["premarket"] as const,
  },
  {
    id: "rth",
    label: "RTH",
    windows: ["open_reaction", "midday", "closing"] as const,
  },
  {
    id: "after_close",
    label: "After-close",
    windows: ["after_close"] as const,
  },
] as const;

export type SessionFilterId = (typeof SESSION_FILTERS)[number]["id"];

export type MarketDataFeedStatus = {
  selected: string;
  recognized: boolean;
  live: boolean;
};

export function formatHorizon(horizon: string | null | undefined): string {
  if (!horizon) {
    return "Not specified";
  }
  if (Object.prototype.hasOwnProperty.call(HORIZON_LABELS, horizon)) {
    return HORIZON_LABELS[horizon as Horizon];
  }
  return horizon;
}

export function formatDirection(direction: CandidateDirection): string {
  return DIRECTION_LABELS[direction];
}

export function formatSideChip(direction: CandidateDirection): SideChip {
  return SIDE_CHIP_LABELS[direction];
}

export function sideChipClass(side: SideChip): string {
  switch (side) {
    case "LONG":
      return "side-long";
    case "SHORT":
      return "side-short";
    case "SCOUT":
      return "side-scout";
    case "AVOID":
      return "side-avoid";
    default: {
      const unexpected: never = side;
      return unexpected;
    }
  }
}

export function directionBadgeClass(direction: CandidateDirection): string {
  switch (direction) {
    case "long":
    case "upside_watch":
      return "badge-success";
    case "downside_watch":
      return "badge-warning";
    case "avoid":
      return "badge-error";
    default: {
      const unexpected: never = direction;
      return unexpected;
    }
  }
}

export function formatVerificationStatus(
  status: VerificationStatus | null | undefined,
): string | null {
  if (!status) {
    return null;
  }
  return VERIFICATION_LABELS[status];
}

export function verificationBadgeClass(status: VerificationStatus): string {
  switch (status) {
    case "verified":
      return "badge-success";
    case "partially_verified":
    case "insufficient_evidence":
      return "badge-warning";
    case "rejected":
      return "badge-error";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export function formatDataFeed(status: MarketDataFeedStatus | null): string {
  if (!status || !status.recognized) {
    return "Market data unavailable";
  }
  const selected = status.selected;
  if (selected !== "mock" && selected !== "alpaca" && selected !== "databento") {
    return status.live ? `${selected} (live)` : `${selected} (not live)`;
  }
  switch (selected) {
    case "mock":
      return "Mock fixtures (not live)";
    case "alpaca":
      return status.live ? "Alpaca (live)" : "Alpaca (not live)";
    case "databento":
      return status.live ? "Databento (live)" : "Databento (not live)";
    default: {
      const unexpected: never = selected;
      return unexpected;
    }
  }
}

function rankScore(candidate: CandidateReport): number | null {
  if (typeof candidate.score_total === "number") {
    return candidate.score_total;
  }
  if (typeof candidate.confidence_score === "number") {
    return candidate.confidence_score;
  }
  return null;
}

export function sortCandidatesForDisplay(
  candidates: readonly CandidateReport[],
): CandidateReport[] {
  return [...candidates].sort((left, right) => {
    const leftScore = rankScore(left);
    const rightScore = rankScore(right);
    if (leftScore === null && rightScore === null) {
      return 0;
    }
    if (leftScore === null) {
      return 1;
    }
    if (rightScore === null) {
      return -1;
    }
    return rightScore - leftScore;
  });
}

export function displayScore(candidate: CandidateReport): number | null {
  return rankScore(candidate);
}

/** Score band class for the dense score bar (existing 0–100 scores only). */
export function scoreBandClass(score: number | null): string {
  if (score === null) {
    return "score-band-none";
  }
  if (score >= 70) {
    return "score-band-high";
  }
  if (score >= 50) {
    return "score-band-mid";
  }
  return "score-band-low";
}

/**
 * Gap % is not on CandidateReportSummary — never invent.
 * Always returns null so the UI shows "—".
 */
export function displayGapPct(_candidate: CandidateReport): number | null {
  return null;
}

export function formatGapPct(gap: number | null): string {
  if (gap === null) {
    return "—";
  }
  const sign = gap > 0 ? "+" : "";
  return `${sign}${gap.toFixed(1)}%`;
}

/**
 * Single risk chip text. Prefer why_not_to_trade; fall back to one
 * lower-confidence note — never both (dedupe spam).
 */
export function riskChipText(
  candidate: CandidateReport,
  score: number | null,
): string | null {
  const risk = candidate.why_not_to_trade?.trim();
  if (risk) {
    return risk.length > 72 ? `${risk.slice(0, 69)}…` : risk;
  }
  if (score !== null && score < 60) {
    return "Lower confidence";
  }
  return null;
}

export function matchesSectorFilter(
  candidate: CandidateReport,
  filterId: SectorFilterId,
): boolean {
  const filter = SECTOR_FILTERS.find((item) => item.id === filterId);
  if (!filter || filter.match === null) {
    return true;
  }
  return candidate.sector === filter.match;
}

export function matchesSessionFilter(
  sessionWindow: string | null | undefined,
  filterId: SessionFilterId | null,
): boolean {
  if (filterId === null) {
    return true;
  }
  if (!sessionWindow) {
    return false;
  }
  const filter = SESSION_FILTERS.find((item) => item.id === filterId);
  if (!filter) {
    return true;
  }
  return (filter.windows as readonly string[]).includes(sessionWindow);
}

export function sessionFilterForWindow(
  sessionWindow: string | null | undefined,
): SessionFilterId | null {
  if (!sessionWindow) {
    return null;
  }
  for (const filter of SESSION_FILTERS) {
    if ((filter.windows as readonly string[]).includes(sessionWindow)) {
      return filter.id;
    }
  }
  return null;
}

type StageQueue = Pick<QueueStatus, "queue_name" | "active" | "waiting">;

export function getStage(
  run: Pick<ResearchRun, "finished_at_utc" | "failure_summary" | "status">,
  queues: readonly StageQueue[],
): string {
  if (run.finished_at_utc) {
    return run.failure_summary ? "Failed" : "Complete";
  }

  const stageByQueue: Array<[string, string]> = [
    ["research-orchestrator", "Ranking candidates"],
    ["research-risk", "Analyzing risk"],
    ["research-technical", "Technical analysis"],
    ["research-fundamental", "Fundamental analysis"],
    ["research-verify-catalyst", "Verifying catalysts"],
    ["research-sector-scout", "Scouting opportunities"],
  ];

  for (const [queueName, label] of stageByQueue) {
    const queue = queues.find((item) => item.queue_name === queueName);
    if (queue && (queue.active > 0 || queue.waiting > 0)) {
      return label;
    }
  }

  return run.status || "In progress";
}