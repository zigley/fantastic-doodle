"use client";

import { useState } from "react";
import type { PaperEquityPoint, PaperHorizon, PaperPerformance } from "@/lib/api";
import { formatHitRate, formatSignedPct, formatUsd, returnClass } from "@/lib/analytics-format";

type HorizonId = "d5" | "d1";

function EquityChart({
  points,
  notional,
}: {
  points: PaperEquityPoint[];
  notional: number;
}) {
  const series = [{ date_et: "start", cumulative_pnl: 0, equity: notional }, ...points];
  const width = 800;
  const height = 220;
  const pad = 18;
  const equities = series.map((point) => point.equity);
  const min = Math.min(...equities);
  const max = Math.max(...equities);
  const span = max - min || 1;
  const coords = series.map((point, index) => {
    const x = pad + (index / Math.max(series.length - 1, 1)) * (width - pad * 2);
    const y = pad + (1 - (point.equity - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const end = series[series.length - 1]?.equity ?? notional;
  const stroke = end >= notional ? "var(--long)" : "var(--short)";
  const baseline = pad + (1 - (notional - min) / span) * (height - pad * 2);

  return (
    <svg
      className="equity-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Paper equity curve from $${notional.toFixed(0)} to $${end.toFixed(0)}`}
    >
      <line
        x1={pad}
        x2={width - pad}
        y1={baseline}
        y2={baseline}
        stroke="var(--border-strong)"
        strokeDasharray="4 4"
      />
      <polyline fill="none" stroke={stroke} strokeWidth="2.5" points={coords.join(" ")} />
    </svg>
  );
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="scorecard-metric">
      <span className="metric-label">{label}</span>
      <span className={`metric-value ${className ?? ""}`}>{value}</span>
    </div>
  );
}

function HorizonStats({ horizon, notional }: { horizon: PaperHorizon; notional: number }) {
  if (horizon.trade_count === 0) {
    return (
      <div className="empty-state">
        No graded exits for this horizon yet. Day-5 needs five sessions after entry.
      </div>
    );
  }

  return (
    <>
      <div className="scorecard-metrics">
        <Stat label="Total P&L" value={formatUsd(horizon.total_pnl)} className={returnClass(horizon.total_pnl)} />
        <Stat
          label="Total return"
          value={formatSignedPct(horizon.total_return_pct)}
          className={returnClass(horizon.total_return_pct)}
        />
        <Stat label="Win rate" value={formatHitRate(horizon.win_rate)} />
        <Stat label="Avg win" value={formatUsd(horizon.avg_win)} className="return-up" />
        <Stat label="Avg loss" value={formatUsd(horizon.avg_loss)} className="return-down" />
        <Stat
          label="Max drawdown"
          value={
            horizon.max_drawdown === null
              ? "—"
              : `${formatUsd(-horizon.max_drawdown)} (${formatHitRate(horizon.max_drawdown_pct)})`
          }
          className="return-down"
        />
      </div>
      <EquityChart points={horizon.points} notional={notional} />
      {horizon.points.length > 0 ? (
        <p className="analytics-note">
          {horizon.points[0]?.date_et} to {horizon.points[horizon.points.length - 1]?.date_et} ET
        </p>
      ) : null}
      <p className="analytics-note">
        {horizon.trade_count} paper positions. Total return is P&L divided by capital deployed
        ({horizon.trade_count} × ${notional.toFixed(0)}). Drawdown is the peak-to-trough drop of
        cumulative realized P&L from a ${notional.toFixed(0)} reference.
      </p>
    </>
  );
}

export function PerformanceView({ data }: { data: PaperPerformance }) {
  const [horizon, setHorizon] = useState<HorizonId>("d5");
  const selected = horizon === "d5" ? data.d5 : data.d1;

  return (
    <>
      <div className="scorecard-toggle">
        <button type="button" className={horizon === "d5" ? "active" : ""} onClick={() => setHorizon("d5")}>
          Day 5
        </button>
        <button type="button" className={horizon === "d1" ? "active" : ""} onClick={() => setHorizon("d1")}>
          Day 1
        </button>
      </div>
      <HorizonStats horizon={selected} notional={data.notional} />
    </>
  );
}
