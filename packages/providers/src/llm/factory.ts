import { envString } from "@mrd/shared";
import { modelProviderSchema, type ModelProvider } from "@mrd/schemas";
import { ProviderCapabilityError } from "../errors.js";
import { MockLlmProvider, ScriptedLlmTransport } from "./mock.js";
import {
  createGeminiLlmProvider,
  createGrokLlmProvider,
  createHermesLlmProvider,
} from "./providers.js";
import type { LlmProvider } from "./types.js";

export function resolveLlmProviderName(raw: string): ModelProvider {
  const parsed = modelProviderSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ProviderCapabilityError(
      `Unknown LLM provider "${raw}"`,
      "UNKNOWN_LLM_PROVIDER",
    );
  }
  return parsed.data;
}

export function createLlmProvider(
  name = resolveLlmProviderName(envString("LLM_PROVIDER_SCAN", "grok")),
): LlmProvider {
  switch (name) {
    case "grok":
      return createGrokLlmProvider();
    case "gemini":
      return createGeminiLlmProvider();
    case "hermes":
      return createHermesLlmProvider();
    case "none":
      return new MockLlmProvider(new ScriptedLlmTransport([]));
    default: {
      const exhaustive: never = name;
      throw new ProviderCapabilityError(`Unhandled LLM provider: ${exhaustive}`);
    }
  }
}
