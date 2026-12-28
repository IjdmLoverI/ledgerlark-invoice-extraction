import { z } from "zod";

/** Normalised position on a page: fractions of page width/height, origin top-left. */
export const BBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
export type BBox = z.infer<typeof BBoxSchema>;

export const SourceSchema = z.object({
  page: z.number().int(),
  bbox: BBoxSchema,
});
export type FieldSource = z.infer<typeof SourceSchema>;

export const FIELD_KEYS = [
  "vendorName",
  "invoiceNumber",
  "issueDate",
  "dueDate",
  "currency",
  "subtotal",
  "tax",
  "total",
  "vatId",
  "iban",
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export const FIELD_LABELS: Record<FieldKey, string> = {
  vendorName: "Vendor",
  invoiceNumber: "Invoice number",
  issueDate: "Issue date",
  dueDate: "Due date",
  currency: "Currency",
  subtotal: "Subtotal",
  tax: "Tax",
  total: "Total",
  vatId: "VAT ID",
  iban: "IBAN",
};

/** snake_case names used by the public API, exports and the LLM schema. */
export const FIELD_API_NAMES = {
  vendorName: "vendor_name",
  invoiceNumber: "invoice_number",
  issueDate: "issue_date",
  dueDate: "due_date",
  currency: "currency",
  subtotal: "subtotal",
  tax: "tax",
  total: "total",
  vatId: "vat_id",
  iban: "iban",
} as const satisfies Record<FieldKey, string>;

export const DOCUMENT_TYPES = ["invoice", "receipt", "other"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Every webhook delivery and export carries a copy of the reviewed data, so its size is bounded. */
export const MAX_TEXT_LENGTH = 500;
export const MAX_LINE_ITEMS = 500;
const shortText = z.string().max(MAX_TEXT_LENGTH, `Use up to ${MAX_TEXT_LENGTH} characters`);

export const LineItemSchema = z.object({
  description: shortText,
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  amount: z.number().nullable(),
  /** The extracted line this one came from; null for a line a reviewer added, absent before the first save. */
  sourceIndex: z.number().int().min(0).nullable().optional(),
});
export type LineItem = z.infer<typeof LineItemSchema>;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullable();

/** The reviewable data of one document: what a person edits and approves. */
export const InvoiceDataSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  vendorName: shortText.nullable(),
  invoiceNumber: shortText.nullable(),
  issueDate: isoDate,
  dueDate: isoDate,
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO code")
    .nullable(),
  subtotal: z.number().nullable(),
  tax: z.number().nullable(),
  total: z.number().nullable(),
  vatId: shortText.nullable(),
  iban: shortText.nullable(),
  lineItems: z.array(LineItemSchema).max(MAX_LINE_ITEMS, `A document can have up to ${MAX_LINE_ITEMS} line items`),
});
export type InvoiceData = z.infer<typeof InvoiceDataSchema>;

export const ExtractedFieldSchema = z.object({
  value: z.union([z.string(), z.number()]).nullable(),
  confidence: z.number(),
  source: SourceSchema.nullable(),
});
export type ExtractedField = z.infer<typeof ExtractedFieldSchema>;

export const ExtractedLineItemSchema = LineItemSchema.extend({
  confidence: z.number(),
  source: SourceSchema.nullable(),
});
export type ExtractedLineItem = z.infer<typeof ExtractedLineItemSchema>;

export const EXTRACTOR_IDS = ["demo", "anthropic", "openai"] as const;
export type ExtractorId = (typeof EXTRACTOR_IDS)[number];

export const TokenUsageSchema = z.object({ inputTokens: z.number(), outputTokens: z.number() });
export type TokenUsage = z.infer<typeof TokenUsageSchema>;

export const ExtractionSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  fields: z.record(z.enum(FIELD_KEYS), ExtractedFieldSchema),
  lineItems: z.array(ExtractedLineItemSchema),
  extractor: z.object({
    id: z.enum(EXTRACTOR_IDS),
    label: z.string(),
    model: z.string().nullable(),
  }),
  textSource: z.enum(["pdf-text", "ocr"]),
  /** Time the extractor took, reading the text excluded. */
  durationMs: z.number(),
  /** Tokens a model provider billed for this result. */
  usage: TokenUsageSchema.optional(),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

export function emptyField(): ExtractedField {
  return { value: null, confidence: 0, source: null };
}

/** Flattens an extraction into the editable shape the review form works on. */
export function extractionToData(extraction: Extraction): InvoiceData {
  const str = (key: FieldKey) => {
    const v = extraction.fields[key]?.value;
    return typeof v === "string" ? v : v == null ? null : String(v);
  };
  const num = (key: FieldKey) => {
    const v = extraction.fields[key]?.value;
    return typeof v === "number" ? v : null;
  };
  return {
    documentType: extraction.documentType,
    vendorName: str("vendorName"),
    invoiceNumber: str("invoiceNumber"),
    issueDate: str("issueDate"),
    dueDate: str("dueDate"),
    currency: str("currency"),
    subtotal: num("subtotal"),
    tax: num("tax"),
    total: num("total"),
    vatId: str("vatId"),
    iban: str("iban"),
    lineItems: extraction.lineItems.map(({ description, quantity, unitPrice, amount }) => ({
      description,
      quantity,
      unitPrice,
      amount,
    })),
  };
}

export const LOW_CONFIDENCE = 0.8;
