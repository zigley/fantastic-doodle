type CatalystAgeFields = {
  catalyst_event_at?: string | null;
  catalyst_event_basis?: string | null;
  catalyst_freshness?: "fresh" | "yesterdays_news" | "stale" | "unverified" | null;
  catalyst_age_label?: string | null;
};

const BASIS_TEXT: Record<string, string> = {
  sec_8k_earnings: "dated from the SEC 8-K earnings filing",
  news_earnings_release: "dated from the earliest earnings release article",
  primary_release_article: "dated from an official release",
  source_article: "dated from the article timestamp only, so the event may be older",
  unknown: "no event date available",
};

function formatEventDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/New_York",
  }).format(date);
}

/**
 * Shows how old a pick's catalyst is. The date is the event date when it could be
 * verified, otherwise the article date. Renders nothing for rows with no age.
 */
export function CatalystAgeChip({ pick }: { pick: CatalystAgeFields }) {
  if (!pick.catalyst_freshness || !pick.catalyst_age_label) {
    return null;
  }
  const day = pick.catalyst_event_at ? formatEventDay(pick.catalyst_event_at) : null;
  const basis = pick.catalyst_event_basis
    ? BASIS_TEXT[pick.catalyst_event_basis]
    : null;
  const title = [day ? `Event ${day} ET` : null, basis].filter(Boolean).join(", ");
  return (
    <span
      className={`catalyst-age catalyst-age-${pick.catalyst_freshness}`}
      title={title || undefined}
    >
      {pick.catalyst_age_label}
      {day ? ` (${day})` : ""}
    </span>
  );
}
