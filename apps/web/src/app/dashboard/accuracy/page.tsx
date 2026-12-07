import Link from "next/link";
import {
  getAccuracyReport,
  getSmallGapReport,
  type AccuracyGroup,
  type AccuracyHorizon,
  type AccuracyRate,
  type AccuracyReport,
  type SmallGapBucket,
  type SmallGapDifference,
  type SmallGapReport,
  type SmallGapWindow,
} from "@/lib/api";
import { formatRateWithCi, formatSignedPct } from "@/lib/analytics-format";

function RateCell({ rate }: { rate: AccuracyRate }) {
  return <td title={rate.includesCoinFlip ? "95% range includes 50%" : undefined}>{formatRateWithCi(rate)}</td>;
}

function HorizonCells({ horizon }: { horizon: AccuracyHorizon }) {
  return (
    <>
      <RateCell rate={horizon.hit} />
      <RateCell rate={horizon.hitVsEtf} />
      <td>{formatSignedPct(horizon.avgExcessPct)}</td>
    </>
  );
}

function AccuracyRow({ group }: { group: AccuracyGroup }) {
  return (
    <tr className="setup-row">
      <td>{group.label}</td>
      <td>{group.rawRows}</td>
      <td>{group.uniquePicks}</td>
      <HorizonCells horizon={group.day1} />
      <HorizonCells horizon={group.day5} />
    </tr>
  );
}

function formatDifference(diff: SmallGapDifference): string {
  if (diff.restMinusSmallPts === null || diff.ciLowPts === null || diff.ciHighPts === null) {
    return "n/a";
  }
  const sign = (v: number) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1));
  return `${sign(diff.restMinusSmallPts)} pts (${sign(diff.ciLowPts)} to ${sign(diff.ciHighPts)})${diff.excludesZero ? "" : ", includes 0"}`;
}

function SmallGapBucketRow({ bucket }: { bucket: SmallGapBucket }) {
  return (
    <tr className="setup-row">
      <td>{bucket.label}</td>
      <td>{bucket.uniquePicks}</td>
      <RateCell rate={bucket.day1.hit} />
      <td>{formatSignedPct(bucket.day1.avgReturnPct)}</td>
      <RateCell rate={bucket.day5.hit} />
      <td>{formatSignedPct(bucket.day5.avgReturnPct)}</td>
    </tr>
  );
}

function SmallGapWindowTable({ window }: { window: SmallGapWindow }) {
  return (
    <div style={{ marginTop: 12 }}>
      <h3 style={{ marginBottom: 2 }}>{window.label}</h3>
      <p className="analytics-note">
        {window.note} {window.entryDays} entry sessions, {window.uniquePicks} unique picks
        {window.missingGap > 0 ? `, ${window.missingGap} without a logged gap yet` : ""}
        {window.suspectGap > 0 ? `, ${window.suspectGap} excluded as suspect gaps (40% or more)` : ""}.
      </p>
      <div className="table-scroll">
        <table className="table setup-table">
          <thead>
            <tr>
              <th>Bucket</th>
              <th>Unique picks</th>
              <th>D1 hit (95% range)</th>
              <th>D1 avg return</th>
              <th>D5 hit (95% range)</th>
              <th>D5 avg return</th>
            </tr>
          </thead>
          <tbody>
            <SmallGapBucketRow bucket={window.small} />
            <SmallGapBucketRow bucket={window.rest} />
            <tr className="setup-row">
              <td>Rest minus small (hit rate)</td>
              <td />
              <td colSpan={2}>{formatDifference(window.day1Difference)}</td>
              <td colSpan={2}>{formatDifference(window.day5Difference)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SmallGapSection({ report }: { report: SmallGapReport }) {
  return (
    <div style={{ marginTop: 24 }}>
      <h2 style={{ marginBottom: 4 }}>Small-gap forward test: {report.verdict}</h2>
      <p className="analytics-note">
        Read-only data collection. Small gap means the entry-day open was within {report.thresholdPct}% of the prior
        close (from the desk&apos;s stored daily bars). It changes no scoring, ranking, or pick shown. Forward window
        starts with entries on {report.forwardStartEt}; first read on or after {report.reviewFromEt} (4 weeks), window
        ends {report.windowEndEt} (6 weeks). {report.verdictReason} Hit rates use unique picks (same dedupe as above);
        the &quot;rest minus small&quot; range is a Newcombe 95% interval and assumes picks are independent.
      </p>
      <SmallGapWindowTable window={report.forward} />
      <SmallGapWindowTable window={report.inSample} />
    </div>
  );
}

export default async function AccuracyPage() {
  let report: AccuracyReport | null;
  try {
    report = await getAccuracyReport();
  } catch {
    report = null;
  }

  let smallGap: SmallGapReport | null;
  try {
    smallGap = await getSmallGapReport();
  } catch {
    smallGap = null;
  }

  if (report === null) {
    return (
      <div className="card">
        <h2>Pick accuracy</h2>
        <div className="empty-state">Could not load accuracy. The research API did not respond.</div>
      </div>
    );
  }

  return (
    <div className="card">
      <h2 style={{ marginBottom: 4 }}>Pick accuracy</h2>
      <p className="analytics-note">
        Each ticker, entry day, and side is counted once. Repeat picks from several runs are not stacked, so
        n is smaller than the graded-row count. Hit rate means the direction-adjusted return from the entry open
        to the day-1 or day-5 close is above zero. Every rate shows a 95% range (Wilson). If the range includes
        50%, it is not distinguishable from a coin flip. &quot;Vs ETF&quot; counts a pick only when it beat its
        sector ETF (SPY for OTC or a sector without an ETF) over the same window, so a rising market does not get credit. Fewer than 30
        picks is marked thin. <Link href="/dashboard/scorecard">Setup scorecard</Link>
      </p>
      <div className="table-scroll">
        <table className="table setup-table">
          <thead>
            <tr>
              <th>Sector</th>
              <th>Graded rows</th>
              <th>Unique picks</th>
              <th>D1 hit (95% range)</th>
              <th>D1 beat ETF</th>
              <th>D1 avg excess</th>
              <th>D5 hit (95% range)</th>
              <th>D5 beat ETF</th>
              <th>D5 avg excess</th>
            </tr>
          </thead>
          <tbody>
            <AccuracyRow group={report.overall} />
            {report.bySector.map((group) => (
              <AccuracyRow key={group.label} group={group} />
            ))}
          </tbody>
        </table>
      </div>
      {smallGap === null ? (
        <p className="analytics-note" style={{ marginTop: 24 }}>
          Small-gap forward test unavailable: the research API did not return it.
        </p>
      ) : (
        <SmallGapSection report={smallGap} />
      )}
    </div>
  );
}
