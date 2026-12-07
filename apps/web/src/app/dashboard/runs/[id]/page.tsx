import Link from "next/link";
import { listCandidates } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";
import { notFound } from "next/navigation";
import { NotifyButton } from "./NotifyButton";

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function RunDetailPage({ params }: PageProps) {
  const { id } = await params;
  const candidates = await listCandidates(id).catch(() => []);

  if (!id) {
    notFound();
  }

  return (
    <>
      <div style={{ marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Link href="/dashboard/runs" className="button button-secondary">
          ← Back to Runs
        </Link>
        <NotifyButton runId={id} />
      </div>

      <div className="card">
        <h2>Research Run Details</h2>
        
        <div className="stat-label">Run ID</div>
        <div style={{ fontFamily: "monospace", fontSize: "14px", marginBottom: "20px" }}>
          {id}
        </div>
        
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          <div className="stat">
            <div className="stat-label">Total Candidates</div>
            <div className="stat-value">{candidates.length}</div>
          </div>
          
          <div className="stat">
            <div className="stat-label">Unique Tickers</div>
            <div className="stat-value">
              {new Set(candidates.map(c => c.ticker)).size}
            </div>
          </div>
          
          <div className="stat">
            <div className="stat-label">Fixture Provider</div>
            <div className="stat-value">
              {candidates.filter(c => c.model_provider === "fixture").length}
            </div>
          </div>
          
          <div className="stat">
            <div className="stat-label">With Confidence</div>
            <div className="stat-value">
              {candidates.filter(c => c.confidence_score != null).length}
            </div>
          </div>
        </div>
      </div>

      {candidates.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            No candidates found for this run
          </div>
        </div>
      ) : (
        <>
          <div className="card">
            <h2>Candidate Reports</h2>
            
            <table className="table">
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Sector</th>
                  <th>Agent</th>
                  <th>Provider</th>
                  <th>Prompt</th>
                  <th>Confidence</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((candidate) => (
                  <tr key={`${candidate.research_run_id}-${candidate.ticker}-${candidate.agent_name}-${candidate.created_at_utc}`}>
                    <td>
                      <Link href={tickerHref(candidate.ticker)} style={{ fontWeight: 600 }}>
                        {candidate.ticker}
                      </Link>
                    </td>
                    <td>{candidate.sector || "—"}</td>
                    <td>{candidate.agent_name}</td>
                    <td>{candidate.model_provider}</td>
                    <td>{candidate.prompt_version}</td>
                    <td>{candidate.confidence_score ?? "—"}</td>
                    <td style={{ fontSize: "13px" }}>
                      {new Date(candidate.created_at_utc).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h2>Agent Summary</h2>
            
            <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
              <div className="stat">
                <div className="stat-label">Sector Scout</div>
                <div className="stat-value">
                  {candidates.filter(c => c.agent_name === "sector_scout").length}
                </div>
              </div>
              
              <div className="stat">
                <div className="stat-label">Other Agents</div>
                <div className="stat-value">
                  {candidates.filter(c => c.agent_name !== "sector_scout").length}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
