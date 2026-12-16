import { type AmbiguousReading, CURRENCY_CODES, currencyFromSymbol, parseAmount, parseDecimal } from "@/lib/money";

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};
const MONTH_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";

function iso(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return date.toISOString().slice(0, 10);
}

export type DateOrder = "dmy" | "mdy";

/**
 * Finds the first date in free text and returns it as YYYY-MM-DD. Slash dates such as
 * 06/10/2026 are ambiguous; `order` (from the document's currency/locale) breaks the tie.
 */
export function parseDate(text: string, order: DateOrder = "dmy"): string | null {
  const t = text.toLowerCase();

  const isoMatch = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) return iso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));

  const numeric = t.match(/\b(\d{1,2})([./-])(\d{1,2})\2(\d{4})\b/);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[3]);
    const y = Number(numeric[4]);
    if (numeric[2] === ".") return iso(y, b, a);
    if (a > 12) return iso(y, b, a);
    if (b > 12) return iso(y, a, b);
    return order === "mdy" ? iso(y, a, b) : iso(y, b, a);
  }

  const us = t.match(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`));
  if (us) return iso(Number(us[3]), MONTHS[us[1]!]!, Number(us[2]));

  const uk = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_RE},?\\s+(\\d{4})\\b`));
  if (uk) return iso(Number(uk[3]), MONTHS[uk[2]!]!, Number(uk[1]));

  return null;
}

/** An amount printed as money: two decimals, optional symbol or ISO code. */
const MONEY_RE = /^(?:[A-Z]{3}\s?|[$€£¥]\s?)?[-−(]?\d{1,3}(?:[,.' ]?\d{3})*[.,]\d{2}\)?(?:\s?[A-Z]{3}|\s?[$€£¥])?$/;

export function parseMoney(text: string): number | null {
  const trimmed = text.trim();
  if (!MONEY_RE.test(trimmed)) return null;
  return parseAmount(trimmed);
}

/** A plain number (quantity, unit price) without any letters, kept at full precision. */
export function parseNumber(text: string, options: { ambiguous?: AmbiguousReading } = {}): number | null {
  const trimmed = text.trim().replace(/^(?:[A-Z]{3}|[$€£¥])\s?/, "");
  if (!/^[-−(]?\d[\d.,' ]*\)?$/.test(trimmed)) return null;
  return parseDecimal(trimmed, options);
}

export function findCurrencyCode(text: string): string | null {
  for (const match of text.matchAll(/\b([A-Z]{3})\b/g)) {
    if (CURRENCY_CODES.has(match[1]!)) return match[1]!;
  }
  return null;
}

export function findCurrencySymbol(text: string): string | null {
  const match = text.match(/[$€£¥₴]/);
  return match ? currencyFromSymbol(match[0]) : null;
}

/** An identifier such as INV-2026-0042 or 48213: letters, digits and separators, with a digit. */
export function parseIdentifier(text: string): string | null {
  const token =
    text
      .trim()
      .replace(/^[:#.\s-]+/, "")
      .split(/\s+/)[0] ?? "";
  const cleaned = token.replace(/[.,;:]+$/, "");
  if (!/^[A-Z0-9][A-Z0-9\-/.]{2,}$/i.test(cleaned) || !/\d/.test(cleaned)) return null;
  return cleaned;
}
