import type { BBox } from "./invoice";

/** One word or text run with its box. Confidence is 1 for a PDF text layer, OCR confidence otherwise. */
export type Token = {
  text: string;
  bbox: BBox;
  confidence: number;
};

/** Tokens separated by a column-sized gap, e.g. "Qty" and "Amount" in a table header. */
export type Segment = {
  text: string;
  bbox: BBox;
  confidence: number;
};

export type Line = {
  id: number;
  page: number;
  text: string;
  bbox: BBox;
  confidence: number;
  tokens: Token[];
  segments: Segment[];
};

export type PageInfo = {
  index: number;
  width: number;
  height: number;
  /** Storage key of the rendered page the boxes refer to. */
  preview?: { key: string; contentType: "image/png" | "image/jpeg" };
};

export type TextSource = "pdf-text" | "ocr";

export type DocumentLayout = {
  source: TextSource;
  pages: PageInfo[];
  lines: Line[];
};

export function unionBBox(boxes: readonly BBox[]): BBox {
  if (boxes.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

type RawToken = Token & { page: number };

/**
 * Groups positioned tokens into reading-order lines and splits each line into
 * column segments. Shared by the PDF text layer and OCR so extractors see one shape.
 */
export function buildLines(tokens: readonly RawToken[], pages: readonly PageInfo[]): Line[] {
  const byPage = new Map<number, RawToken[]>();
  for (const token of tokens) {
    if (!token.text.trim()) continue;
    const list = byPage.get(token.page) ?? [];
    list.push(token);
    byPage.set(token.page, list);
  }

  const lines: Line[] = [];
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    const pageTokens = byPage.get(page)!.sort((a, b) => centerY(a) - centerY(b) || a.bbox.x - b.bbox.x);
    const rows: RawToken[][] = [];
    for (const token of pageTokens) {
      const row = rows.find((r) => sameRow(r, token));
      if (row) row.push(token);
      else rows.push([token]);
    }
    rows.sort((a, b) => avgCenterY(a) - avgCenterY(b));
    const info = pages.find((p) => p.index === page);
    // Boxes are fractions of width and height; convert heights to width units for gap tests.
    const aspect = info ? info.height / info.width : 1.414;

    for (const row of rows) {
      lines.push(makeLine(lines.length, page, row, aspect));
    }
  }
  return lines;
}

/** Builds one line from tokens already known to share a baseline (e.g. an OCR line). */
export function makeLine(id: number, page: number, tokens: readonly Token[], aspect: number): Line {
  const row = [...tokens].sort((a, b) => a.bbox.x - b.bbox.x);
  const segments = splitSegments(row, aspect);
  return {
    id,
    page,
    text: segments.map((s) => s.text).join("  "),
    bbox: unionBBox(row.map((t) => t.bbox)),
    // Mean, not min: one smudged word should not make the whole line look unreadable.
    confidence: row.length ? row.reduce((acc, t) => acc + t.confidence, 0) / row.length : 0,
    tokens: row.map(({ text, bbox, confidence }) => ({ text, bbox, confidence })),
    segments,
  };
}

function centerY(t: { bbox: BBox }): number {
  return t.bbox.y + t.bbox.h / 2;
}

function avgCenterY(row: readonly RawToken[]): number {
  return row.reduce((acc, t) => acc + centerY(t), 0) / row.length;
}

function sameRow(row: readonly RawToken[], token: RawToken): boolean {
  const rowCenter = avgCenterY(row);
  const rowHeight = row.reduce((acc, t) => acc + t.bbox.h, 0) / row.length;
  return Math.abs(rowCenter - centerY(token)) < Math.min(rowHeight, token.bbox.h) * 0.5;
}

function splitSegments(row: readonly Token[], aspect: number): Segment[] {
  const segments: Segment[] = [];
  let current: Token[] = [];
  const flush = () => {
    if (current.length === 0) return;
    segments.push({
      text: current
        .map((t) => t.text.trim())
        .join(" ")
        .replace(/\s+/g, " "),
      bbox: unionBBox(current.map((t) => t.bbox)),
      confidence: Math.min(...current.map((t) => t.confidence)),
    });
    current = [];
  };

  for (const token of row) {
    const prev = current[current.length - 1];
    if (prev) {
      const gap = token.bbox.x - (prev.bbox.x + prev.bbox.w);
      // A gap wider than ~2 characters of this font size starts a new column.
      const charWidth = Math.max(prev.bbox.h, token.bbox.h) * aspect * 0.5;
      if (gap > charWidth * 2.2) flush();
    }
    current.push(token);
  }
  flush();
  return segments;
}

export function layoutText(layout: DocumentLayout): string {
  return layout.lines.map((l) => l.text).join("\n");
}
