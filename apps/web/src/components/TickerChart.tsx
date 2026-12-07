import { closeChartPoints } from "@/lib/ticker-chart";

type ChartBar = {
  trading_date: string;
  close: number;
  pick_marker: "entry" | "report" | null;
};

const WIDTH = 720;
const HEIGHT = 200;
const PAD = 28;

function formatClose(value: number): string {
  const digits = Math.abs(value) < 1 ? 4 : 2;
  return value.toFixed(digits);
}

export function TickerChart({ bars, label }: { bars: ChartBar[]; label: string }) {
  if (bars.length === 0) {
    return null;
  }
  const points = closeChartPoints(
    bars.map((bar) => bar.close),
    WIDTH,
    HEIGHT,
    PAD,
  );
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(" ");
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last || points.length === 0) {
    return null;
  }
  const low = Math.min(...bars.map((bar) => bar.close));
  const high = Math.max(...bars.map((bar) => bar.close));

  return (
    <figure className="ticker-chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
        <text x={PAD} y={16} className="ticker-chart-label">
          {formatClose(high)}
        </text>
        <text x={PAD} y={HEIGHT - 8} className="ticker-chart-label">
          {formatClose(low)}
        </text>
        <path d={line} className="ticker-chart-line" />
        {points.map((point, index) => {
          const bar = bars[index];
          if (!bar?.pick_marker) {
            return null;
          }
          return (
            <circle
              key={`${bar.trading_date}-${bar.pick_marker}`}
              cx={point.x}
              cy={point.y}
              r={4.5}
              className={
                bar.pick_marker === "entry" ? "ticker-marker-entry" : "ticker-marker-report"
              }
            >
              <title>{`${bar.pick_marker === "entry" ? "Pick entry" : "Report"} ${bar.trading_date}`}</title>
            </circle>
          );
        })}
      </svg>
      <figcaption className="ticker-chart-caption">
        <span>
          {first.trading_date} → {last.trading_date} ET
        </span>
        <span>
          <i className="ticker-swatch ticker-marker-entry" /> Entry
        </span>
        <span>
          <i className="ticker-swatch ticker-marker-report" /> Report
        </span>
      </figcaption>
    </figure>
  );
}
