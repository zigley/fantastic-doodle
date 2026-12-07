import {
  computedIndicatorsSchema,
  emptyComputedIndicators,
  type ComputedIndicators,
  type ComputeIndicatorsRequest,
} from "@mrd/schemas";

export type IndicatorClient = {
  compute(request: ComputeIndicatorsRequest): Promise<ComputedIndicators>;
};

export class MarketEngineUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarketEngineUnavailableError";
  }
}

export function createMarketEngineClient(baseUrl: string): IndicatorClient {
  const root = baseUrl.replace(/\/$/, "");
  return {
    async compute(request: ComputeIndicatorsRequest): Promise<ComputedIndicators> {
      if (request.bars.length === 0) {
        return emptyComputedIndicators({
          symbol: request.symbol,
          timeframe: request.timeframe,
          as_of_utc: request.as_of_utc,
        });
      }
      let response: Response;
      try {
        response = await fetch(`${root}/v1/indicators`, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(request),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        throw new MarketEngineUnavailableError(
          `market-engine request failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const text = await response.text();
      if (!response.ok) {
        throw new MarketEngineUnavailableError(
          `market-engine HTTP ${response.status}: ${text}`,
        );
      }
      return computedIndicatorsSchema.parse(JSON.parse(text));
    },
  };
}
