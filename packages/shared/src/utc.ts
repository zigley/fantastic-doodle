const ISO_UTC =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseUtcIso(value: string): Date {
  if (!ISO_UTC.test(value)) {
    throw new Error(`Invalid UTC ISO-8601 timestamp: ${value}`);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid UTC ISO-8601 timestamp: ${value}`);
  }
  return parsed;
}

export function toUtcIso(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid Date");
  }
  return date.toISOString();
}
