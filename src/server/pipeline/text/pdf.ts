import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildLines, type DocumentLayout, type PageInfo, type Token } from "@/lib/layout";

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let pdfjsPromise: Promise<PdfJs> | null = null;

/** Resolved from the project root at runtime: bundlers rewrite require.resolve() calls. */
function pdfjsRoot(): string {
  return path.join(process.cwd(), "node_modules", "pdfjs-dist");
}

/** The Node build of pdf.js; in Node it runs its worker in-process ("fake worker"). */
async function pdfjs(): Promise<PdfJs> {
  pdfjsPromise ??= (async () => {
    const lib = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as PdfJs;
    lib.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(pdfjsRoot(), "legacy", "build", "pdf.worker.mjs")).href;
    return lib;
  })();
  return pdfjsPromise;
}

async function open(bytes: Uint8Array) {
  const lib = await pdfjs();
  const root = pdfjsRoot();
  return lib.getDocument({
    data: new Uint8Array(bytes),
    // pdf.js reads these with fs and insists on a trailing "/", also on Windows.
    standardFontDataUrl: `${root.split(path.sep).join("/")}/standard_fonts/`,
    wasmUrl: `${root.split(path.sep).join("/")}/wasm/`,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;
}

export async function countPdfPages(bytes: Uint8Array): Promise<number> {
  const doc = await open(bytes);
  try {
    return doc.numPages;
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** Text layer with positions. Empty (or nearly) for scanned PDFs. */
export async function extractPdfLayout(bytes: Uint8Array): Promise<DocumentLayout> {
  const lib = await pdfjs();
  const doc = await open(bytes);
  try {
    const pages: PageInfo[] = [];
    const tokens: (Token & { page: number })[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      pages.push({ index: n - 1, width: viewport.width, height: viewport.height });
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [, , c, d, e, f] = lib.Util.transform(viewport.transform, item.transform) as number[];
        const fontHeight = Math.hypot(c!, d!);
        const top = f! - fontHeight * 0.8;
        tokens.push({
          page: n - 1,
          text: item.str,
          confidence: 1,
          bbox: {
            x: e! / viewport.width,
            y: top / viewport.height,
            w: (item.width * viewport.scale) / viewport.width,
            h: fontHeight / viewport.height,
          },
        });
      }
      page.cleanup();
    }
    return { source: "pdf-text", pages, lines: buildLines(tokens, pages) };
  } finally {
    await doc.loadingTask.destroy();
  }
}

/** Rasterises every page to PNG for the review preview (and for OCR of scanned PDFs). */
export async function renderPdfPages(
  bytes: Uint8Array,
  { targetWidth = 1400 } = {},
): Promise<{ png: Buffer; width: number; height: number }[]> {
  const doc = await open(bytes);
  try {
    const out: { png: Buffer; width: number; height: number }[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, targetWidth / base.width) });
      const width = Math.ceil(viewport.width);
      const height = Math.ceil(viewport.height);
      // In Node the factory hands out @napi-rs/canvas objects; pdf.js types them as DOM canvases.
      const factory = doc.canvasFactory as {
        create(w: number, h: number): { canvas: unknown; context: CanvasRenderingContext2D };
      };
      const { canvas, context } = factory.create(width, height);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      await page.render({ canvas: canvas as HTMLCanvasElement, canvasContext: context, viewport }).promise;
      out.push({ png: (canvas as { toBuffer(mime: "image/png"): Buffer }).toBuffer("image/png"), width, height });
      page.cleanup();
    }
    return out;
  } finally {
    await doc.loadingTask.destroy();
  }
}
