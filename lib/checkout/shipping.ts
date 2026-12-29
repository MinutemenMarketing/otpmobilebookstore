import type { Cents } from "../types";

export interface ShippingRate {
  id: string;
  label: string;
  amountCents: Cents;
}

/**
 * What shoppers pay for shipping, per order, before tax. Cheapest first; with more than one, the
 * shopper picks.
 * TODO(client): approve the price. Live checkout stays closed while this list is empty.
 */
export const SHIPPING_RATES: ShippingRate[] = [];

/** Lets sandbox purchases run before the real price is approved. Never used for live payments. */
export const TEST_SHIPPING_RATE: ShippingRate = { id: "test", label: "Test shipping (sample price)", amountCents: 500 };
