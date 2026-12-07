"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { PickPerformance, PickPerformanceSummary } from "@mrd/schemas";
import { tickerHref } from "@/lib/ticker-href";
import {
  OUTCOME_FILTERS,
  SIDE_FILTERS,
  emptyFilterCopy,
  formatClassification,
  formatPct,
  formatPrice,
  formatTouched,
  matchesPastPickFilters,
  outcomeBadgeClass,
  pickSide,
  pickSideChipClass,
  formatPickSide,
  returnClassName,
  toCompactMountainTime,
  uniqueSectors,
  type OutcomeFilterId,
  type SideFilterId,
} from "@/lib/past-picks";

export function PastPicksClient({
  items,
  summary,
}: {
  items: PickPerformance[];
  summary: PickPerformanceSummary;
}) {
  const [outcomeId, setOutcomeId] = useState<OutcomeFilterId>("all");
  const [sideId, setSideId] = useState<SideFilterId>("all");
  const [sector, setSector] = useState<string | null>(null);
  const sectors = useMemo(() => uniqueSectors(items), [items]);

  const filtered = useMemo(
    () =>
      items.filter((pick) =>
        matchesPastPickFilters(pick, { outcomeId, sideId, sector }),
      ),
    [items, outcomeId, sideId, sector],
  );

  return (
    <>
      <div className="today-toolbar">
        <div className="chip-row">
          <span className="chip-label">Outcome</span>
          {OUTCOME_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`chip${outcomeId === filter.id ? " active" : ""}`}
              onClick={() => setOutcomeId(filter.id)}
              aria-pressed={outcomeId === filter.id}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="chip-row">
          <span className="chip-label">Side</span>
          {SIDE_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`chip${sideId === filter.id ? " active" : ""}`}
              onClick={() => setSideId(filter.id)}
              aria-pressed={sideId === filter.id}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {sectors.length > 0 ? (
          <div className="chip-row">
            <span className="chip-label">Sector</span>
            <button
              type="button"
              className={`chip${sector === null ? " active" : ""}`}
              onClick={() => setSector(null)}
              aria-pressed={sector === null}
            >
              All
            </button>
            {sectors.map((name) => (
              <button
                key={name}
                type="button"
                className={`chip${sector === name ? " active" : ""}`}
                onClick={() => setSector(name)}
                aria-pressed={sector === name}
              >
                {name}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="today-meta">
        <span>
          <strong>Plans</strong> {summary.plan_count}
        </span>
        <span>
          <strong>Measured</strong> {summary.measured_count}
        </span>
        <span>
          <strong>Insufficient</strong> {summary.insufficient_evidence_count}
        </span>
        <span>
          <strong>No trade</strong> {summary.no_trade_count}
        </span>
        <span>
          <strong>Avg measured</strong>{" "}
          <span className={returnClassName(summary.average_measured_return_pct)}>
            {formatPct(summary.average_measured_return_pct)}
          </span>
        </span>
        <span>
          Showing {filtered.length} of {items.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            {emptyFilterCopy({
              outcomeId,
              sideId,
              sector,
              totalCount: items.length,
            })}
          </div>
        </div>
      ) : (
        <div className="picks-list past-picks-list">
          <div className="picks-header" aria-hidden="true">
            <span>Ticker</span>
            <span>Side</span>
            <span>Outcome</span>
            <span>Return</span>
            <span>Last</span>
            <span>Sess</span>
            <span className="past-pick-hide-narrow">T1</span>
            <span className="past-pick-hide-narrow">Stop</span>
            <span>Plan</span>
          </div>
          {filtered.map((pick) => {
            const side = pickSide(pick.classification);
            return (
              <div
                key={pick.trade_plan_id}
                className="pick-row past-pick-row"
                title={pick.outcome_reason}
              >
                <span className="past-pick-ticker-cell">
                  <Link href={tickerHref(pick.ticker)} className="pick-ticker">
                    {pick.ticker}
                  </Link>
                  <span className="past-pick-sector">
                    {pick.sector ?? formatClassification(pick.classification)}
                  </span>
                </span>
                <span className="pick-side">
                  <span className={`side-chip ${pickSideChipClass(side)}`}>
                    {formatPickSide(side)}
                  </span>
                </span>
                <span className="past-pick-outcome">
                  <span className={`badge ${outcomeBadgeClass(pick.outcome_status)}`}>
                    {pick.outcome_status === "INSUFFICIENT_EVIDENCE"
                      ? "Insufficient"
                      : pick.outcome_status === "NO_TRADE"
                        ? "No trade"
                        : "Measured"}
                  </span>
                </span>
                <span className={`past-pick-return ${returnClassName(pick.return_pct)}`}>
                  {formatPct(pick.return_pct)}
                </span>
                <span className="past-pick-last">{formatPrice(pick.last_close)}</span>
                <span className="past-pick-sessions">
                  {pick.sessions_observed === null ? "—" : pick.sessions_observed}
                </span>
                <span className="past-pick-hide-narrow">
                  {formatTouched(pick.target1_touched)}
                </span>
                <span className="past-pick-hide-narrow">
                  {formatTouched(pick.stop_touched)}
                </span>
                <span className="past-pick-time">
                  {toCompactMountainTime(pick.plan_created_at_utc)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
