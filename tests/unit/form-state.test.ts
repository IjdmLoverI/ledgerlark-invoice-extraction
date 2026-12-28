import { describe, expect, it } from "vitest";
import { invalidNumbers, toFormValues, toInvoiceData } from "@/components/review/form-state";
import type { ExtractedLineItem, InvoiceData, LineItem } from "@/lib/invoice";

const data = (lineItems: LineItem[], overrides: Partial<InvoiceData> = {}): InvoiceData => ({
  documentType: "receipt",
  vendorName: "Harbour Fuel Stop",
  invoiceNumber: null,
  issueDate: "2026-10-02",
  dueDate: null,
  currency: "EUR",
  subtotal: 1234.5,
  tax: 0,
  total: 1234.5,
  vatId: null,
  iban: null,
  lineItems,
  ...overrides,
});
const line = (description: string, amount: number): LineItem => ({
  description,
  quantity: 1,
  unitPrice: amount,
  amount,
});
const extracted = (item: LineItem): ExtractedLineItem => ({ ...item, confidence: 0.9, source: null });

describe("review form", () => {
  it.each([
    [42.15, 1.459],
    [1.375, 12],
    [1000, 0.012],
    [2, 0.125],
    [3, 1459.125],
  ])("accepts the numbers it shows itself: %d at %d", (quantity, unitPrice) => {
    const original = data([{ description: "Diesel", quantity, unitPrice, amount: 61.5, sourceIndex: 0 }]);
    const form = toFormValues(original, []);
    expect(invalidNumbers(form)).toEqual([]);
    expect(toInvoiceData({ ...form, lines: form.lines.map((l) => ({ ...l, sourceIndex: 0 })) })).toEqual(original);
  });

  it("keeps every line with the place it was read from after another line was deleted and saved", () => {
    const items = [line("L0", 1), line("L1", 2), line("L2", 3)];
    const form = toFormValues(data(items), items.map(extracted));
    expect(form.lines.map((l) => l.sourceIndex)).toEqual([0, 1, 2]);

    const added = { ...form.lines[0]!, key: "added", sourceIndex: null, description: "Added by hand" };
    const saved = toInvoiceData({ ...form, lines: [...form.lines.slice(1), added] });
    const reopened = toFormValues(saved, items.map(extracted));
    expect(reopened.lines.map((l) => [l.description, l.sourceIndex])).toEqual([
      ["L1", 1],
      ["L2", 2],
      ["Added by hand", null],
    ]);
  });

  it("does not guess where lines came from when data saved earlier lost one", () => {
    const items = [line("L0", 1), line("L1", 2)];
    expect(toFormValues(data([items[1]!]), items.map(extracted)).lines[0]!.sourceIndex).toBeNull();
  });
});
