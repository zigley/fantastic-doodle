/**
 * LLM Output Sanitizer
 * 
 * Shared utilities for sanitizing LLM-generated outputs before Zod validation.
 * Models often invent invalid system-owned fields (run_id, as_of_utc, agent_name),
 * so we overwrite them with correct values from the job context.
 */

/**
 * Coerce a value to a valid UUID, falling back to the provided default.
 */
export function coerceToUuid(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  // UUID v4 regex: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(value) ? value : fallback;
}

/**
 * Coerce a value to a valid ISO 8601 timestamp, falling back to the provided default.
 */
export function coerceToIsoTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  try {
    const date = new Date(value);
    if (isNaN(date.getTime())) {
      return fallback;
    }
    return date.toISOString();
  } catch {
    return fallback;
  }
}

export type LlmMetadataContext = {
  researchRunId: string;
  agentName?: string;
  modelProvider?: string;
  modelName?: string;
  asOfUtc?: string;
};

function isMetadataRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Overwrite system-owned metadata fields in LLM output with correct values.
 *
 * Use this before Zod validation in all agent processors to prevent validation
 * failures when the model invents invalid values for run_id, as_of_utc, etc.
 *
 * Objects and arrays are copied and patched. null, undefined, and other
 * non-objects are returned unchanged.
 */
export function sanitizeLlmMetadata(
  output: Record<string, unknown>,
  context: LlmMetadataContext,
): Record<string, unknown>;
export function sanitizeLlmMetadata(
  output: null,
  context: LlmMetadataContext,
): null;
export function sanitizeLlmMetadata(
  output: undefined,
  context: LlmMetadataContext,
): undefined;
export function sanitizeLlmMetadata(
  output: unknown,
  context: LlmMetadataContext,
): unknown;
export function sanitizeLlmMetadata(
  output: unknown,
  context: LlmMetadataContext,
): unknown {
  if (!isMetadataRecord(output)) {
    return output;
  }

  const now = new Date().toISOString();

  const sanitized: Record<string, unknown> = {
    ...output,
    run_id: context.researchRunId,
  };

  if (context.agentName !== undefined) {
    sanitized.agent_name = context.agentName;
  }
  if (context.modelProvider !== undefined) {
    sanitized.model_provider = context.modelProvider;
  }
  if (context.modelName !== undefined) {
    sanitized.model_name = context.modelName;
  }
  if (context.asOfUtc !== undefined) {
    sanitized.as_of_utc = context.asOfUtc;
  } else {
    sanitized.as_of_utc = coerceToIsoTimestamp(
      output.as_of_utc ?? output.asOfUtc ?? output.timestamp,
      now,
    );
  }

  return sanitized;
}
