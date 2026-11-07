import { describe, expect, it } from "vitest";
import { buildLines, type DocumentLayout } from "@/lib/layout";
import { extractWithRules } from "@/server/pipeline/extract/demo";

const pages = [{ index: 0, width: 600, height: 800 }];
const t = (text: string, x: number, y: number) => ({
  page: 0,
  text,
  confidence: 1,
  bbox: { x, y, w: text.length * 0.011, h: 0.015 },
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
