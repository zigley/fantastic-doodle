import { generateStructuredWithTransport } from "./structured.js";
import type {
  LlmCompletion,
  LlmProvider,
  LlmTransport,
  StructuredGenerationRequest,
} from "./types.js";

export class ScriptedLlmTransport implements LlmTransport {
  private index = 0;

  constructor(private readonly scripts: string[]) {}

  async complete(): Promise<LlmCompletion> {
    const text = this.scripts[this.index];
    this.index += 1;
    if (text === undefined) {
      throw new Error("ScriptedLlmTransport has no remaining responses");
    }
    return {
      text,
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    };
  }
}

/** Test/local LLM. Returns only scripted payloads. It does not invent research. */
export class MockLlmProvider implements LlmProvider {
  readonly providerName = "none" as const;

  constructor(private readonly transport: LlmTransport) {}

  generateStructured<T>(input: StructuredGenerationRequest<T>): Promise<T> {
    return generateStructuredWithTransport(this.providerName, this.transport, input);
  }
}
