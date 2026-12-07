import { afterEach, describe, expect, it, vi } from "vitest";
import type { SecCompanySubmissions } from "@mrd/providers";
import type { SectorCandidate } from "@mrd/schemas";
import { sectorCandidateSchema } from "@mrd/schemas";
import type {
  CatalystAgeResult,
  CatalystAnchor,
  CatalystFreshness,
} from "@mrd/scoring";
import {
  applyCatalystValidation,
  computeCandidateCatalystAge,
  extractEarningsFilingAnchors,
  toNewsAnchors,
  validateScoutCandidateCatalyst,
  type CatalystValidationDeps,
} from "./catalyst-validation.js";

vi.mock("@mrd/db", () => ({ getNewsForTickerBetween: vi.fn() }));

const RECAP_URL = "https://hospitalogy.com/p/november-recap";
const RECAP_PUBLISHED = "2026-12-02T22:31:34.000Z";
const PICK_TIME = new Date("2026-12-03T13:20:38.979Z");

/** The Dec 3, 2026 AGL scout packet, trimmed to fixture data. No live network. */
function aglCandidate(overrides: Partial<SectorCandidate> = {}): SectorCandidate {
  return sectorCandidateSchema.parse({
    as_of_utc: "2026-12-03T12:00:00.000Z",
    sector: "Small Cap",
    ticker: "AGL",
    company_name: "agilon health",
    direction: "long",
    horizon: "swing_1_10d",
    setup_type: "earnings_gap",
    catalyst: {
      summary: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
      event_time: RECAP_PUBLISHED,
      novelty: "new",
      source_urls: [RECAP_URL],
      source_quality: 3,
      verification_status: "verified",
    },
    market_data: {
      last: null,
      premarket_change_pct: null,
      day_change_pct: null,
      relative_volume: null,
      average_dollar_volume_20d: null,
      market_cap: null,
      atr14: null,
      sector_relative_strength_5d: null,
    },
    fundamentals: {
      revenue_growth_yoy: null,
      margin_trend: null,
      free_cash_flow_trend: null,
      net_debt_to_ebitda: null,
      dilution_risk: null,
      guidance_change: null,
    },
    technicals: {
      vwap: null,
      support: [],
      resistance: [],
      entry_trigger: "hold prior close",
      invalidation: "close below prior low",
    },
    risk_flags: [],
    scores: {
      catalyst: 70,
      fundamental: null,
      technical: null,
      liquidity: null,
      risk: null,
      total: 70,
    },
    confidence: 70,
    why_not_to_trade: "Move may already be priced in",
    verified_facts: [],
    inferences: [],
    source_evidence: [
      {
        source_type: "news",
        title: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
        url: RECAP_URL,
        published_or_filed_utc: RECAP_PUBLISHED,
        supporting_fact: "Recap of the Q3 report",
      },
    ],
    ...overrides,
  });
}

// Stored news_events rows for AGL (headlines and times from the live DB).
const AGL_NEWS_ROWS = [
  {
    headline:
      "Agilon Health Q3 EPS $1.97 Beats $(1.46) Estimate, Sales $1.519B Beat $1.461B Estimate",
    url: "https://www.benzinga.com/news/earnings/26/11/62891464/agilon-health-q3-eps-1-97-beats-1-46-estimate-sales-1-519b-beat-1-461b-estimate",
    publishedAtUtc: new Date("2026-11-04T21:21:17.000Z"),
  },
  {
    headline: "agilon health, inc. Reports Third Quarter 2026 Financial Results",
    url: "https://www.businesswire.com/newsroom?industry=1085810",
    publishedAtUtc: new Date("2026-11-04T22:33:10.000Z"),
  },
  {
    headline: "Deutsche Bank Adjusts agilon health Price Target to $139",
    url: "https://www.marketscreener.com/news/deutsche-bank-adjusts-agilon-health-price-target-to-139",
    publishedAtUtc: new Date("2026-11-06T22:32:29.000Z"),
  },
  {
    headline: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
    url: RECAP_URL,
    publishedAtUtc: new Date(RECAP_PUBLISHED),
  },
];

function depsFrom(
  news: typeof AGL_NEWS_ROWS,
  filing: CatalystAnchor[] = [],
): CatalystValidationDeps {
  return {
    loadNews: vi.fn(async () => news),
    loadFilingAnchors: vi.fn(async () => filing),
  };
}

describe("validateScoutCandidateCatalyst: AGL Nov 4 report framed as new on Dec 3", () => {
  it("relabels the stale catalyst and records the real event date", async () => {
    const out = await validateScoutCandidateCatalyst(
      aglCandidate(),
      depsFrom(AGL_NEWS_ROWS),
      PICK_TIME,
      0.25,
    );
    const validation = out.catalyst_validation!;
    expect(validation.freshness).toBe("stale");
    expect(validation.age_sessions).toBe(20);
    expect(validation.event_at).toBe("2026-11-04T21:21:17.000Z");
    expect(validation.event_basis).toBe("news_earnings_release");
    expect(validation.event_source_url).toContain("benzinga.com");
    expect(validation.article_published_at).toBe(RECAP_PUBLISHED);
    expect(validation.scout_novelty).toBe("new");
    expect(validation.scout_event_time).toBe(RECAP_PUBLISHED);
    expect(validation.flags).toEqual(
      expect.arrayContaining(["recap_source", "article_reports_older_event"]),
    );
    // Relabelled and score-haircut (25 percent), not dropped.
    expect(out.catalyst.novelty).toBe("stale");
    expect(out.catalyst.event_time).toBe("2026-11-04T21:21:17.000Z");
    expect(out.risk_flags).toContain("stale_catalyst");
    expect(out.scores).toEqual({ ...aglCandidate().scores, total: 53 });
    expect(out.confidence).toBe(53);
    expect(validation.score_haircut).toEqual({
      fraction: 0.25,
      scores_total_before: 70,
      confidence_before: 70,
    });
    expect(sectorCandidateSchema.safeParse(out).success).toBe(true);
  });

  it("uses the SEC 8-K Item 2.02 filing when EDGAR returns one", async () => {
    const filing: CatalystAnchor = {
      atUtc: "2026-11-04T21:05:11.000Z",
      url: "https://www.sec.gov/Archives/edgar/data/123456/000012345626000001/q3-8k.htm",
      kind: "sec_8k_earnings",
    };
    const out = await validateScoutCandidateCatalyst(
      aglCandidate(),
      depsFrom(AGL_NEWS_ROWS, [filing]),
      PICK_TIME,
    );
    expect(out.catalyst_validation?.event_basis).toBe("sec_8k_earnings");
    expect(out.catalyst_validation?.event_source_url).toBe(filing.url);
    expect(out.catalyst_validation?.freshness).toBe("stale");
  });

  it("fails open when both anchor lookups throw: unverified, pick kept, flags recorded", async () => {
    const deps: CatalystValidationDeps = {
      loadNews: vi.fn(async () => {
        throw new Error("db down");
      }),
      loadFilingAnchors: vi.fn(async () => {
        throw new Error("sec down");
      }),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const out = await validateScoutCandidateCatalyst(aglCandidate(), deps, PICK_TIME);
    warn.mockRestore();
    expect(out.catalyst_validation?.freshness).toBe("unverified");
    expect(out.catalyst_validation?.flags).toEqual(
      expect.arrayContaining(["news_anchor_lookup_failed", "sec_anchor_lookup_failed"]),
    );
    expect(out.catalyst.novelty).toBe("new");
  });

  it("does not look up anchors for non-earnings catalysts", async () => {
    const deps = depsFrom(AGL_NEWS_ROWS);
    const candidate = aglCandidate({
      setup_type: "regulatory",
      catalyst: {
        ...aglCandidate().catalyst,
        summary: "FDA accepts supplemental application for priority review",
        source_urls: ["https://example.com/news/fda-accepts"],
      },
      source_evidence: [],
    });
    const out = await validateScoutCandidateCatalyst(candidate, deps, PICK_TIME);
    expect(deps.loadNews).not.toHaveBeenCalled();
    expect(deps.loadFilingAnchors).not.toHaveBeenCalled();
    expect(out.catalyst_validation?.freshness).toBe("yesterdays_news");
    expect(out.catalyst.novelty).toBe("new");
  });

  it("keeps a genuinely fresh same-day report fresh", async () => {
    const candidate = aglCandidate({
      catalyst: {
        ...aglCandidate().catalyst,
        event_time: "2026-12-03T12:05:00.000Z",
        source_urls: [
          "https://www.businesswire.com/news/home/20261203005001/en/Agilon-Q4",
        ],
      },
      source_evidence: [
        {
          source_type: "company_IR",
          title: "agilon health Reports Fourth Quarter 2026 Results",
          url: "https://www.businesswire.com/news/home/20261203005001/en/Agilon-Q4",
          published_or_filed_utc: "2026-12-03T12:05:00.000Z",
          supporting_fact: "Q4 results",
        },
      ],
    });
    // Only the previous quarter's anchors exist, which are outside the 60 day window.
    const prior = [
      { ...AGL_NEWS_ROWS[0]!, publishedAtUtc: new Date("2026-08-05T21:21:17.000Z") },
    ];
    const out = await validateScoutCandidateCatalyst(
      candidate,
      depsFrom(prior),
      PICK_TIME,
    );
    expect(out.catalyst_validation?.freshness).toBe("fresh");
    expect(out.catalyst.novelty).toBe("new");
    expect(out.risk_flags).not.toContain("stale_catalyst");
  });
});

describe("applyCatalystValidation", () => {
  it("never overrides anticipated novelty and does not duplicate the risk flag", () => {
    const candidate = aglCandidate({
      risk_flags: ["stale_catalyst"],
      catalyst: { ...aglCandidate().catalyst, novelty: "anticipated" },
    });
    const result = computeCandidateCatalystAge(
      candidate,
      toNewsAnchors(AGL_NEWS_ROWS, "agilon health"),
      PICK_TIME,
    );
    const out = applyCatalystValidation(candidate, result, PICK_TIME);
    expect(out.catalyst.novelty).toBe("anticipated");
    expect(out.risk_flags).toEqual(["stale_catalyst"]);
  });
});

describe("extractEarningsFilingAnchors", () => {
  const submissions = {
    cik: "0000123456",
    entityType: "operating",
    sic: "8000",
    sicDescription: "Services",
    name: "Fixture Health Inc",
    filings: {
      recent: {
        accessionNumber: [
          "0000123456-26-000010",
          "0000123456-26-000011",
          "0000123456-26-000012",
          "0000123456-26-000013",
        ],
        filingDate: ["2026-11-04", "2026-11-04", "2026-09-30", "2026-05-06"],
        reportDate: ["", "", "", ""],
        acceptanceDateTime: [
          "2026-11-04T21:05:11.000Z",
          "2026-11-04T21:10:00.000Z",
          "",
          "2026-05-06T20:00:00.000Z",
        ],
        act: [],
        form: ["8-K", "10-Q", "8-K", "8-K"],
        fileNumber: [],
        filmNumber: [],
        items: ["2.02,9.01", "", "5.02", "2.02,9.01"],
        size: [],
        isXBRL: [],
        isInlineXBRL: [],
        primaryDocument: ["q3-8k.htm", "q3-10q.htm", "exec.htm", "q1-8k.htm"],
        primaryDocDescription: [],
      },
    },
  } as unknown as SecCompanySubmissions;

  it("keeps only 8-K filings that carry Item 2.02 inside the window", () => {
    const anchors = extractEarningsFilingAnchors(
      submissions,
      new Date("2026-08-01T00:00:00Z"),
      new Date("2026-12-03T00:00:00Z"),
    );
    expect(anchors).toEqual([
      {
        atUtc: "2026-11-04T21:05:11.000Z",
        url: "https://www.sec.gov/Archives/edgar/data/123456/000012345626000010/q3-8k.htm",
        kind: "sec_8k_earnings",
      },
    ]);
  });

  it("dates a filing with no acceptance time at noon UTC so it stays on its ET day", () => {
    const noAcceptance = {
      ...submissions,
      filings: {
        recent: {
          ...submissions.filings.recent,
          acceptanceDateTime: ["", "", "", ""],
        },
      },
    } as unknown as SecCompanySubmissions;
    const anchors = extractEarningsFilingAnchors(
      noAcceptance,
      new Date("2026-10-01T00:00:00Z"),
      new Date("2026-12-03T00:00:00Z"),
    );
    expect(anchors[0]?.atUtc).toBe("2026-11-04T12:00:00.000Z");
  });
});

function ageResult(
  freshness: CatalystFreshness,
  ageSessions: number | null,
): CatalystAgeResult {
  return {
    eventAtUtc: ageSessions === null ? null : "2026-11-04T21:21:17.000Z",
    eventSourceUrl: null,
    eventBasis: ageSessions === null ? "unknown" : "news_earnings_release",
    ageSessions,
    freshness,
    articlePublishedAtUtc: RECAP_PUBLISHED,
    flags: [],
    note: "fixture",
  };
}

describe("stale catalyst score haircut", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const apply = (
    result: CatalystAgeResult,
    haircut?: number,
    candidate = aglCandidate(),
  ) => applyCatalystValidation(candidate, result, PICK_TIME, haircut);

  it("cuts stale picks by the haircut and records the before values", () => {
    const out = apply(ageResult("stale", 20), 0.25);
    expect(out.scores.total).toBe(53);
    expect(out.confidence).toBe(53);
    expect(out.scores.catalyst).toBe(70);
    expect(out.catalyst.novelty).toBe("stale");
    expect(out.risk_flags).toContain("stale_catalyst");
    expect(out.catalyst_validation?.score_haircut).toEqual({
      fraction: 0.25,
      scores_total_before: 70,
      confidence_before: 70,
    });
    expect(out.catalyst_validation?.note).toContain("reduced by 25 percent");
    expect(sectorCandidateSchema.safeParse(out).success).toBe(true);
  });

  it("ranks a stale pick below an otherwise equal fresh pick", () => {
    const fresh = apply(ageResult("fresh", 0), 0.25);
    const stale = apply(ageResult("stale", 5), 0.25);
    const ranked = [stale, fresh].sort(
      (a, b) => (b.scores.total ?? 0) - (a.scores.total ?? 0),
    );
    expect(ranked[0]).toBe(fresh);
    expect(fresh.scores.total).toBe(70);
    expect(stale.scores.total).toBeLessThan(fresh.scores.total ?? 0);
  });

  it("leaves fresh, yesterdays_news and unverified picks unchanged", () => {
    for (const result of [
      ageResult("fresh", 0),
      ageResult("yesterdays_news", 1),
      ageResult("unverified", null),
    ]) {
      const out = apply(result, 0.25);
      expect(out.scores).toEqual(aglCandidate().scores);
      expect(out.confidence).toBe(70);
      expect(out.catalyst_validation?.score_haircut).toBeUndefined();
      expect(out.catalyst_validation?.note).not.toContain("reduced");
    }
  });

  it("bounds the haircut so a pick is never cut more than half", () => {
    expect(apply(ageResult("stale", 9), 0.9).scores.total).toBe(35);
    expect(
      apply(ageResult("stale", 9), 0.9).catalyst_validation?.score_haircut?.fraction,
    ).toBe(0.5);
    expect(apply(ageResult("stale", 9), -0.4).scores.total).toBe(70);
  });

  it("a haircut of 0 disables the cut but keeps the relabel", () => {
    const out = apply(ageResult("stale", 20), 0);
    expect(out.scores).toEqual(aglCandidate().scores);
    expect(out.confidence).toBe(70);
    expect(out.catalyst.novelty).toBe("stale");
    expect(out.catalyst_validation?.score_haircut).toBeUndefined();
  });

  it("keeps null scores null", () => {
    const base = aglCandidate();
    const out = apply(ageResult("stale", 20), 0.25, {
      ...base,
      confidence: null,
      scores: { ...base.scores, total: null },
    });
    expect(out.confidence).toBeNull();
    expect(out.scores.total).toBeNull();
  });

  it("reads CATALYST_STALE_SCORE_HAIRCUT when no haircut is passed", () => {
    vi.stubEnv("CATALYST_STALE_SCORE_HAIRCUT", "0");
    expect(apply(ageResult("stale", 20)).scores.total).toBe(70);
    vi.stubEnv("CATALYST_STALE_SCORE_HAIRCUT", "0.1");
    expect(apply(ageResult("stale", 20)).scores.total).toBe(63);
    vi.stubEnv("CATALYST_STALE_SCORE_HAIRCUT", "");
    expect(apply(ageResult("stale", 20)).scores.total).toBe(53);
  });

  it("end to end: the AGL packet gets the default haircut through validateScoutCandidateCatalyst", async () => {
    vi.stubEnv("CATALYST_STALE_SCORE_HAIRCUT", "");
    const out = await validateScoutCandidateCatalyst(
      aglCandidate(),
      depsFrom(AGL_NEWS_ROWS),
      PICK_TIME,
    );
    expect(out.scores.total).toBe(53);
    const off = await validateScoutCandidateCatalyst(
      aglCandidate(),
      depsFrom(AGL_NEWS_ROWS),
      PICK_TIME,
      0,
    );
    expect(off.scores.total).toBe(70);
  });
});
