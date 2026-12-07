import Link from "next/link";

export default function TickerNotFound() {
  return (
    <div className="card">
      <h2>Ticker not found</h2>
      <p className="ticker-muted">
        Nothing stored for that symbol: no universe row, research report, price bar, news item, or filing.
      </p>
      <Link href="/dashboard" className="button button-secondary">
        Back to Today
      </Link>
    </div>
  );
}
