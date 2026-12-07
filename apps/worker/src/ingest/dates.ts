import { parseUtcIso } from "@mrd/shared";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function jobDateToUtcRange(
  startDate: string,
  endDate: string,
): { startUtc: string; endUtc: string } {
  const startUtc = DATE_ONLY.test(startDate)
    ? `${startDate}T00:00:00.000Z`
    : startDate;
  const endUtc = DATE_ONLY.test(endDate) ? `${endDate}T23:59:59.000Z` : endDate;
  parseUtcIso(startUtc);
  parseUtcIso(endUtc);
  return { startUtc, endUtc };
}

export function lookbackCutoffUtc(lookbackDays: number, now = new Date()): Date {
  return new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000);
}
