import type { ExtractorId } from "@/lib/invoice";
import { env } from "@/server/env";
import { createAnthropicExtractor } from "./anthropic";
import { extractWithRules } from "./demo";
import { createOpenAIExtractor } from "./openai";
import type { Extractor } from "./types";

export const demoExtractor: Extractor = {
  id: "demo",
  label: "Demo extractor (rule-based, offline)",
  async extract(layout) {
    return extractWithRules(layout);
  },
};

export function getExtractor(id: ExtractorId = env().extractor): Extractor {
  const config = env();
  switch (id) {
    case "anthropic":
      return createAnthropicExtractor({
        apiKey: config.anthropic.apiKey,
        model: config.anthropic.model,
        effort: config.anthropic.effort,
      });
    case "openai":
      return createOpenAIExtractor({
        apiKey: config.openai.apiKey,
        model: config.openai.model,
        effort: config.anthropic.effort,
      });
    case "demo":
      return demoExtractor;
  }
}
