import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type AccuracyReport, evaluateSamples } from "@/server/pipeline/accuracy";
import { terminateOcr } from "@/server/pipeline/text/ocr";

/**
 * The demo extractor must keep handling the bundled samples. Floors sit a little under
 * the measured accuracy (see `npm run accuracy`) so OCR jitter does not flake the suite.
 */
const ACCURACY_FLOOR = 0.95;
const PDF_FLOOR = 1;

const SAMPLES = path.resolve("samples");
let report: AccuracyReport;

afterAll(async () => {
  await terminateOcr();
});

describe("demo extractor on the bundled samples", () => {
  it("reads every text-layer PDF exactly", async () => {
    const pdfs = await evaluateSamples(SAMPLES, undefined, (f) => f.endsWith(".pdf"));
    expect(pdfs.samples.length).toBeGreaterThanOrEqual(7);
    const misses = pdfs.samples.flatMap((s) =>
      s.checks
        .filter((c) => !c.correct)
        .map((c) => `${s.file} ${c.field}: ${String(c.actual)} ≠ ${String(c.expected)}`),
    );
    expect(misses).toEqual([]);
    expect(pdfs.accuracy).toBeGreaterThanOrEqual(PDF_FLOOR);
  });

  it("keeps field-level accuracy above the floor across PDFs, images and the skewed scan", async () => {
    report = await evaluateSamples(SAMPLES);
    expect(report.samples.length).toBeGreaterThanOrEqual(12);
    expect(report.samples.some((s) => s.textSource === "ocr")).toBe(true);
    expect(report.accuracy).toBeGreaterThanOrEqual(ACCURACY_FLOOR);
  }, 240_000);

  it("gets the totals right on every sample", () => {
    for (const field of ["total", "currency", "invoiceNumber"]) {
      const score = report.byField[field]!;
      expect(score.correct, field).toBe(score.total);
    }
  });
});
