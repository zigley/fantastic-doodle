import { describe, expect, it, vi } from "vitest";

vi.mock("@mrd/shared", () => ({
  loadProjectEnv: vi.fn(),
}));

import { loadProjectEnv } from "@mrd/shared";
import { loadDashboardEnv } from "./dashboard-env.js";

describe("loadDashboardEnv", () => {
  it("loads the repo-root env used by API/runbook SESSION_SECRET", () => {
    vi.mocked(loadProjectEnv).mockClear();
    loadDashboardEnv();
    expect(loadProjectEnv).toHaveBeenCalledOnce();
  });

  it("does not throw when the repo root cannot be found", () => {
    vi.mocked(loadProjectEnv).mockImplementationOnce(() => {
      throw new Error("Could not find repository root (pnpm-workspace.yaml)");
    });
    expect(() => loadDashboardEnv()).not.toThrow();
  });
});
