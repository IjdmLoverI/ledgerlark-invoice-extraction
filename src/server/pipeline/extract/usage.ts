import type { TokenUsage } from "@/lib/invoice";
import { env } from "@/server/env";

/** Estimated cost in USD, or null when the model's prices are not configured. */
export function estimateCost(usage: TokenUsage, prices = env().llmPrices): number | null {
  if (!prices) return null;
  return (usage.inputTokens * prices.input + usage.outputTokens * prices.output) / 1_000_000;
}

/** "3210 tokens in, 640 out, about $0.0256": one line for the log. */
export function describeUsage(usage: TokenUsage): string {
  const cost = estimateCost(usage);
  const tokens = `${usage.inputTokens} tokens in, ${usage.outputTokens} out`;
  return cost === null ? tokens : `${tokens}, about $${cost.toFixed(4)}`;
}
