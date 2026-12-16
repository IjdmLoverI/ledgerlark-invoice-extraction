import { describe, expect, it } from "vitest";
import { parseNumberInput } from "@/components/review/form-state";

describe("review form number input", () => {
  it.each([
    ["12,50", 12.5],
    ["12.50", 12.5],
    ["0,5", 0.5],
    ["1.354,93", 1354.93],
    ["1,354.93", 1354.93],
    ["1 354,93", 1354.93],
    ["1'354.93", 1354.93],
    ["1234.5", 1234.5],
    ["-3,10", -3.1],
    ["0.125", 0.125],
    ["4200", 4200],
    ["1,234,567.89", 1234567.89],
  ])("reads %j as %d", (input, expected) => {
    expect(parseNumberInput(input)).toBe(expected);
  });

  it.each(["1,250", "1.250", "1.2.3", "12abc", "1,23,4", "1.234.56", ",", "--1"])(
    "flags %j instead of guessing",
    (input) => {
      expect(parseNumberInput(input)).toBeNaN();
    },
  );

  it("treats an empty field as no value", () => {
    expect(parseNumberInput("  ")).toBeNull();
  });
});
