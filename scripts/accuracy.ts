/**
 * Field-level accuracy of an extractor on the bundled samples.
 *   npm run accuracy                 # demo (rule-based) extractor
 *   EXTRACTOR=anthropic npm run accuracy   # uses the configured LLM (costs API calls)
 */
import path from "node:path";
import { getExtractor } from "../src/server/pipeline/extract";
import { evaluateSamples } from "../src/server/pipeline/accuracy";
import { terminateOcr } from "../src/server/pipeline/text/ocr";
import { env } from "../src/server/env";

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
      accuracy: `${((ok / s.checks.length) * 100).toFixed(1)}%`,
      ms: s.ms,
    };
  });
  console.table(rows);

  console.log("By field:");
  console.table(
    Object.entries(report.byField).map(([field, v]) => ({
      field,
      correct: `${v.correct}/${v.total}`,
      accuracy: `${((v.correct / v.total) * 100).toFixed(1)}%`,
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
  console.log(`\nOverall field accuracy: ${(report.accuracy * 100).toFixed(1)}% (${report.correct}/${report.total})`);
  await terminateOcr();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
