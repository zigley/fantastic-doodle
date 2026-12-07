import { envBool, envInt, envString, loadProjectEnv } from "./env.js";

export type KillSwitches = {
  researchOnly: boolean;
  paperTradingOnly: boolean;
  killSwitchAlerts: boolean;
  killSwitchExecution: boolean;
};

export type ScheduledJobSettings = {
  enableScheduledJobs: boolean;
  enableScheduledUniverseScan: boolean;
  enableScheduledMarketDataIngest: boolean;
  enableScheduledSecFilingsIngest: boolean;
  enableScheduledNewsIngest: boolean;
};

export type AppConfig = {
  nodeEnv: string;
  logLevel: string;
  displayTimezone: string;
  apiHost: string;
  apiPort: number;
  databaseUrl: string;
  redisUrl: string;
  enableDevFixtures: boolean;
  marketEngineBaseUrl: string;
  killSwitches: KillSwitches;
  scheduledJobs: ScheduledJobSettings;
};

let loaded = false;

export function ensureEnvLoaded(start = process.cwd()): void {
  if (loaded) {
    return;
  }
  loadProjectEnv(start);
  loaded = true;
}

export function getAppConfig(start = process.cwd()): AppConfig {
  ensureEnvLoaded(start);
  const enableScheduledJobs = envBool("ENABLE_SCHEDULED_JOBS", false);
  return {
    nodeEnv: envString("NODE_ENV", "development"),
    logLevel: envString("LOG_LEVEL", "info"),
    displayTimezone: envString("DISPLAY_TIMEZONE", "America/Denver"),
    apiHost: envString("API_HOST", "127.0.0.1"),
    apiPort: envInt("API_PORT", 3001),
    databaseUrl: envString(
      "DATABASE_URL",
      "postgresql://mrd:mrd_dev_only_change_me@127.0.0.1:5433/mrd",
    ),
    redisUrl: envString("REDIS_URL", "redis://127.0.0.1:6379"),
    enableDevFixtures: envBool("ENABLE_DEV_FIXTURES", false),
    marketEngineBaseUrl: envString(
      "MARKET_ENGINE_BASE_URL",
      "http://127.0.0.1:8001",
    ),
    killSwitches: {
      researchOnly: envBool("RESEARCH_ONLY", true),
      paperTradingOnly: envBool("PAPER_TRADING_ONLY", true),
      killSwitchAlerts: envBool("KILL_SWITCH_ALERTS", true),
      killSwitchExecution: envBool("KILL_SWITCH_EXECUTION", true),
    },
    scheduledJobs: {
      enableScheduledJobs,
      enableScheduledUniverseScan:
        enableScheduledJobs && envBool("ENABLE_SCHEDULED_UNIVERSE_SCAN", false),
      enableScheduledMarketDataIngest:
        enableScheduledJobs && envBool("ENABLE_SCHEDULED_MARKET_DATA_INGEST", false),
      enableScheduledSecFilingsIngest:
        enableScheduledJobs && envBool("ENABLE_SCHEDULED_SEC_FILINGS_INGEST", false),
      enableScheduledNewsIngest:
        enableScheduledJobs && envBool("ENABLE_SCHEDULED_NEWS_INGEST", true),
    },
  };
}
