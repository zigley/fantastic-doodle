/**
 * Tests for pick grading bugs fixed in PR #76
 * These tests use real @mrd/shared exports (not mocks) to verify calendar logic.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { processGradePicks, type GradePicksJob } from "./grade-picks.js";
import type { Job } from "bullmq";

// Mock only the database, not the calendar
vi.mock("@mrd/db", () => ({
  listUngradedCandidateReports: vi.fn(),
  listMarketBars: vi.fn(),
  upsertPickGrading: vi.fn(),
  listGradingsNeedingExtras: vi.fn().mockResolvedValue([]),
  updatePickGradingExtras: vi.fn(),
}));

describe("processGradePicks - Bug fixes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Bug #1: should re-process picks with null day5 fields", async () => {
    const { listUngradedCandidateReports } = await import("@mrd/db");
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now(), lookbackDays: 90 },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    expect(listUngradedCandidateReports).toHaveBeenCalledWith(90);
  });

  it("Bug #2: should fetch bars with sufficient limit and sort ascending", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const reportDate = new Date("2026-11-03T17:00:00Z"); // After close on Monday Nov 3
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: reportDate,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-07T05:00:00Z"), open: 182, close: 183 },
      { barTimeUtc: new Date("2026-11-04T05:00:00Z"), open: 175, close: 176 }, // Entry: Tue Nov 4
      { barTimeUtc: new Date("2026-11-05T05:00:00Z"), open: 176, close: 177 },
      { barTimeUtc: new Date("2026-11-06T05:00:00Z"), open: 177, close: 179 },
      { barTimeUtc: new Date("2026-11-10T05:00:00Z"), open: 183, close: 184 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    expect(listMarketBars).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "AAPL",
        timeframe: "1Day",
        limit: 20,
      })
    );

    expect(upsertPickGrading).toHaveBeenCalledWith(
      expect.objectContaining({
        ticker: "AAPL",
        entryPrice: 175, // Nov 4 bar open
        day1ExitPrice: 176, // Nov 4 bar close
      })
    );
  });

  it("Bug #3: EDT after-close report enters next trading day", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const afterCloseReport = new Date("2026-06-10T21:00:00Z"); // 5 PM EDT Wed Jun 10
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: afterCloseReport,
      },
    ]);

    // Real bar timestamps: midnight ET = 04:00 UTC in EDT
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-06-11T04:00:00Z"), open: 175, close: 176 }, // Entry: Thu Jun 11
      { barTimeUtc: new Date("2026-06-12T04:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Bug #3: EST premarket report enters same trading day", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const premarketReport = new Date("2026-12-10T12:00:00Z"); // 7 AM EST Thu Dec 10
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: premarketReport,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-12-10T05:00:00Z"), open: 175, close: 176 }, // Entry: Thu Dec 10
      { barTimeUtc: new Date("2026-12-11T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Bug #3: Friday after-close enters Monday", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const fridayReport = new Date("2026-11-20T22:00:00Z"); // 5 PM EST Fri Nov 20
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: fridayReport,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-23T05:00:00Z"), open: 175, close: 176 }, // Entry: Mon Nov 23
      { barTimeUtc: new Date("2026-11-24T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Bug #3: Thanksgiving 2026 holiday skipped", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const beforeThanksgiving = new Date("2026-11-25T22:00:00Z"); // 5 PM EST Wed Nov 25
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: beforeThanksgiving,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-27T05:00:00Z"), open: 175, close: 176 }, // Entry: Fri Nov 27
      { barTimeUtc: new Date("2026-11-30T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Juneteenth 2026 holiday skipped", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const beforeJuneteenth = new Date("2026-06-18T21:00:00Z"); // 5 PM EDT Thu Jun 18
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: beforeJuneteenth,
      },
    ]);

    // Real bar timestamps: midnight ET = 04:00 UTC in EDT
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-06-22T04:00:00Z"), open: 175, close: 176 }, // Entry: Mon Jun 22
      { barTimeUtc: new Date("2026-06-23T04:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Thanksgiving 2027 holiday skipped", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const beforeThanksgiving2027 = new Date("2027-11-24T22:00:00Z"); // 5 PM EST Wed Nov 24
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: beforeThanksgiving2027,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2027-11-26T05:00:00Z"), open: 175, close: 176 }, // Entry: Fri Nov 26
      { barTimeUtc: new Date("2027-11-29T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Friday Oct 30 2026 after-close enters Monday Nov 2 and matches 05:00Z bar", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const fridayOct30 = new Date("2026-10-30T21:00:00Z"); // 5 PM EDT Fri Oct 30 (before DST ends)
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: fridayOct30,
      },
    ]);

    // Real bar timestamps: Fri Oct 30 at 04:00 UTC (EDT), Mon Nov 2 at 05:00 UTC (EST after DST ends)
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-10-30T04:00:00Z"), open: 170, close: 171 }, // Fri Oct 30 (EDT)
      { barTimeUtc: new Date("2026-11-02T05:00:00Z"), open: 175, close: 176 }, // Entry: Mon Nov 2 (EST)
      { barTimeUtc: new Date("2026-11-03T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175); // Entered Mon Nov 2, matched 05:00Z bar
  });

  it("Premarket on Saturday advances to Monday", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const saturdayMorning = new Date("2026-11-07T12:00:00Z"); // 7 AM EST Sat Nov 7
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: saturdayMorning,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-09T05:00:00Z"), open: 175, close: 176 }, // Entry: Mon Nov 9
      { barTimeUtc: new Date("2026-11-10T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("Premarket on Thanksgiving 2026 advances to Friday", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const thanksgivingMorning = new Date("2026-11-26T12:00:00Z"); // 7 AM EST Thu Nov 26 (Thanksgiving)
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: thanksgivingMorning,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-27T05:00:00Z"), open: 175, close: 176 }, // Entry: Fri Nov 27
      { barTimeUtc: new Date("2026-11-30T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175);
  });

  it("After-open on weekday enters next day", async () => {
    const { listUngradedCandidateReports, listMarketBars, upsertPickGrading } = await import("@mrd/db");
    
    const tuesdayAfternoon = new Date("2026-11-03T19:00:00Z"); // 2 PM EST Tue Nov 3
    
    (listUngradedCandidateReports as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "report-1",
        ticker: "AAPL",
        researchRunId: "run-1",
        outputJson: { direction: "long", setup_type: "breakout" },
        confidenceScore: 75,
        createdAtUtc: tuesdayAfternoon,
      },
    ]);

    // Real bar timestamps: midnight ET = 05:00 UTC in EST
    (listMarketBars as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([
      { barTimeUtc: new Date("2026-11-03T05:00:00Z"), open: 170, close: 171 }, // Tue Nov 3
      { barTimeUtc: new Date("2026-11-04T05:00:00Z"), open: 175, close: 176 }, // Entry: Wed Nov 4
      { barTimeUtc: new Date("2026-11-05T05:00:00Z"), open: 176, close: 177 },
    ]);

    (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});

    const job = {
      data: { jobId: "test", enqueuedAt: Date.now() },
    } as unknown as Job<GradePicksJob>;

    await processGradePicks(job);

    const call = (upsertPickGrading as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    expect(call?.entryPrice).toBe(175); // Entered Wed Nov 4
  });
});
