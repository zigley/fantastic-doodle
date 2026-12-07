import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderNotConfiguredError } from "@mrd/providers";
import { getAppConfig } from "@mrd/shared";
import {
  insertSourceDocument,
  insertSourceRawPayload,
  upsertSecFiling,
} from "@mrd/db";
import type { IngestSecFilingsJob } from "../queues/payloads.js";

vi.mock("@mrd/db", () => ({
  insertSourceDocument: vi.fn(async () => ({ id: "doc-1" })),
  insertSourceRawPayload: vi.fn(async () => ({ id: "raw-1" })),
  upsertSecFiling: vi.fn(async () => ({ id: "filing-1" })),
}));

vi.mock("@mrd/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@mrd/shared")>();
  return {
    ...actual,
    getAppConfig: vi.fn(),
  };
});

import { ingestSecFilings } from "./sec-filings.js";

function job(overrides: Partial<IngestSecFilingsJob> = {}): IngestSecFilingsJob {
  return {
    jobId: "job-sec-1",
    enqueuedAt: Date.now(),
    tickers: ["FIX1"],
    filingTypes: ["8-K", "10-Q", "10-K"],
    lookbackDays: 90,
    ...overrides,
  };
}

describe("ingestSecFilings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SEC_USER_AGENT;
  });

  it("fails closed without a real SEC_USER_AGENT when fixtures are off", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: false } as ReturnType<
      typeof getAppConfig
    >);
    await expect(ingestSecFilings(job())).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
    expect(upsertSecFiling).not.toHaveBeenCalled();
  });

  it("rejects placeholder SEC_USER_AGENT values", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: false } as ReturnType<
      typeof getAppConfig
    >);
    process.env.SEC_USER_AGENT = "TestApp/1.0 (contact@example.com)";
    await expect(ingestSecFilings(job())).rejects.toBeInstanceOf(
      ProviderNotConfiguredError,
    );
  });

  it("persists labeled FIX1 fixture filings when fixtures are on", async () => {
    vi.mocked(getAppConfig).mockReturnValue({ enableDevFixtures: true } as ReturnType<
      typeof getAppConfig
    >);
    const result = await ingestSecFilings(job());
    expect(result.provider).toBe("mock");
    expect(result.filingsPersisted).toBe(2);
    expect(insertSourceDocument).toHaveBeenCalled();
    expect(insertSourceRawPayload).toHaveBeenCalled();
    expect(upsertSecFiling).toHaveBeenCalledTimes(2);
    const first = vi.mocked(upsertSecFiling).mock.calls[0]?.[0];
    expect(first?.ticker).toBe("FIX1");
    expect(first?.accessionNumber ?? "").toMatch(/^0000000001-26-/);
  });
});
