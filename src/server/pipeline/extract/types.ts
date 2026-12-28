import type { DocumentType, ExtractedField, ExtractedLineItem, ExtractorId, FieldKey, TokenUsage } from "@/lib/invoice";
import type { DocumentLayout } from "@/lib/layout";

export type ExtractorOutput = {
  documentType: DocumentType;
  fields: Record<FieldKey, ExtractedField>;
  lineItems: ExtractedLineItem[];
  model: string | null;
  /** Tokens the provider billed, every attempt included; absent for the rule-based extractor. */
  usage?: TokenUsage;
};

export interface Extractor {
  id: ExtractorId;
  label: string;
  extract(layout: DocumentLayout, signal?: AbortSignal): Promise<ExtractorOutput>;
}

/** A model answered, but not with a usable result. The tokens were billed all the same. */
export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly usage?: TokenUsage,
  ) {
    super(message);
  }
}

/** Thrown for failures a retry cannot fix (bad input, refusal, schema mismatch). */
export class PermanentExtractionError extends ExtractionError {
  readonly permanent = true;
}
