import { describe, expect, it } from "vitest";
import { buildApp } from "../apps/api/src/app.js";
import { getAppConfig, type AppConfig } from "../packages/shared/src/index.js";

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...getAppConfig(), logLevel: "silent", ...overrides };
}

describe("GET /health kill-switch contract", () => {
  it("serializes snake_case keys the dashboard banner reads", async () => {
    const app = await buildApp(
      testConfig({
        killSwitches: {
          researchOnly: true,
          paperTradingOnly: true,
          killSwitchAlerts: true,
          killSwitchExecution: true,
        },
      }),
    );
    const response = await app.inject({ method: "GET", url: "/health" });
    const body = response.json() as { kill_switches: Record<string, unknown> };

    expect(body.kill_switches).toEqual({
      research_only: true,
      paper_trading_only: true,
      kill_switch_alerts: true,
      kill_switch_execution: true,
    });
    expect(body.kill_switches).not.toHaveProperty("researchOnly");
    expect(body.kill_switches).not.toHaveProperty("killSwitchExecution");
    await app.close();
  });
});
