import Link from "next/link";
import { getAlerts, getWatchlistCatalystAlerts } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";
import { WatchlistCatalystAlerts } from "../watchlist/WatchlistCatalystAlerts";

export default async function AlertsPage() {
  const [alerts, catalystAlerts] = await Promise.all([
    getAlerts().catch(() => []),
    getWatchlistCatalystAlerts().catch(() => null),
  ]);

  const pendingAlerts = alerts.filter(
    (a) => a.delivery_status === "queued" || a.delivery_status === "failed",
  );
  const suppressedAlerts = alerts.filter(
    (a) => a.delivery_status === "suppressed_by_kill_switch",
  );
  const deliveredAlerts = alerts.filter((a) => a.delivery_status === "delivered");
  const dryRunAlerts = alerts.filter((a) => a.delivery_status === "dry_run");

  const criticalAlerts = alerts.filter((a) => a.severity === "critical");
  const warningAlerts = alerts.filter((a) => a.severity === "warning");

  function getSeverityColor(severity: string) {
    switch (severity) {
      case "critical":
        return "#d32f2f";
      case "warning":
        return "#f57c00";
      case "info":
      default:
        return "#1976d2";
    }
  }

  function getStatusBadge(status: string) {
    const badges = {
      queued: "badge-info",
      suppressed_by_kill_switch: "badge-warning",
      delivered: "badge-success",
      failed: "badge-error",
      dry_run: "badge-secondary",
    };
    return badges[status as keyof typeof badges] || "badge-secondary";
  }

  function formatStatus(status: string) {
    return status
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  return (
    <>
      <WatchlistCatalystAlerts
        items={catalystAlerts?.items ?? []}
        loadError={catalystAlerts === null}
      />

      <div className="card">
        <h2>Alerts</h2>

        <div className="alert alert-info">
          <strong>Alert System:</strong> Alerts are always persisted to the
          database. External delivery (webhook/telegram/smtp) only occurs when{" "}
          <code>KILL_SWITCH_ALERTS=false</code>.
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: "16px", marginBottom: "16px" }}>
          Alert Metrics
        </h3>

        <div
          className="grid"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}
        >
          <div className="stat">
            <div className="stat-label">Total Alerts</div>
            <div className="stat-value">{alerts.length}</div>
          </div>

          <div className="stat">
            <div className="stat-label">Pending</div>
            <div
              className="stat-value"
              style={{
                color: pendingAlerts.length > 0 ? "#f57c00" : undefined,
              }}
            >
              {pendingAlerts.length}
            </div>
          </div>

          <div className="stat">
            <div className="stat-label">Suppressed</div>
            <div className="stat-value">{suppressedAlerts.length}</div>
          </div>

          <div className="stat">
            <div className="stat-label">Critical</div>
            <div
              className="stat-value"
              style={{
                color: criticalAlerts.length > 0 ? "#d32f2f" : undefined,
              }}
            >
              {criticalAlerts.length}
            </div>
          </div>

          <div className="stat">
            <div className="stat-label">Warning</div>
            <div
              className="stat-value"
              style={{
                color: warningAlerts.length > 0 ? "#f57c00" : undefined,
              }}
            >
              {warningAlerts.length}
            </div>
          </div>

          <div className="stat">
            <div className="stat-label">Delivered</div>
            <div className="stat-value">{deliveredAlerts.length}</div>
          </div>

          <div className="stat">
            <div className="stat-label">Dry run</div>
            <div className="stat-value">{dryRunAlerts.length}</div>
          </div>
        </div>
      </div>

      {alerts.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            No alerts found. Alerts will appear here when research runs complete
            or significant events occur.
          </div>
        </div>
      ) : (
        <div className="card">
          <h3 style={{ fontSize: "16px", marginBottom: "12px" }}>
            Recent Alerts
          </h3>

          <table className="table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Severity</th>
                <th>Message</th>
                <th>Ticker</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {alerts.map((alert) => (
                <tr key={alert.id}>
                  <td>
                    <code style={{ fontSize: "12px" }}>
                      {alert.alert_type}
                    </code>
                  </td>
                  <td>
                    <span
                      style={{
                        color: getSeverityColor(alert.severity),
                        fontWeight: 500,
                      }}
                    >
                      {alert.severity}
                    </span>
                  </td>
                  <td
                    style={{
                      maxWidth: "400px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {alert.message}
                  </td>
                  <td>
                    {alert.ticker ? (
                      <Link href={tickerHref(alert.ticker)}>
                        <code>{alert.ticker}</code>
                      </Link>
                    ) : (
                      <span style={{ color: "#999" }}>—</span>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${getStatusBadge(alert.delivery_status)}`}>
                      {formatStatus(alert.delivery_status)}
                    </span>
                    {alert.delivery_status === "failed" && alert.failure_reason && (
                      <div
                        style={{
                          fontSize: "11px",
                          color: "#d32f2f",
                          marginTop: "4px",
                        }}
                      >
                        {alert.failure_reason}
                      </div>
                    )}
                  </td>
                  <td style={{ fontSize: "12px", color: "#666" }}>
                    {new Date(alert.created_at_utc).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pendingAlerts.length > 0 && (
        <div className="card">
          <div className="alert alert-warning">
            <strong>Pending Alerts:</strong> {pendingAlerts.length} alert(s)
            failed delivery or are queued. Check the{" "}
            <code>ALERT_WEBHOOK_URL</code> configuration and webhook endpoint
            availability.
          </div>
        </div>
      )}
    </>
  );
}
