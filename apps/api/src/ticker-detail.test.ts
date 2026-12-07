import { describe, expect, it } from "vitest";
import { tickerDetailResponseSchema } from "@mrd/schemas";
import {
  assembleTickerDetail,
  normalizeTickerSymbol,
  type TickerDetailInput,
} from "./ticker-detail.js";

const REPORT_ID = "22222222-2222-4222-8222-222222222222";
const FIXTURE_ID = "33333333-3333-4333-8333-333333333333";
const GRADING_ID = "44444444-4444-4444-8444-444444444444";
const NEWS_ID = "55555555-5555-4555-8555-555555555555";
const FILING_ID = "66666666-6666-4666-8666-666666666666";
const RUN_ID = "11111111-1111-4111-8111-111111111111";

function bar(time: string, close: number): TickerDetailInput["dailyBars"][number] {
  return {
    barTimeUtc: new Date(time),
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
    vwap: null,
  };
}

function emptyInput(overrides: Partial<TickerDetailInput> = {}): TickerDetailInput {
  return {
    symbol: "AAPL",
    info: null,
    reports: [],
    gradings: [],
    scorecard: null,
    dailyBars: [],
    intradayBars: [],
    quote: null,
    news: [],
    filings: [],
    ...overrides,
  };
}

describe("normalizeTickerSymbol", () => {
  it("uppercases and keeps dots and dashes", () => {
    expect(normalizeTickerSymbol(" brk.b ")).toEqual({ ok: true, symbol: "BRK.B" });
    expect(normalizeTickerSymbol("bf-b")).toEqual({ ok: true, symbol: "BF-B" });
  });

  it("rejects blank, illegal characters, and symbols longer than 16", () => {
    expect(normalizeTickerSymbol("   ").ok).toBe(false);
    expect(normalizeTickerSymbol("AA PL").ok).toBe(false);
    expect(normalizeTickerSymbol("ABCDEFGHIJKLMNOPQ").ok).toBe(false);
  });
});

describe("assembleTickerDetail", () => {
  it("returns null when the desk has nothing stored for the symbol", () => {
    expect(assembleTickerDetail(emptyInput())).toBeNull();
  });

  it("ignores fixture-only reports", () => {
    expect(
      assembleTickerDetail(
        emptyInput({
          reports: [
            {
              id: FIXTURE_ID,
              researchRunId: RUN_ID,
              ticker: "FIX1",
              sector: "Information Technology",
              agentName: "sector_scout",
              modelProvider: "fixture",
              outputJson: { direction: "long", catalyst: { summary: "Fixture" } },
              confidenceScore: 1,
              createdAtUtc: new Date("2026-03-02T15:00:00.000Z"),
              runAsOfUtc: new Date("2026-03-02T15:00:00.000Z"),
              runSessionWindow: "premarket",
            },
          ],
        }),
      ),
    ).toBeNull();
  });

  it("maps stored reports, grades, bars, news, and filings without inventing missing stats", () => {
    const detail = assembleTickerDetail(
      emptyInput({
        info: {
          securityName: "AAPL",
          sector: "Information Technology",
          industryGroup: "Technology Hardware",
          avgDollarVolume20d: "250000000",
          lastPrice: 100,
          flags: ["OTC_MARKET"],
        },
        quote: {
          last: 112,
          bid: 111.5,
          ask: 112.2,
          quoteTimeUtc: new Date("2026-03-02T20:00:00.000Z"),
        },
        reports: [
          {
            id: FIXTURE_ID,
            researchRunId: RUN_ID,
            ticker: "AAPL",
            sector: "Information Technology",
            agentName: "sector_scout",
            modelProvider: "fixture",
            outputJson: {
              direction: "long",
              setup_type: "fixture_setup",
              catalyst: { summary: "Fixture catalyst" },
              market_data: { market_cap: 1 },
            },
            confidenceScore: 10,
            createdAtUtc: new Date("2026-03-02T15:00:00.000Z"),
            runAsOfUtc: new Date("2026-03-02T15:00:00.000Z"),
            runSessionWindow: "premarket",
          },
          {
            id: REPORT_ID,
            researchRunId: RUN_ID,
            ticker: "AAPL",
            sector: "Information Technology",
            agentName: "sector_scout",
            modelProvider: "grok",
            outputJson: {
              company_name: "Apple Inc",
              direction: "upside_watch",
              setup_type: "earnings_gap_followthrough",
              catalyst: { summary: "Guidance raised" },
              why_not_to_trade: "Already extended",
              verified_facts: ["Revenue grew", 12],
              market_data: {
                market_cap: 2_000_000_000,
                relative_volume: 1.4,
                last: 108,
                day_change_pct: 3,
              },
              short_interest_context: {
                short_interest_pct_float: "12.5",
                days_to_cover: 2,
              },
              financial_snapshot: { shares_outstanding_trend: "stable" },
            },
            confidenceScore: 70,
            createdAtUtc: new Date("2026-03-01T15:00:00.000Z"),
            runAsOfUtc: new Date("2026-03-02T15:00:00.000Z"),
            runSessionWindow: "overnight",
          },
        ],
        gradings: [
          {
            id: GRADING_ID,
            candidateReportId: REPORT_ID,
            direction: "long",
            setupType: "earnings_gap_followthrough",
            confidenceScore: 70,
            reportDateUtc: new Date("2026-03-02T15:00:00.000Z"),
            entryPrice: 100,
            entryDateUtc: new Date("2026-03-02T05:00:00.000Z"),
            day1ReturnPct: "1.5",
            day5ReturnPct: -0.4,
          },
          {
            id: "88888888-8888-4888-8888-888888888888",
            candidateReportId: FIXTURE_ID,
            direction: "long",
            setupType: "fixture_setup",
            confidenceScore: 10,
            reportDateUtc: new Date("2026-03-02T15:00:00.000Z"),
            entryPrice: 1,
            entryDateUtc: new Date("2026-03-02T05:00:00.000Z"),
            day1ReturnPct: 99,
            day5ReturnPct: 99,
          },
        ],
        scorecard: {
          count: "1",
          day1HitRate: "100",
          day1AvgReturn: "1.5",
          day5HitRate: null,
          day5AvgReturn: null,
        },
        dailyBars: [
          {
            barTimeUtc: new Date("2026-03-02T05:00:00.000Z"),
            open: 109,
            high: 113,
            low: 108,
            close: 110,
            volume: 1_000_000,
            vwap: null,
          },
          {
            barTimeUtc: new Date("2026-02-27T05:00:00.000Z"),
            open: 99,
            high: 101,
            low: 98,
            close: 100,
            volume: 900_000,
            vwap: 99.5,
          },
        ],
        news: [
          {
            id: NEWS_ID,
            headline: "Apple updates guidance",
            url: "https://example.com/aapl",
            publishedAtUtc: new Date("2026-03-02T14:00:00.000Z"),
            summary: null,
          },
        ],
        filings: [
          {
            id: FILING_ID,
            formType: "4",
            filedAtUtc: new Date("2026-03-01T21:00:00.000Z"),
            documentUrl: "https://www.sec.gov/Archives/example",
            accessionNumber: "0000320193-26-000001",
          },
        ],
      }),
    );

    expect(detail).not.toBeNull();
    expect(tickerDetailResponseSchema.parse(detail)).toBeTruthy();
    expect(detail?.company.security_name).toBe("Apple Inc");
    expect(detail?.company.otc).toBe(true);
    expect(detail?.company.sector).toBe("Information Technology");
    expect(detail?.price.last).toBe(112);
    expect(detail?.price.bid).toBe(111.5);
    expect(detail?.price.ask).toBe(112.2);
    expect(detail?.price.day_change_pct).toBeCloseTo(12);
    expect(detail?.price.day_change_source).toBe("prior_daily_close");
    expect(detail?.stats.market_cap).toBe(2_000_000_000);
    expect(detail?.stats.float_shares).toBeNull();
    expect(detail?.stats.short_interest_pct_float).toBe(12.5);
    expect(detail?.stats.avg_dollar_volume_20d).toBe(250_000_000);
    expect(detail?.stats.latest_volume).toBe(1_000_000);
    expect(detail?.stats.shares_outstanding_trend).toBe("stable");
    expect(detail?.scorecard?.picks_count).toBe(1);
    expect(detail?.scorecard?.day1_avg_return).toBe(1.5);
    expect(detail?.picks).toHaveLength(1);
    expect(detail?.picks[0]).toMatchObject({
      id: REPORT_ID,
      direction: "upside_watch",
      setup_type: "earnings_gap_followthrough",
      catalyst_summary: "Guidance raised",
      why_not_to_trade: "Already extended",
      verified_facts: ["Revenue grew"],
      session_window: null,
      grading: {
        direction: "long",
        day1_return_pct: 1.5,
        day1_hit: true,
        day5_return_pct: -0.4,
        day5_hit: false,
      },
    });
    expect(detail?.daily_bars.map((bar) => bar.close)).toEqual([100, 110]);
    expect(detail?.daily_bars[1]?.pick_marker).toBe("entry");
    expect(detail?.daily_bars[0]?.pick_marker).toBeNull();
    expect(detail?.intraday_bars).toEqual([]);
    expect(detail?.news).toHaveLength(1);
    expect(detail?.filings[0]?.form_type).toBe("4");
  });

  it("uses the latest report day change when fewer than two daily bars exist", () => {
    const detail = assembleTickerDetail(
      emptyInput({
        symbol: "NVDA",
        info: {
          securityName: "Nvidia Corp",
          sector: "Information Technology",
          industryGroup: null,
          avgDollarVolume20d: null,
          lastPrice: null,
          flags: [],
        },
        reports: [
          {
            id: REPORT_ID,
            researchRunId: RUN_ID,
            ticker: "NVDA",
            sector: "Information Technology",
            agentName: "sector_scout",
            modelProvider: "grok",
            outputJson: {
              direction: "LONG",
              market_data: { day_change_pct: -1.25, last: 90 },
            },
            confidenceScore: null,
            createdAtUtc: new Date("2026-03-02T15:00:00.000Z"),
            runAsOfUtc: new Date("2026-03-02T15:00:00.000Z"),
            runSessionWindow: "premarket",
          },
        ],
      }),
    );
    expect(detail?.price.last).toBe(90);
    expect(detail?.price.day_change_pct).toBe(-1.25);
    expect(detail?.price.day_change_source).toBe("latest_report");
    expect(detail?.picks[0]?.direction).toBeNull();
    expect(detail?.picks[0]?.session_window).toBe("premarket");
    expect(detail?.company.otc).toBe(false);
    expect(detail?.daily_bars).toEqual([]);
  });

  it("measures a later-session quote against the newest daily close", () => {
    const detail = assembleTickerDetail(
      emptyInput({
        quote: { last: 121, bid: null, ask: null, quoteTimeUtc: new Date("2026-03-03T15:00:00.000Z") },
        dailyBars: [bar("2026-03-02T05:00:00.000Z", 110), bar("2026-02-27T05:00:00.000Z", 100)],
      }),
    );
    expect(detail?.price.last).toBe(121);
    expect(detail?.price.day_change_pct).toBeCloseTo(((121 - 110) / 110) * 100);
    expect(detail?.price.day_change_source).toBe("prior_daily_close");

    const singleBar = assembleTickerDetail(
      emptyInput({
        quote: { last: 121, bid: null, ask: null, quoteTimeUtc: new Date("2026-03-03T15:00:00.000Z") },
        dailyBars: [bar("2026-03-02T05:00:00.000Z", 110)],
      }),
    );
    expect(singleBar?.price.day_change_pct).toBeCloseTo(((121 - 110) / 110) * 100);
  });

  it("ignores a quote from an earlier session than the newest daily bar", () => {
    const detail = assembleTickerDetail(
      emptyInput({
        quote: { last: 50, bid: 49, ask: 51, quoteTimeUtc: new Date("2026-02-27T15:00:00.000Z") },
        dailyBars: [bar("2026-03-02T05:00:00.000Z", 110), bar("2026-02-27T05:00:00.000Z", 100)],
      }),
    );
    expect(detail?.price.last).toBe(110);
    expect(detail?.price.bid).toBeNull();
    expect(detail?.price.ask).toBeNull();
    expect(detail?.price.day_change_pct).toBeCloseTo(10);
    expect(detail?.price.quote_time_utc).toBeNull();
    expect(detail?.price.as_of_utc).toBe("2026-03-02T05:00:00.000Z");
  });
});
