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

/**
 * Parses amounts as they appear on invoices: "1,234.56", "1.234,56", "1 234,56",
 * "€ 12.00", "12.00 EUR", "(45.00)", "-3.10". Returns null when no amount is present.
 */
export function parseAmount(input: string): number | null {
  const negative = /^\s*\(.*\)\s*$/.test(input) || /^[-−]/.test(input.replace(/[^\d.,\-−]/g, ""));
  const compact = input.replace(/[^\d.,]/g, "");
  if (!/\d/.test(compact)) return null;

  const lastDot = compact.lastIndexOf(".");
  const lastComma = compact.lastIndexOf(",");
  const decimalIndex = Math.max(lastDot, lastComma);

  let normalised: string;
  if (decimalIndex === -1) {
    normalised = compact;
  } else {
    const fraction = compact.slice(decimalIndex + 1);
    // One or two digits after the last separator make it a decimal mark; three mean thousands.
    const isDecimal = fraction.length > 0 && fraction.length <= 2;
    if (isDecimal) {
      normalised = compact.slice(0, decimalIndex).replace(/[.,]/g, "") + "." + fraction;
    } else {
      normalised = compact.replace(/[.,]/g, "");
    }
  }

  const value = Number(normalised);
  if (!Number.isFinite(value)) return null;
  return roundMoney(negative ? -value : value);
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
