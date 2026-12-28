import { describe, expect, it } from "vitest";
import { buildLines, type DocumentLayout } from "@/lib/layout";
import { locateValue } from "@/server/pipeline/locate";

const pages = [{ index: 0, width: 600, height: 800 }];
const t = (text: string, x: number, y: number, h = 0.015) => ({
  page: 0,
  text,
  confidence: 1,
  bbox: { x, y, w: text.length * 0.011, h },
});

describe("buildLines", () => {
  it("groups tokens into rows in reading order and splits columns by wide gaps", () => {
    const lines = buildLines(
      [
        t("Amount", 0.85, 0.3),
        t("Description", 0.1, 0.3),
        t("Qty", 0.6, 0.302),
        t("Kestrel", 0.1, 0.1),
        t("GmbH", 0.19, 0.1),
      ],
      pages,
    );
    expect(lines.map((l) => l.text)).toEqual(["Kestrel GmbH", "Description  Qty  Amount"]);
    expect(lines[1]!.segments.map((s) => s.text)).toEqual(["Description", "Qty", "Amount"]);
    expect(lines.map((l) => l.id)).toEqual([0, 1]);
  });

  it("keeps lines on different pages apart", () => {
    const lines = buildLines(
      [{ ...t("Page two", 0.1, 0.1), page: 1 }, t("Page one", 0.1, 0.1)],
      [...pages, { index: 1, width: 600, height: 800 }],
    );
    expect(lines.map((l) => [l.page, l.text])).toEqual([
      [0, "Page one"],
      [1, "Page two"],
    ]);
  });

  it("lays out tens of thousands of tokens without holding up the server", () => {
    const tokens = Array.from({ length: 20_000 }, (_, i) => t(`a${i}`, 0.1 + (i % 7) * 0.1, i / 20_000, 0.00001));
    const started = performance.now();
    expect(buildLines(tokens, pages).length).toBeGreaterThan(10_000);
    expect(performance.now() - started).toBeLessThan(1_500);
  });

  it("averages token confidence for the line and keeps the minimum per segment", () => {
    const [line] = buildLines(
      [
        { ...t("Total", 0.1, 0.5), confidence: 0.92 },
        { ...t("12.00", 0.8, 0.5), confidence: 0.61 },
      ],
      pages,
    );
    expect(line!.confidence).toBeCloseTo(0.765);
    expect(line!.segments.map((s) => s.confidence)).toEqual([0.92, 0.61]);
  });
});

describe("locateValue", () => {
  const layout: DocumentLayout = {
    source: "pdf-text",
    pages,
    lines: buildLines(
      [t("Invoice No.", 0.6, 0.1), t("KL-48213", 0.85, 0.1), t("Total due", 0.6, 0.6), t("EUR 1.354,93", 0.8, 0.6)],
      pages,
    ),
  };

  it("narrows a cited line to the segment holding the value", () => {
    expect(locateValue(layout, [0], "KL-48213")?.bbox.x).toBeCloseTo(0.85);
    expect(locateValue(layout, [1], 1354.93)?.bbox.x).toBeCloseTo(0.8);
  });

  it("finds a three-decimal value whichever way its separator is read", () => {
    const fuel: DocumentLayout = {
      source: "pdf-text",
      pages,
      lines: buildLines([t("Diesel", 0.05, 0.3), t("1.459", 0.5, 0.3), t("0.125", 0.7, 0.3)], pages),
    };
    expect(locateValue(fuel, [0], 1.459)?.bbox.x).toBeCloseTo(0.5);
    expect(locateValue(fuel, [0], 0.125)?.bbox.x).toBeCloseTo(0.7);
  });

  it("searches the whole document when the citation is missing or wrong", () => {
    expect(locateValue(layout, [], 1354.93)?.bbox.y).toBeCloseTo(0.6);
    expect(locateValue(layout, [99], "KL-48213")?.page).toBe(0);
    expect(locateValue(layout, [], "nowhere")).toBeNull();
  });

  it("can leave the page alone, where a short value would match part of a word", () => {
    const europa: DocumentLayout = {
      source: "pdf-text",
      pages,
      lines: buildLines([t("Europa BV", 0.05, 0.05)], pages),
    };
    expect(locateValue(europa, [], "EUR", { searchPage: false })).toBeNull();
    expect(locateValue(layout, [1], "EUR", { searchPage: false })?.bbox.x).toBeCloseTo(0.8);
  });
});
