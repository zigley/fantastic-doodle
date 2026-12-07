import Link from "next/link";
import { getWatchlist, getWatchlistCatalystAlerts } from "@/lib/api";
import { WatchlistCatalystAlerts } from "./WatchlistCatalystAlerts";
import { WatchlistEditor } from "./WatchlistEditor";

function formatMountainTime(utcString: string): string {
  const date = new Date(utcString);
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Denver",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)} MT`;
}

export default async function WatchlistPage() {
  const [watchlist, catalystAlerts] = await Promise.all([
    getWatchlist().then(
      (list) => list,
      () => null,
    ),
    getWatchlistCatalystAlerts().then(
      (list) => list,
      () => null,
    ),
  ]);

  return (
    <>
      <div className="section-heading">
        <h2>Watchlist</h2>
        <Link href="/dashboard">Today</Link>
      </div>
      <WatchlistCatalystAlerts
        items={catalystAlerts?.items ?? []}
        loadError={catalystAlerts === null}
      />
      <div className="card">
        {watchlist === null ? (
          <div className="alert alert-error">Watchlist could not be loaded from the API.</div>
        ) : (
          <WatchlistEditor
            items={watchlist.items.map((item) => ({
              ...item,
              starredAtLabel: formatMountainTime(item.created_at_utc),
            }))}
          />
        )}
      </div>
    </>
  );
}
