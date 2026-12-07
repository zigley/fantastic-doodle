"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CandidateReport, RunUniverse } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";
import {
  formatSkipReason,
  researchedListState,
  summarizeResearchedRows,
} from "@/lib/today-researched";
import { matchesPickSearch } from "@/lib/today-filters";
import { SECTOR_FILTERS, scoreBandClass, type SectorFilterId } from "@/lib/today-picks";

type TodaySummaryProps = {
  universe: RunUniverse | null;
  /** All visible (non-fixture) candidates for the run — not sector-filtered. */
  candidates: CandidateReport[];
  sectorId: SectorFilterId;
  runSector: string | null;
  /** Same text search as the picks list. Empty shows every researched row. */
  query: string;
};

function sectorLabel(sectorId: SectorFilterId): string | null {
  const filter = SECTOR_FILTERS.find((item) => item.id === sectorId);
  return filter && filter.match ? filter.label : null;
}

/**
 * "Stocks researched (N)" disclosure. Collapsed by default (native
 * details/summary). Rows render only while open so a ~300-name universe
 * costs nothing until the user asks for it.
 */
export function TodaySummary({
  universe,
  candidates,
  sectorId,
  runSector,
  query,
}: TodaySummaryProps) {
  const [open, setOpen] = useState(false);

  const state = useMemo(
    () => researchedListState(universe, candidates, sectorId),
    [universe, candidates, sectorId],
  );
  const visibleRows = useMemo(() => {
    if (state.kind !== "rows") {
      return [];
    }
    return state.rows.filter((row) => matchesPickSearch(row.ticker, row.companyName, query));
  }, [query, state]);

  const counts = state.kind === "rows" ? summarizeResearchedRows(visibleRows) : null;
  const countLabel = counts ? String(counts.total) : "—";
  const filterLabel = sectorLabel(sectorId);

  return (
    <details
      className="researched-details"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="researched-title">Stocks researched ({countLabel})</span>
        {counts && (
          <span className="researched-meta">
            {counts.picked} picked · {counts.passed} passed
            {filterLabel ? ` · ${filterLabel}` : ""}
          </span>
        )}
      </summary>

      {open && (
        <div className="researched-body">
          {state.kind === "unavailable" && (
            <div className="researched-empty">
              Scanned list could not be loaded from the API for this run.
            </div>
          )}
          {state.kind === "not_stored" && (
            <div className="researched-empty">Scanned list not stored for this run yet.</div>
          )}
          {state.kind === "rows" && visibleRows.length === 0 && (
            <div className="researched-empty">
              {query.trim().length > 0
                ? `No researched names match "${query.trim()}".`
                : `No stocks researched for ${filterLabel ?? "this filter"} in this run${
                    runSector ? ` (run sector: ${runSector})` : ""
                  }. Try All.`}
            </div>
          )}
          {state.kind === "rows" && visibleRows.length > 0 && (
            <div
              className="researched-scroll"
              role="region"
              aria-label="Stocks researched in this run"
              tabIndex={0}
            >
              <div className="researched-row researched-header" aria-hidden="true">
                <span>Ticker</span>
                <span className="researched-col-name">Company</span>
                <span>Status</span>
                <span>Score</span>
                <span>Reason</span>
              </div>
              <ul className="researched-list">
                {visibleRows.map((row) => {
                  const picked = row.status === "PICKED";
                  const reason = formatSkipReason(row.reason);
                  return (
                    <li
                      key={row.ticker}
                      className={`researched-row${picked ? " is-picked" : ""}`}
                    >
                      <span className="researched-ticker">
                        <Link href={tickerHref(row.ticker)} title={`View ${row.ticker} details`}>
                          {row.ticker}
                        </Link>
                      </span>
                      <span className="researched-col-name researched-name" title={row.companyName ?? undefined}>
                        {row.companyName ?? "—"}
                      </span>
                      <span>
                        <span
                          className={`side-chip ${picked ? "researched-picked" : "researched-passed"}`}
                        >
                          {row.status}
                        </span>
                      </span>
                      <span className="researched-score">
                        {row.score === null ? (
                          <span className="researched-dim">—</span>
                        ) : (
                          <>
                            <span
                              className={`researched-score-dot ${scoreBandClass(row.score)}`}
                              aria-hidden="true"
                            />
                            {row.score}
                          </>
                        )}
                      </span>
                      <span className="researched-reason" title={reason ?? undefined}>
                        {reason ?? <span className="researched-dim">—</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </details>
  );
}
