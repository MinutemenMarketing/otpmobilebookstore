import type { Cents } from "../types";

interface Method {
  id: string;
  label: string;
  /** One line under the label, such as where and when to pick up. */
  details?: string;
  /** Charged once per order, before tax. */
  amountCents: Cents;
}

export type FulfillmentMethod =
  | (Method & { kind: "shipping" })
  /** Collected in person, so tax follows the store's state instead of the shopper's. */
  | (Method & { kind: "pickup"; taxState: string })
  /** Offered only to addresses in these 5-digit ZIP codes. */
  | (Method & { kind: "delivery"; zips: string[] });

/**
 * The ways an order can reach the shopper, best first. With more than one, the shopper picks.
 *
 * TODO(client): approve the methods. Live checkout stays closed while this list is empty, and a method
 * that isn't listed is never offered. Still to decide:
 *   - shipping: what does it cost?
 *   - pickup: where and when? In which state is it taxed?
 *   - local delivery: which ZIP codes, and what does it cost?
 *   - "friend or family" pickup or delivery: who can use it, and how would the site know?
 */
export const FULFILLMENT: FulfillmentMethod[] = [];

/** Made-up options so each one can be tried in Clover's sandbox. Never used for live payments. */
export const TEST_FULFILLMENT: FulfillmentMethod[] = [
  { kind: "shipping", id: "test-shipping", label: "Shipping (sample price)", amountCents: 500 },
  { kind: "pickup", id: "test-pickup", label: "Pickup (sample)", details: "Pickup details will show here.", amountCents: 0, taxState: "NY" },
  { kind: "delivery", id: "test-delivery", label: "Local delivery (sample price)", details: "Sample area: ZIP code 10001 only.", amountCents: 300, zips: ["10001"] },
];

export const needsAddress = (method: FulfillmentMethod) => method.kind !== "pickup";

/** The state whose sales tax applies. */
export const taxStateFor = (method: FulfillmentMethod, shopperState: string) =>
  method.kind === "pickup" ? method.taxState : shopperState;

export const deliversTo = (method: FulfillmentMethod, zip: string) =>
  method.kind !== "delivery" || method.zips.includes(zip.trim().slice(0, 5));
