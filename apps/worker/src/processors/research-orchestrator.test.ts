import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Job } from "bullmq";
import { processResearchOrchestrator } from "./research-orchestrator.js";

vi.mock("@mrd/db", () => ({
  getDb: vi.fn(() => ({})),
  getResearchRunById: vi.fn(),
  listCandidateReports: vi.fn(),
  replaceTradePlansForRun: vi.fn(),
  insertAgentLlmCall: vi.fn(),
}));

vi.mock("@mrd/providers", () => ({
  createLlmProvider: vi.fn(),
}));

vi.mock("@mrd/shared", () => ({
  getAppConfig: vi.fn(() => ({
    enableDevFixtures: true,
  })),
}));

import {
  getResearchRunById,
  listCandidateReports,
  replaceTradePlansForRun,
} from "@mrd/db";
import { getAppConfig } from "@mrd/shared";

describe("processResearchOrchestrator", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAppConfig).mockReturnValue({
      enableDevFixtures: true,
    } as ReturnType<typeof getAppConfig>);
  });

  it("replaces the run's plans in one call so concurrent jobs cannot unique-crash", async () => {
    vi.mocked(getResearchRunById).mockResolvedValue({
      id: "run-orch",
      asOfUtc: new Date("2026-09-22T11:00:00Z"),
    } as never);

    vi.mocked(listCandidateReports).mockResolvedValue([
      {
        id: "cand-aapl",
        ticker: "AAPL",
        agentName: "sector_scout",
        outputJson: {
          catalyst_verification: { verification_status: "verified" },
          technical_analysis: { setup_status: "eligible", trade_horizon: "swing" },
        },
      },
      {
        id: "cand-msft",
        ticker: "MSFT",
        agentName: "sector_scout",
        outputJson: {
          catalyst_verification: { verification_status: "unverified" },
          technical_analysis: { setup_status: "ineligible" },
        },
      },
    ] as never);

    vi.mocked(replaceTradePlansForRun).mockResolvedValue(undefined);

    const job = {
      data: {
        jobId: "orch-1",
        enqueuedAt: Date.now(),
        researchRunId: "550e8400-e29b-41d4-a716-446655440000",
      },
    } as unknown as Job;

    await expect(processResearchOrchestrator(job)).resolves.toBeUndefined();

    expect(replaceTradePlansForRun).toHaveBeenCalledTimes(1);
    expect(replaceTradePlansForRun).toHaveBeenCalledWith(
      "550e8400-e29b-41d4-a716-446655440000",
      expect.arrayContaining([
        expect.objectContaining({
          researchRunId: "550e8400-e29b-41d4-a716-446655440000",
          ticker: "AAPL",
          classification: "eligible_long",
        }),
        expect.objectContaining({
          researchRunId: "550e8400-e29b-41d4-a716-446655440000",
          ticker: "MSFT",
          classification: "rejected",
        }),
      ]),
    );
    const plans = vi.mocked(replaceTradePlansForRun).mock.calls[0]?.[1];
    expect(plans).toHaveLength(2);
  });
});
