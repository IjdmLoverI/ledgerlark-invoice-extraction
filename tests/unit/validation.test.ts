import { describe, expect, it } from "vitest";
import type { InvoiceData } from "@/lib/invoice";
import { validateInvoice } from "@/lib/validation";

const NOW = new Date("2026-11-07T12:00:00Z");

function invoice(overrides: Partial<InvoiceData> = {}): InvoiceData {
  return {
    documentType: "invoice",
    vendorName: "Kestrelpoint Logistik GmbH",
    invoiceNumber: "KL-48213",
    issueDate: "2026-10-02",
    dueDate: "2026-10-16",
    currency: "EUR",
    subtotal: 1138.6,
    tax: 216.33,
    total: 1354.93,
    vatId: "DE318274650",
    iban: "DE89370400440532013000",
    lineItems: [
      { description: "Pallet transport", quantity: 6, unitPrice: 142.5, amount: 855 },
      { description: "Storage", quantity: 24, unitPrice: 7.8, amount: 187.2 },
      { description: "Fuel surcharge", quantity: 1, unitPrice: 96.4, amount: 96.4 },
    ],
    ...overrides,
  };
}

const codes = (data: InvoiceData) => validateInvoice(data, NOW).issues.map((i) => i.code);

describe("validateInvoice", () => {
  it("passes a consistent invoice", () => {
    const report = validateInvoice(invoice(), NOW);
    expect(report).toEqual({ valid: true, issues: [] });
  });

  it("accepts a receipt whose lines are printed with tax included, but not such an invoice", () => {
    const gross = {
      subtotal: 10,
      tax: 2,
      total: 12,
      lineItems: [{ description: "Lunch", quantity: 1, unitPrice: 12, amount: 12 }],
    };
    expect(codes(invoice({ ...gross, documentType: "receipt" }))).toEqual([]);
    expect(codes(invoice(gross))).toEqual(["line_items_sum"]);
  });

  it("flags line items that do not add up to the subtotal", () => {
    const data = invoice({ lineItems: [{ description: "Only one", quantity: 1, unitPrice: 100, amount: 100 }] });
    const report = validateInvoice(data, NOW);
    expect(report.valid).toBe(false);
    expect(report.issues[0]).toMatchObject({ code: "line_items_sum", severity: "error", fields: ["subtotal"] });
  });

  it("compares line items with total minus tax when there is no subtotal", () => {
    expect(codes(invoice({ subtotal: null }))).toEqual([]);
    expect(codes(invoice({ subtotal: null, total: 1400 }))).toContain("line_items_sum");
  });

  it("checks subtotal + tax = total, allowing one cent of rounding", () => {
    expect(codes(invoice({ total: 1354.95 }))).toContain("tax_math");
    expect(codes(invoice({ total: 1354.94 }))).not.toContain("tax_math");
    expect(codes(invoice({ tax: 216.34, total: 1354.94 }))).not.toContain("tax_math");
  });

  it("checks quantity × unit price on each line", () => {
    const lines = invoice().lineItems.map((l, i) => (i === 1 ? { ...l, amount: 190 } : l));
    const issues = validateInvoice(
      invoice({ lineItems: lines, subtotal: 1141.4, tax: 216.86, total: 1358.26 }),
      NOW,
    ).issues;
    expect(issues).toContainEqual(
      expect.objectContaining({ code: "line_item_math", lineItem: 1, severity: "warning" }),
    );
  });

  it("warns on unusual tax rates", () => {
    expect(codes(invoice({ tax: 400, total: 1538.6 }))).toContain("tax_rate");
  });

  it("rejects a due date before the issue date and impossible dates", () => {
    expect(codes(invoice({ dueDate: "2026-09-01" }))).toContain("date_order");
    expect(codes(invoice({ issueDate: "2026-02-30" }))).toContain("date_invalid");
  });

  it("warns about future issue dates and very long payment terms", () => {
    expect(codes(invoice({ issueDate: "2026-12-01", dueDate: "2026-12-31" }))).toContain("date_future");
    expect(codes(invoice({ dueDate: "2027-12-31" }))).toContain("due_window");
  });

  it("requires the core fields, with a lighter set for receipts", () => {
    expect(codes(invoice({ invoiceNumber: null, total: null }))).toEqual(expect.arrayContaining(["required"]));
    const receipt = invoice({ documentType: "receipt", invoiceNumber: null, dueDate: null });
    expect(codes(receipt)).toEqual([]);
  });

  it("checks IBAN checksums and VAT ID shapes", () => {
    expect(codes(invoice({ iban: "DE89370400440532013001" }))).toContain("iban_checksum");
    expect(codes(invoice({ vatId: "DE12345" }))).toContain("vat_format");
  });

  it("warns about unknown currency codes", () => {
    expect(codes(invoice({ currency: "XYZ" }))).toContain("currency_unknown");
  });
});
