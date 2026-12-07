import { describe, expect, it } from "vitest";
import { assembleMorningDigest, type DigestCandidateInput, type MorningDigestParts } from "./morning-digest.js";

const RUN_A = "11111111-1111-4111-8111-111111111111";
const RUN_B = "22222222-2222-4222-8222-222222222222";
const RUN_C = "33333333-3333-4333-8333-333333333333";
const AS_OF = new Date("2026-11-30T15:00:00.000Z");

function candidate(overrides: Partial<DigestCandidateInput> & Pick<DigestCandidateInput, "ticker" | "outputJson" | "startedAtUtc">): DigestCandidateInput {
  return {
    researchRunId: RUN_A,
    sector: null,
    runSector: "Information Technology",
    agentName: "sector_scout",
    modelProvider: "grok",
    confidenceScore: 10,
    createdAtUtc: overrides.startedAtUtc,
    sessionWindow: "after_close",
    ...overrides,
  };
}

function parts(overrides: Partial<MorningDigestParts> = {}): MorningDigestParts {
  return {
    asOf: AS_OF,
    sessionDateEt: "2026-11-30",
    priorSessionDateEt: "2026-11-27",
    candidates: [],
    bars: [],
    setups: [],
    watchlist: { available: false },
    news: [],
    ...overrides,
  };
}

describe("assembleMorningDigest", () => {
  it("keeps overnight and unlabeled picks across the weekend and drops the rest", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "old",
            startedAtUtc: new Date("2026-11-25T21:00:00.000Z"),
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "fri",
            researchRunId: RUN_A,
            startedAtUtc: new Date("2026-11-28T02:00:00.000Z"),
            sessionWindow: "after_close",
            confidenceScore: 40,
            outputJson: { direction: "long", setup_type: "gap", catalyst: { summary: "Friday close" } },
          }),
          candidate({
            ticker: "sat",
            researchRunId: RUN_B,
            startedAtUtc: new Date("2026-11-28T15:00:00.000Z"),
            sessionWindow: "after_close",
            confidenceScore: 30,
            outputJson: { direction: "upside_watch" },
          }),
          candidate({
            ticker: "mon",
            researchRunId: RUN_C,
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            sessionWindow: null,
            confidenceScore: 20,
            outputJson: { direction: "downside_watch", company_name: "Monday Co" },
          }),
          candidate({
            ticker: "mid",
            startedAtUtc: new Date("2026-11-30T16:00:00.000Z"),
            sessionWindow: "midday",
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "open",
            startedAtUtc: new Date("2026-11-30T15:30:00.000Z"),
            sessionWindow: "open_reaction",
            outputJson: { direction: "avoid" },
          }),
          candidate({
            ticker: "close",
            startedAtUtc: new Date("2026-11-30T20:00:00.000Z"),
            sessionWindow: "closing",
            outputJson: { direction: "short" },
          }),
        ],
      }),
    );

    expect(digest.longs.map((pick) => pick.ticker)).toEqual(["FRI", "SAT"]);
    expect(digest.longs[0]?.direction).toBe("long");
    expect(digest.longs[1]?.direction).toBe("upside_watch");
    expect(digest.shorts.map((pick) => pick.ticker)).toEqual(["MON"]);
    expect(digest.shorts[0]?.direction).toBe("downside_watch");
    expect(digest.shorts[0]?.company_name).toBe("Monday Co");
    expect(digest.session_date_et).toBe("2026-11-30");
    expect(digest.prior_session_date_et).toBe("2026-11-27");
  });

  it("keeps a null confidence null and lets a later report replace a higher score", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "aaa",
            startedAtUtc: new Date("2026-11-30T13:00:00.000Z"),
            confidenceScore: 90,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "aaa",
            researchRunId: RUN_B,
            startedAtUtc: new Date("2026-11-30T14:00:00.000Z"),
            confidenceScore: null,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "bbb",
            researchRunId: RUN_C,
            startedAtUtc: new Date("2026-11-30T14:00:00.000Z"),
            confidenceScore: 0,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "ccc",
            researchRunId: RUN_A,
            startedAtUtc: new Date("2026-11-30T12:00:00.000Z"),
            confidenceScore: 10,
            outputJson: { direction: "long" },
          }),
        ],
      }),
    );

    expect(digest.longs.map((pick) => [pick.ticker, pick.confidence_score])).toEqual([
      ["CCC", 10],
      ["BBB", 0],
      ["AAA", null],
    ]);
  });

  it("drops fixtures, unknown directions, and a non-uuid run", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "FIX1",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "live",
            modelProvider: "fixture",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "mystery",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "sideways" },
          }),
          candidate({
            ticker: "bad",
            researchRunId: "not-a-uuid",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "short" },
          }),
          candidate({
            ticker: "avoided",
            researchRunId: RUN_B,
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            confidenceScore: 8,
            outputJson: { direction: "avoid" },
          }),
          candidate({
            ticker: "shorted",
            researchRunId: RUN_C,
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            confidenceScore: 10.4,
            outputJson: { direction: "short" },
          }),
        ],
      }),
    );

    expect(digest.longs).toEqual([]);
    expect(digest.shorts.map((pick) => [pick.ticker, pick.confidence_score])).toEqual([
      ["AVOIDED", 8],
      ["SHORTED", null],
    ]);
  });

  it("orders two missing confidence scores by the later report", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "oldnull",
            startedAtUtc: new Date("2026-11-30T13:00:00.000Z"),
            createdAtUtc: new Date("2026-11-30T13:00:00.000Z"),
            confidenceScore: null,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "newnull",
            researchRunId: RUN_B,
            startedAtUtc: new Date("2026-11-30T14:00:00.000Z"),
            createdAtUtc: new Date("2026-11-30T16:00:00.000Z"),
            confidenceScore: null,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "scored",
            researchRunId: RUN_C,
            startedAtUtc: new Date("2026-11-30T12:00:00.000Z"),
            createdAtUtc: new Date("2026-11-30T12:00:00.000Z"),
            confidenceScore: 0,
            outputJson: { direction: "long" },
          }),
        ],
      }),
    );

    expect(digest.longs.map((pick) => pick.ticker)).toEqual(["SCORED", "NEWNULL", "OLDNULL"]);
  });

  it("breaks a start-time tie toward the higher confidence", () => {
    const started = new Date("2026-11-30T15:00:00.000Z");
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "tie",
            startedAtUtc: started,
            createdAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            confidenceScore: 20,
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "tie",
            researchRunId: RUN_B,
            startedAtUtc: started,
            createdAtUtc: new Date("2026-11-30T15:01:00.000Z"),
            confidenceScore: 80,
            outputJson: { direction: "long" },
          }),
        ],
      }),
    );
    expect(digest.longs[0]?.confidence_score).toBe(80);
    expect(digest.longs[0]?.research_run_id).toBe(RUN_B);
  });

  it("shows a sub-threshold move on the pick and only notable moves in the mover list", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "aapl",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "long" },
          }),
          candidate({
            ticker: "msft",
            researchRunId: RUN_B,
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "short" },
          }),
          candidate({
            ticker: "one",
            researchRunId: RUN_C,
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "long" },
          }),
        ],
        bars: [
          { symbol: "AAPL", barTimeUtc: new Date("2026-11-25T05:00:00.000Z"), close: 100, volume: 1 },
          { symbol: "AAPL", barTimeUtc: new Date("2026-11-27T05:00:00.000Z"), close: 100.4, volume: 2 },
          { symbol: "MSFT", barTimeUtc: new Date("2026-11-25T05:00:00.000Z"), close: 100, volume: 1 },
          { symbol: "MSFT", barTimeUtc: new Date("2026-11-27T05:00:00.000Z"), close: 97, volume: null },
          { symbol: "ONE", barTimeUtc: new Date("2026-11-27T05:00:00.000Z"), close: 10, volume: 1 },
          { symbol: "ZERO", barTimeUtc: new Date("2026-11-25T05:00:00.000Z"), close: 0, volume: 1 },
          { symbol: "ZERO", barTimeUtc: new Date("2026-11-27T05:00:00.000Z"), close: 10, volume: 1 },
          { symbol: "FIX1", barTimeUtc: new Date("2026-11-25T05:00:00.000Z"), close: 10, volume: 1 },
          { symbol: "FIX1", barTimeUtc: new Date("2026-11-27T05:00:00.000Z"), close: 20, volume: 1 },
          { symbol: "OLD", barTimeUtc: new Date("2026-11-20T05:00:00.000Z"), close: 10, volume: 1 },
          { symbol: "OLD", barTimeUtc: new Date("2026-11-24T05:00:00.000Z"), close: 20, volume: 1 },
        ],
      }),
    );

    expect(digest.longs.find((pick) => pick.ticker === "AAPL")?.close_to_close_change_pct).toBe(0.4);
    expect(digest.longs.find((pick) => pick.ticker === "ONE")?.close_to_close_change_pct).toBeNull();
    expect(digest.movers).toEqual([
      {
        symbol: "MSFT",
        change_pct: -3,
        prior_close: 100,
        close: 97,
        volume: null,
        bar_time_utc: "2026-11-27T05:00:00.000Z",
        trading_date_et: "2026-11-27",
      },
    ]);
  });

  it("ranks scored setups by absolute edge and leaves thin samples out", () => {
    const digest = assembleMorningDigest(
      parts({
        setups: [
          {
            setupType: "gap",
            direction: "long",
            count: 6,
            day5Count: 1,
            day1HitRate: 70,
            day1AvgReturn: 2,
            day5HitRate: 100,
            day5AvgReturn: 9,
          },
          {
            setupType: "fade",
            direction: "short",
            count: 6,
            day5Count: 1,
            day1HitRate: 40,
            day1AvgReturn: -8,
            day5HitRate: null,
            day5AvgReturn: null,
          },
          {
            setupType: "thin",
            direction: "long",
            count: 2,
            day5Count: 0,
            day1HitRate: 100,
            day1AvgReturn: 20,
            day5HitRate: null,
            day5AvgReturn: null,
          },
          {
            setupType: "bad",
            direction: "long",
            count: "nope",
            day5Count: 1,
            day1HitRate: 70,
            day1AvgReturn: 2,
            day5HitRate: null,
            day5AvgReturn: null,
          },
        ],
      }),
    );

    expect(digest.setup_performance.map((row) => [row.setup_type, row.edge_score, row.edge_posture])).toEqual([
      ["gap", 22, "edge"],
      ["fade", -18, "weak"],
    ]);
  });

  it("uses a stored news headline for a starred ticker and invents nothing else", () => {
    const digest = assembleMorningDigest(
      parts({
        candidates: [
          candidate({
            ticker: "aapl",
            startedAtUtc: new Date("2026-11-30T15:00:00.000Z"),
            outputJson: { direction: "long", catalyst: { summary: "Scout note" } },
          }),
        ],
        watchlist: { available: true, tickers: ["AAPL", "MSFT"], note: null },
        news: [
          {
            ticker: "msft",
            headline: "  Stored headline  ",
            url: "https://example.com/msft",
            publishedAtUtc: new Date("2026-11-29T12:00:00.000Z"),
          },
        ],
      }),
    );

    expect(digest.starred_catalysts).toEqual({
      note: null,
      tickers: [
        {
          ticker: "AAPL",
          catalyst: "Scout note",
          source: "candidate_report",
          published_at_utc: "2026-11-30T15:00:00.000Z",
          url: null,
        },
        {
          ticker: "MSFT",
          catalyst: "Stored headline",
          source: "news",
          published_at_utc: "2026-11-29T12:00:00.000Z",
          url: "https://example.com/msft",
        },
      ],
    });
  });

  it("skips starred catalysts when no watchlist is stored and stays on the dashboard", () => {
    const digest = assembleMorningDigest(parts());
    expect(digest.starred_catalysts).toBeNull();
    expect(digest.delivery).toBe("dashboard_only");
    const encoded = JSON.stringify(digest);
    expect(encoded.includes("smtp")).toBe(false);
    expect(encoded.includes("email")).toBe(false);
  });
});
