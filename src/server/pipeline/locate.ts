import type { FieldSource } from "@/lib/invoice";
import { type DocumentLayout, type Line, unionBBox } from "@/lib/layout";
import { parseDecimal, toCents } from "@/lib/money";

function squash(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function matchesValue(text: string, value: string | number): boolean {
  if (typeof value === "number") {
    // "1.459" is 1459 or 1.459 depending on the document; either reading may be the value.
    return [parseDecimal(text), parseDecimal(text, { ambiguous: "decimal" })].some(
      (amount) => amount !== null && toCents(amount) === toCents(value),
    );
  }
  const needle = squash(value);
  return needle.length > 0 && squash(text).includes(needle);
}

/** Narrows a line to the segment holding the value, falling back to the whole line. */
function boxWithin(line: Line, value: string | number): FieldSource {
  const segment = line.segments.find((s) => matchesValue(s.text, value));
  return { page: line.page, bbox: segment ? segment.bbox : line.bbox };
}

/**
 * Turns the line ids a model cited into a box on the page. If the model cited
 * nothing usable, searches the layout for the value itself, unless `searchPage` is off: a short
 * code such as "EUR" is also part of "Europa".
 */
export function locateValue(
  layout: DocumentLayout,
  lineIds: readonly number[],
  value: string | number,
  { searchPage = true }: { searchPage?: boolean } = {},
): FieldSource | null {
  const cited = lineIds.map((id) => layout.lines[id]).filter((l): l is Line => l !== undefined && l.id >= 0);
  const containing = cited.filter(
    (l) => matchesValue(l.text, value) || l.segments.some((s) => matchesValue(s.text, value)),
  );

  const lines = containing.length ? containing : cited;
  if (lines.length === 1) return boxWithin(lines[0]!, value);
  if (lines.length > 1) {
    const page = lines[0]!.page;
    const samePage = lines.filter((l) => l.page === page);
    return { page, bbox: unionBBox(samePage.map((l) => l.bbox)) };
  }

  if (!searchPage) return null;
  const found = layout.lines.find((l) => l.segments.some((s) => matchesValue(s.text, value)));
  return found ? boxWithin(found, value) : null;
}
