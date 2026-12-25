// The golden slice's own test (role `test` in the AGENTS.md Golden slice section).
// It proves slice 1 of docs/examples/sliced-feature-spec.md: the bulk-discount rule
// in the domain module, and the pricing handler that calls it.
import { describe, expect, it } from "vitest";

/** The example's domain module. Loaded per test, so each test fails on its own. */
const loadDomain = async () =>
  (await import("../../../docs/examples/golden-slice/domain.js")) as Record<string, unknown> & {
    applyBulkDiscount: (line: { unitPriceCents: number; quantity: number }) => number;
  };

/** The example's handler for `POST /orders/price`. */
const loadHandler = async () =>
  (await import("../../../docs/examples/golden-slice/handler.js")) as Record<string, unknown> & {
    priceOrder: (request: { lines: Array<{ unitPriceCents: number; quantity: number }> }) => {
      status: number;
      body: { totalCents: number; discountCents: number };
    };
  };

describe("order-discounts", () => {
  it("AC-1: a line of 10 units at 1000 cents gets a discount of 1000 cents", async () => {
    const { applyBulkDiscount } = await loadDomain();
    expect(typeof applyBulkDiscount, "domain exports applyBulkDiscount()").toBe("function");
    expect(applyBulkDiscount({ unitPriceCents: 1000, quantity: 10 })).toBe(1000);
  });

  it("AC-1: a discount rounds down to whole cents", async () => {
    const { applyBulkDiscount } = await loadDomain();
    expect(applyBulkDiscount({ unitPriceCents: 333, quantity: 10 })).toBe(333);
    expect(applyBulkDiscount({ unitPriceCents: 199, quantity: 11 })).toBe(218);
  });

  it("AC-2: a line of 9 units gets no discount", async () => {
    const { applyBulkDiscount } = await loadDomain();
    expect(typeof applyBulkDiscount, "domain exports applyBulkDiscount()").toBe("function");
    expect(applyBulkDiscount({ unitPriceCents: 1000, quantity: 9 })).toBe(0);
  });

  it("AC-3: POST /orders/price sums totalCents and discountCents over the lines", async () => {
    const { priceOrder } = await loadHandler();
    expect(typeof priceOrder, "handler exports priceOrder()").toBe("function");
    const response = priceOrder({
      lines: [
        { unitPriceCents: 1000, quantity: 10 },
        { unitPriceCents: 500, quantity: 2 },
      ],
    });
    expect(response.status).toBe(200);
    // Gross 10000 + 1000; discount 1000 + 0; total is gross minus discount.
    expect(response.body).toEqual({ totalCents: 10000, discountCents: 1000 });
  });
});
