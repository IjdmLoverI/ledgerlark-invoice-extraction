import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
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

/** Reasoning counts towards this limit; OpenAI advises leaving at least this much for it and the answer. */
const MAX_OUTPUT_TOKENS = 25_000;

export type OpenAIOptions = {
  apiKey?: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  client?: OpenAI;
  deadlineMs?: number;
};

/** GPT-4 and older models have no reasoning effort to set. */
function hasReasoningEffort(model: string): boolean {
  return /^(gpt-[5-9]|o\d)/.test(model);
}

/** Optional second provider on the Responses API, with the same schema and prompt as Claude. */
export function createOpenAIExtractor(options: OpenAIOptions): Extractor {
  const client = options.client ?? new OpenAI({ apiKey: options.apiKey, ...CLIENT_OPTIONS });
  const { type, name, strict, schema } = zodTextFormat(LlmExtractionSchema, "invoice_extraction");

  return {
    id: "openai",
    label: `OpenAI (${options.model})`,
    async extract(layout: DocumentLayout, signal?: AbortSignal) {
      const input = buildDocumentPrompt(layout);
      const response = await callModel(
        "OpenAI",
        (callSignal) =>
          client.responses
            .stream(
              {
                model: options.model,
                instructions: SYSTEM_PROMPT,
                input,
                text: { format: { type, name, strict, schema } },
                max_output_tokens: MAX_OUTPUT_TOKENS,
                // By default OpenAI keeps the request and the answer for at least 30 days.
                store: false,
                ...(hasReasoningEffort(options.model) ? { reasoning: { effort: options.effort } } : {}),
              },
              { signal: callSignal },
            )
            .finalResponse(),
        { signal, deadlineMs: options.deadlineMs },
      );
      const usage = response.usage
        ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
        : undefined;

      if (response.status === "incomplete") {
        const reason = response.incomplete_details?.reason ?? "unknown reason";
        const message = `OpenAI response incomplete: ${reason}`;
        // A token limit or content filter stops the same request the same way every time.
        if (reason === "max_output_tokens" || reason === "content_filter") {
          throw new PermanentExtractionError(message, usage);
        }
        throw new ExtractionError(message, usage);
      }
      if (response.status === "failed") {
        throw new ExtractionError(`OpenAI could not answer: ${response.error?.message ?? "unknown error"}`, usage);
      }
      if (!response.output_text) {
        throw new PermanentExtractionError("OpenAI returned no structured output; it may have refused.", usage);
      }
      return {
        ...fromLlmExtraction(parseLlmExtraction("OpenAI", response.output_text, usage), layout, response.model),
        usage,
      };
    },
  };
}
