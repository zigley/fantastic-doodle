export const PACKAGE_NAME = "@mrd/providers" as const;

export {
  ProviderCapabilityError,
  ProviderError,
  ProviderNotConfiguredError,
  StructuredOutputError,
} from "./errors.js";

export {
  AlpacaMarketDataProvider,
  type AlpacaMarketDataConfig,
  type MarketSnapshot,
  type NewsArticle,
} from "./market-data/alpaca.js";
export {
  MassiveStocksClient,
  createMassiveStocksClient,
  isMassiveConfigured,
  isMassiveEntitlementError,
  resolveMassiveApiKey,
  massiveTimestampToIso,
  MASSIVE_BASIC_MIN_INTERVAL_MS,
  MASSIVE_EOD_GAP_MAX_LOOKBACK_DAYS,
  MASSIVE_NOT_AUTHORIZED_CODE,
  MASSIVE_DEFAULT_BASE_URL,
  MASSIVE_LEGACY_BASE_URL,
  type MassiveClientConfig,
  type MassiveDailyBar,
  type MassiveOtcTicker,
  type MassiveSnapshotOptions,
} from "./market-data/massive.js";
export {
  createMarketDataProvider,
  resolveMarketDataProviderName,
} from "./market-data/factory.js";
export {
  FIXTURE_ASSETS,
  FIXTURE_DAILY_BARS,
  FIXTURE_DATA_QUALITY_FLAGS,
  FIXTURE_DISCLAIMER,
  fixtureDailyBarRange,
  ohlcAverageVwap,
} from "./market-data/fixtures.js";
export { MockMarketDataProvider } from "./market-data/mock.js";
export { fetchScoutSnapshots } from "./market-data/scout-snapshots.js";
export {
  corporateActionSchema,
  earningsEventSchema,
  marketAssetSchema,
  marketDataEnvelopeSchema,
  marketDataProviderNameSchema,
  marketQuoteSchema,
  optionalSnapshotSchema,
  type CorporateAction,
  type EarningsEvent,
  type MarketAsset,
  type MarketDataProvider,
  type MarketDataProviderName,
  type MarketDataResult,
  type MarketQuote,
  type OptionalSnapshot,
} from "./market-data/types.js";

export { createLlmProvider, resolveLlmProviderName } from "./llm/factory.js";
export { MockLlmProvider, ScriptedLlmTransport } from "./llm/mock.js";
export {
  GeminiLlmProvider,
  GrokLlmProvider,
  HermesLlmProvider,
  createGeminiLlmProvider,
  createGrokLlmProvider,
  createHermesLlmProvider,
} from "./llm/providers.js";
export { extractJsonText, generateStructuredWithTransport } from "./llm/structured.js";
export type {
  LlmCallRecord,
  LlmCompletion,
  LlmDeadLetter,
  LlmProvider,
  LlmTransport,
  LlmUsage,
  StructuredGenerationRequest,
} from "./llm/types.js";

export { SecEdgarClient, createSecEdgarClient } from "./sec/edgar.js";
export {
  FIXTURE_SEC_DATA_QUALITY_FLAGS,
  FIXTURE_SEC_DISCLAIMER,
  FIXTURE_SEC_FILINGS,
  type FixtureSecFiling,
} from "./sec/fixtures.js";
export {
  PHASE2_SEC_FORMS,
  type SecCompanyFacts,
  type SecCompanySubmissions,
  type SecEdgarProvider,
} from "./sec/types.js";
export { getProviderStatus, type SecretPresence } from "./status.js";
