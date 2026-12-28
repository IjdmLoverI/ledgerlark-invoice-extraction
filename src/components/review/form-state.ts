import type { DocumentType, ExtractedLineItem, FieldKey, InvoiceData } from "@/lib/invoice";
import { parseDecimal } from "@/lib/money";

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

export const NUMBER_FIELDS = ["subtotal", "tax", "total"] as const;

let added = 0;
/** Keys for rows a reviewer adds; extracted rows use their index so server and client render the same ids. */
export function lineKey(): string {
  added += 1;
  return `added-${added}`;
}

/** "1.459" could also be 1459, which the form refuses to guess; a fourth decimal says which one it is. */
const number = (value: number | null) => {
  if (value === null) return "";
  const text = String(value);
  return Number.isNaN(parseNumberInput(text)) ? `${text}0` : text;
};
/** Two decimals for display, unless the value carries more precision (unit prices like 0.125). */
const money = (value: number | null) => {
  if (value === null) return "";
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-9 ? value.toFixed(2) : number(value);
};

/** The extracted line a saved one came from. Data saved before lines recorded it is matched by position. */
function sourceOf(data: InvoiceData, index: number, extracted: number): number | null {
  const saved = data.lineItems[index]!.sourceIndex;
  if (saved === undefined) return data.lineItems.length === extracted ? index : null;
  return saved !== null && saved < extracted ? saved : null;
}

export function toFormValues(data: InvoiceData, extractedLines: ExtractedLineItem[]): FormValues {
  return {
    documentType: data.documentType,
    fields: {
      vendorName: data.vendorName ?? "",
      invoiceNumber: data.invoiceNumber ?? "",
      issueDate: data.issueDate ?? "",
      dueDate: data.dueDate ?? "",
      currency: data.currency ?? "",
      subtotal: money(data.subtotal),
      tax: money(data.tax),
      total: money(data.total),
      vatId: data.vatId ?? "",
      iban: data.iban ?? "",
    },
    lines: data.lineItems.map((item, index) => ({
      key: `line-${index}`,
      sourceIndex: sourceOf(data, index, extractedLines.length),
      description: item.description,
      quantity: number(item.quantity),
      unitPrice: money(item.unitPrice),
      amount: money(item.amount),
    })),
  };
}

/**
 * Digit groups with consistent separators: "1234.5", "1,234.50", "1.354,93", "1 234,56".
 * Refuses "1.2.3" and letters, which a lenient parser would quietly turn into some number.
 */
function wellFormed(text: string): boolean {
  const parts = text.replace(/^-/, "").split(/([.,' ])/);
  const groups = parts.filter((_, i) => i % 2 === 0);
  const marks = parts.filter((_, i) => i % 2 === 1);
  if (groups.some((g) => !/^\d+$/.test(g))) return false;
  if (marks.length === 0) return true;
  const lastMark = marks.at(-1)!;
  const hasDecimal =
    (lastMark === "." || lastMark === ",") && (marks.length === 1 || !marks.slice(0, -1).includes(lastMark));
  const grouping = hasDecimal ? marks.slice(0, -1) : marks;
  const grouped = hasDecimal ? groups.slice(0, -1) : groups;
  if (grouping.length === 0) return true;
  if (new Set(grouping).size > 1) return false;
  return grouped[0]!.length <= 3 && grouped.slice(1).every((g) => g.length === 3);
}

/**
 * A number a reviewer typed, with either decimal mark: "12,50" and "12.50" are both 12.5.
 * Empty is null. Malformed input, and "1,250" or "1.250" (thousands in one convention,
 * a decimal in the other), are NaN so validation asks the reviewer to write it unambiguously.
 */
export function parseNumberInput(value: string): number | null {
  const trimmed = value.trim().replace(/^[−–]/, "-");
  if (!trimmed) return null;
  if (!wellFormed(trimmed)) return Number.NaN;
  return parseDecimal(trimmed, { ambiguous: "reject" }) ?? Number.NaN;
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
      sourceIndex: l.sourceIndex,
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
