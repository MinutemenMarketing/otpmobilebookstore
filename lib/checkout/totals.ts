import type { Cents } from "../types";
import type { ShippingRate } from "./shipping";
import type { SalesTaxRule } from "./tax";

export interface OrderTotals {
  subtotalCents: Cents;
  shippingCents: Cents;
  taxCents: Cents;
  totalCents: Cents;
  /** Tax on each line, in the order the lines were given. */
  lineTaxCents: Cents[];
  shippingTaxCents: Cents;
}

/**
 * The checkout page and the server both use this. The page's result is only for display: the server
 * works it out again from catalog prices, and that is the amount charged.
 */
export function orderTotals(
  lines: Array<{ unitPriceCents: Cents; quantity: number }>,
  shipping: ShippingRate,
  state: string,
  salesTax: SalesTaxRule[],
): OrderTotals {
  const rule = salesTax.find((r) => r.state === state);
  const tax = (cents: Cents) => Math.round(cents * (rule?.rate ?? 0));
  const lineTotals = lines.map((l) => l.unitPriceCents * l.quantity);
  const lineTaxCents = lineTotals.map(tax);
  const shippingTaxCents = rule?.taxesShipping ? tax(shipping.amountCents) : 0;
  const sum = (values: Cents[]) => values.reduce((a, b) => a + b, 0);
  const subtotalCents = sum(lineTotals);
  const taxCents = sum(lineTaxCents) + shippingTaxCents;
  return {
    subtotalCents,
    shippingCents: shipping.amountCents,
    taxCents,
    totalCents: subtotalCents + shipping.amountCents + taxCents,
    lineTaxCents,
    shippingTaxCents,
  };
}
