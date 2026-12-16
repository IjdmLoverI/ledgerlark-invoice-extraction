import { describe, expect, it } from "vitest";
import { parseDate, parseIdentifier, parseMoney, parseNumber } from "@/server/pipeline/extract/parse";

describe("parseDate", () => {
  it.each([
    ["2026-10-14", "2026-10-14"],
    ["14.10.2026", "2026-10-14"],
    ["Oct 14, 2026", "2026-10-14"],
    ["October 14 2026", "2026-10-14"],
    ["14 October 2026", "2026-10-14"],
    ["29th September, 2026", "2026-09-29"],
    ["Invoice date: 02.10.2026", "2026-10-02"],
  ])("%s → %s", (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });

  it("resolves slash dates by the document's order, unless a part is over 12", () => {
    expect(parseDate("06/10/2026", "dmy")).toBe("2026-10-06");
    expect(parseDate("06/10/2026", "mdy")).toBe("2026-06-10");
    expect(parseDate("10/18/2026", "dmy")).toBe("2026-10-18");
    expect(parseDate("24/10/2026", "mdy")).toBe("2026-10-24");
  });

  it("rejects impossible dates", () => {
    expect(parseDate("31.02.2026")).toBeNull();
    expect(parseDate("On receipt")).toBeNull();
  });
});

describe("parseMoney", () => {
  it("only accepts values printed as money", () => {
    expect(parseMoney("$1,234.00")).toBe(1234);
    expect(parseMoney("1.354,93 €")).toBe(1354.93);
    expect(parseMoney("EUR 96,40")).toBe(96.4);
    expect(parseMoney("DE318274650")).toBeNull();
    expect(parseMoney("4,200")).toBeNull();
    expect(parseMoney("Total")).toBeNull();
  });
});

describe("parseNumber", () => {
  it("parses quantities and refuses words", () => {
    expect(parseNumber("4,200")).toBe(4200);
    expect(parseNumber("5.5")).toBe(5.5);
    expect(parseNumber("2in")).toBeNull();
  });

  it("keeps unit prices with three decimals instead of reading them as thousands", () => {
    expect(parseNumber("0.125")).toBe(0.125);
    expect(parseNumber("€ 0,125")).toBe(0.125);
    expect(parseNumber("1.459", { ambiguous: "decimal" })).toBe(1.459);
  });
});

describe("parseIdentifier", () => {
  it("takes the first token that looks like a document number", () => {
    expect(parseIdentifier(": AF-2026-0142")).toBe("AF-2026-0142");
    expect(parseIdentifier("R-0091822 extra")).toBe("R-0091822");
    expect(parseIdentifier("date")).toBeNull();
    expect(parseIdentifier("ABC")).toBeNull();
  });
});
