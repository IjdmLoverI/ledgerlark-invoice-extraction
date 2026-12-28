import type { Extraction } from "@/lib/invoice";
import type { DocumentLayout } from "@/lib/layout";
import { getExtractor } from "./extract";
import type { Extractor } from "./extract/types";
import type { AcceptedMime } from "./intake";
import { ocrImage } from "./text/ocr";
import { extractPdfLayout, renderPdfPages } from "./text/pdf";

export type PagePreview = { page: number; bytes: Buffer; contentType: "image/png" | "image/jpeg" };

export type PipelineResult = {
  layout: DocumentLayout;
  extraction: Extraction;
  previews: PagePreview[];
};

/** A text layer worth trusting: scanned PDFs often carry none, or a few stray characters. */
function hasUsableText(layout: DocumentLayout): boolean {
  const chars = layout.lines.reduce((acc, l) => acc + l.text.replace(/\s/g, "").length, 0);
  return chars >= 40;
}

export async function readLayout(
  bytes: Buffer,
  mimeType: AcceptedMime,
  { renderPreviews = true }: { renderPreviews?: boolean } = {},
): Promise<{ layout: DocumentLayout; previews: PagePreview[] }> {
  if (mimeType !== "application/pdf") {
    const ocr = await ocrImage(bytes, 0, mimeType);
    return {
      layout: ocr.layout,
      previews: [{ page: 0, bytes: ocr.preview.bytes, contentType: ocr.preview.contentType }],
    };
  }

  const text = await extractPdfLayout(bytes);
  if (hasUsableText(text)) {
    const rendered = renderPreviews ? await renderPdfPages(bytes) : [];
    return { layout: text, previews: rendered.map((r, page) => ({ page, bytes: r.png, contentType: "image/png" })) };
  }

  // Scanned PDF: rasterise each page and OCR it.
  const rendered = await renderPdfPages(bytes, { targetWidth: 1800 });
  const layout: DocumentLayout = { source: "ocr", pages: [], lines: [] };
  const previews: PagePreview[] = [];
  for (const [page, r] of rendered.entries()) {
    const ocr = await ocrImage(r.png, page, "image/png");
    layout.pages.push(...ocr.layout.pages);
    for (const line of ocr.layout.lines) layout.lines.push({ ...line, id: layout.lines.length });
    previews.push({ page, bytes: ocr.preview.bytes, contentType: ocr.preview.contentType });
  }
  return { layout, previews };
}

export async function runPipeline(
  bytes: Buffer,
  mimeType: AcceptedMime,
  {
    extractor = getExtractor(),
    renderPreviews = true,
    signal,
  }: { extractor?: Extractor; renderPreviews?: boolean; signal?: AbortSignal } = {},
): Promise<PipelineResult> {
  const { layout, previews } = await readLayout(bytes, mimeType, { renderPreviews });
  const started = performance.now();
  const output = await extractor.extract(layout, signal);
  return {
    layout,
    previews,
    extraction: {
      documentType: output.documentType,
      fields: output.fields,
      lineItems: output.lineItems,
      extractor: { id: extractor.id, label: extractor.label, model: output.model },
      textSource: layout.source,
      durationMs: Math.round(performance.now() - started),
      ...(output.usage ? { usage: output.usage } : {}),
    },
  };
}
