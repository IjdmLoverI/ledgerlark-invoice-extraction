type LineAmounts = { quantity: number | null; unitPrice: number | null; amount: number | null };

/**
 * Fills in what a line leaves unprinted. A line with only an amount is one unit at that price; with two of the
 * three numbers printed, the third follows. Printed numbers are never changed.
 */
export function completeLine({ quantity, unitPrice, amount }: LineAmounts): LineAmounts {
  if (amount !== null) {
    if (quantity === null && unitPrice === null) return { quantity: 1, unitPrice: amount, amount };
    if (unitPrice === null && quantity) return { quantity, unitPrice: round2(amount / quantity), amount };
    if (quantity === null && unitPrice) return { quantity: round2(amount / unitPrice), unitPrice, amount };
  }
  return { quantity, unitPrice, amount };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
