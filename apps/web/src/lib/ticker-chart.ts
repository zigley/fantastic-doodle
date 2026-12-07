export type ChartPoint = {
  x: number;
  y: number;
};

/**
 * Map closes onto an SVG viewBox. The last point is the newest close.
 * A flat series still draws: the vertical span falls back to 1.
 */
export function closeChartPoints(
  closes: readonly number[],
  width: number,
  height: number,
  pad: number,
): ChartPoint[] {
  if (closes.length === 0 || width <= 0 || height <= 0) {
    return [];
  }
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const innerWidth = Math.max(width - pad * 2, 0);
  const innerHeight = Math.max(height - pad * 2, 0);
  return closes.map((close, index) => {
    const x =
      closes.length === 1 ? width / 2 : pad + (index / (closes.length - 1)) * innerWidth;
    const y = pad + (1 - (close - min) / span) * innerHeight;
    return { x, y };
  });
}
