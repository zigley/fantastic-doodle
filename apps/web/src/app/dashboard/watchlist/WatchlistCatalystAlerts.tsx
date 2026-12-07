import Link from "next/link";
import type { WatchlistCatalystAlert } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";

function reasonLabel(reason: WatchlistCatalystAlert["reason"]): string {
  switch (reason) {
    case "new_setup":
      return "New setup";
    case "earnings_or_news":
      return "Earnings or news";
    case "reappeared_in_picks":
      return "Reappeared in picks";
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}

function severityBadge(severity: WatchlistCatalystAlert["severity"]): string {
  switch (severity) {
    case "warning":
      return "badge badge-warning";
    case "info":
      return "badge badge-info";
    default: {
      const exhaustive: never = severity;
      return exhaustive;
    }
  }
}

export function WatchlistCatalystAlerts({
  items,
  loadError,
}: {
  items: WatchlistCatalystAlert[];
  loadError: boolean;
}) {
  return (
    <div className="card">
      <h3 style={{ fontSize: "16px", marginBottom: "8px" }}>Repeat catalysts</h3>
      <p className="watchlist-note">
        Starred tickers are checked when a new scan records a fresh setup, an earnings or news
        catalyst, or a later-session reappearance. These stay on the dashboard. Nothing is emailed
        or texted.
      </p>
      {loadError ? (
        <div className="alert alert-error">Repeat-catalyst alerts could not be loaded.</div>
      ) : items.length === 0 ? (
        <div className="empty-state">No repeat-catalyst alerts yet.</div>
      ) : (
        <ul className="watchlist">
          {items.map((alert) => (
            <li key={alert.id} className="watchlist-alert">
              <div className="watchlist-alert-head">
                <Link href={tickerHref(alert.symbol)} className="watchlist-symbol">
                  {alert.symbol}
                </Link>
                <span className={severityBadge(alert.severity)}>{reasonLabel(alert.reason)}</span>
                <time className="watchlist-time" dateTime={alert.session_date_et}>
                  Session {alert.session_date_et} ET
                </time>
              </div>
              <p className="watchlist-alert-message">{alert.message}</p>
              {alert.research_run_id ? (
                <Link href={`/dashboard/runs/${alert.research_run_id}`}>Open research run</Link>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
