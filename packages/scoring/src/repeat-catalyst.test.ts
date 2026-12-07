import { describe, expect, it } from "vitest";
import {
  findRepeatCatalysts,
  parseSectorScoutSighting,
  repeatCatalystLookbackStart,
  type CatalystSighting,
} from "./repeat-catalyst.js";

const RUN_A = "11111111-1111-4111-8111-111111111111";
const RUN_B = "22222222-2222-4222-8222-222222222222";
const REPORT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REPORT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function sighting(overrides: Partial<CatalystSighting> = {}): CatalystSighting {
  const asOfUtc = overrides.asOfUtc ?? "2026-11-20T21:00:00.000Z";
  return {
    symbol: "AAPL",
    researchRunId: RUN_A,
    candidateReportId: REPORT_A,
    asOfUtc,
    recordedAtUtc: overrides.recordedAtUtc ?? asOfUtc,
    setupType: "breakout",
    catalystSummary: "Prior product launch",
    eventTimeUtc: null,
    novelty: "stale",
    sourceUrls: ["https://example.com/prior"],
    direction: "long",
    ...overrides,
  };
}

describe("repeatCatalystLookbackStart", () => {
  it("walks back a whole number of Eastern Time calendar days from the last session", () => {
    const start = repeatCatalystLookbackStart(new Date("2026-11-28T15:00:00.000Z"), 10);
    expect(start.toISOString()).toBe("2026-11-17T00:00:00.000Z");
  });

  it("rolls a Saturday observation back to Friday before counting calendar days", () => {
    const start = repeatCatalystLookbackStart(new Date("2026-11-28T15:00:00.000Z"), 1);
    expect(start.toISOString()).toBe("2026-11-26T00:00:00.000Z");
  });
});

describe("parseSectorScoutSighting", () => {
  it("reads setup and catalyst fields and skips rows that are not scout candidates", () => {
    const parsed = parseSectorScoutSighting({
      id: REPORT_A,
      researchRunId: RUN_A,
      ticker: "aapl",
      createdAtUtc: new Date("2026-11-20T21:00:00.000Z"),
      outputJson: {
        setup_type: "breakout",
        as_of_utc: "2026-11-20T21:00:00.000Z",
        direction: "long",
        catalyst: {
          summary: "Prior product launch",
          event_time: null,
          novelty: "stale",
          source_urls: ["https://example.com/prior"],
        },
      },
    });
    expect(parsed?.symbol).toBe("AAPL");
    expect(parsed?.setupType).toBe("breakout");
    expect(parsed?.recordedAtUtc).toBe("2026-11-20T21:00:00.000Z");

    expect(
      parseSectorScoutSighting({
        id: REPORT_B,
        researchRunId: RUN_B,
        ticker: "AAPL",
        createdAtUtc: new Date("2026-11-24T21:00:00.000Z"),
        outputJson: { note: "not a candidate" },
      }),
    ).toBeNull();
  });
});

describe("findRepeatCatalysts", () => {
  const prior = sighting();
  const laterBase = {
    researchRunId: RUN_B,
    candidateReportId: REPORT_B,
    asOfUtc: "2026-11-24T21:00:00.000Z",
  };

  it("ignores a symbol that is not starred and a first appearance", () => {
    expect(
      findRepeatCatalysts({
        watchlistSymbols: ["MSFT"],
        sightings: [prior, sighting(laterBase)],
        priorAlerts: [],
      }),
    ).toEqual([]);

    expect(
      findRepeatCatalysts({
        watchlistSymbols: ["AAPL"],
        sightings: [prior],
        priorAlerts: [],
      }),
    ).toEqual([]);
  });

  it("records a new setup when the starred ticker shows up with a different setup", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["aapl"],
      sightings: [prior, sighting({ ...laterBase, setupType: "gap_and_go", novelty: "stale" })],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("new_setup");
    expect(hit?.severity).toBe("warning");
    expect(hit?.sessionDateEt).toBe("2026-11-24");
    expect(hit?.priorSessionDateEt).toBe("2026-11-20");
    expect(hit?.fingerprint).toBe("setup:gap_and_go:2026-11-24");
    expect(hit?.message).toContain("new setup (gap_and_go, long)");
    expect(hit?.message).not.toMatch(/\$\d/);
  });

  it("treats a later catalyst event time as fresh news even when the summary is unchanged", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [
        sighting({
          novelty: "new",
          eventTimeUtc: "2026-11-18T15:00:00.000Z",
        }),
        sighting({
          ...laterBase,
          novelty: "updated",
          eventTimeUtc: "2026-11-24T15:00:00.000Z",
          catalystSummary: "Prior product launch",
          sourceUrls: ["https://example.com/prior"],
        }),
      ],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("earnings_or_news");
    expect(hit?.fingerprint).toContain("2026-11-24");
  });

  it("records a fresh earnings or news catalyst from a new source", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [
        prior,
        sighting({
          ...laterBase,
          setupType: "breakout",
          novelty: "new",
          catalystSummary: "Q4 earnings released",
          sourceUrls: ["https://example.com/earnings"],
        }),
      ],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("earnings_or_news");
    expect(hit?.message).toContain("fresh earnings catalyst");
    expect(hit?.fingerprint).toContain("https://example.com/earnings");
  });

  it("does not treat a stale repeat of the same story as news", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [
        prior,
        sighting({
          ...laterBase,
          novelty: "duplicate",
          catalystSummary: "Prior product launch",
          sourceUrls: ["https://example.com/prior"],
        }),
      ],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("reappeared_in_picks");
    expect(hit?.severity).toBe("info");
    expect(hit?.fingerprint).toBe("reappear:2026-11-24");
  });

  it("skips a same-session restatement and a fingerprint already stored", () => {
    const sameDay = sighting({
      ...laterBase,
      asOfUtc: "2026-11-20T22:30:00.000Z",
      novelty: "stale",
    });
    expect(
      findRepeatCatalysts({
        watchlistSymbols: ["AAPL"],
        sightings: [prior, sameDay],
        priorAlerts: [],
      }),
    ).toEqual([]);

    expect(
      findRepeatCatalysts({
        watchlistSymbols: ["AAPL"],
        sightings: [prior, sighting({ ...laterBase, novelty: "stale" })],
        priorAlerts: [{ symbol: "AAPL", fingerprint: "reappear:2026-11-24" }],
      }),
    ).toEqual([]);
  });

  it("treats a Saturday sighting as the Friday session", () => {
    const friday = sighting({
      asOfUtc: "2026-11-27T21:00:00.000Z",
      researchRunId: RUN_A,
      candidateReportId: REPORT_A,
    });
    const saturday = sighting({
      asOfUtc: "2026-11-28T16:00:00.000Z",
      researchRunId: RUN_B,
      candidateReportId: REPORT_B,
      novelty: "stale",
    });
    expect(
      findRepeatCatalysts({
        watchlistSymbols: ["AAPL"],
        sightings: [friday, saturday],
        priorAlerts: [],
      }),
    ).toEqual([]);
  });

  it("limits a focused scan to the newest sighting from that run", () => {
    const hits = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [prior, sighting({ ...laterBase, novelty: "stale" })],
      priorAlerts: [],
      focusRunId: RUN_A,
    });
    expect(hits).toEqual([]);

    const focused = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [prior, sighting({ ...laterBase, novelty: "stale" })],
      priorAlerts: [],
      focusRunId: RUN_B,
    });
    expect(focused).toHaveLength(1);
    expect(focused[0]?.researchRunId).toBe(RUN_B);
  });

  it("treats setup labels that differ only by case or spacing as the same setup", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [
        sighting({ setupType: "gap and go" }),
        sighting({
          ...laterBase,
          setupType: "Gap_And_Go",
          novelty: "stale",
        }),
      ],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("reappeared_in_picks");
    expect(hit?.fingerprint).toBe("reappear:2026-11-24");
  });

  it("keeps a just-stored scan when its model as-of is older than an earlier row", () => {
    const storedEarlier = sighting({
      asOfUtc: "2026-11-24T21:00:00.000Z",
      recordedAtUtc: "2026-11-20T21:00:00.000Z",
      setupType: "breakout",
    });
    const justStored = sighting({
      researchRunId: RUN_B,
      candidateReportId: REPORT_B,
      asOfUtc: "2026-11-18T21:00:00.000Z",
      recordedAtUtc: "2026-11-25T21:00:00.000Z",
      setupType: "gap_and_go",
      novelty: "stale",
    });
    const hits = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [storedEarlier, justStored],
      priorAlerts: [],
      focusRunId: RUN_B,
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.researchRunId).toBe(RUN_B);
    expect(hits[0]?.reason).toBe("new_setup");
    expect(hits[0]?.fingerprint).toBe("setup:gap_and_go:2026-11-18");
  });

  it("alerts on a same-session setup change from an earlier run", () => {
    const [hit] = findRepeatCatalysts({
      watchlistSymbols: ["AAPL"],
      sightings: [
        prior,
        sighting({
          researchRunId: RUN_B,
          candidateReportId: REPORT_B,
          asOfUtc: "2026-11-20T23:00:00.000Z",
          setupType: "opening_range_break",
          novelty: "unclear",
        }),
      ],
      priorAlerts: [],
    });
    expect(hit?.reason).toBe("new_setup");
    expect(hit?.sessionDateEt).toBe("2026-11-20");
  });
});
