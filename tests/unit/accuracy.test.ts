import { mkdtemp, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InvoiceData } from "@/lib/invoice";
import { compareToTruth, evaluateSamples } from "@/server/pipeline/accuracy";
import { demoExtractor } from "@/server/pipeline/extract";
import type { Extractor } from "@/server/pipeline/extract/types";
import { PermanentExtractionError } from "@/server/pipeline/extract/types";

const truth: InvoiceData = {
  documentType: "invoice",
  vendorName: "Redwing",
  invoiceNumber: "R-1",
  issueDate: "2026-10-02",
  dueDate: null,
  currency: "EUR",
  subtotal: 12,
  tax: 0,
  total: 12,
  vatId: null,
  iban: null,
  lineItems: [{ description: "Words", quantity: 1000, unitPrice: 0.012, amount: 12 }],
};
const wrong = (actual: InvoiceData) =>
  compareToTruth(actual, truth)
    .filter((c) => !c.correct)
    .map((c) => c.field);

describe("compareToTruth", () => {
  it("scores the document type, and unit prices to the last digit", () => {
    expect(wrong(truth)).toEqual([]);
    expect(wrong({ ...truth, documentType: "receipt" })).toEqual(["documentType"]);
    expect(wrong({ ...truth, lineItems: [{ ...truth.lineItems[0]!, unitPrice: 0.01 }] })).toEqual([
      "lineItems.unitPrice",
    ]);
  });
});

describe("evaluateSamples", () => {
  const FILES = ["alder-finch-design-invoice", "redwing-translation-invoice"];
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "ledgerlark-eval-"));
    for (const name of FILES.flatMap((f) => [`${f}.pdf`, `${f}.json`])) {
      await copyFile(path.resolve("samples", name), path.join(dir, name));
    }
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it("counts a failed sample as wrong in every field and goes on with the next one", async () => {
    let calls = 0;
    const flaky: Extractor = {
      ...demoExtractor,
      async extract(layout) {
        if (calls++ === 0) throw new PermanentExtractionError("declined", { inputTokens: 900, outputTokens: 10 });
        return demoExtractor.extract(layout);
      },
    };
    const report = await evaluateSamples(dir, flaky);
    const [failed, read] = report.samples;
    expect(failed).toMatchObject({ error: "declined", usage: { inputTokens: 900, outputTokens: 10 } });
    expect(failed!.checks.some((c) => c.correct)).toBe(false);
    expect(read!.checks.every((c) => c.correct)).toBe(true);
    expect(report.total).toBe(failed!.checks.length + read!.checks.length);
    expect(report.correct).toBe(read!.checks.length);
  });

  it("reports how often values were right by confidence, and the wrong ones nobody would be shown", async () => {
    const overconfident: Extractor = {
      ...demoExtractor,
      async extract(layout) {
        const output = await demoExtractor.extract(layout);
        const { total, vendorName } = output.fields;
        return {
          ...output,
          fields: {
            ...output.fields,
            total: { ...total, value: 1, confidence: 0.99 },
            vendorName: { ...vendorName, value: "Nobody", confidence: 0.3 },
          },
        };
      },
    };
    const report = await evaluateSamples(dir, overconfident);
    expect(report.confidentlyWrong).toBe(2);
    const [high, , flagged] = report.byConfidence;
    expect(high!.total - high!.correct).toBe(2);
    expect(flagged!.total - flagged!.correct).toBe(2);
  });
});
