import { describe, expect, it } from "vitest";
import { buildLines, type DocumentLayout } from "@/lib/layout";
import { LOW_CONFIDENCE } from "@/lib/invoice";
import { extractWithRules } from "@/server/pipeline/extract/demo";

const pages = [{ index: 0, width: 600, height: 800 }];
const t = (text: string, x: number, y: number) => ({
  page: 0,
  text,
  confidence: 1,
  bbox: { x, y, w: text.length * 0.011, h: 0.015 },
});

/** A receipt with label and amount columns; the first line is the shop. */
const receipt = (...rows: [string, string][]): DocumentLayout => ({
  source: "pdf-text",
  pages,
  lines: buildLines(
    [
      t("Corner Shop", 0.05, 0.05),
      ...rows.flatMap(([a, b], i) => [t(a, 0.05, 0.3 + i * 0.04), t(b, 0.85, 0.3 + i * 0.04)]),
    ],
    pages,
  ),
});

describe("demo extractor confidence", () => {
  it("does not take its own subtotal and tax as proof when a line was missed", () => {
    const { fields, lineItems } = extractWithRules(
      receipt(["Bread", "EUR 4.00"], ["Cheese", "EUR 9,?0"], ["TOTAL", "EUR 13.90"]),
    );
    expect(fields.tax).toMatchObject({ value: 9.9, source: null });
    for (const derived of [fields.subtotal, fields.tax]) expect(derived.confidence).toBeLessThan(LOW_CONFIDENCE);
    expect(fields.total.confidence).toBe(0.9);
    expect(lineItems).toEqual([expect.objectContaining({ description: "Bread", confidence: 0.92 })]);
  });

  it("raises printed numbers that add up", () => {
    const { fields, lineItems } = extractWithRules(
      receipt(
        ["Bread", "EUR 4.00"],
        ["Cheese", "EUR 6.00"],
        ["Subtotal", "10.00"],
        ["VAT 10%", "1.00"],
        ["TOTAL", "11.00"],
      ),
    );
    expect([fields.subtotal, fields.tax, fields.total].map((f) => f.confidence)).toEqual([0.97, 0.97, 0.97]);
    expect(lineItems.map((i) => i.confidence)).toEqual([0.95, 0.95]);
  });
});

describe("demo extractor line items", () => {
  it("reads a three-decimal fuel price that the line's arithmetic confirms", () => {
    const layout: DocumentLayout = {
      source: "pdf-text",
      pages,
      lines: buildLines(
        [
          t("Harbour Fuel Stop", 0.05, 0.05),
          t("Diesel", 0.05, 0.3),
          t("42.15", 0.4, 0.3),
          t("x", 0.46, 0.3),
          t("1.459", 0.48, 0.3),
          t("61.50", 0.85, 0.3),
          t("TOTAL", 0.05, 0.4),
          t("61.50", 0.85, 0.4),
        ],
        pages,
      ),
    };
    const item = extractWithRules(layout).lineItems.find((i) => i.description === "Diesel");
    expect(item).toMatchObject({ quantity: 42.15, unitPrice: 1.459, amount: 61.5 });
  });
});
