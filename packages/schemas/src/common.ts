import { parseUtcIso } from "@mrd/shared";
import { z } from "zod";
import {
  CONTRACT_SCHEMA_VERSION,
  agentNameSchema,
  modelProviderSchema,
} from "./enums.js";

export const utcTimestampSchema = z.string().superRefine((value, ctx) => {
  try {
    parseUtcIso(value);
  } catch {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Invalid UTC ISO-8601 timestamp",
    });
  }
});

export const score0to100Schema = z.number().int().min(0).max(100);
export const nullableScore0to100Schema = score0to100Schema.nullable();
export const nullableFiniteNumberSchema = z.number().finite().nullable();

export const tickerSchema = z
  .string()
  .min(1)
  .max(16)
  .regex(/^[A-Z0-9.-]+$/);

export const agentMetadataSchema = z.object({
  schema_version: z.literal(CONTRACT_SCHEMA_VERSION),
  prompt_version: z.string().min(1),
  agent_name: agentNameSchema,
  model_provider: modelProviderSchema,
  model_name: z.string().min(1),
  as_of_utc: utcTimestampSchema,
  data_freshness_utc: utcTimestampSchema,
  run_id: z.string().uuid(),
  confidence_0_100: score0to100Schema,
  data_quality_flags: z.array(z.string()),
});
export type AgentMetadata = z.infer<typeof agentMetadataSchema>;

export const sourceEvidenceSchema = z.object({
  source_type: z.string().min(1),
  title: z.string().nullable(),
  url: z.string().min(1),
  published_or_filed_utc: utcTimestampSchema.nullable(),
  supporting_fact: z.string().min(1),
});
export type SourceEvidence = z.infer<typeof sourceEvidenceSchema>;
