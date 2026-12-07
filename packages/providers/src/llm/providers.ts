import { envString } from "@mrd/shared";
import { ProviderCapabilityError, ProviderNotConfiguredError } from "../errors.js";
import { generateStructuredWithTransport } from "./structured.js";
import {
  GeminiHttpTransport,
  GrokHttpTransport,
  HermesHttpTransport,
} from "./http-transports.js";
import type {
  LlmProvider,
  LlmTransport,
  StructuredGenerationRequest,
} from "./types.js";
import type { ModelProvider } from "@mrd/schemas";

type RemoteProviderOptions = {
  apiKey: string;
  modelName: string;
  baseUrl: string;
  transport?: LlmTransport;
};

abstract class RemoteLlmProvider implements LlmProvider {
  abstract readonly providerName: ModelProvider;

  constructor(protected readonly options: RemoteProviderOptions) {}

  isConfigured(): boolean {
    return this.options.apiKey.length > 0 && this.options.modelName.length > 0;
  }

  generateStructured<T>(input: StructuredGenerationRequest<T>): Promise<T> {
    if (!this.isConfigured()) {
      throw new ProviderNotConfiguredError(
        `${this.providerName} API key and model name are not configured`,
      );
    }
    if (this.options.transport === undefined) {
      throw new ProviderCapabilityError(
        `${this.providerName} HTTP transport is not available`,
        "LLM_TRANSPORT_NOT_IMPLEMENTED",
      );
    }
    return generateStructuredWithTransport(this.providerName, this.options.transport, {
      ...input,
      modelName: input.modelName || this.options.modelName,
    });
  }
}

export class GrokLlmProvider extends RemoteLlmProvider {
  readonly providerName = "grok" as const;
}

export class GeminiLlmProvider extends RemoteLlmProvider {
  readonly providerName = "gemini" as const;
}

export class HermesLlmProvider extends RemoteLlmProvider {
  readonly providerName = "hermes" as const;
}

export function createGrokLlmProvider(): GrokLlmProvider {
  const apiKey = envString("GROK_API_KEY", "");
  const modelName = envString("GROK_MODEL", "");
  const baseUrl = envString("GROK_BASE_URL", "https://api.x.ai/v1");

  const config: RemoteProviderOptions = {
    apiKey,
    modelName,
    baseUrl,
  };

  if (apiKey.length > 0 && modelName.length > 0) {
    config.transport = new GrokHttpTransport({ apiKey, baseUrl, modelName });
  }

  return new GrokLlmProvider(config);
}

export function createGeminiLlmProvider(): GeminiLlmProvider {
  const apiKey = envString("GEMINI_API_KEY", "");
  const modelName = envString("GEMINI_MODEL", "");

  const config: RemoteProviderOptions = {
    apiKey,
    modelName,
    baseUrl: "",
  };

  if (apiKey.length > 0 && modelName.length > 0) {
    config.transport = new GeminiHttpTransport({ apiKey, modelName });
  }

  return new GeminiLlmProvider(config);
}

export function createHermesLlmProvider(): HermesLlmProvider {
  const apiKey = envString("HERMES_API_KEY", "");
  const modelName = envString("HERMES_MODEL", "");
  const baseUrl = envString("HERMES_BASE_URL", "");

  const config: RemoteProviderOptions = {
    apiKey,
    modelName,
    baseUrl,
  };

  if (apiKey.length > 0 && modelName.length > 0 && baseUrl.length > 0) {
    config.transport = new HermesHttpTransport({ apiKey, baseUrl, modelName });
  }

  return new HermesLlmProvider(config);
}
