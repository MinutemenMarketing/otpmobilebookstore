import { createHash, createHmac } from "node:crypto";
import { CloverError, createCloverOrder, getCloverOrder, payCloverOrder, type CloverOrder } from "./clover";
import type { CheckoutConfig } from "./config";
import type { Contact } from "./contact";
import {
  getOrder, listOverdueOrders, openOrder, recentPaymentTries, recordPayment, releaseOrder, setCloverOrder,
  type Order,
} from "./orders";
import type { PricedLine } from "./pricing";
import type { ShippingRate } from "./shipping";
import type { OrderTotals } from "./totals";

export interface Purchase {
  /** Chosen by the browser and kept across retries, so a repeat is recognised as the same order. */
  orderId: string;
  lines: PricedLine[];
  contact: Contact;
  shipping: ShippingRate;
  totals: OrderTotals;
  /** Clover's single-use stand-in for the card. We never see the card itself. */
  cardToken: string;
  ip: string;
}

/** Where an order stands. `processing` means money may have moved and Clover hasn't said yet. */
export type Settlement = "paid" | "processing" | "unpaid";

export type PaymentOutcome = Settlement | "declined" | "order_changed" | "too_many_tries";

/** Enough for a few mistyped cards, too few to be useful for testing stolen ones. */
const MAX_HOURLY_TRIES = 10;

function fingerprint({ lines, contact, shipping, totals }: Purchase): string {
  const items = lines.map((l) => [l.sku, l.quantity, l.unitPriceCents]);
  return createHash("sha256").update(JSON.stringify([items, contact, shipping.id, totals.totalCents])).digest("hex");
}

/** Records the payment if Clover's own record of the order shows money was taken. */
async function recordIfPaid(orderId: string, remote: CloverOrder): Promise<boolean> {
  const settled = remote.status === "paid" || remote.status === "fulfilled";
  const paidCents = remote.amount_paid ?? (settled ? remote.amount : 0);
  if (!settled && paidCents === 0) return false;

  const failedChecks = [
    remote.source?.cvc_check === "failed" && "security code",
    remote.source?.address_zip_check === "failed" && "billing ZIP",
  ].filter(Boolean);
  await recordPayment(orderId, {
    cloverOrderId: remote.id,
    chargeId: remote.charge ?? null,
    currency: remote.currency.toLowerCase(),
    totalCents: remote.amount,
    paidCents,
    concern: !settled ? `Clover shows the order as ${remote.status}`
      : failedChecks.length > 0 ? `the card's ${failedChecks.join(" and ")} didn't match` : null,
  });
  return true;
}

/**
 * Finds out what happened to an order. Clover is asked before any stock goes back, so a copy can't be
 * resold when it was in fact paid for. Safe to call any number of times.
 */
export async function settleOrder(config: CheckoutConfig, orderId: string): Promise<Settlement> {
  const order = await getOrder(orderId);
  if (!order || order.mode !== config.mode) return "unpaid";
  if (order.status === "paid" || order.status === "needs_review") return "paid";
  if (order.status !== "pending") return "unpaid";

  if (order.clover_order_id && (await recordIfPaid(order.id, await getCloverOrder(config, order.clover_order_id)))) {
    return "paid";
  }
  if (!order.overdue) return "processing";
  return (await releaseOrder(order.id, { overdueOnly: true })) ? "unpaid" : settleOrder(config, orderId);
}

/** Safety net for payments whose shopper left before the answer came. Runs whenever checkout is opened. */
export async function settleOverdueOrders(config: CheckoutConfig): Promise<void> {
  await Promise.all(
    (await listOverdueOrders(config.mode)).map((id) =>
      settleOrder(config, id).catch((err) => console.error(`[checkout] could not settle order ${id}`, err)),
    ),
  );
}

/** `settleOrder` for an order whose card may have been charged: no answer from Clover is not a "no". */
async function outcomeOf(config: CheckoutConfig, orderId: string): Promise<Settlement> {
  try {
    return await settleOrder(config, orderId);
  } catch (err) {
    console.error(`[checkout] could not check order ${orderId}`, err);
    return "processing";
  }
}

async function chargeCard(config: CheckoutConfig, order: Order, purchase: Purchase): Promise<PaymentOutcome> {
  const { reference } = order;
  let cloverOrderId = order.clover_order_id;
  if (!cloverOrderId) {
    try {
      const created = await createCloverOrder(config, { ...purchase, reference, shippingLabel: purchase.shipping.label });
      if (created.amount !== purchase.totals.totalCents) {
        throw new Error(`Clover totals order ${reference} at ${created.amount}, expected ${purchase.totals.totalCents}`);
      }
      await setCloverOrder(order.id, created.id);
      cloverOrderId = created.id;
    } catch (err) {
      await releaseOrder(order.id); // the card was never sent anywhere
      throw err;
    }
  }

  try {
    const remote = await payCloverOrder(config, cloverOrderId, {
      cardToken: purchase.cardToken, email: purchase.contact.email, reference, ip: purchase.ip,
    });
    if (await recordIfPaid(order.id, remote)) return "paid";
    console.error(`[checkout] order ${reference}: Clover answered "${remote.status}" to a payment`);
  } catch (err) {
    if (err instanceof CloverError && err.failure === "declined") {
      await releaseOrder(order.id);
      return "declined";
    }
    if (err instanceof CloverError && err.failure === "refused") {
      await setCloverOrder(order.id, null);
      await releaseOrder(order.id);
      throw err;
    }
    console.error(`[checkout] order ${reference}: payment outcome unclear, asking Clover`, err);
  }
  // Money may have moved. Leave the order pending until Clover's record says which.
  return outcomeOf(config, order.id);
}

/** Charges a card for an order at most once, however many times the same purchase is submitted. */
export async function submitPayment(config: CheckoutConfig, purchase: Purchase): Promise<PaymentOutcome> {
  const shopperKey = createHmac("sha256", config.privateToken).update(purchase.ip).digest("hex");
  const print = fingerprint(purchase);
  const existing = await getOrder(purchase.orderId);
  if (existing && existing.fingerprint !== print) return "order_changed";
  if ((!existing || existing.status === "failed") && (await recentPaymentTries(shopperKey)) >= MAX_HOURLY_TRIES) {
    return "too_many_tries";
  }

  const order = await openOrder(config.mode, {
    id: purchase.orderId, lines: purchase.lines, totals: purchase.totals, contact: purchase.contact,
    fingerprint: print, shopperKey,
  });
  return order ? chargeCard(config, order, purchase) : outcomeOf(config, purchase.orderId);
}
