import type { Cents } from "../types";
import { taxStateFor, type FulfillmentMethod } from "./fulfillment";
import { cloverRate, type SalesTaxRule } from "./tax";

export interface OrderTotals {
  subtotalCents: Cents;
  shippingCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
}

export type TaxRate = Pick<SalesTaxRule, "state" | "percent" | "taxesShipping">;

/**
 * The checkout page and the server both use this. The page's result is only for display: the server
 * works it out again from catalog prices.
 *
 * Tax is rounded once, on everything taxed together, because that is how Clover does it. Rounding each
 * line would sometimes differ from Clover's total by a cent.
 * https://docs.clover.com/dev/docs/calculating-order-totals
 */
export function orderTotals(
  lines: Array<{ unitPriceCents: Cents; quantity: number }>,
  method: FulfillmentMethod,
  shopperState: string,
  salesTax: TaxRate[],
): OrderTotals {
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const rule = salesTax.find((r) => r.state === taxStateFor(method, shopperState));
  const taxedCents = rule ? subtotalCents + (rule.taxesShipping ? method.amountCents : 0) : 0;
  // Whole numbers throughout, so half a cent always rounds up.
  const taxCents = Math.floor((taxedCents * cloverRate(rule?.percent ?? 0) + 5_000_000) / 10_000_000);
  return {
    subtotalCents,
    shippingCents: method.amountCents,
    taxCents,
    totalCents: subtotalCents + method.amountCents + taxCents,
  };
}
