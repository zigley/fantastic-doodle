import Link from "next/link";
import { getSetupPicks, type SetupPicks } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";
import {
  directionChipClass,
  formatDirectionLabel,
  formatEtDate,
  formatSetupLabel,
  formatSignedPct,
  returnClass,
} from "@/lib/analytics-format";

function first(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? "";
}

function parseRollingDays(value: string | string[] | undefined): number | null {
  const raw = first(value);
  if (!raw) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
    return null;
  }
  return parsed;
}

function riskExitLabel(reason: "stop" | "max_hold" | null | undefined): string {
  if (reason === "stop") {
    return "Stopped out";
  }
  if (reason === "max_hold") {
    return "Held to day 5";
  }
  return "";
}

function hitLabel(hit: boolean | null): string {
  if (hit === null) {
    return "—";
  }
  return hit ? "Hit" : "Miss";
}

export default async function SetupPicksPage({
  searchParams,
}: {
  searchParams: Promise<{
    setup_type?: string | string[];
    direction?: string | string[];
    rolling_days?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const setupType = first(params.setup_type);
  const direction = first(params.direction);
  const rollingDays = parseRollingDays(params.rolling_days);
  const backHref =
    rollingDays === null ? "/dashboard/scorecard" : `/dashboard/scorecard?rolling_days=${rollingDays}`;

  if (!setupType || !direction) {
    return (
      <div className="card">
        <h2>Setup picks</h2>
        <div className="empty-state">
          Choose a setup from the <Link href="/dashboard/scorecard">scorecard</Link>.
        </div>
      </div>
    );
  }

  let data: SetupPicks | null = null;
  let failed = false;
  try {
    data = await getSetupPicks({
      setupType,
      direction,
      rollingDays: rollingDays ?? undefined,
    });
  } catch {
    failed = true;
  }

  return (
    <div className="card">
      <p className="analytics-note">
        <Link href={backHref}>Setup scorecard</Link>
      </p>
      <h2 style={{ marginBottom: 6 }}>
        {formatSetupLabel(setupType)}{" "}
        <span className={`side-chip ${directionChipClass(direction)}`}>
          {formatDirectionLabel(direction)}
        </span>
      </h2>
      <p className="analytics-note">
        Graded picks for this setup and direction. Returns are already direction-adjusted. Risk exit is the optional trailing-stop exit (a risk control, not a
        trade). It stays blank for older picks and when the guard is off.
      </p>

      {failed ? (
        <div className="empty-state">Could not load picks for this setup.</div>
      ) : data === null || data.items.length === 0 ? (
        <div className="empty-state">No graded picks for this setup yet.</div>
      ) : (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Ticker</th>
                <th>Report</th>
                <th>Entry</th>
                <th>Day 1</th>
                <th>Day 5</th>
                <th>Risk exit</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((pick) => (
                <tr key={pick.id}>
                  <td>
                    <Link href={tickerHref(pick.ticker)} className="pick-ticker">
                      {pick.ticker}
                    </Link>
                  </td>
                  <td>{formatEtDate(pick.report_date_utc)}</td>
                  <td>
                    {pick.entry_price === null ? "—" : `$${pick.entry_price.toFixed(2)}`}
                    <div className="analytics-note">{formatEtDate(pick.entry_date_utc)}</div>
                  </td>
                  <td className={returnClass(pick.day1_return_pct)}>
                    {formatSignedPct(pick.day1_return_pct)}
                    <div className="analytics-note">{hitLabel(pick.day1_hit)}</div>
                  </td>
                  <td className={returnClass(pick.day5_return_pct)}>
                    {formatSignedPct(pick.day5_return_pct)}
                    <div className="analytics-note">{hitLabel(pick.day5_hit)}</div>
                  </td>
                  <td className={returnClass(pick.risk_exit_return_pct ?? null)}>
                    {formatSignedPct(pick.risk_exit_return_pct ?? null)}
                    <div className="analytics-note">{riskExitLabel(pick.risk_exit_reason)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
