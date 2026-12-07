export function formatDirectionLabel(direction: string): string {
  switch (direction) {
    case "long":
      return "Long";
    case "upside_watch":
      return "Upside watch";
    case "downside_watch":
      return "Downside watch";
    case "avoid":
      return "Avoid";
    case "short":
      return "Short";
    default:
      return direction;
  }
}

export function formatSetupLabel(setupType: string): string {
  return setupType.replaceAll("_", " ");
}

export function directionChipClass(direction: string): string {
  switch (direction) {
    case "long":
      return "side-long";
    case "upside_watch":
      return "side-scout";
    case "downside_watch":
    case "short":
      return "side-short";
    case "avoid":
      return "side-avoid";
    default:
      return "";
  }
}

export function formatSignedPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

export function formatHitRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

export function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "—";
  }
  const amount = Math.abs(value).toFixed(2);
  if (value > 0) {
    return `+$${amount}`;
  }
  if (value < 0) {
    return `-$${amount}`;
  }
  return `$${amount}`;
}

export function returnClass(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value === 0) {
    return "return-flat";
  }
  return value > 0 ? "return-up" : "return-down";
}

export function setupPicksHref(setupType: string, direction: string, rollingDays: number | null): string {
  const query = new URLSearchParams({
    setup_type: setupType,
    direction,
  });
  if (rollingDays !== null) {
    query.set("rolling_days", String(rollingDays));
  }
  return `/dashboard/scorecard/picks?${query.toString()}`;
}

export function formatEtDate(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
  }).format(date);
}

/**
 * Wilson 95% interval in percent. Same formula as wilsonInterval in @mrd/scoring;
 * duplicated because the web app does not depend on the scoring package.
 */
export function wilsonRangePct(ratePct: number, n: number, z = 1.96): [number, number] | null {
  if (!Number.isFinite(ratePct) || !Number.isFinite(n) || n <= 0) {
    return null;
  }
  const p = ratePct / 100;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [100 * (centre - half), 100 * (centre + half)];
}

/** "52.0% (50.6 to 53.5), n 4364" for a rate, with a thin-sample note under 30 picks. */
export function formatRateWithCi(rate: {
  n: number;
  ratePct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  thin: boolean;
}): string {
  if (rate.n === 0 || rate.ratePct === null) {
    return "no graded picks";
  }
  const range =
    rate.ciLowPct === null || rate.ciHighPct === null
      ? ""
      : ` (${rate.ciLowPct.toFixed(1)} to ${rate.ciHighPct.toFixed(1)})`;
  return `${rate.ratePct.toFixed(1)}%${range}, n ${rate.n}${rate.thin ? " thin" : ""}`;
}

/** Hit rate with its 95% range from a rate and a sample size, e.g. "52.0% (50.6 to 53.5)". */
export function formatHitRateWithCi(ratePct: number | null, n: number | undefined): string {
  if (ratePct === null || !Number.isFinite(ratePct)) {
    return "—";
  }
  const ci = n === undefined ? null : wilsonRangePct(ratePct, n);
  if (ci === null) {
    return `${ratePct.toFixed(1)}%`;
  }
  return `${ratePct.toFixed(1)}% (${ci[0].toFixed(1)} to ${ci[1].toFixed(1)})`;
}
