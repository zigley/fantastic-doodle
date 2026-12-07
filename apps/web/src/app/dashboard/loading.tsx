export default function DashboardLoading() {
  return (
    <>
      <div className="today-meta">
        <span className="skeleton" style={{ width: 160, height: 14 }} />
        <span className="skeleton" style={{ width: 120, height: 14 }} />
        <span className="skeleton" style={{ width: 100, height: 14 }} />
      </div>

      <div className="today-toolbar">
        <div className="chip-row">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="skeleton skeleton-chip" />
          ))}
        </div>
      </div>

      <div className="picks-list">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="skeleton skeleton-row" style={{ margin: 0, borderRadius: 0 }} />
        ))}
      </div>
    </>
  );
}
