/**
 * Close-to-close percent change. A missing price or a zero prior close stays
 * null. This does not substitute 0, and it is not direction-adjusted.
 */
export function closeToCloseChangePct(
  priorClose: number | null,
  close: number | null,
): number | null {
  if (priorClose === null || close === null) {
    return null;
  }
  if (!Number.isFinite(priorClose) || !Number.isFinite(close) || priorClose === 0) {
    return null;
  }
  return Math.round(((close - priorClose) / priorClose) * 10000) / 100;
}
