import { z } from "zod";
import { DOCUMENT_TYPES, EXTRACTOR_IDS } from "@/lib/invoice";
import { DOCUMENT_STATUSES } from "@/server/db/schema/app";

const fieldValue = <T extends z.ZodType>(value: T) =>
  z
    .object({
      value: value.nullable(),
      confidence: z
        .number()
        .min(0)
        .max(1)
        .meta({ description: "The extractor's own estimate from 0 to 1, not a measured probability." }),
    })
    .meta({ description: "A value as the extractor read it." });

export const ApiFieldsSchema = z.object({
  vendor_name: fieldValue(z.string()),
  invoice_number: fieldValue(z.string()),
  issue_date: fieldValue(z.string().meta({ format: "date" })),
  due_date: fieldValue(z.string().meta({ format: "date" })),
  currency: fieldValue(z.string().meta({ description: "ISO 4217 code" })),
  subtotal: fieldValue(z.number()),
  tax: fieldValue(z.number()),
  total: fieldValue(z.number()),
  vat_id: fieldValue(z.string()),
  iban: fieldValue(z.string()),
});

export const ApiLineItemSchema = z.object({
  description: z.string(),
  quantity: z.number().nullable(),
  unit_price: z.number().nullable(),
  amount: z.number().nullable(),
});

export const ApiDataSchema = z
  .object({
    document_type: z.enum(DOCUMENT_TYPES),
    vendor_name: z.string().nullable(),
    invoice_number: z.string().nullable(),
    issue_date: z.string().nullable().meta({ format: "date" }),
    due_date: z.string().nullable().meta({ format: "date" }),
    currency: z.string().nullable(),
    subtotal: z.number().nullable(),
    tax: z.number().nullable(),
    total: z.number().nullable(),
    vat_id: z.string().nullable(),
    iban: z.string().nullable(),
    line_items: z.array(ApiLineItemSchema),
  })
  .meta({ description: "Current values: the extraction plus any edits a reviewer made." });

export const ApiIssueSchema = z.object({
  code: z.string().meta({ examples: ["line_items_sum", "tax_math", "date_order"] }),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  fields: z.array(z.string()),
});

export const ApiDocumentSchema = z.object({
  id: z.string().meta({ examples: ["doc_4f9QmZx1Lk2PqRs7Tuv8"] }),
  object: z.literal("document"),
  status: z.enum(DOCUMENT_STATUSES),
  filename: z.string(),
  mime_type: z.enum(["application/pdf", "image/png", "image/jpeg"]),
  size_bytes: z.number().int(),
  pages: z.number().int(),
  source: z.enum(["upload", "api", "sample"]),
  metadata: z.record(z.string(), z.string()),
  created_at: z.iso.datetime(),
  processed_at: z.iso.datetime().nullable(),
  approved_at: z.iso.datetime().nullable(),
  extraction: z
    .object({
      extractor: z.enum(EXTRACTOR_IDS),
      model: z.string().nullable(),
      text_source: z.enum(["pdf-text", "ocr"]),
      document_type: z.enum(DOCUMENT_TYPES),
      fields: ApiFieldsSchema,
      line_items: z.array(ApiLineItemSchema.extend({ confidence: z.number() })),
    })
    .nullable(),
  data: ApiDataSchema.nullable(),
  validation: z.object({ valid: z.boolean(), issues: z.array(ApiIssueSchema) }).nullable(),
  error: z.string().nullable(),
});
export type ApiDocument = z.infer<typeof ApiDocumentSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().meta({ examples: ["quota_exceeded"] }),
    message: z.string(),
  }),
});

export const ApiDocumentListSchema = z.object({
  object: z.literal("list"),
  data: z.array(ApiDocumentSchema),
  has_more: z.boolean(),
  next_cursor: z.string().nullable(),
});

export const WebhookEventSchema = z.object({
  id: z.string().meta({ examples: ["evt_9sQ2v8Lm1Xc4Rt7Yp0Za"] }),
  object: z.literal("event"),
  type: z.enum(["document.processed", "document.approved", "document.failed", "webhook.test"]),
  created: z.number().int().meta({ description: "Unix seconds" }),
  data: z.object({ document: ApiDocumentSchema.optional() }),
});
