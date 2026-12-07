/**
 * U.S. market calendar utilities for NYSE/NASDAQ trading days.
 * 
 * Holidays are fixed dates or observed dates (e.g., if July 4th falls on Saturday,
 * the market is closed on Friday July 3rd). This module uses a simplified approach
 * with known 2024-2027 holiday dates. For production, consider using a comprehensive
 * market calendar API or library (e.g., Alpaca calendar API, date-holidays npm package).
 * 
 * IMPORTANT: All holiday dates are defined in Eastern Time (America/New_York), which is
 * the timezone used by NYSE/NASDAQ. Date inputs are normalized to ET before comparison
 * to avoid timezone-related off-by-one errors.
 */

const NY_TZ = "America/New_York";
const MAX_LOOKBACK_DAYS = 14;
/** NYSE/NASDAQ regular-session close. Early-close days are complete by after-close scans (17:05 ET). */
const REGULAR_SESSION_CLOSE_HOUR_ET = 16;

/**
 * America/New_York calendar date as YYYY-MM-DD.
 * Alpaca US 1Day bars are timestamped at session start (04:00Z/05:00Z), so this
 * matches the NYSE session date for those bars.
 */
export function formatNyDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NY_TZ }).format(date);
}

function toEasternDateString(date: Date): string {
  return formatNyDate(date);
}

function nyHourEt(date: Date): number {
  const hourRaw = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: NY_TZ,
      hour: "2-digit",
      hour12: false,
    })
      .formatToParts(date)
      .find((part) => part.type === "hour")?.value ?? "0",
  );
  // Some Intl hourCycle values emit "24" at midnight instead of "00".
  return hourRaw === 24 ? 0 : hourRaw;
}

function utcMidnightFromYmd(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

/** Noon UTC is 7:00/8:00 AM ET, so the ET calendar date matches the UTC date. */
function noonUtcFromYmd(ymd: string): Date {
  return new Date(`${ymd}T12:00:00.000Z`);
}

function shiftYmd(ymd: string, days: number): string {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

/**
 * Known U.S. market holidays (NYSE/NASDAQ closed) for 2024-2027.
 * Format: YYYY-MM-DD in Eastern Time
 * 
 * Note: Black Friday (day after Thanksgiving) is NOT included - the market is OPEN
 * with early close at 1:00 PM ET. Early-close days are not currently handled.
 * 
 * Sources:
 * - https://www.nyse.com/markets/hours-calendars
 * - https://www.nasdaq.com/stock-market-trading-hours-for-nasdaq
 */
const MARKET_HOLIDAYS: Set<string> = new Set([
  // 2024
  "2024-01-01", // New Year's Day
  "2024-01-15", // MLK Day
  "2024-02-19", // Presidents' Day
  "2024-03-29", // Good Friday
  "2024-05-27", // Memorial Day
  "2024-06-19", // Juneteenth (observed)
  "2024-07-04", // Independence Day
  "2024-09-02", // Labor Day
  "2024-11-28", // Thanksgiving
  "2024-12-25", // Christmas

  // 2025
  "2025-01-01", // New Year's Day
  "2025-01-20", // MLK Day
  "2025-02-17", // Presidents' Day
  "2025-04-18", // Good Friday
  "2025-05-26", // Memorial Day
  "2025-06-19", // Juneteenth
  "2025-07-04", // Independence Day
  "2025-09-01", // Labor Day
  "2025-11-27", // Thanksgiving
  "2025-12-25", // Christmas

  // 2026
  "2026-01-01", // New Year's Day
  "2026-01-19", // MLK Day
  "2026-02-16", // Presidents' Day
  "2026-04-03", // Good Friday
  "2026-05-25", // Memorial Day
  "2026-06-19", // Juneteenth
  "2026-07-03", // Independence Day (observed, July 4 is Saturday)
  "2026-09-07", // Labor Day
  "2026-11-26", // Thanksgiving
  "2026-12-25", // Christmas

  // 2027
  "2027-01-01", // New Year's Day
  "2027-01-18", // MLK Day
  "2027-02-15", // Presidents' Day
  "2027-03-26", // Good Friday
  "2027-05-31", // Memorial Day
  "2027-06-18", // Juneteenth (observed, June 19 is Saturday)
  "2027-07-05", // Independence Day (observed, July 4 is Sunday)
  "2027-09-06", // Labor Day
  "2027-11-25", // Thanksgiving
  "2027-12-24", // Christmas (observed, Dec 25 is Saturday)
]);

/**
 * Returns true if the given date is a U.S. market holiday.
 * Date is normalized to Eastern Time before comparison to avoid timezone issues.
 * 
 * @param date - Date to check (any timezone, normalized to ET internally)
 * @returns true if the date is a market holiday
 */
export function isMarketHoliday(date: Date): boolean {
  const ymd = toEasternDateString(date);
  return MARKET_HOLIDAYS.has(ymd);
}

/**
 * Returns true if the given date is a weekend (Saturday or Sunday in Eastern Time).
 * Date is normalized to Eastern Time before comparison to avoid timezone issues.
 * 
 * @param date - Date to check (any timezone, normalized to ET internally)
 * @returns true if the date is a weekend
 */
export function isWeekend(date: Date): boolean {
  const [year, month, day] = toEasternDateString(date).split("-").map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/**
 * Returns true if the given date is a trading day (not a weekend or holiday).
 * Date is normalized to Eastern Time before comparison.
 *
 * @param date - Date to check (any timezone, normalized to ET internally)
 * @returns true if the date is a trading day
 */
export function isTradingDay(date: Date): boolean {
  return !isWeekend(date) && !isMarketHoliday(date);
}

/**
 * NYSE/NASDAQ session immediately before an Eastern Time calendar date.
 * Walks with `addCalendarDaysET` and `lastTradingDateET` so weekends and
 * holidays stay on the exchange calendar.
 */
export function previousTradingDateET(sessionET: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionET)) {
    throw new Error(
      `previousTradingDateET: expected an ET date YYYY-MM-DD, received ${sessionET}`,
    );
  }
  const dayBefore = addCalendarDaysET(sessionET, -1);
  return lastTradingDateET(noonUtcFromYmd(dayBefore));
}

/**
 * Midnight UTC of the last NYSE/NASDAQ session on or before an Eastern Time date.
 * Noon UTC keeps the ET calendar date stable before `getLastMarketDay` runs.
 */
export function tradingDayStartUtc(dateET: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateET)) {
    throw new Error(`tradingDayStartUtc: expected an ET date YYYY-MM-DD, received ${dateET}`);
  }
  return getLastMarketDay(noonUtcFromYmd(dateET));
}

/**
 * Most recent NYSE/NASDAQ session on or before `asOf`, as an Eastern Time
 * `YYYY-MM-DD` string. Walks calendar dates, not UTC midnight, so Monday
 * morning and the session after a holiday stay on the correct day.
 */
export function lastTradingDateET(asOf: Date = new Date()): string {
  let ymd = toEasternDateString(asOf);

  for (let i = 0; i < MAX_LOOKBACK_DAYS; i++) {
    if (isTradingDay(noonUtcFromYmd(ymd))) {
      return ymd;
    }
    ymd = shiftYmd(ymd, -1);
  }

  throw new Error(
    `lastTradingDateET: no trading day found within ${MAX_LOOKBACK_DAYS} days from ${asOf.toISOString()}. ` +
      `Holiday data may be stale or incomplete.`,
  );
}

/**
 * Shifts an Eastern Time `YYYY-MM-DD` by a whole number of calendar days.
 * This is the ET calendar shift used by the market-calendar helpers.
 */
export function addCalendarDaysET(dateET: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateET)) {
    throw new Error(`addCalendarDaysET: expected an ET date YYYY-MM-DD, received ${dateET}`);
  }
  if (!Number.isInteger(days)) {
    throw new Error(`addCalendarDaysET: days must be an integer, received ${days}`);
  }
  return shiftYmd(dateET, days);
}

/**
 * Most recent NYSE/NASDAQ session on or before `asOf`.
 * The instant is midnight UTC of that Eastern Time date.
 */
export function getLastMarketDay(asOf: Date = new Date()): Date {
  return utcMidnightFromYmd(lastTradingDateET(asOf));
}

/**
 * NYSE session date of the last *completed* regular session (close 16:00 ET)
 * on or before `asOf`. Before the close on a trading day this is the previous
 * trading day — yesterday's official 1Day bar is not stale.
 */
export function getLastCompletedMarketSessionDate(asOf: Date = new Date()): string {
  const dateStr = toEasternDateString(asOf);
  const hour = nyHourEt(asOf);
  if (hour >= REGULAR_SESSION_CLOSE_HOUR_ET) {
    return lastTradingDateET(asOf);
  }
  return lastTradingDateET(noonUtcFromYmd(shiftYmd(dateStr, -1)));
}

/**
 * True when the newest stored 1Day bar is from before the last completed
 * NYSE session. Missing bars are stale.
 */
export function isCompletedDailyBarStale(
  newestBarTimeUtc: Date | undefined,
  asOf: Date = new Date(),
): boolean {
  if (newestBarTimeUtc === undefined) {
    return true;
  }
  return formatNyDate(newestBarTimeUtc) < getLastCompletedMarketSessionDate(asOf);
}

/**
 * True when a 1Day bar belongs to a session whose 16:00 ET close is already
 * in the past. Use this to drop Alpaca's in-progress daily bar before upsert.
 */
export function isDailyBarFromCompletedSession(
  barTimeUtc: Date,
  asOf: Date = new Date(),
): boolean {
  return formatNyDate(barTimeUtc) <= getLastCompletedMarketSessionDate(asOf);
}

/**
 * Counts expected trading days between two dates (inclusive of `from`, exclusive of `to`).
 * Each UTC calendar date is probed at 12:00 UTC so Eastern Time matches that date.
 *
 * @param from - Start date (included in count if it's a trading day)
 * @param to - End date (not included in count)
 * @returns Number of trading days between the two dates
 */
export function getExpectedMarketDays(from: Date, to: Date): number {
  let count = 0;
  let ymd = from.toISOString().slice(0, 10);
  const endYmd = to.toISOString().slice(0, 10);

  while (ymd < endYmd) {
    if (isTradingDay(noonUtcFromYmd(ymd))) {
      count++;
    }
    ymd = shiftYmd(ymd, 1);
  }

  return count;
}

/**
 * Finds the next trading day on or after the given date.
 * If the given date is a trading day, it is returned.
 * Otherwise, walks forward to find the next trading day.
 *
 * @param from - The reference date (defaults to now)
 * @returns The next trading day (Date at midnight UTC of the ET date)
 * @throws Error if no trading day is found within 14 calendar days
 * @deprecated Use nextTradingDateET for string-based logic to avoid Date round-tripping
 */
export function getNextTradingDay(from: Date = new Date()): Date {
  let ymd = toEasternDateString(from);

  for (let i = 0; i < MAX_LOOKBACK_DAYS; i++) {
    if (isTradingDay(noonUtcFromYmd(ymd))) {
      return utcMidnightFromYmd(ymd);
    }
    ymd = shiftYmd(ymd, 1);
  }

  throw new Error(
    `getNextTradingDay: no trading day found within ${MAX_LOOKBACK_DAYS} days from ${from.toISOString()}. ` +
    `Holiday data may be stale or incomplete.`
  );
}

/**
 * Finds the next trading day on or after the given ET date string.
 * Works directly with YYYY-MM-DD strings to avoid Date round-tripping issues.
 *
 * @param dateET - The reference date in ET (YYYY-MM-DD format)
 * @param options - Configuration options
 * @param options.inclusive - If true, returns the input date if it's a trading day.
 *                            If false, always returns the next trading day after the input.
 * @returns The next trading day as YYYY-MM-DD string in ET
 * @throws Error if no trading day is found within 14 calendar days
 */
export function nextTradingDateET(
  dateET: string,
  options: { inclusive?: boolean } = {}
): string {
  const { inclusive = true } = options;
  let ymd = inclusive ? dateET : shiftYmd(dateET, 1);

  for (let i = 0; i < MAX_LOOKBACK_DAYS; i++) {
    if (isTradingDay(noonUtcFromYmd(ymd))) {
      return ymd;
    }
    ymd = shiftYmd(ymd, 1);
  }

  throw new Error(
    `nextTradingDateET: no trading day found within ${MAX_LOOKBACK_DAYS} days from ${dateET}. ` +
    `Holiday data may be stale or incomplete.`
  );
}

/**
 * Returns the Eastern Time trading date for a daily bar.
 * Daily bars are stored at midnight ET:
 * - EDT (spring/summer): midnight ET = 04:00 UTC (UTC-4)
 * - EST (fall/winter): midnight ET = 05:00 UTC (UTC-5)
 * This function converts the bar timestamp to ET and returns its date.
 *
 * @param barTimeUtc - The bar's UTC timestamp
 * @returns YYYY-MM-DD string in Eastern Time
 */
export function getBarTradingDate(barTimeUtc: Date): string {
  return toEasternDateString(barTimeUtc);
}

/**
 * Inclusive lower bound for stored 1Day bars covering `asOf`'s ET session.
 * Alpaca US daily bars are stamped at midnight ET (04:00Z EDT / 05:00Z EST),
 * not the close. UTC midnight of that ET calendar date is always earlier than
 * the session bar and later than the previous session's midnight-ET stamp, so
 * a `gte` on this instant keeps the session that contains `asOf`.
 *
 * Does not walk back to the last trading day: a weekend cutoff must not pull
 * Friday's completed session.
 */
export function dailyBarWindowStartUtc(asOf: Date): Date {
  return new Date(`${getBarTradingDate(asOf)}T00:00:00.000Z`);
}

/**
 * Instant `hours` before `asOf`, in elapsed UTC milliseconds.
 * Rolling windows (news lookback) use this. Session walks stay on
 * `lastTradingDateET` / `addCalendarDaysET`.
 */
export function subtractUtcHours(asOf: Date, hours: number): Date {
  if (!Number.isFinite(hours)) {
    throw new Error(`subtractUtcHours: hours must be finite, received ${hours}`);
  }
  return new Date(asOf.getTime() - hours * 60 * 60 * 1000);
}
