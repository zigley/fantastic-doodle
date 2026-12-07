import { describe, expect, it } from "vitest";
import { toPublicKillSwitches } from "./kill-switches.js";

describe("toPublicKillSwitches", () => {
  it("emits snake_case keys the dashboard banner reads", () => {
    expect(
      toPublicKillSwitches({
        researchOnly: true,
        paperTradingOnly: true,
        killSwitchAlerts: true,
        killSwitchExecution: true,
      }),
    ).toEqual({
      research_only: true,
      paper_trading_only: true,
      kill_switch_alerts: true,
      kill_switch_execution: true,
    });
  });

  it("preserves disabled (unsafe) flags instead of dropping them", () => {
    expect(
      toPublicKillSwitches({
        researchOnly: false,
        paperTradingOnly: false,
        killSwitchAlerts: false,
        killSwitchExecution: false,
      }),
    ).toEqual({
      research_only: false,
      paper_trading_only: false,
      kill_switch_alerts: false,
      kill_switch_execution: false,
    });
  });
});
