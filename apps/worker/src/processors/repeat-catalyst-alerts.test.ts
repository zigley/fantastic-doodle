import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";
import type { RepeatCatalystAlertsJob } from "../queues/payloads.js";

vi.mock("@mrd/db", () => ({
  listWatchlist: vi.fn(),
  listSectorScoutReportsForTickers: vi.fn(),
  listWatchlistCatalystFingerprints: vi.fn(),
  insertWatchlistCatalystAlerts: vi.fn(),
}));

import {
  insertWatchlistCatalystAlerts,
  listSectorScoutReportsForTickers,
  listWatchlist,
  listWatchlistCatalystFingerprints,
} from "@mrd/db";
import {
  processRepeatCatalystAlerts,
  recordRepeatCatalystAlerts,
} from "./repeat-catalyst-alerts.js";

const RUN_A = "11111111-1111-4111-8111-111111111111";
const RUN_B = "22222222-2222-4222-8222-222222222222";

function scoutReport(input: {
  id: string;
  researchRunId: string;
  ticker: string;
  asOfUtc: string;
  createdAtUtc?: string;
  setupType: string;
  summary: string;
  novelty: string;
  sourceUrl: string;
}) {
  return {
    id: input.id,
    researchRunId: input.researchRunId,
    ticker: input.ticker,
    createdAtUtc: new Date(input.createdAtUtc ?? input.asOfUtc),
    outputJson: {
      setup_type: input.setupType,
      as_of_utc: input.asOfUtc,
      direction: "long",
      catalyst: {
        summary: input.summary,
        event_time: null,
        novelty: input.novelty,
        source_urls: [input.sourceUrl],
      },
    },
  };
}

describe("recordRepeatCatalystAlerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listWatchlist).mockResolvedValue([
      { symbol: "AAPL", createdAtUtc: new Date("2026-11-01T00:00:00.000Z") },
    ]);
    vi.mocked(listWatchlistCatalystFingerprints).mockResolvedValue([]);
    vi.mocked(insertWatchlistCatalystAlerts).mockResolvedValue(1);
  });

  it("records a dashboard alert when a starred ticker repeats with a new setup", async () => {
    vi.mocked(listSectorScoutReportsForTickers).mockResolvedValue([
      scoutReport({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        researchRunId: RUN_A,
        ticker: "AAPL",
        asOfUtc: "2026-11-20T21:00:00.000Z",
        setupType: "breakout",
        summary: "Prior product launch",
        novelty: "stale",
        sourceUrl: "https://example.com/prior",
      }),
      scoutReport({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        researchRunId: RUN_B,
        ticker: "AAPL",
        asOfUtc: "2026-11-24T21:00:00.000Z",
        setupType: "gap_and_go",
        summary: "Prior product launch",
        novelty: "stale",
        sourceUrl: "https://example.com/prior",
      }),
    ]);

    const result = await recordRepeatCatalystAlerts({
      asOf: new Date("2026-11-24T22:00:00.000Z"),
      focusRunId: RUN_B,
    });

    expect(result).toEqual({ recorded: 1, considered: 1 });
    expect(insertWatchlistCatalystAlerts).toHaveBeenCalledWith([
      expect.objectContaining({
        symbol: "AAPL",
        reason: "new_setup",
        catalystFingerprint: "setup:gap_and_go:2026-11-24",
        researchRunId: RUN_B,
      }),
    ]);
  });

  it("records the scan that was just stored when its model as-of is older", async () => {
    vi.mocked(listSectorScoutReportsForTickers).mockResolvedValue([
      scoutReport({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        researchRunId: RUN_A,
        ticker: "AAPL",
        asOfUtc: "2026-11-24T21:00:00.000Z",
        createdAtUtc: "2026-11-20T21:00:00.000Z",
        setupType: "breakout",
        summary: "Prior product launch",
        novelty: "stale",
        sourceUrl: "https://example.com/prior",
      }),
      scoutReport({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        researchRunId: RUN_B,
        ticker: "AAPL",
        asOfUtc: "2026-11-18T21:00:00.000Z",
        createdAtUtc: "2026-11-25T21:00:00.000Z",
        setupType: "Gap And Go",
        summary: "Prior product launch",
        novelty: "stale",
        sourceUrl: "https://example.com/prior",
      }),
    ]);

    const result = await recordRepeatCatalystAlerts({
      asOf: new Date("2026-11-25T22:00:00.000Z"),
      focusRunId: RUN_B,
    });

    expect(result.recorded).toBe(1);
    expect(insertWatchlistCatalystAlerts).toHaveBeenCalledWith([
      expect.objectContaining({
        reason: "new_setup",
        catalystFingerprint: "setup:gap_and_go:2026-11-18",
        researchRunId: RUN_B,
      }),
    ]);
  });

  it("does nothing when the watchlist is empty", async () => {
    vi.mocked(listWatchlist).mockResolvedValue([]);
    const result = await recordRepeatCatalystAlerts({
      asOf: new Date("2026-11-24T22:00:00.000Z"),
    });
    expect(result).toEqual({ recorded: 0, considered: 0 });
    expect(listSectorScoutReportsForTickers).not.toHaveBeenCalled();
    expect(insertWatchlistCatalystAlerts).not.toHaveBeenCalled();
  });

  it("does not mention outbound delivery in the processor source", () => {
    const source = readFileSync(new URL("./repeat-catalyst-alerts.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/notify-alerts|ALERT_WEBHOOK|telegram|smtp|sendMail|twilio/i);
    expect(source).toMatch(/Dashboard only/);
  });
});

describe("processRepeatCatalystAlerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listWatchlist).mockResolvedValue([]);
  });

  it("accepts the scheduled payload and writes nothing for an empty watchlist", async () => {
    const job = {
      data: {
        jobId: "repeat-catalyst-after-close-scheduled",
        enqueuedAt: Date.now(),
        lookbackDays: 30,
      },
    } as Job<RepeatCatalystAlertsJob>;

    await processRepeatCatalystAlerts(job);

    expect(listWatchlist).toHaveBeenCalledTimes(1);
    expect(insertWatchlistCatalystAlerts).not.toHaveBeenCalled();
  });
});
