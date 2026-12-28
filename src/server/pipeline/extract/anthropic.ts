import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { TokenUsage } from "@/lib/invoice";
import type { DocumentLayout } from "@/lib/layout";
import {
  buildDocumentPrompt,
  fromLlmExtraction,
  LlmExtractionSchema,
  parseLlmExtraction,
  SYSTEM_PROMPT,
} from "./llm-schema";
import { callModel, CLIENT_OPTIONS } from "./model-call";
import { ExtractionError, type Extractor, PermanentExtractionError } from "./types";

const MAX_TOKENS = 16_000;

export type AnthropicOptions = {
  apiKey?: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /** Injected in tests; production code lets the factory build the client. */
  client?: Anthropic;
  deadlineMs?: number;
};

/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
function supportsServerFallback(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-[56]|fable-5)/.test(model);
}

/** After a refusal another model may answer the same request; `iterations` then lists what each one used. */
function tokensOf(usage: Anthropic.Beta.BetaUsage): TokenUsage {
  const attempts = usage.iterations?.length ? usage.iterations : [usage];
  const total = { inputTokens: 0, outputTokens: 0 };
  for (const attempt of attempts) {
    total.inputTokens +=
      attempt.input_tokens + (attempt.cache_creation_input_tokens ?? 0) + (attempt.cache_read_input_tokens ?? 0);
    total.outputTokens += attempt.output_tokens;
  }
  return total;
}

export function createAnthropicExtractor(options: AnthropicOptions): Extractor {
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey, ...CLIENT_OPTIONS });
  const fallback = supportsServerFallback(options.model);
  // Without the helper's `parse`, which would throw on a cut-off answer before the stop reason can be read.
  const { type, schema } = betaZodOutputFormat(LlmExtractionSchema);

  return {
    id: "anthropic",
    label: `Claude (${options.model})`,
    async extract(layout: DocumentLayout, signal?: AbortSignal) {
      const content = buildDocumentPrompt(layout);
      const response = await callModel(
        "Claude",
        (callSignal) =>
          client.beta.messages
            .stream(
              {
                model: options.model,
                max_tokens: MAX_TOKENS,
                system: SYSTEM_PROMPT,
                messages: [{ role: "user", content }],
                output_config: { effort: options.effort, format: { type, schema } },
                ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
              },
              { signal: callSignal },
            )
            .finalMessage(),
        { signal, deadlineMs: options.deadlineMs },
      );
      const usage = tokensOf(response.usage);

      // Only a finished answer matches the schema, so check why generation stopped before reading it.
      switch (response.stop_reason) {
        case "end_turn":
          break;
        case "refusal": {
          const details = response.stop_details;
          const category = details?.type === "refusal" ? details.category : null;
          throw new PermanentExtractionError(
            `Claude declined to process this document (${category ?? "unspecified"}).`,
            usage,
          );
        }
        // The same request would be cut off at the same place, so a retry only pays for it again.
        case "max_tokens":
          throw new PermanentExtractionError(
            `Claude's answer was cut off at ${MAX_TOKENS} output tokens; the document has too many line items for one request.`,
            usage,
          );
        // The request is valid and can succeed when sent again.
        case "schema_enforcement_failed":
          throw new ExtractionError("Claude's answer did not match the extraction schema.", usage);
        default:
          throw new PermanentExtractionError(`Claude stopped early (${response.stop_reason}).`, usage);
      }
      const text = response.content.findLast((block) => block.type === "text")?.text ?? "";
      const model = response.content.findLast((block) => block.type === "fallback")?.to.model ?? response.model;
      return { ...fromLlmExtraction(parseLlmExtraction("Claude", text, usage), layout, model), usage };
    },
  };
}
