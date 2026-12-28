import { describe, expect, it } from "vitest";
import { buildLines, type DocumentLayout } from "@/lib/layout";
import { completeLine } from "@/server/pipeline/extract/complete-line";
import { fromLlmExtraction, type LlmExtraction } from "@/server/pipeline/extract/llm-schema";

describe("completeLine", () => {
  it.each([
    ["only an amount is one unit", [null, null, 4.2], [1, 4.2, 4.2]],
    ["the unit price follows from quantity and amount", [3, null, 10], [3, 3.33, 10]],
    ["the quantity follows from unit price and amount", [null, 85, 170], [2, 85, 170]],
    ["a complete line stays as printed, also when it does not add up", [2, 5, 11], [2, 5, 11]],
    ["without an amount nothing is filled in", [2, null, null], [2, null, null]],
    ["zero cannot be divided by", [0, null, 5], [0, null, 5]],
    ["a free item is priced at zero", [null, null, 0], [1, 0, 0]],
  ])("%s", (_, [quantity, unitPrice, amount], [q, u, a]) => {
    expect(completeLine({ quantity: quantity!, unitPrice: unitPrice!, amount: amount! })).toEqual({
      quantity: q,
      unitPrice: u,
      amount: a,
    });
  });

  it("applies to the lines a model returns, so both extractors export the same receipt", () => {
    const pages = [{ index: 0, width: 600, height: 800 }];
    const layout: DocumentLayout = { source: "pdf-text", pages, lines: buildLines([], pages) };
    const none = { value: null, confidence: 0, line_ids: [] };
    const output: LlmExtraction = {
      document_type: "receipt",
      vendor_name: none,
      invoice_number: none,
      issue_date: none,
      due_date: none,
      currency: none,
      subtotal: none,
      tax: none,
      total: none,
      vat_id: none,
      iban: none,
      line_items: [
        { description: "Oat flat white", quantity: null, unit_price: null, amount: 4.2, confidence: 0.9, line_ids: [] },
      ],
    };
    expect(fromLlmExtraction(output, layout, "test").lineItems[0]).toMatchObject({
      quantity: 1,
      unitPrice: 4.2,
      amount: 4.2,
    });
  });
});
