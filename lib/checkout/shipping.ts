import type { Cents } from "../types";

export interface ShippingRate {
  label: string;
  amountCents: Cents;
}

/**
 * What shoppers pay for shipping, per order, before tax. Up to five choices, cheapest first.
 * TODO(client): approve the price. Live checkout stays closed while this list is empty.
 */
export const SHIPPING_RATES: ShippingRate[] = [];

/** Lets test purchases run before the real price is approved. Never used with a live key. */
export const TEST_SHIPPING_RATE: ShippingRate = { label: "Test shipping (sample price)", amountCents: 500 };
