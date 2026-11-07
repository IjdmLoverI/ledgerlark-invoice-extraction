import type { DocumentType, ExtractedLineItem, FieldKey, FieldSource, InvoiceData } from "@/lib/invoice";

/** The review form keeps raw strings so half-typed numbers are not lost; it converts on validate and submit. */
export type FormLine = {
  key: string;
  /** Index in the extraction, so the row keeps its source box and confidence; null for rows a reviewer added. */
  sourceIndex: number | null;
  description: string;
  quantity: string;
  unitPrice: string;
  amount: string;
};

export type FormValues = {
  documentType: DocumentType;
  fields: Record<FieldKey, string>;
  lines: FormLine[];
};

export type ActiveTarget = { kind: "field"; key: FieldKey } | { kind: "line"; key: string } | null;

export const TEXT_FIELDS = ["vendorName", "invoiceNumber", "vatId", "iban"] as const;
export const NUMBER_FIELDS = ["subtotal", "tax", "total"] as const;

let added = 0;
/** Keys for rows a reviewer adds; extracted rows use their index so server and client render the same ids. */
export function lineKey(): string {
  added += 1;
  return `added-${added}`;
}

const show = (value: string | number | null) => (value === null ? "" : String(value));
/** Two decimals for display, unless the value carries more precision (unit prices like 0.125). */
const money = (value: number | null) => {
  if (value === null) return "";
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-9 ? value.toFixed(2) : String(value);
};

export function toFormValues(data: InvoiceData, extractedLines: ExtractedLineItem[]): FormValues {
  return {
    documentType: data.documentType,
    fields: {
      vendorName: show(data.vendorName),
      invoiceNumber: show(data.invoiceNumber),
      issueDate: show(data.issueDate),
      dueDate: show(data.dueDate),
      currency: show(data.currency),
      subtotal: money(data.subtotal),
      tax: money(data.tax),
      total: money(data.total),
      vatId: show(data.vatId),
      iban: show(data.iban),
    },
    lines: data.lineItems.map((item, index) => ({
      key: `line-${index}`,
      sourceIndex: index < extractedLines.length ? index : null,
      description: item.description,
      quantity: show(item.quantity),
      unitPrice: money(item.unitPrice),
      amount: money(item.amount),
    })),
  };
}

/** "1,234.50" or "1234.5" to a number; empty to null; anything else to NaN so validation can flag it. */
export function parseNumberInput(value: string): number | null {
  const trimmed = value.trim().replace(/[\s,']/g, "");
  if (!trimmed) return null;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

const text = (value: string) => (value.trim() ? value.trim() : null);

export function toInvoiceData(form: FormValues): InvoiceData {
  const f = form.fields;
  return {
    documentType: form.documentType,
    vendorName: text(f.vendorName),
    invoiceNumber: text(f.invoiceNumber),
    issueDate: text(f.issueDate),
    dueDate: text(f.dueDate),
    currency: text(f.currency)?.toUpperCase() ?? null,
    subtotal: parseNumberInput(f.subtotal),
    tax: parseNumberInput(f.tax),
    total: parseNumberInput(f.total),
    vatId: text(f.vatId),
    iban: text(f.iban),
    lineItems: form.lines.map((l) => ({
      description: l.description.trim(),
      quantity: parseNumberInput(l.quantity),
      unitPrice: parseNumberInput(l.unitPrice),
      amount: parseNumberInput(l.amount),
    })),
  };
}

/** Numbers a reviewer typed that are not numbers; checked before anything is saved. */
export function invalidNumbers(form: FormValues): string[] {
  const problems: string[] = [];
  for (const key of NUMBER_FIELDS) {
    if (Number.isNaN(parseNumberInput(form.fields[key]))) problems.push(key);
  }
  form.lines.forEach((l, i) => {
    for (const [name, value] of [
      ["quantity", l.quantity],
      ["unit price", l.unitPrice],
      ["amount", l.amount],
    ] as const) {
      if (Number.isNaN(parseNumberInput(value))) problems.push(`line ${i + 1} ${name}`);
    }
  });
  return problems;
}

export type SourceMap = { fields: Partial<Record<FieldKey, FieldSource>>; lines: Record<number, FieldSource> };
