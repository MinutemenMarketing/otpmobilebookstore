import type { Cents } from "../types";
import { MEDIA_MAIL_RATES, packParcel, postageFor, type Package, type Parcel, type ParcelItem, type ShippingRule, type UspsService } from "./shipping";

interface Method {
  id: string;
  label: string;
  /** One line under the label, such as where and when to pick up. */
  details?: string;
  /** Charged once per order, before tax. */
  amountCents: Cents;
}

/** Collected in person, so tax follows the store's state instead of the shopper's. */
type Pickup = Method & { kind: "pickup"; taxState: string };
/** Offered only to addresses in these 5-digit ZIP codes. */
type Delivery = Method & { kind: "delivery"; zips: string[] };

/** What the store offers. Shipping has a price list here and gets its price once the cart is known. */
export type FulfillmentRule = ShippingRule | Pickup | Delivery;

/** One way to get one cart, with its price. */
export type FulfillmentMethod = (Method & { kind: "shipping"; service: UspsService; parcel: Parcel }) | Pickup | Delivery;

/**
 * The ways an order can reach the shopper, best first. With more than one, the shopper picks.
 *
 * TODO(client): approve the methods. Live checkout stays closed while this list is empty, and a method
 * that isn't listed is never offered. Still to decide:
 *   - shipping: charge USPS's own Media Mail prices (MEDIA_MAIL_RATES)? What should shirts and mixed orders
 *     cost by weight? Ground Advantage prices depend on distance, so the store has to pick its own.
 *   - pickup: where and when? In which state is it taxed?
 *   - local delivery: which ZIP codes, and what does it cost?
 *   - "friend or family" pickup or delivery: who can use it, and how would the site know?
 */
export const FULFILLMENT: FulfillmentRule[] = [];

/** The store's boxes and mailers, smallest first. TODO(client): measure and weigh them. Shipping needs at least one. */
export const PACKAGES: Package[] = [];

/** Made-up options so each one can be tried in Clover's sandbox. Never used for live payments. */
export const TEST_FULFILLMENT: FulfillmentRule[] = [
  { kind: "shipping", id: "test-media", label: "USPS Media Mail (sample)", details: "Books only. Slower.", service: "media-mail", rates: MEDIA_MAIL_RATES },
  {
    kind: "shipping", id: "test-ground", label: "USPS Ground Advantage (sample price)", service: "ground-advantage",
    rates: [{ upToOz: 15.99, cents: 900 }, { upToOz: 32, cents: 1200 }, { upToOz: 80, cents: 1800 }],
  },
  { kind: "pickup", id: "test-pickup", label: "Pickup (sample)", details: "Pickup details will show here.", amountCents: 0, taxState: "NY" },
  { kind: "delivery", id: "test-delivery", label: "Local delivery (sample price)", details: "Sample area: ZIP code 10001 only.", amountCents: 300, zips: ["10001"] },
];
export const TEST_PACKAGES: Package[] = [
  { id: "test-mailer", name: "Sample mailer", kind: "mailer", weightOz: 1, lengthIn: 12, widthIn: 10, heightIn: 2, maxItems: 2 },
  { id: "test-box", name: "Sample box", kind: "box", weightOz: 8, lengthIn: 12, widthIn: 10, heightIn: 8, maxItems: 8 },
];

/** Names what's in the way, and says what to do when the rest of the cart could still ship. */
function cannotShip(blocked: ParcelItem[], items: ParcelItem[]): string {
  const titles = [...new Set(blocked.map((item) => item.title))];
  const names = titles.length > 2 ? `${titles[0]}, ${titles[1]} and ${titles.length - 2} more` : titles.join(" and ");
  const them = titles.length > 1 ? "them" : "it";
  return `We can't ship ${names} yet.${blocked.length < items.length ? ` Take ${them} out of your cart to ship the rest.` : ""}`;
}

export interface Quote {
  methods: FulfillmentMethod[];
  /** Why this cart can't be shipped, when the store ships but not this. */
  shippingProblem: string | null;
}

/** Prices every way to get this cart. A way that can't be priced is left out. */
export function quoteMethods(rules: FulfillmentRule[], packages: Package[], items: ParcelItem[]): Quote {
  const unweighed = items.filter((item) => !item.measurements.weightOz);
  const parcel = unweighed.length > 0 ? null : packParcel(items, packages);
  const notMedia = items.filter((item) => item.measurements.mediaMail !== true);

  const methods = rules.flatMap((rule): FulfillmentMethod[] => {
    if (rule.kind !== "shipping") return [rule];
    // One item that isn't a book USPS accepts makes the whole parcel ineligible.
    if (!parcel || (rule.service === "media-mail" && notMedia.length > 0)) return [];
    const amountCents = postageFor(rule, parcel);
    const { id, label, details, service } = rule;
    return amountCents === null ? [] : [{ kind: "shipping", id, label, details, service, amountCents, parcel }];
  });

  const ships = rules.some((rule) => rule.kind === "shipping");
  let shippingProblem: string | null = null;
  if (ships && !methods.some((method) => method.kind === "shipping")) {
    if (unweighed.length > 0) shippingProblem = cannotShip(unweighed, items);
    else if (!parcel) shippingProblem = "This order is too big for one package. Try a smaller order.";
    else if (notMedia.length > 0) shippingProblem = cannotShip(notMedia, items);
    else shippingProblem = "This order is too heavy for us to ship. Try a smaller order.";
  }
  return { methods, shippingProblem };
}

export const needsAddress = (method: FulfillmentMethod) => method.kind !== "pickup";

/** The state whose sales tax applies. */
export const taxStateFor = (method: FulfillmentMethod, shopperState: string) =>
  method.kind === "pickup" ? method.taxState : shopperState;

export const deliversTo = (method: FulfillmentMethod, zip: string) =>
  method.kind !== "delivery" || method.zips.includes(zip.trim().slice(0, 5));
