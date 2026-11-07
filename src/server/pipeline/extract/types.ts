import type { DocumentType, ExtractedField, ExtractedLineItem, ExtractorId, FieldKey } from "@/lib/invoice";
import type { DocumentLayout } from "@/lib/layout";

export type ExtractorOutput = {
  documentType: DocumentType;
  fields: Record<FieldKey, ExtractedField>;
  lineItems: ExtractedLineItem[];
  model: string | null;
};

export interface Extractor {
  id: ExtractorId;
  label: string;
  extract(layout: DocumentLayout, signal?: AbortSignal): Promise<ExtractorOutput>;
}

/** Thrown for failures a retry cannot fix (bad input, refusal, schema mismatch). */
export class PermanentExtractionError extends Error {
  readonly permanent = true;
}
