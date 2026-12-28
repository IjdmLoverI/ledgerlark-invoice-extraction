import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  type Extraction,
  extractionToData,
  FIELD_KEYS,
  type InvoiceData,
  InvoiceDataSchema,
  LOW_CONFIDENCE,
  type TokenUsage,
} from "@/lib/invoice";
import { toCents } from "@/lib/money";
import { demoExtractor } from "./extract";
import type { Extractor } from "./extract/types";
import type { AcceptedMime } from "./intake";
import { runPipeline } from "./process";

export type FieldCheck = {
  field: string;
  expected: unknown;
  actual: unknown;
  correct: boolean;
  /** What the extractor gave this value; null where it read nothing or gives no number. */
  confidence: number | null;
};
export type SampleResult = {
  file: string;
  textSource: string | null;
  checks: FieldCheck[];
  /** Time to get the text, OCR included, and time the extractor took. */
  textMs: number;
  extractMs: number;
  usage: TokenUsage | null;
  /** Set when the extraction failed; every field of the sample then counts as wrong. */
  error: string | null;
};
type Score = { correct: number; total: number };
export type AccuracyReport = {
  samples: SampleResult[];
  correct: number;
  total: number;
  accuracy: number;
  byField: Record<string, Score>;
  /** Fields the document does not have, where "nothing found" is the right answer. */
  expectedEmpty: Score;
  /** How often values read with a given confidence were right. */
  byConfidence: (Score & { band: string })[];
  /** Wrong values a reviewer would not be pointed to. */
  confidentlyWrong: number;
};

const BANDS = [
  { band: "0.90 to 1.00", from: 0.9 },
  { band: `${LOW_CONFIDENCE.toFixed(2)} to 0.89`, from: LOW_CONFIDENCE },
  { band: `below ${LOW_CONFIDENCE.toFixed(2)}, flagged`, from: 0 },
];

const norm = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").toLowerCase() : v);

/** Amounts are compared in cents. Quantities and unit prices are not: 0.012 is not 0.01. */
function same(expected: unknown, actual: unknown, exact = false): boolean {
  if (expected === null || expected === undefined) return actual === null || actual === undefined;
  if (typeof expected === "number") {
    if (typeof actual !== "number") return false;
    return exact ? Math.abs(actual - expected) < 1e-9 : toCents(actual) === toCents(expected);
  }
  return norm(expected) === norm(actual);
}

/**
 * Field-by-field comparison; line items are matched by position and scored per column. With the
 * extraction the data came from, each check also carries the confidence of the value it looked at.
 */
export function compareToTruth(actual: InvoiceData, truth: InvoiceData, extraction?: Extraction): FieldCheck[] {
  const confidenceOf = (value: unknown, source: { confidence: number } | undefined) =>
    value === null || value === undefined ? null : (source?.confidence ?? null);
  const checks: FieldCheck[] = FIELD_KEYS.map((field) => ({
    field,
    expected: truth[field],
    actual: actual[field],
    correct: same(truth[field], actual[field]),
    confidence: confidenceOf(actual[field], extraction?.fields[field]),
  }));
  checks.push(
    {
      field: "documentType",
      expected: truth.documentType,
      actual: actual.documentType,
      correct: truth.documentType === actual.documentType,
      confidence: null,
    },
    {
      field: "lineItems.count",
      expected: truth.lineItems.length,
      actual: actual.lineItems.length,
      correct: truth.lineItems.length === actual.lineItems.length,
      confidence: null,
    },
  );
  truth.lineItems.forEach((item, i) => {
    const got = actual.lineItems[i];
    for (const column of ["description", "quantity", "unitPrice", "amount"] as const) {
      checks.push({
        field: `lineItems.${column}`,
        expected: item[column],
        actual: got?.[column] ?? null,
        correct: same(item[column], got?.[column] ?? null, column !== "amount"),
        confidence: confidenceOf(got?.[column], extraction?.lineItems[i]),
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
    const bytes = await readFile(path.join(dir, file));
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    try {
      const { extraction } = await runPipeline(bytes, MIME[path.extname(file).toLowerCase()]!, {
        extractor,
        renderPreviews: false,
      });
      samples.push({
        file,
        textSource: extraction.textSource,
        checks: compareToTruth(extractionToData(extraction), truth, extraction),
        textMs: elapsed() - extraction.durationMs,
        extractMs: extraction.durationMs,
        usage: extraction.usage ?? null,
        error: null,
      });
    } catch (error) {
      // One refusal or timeout must neither end a paid run nor flatter the score.
      samples.push({
        file,
        textSource: null,
        checks: compareToTruth(truth, truth).map((check) => ({ ...check, actual: null, correct: false })),
        textMs: 0,
        extractMs: elapsed(),
        usage: (error as { usage?: TokenUsage }).usage ?? null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { samples, ...summarise(samples.flatMap((s) => s.checks)) };
}

function summarise(checks: FieldCheck[]): Omit<AccuracyReport, "samples"> {
  const score = (subset: FieldCheck[]): Score => ({
    correct: subset.filter((c) => c.correct).length,
    total: subset.length,
  });
  const { correct, total } = score(checks);
  const bandOf = (confidence: number) => BANDS.find((b) => confidence >= b.from)?.band;
  return {
    correct,
    total,
    accuracy: total ? correct / total : 0,
    byField: Object.fromEntries(
      [...new Set(checks.map((c) => c.field))].map((field) => [field, score(checks.filter((c) => c.field === field))]),
    ),
    expectedEmpty: score(checks.filter((c) => c.expected === null)),
    byConfidence: BANDS.map(({ band }) => ({
      band,
      ...score(checks.filter((c) => c.confidence !== null && bandOf(c.confidence) === band)),
    })),
    confidentlyWrong: checks.filter((c) => !c.correct && (c.confidence ?? 0) >= LOW_CONFIDENCE).length,
  };
}
