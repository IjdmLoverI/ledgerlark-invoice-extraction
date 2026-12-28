import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { inspectUpload, UploadError } from "@/server/pipeline/intake";
import { imageSize } from "@/server/pipeline/text/image-size";
import {
  extractPdfLayout,
  MAX_CANVAS_SIDE,
  MAX_RENDER_PIXELS,
  MAX_TEXT_RUNS,
  renderScale,
} from "@/server/pipeline/text/pdf";

/** A PNG signature and IHDR chunk claiming the given size; no pixel data is needed to trip intake. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

async function rejection(promise: Promise<unknown>): Promise<UploadError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(UploadError);
  return error as UploadError;
}

describe("upload intake limits", () => {
  it("refuses images whose header claims more pixels than the budget", async () => {
    const error = await rejection(inspectUpload("bomb.png", pngHeader(30_000, 30_000)));
    expect(error.code).toBe("too_large");
    expect(error.message).toMatch(/megapixels/);
  });

  it("reads the size a decoder would see, past fill bytes and decoy headers", () => {
    const frame = (height: number, width: number) => [
      0xff,
      0xc0,
      0,
      11,
      8,
      height >> 8,
      height & 255,
      width >> 8,
      width & 255,
      1,
      1,
      0x11,
      0,
    ];
    // After the fill byte a comment holds a small decoy frame; a parser that reads the fill as a marker lands on it.
    const comment = new Uint8Array(2 + 0xffff);
    comment.set([0xff, 0xfe, 0xff, 0xff]);
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, ...comment, ...frame(9000, 9000), ...Array(16).fill(0)]);
    jpeg.set(frame(100, 100), 4 + 0xfeff);
    expect(imageSize(jpeg)).toEqual({ width: 9000, height: 9000 });
    expect(imageSize(Uint8Array.from([0xff, 0xd8, 0xff, 0x00, ...frame(30, 40), ...Array(16).fill(0)]))).toEqual({
      width: 40,
      height: 30,
    });
  });

  it("refuses images that claim zero size", async () => {
    expect((await rejection(inspectUpload("empty.png", pngHeader(0, 1200)))).code).toBe("unreadable");
  });

  it("accepts an ordinary photo-sized header", async () => {
    await expect(inspectUpload("photo.png", pngHeader(4000, 3000))).resolves.toMatchObject({ mimeType: "image/png" });
  });

  it("refuses PDF pages larger than PDF's own 200-inch limit", async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([100, 1_000_000]);
    const error = await rejection(inspectUpload("tall.pdf", await pdf.save()));
    expect(error.code).toBe("too_large");
  });

  it("gives up early on a PDF with far more text than a document has", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([600, 800]);
    page.setFont(font);
    page.setFontSize(1);
    const name = page.node.newFontDictionary("F1", font.ref);
    const runs = Array.from({ length: MAX_TEXT_RUNS + 10 }, (_, i) => `1 0 0 1 ${i % 500} ${i % 790} Tm (a) Tj`);
    const stream = pdf.context.flateStream(`BT ${name} 1 Tf ${runs.join("\n")} ET`);
    page.node.addContentStream(pdf.context.register(stream));
    await expect(extractPdfLayout(await pdf.save())).rejects.toMatchObject({ permanent: true });
  });

  it("still accepts the bundled sample invoices", async () => {
    const bytes = await readFile(path.resolve("samples/redwing-translation-invoice.pdf"));
    await expect(inspectUpload("redwing.pdf", bytes)).resolves.toMatchObject({ mimeType: "application/pdf" });
  });
});

describe("renderScale", () => {
  it("aims at the target width for ordinary pages", () => {
    expect(renderScale(595, 842, 1400)).toBeCloseTo(1400 / 595);
  });

  it.each([
    [100, 1_000_000],
    [14_400, 14_400],
    [20, 14_400],
  ])("keeps a %dx%d pt page inside the pixel and side budgets", (width, height) => {
    const scale = renderScale(width, height, 1800);
    expect(width * scale * height * scale).toBeLessThanOrEqual(MAX_RENDER_PIXELS + 1);
    expect(Math.max(width, height) * scale).toBeLessThanOrEqual(MAX_CANVAS_SIDE + 1e-6);
  });
});
