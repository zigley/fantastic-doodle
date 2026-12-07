export const PACKAGE_NAME = "@mrd/shared" as const;
export const IMPLEMENTATION_PHASE = 2 as const;

export { parseUtcIso, toUtcIso } from "./utc.js";
export { isFixtureCandidate, MOCK_MARKET_DATA_TICKERS } from "./fixtures.js";
export {
  applyEnvFile,
  envBool,
  envInt,
  envString,
  findRepoRoot,
  loadProjectEnv,
} from "./env.js";
export {
  ensureEnvLoaded,
  getAppConfig,
  type AppConfig,
  type KillSwitches,
  type ScheduledJobSettings,
} from "./config.js";
export {
  INFORMATION_TECHNOLOGY_UNIVERSE,
  HEALTH_CARE_UNIVERSE,
  ENERGY_UNIVERSE,
  FINANCIALS_UNIVERSE,
  INDUSTRIALS_UNIVERSE,
  CONSUMER_DISCRETIONARY_UNIVERSE,
  STATIC_SEED_SECTORS,
  isStaticSeedSector,
  getTechnologySectorUniverse,
  getHealthCareSectorUniverse,
  getEnergySectorUniverse,
  getStaticSeedUniverse,
  type StaticSeedSector,
} from "./universe-seed.js";
export { sanitizeLlmMetadata, coerceToUuid, coerceToIsoTimestamp } from "./llm-output-sanitizer.js";
export {
  type UniverseType,
  type UniverseConfig,
  type UniverseCandidate,
  UNIVERSE_CONFIGS,
  STATIC_UNIVERSE_TYPES,
  isStaticUniverseType,
  computeMarketCap,
  compute20DayAvgDollarVolume,
  applyUniverseFilters,
  rankByLiquidity,
} from "./universe-builder.js";
export {
  isMarketHoliday,
  isWeekend,
  isTradingDay,
  addCalendarDaysET,
  formatNyDate,
  getLastMarketDay,
  getLastCompletedMarketSessionDate,
  isCompletedDailyBarStale,
  isDailyBarFromCompletedSession,
  getExpectedMarketDays,
  getNextTradingDay,
  getBarTradingDate,
  dailyBarWindowStartUtc,
  lastTradingDateET,
  nextTradingDateET,
  previousTradingDateET,
  tradingDayStartUtc,
  subtractUtcHours,
} from "./market-calendar.js";
