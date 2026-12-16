import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { DocumentLayout } from "@/lib/layout";
import { buildDocumentPrompt, fromLlmExtraction, LlmExtractionSchema, SYSTEM_PROMPT } from "./llm-schema";
import { type Extractor, PermanentExtractionError } from "./types";

export type OpenAIOptions = {
  apiKey?: string;
  model: string;
  client?: OpenAI;
};

/** Optional second provider on the Responses API, with the same schema and prompt as Claude. */
export function createOpenAIExtractor(options: OpenAIOptions): Extractor {
  const client = options.client ?? new OpenAI({ apiKey: options.apiKey, maxRetries: 2, timeout: 120_000 });

  return {
    id: "openai",
    label: `OpenAI (${options.model})`,
    async extract(layout: DocumentLayout, signal?: AbortSignal) {
      let response;
      try {
        response = await client.responses.parse(
          {
            model: options.model,
            instructions: SYSTEM_PROMPT,
            input: buildDocumentPrompt(layout),
            text: { format: zodTextFormat(LlmExtractionSchema, "invoice_extraction") },
          },
          { signal },
        );
      } catch (error) {
        if (
          error instanceof OpenAI.BadRequestError ||
          error instanceof OpenAI.AuthenticationError ||
          error instanceof OpenAI.PermissionDeniedError ||
          error instanceof OpenAI.NotFoundError
        ) {
          throw new PermanentExtractionError(`OpenAI rejected the request (${error.status}): ${error.message}`);
        }
        throw error;
      }

      if (response.status === "incomplete") {
        throw new Error(`OpenAI response incomplete: ${response.incomplete_details?.reason ?? "unknown reason"}`);
      }
      if (!response.output_parsed) {
        throw new PermanentExtractionError("OpenAI returned no structured output (refused or off-schema).");
      }
      return fromLlmExtraction(response.output_parsed, layout, response.model);
    },
  };
}
