import Link from "next/link";
import type { MorningDigestResponse } from "@mrd/schemas";
import { CatalystAgeChip } from "@/components/CatalystAgeChip";
import { EdgeBadge } from "@/components/EdgeBadge";
import { getMorningDigest } from "@/lib/api";
import {
  directionChipClass,
  formatDirectionLabel,
  formatHitRate,
  formatSetupLabel,
  formatSignedPct,
  returnClass,
  setupPicksHref,
} from "@/lib/analytics-format";
import { tickerHref } from "@/lib/ticker-href";

function toDenver(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function cacheLabel(digest: MorningDigestResponse): string {
  switch (digest.cache_status) {
    case "hit":
      return digest.stale ? "Cached from an earlier session" : "Cached for this session";
    case "miss":
      return "Built just now";
    case "bypass":
      return "Built without the cache";
    default: {
      const unexpected: never = digest.cache_status;
      return unexpected;
    }
  }
}

function PickTable({
  title,
  empty,
  picks,
}: {
  title: string;
  empty: string;
  picks: MorningDigestResponse["longs"];
}) {
  return (
    <section>
      <h3 className="digest-sub">{title}</h3>
      {picks.length === 0 ? (
        <div className="empty-state">{empty}</div>
      ) : (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Ticker</th>
                <th>Direction</th>
                <th>Setup</th>
                <th>Confidence</th>
                <th>Move</th>
              </tr>
            </thead>
            <tbody>
              {picks.map((pick) => (
                <tr key={`${pick.side}-${pick.ticker}`}>
                  <td>
                    <Link href={tickerHref(pick.ticker)}>{pick.ticker}</Link>
                    {pick.catalyst_summary ? (
                      <div className="digest-note">
                        <CatalystAgeChip pick={pick} />
                        {pick.catalyst_summary}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <span className={directionChipClass(pick.direction)}>
                      {formatDirectionLabel(pick.direction)}
                    </span>
                  </td>
                  <td>{pick.setup_type ? formatSetupLabel(pick.setup_type) : "—"}</td>
                  <td>{pick.confidence_score === null ? "—" : pick.confidence_score}</td>
                  <td className={returnClass(pick.close_to_close_change_pct)}>
                    {formatSignedPct(pick.close_to_close_change_pct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function DigestPage() {
  let digest: MorningDigestResponse | null = null;
  let failed = false;
  try {
    digest = await getMorningDigest();
  } catch {
    failed = true;
  }

  return (
    <div className="card digest-rule">
      <p className="digest-kicker">Premarket · dashboard only</p>
      <h2 style={{ marginBottom: 4 }}>Morning digest</h2>
      <p className="analytics-note">
        Overnight and after-close scout picks, notable daily moves, and recent setup performance.
        This page does not send email or any other outbound message.
      </p>

      {failed || digest === null ? (
        <div className="empty-state">Could not load the morning digest. The research API did not respond.</div>
      ) : (
        <>
          <p className="digest-meta">
            Built {toDenver(digest.built_at_utc)} MT · session {digest.session_date_et} · prior{" "}
            {digest.prior_session_date_et} · {cacheLabel(digest)}
          </p>
          {digest.stale ? (
            <p className="alert-warning">Showing an earlier session. The live build did not finish.</p>
          ) : null}
          {digest.cache_error ? <p className="digest-note">Cache: {digest.cache_error}</p> : null}

          <div className="digest-grid">
            <PickTable
              title="Longs"
              empty="No overnight long or upside-watch picks in this window."
              picks={digest.longs}
            />
            <PickTable
              title="Shorts"
              empty="No overnight short, downside-watch, or avoid picks in this window."
              picks={digest.shorts}
            />
          </div>

          <section>
            <h3 className="digest-sub">Notable moves</h3>
            <p className="analytics-note">
              Latest daily close versus the prior close, at least {digest.mover_threshold_pct}%.
            </p>
            {digest.movers.length === 0 ? (
              <div className="empty-state">No symbol in the lookback cleared that move.</div>
            ) : (
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Change</th>
                      <th>Prior close</th>
                      <th>Close</th>
                      <th>Session</th>
                    </tr>
                  </thead>
                  <tbody>
                    {digest.movers.map((mover) => (
                      <tr key={mover.symbol}>
                        <td>
                          <Link href={tickerHref(mover.symbol)}>{mover.symbol}</Link>
                        </td>
                        <td className={returnClass(mover.change_pct)}>{formatSignedPct(mover.change_pct)}</td>
                        <td>{mover.prior_close}</td>
                        <td>{mover.close}</td>
                        <td>{mover.trading_date_et}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h3 className="digest-sub">Setup performance</h3>
            <p className="analytics-note">
              Graded setups over {digest.setup_rolling_days} days.{" "}
              <Link href="/dashboard/scorecard">Full scorecard</Link>
            </p>
            {digest.setup_performance.length === 0 ? (
              <div className="empty-state">No graded setup history in this window.</div>
            ) : (
              <div className="table-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Setup</th>
                      <th>Direction</th>
                      <th>Count</th>
                      <th>Day 1 hit</th>
                      <th>Day 1 avg</th>
                      <th>Edge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {digest.setup_performance.map((row) => (
                      <tr key={`${row.setup_type}-${row.direction}`}>
                        <td>
                          <Link href={setupPicksHref(row.setup_type, row.direction, digest.setup_rolling_days)}>
                            {formatSetupLabel(row.setup_type)}
                          </Link>
                        </td>
                        <td>{formatDirectionLabel(row.direction)}</td>
                        <td>{row.count}</td>
                        <td>{formatHitRate(row.day1_hit_rate)}</td>
                        <td className={returnClass(row.day1_avg_return)}>{formatSignedPct(row.day1_avg_return)}</td>
                        <td>
                          <EdgeBadge score={row.edge_score} posture={row.edge_posture} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h3 className="digest-sub">Starred catalysts</h3>
            {digest.starred_catalysts === null ? (
              <div className="empty-state">No watchlist is stored, so starred-ticker catalysts are skipped.</div>
            ) : digest.starred_catalysts.tickers.length === 0 ? (
              <div className="empty-state">
                {digest.starred_catalysts.note ?? "The watchlist has no tickers."}
              </div>
            ) : (
              <>
                {digest.starred_catalysts.note ? (
                  <p className="analytics-note">{digest.starred_catalysts.note}</p>
                ) : null}
                <ul className="digest-list">
                  {digest.starred_catalysts.tickers.map((row) => (
                    <li key={row.ticker}>
                      <Link href={tickerHref(row.ticker)}>{row.ticker}</Link>
                      <span className="digest-note">
                        {row.catalyst ?? "No stored catalyst or headline for this ticker."}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
