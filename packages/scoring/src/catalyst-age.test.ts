import { describe, expect, it } from "vitest";
import {
  DEFAULT_STALE_SCORE_HAIRCUT,
  MAX_STALE_SCORE_HAIRCUT,
  applyScoreHaircut,
  formatCatalystAgeLabel,
  freshnessForSessions,
  headlineMentionsCompany,
  isEarningsLikeCatalyst,
  isEarningsReleaseHeadline,
  isRecapSource,
  pickEarningsAnchor,
  readCatalystAge,
  resolveStaleScoreHaircut,
  sessionsBetween,
  staleHaircutFraction,
  validateCatalystAge,
  type CatalystAnchor,
} from "./catalyst-age.js";

// Fixture copied from the live desk's Dec 3, 2026 book (AGL). The scout cited a monthly
// recap newsletter written Dec 2 about the Nov 4 earnings report.
const AGL_RECAP_URL = "https://hospitalogy.com/p/november-recap";
const AGL_RECAP_PUBLISHED = "2026-12-02T22:31:34.000Z";
const AGL_PICK_TIME = "2026-12-03T13:20:38.979Z";
const AGL_ANCHORS: CatalystAnchor[] = [
  {
    atUtc: "2026-11-04T21:21:17.000Z",
    url: "https://www.benzinga.com/news/earnings/26/11/62891464/agilon-health-q3-eps-1-97-beats-1-46-estimate-sales-1-519b-beat-1-461b-estimate",
    kind: "news_earnings_release",
  },
  {
    atUtc: "2026-11-04T22:33:10.000Z",
    url: "https://www.businesswire.com/newsroom?industry=1085810",
    kind: "news_earnings_release",
  },
  // The recap article itself also looks like an earnings headline. It must not become the anchor.
  { atUtc: AGL_RECAP_PUBLISHED, url: AGL_RECAP_URL, kind: "news_earnings_release" },
];

describe("sessionsBetween", () => {
  it("counts the same session as 0 and the previous session as 1", () => {
    expect(
      sessionsBetween(
        new Date("2026-12-03T10:00:00Z"),
        new Date("2026-12-03T13:20:00Z"),
      ),
    ).toBe(0);
    // After-hours news the evening before a premarket pick is prior-session news.
    expect(
      sessionsBetween(
        new Date("2026-12-02T22:31:34Z"),
        new Date("2026-12-03T13:20:00Z"),
      ),
    ).toBe(1);
  });

  it("treats a Friday event as fresh on a Saturday run and 1 session old on Monday", () => {
    expect(
      sessionsBetween(
        new Date("2026-12-04T20:00:00Z"),
        new Date("2026-12-05T15:00:00Z"),
      ),
    ).toBe(0);
    expect(
      sessionsBetween(
        new Date("2026-12-04T20:00:00Z"),
        new Date("2026-12-07T13:00:00Z"),
      ),
    ).toBe(1);
  });

  it("skips weekends and the Thanksgiving holiday", () => {
    // Wed Nov 25 -> Fri Nov 27: Thursday Nov 26 is closed, so Friday is 1 session later.
    expect(
      sessionsBetween(
        new Date("2026-11-25T21:00:00Z"),
        new Date("2026-11-27T13:00:00Z"),
      ),
    ).toBe(1);
  });

  it("never returns a negative age for events after the pick", () => {
    expect(
      sessionsBetween(
        new Date("2026-12-04T12:00:00Z"),
        new Date("2026-12-03T12:00:00Z"),
      ),
    ).toBe(0);
  });
});

describe("freshness labels", () => {
  it("maps sessions to fresh, yesterday's news and stale", () => {
    expect(freshnessForSessions(0)).toBe("fresh");
    expect(freshnessForSessions(1)).toBe("yesterdays_news");
    expect(freshnessForSessions(2)).toBe("stale");
    expect(freshnessForSessions(20)).toBe("stale");
  });

  it("formats dashboard labels", () => {
    expect(formatCatalystAgeLabel("fresh", 0)).toBe("today");
    expect(formatCatalystAgeLabel("yesterdays_news", 1)).toBe("yesterday's news");
    expect(formatCatalystAgeLabel("stale", 20)).toBe("stale, 20 sessions old");
    expect(formatCatalystAgeLabel("unverified", null)).toBe("age unverified");
    expect(formatCatalystAgeLabel(null, null)).toBeNull();
  });
});

describe("headline and source detection", () => {
  it("recognises earnings release headlines and ignores previews", () => {
    expect(
      isEarningsReleaseHeadline(
        "agilon health, inc. Reports Third Quarter 2026 Financial Results",
      ),
    ).toBe(true);
    expect(
      isEarningsReleaseHeadline(
        "Agilon Health Q3 EPS $1.97 Beats $(1.46) Estimate, Sales $1.519B Beat",
      ),
    ).toBe(true);
    expect(
      isEarningsReleaseHeadline("Jefferies upgrades Acme ahead of Q4 earnings"),
    ).toBe(false);
    expect(isEarningsReleaseHeadline("Acme to report Q4 results on Dec 9")).toBe(false);
    expect(
      isEarningsReleaseHeadline("Bernstein Maintains Buy Rating on Agilon Health"),
    ).toBe(false);
  });

  it("does not treat price targets, transcripts, roundups or date notices as releases", () => {
    for (const headline of [
      "Deutsche Bank Adjusts agilon health Price Target to $139",
      "Agilon Health Q3 2026 Earnings Call Transcript",
      "Helen Of Troy Posts Upbeat Q2 Earnings, Joins Pacira Biosciences And Others",
      "Ulta Beauty Announces Third Quarter Fiscal 2026 Earnings Date and Investor Conference Call",
      "Acme Announces Date for Fourth Quarter Financial Results",
    ]) {
      expect(isEarningsReleaseHeadline(headline), headline).toBe(false);
    }
  });

  it("only counts earnings-like catalysts, not dividends, deals, trials or offerings", () => {
    expect(
      isEarningsLikeCatalyst(
        "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      ),
    ).toBe(true);
    expect(
      isEarningsLikeCatalyst(
        "Reports strong third-quarter results and announces 3-for-1 stock split",
      ),
    ).toBe(true);
    for (const summary of [
      "Raises quarterly dividend by 10%",
      "Novartis reports positive Phase III results for Leqvio",
      "Company launches $550 million at-the-market stock offering",
      "Strategists forecast deceleration in EPS growth",
      "Announces definitive agreement to acquire Acme",
    ]) {
      expect(isEarningsLikeCatalyst(summary), summary).toBe(false);
    }
  });

  it("requires the anchor headline to name the company (tags are noisy)", () => {
    expect(
      headlineMentionsCompany("Agilon Health Q3 EPS $1.97 Beats", "agilon health"),
    ).toBe(true);
    expect(
      headlineMentionsCompany(
        "Air Liquide Reports Q3 2026 Financial Results",
        "C3.ai, Inc.",
      ),
    ).toBe(false);
    expect(headlineMentionsCompany("Anything Reports Q3", null)).toBe(false);
  });
  it("flags recap and newsletter sources", () => {
    expect(isRecapSource(AGL_RECAP_URL, null)).toBe(true);
    expect(isRecapSource("https://example.com/news/acme-q3", "Weekly roundup")).toBe(
      true,
    );
    expect(
      isRecapSource("https://www.businesswire.com/news/home/20261203000001/en", null),
    ).toBe(false);
  });
});

describe("pickEarningsAnchor", () => {
  const articleMs = Date.parse(AGL_RECAP_PUBLISHED);

  it("returns the earliest earnings release and skips the cited article itself", () => {
    const anchor = pickEarningsAnchor(AGL_ANCHORS, articleMs, [AGL_RECAP_URL]);
    expect(anchor?.atUtc).toBe("2026-11-04T21:21:17.000Z");
  });

  it("prefers the latest SEC 8-K Item 2.02 filing in the window", () => {
    const anchor = pickEarningsAnchor(
      [
        ...AGL_ANCHORS,
        {
          atUtc: "2026-11-04T21:05:00.000Z",
          url: "https://www.sec.gov/Archives/x",
          kind: "sec_8k_earnings",
        },
      ],
      articleMs,
      [AGL_RECAP_URL],
    );
    expect(anchor?.kind).toBe("sec_8k_earnings");
  });

  it("ignores anchors older than the 60 day window or after the article", () => {
    expect(
      pickEarningsAnchor(
        [
          {
            atUtc: "2026-08-01T21:00:00.000Z",
            url: null,
            kind: "news_earnings_release",
          },
          {
            atUtc: "2026-12-03T09:00:00.000Z",
            url: null,
            kind: "news_earnings_release",
          },
        ],
        articleMs,
      ),
    ).toBeNull();
  });
});

describe("validateCatalystAge", () => {
  it("reproduces AGL: a Dec 2 recap of the Nov 4 report is stale, not new", () => {
    const result = validateCatalystAge({
      summary: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      setupType: "earnings_gap",
      sourceUrl: AGL_RECAP_URL,
      sourceTitle: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      articlePublishedAtUtc: AGL_RECAP_PUBLISHED,
      scoutEventTimeUtc: AGL_RECAP_PUBLISHED,
      asOfUtc: AGL_PICK_TIME,
      anchors: AGL_ANCHORS,
    });
    expect(result.eventAtUtc).toBe("2026-11-04T21:21:17.000Z");
    expect(result.eventBasis).toBe("news_earnings_release");
    expect(result.freshness).toBe("stale");
    expect(result.ageSessions).toBe(20);
    expect(result.flags).toContain("recap_source");
    expect(result.flags).toContain("article_reports_older_event");
    expect(result.articlePublishedAtUtc).toBe(AGL_RECAP_PUBLISHED);
  });

  it("without anchors a recap source is unverified, never fresh", () => {
    const result = validateCatalystAge({
      summary: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      setupType: null,
      sourceUrl: AGL_RECAP_URL,
      sourceTitle: null,
      articlePublishedAtUtc: AGL_RECAP_PUBLISHED,
      scoutEventTimeUtc: AGL_RECAP_PUBLISHED,
      asOfUtc: AGL_PICK_TIME,
      anchors: [],
    });
    expect(result.freshness).toBe("unverified");
    expect(result.flags).toContain("event_date_unverified");
  });

  it("a same-day official release is fresh and dated from the primary source", () => {
    const result = validateCatalystAge({
      summary: "Acme reports Q3 results and raises full-year guidance",
      setupType: "earnings_gap",
      sourceUrl: "https://www.businesswire.com/news/home/20261203005001/en/Acme-Q3",
      sourceTitle: "Acme Reports Third Quarter 2026 Results",
      articlePublishedAtUtc: "2026-12-03T12:05:00.000Z",
      scoutEventTimeUtc: "2026-12-03T12:05:00.000Z",
      asOfUtc: AGL_PICK_TIME,
      anchors: [
        // Previous quarter's report, 90 days earlier, is outside the window.
        { atUtc: "2026-09-03T20:00:00.000Z", url: null, kind: "news_earnings_release" },
      ],
    });
    expect(result.freshness).toBe("fresh");
    expect(result.eventBasis).toBe("primary_release_article");
    expect(result.ageSessions).toBe(0);
  });

  it("a non-earnings catalyst is dated from its article and labelled as article-date-only", () => {
    const result = validateCatalystAge({
      summary: "FDA accepts supplemental application for priority review",
      setupType: "regulatory",
      sourceUrl: "https://example.com/news/fda-accepts",
      sourceTitle: null,
      articlePublishedAtUtc: "2026-12-02T22:31:34.000Z",
      scoutEventTimeUtc: "2026-12-02T22:31:34.000Z",
      asOfUtc: AGL_PICK_TIME,
      anchors: AGL_ANCHORS,
    });
    expect(result.freshness).toBe("yesterdays_news");
    expect(result.eventBasis).toBe("source_article");
    expect(result.flags).toContain("article_date_only");
  });

  it("is unverified when there is no usable date at all", () => {
    const result = validateCatalystAge({
      summary: "Contract win",
      setupType: null,
      sourceUrl: null,
      sourceTitle: null,
      articlePublishedAtUtc: null,
      scoutEventTimeUtc: null,
      asOfUtc: AGL_PICK_TIME,
      anchors: [],
    });
    expect(result.freshness).toBe("unverified");
    expect(result.eventBasis).toBe("unknown");
    expect(result.ageSessions).toBeNull();
  });
});

describe("readCatalystAge", () => {
  const legacyPacket = {
    setup_type: "earnings_gap",
    catalyst: {
      summary: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      event_time: AGL_RECAP_PUBLISHED,
      novelty: "new",
      source_urls: [AGL_RECAP_URL],
    },
    source_evidence: [
      {
        url: AGL_RECAP_URL,
        title: "recap",
        published_or_filed_utc: AGL_RECAP_PUBLISHED,
      },
    ],
  };

  it("reads the stored worker validation when present", () => {
    const age = readCatalystAge(
      {
        ...legacyPacket,
        catalyst_validation: {
          event_at: "2026-11-04T21:21:17.000Z",
          event_source_url: null,
          event_basis: "news_earnings_release",
          age_sessions: 20,
          freshness: "stale",
        },
      },
      AGL_PICK_TIME,
    );
    expect(age?.freshness).toBe("stale");
    expect(age?.label).toBe("stale, 20 sessions old");
    expect(age?.eventAtUtc).toBe("2026-11-04T21:21:17.000Z");
  });

  it("dates older rows from the scout event_time and never calls a recap fresh", () => {
    const age = readCatalystAge(legacyPacket, AGL_PICK_TIME);
    expect(age?.freshness).toBe("unverified");
    expect(age?.eventBasis).toBe("source_article");
  });

  it("returns null when the packet has no catalyst", () => {
    expect(readCatalystAge({ ticker: "AGL" }, AGL_PICK_TIME)).toBeNull();
    expect(readCatalystAge(null, AGL_PICK_TIME)).toBeNull();
  });
});

describe("stale score haircut helpers", () => {
  it("resolves the env value: default, off, bounded, and bad input", () => {
    expect(DEFAULT_STALE_SCORE_HAIRCUT).toBe(0.25);
    expect(resolveStaleScoreHaircut(undefined)).toBe(0.25);
    expect(resolveStaleScoreHaircut("")).toBe(0.25);
    expect(resolveStaleScoreHaircut("abc")).toBe(0.25);
    expect(resolveStaleScoreHaircut("0")).toBe(0);
    expect(resolveStaleScoreHaircut("0.4")).toBe(0.4);
    expect(resolveStaleScoreHaircut("0.9")).toBe(MAX_STALE_SCORE_HAIRCUT);
    expect(resolveStaleScoreHaircut("-1")).toBe(0);
  });

  it("only stale gets a fraction", () => {
    expect(staleHaircutFraction("stale", 0.25)).toBe(0.25);
    expect(staleHaircutFraction("yesterdays_news", 0.25)).toBe(0);
    expect(staleHaircutFraction("fresh", 0.25)).toBe(0);
    expect(staleHaircutFraction("unverified", 0.25)).toBe(0);
    expect(staleHaircutFraction("stale", 0.9)).toBe(0.5);
  });

  it("scales scores proportionally to an integer and stays inside 0 to 100", () => {
    expect(applyScoreHaircut(80, 0.25)).toBe(60);
    expect(applyScoreHaircut(70, 0.25)).toBe(53);
    expect(applyScoreHaircut(100, 0.5)).toBe(50);
    expect(applyScoreHaircut(0, 0.25)).toBe(0);
    expect(applyScoreHaircut(70, 0)).toBe(70);
    expect(applyScoreHaircut(null, 0.25)).toBeNull();
    // A higher score stays above a lower one after the same cut.
    expect(applyScoreHaircut(90, 0.25) ?? 0).toBeGreaterThan(
      applyScoreHaircut(60, 0.25) ?? 0,
    );
  });
});
