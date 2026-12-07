/**
 * Morning-digest session window. Dates come from the shared market calendar.
 * The 30-day setup window matches DIGEST_SETUP_ROLLING_DAYS in @mrd/scoring.
 */

import { addCalendarDaysET, lastTradingDateET, previousTradingDateET, tradingDayStartUtc } from "@mrd/shared";

export const DIGEST_SETUP_ROLLING_DAYS = 30;
export const DIGEST_BAR_LOOKBACK_CALENDAR_DAYS = 14;

export type DigestSessions = {
  sessionDateEt: string;
  priorSessionDateEt: string;
};

export function digestSessions(asOf: Date): DigestSessions {
  const sessionDateEt = lastTradingDateET(asOf);
  return {
    sessionDateEt,
    priorSessionDateEt: previousTradingDateET(sessionDateEt),
  };
}

/** UTC start of the session 14 calendar days before the prior session. */
export function digestBarSinceUtc(priorSessionDateEt: string): Date {
  const startEt = addCalendarDaysET(priorSessionDateEt, -DIGEST_BAR_LOOKBACK_CALENDAR_DAYS);
  return tradingDayStartUtc(startEt);
}
