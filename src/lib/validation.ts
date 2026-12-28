import { isPlausibleVatId, isValidIban } from "./identifiers";
import { FIELD_LABELS, type FieldKey, type InvoiceData } from "./invoice";
import { CURRENCY_CODES, formatMoney, sumMoney, toCents } from "./money";

export type IssueSeverity = "error" | "warning";

export type ValidationIssue = {
  code: string;
  severity: IssueSeverity;
  message: string;
  fields: FieldKey[];
  /** Index of the offending line item, when the issue is about one. */
  lineItem?: number;
};

export type ValidationReport = {
  valid: boolean;
  issues: ValidationIssue[];
};

const DAY_MS = 86_400_000;

function parseIsoDate(value: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

/** Cents tolerance grows slowly with the number of rounded lines that were summed. */
function sumTolerance(lines: number): number {
  return Math.max(1, Math.ceil(lines / 4));
}

export function validateInvoice(data: InvoiceData, now: Date = new Date()): ValidationReport {
  const issues: ValidationIssue[] = [];
  const add = (issue: ValidationIssue) => issues.push(issue);
  const isReceipt = data.documentType === "receipt";

  const required: FieldKey[] = isReceipt
    ? ["vendorName", "issueDate", "currency", "total"]
    : ["vendorName", "invoiceNumber", "issueDate", "currency", "total"];
  for (const field of required) {
    const value = data[field];
    if (value === null || value === "") {
      add({ code: "required", severity: "error", message: `${FIELD_LABELS[field]} is missing.`, fields: [field] });
    }
  }

  if (data.currency && !CURRENCY_CODES.has(data.currency)) {
    add({
      code: "currency_unknown",
      severity: "warning",
      message: `${data.currency} is not a currency code this workspace recognises.`,
      fields: ["currency"],
    });
  }

  // Line items: each line's own arithmetic, then the sum against the subtotal.
  data.lineItems.forEach((item, index) => {
    if (item.quantity != null && item.unitPrice != null && item.amount != null) {
      const expected = toCents(item.quantity * item.unitPrice);
      if (Math.abs(expected - toCents(item.amount)) > 1) {
        add({
          code: "line_item_math",
          severity: "warning",
          message: `Line ${index + 1}: ${item.quantity} × ${item.unitPrice} is not ${item.amount}.`,
          fields: [],
          lineItem: index,
        });
      }
    }
    if (!item.description.trim()) {
      add({
        code: "line_item_description",
        severity: "warning",
        message: `Line ${index + 1} has no description.`,
        fields: [],
        lineItem: index,
      });
    }
  });

  const amounts = data.lineItems.map((i) => i.amount).filter((a): a is number => a != null);
  const net = data.subtotal ?? (data.total != null && data.tax != null ? sumMoney([data.total, -data.tax]) : null);
  if (amounts.length > 0 && net != null) {
    const sum = sumMoney(amounts);
    const matches = (value: number | null) =>
      value != null && Math.abs(toCents(sum) - toCents(value)) <= sumTolerance(amounts.length);
    // Shop receipts usually print prices with tax included, so their lines add up to the total.
    if (!matches(net) && !(isReceipt && matches(data.total))) {
      add({
        code: "line_items_sum",
        severity: "error",
        message: `Line items add up to ${formatMoney(sum, data.currency)}, but the ${
          data.subtotal != null ? "subtotal" : "net amount"
        } is ${formatMoney(net, data.currency)}.`,
        fields: data.subtotal != null ? ["subtotal"] : ["total", "tax"],
      });
    }
  }

  if (data.subtotal != null && data.total != null) {
    const tax = data.tax ?? 0;
    const expected = sumMoney([data.subtotal, tax]);
    if (Math.abs(toCents(expected) - toCents(data.total)) > 1) {
      add({
        code: "tax_math",
        severity: "error",
        message: `Subtotal ${formatMoney(data.subtotal, data.currency)} + tax ${formatMoney(
          tax,
          data.currency,
        )} is ${formatMoney(expected, data.currency)}, not the total ${formatMoney(data.total, data.currency)}.`,
        fields: ["subtotal", "tax", "total"],
      });
    }
  }

  if (data.subtotal != null && data.tax != null && data.subtotal > 0) {
    const rate = data.tax / data.subtotal;
    if (rate < 0 || rate > 0.3) {
      add({
        code: "tax_rate",
        severity: "warning",
        message: `Tax is ${(rate * 100).toFixed(1)}% of the subtotal, outside the usual 0–30%.`,
        fields: ["tax"],
      });
    }
  }

  if (data.total != null && data.total < 0) {
    add({
      code: "negative_total",
      severity: "warning",
      message: "The total is negative. Is this a credit note?",
      fields: ["total"],
    });
  }

  const issue = parseIsoDate(data.issueDate);
  const due = parseIsoDate(data.dueDate);
  if (data.issueDate && !issue) {
    add({ code: "date_invalid", severity: "error", message: "Issue date is not a real date.", fields: ["issueDate"] });
  }
  if (data.dueDate && !due) {
    add({ code: "date_invalid", severity: "error", message: "Due date is not a real date.", fields: ["dueDate"] });
  }
  if (issue) {
    if (issue.getTime() > now.getTime() + DAY_MS) {
      add({
        code: "date_future",
        severity: "warning",
        message: "Issue date is in the future.",
        fields: ["issueDate"],
      });
    }
    if (issue.getUTCFullYear() < 2000) {
      add({ code: "date_old", severity: "warning", message: "Issue date is before 2000.", fields: ["issueDate"] });
    }
  }
  if (issue && due) {
    if (due.getTime() < issue.getTime()) {
      add({
        code: "date_order",
        severity: "error",
        message: "Due date is before the issue date.",
        fields: ["issueDate", "dueDate"],
      });
    } else if (due.getTime() - issue.getTime() > 365 * DAY_MS) {
      add({
        code: "due_window",
        severity: "warning",
        message: "Payment is due more than a year after the issue date.",
        fields: ["dueDate"],
      });
    }
  }

  if (data.iban && !isValidIban(data.iban)) {
    add({ code: "iban_checksum", severity: "error", message: "IBAN fails the checksum.", fields: ["iban"] });
  }
  if (data.vatId && !isPlausibleVatId(data.vatId)) {
    add({
      code: "vat_format",
      severity: "warning",
      message: "VAT ID does not match the format for its country.",
      fields: ["vatId"],
    });
  }

  return { valid: !issues.some((i) => i.severity === "error"), issues };
}
