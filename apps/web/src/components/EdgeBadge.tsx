import type { SetupEdgePosture } from "@/lib/api";

export function EdgeBadge({
  score,
  posture,
}: {
  score: number | null;
  posture: SetupEdgePosture | null;
}) {
  if (posture === "thin") {
    return (
      <span className="edge-badge edge-thin" title="Fewer than 5 graded picks for this setup">
        Thin
      </span>
    );
  }
  if (score === null || posture === null) {
    return (
      <span className="edge-badge edge-thin" title="No graded history for this setup yet">
        —
      </span>
    );
  }

  const sign = score > 0 ? "+" : "";
  const title =
    posture === "edge"
      ? "Historical edge: day-5 hit rate and average return are positive"
      : posture === "weak"
        ? "Historical loss: day-5 hit rate and average return are negative"
        : "Historical result is close to flat";

  return (
    <span className={`edge-badge edge-${posture}`} title={title}>
      {sign}
      {score.toFixed(1)}
    </span>
  );
}
