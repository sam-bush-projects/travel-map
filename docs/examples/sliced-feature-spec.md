---
status: draft # example only: copy it, don't implement it
phase: product
packages: [api]
---

# order-discounts: price orders with a bulk discount

An example of a product spec cut into slices. Copy its shape, not its content.

## Problem

Shoppers who order many of one item pay full price. The shop wants a bulk discount, applied the same way everywhere an order is priced.

## Scope

**In:**

- One discount rule: 10% off a line of 10 or more units.
- `POST /orders/price` returns the order total with the rule applied.
- A discount line on the order summary.

**Out:** (each item says where it goes instead)

- Coupon codes → a later spec.
- Tax → the `order-tax` spec.

## Behaviour

- The rule lives in one domain module, `applyBulkDiscount(line)`. Handlers call it and never repeat it.
- A line is `{ unitPriceCents, quantity }`. Prices are integer cents; a discount rounds down.
- `POST /orders/price` takes `{ lines }` and returns `{ totalCents, discountCents }`. A quantity below 1 gives a 400.

## Acceptance criteria

- **AC-1:** Given a line of 10 units at 1000 cents, when `applyBulkDiscount` runs, then the discount is 1000 cents. — `packages/harness/test/golden-slice.test.ts`
- **AC-2:** Given a line of 9 units, when it runs, then the discount is 0. — `packages/harness/test/golden-slice.test.ts`
- **AC-3:** Given two lines, when `POST /orders/price` runs, then `totalCents` and `discountCents` sum the lines. — `packages/harness/test/golden-slice.test.ts`
- **AC-4:** Given a line with quantity 0, when `POST /orders/price` runs, then the response is 400. — `packages/harness/test/golden-slice.test.ts`
- **AC-5:** Given a priced order, when the summary renders, then it shows a discount line only when `discountCents` is above 0. — `summary.test.tsx`

## Slices

| #   | ACs              | What ships                                                                                          | Est. core lines |
| --- | ---------------- | --------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3 | Walking skeleton: the discount rule in the domain module, the pricing handler that calls it, tests. | 120             |
| 2   | AC-4             | Input validation: the 400 for a bad quantity.                                                       | 40              |
| 3   | AC-5             | The discount line on the order summary.                                                             | 80              |

## Open questions

Each has a default answer that applies if nobody answers.

- Is the threshold configurable? → default: no, a constant in the domain module.

## Decisions

Product-owner decisions, dated.

- 2026-12-13: the rule is a domain invariant. Slice 1 builds it once; later slices call it.

## Dependencies

None.
