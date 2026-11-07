import { describe, expect, it } from "vitest";
import { formatIban, isPlausibleVatId, isValidIban } from "@/lib/identifiers";
import { parseAmount, parseDecimal, sumMoney, toCents } from "@/lib/money";
import { makeIban } from "../../scripts/samples/specs";

describe("parseAmount", () => {
  it.each([
    ["1,234.56", 1234.56],
    ["1.234,56", 1234.56],
    ["1 234,56", 1234.56],
    ["€ 12.00", 12],
    ["12,50 €", 12.5],
    ["EUR 1.138,60", 1138.6],
    ["$0.12", 0.12],
    ["4,200", 4200],
    ["(45.00)", -45],
    ["-3.10", -3.1],
    ["1'234.50", 1234.5],
  ])("%s → %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("returns null without digits", () => {
    expect(parseAmount("n/a")).toBeNull();
  });
});

describe("parseDecimal", () => {
  it.each([
    ["0.125", 0.125],
    ["-0.125", -0.125],
    ["0,125", 0.125],
    ["1,234.567", 1234.567],
    ["1.234,567", 1234.567],
    ["1459.125", 1459.125],
    ["12.3456", 12.3456],
    ["1,234,567", 1234567],
    ["4,200", 4200],
    ["1.459", 1459],
  ])("%s → %d", (input, expected) => {
    expect(parseDecimal(input)).toBe(expected);
  });

  it("lets the caller decide a lone separator followed by three digits", () => {
    expect(parseDecimal("1.459", { ambiguous: "decimal" })).toBe(1.459);
    expect(parseDecimal("4,200", { ambiguous: "reject" })).toBeNaN();
    expect(parseDecimal("0.125", { ambiguous: "reject" })).toBe(0.125);
  });
});

describe("money arithmetic", () => {
  it("sums in cents to avoid float drift", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(toCents(19.999)).toBe(2000);
  });
});

describe("IBAN", () => {
  it("accepts valid IBANs with or without spaces", () => {
    expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isValidIban("GB82WEST12345698765432")).toBe(true);
  });

  it("rejects a single changed digit", () => {
    expect(isValidIban("DE89370400440532013001")).toBe(false);
  });

  it("formats in groups of four", () => {
    expect(formatIban("de89370400440532013000")).toBe("DE89 3704 0044 0532 0130 00");
  });

  it("the sample generator computes valid check digits", () => {
    expect(isValidIban(makeIban("FI", "12345600000785"))).toBe(true);
    expect(makeIban("FI", "12345600000785")).toBe("FI2112345600000785");
  });
});

describe("VAT IDs", () => {
  it.each(["DE318274650", "GB284611930", "IE6388047V", "IE3318405TH", "FI28831590", "NL123456789B01", "ATU12345678"])(
    "%s is plausible",
    (vat) => {
      expect(isPlausibleVatId(vat)).toBe(true);
    },
  );

  it.each(["DE31827465", "FR1234", "XX"])("%s is not", (vat) => {
    expect(isPlausibleVatId(vat)).toBe(false);
  });
});
