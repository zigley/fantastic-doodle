import { envString } from "@mrd/shared";
import { ProviderCapabilityError } from "../errors.js";
import { AlpacaMarketDataProvider } from "./alpaca.js";
import { MockMarketDataProvider } from "./mock.js";
import {
  marketDataProviderNameSchema,
  type MarketDataProvider,
  type MarketDataProviderName,
} from "./types.js";

export function resolveMarketDataProviderName(
  raw = envString("MARKET_DATA_PROVIDER", "mock"),
): MarketDataProviderName {
  const parsed = marketDataProviderNameSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderCapabilityError(
      `Unknown MARKET_DATA_PROVIDER "${raw}". Use mock, alpaca, or databento.`,
      "UNKNOWN_MARKET_DATA_PROVIDER",
    );
  }
  return parsed.data;
}

export function createMarketDataProvider(
  name = resolveMarketDataProviderName(),
): MarketDataProvider {
  switch (name) {
    case "mock":
      return new MockMarketDataProvider();
    case "alpaca":
      return new AlpacaMarketDataProvider({
        apiKeyId: envString("ALPACA_API_KEY_ID", ""),
        apiSecretKey: envString("ALPACA_API_SECRET_KEY", ""),
        dataBaseUrl: envString("ALPACA_DATA_BASE_URL", "https://data.alpaca.markets"),
        paperBaseUrl: envString(
          "ALPACA_PAPER_BASE_URL",
          "https://paper-api.alpaca.markets",
        ),
        feed: envString("ALPACA_DATA_FEED", "iex"),
      });
    case "databento":
      throw new ProviderCapabilityError(
        "Databento adapter is reserved and not implemented. Domain logic should depend on MarketDataProvider only.",
        "DATABENTO_NOT_IMPLEMENTED",
      );
    default: {
      const exhaustive: never = name;
      throw new ProviderCapabilityError(
        `Unhandled market-data provider: ${exhaustive}`,
      );
    }
  }
}
