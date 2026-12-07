import { getQueueStatus } from "@/lib/api";
import { categorizeQueues } from "@/lib/queue-status";

export default async function QueuePage() {
  const queues = await getQueueStatus().catch(() => []);
  const queueCategories = categorizeQueues(queues);

  const totalWaiting = queues.reduce((sum, q) => sum + q.waiting, 0);
  const totalActive = queues.reduce((sum, q) => sum + q.active, 0);
  const totalCompleted = queues.reduce((sum, q) => sum + q.completed, 0);
  const totalFailed = queues.reduce((sum, q) => sum + q.failed, 0);

  return (
    <>
      <div className="card">
        <h2>Queue Status</h2>
        
        <div className="alert alert-warning">
          <strong>Research-Only Mode:</strong> These queues process research jobs only.
          No trade execution or external alert jobs will be enqueued.
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: "16px", marginBottom: "16px" }}>Overall Metrics</h3>
        
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
          <div className="stat">
            <div className="stat-label">Waiting</div>
            <div className="stat-value">{totalWaiting}</div>
          </div>
          
          <div className="stat">
            <div className="stat-label">Active</div>
            <div className="stat-value">{totalActive}</div>
          </div>
          
          <div className="stat">
            <div className="stat-label">Completed</div>
            <div className="stat-value">{totalCompleted}</div>
          </div>
          
          <div className="stat">
            <div className="stat-label">Failed</div>
            <div className="stat-value" style={{ color: totalFailed > 0 ? "#d32f2f" : undefined }}>
              {totalFailed}
            </div>
          </div>
        </div>
      </div>

      {queues.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            Unable to fetch queue status. Please ensure the API is running.
          </div>
        </div>
      ) : (
        <>
          {Object.entries(queueCategories).map(([category, categoryQueues]) => (
            categoryQueues.length > 0 && (
              <div key={category} className="card">
                <h3 style={{ fontSize: "16px", marginBottom: "12px", textTransform: "capitalize" }}>
                  {category} Queues
                </h3>
                
                <table className="table">
                  <thead>
                    <tr>
                      <th>Queue Name</th>
                      <th>Waiting</th>
                      <th>Active</th>
                      <th>Completed</th>
                      <th>Failed</th>
                      <th>Delayed</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categoryQueues.map((queue) => (
                      <tr key={queue.queue_name}>
                        <td><code>{queue.queue_name}</code></td>
                        <td>{queue.waiting}</td>
                        <td>{queue.active}</td>
                        <td>{queue.completed}</td>
                        <td style={{ color: queue.failed > 0 ? "#d32f2f" : undefined }}>
                          {queue.failed}
                        </td>
                        <td>{queue.delayed ?? 0}</td>
                        <td>
                          <span className={`badge ${queue.paused ? "badge-warning" : "badge-success"}`}>
                            {queue.paused ? "Paused" : "Active"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ))}
        </>
      )}
    </>
  );
}
