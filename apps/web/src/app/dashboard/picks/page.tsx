import Link from "next/link";
import { listPastPicks } from "@/lib/api";
import { toMountainTime } from "@/lib/past-picks";
import { PastPicksClient } from "./PastPicksClient";

export default async function PastPicksPage() {
  const data = await listPastPicks(50).catch(() => null);

  if (data === null) {
    return (
      <div className="card">
        <h2>Past picks</h2>
        <div className="alert alert-error">
          Could not load past picks from the API. Check that the API is running
          and try again.
        </div>
      </div>
    );
  }

  const { items, summary, data_notes, as_of_utc } = data;

  return (
    <>
      <div className="today-meta">
        <span>
          <span className="status-dot" />
          <strong>Past picks</strong> research-only mark-to-market
        </span>
        <span>
          <strong>As of</strong> {toMountainTime(as_of_utc)} MT
        </span>
        <span>
          <Link href="/dashboard/actions" className="button button-secondary">
            Run research
          </Link>
        </span>
      </div>

      <details className="glossary-details">
        <summary>How these numbers are measured</summary>
        <div className="glossary-body">
          {data_notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      </details>

      <PastPicksClient items={items} summary={summary} />
    </>
  );
}
