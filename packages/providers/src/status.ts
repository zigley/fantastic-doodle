import { envBool, envString } from "@mrd/shared";
import { marketDataProviderNameSchema } from "./market-data/types.js";
import { createSecEdgarClient } from "./sec/edgar.js";
import { isMassiveConfigured } from "./market-data/massive.js";

export type SecretPresence = {
  present: boolean;
};

function presence(name: string): SecretPresence {
  const value = envString(name, "");
  return { present: value.length > 0 };
}

export function getProviderStatus() {
  const sec = createSecEdgarClient();
  const selectedRaw = envString("MARKET_DATA_PROVIDER", "mock");
  const selectedParsed = marketDataProviderNameSchema.safeParse(selectedRaw);
  const selected = selectedParsed.success ? selectedParsed.data : selectedRaw;
  return {
    market_data: {
      selected,
      recognized: selectedParsed.success,
      live: false,
      alpaca_api_key_id: presence("ALPACA_API_KEY_ID"),
      alpaca_api_secret_key: presence("ALPACA_API_SECRET_KEY"),
      massive_api_key: presence("MASSIVE_API_KEY"),
      polygon_api_key: presence("POLYGON_API_KEY"),
      massive_configured: isMassiveConfigured(),
      notes:
        selected === "mock"
          ? "Mock adapter returns labeled development fixtures only; OTC universe uses Massive when ENABLE_OTC_UNIVERSE=true and MASSIVE_API_KEY/POLYGON_API_KEY is set"
          : "Alpaca serves IT/Small Cap when selected; OTC universe still uses Massive (separate key) when enabled",
    },
    llm: {
      scan: envString("LLM_PROVIDER_SCAN", "grok"),
      document: envString("LLM_PROVIDER_DOCUMENT", "gemini"),
      worker: envString("LLM_PROVIDER_WORKER", "hermes"),
      orchestrator: envString("LLM_PROVIDER_ORCHESTRATOR", "grok"),
      grok_api_key: presence("GROK_API_KEY"),
      gemini_api_key: presence("GEMINI_API_KEY"),
      hermes_api_key: presence("HERMES_API_KEY"),
      http_transport_implemented: false,
    },
    sec: {
      user_agent_configured: sec.isUserAgentConfigured(),
      user_agent_is_placeholder: sec.isUserAgentPlaceholder(),
      http_transport_implemented: false,
    },
    fixtures: {
      enabled: envBool("ENABLE_DEV_FIXTURES", false),
    },
  };
}
