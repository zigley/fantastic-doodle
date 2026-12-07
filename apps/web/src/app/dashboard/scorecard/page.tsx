import Link from "next/link";
import { getSetupScorecard, type SetupScorecard } from "@/lib/api";
import { SetupScorecardTable } from "./SetupScorecardTable";

function parseRollingDays(value: string | string[] | undefined): number | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
    return null;
  }
  return parsed;
}

export default async function ScorecardPage({
  searchParams,
}: {
  searchParams: Promise<{ rolling_days?: string | string[] }>;
}) {
  const params = await searchParams;
  const rollingDays = parseRollingDays(params.rolling_days);
  let data: SetupScorecard | null = null;
  let failed = false;
  try {
    data = await getSetupScorecard(rollingDays ?? undefined);
  } catch {
    failed = true;
  }

  const empty = !failed && (data === null || data.items.length === 0);

  return (
    <div className="card">
      <div className="scorecard-header">
        <div>
          <h2 style={{ marginBottom: 4 }}>Setup scorecard</h2>
          <p className="analytics-note">
            Every graded setup and direction. Green rows have a historical edge. Red rows have
            lost. A short that falls counts as a hit.{" "}
            <Link href="/dashboard/performance">Paper equity curve</Link>
          </p>
        </div>
        <div className="scorecard-toggle">
          <Link href="/dashboard/scorecard" className={rollingDays === null ? "active" : ""}>
            All
          </Link>
          <Link href="/dashboard/scorecard?rolling_days=30" className={rollingDays === 30 ? "active" : ""}>
            30d
          </Link>
          <Link href="/dashboard/scorecard?rolling_days=60" className={rollingDays === 60 ? "active" : ""}>
            60d
          </Link>
        </div>
      </div>

      {failed ? (
        <div className="empty-state">Could not load the setup scorecard. The research API did not respond.</div>
      ) : empty ? (
        <div className="empty-state">
          No graded picks yet. Picks are graded nightly after the session. Hit rates and the equity
          curve will show up once that run has rows.
        </div>
      ) : (
        <>
          <p className="analytics-note">
            Edge score is (hit rate − 50) + average return. Day 5 is used only when at least{" "}
            {data?.min_sample ?? 5} picks have a day-5 exit. Otherwise day 1 is used. A smaller
            sample stays thin and is not treated as an edge. Open a row for the picks behind it.
          </p>
          <SetupScorecardTable rows={data?.items ?? []} rollingDays={rollingDays} />
        </>
      )}
    </div>
  );
}
