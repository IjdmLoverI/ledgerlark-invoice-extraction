/**
 * Regenerates the bundled sample documents and their ground truth:
 *   npm run samples
 * PDFs are drawn with pdf-lib; image samples are rasterised with pdf.js and, for the
 * scan, rotated and roughened with a seeded PRNG so the output is reproducible.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import type { InvoiceData } from "../../src/lib/invoice";
import { renderPdfPages } from "../../src/server/pipeline/text/pdf";
import { computeTotals, renderSamplePdf } from "./layouts";
import { SAMPLES, type SampleSpec } from "./specs";

const OUT = path.resolve("samples");

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Grey paper, a slight rotation, blur, sensor noise and a few specks: a phone-scanner look. */
async function scanEffect(png: Buffer, scan: NonNullable<SampleSpec["scan"]>, seed: number): Promise<Buffer> {
  const image = await loadImage(png);
  const pad = Math.round(image.width * 0.04);
  const canvas = createCanvas(image.width + pad * 2, image.height + pad * 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e9e6de";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((scan.rotateDeg * Math.PI) / 180);
  ctx.filter = `blur(${scan.blur}px)`;
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";

  const rand = mulberry32(seed);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = frame.data;
  for (let i = 0; i < px.length; i += 4) {
    const grey = 0.3 * px[i]! + 0.59 * px[i + 1]! + 0.11 * px[i + 2]!;
    const shade = grey * 0.96 + 6 + (rand() + rand() - 1) * 255 * scan.noise;
    const v = Math.max(0, Math.min(255, shade));
    px[i] = v;
    px[i + 1] = v;
    px[i + 2] = Math.max(0, v - 4);
  }
  ctx.putImageData(frame, 0, 0);
  ctx.fillStyle = "rgba(40,40,40,0.55)";
  for (let i = 0; i < 160; i++) {
    ctx.beginPath();
    ctx.arc(rand() * canvas.width, rand() * canvas.height, rand() * 1.6 + 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas.encode("jpeg", 80);
}

function groundTruth(spec: SampleSpec): InvoiceData & { file: string; note: string } {
  const totals = computeTotals(spec);
  return {
    file: `${spec.id}.${spec.output}`,
    note: "Fictional sample for the Ledgerlark demo; values are exact by construction.",
    documentType: spec.kind,
    vendorName: spec.vendor.name,
    invoiceNumber: spec.invoiceNumber,
    issueDate: spec.issueDate,
    dueDate: spec.dueDate ?? null,
    currency: spec.currency,
    subtotal: totals.subtotal,
    tax: totals.tax,
    total: totals.total,
    vatId: spec.vendor.vatId ?? null,
    iban: spec.iban ?? null,
    lineItems: spec.items.map((item, i) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: totals.amounts[i]!,
    })),
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const [index, spec] of SAMPLES.entries()) {
    const pdf = Buffer.from(await renderSamplePdf(spec));
    const file = path.join(OUT, `${spec.id}.${spec.output}`);
    if (spec.output === "pdf") {
      await writeFile(file, pdf);
    } else {
      const width = spec.layout === "receipt" ? 900 : 1700;
      const [page] = await renderPdfPages(pdf, { targetWidth: width });
      const image = spec.scan ? await scanEffect(page!.png, spec.scan, 1000 + index) : page!.png;
      await writeFile(file, image);
    }
    await writeFile(path.join(OUT, `${spec.id}.json`), JSON.stringify(groundTruth(spec), null, 2) + "\n");
    console.log(`wrote ${path.relative(process.cwd(), file)}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
