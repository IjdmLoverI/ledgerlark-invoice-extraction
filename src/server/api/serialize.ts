import { FIELD_API_NAMES, FIELD_KEYS, type InvoiceData } from "@/lib/invoice";
import type { documents } from "@/server/db/schema";
import type { ApiDocument } from "./schemas";

type DocumentRow = typeof documents.$inferSelect;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function dataToApi(data: InvoiceData): NonNullable<ApiDocument["data"]> {
  return {
    document_type: data.documentType,
    vendor_name: data.vendorName,
    invoice_number: data.invoiceNumber,
    issue_date: data.issueDate,
    due_date: data.dueDate,
    currency: data.currency,
    subtotal: data.subtotal,
    tax: data.tax,
    total: data.total,
    vat_id: data.vatId,
    iban: data.iban,
    line_items: data.lineItems.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      amount: i.amount,
    })),
  };
}

export function toApiDocument(row: DocumentRow): ApiDocument {
  const extraction = row.extraction;
  return {
    id: row.id,
    object: "document",
    status: row.status,
    filename: row.filename,
    mime_type: row.mimeType as ApiDocument["mime_type"],
    size_bytes: row.sizeBytes,
    pages: row.pageCount,
    source: row.source,
    metadata: row.metadata ?? {},
    created_at: row.createdAt.toISOString(),
    processed_at: iso(row.processedAt),
    approved_at: iso(row.approvedAt),
    extraction: extraction
      ? {
          extractor: extraction.extractor.id,
          model: extraction.extractor.model,
          text_source: extraction.textSource,
          document_type: extraction.documentType,
          fields: Object.fromEntries(
            FIELD_KEYS.map((key) => {
              const f = extraction.fields[key];
              return [FIELD_API_NAMES[key], { value: f?.value ?? null, confidence: f?.confidence ?? 0 }];
            }),
          ) as NonNullable<ApiDocument["extraction"]>["fields"],
          line_items: extraction.lineItems.map((i) => ({
            description: i.description,
            quantity: i.quantity,
            unit_price: i.unitPrice,
            amount: i.amount,
            confidence: i.confidence,
          })),
        }
      : null,
    data: row.data ? dataToApi(row.data) : null,
    validation: row.validation
      ? {
          valid: row.validation.valid,
          issues: row.validation.issues.map((i) => ({
            code: i.code,
            severity: i.severity,
            message: i.message,
            fields: i.fields.map((f) => FIELD_API_NAMES[f]),
          })),
        }
      : null,
    error: row.error,
  };
}
