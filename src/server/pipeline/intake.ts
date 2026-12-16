import { createHash } from "node:crypto";
import { env } from "@/server/env";
import { imageSize } from "./text/image-size";
import { inspectPdf, MAX_PAGE_SIDE_POINTS } from "./text/pdf";

/** Pixels in an uploaded image. The header can claim any size; decoding it is what costs memory. */
export const MAX_IMAGE_PIXELS = 50_000_000;

export const ACCEPTED_TYPES = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
} as const;
export type AcceptedMime = keyof typeof ACCEPTED_TYPES;

export type UploadErrorCode = "empty" | "too_large" | "unsupported_type" | "too_many_pages" | "unreadable";

const STATUS: Record<UploadErrorCode, number> = {
  empty: 400,
  too_large: 413,
  unsupported_type: 415,
  too_many_pages: 422,
  unreadable: 422,
};

export class UploadError extends Error {
  readonly status: number;
  constructor(
    readonly code: UploadErrorCode,
    message: string,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

/** Decides the type from the file's first bytes; the browser-supplied type is not trusted. */
export function sniffType(bytes: Uint8Array): AcceptedMime | null {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") return "application/pdf";
  if (bytes.length >= 8 && bytes[0] === 0x89 && String.fromCharCode(...bytes.subarray(1, 4)) === "PNG")
    return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

export type InspectedUpload = {
  filename: string;
  mimeType: AcceptedMime;
  extension: (typeof ACCEPTED_TYPES)[AcceptedMime];
  pageCount: number;
  sha256: string;
};

export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "document";
  const cleaned = base
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "document").slice(0, 120);
}

export async function inspectUpload(name: string, bytes: Uint8Array): Promise<InspectedUpload> {
  const { maxUploadBytes, maxPages } = env().limits;
  if (bytes.length === 0) throw new UploadError("empty", "The file is empty.");
  if (bytes.length > maxUploadBytes) {
    throw new UploadError("too_large", `Files can be up to ${Math.round(maxUploadBytes / 1024 / 1024)} MB.`);
  }
  const mimeType = sniffType(bytes);
  if (!mimeType) throw new UploadError("unsupported_type", "Upload a PDF, PNG or JPG file.");

  let pageCount = 1;
  if (mimeType === "application/pdf") {
    let pdf: { pages: number; largestSide: number };
    try {
      pdf = await inspectPdf(bytes, maxPages);
    } catch (error) {
      console.warn("[intake] could not open PDF:", error instanceof Error ? error.message : error);
      throw new UploadError("unreadable", "This PDF could not be opened. Is it password-protected or damaged?");
    }
    pageCount = pdf.pages;
    if (pageCount > maxPages) {
      throw new UploadError("too_many_pages", `Documents can have up to ${maxPages} pages; this one has ${pageCount}.`);
    }
    if (pdf.largestSide > MAX_PAGE_SIDE_POINTS) {
      throw new UploadError("too_large", "Pages can be up to 200 inches (5 m) on a side.");
    }
  } else {
    const size = imageSize(bytes);
    if (!size || size.width === 0 || size.height === 0) {
      throw new UploadError("unreadable", "This image could not be read.");
    }
    if (size.width * size.height > MAX_IMAGE_PIXELS) {
      throw new UploadError("too_large", `Images can be up to ${MAX_IMAGE_PIXELS / 1_000_000} megapixels.`);
    }
  }

  return {
    filename: cleanFilename(name),
    mimeType,
    extension: ACCEPTED_TYPES[mimeType],
    pageCount,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
