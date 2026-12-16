export function toCents(value: number): number {
  return Math.round(value * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

export function roundMoney(value: number): number {
  return fromCents(toCents(value));
}

export function sumMoney(values: readonly number[]): number {
  return fromCents(values.reduce((acc, v) => acc + toCents(v), 0));
}

/** How to read one separator followed by exactly three digits, as in "4,200" or "1.459". */
export type AmbiguousReading = "thousands" | "decimal" | "reject";

/**
 * Reads a number as invoices print it: "1,234.56", "1.234,56", "1 234,56", "0.125",
 * "€ 12.00", "(45.00)", "-3.10". The last separator is the decimal mark when one, two or
 * four-plus digits follow it, when the other mark appears before it ("1,234.567"), or when
 * the whole part cannot be a thousands group ("0.125", "1459.125"). Only a lone separator
 * with three digits after a short whole part is ambiguous; `ambiguous` decides it, and
 * "reject" returns NaN. Returns null when there are no digits.
 */
export function parseDecimal(
  input: string,
  { ambiguous = "thousands" }: { ambiguous?: AmbiguousReading } = {},
): number | null {
  const negative = /^\s*\(.*\)\s*$/.test(input) || /^[-−]/.test(input.replace(/[^\d.,\-−]/g, ""));
  const compact = input.replace(/[^\d.,]/g, "");
  if (!/\d/.test(compact)) return null;

  const marks = compact.replace(/\d/g, "");
  const last = Math.max(compact.lastIndexOf("."), compact.lastIndexOf(","));
  let decimal = false;
  if (last !== -1) {
    const fraction = compact.slice(last + 1);
    const whole = compact.slice(0, last).replace(/[.,]/g, "");
    const other = compact[last] === "." ? "," : ".";
    if (fraction.length === 0) decimal = false;
    else if (fraction.length !== 3) decimal = true;
    else if (marks.length > 1) decimal = marks.slice(0, -1).includes(other);
    else if (/^0*$/.test(whole) || whole.length > 3) decimal = true;
    else if (ambiguous === "reject") return Number.NaN;
    else decimal = ambiguous === "decimal";
  }

  const normalised = decimal
    ? `${compact.slice(0, last).replace(/[.,]/g, "")}.${compact.slice(last + 1)}`
    : compact.replace(/[.,]/g, "");
  const value = Number(normalised);
  if (!Number.isFinite(value)) return null;
  return negative ? -value : value;
}

/** A money amount: `parseDecimal` rounded to cents. */
export function parseAmount(input: string): number | null {
  const value = parseDecimal(input);
  return value === null ? null : roundMoney(value);
}

const SYMBOLS: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₴": "UAH", zł: "PLN" };

export function currencyFromSymbol(symbol: string): string | null {
  return SYMBOLS[symbol] ?? null;
}

export function formatMoney(value: number | null | undefined, currency: string | null | undefined): string {
  if (value == null) return "—";
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD",
      currencyDisplay: currency ? "symbol" : "code",
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

/** ISO 4217 codes accepted by the validator (the common ones; extend as needed). */
export const CURRENCY_CODES = new Set([
  "AED",
  "AUD",
  "BGN",
  "BRL",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "EUR",
  "GBP",
  "HKD",
  "HUF",
  "ILS",
  "INR",
  "ISK",
  "JPY",
  "KRW",
  "MXN",
  "NOK",
  "NZD",
  "PLN",
  "RON",
  "SAR",
  "SEK",
  "SGD",
  "THB",
  "TRY",
  "UAH",
  "USD",
  "ZAR",
]);
