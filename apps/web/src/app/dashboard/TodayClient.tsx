"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CandidateReport, RunUniverse } from "@/lib/api";
import { CatalystAgeChip } from "@/components/CatalystAgeChip";
import { EdgeBadge } from "@/components/EdgeBadge";
import { StarButton } from "@/components/StarButton";
import { tickerHref } from "@/lib/ticker-href";
import { formatSetupLabel } from "@/lib/analytics-format";
import { sortCandidatesByEdge, type RankedCandidate } from "@/lib/setup-rank";
import { pickRowAnchorId } from "@/lib/today-researched";
import {
  ALL_SETUPS,
  DIRECTION_FILTERS,
  listSetupTypes,
  matchesDirectionFilter,
  matchesPickSearch,
  matchesSetupFilter,
  resolvePickCompanyName,
  todayFilterEmptyMessage,
  type DirectionFilterId,
} from "@/lib/today-filters";
import {
  SECTOR_FILTERS,
  SESSION_FILTERS,
  displayGapPct,
  displayScore,
  formatGapPct,
  formatSideChip,
  matchesSectorFilter,
  matchesSessionFilter,
  riskChipText,
  scoreBandClass,
  sideChipClass,
  type SectorFilterId,
  type SessionFilterId,
} from "@/lib/today-picks";
import { TodaySummary } from "./TodaySummary";

type RankMode = "edge" | "original";

type TodayClientProps = {
  candidates: RankedCandidate[];
  sessionWindow: string | null;
  runSector: string | null;
  /** Stored universe rows for the run; null when the API call failed. */
  universe: RunUniverse | null;
  /**
   * Starred symbols already loaded. Null means the watchlist API failed,
   * so stars stay disabled instead of looking empty.
   */
  watchlistSymbols: string[] | null;
};

export function TodayClient({
  candidates,
  sessionWindow,
  runSector,
  universe,
  watchlistSymbols,
}: TodayClientProps) {
  const [sectorId, setSectorId] = useState<SectorFilterId>("all");
  const [sessionId, setSessionId] = useState<SessionFilterId | null>(null);
  const [rankMode, setRankMode] = useState<RankMode>("edge");
  const [query, setQuery] = useState("");
  const [setupId, setSetupId] = useState(ALL_SETUPS);
  const [directionId, setDirectionId] = useState<DirectionFilterId>("all");
  const [starredOverrides, setStarredOverrides] = useState<Readonly<Record<string, boolean>>>({});
  const [starError, setStarError] = useState<string | null>(null);

  const setupTypes = useMemo(() => listSetupTypes(candidates), [candidates]);
  const namesByTicker = useMemo(() => {
    const names = new Map<string, string | null>();
    for (const member of universe?.items ?? []) {
      names.set(member.ticker.trim().toUpperCase(), member.security_name);
    }
    return names;
  }, [universe]);
  const initialStarred = useMemo(() => {
    return new Set((watchlistSymbols ?? []).map((symbol) => symbol.trim().toUpperCase()));
  }, [watchlistSymbols]);

  function isStarred(symbol: string): boolean {
    const key = symbol.trim().toUpperCase();
    if (Object.prototype.hasOwnProperty.call(starredOverrides, key)) {
      return starredOverrides[key] === true;
    }
    return initialStarred.has(key);
  }

  function setStarred(symbol: string, starred: boolean) {
    const key = symbol.trim().toUpperCase();
    setStarredOverrides((current) => ({ ...current, [key]: starred }));
  }

  const filtered = useMemo(() => {
    if (!matchesSessionFilter(sessionWindow, sessionId)) {
      return [];
    }
    const matched = candidates.filter((candidate) => {
      if (!matchesSectorFilter(candidate, sectorId)) {
        return false;
      }
      if (!matchesDirectionFilter(candidate.direction, directionId)) {
        return false;
      }
      if (!matchesSetupFilter(candidate.setup_type, setupId)) {
        return false;
      }
      const companyName = resolvePickCompanyName(candidate, namesByTicker);
      return matchesPickSearch(candidate.ticker, companyName, query);
    });
    if (rankMode === "original") {
      return matched;
    }
    return sortCandidatesByEdge(matched);
  }, [
    candidates,
    directionId,
    namesByTicker,
    query,
    rankMode,
    sectorId,
    sessionId,
    sessionWindow,
    setupId,
  ]);

  // First PickRow per ticker gets the anchor id (a run can hold one row per agent).
  const anchorCandidates = useMemo(() => {
    const seen = new Set<string>();
    const keys = new Set<CandidateReport>();
    for (const candidate of filtered) {
      const ticker = candidate.ticker.trim().toUpperCase();
      if (!seen.has(ticker)) {
        seen.add(ticker);
        keys.add(candidate);
      }
    }
    return keys;
  }, [filtered]);

  return (
    <>
      <div className="today-toolbar">
        <div className="chip-row">
          <span className="chip-label">Sector</span>
          {SECTOR_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`chip${sectorId === filter.id ? " active" : ""}`}
              onClick={() => setSectorId(filter.id)}
              aria-pressed={sectorId === filter.id}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="chip-row">
          <span className="chip-label">Session</span>
          {SESSION_FILTERS.map((filter) => {
            const active = sessionId === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                className={`chip${active ? " active" : ""}`}
                onClick={() => setSessionId(active ? null : filter.id)}
                aria-pressed={active}
                title={
                  sessionWindow
                    ? `Run session: ${sessionWindow}`
                    : "Run has no session_window"
                }
              >
                {filter.label}
              </button>
            );
          })}
        </div>
        <label className="today-field today-search">
          <span className="chip-label">Search</span>
          <input
            type="search"
            value={query}
            placeholder="Ticker or company"
            aria-label="Search picks by ticker or company"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="today-field">
          <span className="chip-label">Setup</span>
          <select
            className="today-select"
            value={setupTypes.includes(setupId) || setupId === ALL_SETUPS ? setupId : ALL_SETUPS}
            aria-label="Filter by setup type"
            onChange={(event) => setSetupId(event.target.value)}
          >
            <option value={ALL_SETUPS}>All setups</option>
            {setupTypes.map((setup) => (
              <option key={setup} value={setup}>
                {formatSetupLabel(setup)}
              </option>
            ))}
          </select>
        </label>
        <div className="chip-row">
          <span className="chip-label">Side</span>
          {DIRECTION_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`chip${directionId === filter.id ? " active" : ""}`}
              onClick={() => setDirectionId(filter.id)}
              aria-pressed={directionId === filter.id}
              title={
                filter.id === "long"
                  ? "Long"
                  : filter.id === "short"
                    ? "Downside watch, shown as SHORT"
                    : "All sides"
              }
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="chip-row">
          <span className="chip-label">Rank</span>
          <button
            type="button"
            className={`chip${rankMode === "edge" ? " active" : ""}`}
            onClick={() => setRankMode("edge")}
            aria-pressed={rankMode === "edge"}
          >
            Edge
          </button>
          <button
            type="button"
            className={`chip${rankMode === "original" ? " active" : ""}`}
            onClick={() => setRankMode("original")}
            aria-pressed={rankMode === "original"}
          >
            Original
          </button>
        </div>
        {runSector && (
          <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
            Run sector: {runSector}
          </span>
        )}
      </div>

      {starError && <div className="alert alert-error">{starError}</div>}
      {watchlistSymbols === null && (
        <div className="alert alert-warning">Watchlist could not be loaded. Stars are disabled.</div>
      )}

      <TodaySummary
        universe={universe}
        candidates={candidates}
        sectorId={sectorId}
        runSector={runSector}
        query={query}
      />

      {filtered.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            {todayFilterEmptyMessage({
              sectorId,
              sessionId,
              directionId,
              setupId,
              query,
            })}
          </div>
        </div>
      ) : (
        <div className="picks-list">
          <div className="picks-header" aria-hidden="true">
            <span>Star</span>
            <span>Ticker</span>
            <span>Side</span>
            <span>Edge</span>
            <span>Score</span>
            <span>Gap</span>
            <span>Catalyst</span>
            <span>Risk</span>
          </div>
          {filtered.map((candidate) => {
            const score = displayScore(candidate);
            const side = candidate.direction
              ? formatSideChip(candidate.direction)
              : null;
            const gap = displayGapPct(candidate);
            const risk = riskChipText(candidate, score);
            const catalyst = candidate.catalyst_summary?.trim() || "—";

            return (
              <div
                key={`${candidate.research_run_id}-${candidate.ticker}-${candidate.agent_name}`}
                id={
                  anchorCandidates.has(candidate)
                    ? pickRowAnchorId(candidate.ticker)
                    : undefined
                }
                className="pick-row"
              >
                <span className="pick-star">
                  <StarButton
                    symbol={candidate.ticker}
                    starred={isStarred(candidate.ticker)}
                    disabled={watchlistSymbols === null}
                    disabledReason="Watchlist unavailable"
                    onPreview={(starred) => setStarred(candidate.ticker, starred)}
                    onCommit={(starred) => setStarred(candidate.ticker, starred)}
                    onError={setStarError}
                  />
                </span>
                <Link href={tickerHref(candidate.ticker)} className="pick-ticker">
                  {candidate.ticker}
                </Link>
                <span className="pick-side">
                  {side ? (
                    <span className={`side-chip ${sideChipClass(side)}`}>{side}</span>
                  ) : (
                    <span style={{ color: "var(--text-dim)" }}>—</span>
                  )}
                </span>
                <span className="pick-edge">
                  <EdgeBadge score={candidate.edge_score} posture={candidate.edge_posture} />
                </span>
                <span className="score-cell">
                  <span className="score-bar" aria-hidden="true">
                    <span
                      className={`score-bar-fill ${scoreBandClass(score)}`}
                      style={{ width: `${score ?? 0}%` }}
                    />
                  </span>
                  <span className="score-value">{score ?? "—"}</span>
                </span>
                <span className="gap-cell">{formatGapPct(gap)}</span>
                <span className="catalyst-cell" title={catalyst}>
                  <CatalystAgeChip pick={candidate} />
                  {catalyst}
                </span>
                <span className="pick-risk">
                  {risk ? (
                    <span className="risk-chip" title={candidate.why_not_to_trade ?? risk}>
                      {risk}
                    </span>
                  ) : (
                    <span style={{ color: "var(--text-dim)" }}>—</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

