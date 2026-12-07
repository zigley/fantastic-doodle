import type { LlmTransport, LlmCompletion } from "./types.js";
import { ProviderCapabilityError } from "../errors.js";

type OpenAICompatibleRequest = {
  model: string;
  messages: Array<{
    role: "system" | "user" | "assistant";
    content: string;
  }>;
  response_format?: {
    type: "json_object" | "text";
    schema?: Record<string, unknown>;
  };
  temperature?: number;
};

type OpenAICompatibleResponse = {
  choices: Array<{
    message: {
      content: string;
      role: string;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
};

type GeminiRequest = {
  contents: Array<{
    role: "user" | "model";
    parts: Array<{
      text: string;
    }>;
  }>;
  generationConfig?: {
    temperature?: number;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
  };
};

type GeminiResponse = {
  candidates: Array<{
    content: {
      parts: Array<{
        text: string;
      }>;
      role: string;
    };
    finishReason: string;
  }>;
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
};

export class GrokHttpTransport implements LlmTransport {
  constructor(
    private readonly config: {
      apiKey: string;
      baseUrl: string;
      modelName: string;
    },
  ) {}

  async complete(input: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: Record<string, unknown> | undefined;
    repairAttempt: boolean;
  }): Promise<LlmCompletion> {
    const body: OpenAICompatibleRequest = {
      model: this.config.modelName,
      messages: [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt },
      ],
      temperature: input.repairAttempt ? 0.3 : 0.7,
    };

    if (input.jsonSchema) {
      body.response_format = {
        type: "json_object",
        schema: input.jsonSchema,
      };
    }

    const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new ProviderCapabilityError(
        `Grok API error (${response.status}): ${text}`,
        "GROK_API_ERROR",
      );
    }

    const data = (await response.json()) as OpenAICompatibleResponse;

    return {
      text: data.choices[0]?.message?.content || "",
      usage: {
        prompt_tokens: data.usage?.prompt_tokens ?? null,
        completion_tokens: data.usage?.completion_tokens ?? null,
      },
    };
  }
}

export class GeminiHttpTransport implements LlmTransport {
  constructor(
    private readonly config: {
      apiKey: string;
      modelName: string;
    },
  ) {}

  async complete(input: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: Record<string, unknown> | undefined;
    repairAttempt: boolean;
  }): Promise<LlmCompletion> {
    const body: GeminiRequest = {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `${input.systemPrompt}\n\n${input.userPrompt}`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: input.repairAttempt ? 0.3 : 0.7,
      },
    };

    if (input.jsonSchema) {
      body.generationConfig = {
        ...body.generationConfig,
        responseMimeType: "application/json",
        responseSchema: input.jsonSchema,
      };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.config.modelName}:generateContent?key=${this.config.apiKey}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new ProviderCapabilityError(
        `Gemini API error (${response.status}): ${text}`,
        "GEMINI_API_ERROR",
      );
    }

    const data = (await response.json()) as GeminiResponse;

    return {
      text: data.candidates[0]?.content?.parts[0]?.text || "",
      usage: {
        prompt_tokens: data.usageMetadata?.promptTokenCount ?? null,
        completion_tokens: data.usageMetadata?.candidatesTokenCount ?? null,
      },
    };
  }
}

export class HermesHttpTransport implements LlmTransport {
  constructor(
    private readonly config: {
      apiKey: string;
      baseUrl: string;
      modelName: string;
    },
  ) {}

  async complete(input: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: Record<string, unknown> | undefined;
    repairAttempt: boolean;
  }): Promise<LlmCompletion> {
    const body: OpenAICompatibleRequest = {
      model: this.config.modelName,
      messages: [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt },
      ],
      temperature: input.repairAttempt ? 0.3 : 0.7,
    };

    if (input.jsonSchema) {
      body.response_format = {
        type: "json_object",
        schema: input.jsonSchema,
      };
    }

    const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new ProviderCapabilityError(
        `Hermes API error (${response.status}): ${text}`,
        "HERMES_API_ERROR",
      );
    }

    const data = (await response.json()) as OpenAICompatibleResponse;

    return {
      text: data.choices[0]?.message?.content || "",
      usage: {
        prompt_tokens: data.usage?.prompt_tokens ?? null,
        completion_tokens: data.usage?.completion_tokens ?? null,
      },
    };
  }
}
