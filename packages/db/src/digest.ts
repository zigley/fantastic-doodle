/**
 * Loads the stored inputs for one morning digest. Scoring stays in @mrd/scoring
 * so this package does not take a new dependency.
 */

import { listSetupScorecardAggregates } from "./analytics-queries.js";
import { getSql } from "./client.js";
import {
  listDigestDailyBars,
  listDigestNews,
  listOvernightScoutCandidates,
  type DigestBarRow,
  type DigestCandidateRow,
  type DigestNewsRow,
} from "./digest-queries.js";
import { readStarredWatchlist, type WatchlistProbe, type WatchlistSql } from "./digest-watchlist.js";
import { DIGEST_SETUP_ROLLING_DAYS, digestBarSinceUtc, digestSessions } from "./digest-window.js";

export type MorningDigestParts = {
  asOf: Date;
  sessionDateEt: string;
  priorSessionDateEt: string;
  candidates: DigestCandidateRow[];
  bars: DigestBarRow[];
  setups: Awaited<ReturnType<typeof listSetupScorecardAggregates>>;
  watchlist: WatchlistProbe;
  news: DigestNewsRow[];
};

export async function loadMorningDigestParts(asOf: Date = new Date()): Promise<MorningDigestParts> {
  const sessions = digestSessions(asOf);
  const sinceUtc = digestBarSinceUtc(sessions.priorSessionDateEt);
  // postgres.js tagged templates are the probe driver. The reader only sees unknown rows.
  const query = getSql() as unknown as WatchlistSql;
  const [candidates, bars, setups, watchlist] = await Promise.all([
    listOvernightScoutCandidates(sessions),
    listDigestDailyBars(sinceUtc),
    listSetupScorecardAggregates({ rollingDays: DIGEST_SETUP_ROLLING_DAYS, asOf }),
    readStarredWatchlist(query),
  ]);
  const news = watchlist.available
    ? await listDigestNews(watchlist.tickers, sessions.priorSessionDateEt)
    : [];

  return {
    asOf,
    sessionDateEt: sessions.sessionDateEt,
    priorSessionDateEt: sessions.priorSessionDateEt,
    candidates,
    bars,
    setups,
    watchlist,
    news,
  };
}
