/** Prints the text lines and column segments the pipeline sees for one file: npm run debug:layout -- <file> */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readLayout } from "../src/server/pipeline/process";
import { sniffType } from "../src/server/pipeline/intake";
import { terminateOcr } from "../src/server/pipeline/text/ocr";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: npm run debug:layout -- <file>");
  const bytes = await readFile(path.resolve(file));
  const type = sniffType(bytes);
  if (!type) throw new Error("Not a PDF, PNG or JPG");
  const { layout } = await readLayout(bytes, type, { renderPreviews: false });
  console.log(`${layout.source}, ${layout.pages.length} page(s), ${layout.lines.length} lines`);
  for (const line of layout.lines) {
    console.log(
      `[${line.id}] p${line.page} y=${line.bbox.y.toFixed(3)} conf=${line.confidence.toFixed(2)} | ${line.segments.map((s) => s.text).join(" ‖ ")}`,
    );
  }
  await terminateOcr();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
