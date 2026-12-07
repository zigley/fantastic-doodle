import type { AgentName, ModelProvider } from "@mrd/schemas";
import type { z } from "zod";

export type LlmUsage = {
  prompt_tokens: number | null;
  completion_tokens: number | null;
};

export type LlmCompletion = {
  text: string;
  usage: LlmUsage;
};

export type LlmTransport = {
  complete(input: {
    systemPrompt: string;
    userPrompt: string;
    jsonSchema: Record<string, unknown> | undefined;
    repairAttempt: boolean;
  }): Promise<LlmCompletion>;
};

export type LlmCallRecord = {
  agent_name: AgentName;
  prompt_version: string;
  model_provider: ModelProvider;
  model_name: string;
  run_id: string | null;
  raw_response: string | null;
  parsed_ok: boolean;
  usage: LlmUsage | null;
  latency_ms: number;
  error_message: string | null;
  repair_attempted: boolean;
};

export type LlmDeadLetter = {
  queue_name: "llm:structured-output";
  job_id: string;
  payload: Record<string, unknown>;
  error_message: string;
};

export type StructuredGenerationRequest<T> = {
  schema: z.ZodType<T>;
  systemPrompt: string;
  userPrompt: string;
  promptVersion: string;
  agentName: AgentName;
  modelName: string;
  jsonSchema?: Record<string, unknown>;
  repairPrompt?: string;
  runId?: string;
  onCallRecord?: (record: LlmCallRecord) => Promise<void> | void;
  onDeadLetter?: (letter: LlmDeadLetter) => Promise<void> | void;
  /** Optional sanitizer to fix model output before validation (e.g. overwrite invalid run_id) */
  sanitizeOutput?: (raw: unknown) => unknown;
};

export type LlmProvider = {
  readonly providerName: ModelProvider;
  generateStructured<T>(input: StructuredGenerationRequest<T>): Promise<T>;
};
