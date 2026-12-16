import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { DocumentLayout } from "@/lib/layout";
import { buildDocumentPrompt, fromLlmExtraction, LlmExtractionSchema, SYSTEM_PROMPT } from "./llm-schema";
import { type Extractor, PermanentExtractionError } from "./types";

const MAX_TOKENS = 16_000;

export type AnthropicOptions = {
  apiKey?: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /** Injected in tests; production code lets the factory build the client. */
  client?: Anthropic;
};

/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
function supportsServerFallback(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

export function createAnthropicExtractor(options: AnthropicOptions): Extractor {
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey, maxRetries: 2, timeout: 120_000 });
  const fallback = supportsServerFallback(options.model);
  const format = betaZodOutputFormat(LlmExtractionSchema);

  return {
    id: "anthropic",
    label: `Claude (${options.model})`,
    async extract(layout: DocumentLayout, signal?: AbortSignal) {
      let response;
      try {
        response = await client.beta.messages.create(
          {
            model: options.model,
            max_tokens: MAX_TOKENS,
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content: buildDocumentPrompt(layout) }],
            output_config: { effort: options.effort, format },
            ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal },
        );
      } catch (error) {
        // 4xx other than rate limits will fail the same way again; let the queue retry the rest.
        if (
          error instanceof Anthropic.BadRequestError ||
          error instanceof Anthropic.AuthenticationError ||
          error instanceof Anthropic.PermissionDeniedError ||
          error instanceof Anthropic.NotFoundError
        ) {
          throw new PermanentExtractionError(`Claude rejected the request (${error.status}): ${error.message}`);
        }
        throw error;
      }

      // Check why generation stopped before reading the content: a refusal carries no JSON.
      if (response.stop_reason === "refusal") {
        throw new PermanentExtractionError(
          `Claude declined to process this document (${response.stop_details?.category ?? "unspecified"}).`,
        );
      }
      // The same request would be cut off at the same place, so a retry only pays for it again.
      if (response.stop_reason === "max_tokens") {
        throw new PermanentExtractionError(
          `Claude's answer was cut off at ${MAX_TOKENS} output tokens; the document has too many line items for one request.`,
        );
      }
      const text = response.content.map((block) => (block.type === "text" ? block.text : "")).join("");
      let parsed;
      try {
        parsed = format.parse(text);
      } catch (error) {
        throw new PermanentExtractionError(
          `Claude returned output that does not match the extraction schema: ${(error as Error).message}`,
        );
      }
      return fromLlmExtraction(parsed, layout, response.model);
    },
  };
}
