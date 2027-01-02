import { createHash, createHmac } from "node:crypto";
import { createSession } from "./clover";
import type { CheckoutConfig } from "./config";
import type { Contact } from "./contact";
import type { FulfillmentMethod } from "./fulfillment";
import { attachSession, failOrder, getOrder, openOrder, recentOrders, settleOverdueOrders, type Order } from "./orders";
import type { PricedLine } from "./pricing";
import type { OrderTotals } from "./totals";

export interface Purchase {
  /** Chosen by the browser and kept across retries, so a repeat is recognised as the same order. */
  orderId: string;
  lines: PricedLine[];
  contact: Contact;
  method: FulfillmentMethod;
  totals: OrderTotals;
  ip: string;
  /** This site's address, where Clover sends the shopper afterwards. */
  origin: string;
  /** The order in this shopper's cookie, if any. */
  previousOrderId: string | null;
  /** The shopper has seen the receipt for the previous order and is buying the same things again. */
  again: boolean;
}

export type CheckoutStart =
  | { status: "redirect"; orderId: string; url: string }
  | { status: "paid"; orderId: string; reference: string }
  /** An earlier payment is waiting for Clover's confirmation. Nobody should pay until that's settled. */
  | { status: "processing" }
  /** The same submission is already being set up. Ask again in a moment. */
  | { status: "starting" }
  /** This order id is used up. Submit again with a new one. */
  | { status: "order_changed" }
  | { status: "too_many_tries" };

const MAX_HOURLY_ORDERS = 10;

function fingerprint({ lines, contact, method, totals }: Purchase): string {
  const items = lines.map((l) => [l.sku, l.quantity, l.unitPriceCents]);
  const { firstName, lastName, ...rest } = contact;
  return createHash("sha256")
    .update(JSON.stringify([items, `${firstName} ${lastName}`, rest, method.id, totals.totalCents]))
    .digest("hex");
}

/** The shopper says they paid and Clover hasn't said so yet. */
export const isAwaitingNotice = (order: Order) =>
  !order.paid_at && ((order.status === "pending" && order.returned_at !== null) || order.status === "needs_review");

function resume(order: Order): CheckoutStart {
  if (order.paid_at) return { status: "paid", orderId: order.id, reference: order.reference };
  if (isAwaitingNotice(order)) return { status: "processing" };
  if (order.status === "pending" && !order.checkout_url) return { status: "starting" };
  if (order.payable) return { status: "redirect", orderId: order.id, url: order.checkout_url! };
  return { status: "order_changed" };
}

/** Holds the stock, then gets a payment page from Clover. However often it's repeated, one purchase makes one order. */
export async function startCheckout(config: CheckoutConfig, purchase: Purchase): Promise<CheckoutStart> {
  await settleOverdueOrders(config.mode);

  const print = fingerprint(purchase);
  const existing = await getOrder(purchase.orderId);
  if (existing) return existing.fingerprint === print ? resume(existing) : { status: "order_changed" };

  const found = purchase.previousOrderId ? await getOrder(purchase.previousOrderId) : null;
  const previous = found?.mode === config.mode ? found : null;
  if (previous) {
    if (isAwaitingNotice(previous)) return { status: "processing" };
    // Same cart, same address: go back to the page they left, or to the receipt if they already paid.
    // After a declined card they get a new page, because Clover closes the old one after five.
    const sameAgain = previous.fingerprint === print && !purchase.again && !previous.declined_at;
    if (sameAgain && (previous.paid_at || previous.payable)) return resume(previous);
  }

  const shopperKey = createHmac("sha256", config.privateToken).update(purchase.ip).digest("hex");
  if ((await recentOrders(shopperKey)) >= MAX_HOURLY_ORDERS) return { status: "too_many_tries" };

  const { orderId, lines, totals, contact, method, origin } = purchase;
  const reference = await openOrder(
    config.mode, { id: orderId, lines, totals, contact, method, fingerprint: print, shopperKey }, previous?.id ?? null,
  );
  if (!reference) return { status: "starting" };

  try {
    const session = await createSession(config, { reference, lines, method, contact, origin });
    await attachSession(orderId, session);
    return { status: "redirect", orderId, url: session.url };
  } catch (err) {
    await failOrder(orderId); // the shopper never got a page to pay on
    throw err;
  }
}
