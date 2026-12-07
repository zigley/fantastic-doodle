import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ProviderCapabilityError,
  ProviderNotConfiguredError,
  StructuredOutputError,
} from "../errors.js";
import { MockLlmProvider, ScriptedLlmTransport } from "./mock.js";
import { GrokLlmProvider } from "./providers.js";

const pingSchema = z.object({
  ok: z.literal(true),
  note: z.string().min(1),
});

const request = {
  schema: pingSchema,
  systemPrompt: "Return JSON only.",
  userPrompt: "Ping",
  promptVersion: "1.0.0",
  agentName: "ingestion_bot" as const,
  modelName: "scripted",
};

describe("structured LLM validation", () => {
  it("accepts scripted JSON that matches the schema", async () => {
    const provider = new MockLlmProvider(
      new ScriptedLlmTransport([JSON.stringify({ ok: true, note: "fixture" })]),
    );
    await expect(provider.generateStructured(request)).resolves.toEqual({
      ok: true,
      note: "fixture",
    });
  });

  it("retries invalid output once, then dead-letters", async () => {
    const deadLetters: unknown[] = [];
    const records: Array<{ parsed_ok: boolean; repair_attempted: boolean }> = [];
    const provider = new MockLlmProvider(
      new ScriptedLlmTransport(["not-json", "still-not-json"]),
    );
    await expect(
      provider.generateStructured({
        ...request,
        onCallRecord: (record) => {
          records.push({
            parsed_ok: record.parsed_ok,
            repair_attempted: record.repair_attempted,
          });
        },
        onDeadLetter: (letter) => {
          deadLetters.push(letter);
        },
      }),
    ).rejects.toBeInstanceOf(StructuredOutputError);
    expect(records).toEqual([{ parsed_ok: false, repair_attempted: true }]);
    expect(deadLetters).toHaveLength(1);
  });

  it("recovers when the repair response is valid", async () => {
    const provider = new MockLlmProvider(
      new ScriptedLlmTransport([
        "not-json",
        JSON.stringify({ ok: true, note: "repaired" }),
      ]),
    );
    await expect(provider.generateStructured(request)).resolves.toEqual({
      ok: true,
      note: "repaired",
    });
  });
});

describe("GrokLlmProvider stub", () => {
  it("does not invent output without a key or transport", async () => {
    const missingKey = new GrokLlmProvider({
      apiKey: "",
      modelName: "grok-test",
      baseUrl: "https://api.x.ai/v1",
    });
    expect(() => missingKey.generateStructured(request)).toThrow(
      ProviderNotConfiguredError,
    );

    const noTransport = new GrokLlmProvider({
      apiKey: "present",
      modelName: "grok-test",
      baseUrl: "https://api.x.ai/v1",
    });
    expect(() => noTransport.generateStructured(request)).toThrow(
      ProviderCapabilityError,
    );
  });
});
