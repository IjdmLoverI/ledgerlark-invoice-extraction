import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { extractionToData, FIELD_KEYS, type InvoiceData, InvoiceDataSchema } from "@/lib/invoice";
import { toCents } from "@/lib/money";
import { demoExtractor } from "./extract";
import type { Extractor } from "./extract/types";
import type { AcceptedMime } from "./intake";
import { runPipeline } from "./process";

export type FieldCheck = { field: string; expected: unknown; actual: unknown; correct: boolean };
export type SampleResult = { file: string; textSource: string; checks: FieldCheck[]; ms: number };
export type AccuracyReport = {
  samples: SampleResult[];
  correct: number;
  total: number;
  accuracy: number;
  byField: Record<string, { correct: number; total: number }>;
};

const norm = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : v);

function same(expected: unknown, actual: unknown): boolean {
  if (expected === null || expected === undefined) return actual === null || actual === undefined;
  if (typeof expected === "number") return typeof actual === "number" && toCents(actual) === toCents(expected);
  return norm(expected) === norm(actual);
}

/** Field-by-field comparison; line items are matched by position and scored per column. */
export function compareToTruth(actual: InvoiceData, truth: InvoiceData): FieldCheck[] {
  const checks: FieldCheck[] = FIELD_KEYS.map((field) => ({
    field,
    expected: truth[field],
    actual: actual[field],
    correct: same(truth[field], actual[field]),
  }));
  checks.push({
    field: "lineItems.count",
    expected: truth.lineItems.length,
    actual: actual.lineItems.length,
    correct: truth.lineItems.length === actual.lineItems.length,
  });
  truth.lineItems.forEach((item, i) => {
    const got = actual.lineItems[i];
    for (const column of ["description", "quantity", "unitPrice", "amount"] as const) {
      checks.push({
        field: `lineItems.${column}`,
        expected: item[column],
        actual: got?.[column] ?? null,
        correct: same(item[column], got?.[column] ?? null),
      });
    }
  });
  return checks;
}

const MIME: Record<string, AcceptedMime> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

export async function evaluateSamples(
  dir: string,
  extractor: Extractor = demoExtractor,
  filter?: (file: string) => boolean,
): Promise<AccuracyReport> {
  const files = (await readdir(dir))
    .filter((f) => MIME[path.extname(f).toLowerCase()] && (!filter || filter(f)))
    .sort();
  const samples: SampleResult[] = [];
  for (const file of files) {
    const truthPath = path.join(dir, file.replace(/\.(pdf|png|jpe?g)$/i, ".json"));
    const truth = InvoiceDataSchema.parse(JSON.parse(await readFile(truthPath, "utf8")));
    const started = performance.now();
    const bytes = await readFile(path.join(dir, file));
    const result = await runPipeline(bytes, MIME[path.extname(file).toLowerCase()]!, {
      extractor,
      renderPreviews: false,
    });
    samples.push({
      file,
      textSource: result.extraction.textSource,
      checks: compareToTruth(extractionToData(result.extraction), truth),
      ms: Math.round(performance.now() - started),
    });
  }

  const byField: AccuracyReport["byField"] = {};
  let correct = 0;
  let total = 0;
  for (const s of samples) {
    for (const c of s.checks) {
      byField[c.field] ??= { correct: 0, total: 0 };
      byField[c.field]!.total++;
      total++;
      if (c.correct) {
        byField[c.field]!.correct++;
        correct++;
      }
    }
  }
  return { samples, correct, total, accuracy: total ? correct / total : 0, byField };
}
