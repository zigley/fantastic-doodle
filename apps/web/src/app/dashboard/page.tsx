import Link from "next/link";
import {
  getHealth,
  getPickScorecard,
  getProviderStatus,
  getQueueStatus,
  getRunUniverse,
  getSetupScorecard,
  getTodayResearch,
  getWatchlist,
} from "@/lib/api";
import { attachSetupEdge } from "@/lib/setup-rank";
import {
  formatDataFeed,
  getStage,
  sortCandidatesForDisplay,
  visibleCandidates,
  visibleUniverse,
} from "@/lib/today-display";
import { TodayClient } from "./TodayClient";
import { ScorecardCard } from "@/components/ScorecardCard";

function toMountainTime(utcString: string): string {
  const date = new Date(utcString);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default async function DashboardPage() {
  const [health, today, queues, providers, watchlist] = await Promise.all([
    getHealth().catch(() => null),
    getTodayResearch().catch(() => ({ run: null, candidates: [] })),
    getQueueStatus().catch(() => []),
    getProviderStatus().catch(() => null),
    getWatchlist().then(
      (list) => list.items.map((item) => item.symbol),
      () => null,
    ),
  ]);

  const latestRun = today.run;
  const candidates = today.candidates;
  const realCandidates = visibleCandidates(candidates);
  const sortedCandidates = sortCandidatesForDisplay(realCandidates);
  const setups =
    sortedCandidates.length > 0 ? await getSetupScorecard().catch(() => null) : null;
  const rankedCandidates = attachSetupEdge(sortedCandidates, setups?.items ?? []);

  const stage = latestRun ? getStage(latestRun, queues) : null;

  // Stored universe for the displayed run. null = API failure (rendered as
  // "could not be loaded"), never a fabricated list.
  const universe = latestRun
    ? await getRunUniverse(latestRun.id).then(visibleUniverse).catch(() => null)
    : null;

  // Fetched here so the browser never calls the API directly (no CORS).
  const [scorecard30, scorecard60] = latestRun
    ? await Promise.all([
        getPickScorecard(30).catch(() => null),
        getPickScorecard(60).catch(() => null),
      ])
    : [null, null];

  return (
    <>
      <div className="today-meta">
        <span>
          <span className="status-dot" />
          <strong>Data</strong> {formatDataFeed(providers?.market_data ?? null)}
        </span>
        <span>
          <strong>AI</strong>{" "}
          {health?.implementation_phase === 2
            ? "Grok / Gemini / Hermes"
            : `Phase ${health?.implementation_phase ?? "—"}`}
        </span>
        {latestRun && (
          <>
            <span>
              <strong>Stage</strong> {stage}
            </span>
            <span>
              <strong>Started</strong> {toMountainTime(latestRun.started_at_utc)} MT
            </span>
            {latestRun.session_window && (
              <span>
                <strong>Session</strong> {latestRun.session_window}
              </span>
            )}
          </>
        )}
      </div>

      {!latestRun ? (
        <div className="card">
          <div className="empty-state">
            No active research runs.{" "}
            <Link href="/dashboard/actions">Start a new run</Link>
          </div>
        </div>
      ) : (
        <>
          {latestRun.failure_summary && (
            <div className="alert alert-warning" style={{ marginBottom: 12 }}>
              <strong>Issue</strong> — {latestRun.failure_summary}
            </div>
          )}

          <div className="section-heading">
            <h2>
              Today&apos;s picks
              <span className="section-count">{sortedCandidates.length} visible</span>
            </h2>
            <Link href={`/dashboard/runs/${latestRun.id}`}>Full run details</Link>
          </div>

          <TodayClient
            candidates={rankedCandidates}
            sessionWindow={latestRun.session_window}
            runSector={latestRun.sector}
            universe={universe}
            watchlistSymbols={watchlist}
          />

          <ScorecardCard scorecards={{ 30: scorecard30, 60: scorecard60 }} />
        </>
      )}

      <details className="glossary-details">
        <summary>Glossary</summary>
        <dl className="glossary-body">
          <div>
            <dt>Long / SHORT / SCOUT</dt>
            <dd>
              Side chips map existing directions: long → LONG, downside_watch →
              SHORT, upside_watch → SCOUT, avoid → AVOID. No invented sides.
            </dd>
          </div>
          <div>
            <dt>Catalyst</dt>
            <dd>
              Event that could move price (earnings, FDA, guidance, etc.).
            </dd>
          </div>
          <div>
            <dt>Edge rank</dt>
            <dd>
              Today&apos;s default order uses each setup&apos;s graded hit rate
              and average return. Day 5 counts only after five exits; otherwise
              day 1 is used. Original restores the confidence order. Picks stay
              visible either way.
            </dd>
          </div>
          <div>
            <dt>Score bands</dt>
            <dd>
              High ≥70 (green), mid 50–69 (amber), low &lt;50 (red). Uses
              score_total or confidence when present.
            </dd>
          </div>
          <div>
            <dt>Gap %</dt>
            <dd>
              Shown as — unless the candidate API exposes a gap field (not on
              today&apos;s summary).
            </dd>
          </div>
          <div>
            <dt>Research-only</dt>
            <dd>
              Kill switches keep this desk research-only — no live trades from
              the UI.
            </dd>
          </div>
        </dl>
      </details>

      <div className="card" style={{ padding: "12px 16px" }}>
        <div className="action-row">
          <Link href="/dashboard/picks" className="button button-secondary">
            Past picks
          </Link>
          <Link href="/dashboard/watchlist" className="button button-secondary">
            Watchlist
          </Link>
          <Link href="/dashboard/runs" className="button button-secondary">
            All runs
          </Link>
          <Link href="/dashboard/queue" className="button button-secondary">
            Queue
          </Link>
          <Link href="/dashboard/actions" className="button">
            Start research
          </Link>
        </div>
      </div>
    </>
  );
}
