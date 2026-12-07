import Link from "next/link";
import { getPaperPerformance, type PaperPerformance } from "@/lib/api";
import { PerformanceView } from "./PerformanceView";

export default async function PerformancePage() {
  let data: PaperPerformance | null = null;
  let failed = false;
  try {
    data = await getPaperPerformance();
  } catch {
    failed = true;
  }

  const empty =
    !failed &&
    (data === null || (data.d1.trade_count === 0 && data.d5.trade_count === 0));

  return (
    <div className="card">
      <h2 style={{ marginBottom: 4 }}>Paper performance</h2>
      <p className="analytics-note">
        A flat $1,000 paper position for each graded pick, entered at the graded entry and closed
        at the day-5 exit (day 1 is the same book, marked one session out). Shorts, downside
        watches, and avoids profit when price falls. This is a research backtest. The desk does
        not place orders. <Link href="/dashboard/scorecard">Setup scorecard</Link>
      </p>

      {failed ? (
        <div className="empty-state">Could not load paper performance. The research API did not respond.</div>
      ) : empty || data === null ? (
        <div className="empty-state">
          No graded picks yet. The equity curve appears after the nightly grading run writes
          day-1 or day-5 exits.
        </div>
      ) : (
        <PerformanceView data={data} />
      )}
    </div>
  );
}
