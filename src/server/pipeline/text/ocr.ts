import { mkdirSync } from "node:fs";
import type Tesseract from "tesseract.js";
import { type DocumentLayout, makeLine, type Token } from "@/lib/layout";
import { env } from "@/server/env";
import { imageSize } from "./image-size";

type Worker = Tesseract.Worker;

type OcrState = { worker: Promise<Worker> | null; queue: Promise<unknown> };

const globalForOcr = globalThis as unknown as { __ledgerlarkOcr?: OcrState };

/** One page takes seconds. Past this the worker is stuck, and every later scan would wait behind it. */
const OCR_TIMEOUT_MS = 120_000;

async function createOcrWorker(): Promise<Worker> {
  const { createWorker, OEM } = await import("tesseract.js");
  const { langPath, cacheDir } = env().ocr;
  mkdirSync(cacheDir, { recursive: true });
  // Language data comes from the pinned @tesseract.js-data/eng package; nothing is downloaded.
  return createWorker("eng", OEM.LSTM_ONLY, { langPath, cachePath: cacheDir, gzip: true });
}

/** Runs a task on the shared worker. A worker that failed to start or got stuck is replaced for the next task. */
async function runOnWorker<T>(state: OcrState, task: (worker: Worker) => Promise<T>, timeoutMs: number): Promise<T> {
  const starting = (state.worker ??= createOcrWorker());
  const worker = await starting.catch((error) => {
    state.worker = null;
    throw error;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      state.worker = null;
      void worker.terminate();
      reject(new Error(`Reading the page took longer than ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);
  });
  return Promise.race([task(worker), timeout]).finally(() => clearTimeout(timer));
}

/** One Tesseract worker per process; recognitions run one after another. */
export function withWorker<T>(task: (worker: Worker) => Promise<T>, timeoutMs = OCR_TIMEOUT_MS): Promise<T> {
  const state = (globalForOcr.__ledgerlarkOcr ??= { worker: null, queue: Promise.resolve() });
  const run = state.queue.then(() => runOnWorker(state, task, timeoutMs));
  state.queue = run.catch(() => undefined);
  return run;
}

export async function terminateOcr(): Promise<void> {
  const state = globalForOcr.__ledgerlarkOcr;
  globalForOcr.__ledgerlarkOcr = undefined;
  const worker = await state?.worker?.catch(() => null);
  await worker?.terminate();
}

export type OcrPage = {
  layout: DocumentLayout;
  /** The image the boxes refer to: the deskewed copy when Tesseract rotated it. */
  preview: { bytes: Buffer; contentType: "image/png" | "image/jpeg"; width: number; height: number };
  rotateRadians: number;
};

/** Dust and paper texture come back as low-confidence punctuation or single characters. */
function isSpeck(text: string, confidence: number): boolean {
  const t = text.trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return confidence < 75;
  return t.length === 1 && confidence < 50;
}

function decodeDataUrl(dataUrl: string): Buffer {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

/** OCR of one page image, with word boxes normalised to the (possibly deskewed) image. */
export async function ocrImage(
  bytes: Buffer,
  pageIndex = 0,
  contentType: "image/png" | "image/jpeg" = "image/png",
): Promise<OcrPage> {
  const result = await withWorker((worker) =>
    worker.recognize(bytes, { rotateAuto: true }, { blocks: true, imageColor: true }),
  );
  const rotated = Math.abs(result.data.rotateRadians ?? 0) > 0;
  const previewBytes = rotated && result.data.imageColor ? decodeDataUrl(result.data.imageColor) : bytes;
  const size = imageSize(previewBytes);
  if (!size) throw new Error("Could not read the image dimensions");

  const aspect = size.height / size.width;
  const lines: DocumentLayout["lines"] = [];
  for (const block of result.data.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const tokens: Token[] = line.words
          .filter((w) => w.text.trim() && !isSpeck(w.text, w.confidence))
          .map((w) => ({
            text: w.text,
            confidence: Math.max(0, Math.min(1, w.confidence / 100)),
            bbox: {
              x: w.bbox.x0 / size.width,
              y: w.bbox.y0 / size.height,
              w: (w.bbox.x1 - w.bbox.x0) / size.width,
              h: (w.bbox.y1 - w.bbox.y0) / size.height,
            },
          }));
        if (tokens.length) lines.push(makeLine(0, pageIndex, tokens, aspect));
      }
    }
  }
  return {
    layout: {
      source: "ocr",
      pages: [{ index: pageIndex, width: size.width, height: size.height }],
      lines: mergeRows(lines, aspect),
    },
    preview: {
      bytes: previewBytes,
      contentType: rotated ? "image/png" : contentType,
      width: size.width,
      height: size.height,
    },
    rotateRadians: result.data.rotateRadians ?? 0,
  };
}

/**
 * Tesseract splits a visual row into separate lines when its parts land in different
 * layout blocks ("Subtotal" on the left, the amount on the right). Re-join them so
 * label and value share a line, as they do in the PDF text layer.
 */
function mergeRows(lines: DocumentLayout["lines"], aspect: number): DocumentLayout["lines"] {
  const sorted = [...lines].sort((a, b) => a.bbox.y + a.bbox.h / 2 - (b.bbox.y + b.bbox.h / 2));
  const rows: DocumentLayout["lines"][] = [];
  for (const line of sorted) {
    const center = line.bbox.y + line.bbox.h / 2;
    const row = rows.find((r) => {
      const ref = r[0]!;
      const refCenter = ref.bbox.y + ref.bbox.h / 2;
      const overlapsHorizontally = r.some(
        (l) => l.bbox.x < line.bbox.x + line.bbox.w && line.bbox.x < l.bbox.x + l.bbox.w,
      );
      return !overlapsHorizontally && Math.abs(refCenter - center) < Math.min(ref.bbox.h, line.bbox.h) * 0.6;
    });
    if (row) row.push(line);
    else rows.push([line]);
  }
  return rows.map((row, id) =>
    makeLine(
      id,
      row[0]!.page,
      row.flatMap((l) => l.tokens),
      aspect,
    ),
  );
}
