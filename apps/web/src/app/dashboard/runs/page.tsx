import Link from "next/link";
import { listResearchRuns } from "@/lib/api";
import { NewRunButton } from "./NewRunButton";

export default async function RunsPage() {
  const runs = await listResearchRuns(50).catch(() => []);

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <h2>Research Runs</h2>
        <NewRunButton />
      </div>
      
      {runs.length === 0 ? (
        <div className="empty-state">
          No research runs found. Click "New Research Run" to create one.
        </div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Started</th>
              <th>Finished</th>
              <th>Status</th>
              <th>Sector</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td style={{ fontFamily: "monospace", fontSize: "13px" }}>
                  {run.id.slice(0, 8)}...
                </td>
                <td>{new Date(run.started_at_utc).toLocaleString()}</td>
                <td>
                  {run.finished_at_utc
                    ? new Date(run.finished_at_utc).toLocaleString()
                    : "—"}
                </td>
                <td>
                  <span className={`badge ${run.finished_at_utc ? "badge-success" : "badge-info"}`}>
                    {run.status}
                  </span>
                </td>
                <td>{run.sector || "—"}</td>
                <td>
                  <Link
                    href={`/dashboard/runs/${run.id}`}
                    className="button button-secondary"
                    style={{ padding: "4px 12px", fontSize: "13px" }}
                  >
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
