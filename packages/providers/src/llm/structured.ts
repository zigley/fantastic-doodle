import { randomUUID } from "node:crypto";
import { StructuredOutputError } from "../errors.js";
import type {
  LlmCallRecord,
  LlmCompletion,
  LlmDeadLetter,
  LlmTransport,
  StructuredGenerationRequest,
} from "./types.js";
import type { ModelProvider } from "@mrd/schemas";

export function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const fencedBody = fenced?.[1];
  if (fencedBody !== undefined) {
    return fencedBody.trim();
  }
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) {
    return trimmed.slice(first, last + 1);
  }
  return trimmed;
}

async function parseWithSchema<T>(
  schema: StructuredGenerationRequest<T>["schema"],
  text: string,
  sanitizeOutput?: (raw: unknown) => unknown,
): Promise<{ value: T } | { error: string; raw: string }> {
  try {
    let json: unknown = JSON.parse(extractJsonText(text));
    
    // Apply sanitizer before validation if provided
    if (sanitizeOutput) {
      json = sanitizeOutput(json);
    }
    
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return { error: parsed.error.message, raw: text };
    }
    return { value: parsed.data };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "JSON parse failed",
      raw: text,
    };
  }
}

function defaultRepairPrompt(error: string): string {
  return `The previous response was not valid JSON for the required schema. Return only valid JSON. Validation error: ${error}`;
}

export async function generateStructuredWithTransport<T>(
  providerName: ModelProvider,
  transport: LlmTransport,
  input: StructuredGenerationRequest<T>,
): Promise<T> {
  const started = Date.now();
  let repairAttempted = false;
  let completion: LlmCompletion | undefined;
  let lastError = "No completion";
  let lastRaw: string | null = null;

  const attempts: Array<{ repair: boolean; userPrompt: string }> = [
    { repair: false, userPrompt: input.userPrompt },
  ];

  for (const attempt of attempts) {
    completion = await transport.complete({
      systemPrompt: input.systemPrompt,
      userPrompt: attempt.userPrompt,
      jsonSchema: input.jsonSchema,
      repairAttempt: attempt.repair,
    });
    lastRaw = completion.text;
    const parsed = await parseWithSchema(input.schema, completion.text, input.sanitizeOutput);
    if ("value" in parsed) {
      const record: LlmCallRecord = {
        agent_name: input.agentName,
        prompt_version: input.promptVersion,
        model_provider: providerName,
        model_name: input.modelName,
        run_id: input.runId ?? null,
        raw_response: completion.text,
        parsed_ok: true,
        usage: completion.usage,
        latency_ms: Date.now() - started,
        error_message: null,
        repair_attempted: repairAttempted,
      };
      await input.onCallRecord?.(record);
      return parsed.value;
    }
    lastError = parsed.error;
    if (!repairAttempted) {
      repairAttempted = true;
      attempts.push({
        repair: true,
        userPrompt: `${input.repairPrompt ?? defaultRepairPrompt(parsed.error)}\n\nPrevious output:\n${completion.text}`,
      });
    }
  }

  const record: LlmCallRecord = {
    agent_name: input.agentName,
    prompt_version: input.promptVersion,
    model_provider: providerName,
    model_name: input.modelName,
    run_id: input.runId ?? null,
    raw_response: lastRaw,
    parsed_ok: false,
    usage: completion?.usage ?? null,
    latency_ms: Date.now() - started,
    error_message: lastError,
    repair_attempted: repairAttempted,
  };
  await input.onCallRecord?.(record);

  const letter: LlmDeadLetter = {
    queue_name: "llm:structured-output",
    job_id: randomUUID(),
    payload: {
      agent_name: input.agentName,
      prompt_version: input.promptVersion,
      model_provider: providerName,
      model_name: input.modelName,
      run_id: input.runId ?? null,
      raw_response: lastRaw,
    },
    error_message: lastError,
  };
  await input.onDeadLetter?.(letter);
  throw new StructuredOutputError(
    `Structured output failed after repair for ${input.agentName}: ${lastError}`,
    lastRaw,
  );
}
