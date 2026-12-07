"use client";

import Link from "next/link";
import { useState } from "react";
import { StarButton } from "@/components/StarButton";
import type { WatchlistItem } from "@/lib/api";
import { tickerHref } from "@/lib/ticker-href";

type WatchlistRow = WatchlistItem & {
  starredAtLabel: string;
};

export function WatchlistEditor({ items }: { items: WatchlistRow[] }) {
  const [rows, setRows] = useState(items);

  if (rows.length === 0) {
    return (
      <div className="empty-state">
        No starred tickers. Star a symbol on Today or on a ticker page.
      </div>
    );
  }

  return (
    <ul className="watchlist">
      {rows.map((item) => (
        <li key={item.symbol} className="watchlist-row">
          <StarButton
            symbol={item.symbol}
            starred
            onCommit={(starred) => {
              if (!starred) {
                setRows((current) => current.filter((row) => row.symbol !== item.symbol));
              }
            }}
          />
          <Link href={tickerHref(item.symbol)} className="watchlist-symbol">
            {item.symbol}
          </Link>
          <time className="watchlist-time" dateTime={item.created_at_utc}>
            Starred {item.starredAtLabel}
          </time>
        </li>
      ))}
    </ul>
  );
}
