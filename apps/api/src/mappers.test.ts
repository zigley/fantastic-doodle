import { describe, expect, it } from "vitest";
import type { candidateReports, researchRuns } from "@mrd/db";
import { mapCandidateReport, mapResearchRun, mapUniverseMember } from "./mappers.js";

type CandidateReportRow = typeof candidateReports.$inferSelect;
type ResearchRunRow = typeof researchRuns.$inferSelect;

const RUN_ID = "11111111-1111-4111-8111-111111111111";

function runRow(
  overrides: Partial<ResearchRunRow> = {},
): ResearchRunRow {
  return {
    id: RUN_ID,
    asOfUtc: new Date("2026-09-24T15:00:00.000Z"),
    sessionWindow: "premarket",
    status: "queued",
    sector: "Information Technology",
    startedAtUtc: new Date("2026-09-24T15:00:00.000Z"),
    finishedAtUtc: null,
    failureSummary: null,
    createdAtUtc: new Date("2026-09-24T15:00:00.000Z"),
    ...overrides,
  };
}

describe("mapResearchRun", () => {
  it("keeps stored session windows", () => {
    expect(mapResearchRun(runRow()).session_window).toBe("premarket");
  });

  it("nulls unknown session windows instead of failing the run list", () => {
    expect(
      mapResearchRun(runRow({ sessionWindow: "overnight" })).session_window,
    ).toBeNull();
    expect(
      mapResearchRun(runRow({ sessionWindow: "pre-market" })).session_window,
    ).toBeNull();
    expect(() => mapResearchRun(runRow({ sessionWindow: "overnight" }))).not.toThrow();
  });
});

function report(
  outputJson: Record<string, unknown>,
  overrides: Partial<CandidateReportRow> = {},
): CandidateReportRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    researchRunId: RUN_ID,
    ticker: "NVDA",
    sector: "Information Technology",
    agentName: "sector_scout",
    promptVersion: "sector-scout-v1",
    modelProvider: "grok",
    modelName: "grok-2",
    inputHash: "abc",
    outputJson,
    evidenceScore: null,
    confidenceScore: 70,
    createdAtUtc: new Date("2026-09-24T15:00:00.000Z"),
    ...overrides,
  };
}

describe("mapCandidateReport", () => {
  it("keeps stored scout directions instead of requiring LONG or SHORT", () => {
    for (const direction of [
      "long",
      "upside_watch",
      "downside_watch",
      "avoid",
    ] as const) {
      const mapped = mapCandidateReport(
        report({
          company_name: "NVIDIA",
          direction,
          horizon: "position_1_12w",
          catalyst: {
            summary: "Guidance raised",
            verification_status: "verified",
          },
          scores: { total: 82 },
          why_not_to_trade: "Already extended",
          setup_type: " gap_down ",
        }),
      );
      expect(mapped.direction).toBe(direction);
      expect(mapped.setup_type).toBe("gap_down");
      expect(mapped.horizon).toBe("position_1_12w");
      expect(mapped.catalyst_summary).toBe("Guidance raised");
      expect(mapped.catalyst_verified).toBeNull();
      expect(mapped.score_total).toBe(82);
    }
  });

  it("drops unknown directions and malformed output instead of failing the list", () => {
    expect(mapCandidateReport(report({ direction: "LONG" })).direction).toBeNull();
    expect(
      mapCandidateReport(report({ company_name: 12, scores: { total: "82" } }))
        .company_name,
    ).toBeNull();
    expect(
      mapCandidateReport(report({ scores: { total: "82" } })).score_total,
    ).toBeNull();
    expect(() =>
      mapCandidateReport({
        ...report({}),
        outputJson: ["not", "an", "object"] as unknown as Record<string, unknown>,
      }),
    ).not.toThrow();
  });

  it("uses the independent verifier status, not the scout claim", () => {
    const mapped = mapCandidateReport(
      report({
        catalyst: {
          summary: "Guidance raised",
          verification_status: "verified",
        },
        catalyst_verification: {
          verification_status: "rejected",
        },
      }),
    );
    expect(mapped.catalyst_verified).toBe(false);
    expect(mapped.catalyst_verification_status).toBe("rejected");
  });

  it("maps every real verification status", () => {
    const cases = [
      ["verified", true],
      ["partially_verified", false],
      ["insufficient_evidence", false],
      ["rejected", false],
    ] as const;
    for (const [status, verified] of cases) {
      const mapped = mapCandidateReport(
        report({
          catalyst_verification: { verification_status: status },
        }),
      );
      expect(mapped.catalyst_verification_status).toBe(status);
      expect(mapped.catalyst_verified).toBe(verified);
    }
  });
});

describe("mapUniverseMember", () => {
  it("passes through stored name, sector, eligibility, and exclusion reason", () => {
    expect(
      mapUniverseMember({
        ticker: "MSFT",
        securityName: "Microsoft Corp",
        sector: "Information Technology",
        eligible: false,
        exclusionReason: "  price_below_min  ",
      }),
    ).toEqual({
      ticker: "MSFT",
      security_name: "Microsoft Corp",
      sector: "Information Technology",
      eligible: false,
      exclusion_reason: "price_below_min",
    });
  });

  it("drops a security name that only echoes the ticker (dynamic OTC rows)", () => {
    const mapped = mapUniverseMember({
      ticker: "ABCD",
      securityName: "abcd",
      sector: "OTC",
      eligible: true,
      exclusionReason: "",
    });
    expect(mapped?.security_name).toBeNull();
    expect(mapped?.exclusion_reason).toBeNull();
  });

  it("returns null instead of throwing when ticker or sector is blank", () => {
    expect(
      mapUniverseMember({
        ticker: "   ",
        securityName: "Blank Ticker",
        sector: "OTC",
        eligible: true,
        exclusionReason: null,
      }),
    ).toBeNull();
    expect(
      mapUniverseMember({
        ticker: "MSFT",
        securityName: "Microsoft Corp",
        sector: "",
        eligible: true,
        exclusionReason: null,
      }),
    ).toBeNull();
  });

  it("treats a null security name as missing rather than throwing", () => {
    expect(
      mapUniverseMember({
        ticker: "MSFT",
        securityName: null,
        sector: "Information Technology",
        eligible: true,
        exclusionReason: null,
      }),
    ).toMatchObject({
      ticker: "MSFT",
      security_name: null,
      sector: "Information Technology",
    });
  });
});
