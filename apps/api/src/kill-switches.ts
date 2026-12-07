export type KillSwitchConfig = {
  researchOnly: boolean;
  paperTradingOnly: boolean;
  killSwitchAlerts: boolean;
  killSwitchExecution: boolean;
};

export type PublicKillSwitches = {
  research_only: boolean;
  paper_trading_only: boolean;
  kill_switch_alerts: boolean;
  kill_switch_execution: boolean;
};

/**
 * Map internal camelCase kill-switch config onto the public snake_case
 * health contract consumed by the dashboard banner.
 */
export function toPublicKillSwitches(
  switches: KillSwitchConfig,
): PublicKillSwitches {
  return {
    research_only: switches.researchOnly,
    paper_trading_only: switches.paperTradingOnly,
    kill_switch_alerts: switches.killSwitchAlerts,
    kill_switch_execution: switches.killSwitchExecution,
  };
}
