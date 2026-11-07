import { isPlausibleVatId, isValidIban, normaliseIban, normaliseVatId } from "@/lib/identifiers";
import {
  type DocumentType,
  emptyField,
  type ExtractedField,
  type ExtractedLineItem,
  FIELD_KEYS,
  type FieldKey,
  type FieldSource,
} from "@/lib/invoice";
import type { DocumentLayout, Line, Segment } from "@/lib/layout";
import { sumMoney, toCents } from "@/lib/money";
import {
  type DateOrder,
  findCurrencyCode,
  findCurrencySymbol,
  parseDate,
  parseIdentifier,
  parseMoney,
  parseNumber,
} from "./parse";
import type { ExtractorOutput } from "./types";

type Candidate<T> = { value: T; confidence: number; source: FieldSource | null };

const LABELS = {
  invoiceNumber: [
    /^invoice\s*(?:no\.?|number|num\.?|nr\.?|#)/i,
    /^receipt\s*(?:no\.?|number|#)?/i,
    /^(?:document|bill|ref(?:erence)?)\s*(?:no\.?|number|#)/i,
    /^inv\s*#/i,
  ],
  issueDate: [
    /^invoice\s*date/i,
    /^date\s*of\s*issue/i,
    /^issue\s*date/i,
    /^issued(?:\s*on)?/i,
    /^tax\s*point/i,
    /^date\b/i,
  ],
  dueDate: [/^due\s*date/i, /^payment\s*due/i, /^due(?:\s*on)?\b/i, /^pay\s*by/i],
  currency: [/^currency/i],
};

const SUBTOTAL_RE = /^(?:sub[\s-]?total|net(?:\s*(?:amount|total))?|total\s*(?:excl\.?|before\s*tax|net))\b/i;
const TOTAL_RE =
  /^(?:grand\s*total|total(?:\s*(?:due|incl\.?.*|amount|payable))?|amount\s*(?:due|payable)|balance\s*due)\b/i;
const TAX_RE = /\b(?:vat|tax|iva|gst|mwst|ust)\b/i;
const NOT_TAX_RE = /\b(?:id|no\.?|number|reg\.?)\b/i;
const DOC_TYPE_RE = /^(?:tax\s+)?(?:invoice|receipt|bill|statement)\b/i;
const HEADER_DESC_RE = /^(?:description|item|items|service|services|product|details)$/i;
const HEADER_AMOUNT_RE = /^(?:amount|total|line\s*total|sum)$/i;
const HEADER_QTY_RE = /^(?:qty|quantity|hours|units?)$/i;
const HEADER_PRICE_RE = /^(?:unit\s*price|price|rate|unit\s*cost)$/i;
const RECEIPT_QTY_RE = /^(\d+(?:[.,]\d+)?)\s*[x×]\s*(.+)$/i;

function source(line: Line, bbox = line.bbox): FieldSource {
  return { page: line.page, bbox };
}

function stripLabel(text: string, label: RegExp): string | null {
  const match = text.match(label);
  if (!match) return null;
  return text.slice(match[0].length).replace(/^[\s:#.\-]+/, "");
}

function overlapsX(a: Segment, b: Segment): boolean {
  return a.bbox.x < b.bbox.x + b.bbox.w && b.bbox.x < a.bbox.x + a.bbox.w;
}

/**
 * Finds a value next to a label: in the same segment ("Invoice No: 42"), in the next
 * column ("Invoice No.   42") or directly underneath ("Issued" over "2026-10-01").
 */
function findLabeled<T>(
  lines: readonly Line[],
  labels: readonly RegExp[],
  parse: (text: string) => T | null,
): Candidate<T> | null {
  for (const label of labels) {
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li]!;
      for (let si = 0; si < line.segments.length; si++) {
        const segment = line.segments[si]!;
        const rest = stripLabel(segment.text, label);
        if (rest === null) continue;

        if (rest) {
          const value = parse(rest);
          if (value !== null)
            return { value, confidence: 0.96 * segment.confidence, source: source(line, segment.bbox) };
        }
        const next = line.segments[si + 1];
        if (next) {
          const value = parse(next.text);
          if (value !== null) return { value, confidence: 0.94 * next.confidence, source: source(line, next.bbox) };
        }
        for (const below of lines.slice(li + 1, li + 3)) {
          if (below.page !== line.page) break;
          const under = below.segments.find((s) => overlapsX(s, segment));
          if (!under) continue;
          const value = parse(under.text);
          if (value !== null) return { value, confidence: 0.88 * under.confidence, source: source(below, under.bbox) };
        }
      }
    }
  }
  return null;
}

function detectCurrency(lines: readonly Line[]): Candidate<string> | null {
  const labeled = findLabeled(lines, LABELS.currency, findCurrencyCode);
  if (labeled) return { ...labeled, confidence: Math.min(0.97, labeled.confidence) };

  const moneyLines = lines.filter((l) => l.segments.some((s) => parseMoney(s.text) !== null));
  const tally = new Map<string, { count: number; line: Line; viaCode: boolean }>();
  for (const line of moneyLines) {
    for (const segment of line.segments) {
      if (parseMoney(segment.text) === null) continue;
      const code = findCurrencyCode(segment.text);
      const symbol = code ? null : findCurrencySymbol(segment.text);
      const found = code ?? symbol;
      if (!found) continue;
      const entry = tally.get(found) ?? { count: 0, line, viaCode: Boolean(code) };
      entry.count++;
      tally.set(found, entry);
    }
  }
  const best = [...tally.entries()].sort((a, b) => b[1].count - a[1].count)[0];
  if (!best) return null;
  const [code, { line, viaCode }] = best;
  // "$" alone could be USD, CAD, AUD...: keep it below the review threshold.
  const confidence = viaCode ? 0.95 : code === "USD" ? 0.78 : 0.9;
  return { value: code, confidence: confidence * line.confidence, source: source(line) };
}

type TotalsLine = { kind: "subtotal" | "tax" | "total"; amount: number; line: Line; segment: Segment };

function classifyTotals(lines: readonly Line[]): TotalsLine[] {
  const found: TotalsLine[] = [];
  for (const line of lines) {
    const label = line.segments.find((seg) => /\p{L}/u.test(seg.text))?.text ?? "";
    const last = line.segments[line.segments.length - 1];
    if (!last || line.segments.length < 2) continue;
    const amount = parseMoney(last.text);
    if (amount === null) continue;

    let kind: TotalsLine["kind"] | null = null;
    if (SUBTOTAL_RE.test(label)) kind = "subtotal";
    else if (TOTAL_RE.test(label)) kind = "total";
    else if (TAX_RE.test(label) && !NOT_TAX_RE.test(label)) kind = "tax";
    if (kind) found.push({ kind, amount, line, segment: last });
  }
  return found;
}

function pickTotals(lines: readonly Line[]) {
  const all = classifyTotals(lines);
  const subtotal = all.find((t) => t.kind === "subtotal") ?? null;
  const taxes = all.filter((t) => t.kind === "tax");
  const totals = all.filter((t) => t.kind === "total");

  const taxSum = taxes.length ? sumMoney(taxes.map((t) => t.amount)) : null;
  let total = totals[totals.length - 1] ?? null;
  if (subtotal && totals.length > 1) {
    const expected = toCents(subtotal.amount + (taxSum ?? 0));
    total = totals.find((t) => toCents(t.amount) === expected) ?? total;
  }
  return { subtotal, taxes, taxSum, total };
}

type ColumnMap = { qty?: number; price?: number; amount: number };

function headerColumns(line: Line): ColumnMap | null {
  const right = (s: Segment) => s.bbox.x + s.bbox.w;
  const desc = line.segments.find((s) => HEADER_DESC_RE.test(s.text));
  const amount = line.segments.find((s) => HEADER_AMOUNT_RE.test(s.text));
  if (!desc || !amount || line.segments.length < 2) return null;
  const qty = line.segments.find((s) => HEADER_QTY_RE.test(s.text));
  const price = line.segments.find((s) => HEADER_PRICE_RE.test(s.text));
  return { amount: right(amount), qty: qty && right(qty), price: price && right(price) };
}

function isStopLine(line: Line): boolean {
  const first = line.segments[0]?.text ?? "";
  return (
    SUBTOTAL_RE.test(first) ||
    TOTAL_RE.test(first) ||
    (TAX_RE.test(first) && line.segments.length > 1 && parseMoney(line.segments.at(-1)!.text) !== null)
  );
}

type ParsedItem = ExtractedLineItem & { ocr: number };

function parseItemRow(line: Line, columns: ColumnMap | null): ParsedItem | null {
  const segments = line.segments;
  const last = segments[segments.length - 1];
  if (!last || segments.length < 2) return null;
  const amount = parseMoney(last.text);
  if (amount === null) return null;

  const numeric: { value: number; segment: Segment }[] = [];
  let receiptQty: { qty: number; unit: number; qtyText: string; unitText: string } | null = null;
  let descEnd = segments.length - 1;
  for (let i = segments.length - 2; i >= 0; i--) {
    const s = segments[i]!;
    const n = parseNumber(s.text);
    if (n !== null) {
      numeric.unshift({ value: n, segment: s });
      descEnd = i;
      continue;
    }
    const rq = s.text.match(RECEIPT_QTY_RE);
    if (rq) {
      const qty = parseNumber(rq[1]!);
      const unit = parseNumber(rq[2]!);
      if (qty !== null && unit !== null) {
        receiptQty = { qty, unit, qtyText: rq[1]!, unitText: rq[2]! };
        descEnd = i;
        continue;
      }
    }
    break;
  }

  const description = segments
    .slice(0, descEnd)
    .map((s) => s.text)
    .join(" ")
    .replace(/^[^\p{L}\p{N}(]+/u, "")
    .trim();
  if (!/\p{L}/u.test(description)) return null;

  let quantity: number | null = null;
  let unitPrice: number | null = null;
  // The printed tokens, for re-reading an ambiguous "1.459" below.
  let qtyText: string | null = null;
  let unitText: string | null = null;
  if (receiptQty) {
    ({ qty: quantity, unit: unitPrice, qtyText, unitText } = receiptQty);
  } else if (numeric.length > 0 && columns) {
    const right = (s: Segment) => s.bbox.x + s.bbox.w;
    for (const { value, segment } of numeric) {
      const r = right(segment);
      const dQty = columns.qty !== undefined ? Math.abs(r - columns.qty) : Infinity;
      const dPrice = columns.price !== undefined ? Math.abs(r - columns.price) : Infinity;
      if (dQty < dPrice) [quantity, qtyText] = [value, segment.text];
      else [unitPrice, unitText] = [value, segment.text];
    }
  } else if (numeric.length === 2) {
    [quantity, unitPrice] = [numeric[0]!.value, numeric[1]!.value];
    [qtyText, unitText] = [numeric[0]!.segment.text, numeric[1]!.segment.text];
  } else if (numeric.length === 1) {
    [quantity, qtyText] = [numeric[0]!.value, numeric[0]!.segment.text];
  }
  if (quantity === null && unitPrice === null) {
    quantity = 1;
    unitPrice = amount;
  } else if (quantity !== null && unitPrice === null && quantity !== 0) {
    unitPrice = Math.round((amount / quantity) * 100) / 100;
  } else if (quantity === null && unitPrice !== null && unitPrice !== 0) {
    quantity = Math.round((amount / unitPrice) * 100) / 100;
  }

  const matches = (q: number, u: number) => Math.abs(toCents(q * u) - toCents(amount)) <= 1;
  let consistent = quantity !== null && unitPrice !== null && matches(quantity, unitPrice);
  // "1.459" reads as one thousand four hundred and fifty-nine unless the line's arithmetic says
  // it is a three-decimal price or quantity (fuel per litre, per-word rates).
  if (!consistent && quantity !== null && unitText) {
    const reread = parseNumber(unitText, { ambiguous: "decimal" });
    if (reread !== null && reread !== unitPrice && matches(quantity, reread)) {
      unitPrice = reread;
      consistent = true;
    }
  }
  if (!consistent && unitPrice !== null && qtyText) {
    const reread = parseNumber(qtyText, { ambiguous: "decimal" });
    if (reread !== null && reread !== quantity && matches(reread, unitPrice)) {
      quantity = reread;
      consistent = true;
    }
  }
  // OCR drops small decimal points ("5.5" read as "55"); the line's own arithmetic tells which.
  if (!consistent && quantity !== null && unitPrice) {
    const implied = Math.round((amount / unitPrice) * 1000) / 1000;
    if (String(implied).replace(".", "") === String(quantity)) {
      quantity = implied;
      consistent = true;
    }
  }
  return {
    description,
    quantity,
    unitPrice,
    amount,
    confidence: (consistent ? 0.92 : 0.72) * line.confidence,
    source: source(line),
    ocr: line.confidence,
  };
}

function extractLineItems(lines: readonly Line[]): ParsedItem[] {
  const items: ParsedItem[] = [];
  const headerIndex = lines.findIndex((l) => headerColumns(l) !== null);
  let columns = headerIndex >= 0 ? headerColumns(lines[headerIndex]!) : null;
  const start = headerIndex >= 0 ? headerIndex + 1 : 0;

  for (let i = start; i < lines.length; i++) {
    const line = lines[i]!;
    const repeatedHeader = headerColumns(line);
    if (repeatedHeader) {
      columns = repeatedHeader;
      continue;
    }
    if (isStopLine(line)) break;
    const item = parseItemRow(line, columns);
    if (item) items.push(item);
  }
  return items;
}

function extractVendor(layout: DocumentLayout): Candidate<string> | null {
  const firstPage = layout.lines.filter((l) => l.page === 0 && l.bbox.y < 0.16);
  const candidates: { segment: Segment; line: Line; score: number }[] = [];
  for (const line of firstPage) {
    for (const segment of line.segments) {
      const text = segment.text.trim();
      if (text.length < 3 || DOC_TYPE_RE.test(text) || !/\p{L}{2}/u.test(text)) continue;
      if (/^(?:bill(?:ed)?\s*to|ship\s*to|from)\b/i.test(text)) continue;
      const digits = (text.match(/\d/g) ?? []).length;
      if (digits > text.length / 3 || /@|www\.|https?:/i.test(text)) continue;
      const legal =
        /\b(?:ltd|limited|gmbh|inc|llc|co\.|oy|ag|sa|bv|plc|studio|services|supply|bakery|hardware)\b/i.test(text);
      candidates.push({ segment, line, score: segment.bbox.h * (legal ? 1.25 : 1) - segment.bbox.y * 0.02 });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (!best) return null;
  return {
    value: best.segment.text.trim(),
    confidence: 0.86 * best.segment.confidence,
    source: source(best.line, best.segment.bbox),
  };
}

function extractVatId(lines: readonly Line[]): Candidate<string> | null {
  const labeled =
    /\b(?:vat(?:\s*(?:id|no\.?|reg(?:istration)?\.?\s*no\.?|number))?|ust-?idnr\.?|tva|nif)\b[\s:#.]*([A-Z]{2}[\s]?[0-9A-Z][0-9A-Z ]{6,14})/i;
  for (const line of lines) {
    for (const segment of line.segments) {
      const match = segment.text.match(labeled);
      if (!match) continue;
      const vat = normaliseVatId(match[1]!.trim());
      if (!/^[A-Z]{2}/.test(vat)) continue;
      const plausible = isPlausibleVatId(vat);
      return {
        value: vat,
        confidence: (plausible ? 0.95 : 0.6) * segment.confidence,
        source: source(line, segment.bbox),
      };
    }
  }
  return null;
}

function repairIban(raw: string): string {
  const iban = normaliseIban(raw);
  if (isValidIban(iban)) return iban;
  // OCR confuses O/0 and I/1 in the check digits, which must be numeric.
  const fixed = iban.slice(0, 2) + iban.slice(2, 4).replace(/O/g, "0").replace(/[IL]/g, "1") + iban.slice(4);
  return fixed;
}

function extractIban(lines: readonly Line[]): Candidate<string> | null {
  const re = /\b([A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?)\b/;
  for (const line of lines) {
    for (const segment of line.segments) {
      const match = segment.text.toUpperCase().match(re);
      if (!match) continue;
      const iban = repairIban(match[1]!);
      if (iban.length < 15) continue;
      const valid = isValidIban(iban);
      if (!valid && !/iban/i.test(segment.text)) continue;
      return { value: iban, confidence: (valid ? 0.97 : 0.5) * segment.confidence, source: source(line, segment.bbox) };
    }
  }
  return null;
}

function detectDocumentType(text: string): DocumentType {
  if (/\binvoice\b/i.test(text)) return "invoice";
  if (/\breceipt\b/i.test(text)) return "receipt";
  return "other";
}

function toField<T extends string | number>(candidate: Candidate<T> | null): ExtractedField {
  if (!candidate) return emptyField();
  return { value: candidate.value, confidence: round(candidate.confidence), source: candidate.source };
}

function round(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
}

/** Rule-based extractor for the bundled samples and similar layouts. Deterministic and offline. */
export function extractWithRules(layout: DocumentLayout): ExtractorOutput {
  const lines = layout.lines;
  const text = lines.map((l) => l.text).join("\n");
  const documentType = detectDocumentType(text);

  const currency = detectCurrency(lines);
  const order: DateOrder = currency?.value === "USD" ? "mdy" : "dmy";
  const parseDateWith = (t: string) => parseDate(t, order);

  let issueDate = findLabeled(lines, LABELS.issueDate, parseDateWith);
  if (!issueDate) {
    const line = lines.find((l) => parseDateWith(l.text) !== null);
    if (line) {
      const segment = line.segments.find((s) => parseDateWith(s.text) !== null) ?? line.segments[0]!;
      issueDate = {
        value: parseDateWith(segment.text)!,
        confidence: 0.74 * segment.confidence,
        source: source(line, segment.bbox),
      };
    }
  }
  const dueDate = findLabeled(lines, LABELS.dueDate, parseDateWith);
  const invoiceNumber = findLabeled(lines, LABELS.invoiceNumber, parseIdentifier);

  const { subtotal, taxes, taxSum, total } = pickTotals(lines);
  const lineItems = extractLineItems(lines);

  const fields: Record<FieldKey, ExtractedField> = Object.fromEntries(
    FIELD_KEYS.map((k) => [k, emptyField()]),
  ) as Record<FieldKey, ExtractedField>;
  fields.vendorName = toField(extractVendor(layout));
  fields.invoiceNumber = toField(invoiceNumber);
  fields.issueDate = toField(issueDate);
  fields.dueDate = toField(dueDate);
  fields.currency = toField(currency);
  fields.vatId = toField(extractVatId(lines));
  fields.iban = toField(extractIban(lines));

  const totalsConfidence = (t: TotalsLine | null, base: number) => (t ? base * t.segment.confidence : 0);
  fields.subtotal = subtotal
    ? {
        value: subtotal.amount,
        confidence: round(totalsConfidence(subtotal, 0.9)),
        source: source(subtotal.line, subtotal.segment.bbox),
      }
    : emptyField();
  fields.tax =
    taxSum !== null
      ? {
          value: taxSum,
          confidence: round(totalsConfidence(taxes[0]!, 0.88)),
          source: source(taxes[0]!.line, taxes[0]!.segment.bbox),
        }
      : emptyField();
  fields.total = total
    ? {
        value: total.amount,
        confidence: round(totalsConfidence(total, 0.9)),
        source: source(total.line, total.segment.bbox),
      }
    : emptyField();

  // Derive what the document implies but does not print.
  const itemsSum = lineItems.length ? sumMoney(lineItems.map((i) => i.amount ?? 0)) : null;
  if (fields.subtotal.value === null && itemsSum !== null) {
    fields.subtotal = { value: itemsSum, confidence: 0.6, source: null };
  }
  if (
    fields.tax.value === null &&
    typeof fields.subtotal.value === "number" &&
    typeof fields.total.value === "number"
  ) {
    const derived = sumMoney([fields.total.value, -fields.subtotal.value]);
    if (derived >= 0) fields.tax = { value: derived, confidence: 0.6, source: null };
  }

  // Arithmetic that checks out is strong evidence the numbers were read correctly.
  const sub = fields.subtotal.value;
  const tax = fields.tax.value;
  const tot = fields.total.value;
  const totalsAgree =
    typeof sub === "number" &&
    typeof tot === "number" &&
    toCents(sub + (typeof tax === "number" ? tax : 0)) === toCents(tot);
  if (totalsAgree) {
    const read: [FieldKey, TotalsLine | null | undefined][] = [
      ["subtotal", subtotal],
      ["tax", taxes[0]],
      ["total", total],
    ];
    for (const [key, line] of read) {
      if (line) fields[key].confidence = round(Math.max(fields[key].confidence, 0.97 * line.segment.confidence));
    }
  }
  const itemsAgree = itemsSum !== null && typeof sub === "number" && toCents(itemsSum) === toCents(sub);
  const items = lineItems.map(({ ocr, ...item }) => ({
    ...item,
    confidence: round(itemsAgree ? Math.max(item.confidence, 0.95 * ocr) : item.confidence),
  }));

  return { documentType, fields, lineItems: items, model: null };
}
