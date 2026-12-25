// Domain module of the golden slice (slice 1 of docs/examples/sliced-feature-spec.md).
// The pricing rules live here and only here. Handlers import it.

export type OrderLine = { unitPriceCents: number; quantity: number };

/** Units in one line from which the bulk discount applies. */
export const BULK_THRESHOLD = 10;

/** Gross price of one line in cents, before any discount. */
export function lineGrossCents(line: OrderLine): number {
  return line.unitPriceCents * line.quantity;
}

/** Discount in cents for one line: 10% of the line's gross at BULK_THRESHOLD units or more, rounded down. */
export function applyBulkDiscount(line: OrderLine): number {
  if (line.quantity < BULK_THRESHOLD) return 0;
  return Math.floor(lineGrossCents(line) / 10);
}
