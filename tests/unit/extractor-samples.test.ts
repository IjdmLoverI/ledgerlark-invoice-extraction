import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type AccuracyReport, evaluateSamples } from "@/server/pipeline/accuracy";
import { terminateOcr } from "@/server/pipeline/text/ocr";

/** Every field of every bundled sample must match its JSON, so a change that breaks one is named here. */
const SAMPLES = path.resolve("samples");
let report: AccuracyReport;

afterAll(async () => {
  await terminateOcr();
});

/** The wrong fields as "file field: read ≠ expected", so a failure says what broke. */
const misses = (r: AccuracyReport) =>
  r.samples.flatMap((s) =>
    s.checks.filter((c) => !c.correct).map((c) => `${s.file} ${c.field}: ${String(c.actual)} ≠ ${String(c.expected)}`),
  );

describe("demo extractor on the bundled samples", () => {
  it("reads every text-layer PDF exactly", async () => {
    const pdfs = await evaluateSamples(SAMPLES, undefined, (f) => f.endsWith(".pdf"));
    expect(pdfs.samples).toHaveLength(7);
    expect(misses(pdfs)).toEqual([]);
  });

  it("reads every field of all twelve samples, images and the skewed scan included", async () => {
    report = await evaluateSamples(SAMPLES);
    expect(report.samples).toHaveLength(12);
    expect(report.samples.filter((s) => s.textSource === "ocr")).toHaveLength(5);
    expect(misses(report)).toEqual([]);
    expect(report.total).toBe(360); // the number in the README
  }, 240_000);

  it("gets the totals right on every sample", () => {
    for (const field of ["total", "currency", "invoiceNumber"]) {
      const score = report.byField[field]!;
      expect(score.correct, field).toBe(score.total);
    }
  });
});
