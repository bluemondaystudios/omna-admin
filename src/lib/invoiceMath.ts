// Invoice arithmetic, mirroring the database so the live total in the editor
// matches what Postgres stores (amount_cents = round(quantity * unit_price_cents)).

/**
 * Parses a quantity as typed ("1", "1.5", "1,5", "2.25"). The database column is numeric(10,2),
 * so at most two decimals and less than 100 000 000. Returns null when invalid or not above zero.
 */
export function parseQuantity(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s) && !/^\.\d{1,2}$/.test(s)) return null;
  const q = Number(s);
  return q > 0 ? q : null;
}

/** round(quantity × unit price) to whole cents, halves away from zero like Postgres numeric round(). */
export function lineAmountCents(quantity: number, unitPriceCents: number): number {
  // Quantity has at most 2 decimals: work in hundredths to stay exact.
  const qHundredths = Math.round(quantity * 100);
  const product = qHundredths * unitPriceCents; // = amount × 100
  const whole = Math.floor(product / 100);
  const rest = product - whole * 100;
  return rest >= 50 ? whole + 1 : whole;
}

export function sumCents(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** Quantity for display: "1", "1.5", "2.25". */
export function formatQuantity(q: number): string {
  return String(Math.round(q * 100) / 100);
}

/**
 * Display-only preview of a number, mirroring issue_invoice(): prefix + seq padded to 4 digits.
 * The real number always comes from the database.
 */
export function formatInvoiceNumber(prefix: string, seq: number): string {
  return prefix + String(seq).padStart(4, '0');
}

/**
 * VAT on a subtotal, as the database works it out: round(subtotal × rate / 10000), rate in basis points
 * (1500 = 15%), halves rounded away from zero. VAT is rounded once, on the subtotal, not per line.
 */
export function vatCents(subtotalCents: number, rateBp: number): number {
  const product = subtotalCents * rateBp; // = VAT × 10000
  const whole = Math.floor(product / 10000);
  return product - whole * 10000 >= 5000 ? whole + 1 : whole;
}

export function invoiceTotalsFromLines(lineAmounts: number[], rateBp: number): { subtotal: number; vat: number; total: number } {
  const subtotal = sumCents(lineAmounts);
  const vat = vatCents(subtotal, rateBp);
  return { subtotal, vat, total: subtotal + vat };
}

/** "15%" or "14.5%" from basis points. */
export function formatRate(rateBp: number): string {
  return `${Math.round(rateBp) / 100}%`;
}
