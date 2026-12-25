// Handler of the golden slice: `POST /orders/price`. It calls the domain rules and never repeats them.
import { applyBulkDiscount, lineGrossCents, type OrderLine } from "./domain.js";

export function priceOrder(request: { lines: OrderLine[] }): {
  status: 200;
  body: { totalCents: number; discountCents: number };
} {
  let grossCents = 0;
  let discountCents = 0;
  for (const line of request.lines) {
    grossCents += lineGrossCents(line);
    discountCents += applyBulkDiscount(line);
  }
  return { status: 200, body: { totalCents: grossCents - discountCents, discountCents } };
}
