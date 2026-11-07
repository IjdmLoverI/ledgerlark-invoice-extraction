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

export const MONEY_FIELDS = ["subtotal", "tax", "total"] as const satisfies readonly FieldKey[];
export const DATE_FIELDS = ["issueDate", "dueDate"] as const satisfies readonly FieldKey[];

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
export const FIELD_API_NAMES: Record<FieldKey, string> = {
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
};

export const DOCUMENT_TYPES = ["invoice", "receipt", "other"] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const LineItemSchema = z.object({
  description: z.string(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  amount: z.number().nullable(),
});
export type LineItem = z.infer<typeof LineItemSchema>;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .nullable();

/** The reviewable data of one document: what a person edits and approves. */
export const InvoiceDataSchema = z.object({
  documentType: z.enum(DOCUMENT_TYPES),
  vendorName: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  issueDate: isoDate,
  dueDate: isoDate,
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "Use a 3-letter ISO code")
    .nullable(),
  subtotal: z.number().nullable(),
  tax: z.number().nullable(),
  total: z.number().nullable(),
  vatId: z.string().nullable(),
  iban: z.string().nullable(),
  lineItems: z.array(LineItemSchema),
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
  durationMs: z.number(),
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
