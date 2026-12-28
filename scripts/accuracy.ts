/**
 * Accuracy of an extractor on the bundled samples, by field and by confidence, with time and tokens.
 *   npm run accuracy                 # demo (rule-based) extractor
 *   EXTRACTOR=anthropic npm run accuracy   # uses the configured LLM (costs API calls)
 */
import path from "node:path";
import { LOW_CONFIDENCE } from "../src/lib/invoice";
import { getExtractor } from "../src/server/pipeline/extract";
import { describeUsage } from "../src/server/pipeline/extract/usage";
import { evaluateSamples } from "../src/server/pipeline/accuracy";
import { terminateOcr } from "../src/server/pipeline/text/ocr";
import { env } from "../src/server/env";

const percent = (correct: number, total: number) => (total ? `${((correct / total) * 100).toFixed(1)}%` : "n/a");

async function main() {
  const extractor = getExtractor(env().extractor);
  console.log(`Extractor: ${extractor.label}\n`);
  const report = await evaluateSamples(path.resolve("samples"), extractor);

  const rows = report.samples.map((s) => {
    const ok = s.checks.filter((c) => c.correct).length;
    return {
      sample: s.file,
      source: s.textSource,
      fields: `${ok}/${s.checks.length}`,
      accuracy: percent(ok, s.checks.length),
      "text ms": s.textMs,
      "extract ms": s.extractMs,
      ...(s.usage ? { "tokens in": s.usage.inputTokens, "tokens out": s.usage.outputTokens } : {}),
      ...(s.error ? { error: s.error.slice(0, 80) } : {}),
    };
  });
  console.table(rows);

  console.log("By field:");
  console.table(
    Object.entries(report.byField).map(([field, v]) => ({
      field,
      correct: `${v.correct}/${v.total}`,
      accuracy: percent(v.correct, v.total),
    })),
  );

  console.log("By confidence, for the values the extractor read:");
  console.table(
    report.byConfidence.map(({ band, correct, total }) => ({
      confidence: band,
      correct: `${correct}/${total}`,
      accuracy: percent(correct, total),
    })),
  );

  const misses = report.samples.flatMap((s) =>
    s.checks
      .filter((c) => !c.correct)
      .map((c) => ({ sample: s.file, field: c.field, expected: c.expected, actual: c.actual })),
  );
  if (misses.length) {
    console.log("Misses:");
    console.table(misses);
  }
  const { expectedEmpty } = report;
  console.log(`\nOverall field accuracy: ${percent(report.correct, report.total)} (${report.correct}/${report.total})`);
  console.log(`Of these, fields the document does not have: ${expectedEmpty.correct}/${expectedEmpty.total}`);
  console.log(`Wrong with a confidence of ${LOW_CONFIDENCE} or more, so not flagged: ${report.confidentlyWrong}`);
  const usage = report.samples.reduce(
    (sum, s) => ({
      inputTokens: sum.inputTokens + (s.usage?.inputTokens ?? 0),
      outputTokens: sum.outputTokens + (s.usage?.outputTokens ?? 0),
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  if (usage.inputTokens) console.log(`Model usage: ${describeUsage(usage)}`);
  await terminateOcr();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
