import { describe, expect, it } from "vitest";
import type { candidateReports } from "@mrd/db";
import { mapCandidateReport } from "./mappers.js";

type CandidateReportRow = typeof candidateReports.$inferSelect;

const RECAP_URL = "https://hospitalogy.com/p/november-recap";

function agl(outputJson: Record<string, unknown>): CandidateReportRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    researchRunId: "11111111-1111-4111-8111-111111111111",
    ticker: "AGL",
    sector: "Small Cap",
    agentName: "sector_scout",
    promptVersion: "sector-scout-v1",
    modelProvider: "grok",
    modelName: "grok-2",
    inputHash: "abc",
    outputJson,
    evidenceScore: null,
    confidenceScore: 70,
    createdAtUtc: new Date("2026-12-03T13:20:38.979Z"),
  } as CandidateReportRow;
}

const catalyst = {
  summary: "agilon health Reports Earnings Beat and Raises 2027 Outlook",
  event_time: "2026-12-02T22:31:34.000Z",
  novelty: "new",
  source_urls: [RECAP_URL],
};

describe("mapCandidateReport catalyst age", () => {
  it("returns the stored validation: AGL is stale and dated Nov 4", () => {
    const mapped = mapCandidateReport(
      agl({
        direction: "long",
        setup_type: "earnings_gap",
        catalyst: { ...catalyst, novelty: "stale" },
        catalyst_validation: {
          event_at: "2026-11-04T21:21:17.000Z",
          event_source_url:
            "https://www.benzinga.com/news/earnings/26/11/62891464/agilon",
          event_basis: "news_earnings_release",
          age_sessions: 20,
          freshness: "stale",
        },
      }),
    );
    expect(mapped.catalyst_freshness).toBe("stale");
    expect(mapped.catalyst_age_sessions).toBe(20);
    expect(mapped.catalyst_age_label).toBe("stale, 20 sessions old");
    expect(mapped.catalyst_event_at).toBe("2026-11-04T21:21:17.000Z");
    expect(mapped.catalyst_event_basis).toBe("news_earnings_release");
  });

  it("ages older rows from the scout timestamp and marks recap sources unverified", () => {
    const mapped = mapCandidateReport(
      agl({
        direction: "long",
        setup_type: "earnings_gap",
        catalyst,
        source_evidence: [
          {
            url: RECAP_URL,
            title: "recap",
            published_or_filed_utc: "2026-12-02T22:31:34.000Z",
          },
        ],
      }),
    );
    expect(mapped.catalyst_freshness).toBe("unverified");
    expect(mapped.catalyst_age_label).toBe("age unverified");
    expect(mapped.catalyst_event_basis).toBe("source_article");
  });

  it("returns nulls when the packet has no catalyst", () => {
    const mapped = mapCandidateReport(agl({ direction: "long" }));
    expect(mapped.catalyst_freshness).toBeNull();
    expect(mapped.catalyst_age_label).toBeNull();
  });
});
