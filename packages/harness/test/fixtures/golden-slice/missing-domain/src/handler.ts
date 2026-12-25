// Fixture for checkGoldenSlice(): a path that must exist. Not a real feature.
import { discountCents } from "./domain.js";

export function price(quantity: number): number {
  return discountCents(quantity);
}
