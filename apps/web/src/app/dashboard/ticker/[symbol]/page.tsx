import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CandidateDirection, TickerDetailResponse } from "@mrd/schemas";
import { CatalystAgeChip } from "@/components/CatalystAgeChip";
import { TickerChart } from "@/components/TickerChart";
import { TickerStar } from "@/components/StarButton";
import { getWatchlist } from "@/lib/api";
import { getTicker } from "@/lib/ticker";
import { formatSideChip, sideChipClass } from "@/lib/today-picks";

const DIRECTION_TITLES: Record<CandidateDirection, string> = {
  long: "Long",
  upside_watch: "Upside watch",
  downside_watch: "Downside watch",
  avoid: "Avoid",
};

function formatMt(iso: string): string {
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso))} MT`;
}

function formatPrice(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const digits = Math.abs(value) < 1 ? 4 : 2;
  return `$${value.toFixed(digits)}`;
}

function formatPct(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

function formatHitRate(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

function formatDollars(value: number | null): string {
  if (value === null) {
    return "—";
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `$${(value / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `$${(value / 1_000).toFixed(1)}K`;
  }
  return `$${value.toFixed(0)}`;
}

function formatShares(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

function changeClass(value: number | null): string {
  if (value === null || value === 0) {
    return "";
  }
  return value > 0 ? "ticker-up" : "ticker-down";
}

function yahooSymbol(symbol: string): string {
  return symbol.replaceAll(".", "-");
}

function DirectionChip({ direction }: { direction: CandidateDirection }) {
  const side = formatSideChip(direction);
  return (
    <span className={`side-chip ${sideChipClass(side)}`} title={DIRECTION_TITLES[direction]}>
      {side}
    </span>
  );
}

function GradedSide({ direction }: { direction: string }) {
  if (direction === "long" || direction === "short") {
    const side = direction === "long" ? "LONG" : "SHORT";
    return <span className={`side-chip ${sideChipClass(side)}`}>{side}</span>;
  }
  return <span>{direction}</span>;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="scorecard-metric">
      <span className="metric-label">{label}</span>
      <span className="metric-value">{value}</span>
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ symbol: string }>;
}): Promise<Metadata> {
  const { symbol } = await params;
  return { title: `${symbol.toUpperCase()} · Market Research Desk` };
}

export default async function TickerPage({
  params,
}: {
  params: Promise<{ symbol: string }>;
}) {
  const { symbol } = await params;
  const [data, watchlist] = await Promise.all([
    getTicker(symbol),
    getWatchlist().then(
      (list) => list,
      () => null,
    ),
  ]);
  if (data === null) {
    notFound();
  }
  const starred =
    watchlist?.items.some((item) => item.symbol === data.symbol) ?? false;
  return <TickerDetail data={data} starred={starred} watchlistAvailable={watchlist !== null} />;
}

function TickerDetail({
  data,
  starred,
  watchlistAvailable,
}: {
  data: TickerDetailResponse;
  starred: boolean;
  watchlistAvailable: boolean;
}) {
  const changeLabel =
    data.price.day_change_source === "prior_daily_close"
      ? "vs prior close"
      : data.price.day_change_source === "latest_report"
        ? "from latest report"
        : null;
  const form4s = data.filings.filter((filing) => filing.form_type === "4" || filing.form_type.startsWith("4/"));

  return (
    <>
      <div className="ticker-crumb">
        <Link href="/dashboard">Today</Link>
        <span>/</span>
        <span>{data.symbol}</span>
      </div>

      <section className="card ticker-header">
        <div>
          <div className="ticker-symbol-row">
            <TickerStar
              symbol={data.symbol}
              initialStarred={starred}
              disabled={!watchlistAvailable}
              disabledReason="Watchlist unavailable"
            />
            <h2 className="ticker-symbol">{data.symbol}</h2>
            {data.company.otc && <span className="side-chip side-avoid">OTC</span>}
          </div>
          {!watchlistAvailable && (
            <div className="ticker-muted">Watchlist could not be loaded.</div>
          )}
          <div className="ticker-company">{data.company.security_name ?? "Company name not stored"}</div>
          <div className="ticker-muted">
            {[data.company.sector, data.company.industry_group].filter(Boolean).join(" · ") ||
              "Sector not stored"}
            {data.company.otc ? "" : " · Exchange not stored"}
          </div>
        </div>
        <div className="ticker-price-block">
          <div className="ticker-price">{formatPrice(data.price.last)}</div>
          <div className={changeClass(data.price.day_change_pct)}>
            {formatPct(data.price.day_change_pct)}
            {changeLabel ? <span className="ticker-muted"> {changeLabel}</span> : null}
          </div>
          {data.price.as_of_utc && (
            <div className="ticker-muted">as of {formatMt(data.price.as_of_utc)}</div>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Scorecard</h2>
        {data.scorecard === null || data.scorecard.picks_count === 0 ? (
          <p className="ticker-muted">No graded picks for this ticker yet.</p>
        ) : (
          <div className="scorecard-metrics">
            <Stat label="Graded picks" value={String(data.scorecard.picks_count)} />
            <Stat label="Day 1 hit rate" value={formatHitRate(data.scorecard.day1_hit_rate)} />
            <Stat label="Day 1 avg return" value={formatPct(data.scorecard.day1_avg_return)} />
            <Stat label="Day 5 hit rate" value={formatHitRate(data.scorecard.day5_hit_rate)} />
            <Stat label="Day 5 avg return" value={formatPct(data.scorecard.day5_avg_return)} />
          </div>
        )}
      </section>

      <section className="card">
        <h2>Daily bars</h2>
        {data.daily_bars.length === 0 ? (
          <p className="ticker-muted">No daily bars stored for this ticker.</p>
        ) : (
          <TickerChart
            bars={data.daily_bars}
            label={`${data.symbol} daily closes with desk pick markers`}
          />
        )}
        {data.intraday_bars.length === 0 ? (
          <p className="ticker-muted">No intraday bars stored. The desk ingests daily bars.</p>
        ) : (
          <>
            <h3 className="ticker-subhead">Intraday</h3>
            <TickerChart
              bars={data.intraday_bars}
              label={`${data.symbol} intraday closes with desk pick markers`}
            />
          </>
        )}
      </section>

      <section className="card">
        <h2>Desk picks ({data.picks.length})</h2>
        {data.picks.length === 0 ? (
          <p className="ticker-muted">No research reports stored for this ticker.</p>
        ) : (
          <div className="ticker-picks">
            {data.picks.map((pick) => (
              <article key={pick.id} className="ticker-pick">
                <header className="ticker-pick-head">
                  <div>
                    <strong>{formatMt(pick.report_date_utc)}</strong>
                    {pick.session_window && (
                      <span className="ticker-muted"> · {pick.session_window}</span>
                    )}
                    {pick.agent_name && (
                      <span className="ticker-muted"> · {pick.agent_name}</span>
                    )}
                  </div>
                  <div className="ticker-chips">
                    {pick.direction && <DirectionChip direction={pick.direction} />}
                    {pick.setup_type && <span className="ticker-setup">{pick.setup_type}</span>}
                  </div>
                </header>
                {pick.catalyst_summary && (
                  <p>
                    <span className="ticker-kicker">Catalyst</span> <CatalystAgeChip pick={pick} />{pick.catalyst_summary}
                  </p>
                )}
                {pick.why_not_to_trade && (
                  <p>
                    <span className="ticker-kicker">Why not</span> {pick.why_not_to_trade}
                  </p>
                )}
                {pick.verified_facts.length > 0 && (
                  <ul className="ticker-facts">
                    {pick.verified_facts.map((fact, index) => (
                      <li key={`${index}-${fact}`}>{fact}</li>
                    ))}
                  </ul>
                )}
                {pick.grading && (
                  <div className="ticker-grade">
                    <GradedSide direction={pick.grading.direction} />
                    <span>Entry {formatPrice(pick.grading.entry_price)}</span>
                    <span className={changeClass(pick.grading.day1_return_pct)}>
                      D1 {formatPct(pick.grading.day1_return_pct)}
                      {pick.grading.day1_hit === null
                        ? ""
                        : pick.grading.day1_hit
                          ? " hit"
                          : " miss"}
                    </span>
                    <span className={changeClass(pick.grading.day5_return_pct)}>
                      D5 {formatPct(pick.grading.day5_return_pct)}
                      {pick.grading.day5_hit === null
                        ? ""
                        : pick.grading.day5_hit
                          ? " hit"
                          : " miss"}
                    </span>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card">
        <h2>News</h2>
        {data.news.length === 0 ? (
          <p className="ticker-muted">No news stored for this ticker.</p>
        ) : (
          <ul className="ticker-news">
            {data.news.map((item) => (
              <li key={item.id}>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.headline}
                </a>
                <div className="ticker-muted">{formatMt(item.published_at_utc)}</div>
                {item.summary && <p>{item.summary}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Key stats</h2>
        <div className="scorecard-metrics">
          <Stat label="Market cap" value={formatDollars(data.stats.market_cap)} />
          <Stat label="Float" value={formatShares(data.stats.float_shares)} />
          <Stat label="Latest volume" value={formatShares(data.stats.latest_volume)} />
          <Stat label="20d avg $ volume" value={formatDollars(data.stats.avg_dollar_volume_20d)} />
          <Stat
            label="Relative volume"
            value={data.stats.relative_volume === null ? "—" : data.stats.relative_volume.toFixed(2)}
          />
          <Stat
            label="Short interest"
            value={
              data.stats.short_interest_pct_float === null
                ? "—"
                : `${data.stats.short_interest_pct_float.toFixed(1)}% of float`
            }
          />
          <Stat
            label="Days to cover"
            value={data.stats.days_to_cover === null ? "—" : data.stats.days_to_cover.toFixed(1)}
          />
          <Stat label="Bid" value={formatPrice(data.price.bid)} />
          <Stat label="Ask" value={formatPrice(data.price.ask)} />
          <Stat
            label="Shares outstanding"
            value={data.stats.shares_outstanding_trend ?? "—"}
          />
        </div>
        <p className="ticker-muted">
          Float share count and insider transaction totals are not stored.
          {form4s.length > 0
            ? ` ${form4s.length} ingested Form 4 filing${form4s.length === 1 ? "" : "s"} listed below.`
            : " Form 4 filings show here after SEC ingestion."}
        </p>
      </section>

      <section className="card">
        <h2>SEC filings</h2>
        {data.filings.length === 0 ? (
          <p className="ticker-muted">No SEC filings ingested for this ticker.</p>
        ) : (
          <ul className="ticker-news">
            {data.filings.map((filing) => (
              <li key={filing.id}>
                <a href={filing.document_url} target="_blank" rel="noopener noreferrer">
                  {filing.form_type === "4" ? "Form 4 · insider" : `Form ${filing.form_type}`}
                </a>
                <div className="ticker-muted">
                  {formatMt(filing.filed_at_utc)} · {filing.accession_number}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>External links</h2>
        <div className="ticker-links">
          <a
            className="button button-secondary"
            href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(data.symbol)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            TradingView
          </a>
          <a
            className="button button-secondary"
            href={`https://finviz.com/quote.ashx?t=${encodeURIComponent(data.symbol)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Finviz
          </a>
          <a
            className="button button-secondary"
            href={`https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol(data.symbol))}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Yahoo Finance
          </a>
          <a
            className="button button-secondary"
            href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(data.symbol)}&type=&dateb=&owner=include&count=40`}
            target="_blank"
            rel="noopener noreferrer"
          >
            SEC EDGAR
          </a>
        </div>
      </section>
    </>
  );
}
