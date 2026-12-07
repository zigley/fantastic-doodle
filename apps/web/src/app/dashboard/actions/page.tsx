import { getLatestResearchRun } from "@/lib/api";
import { ActionsClient } from "./actions-client";

export default async function ActionsPage() {
  const latestRun = await getLatestResearchRun();

  if (!latestRun) {
    return (
      <div className="card">
        <h2>Research Actions</h2>
        
        <div className="alert alert-error">
          <strong>No Research Runs Available</strong>
          <p style={{ marginTop: "8px" }}>
            No research runs found. Please create a research run first before triggering actions.
          </p>
        </div>
      </div>
    );
  }

  return <ActionsClient runId={latestRun.id} />;
}
