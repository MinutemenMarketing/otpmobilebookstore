import Stripe from "stripe";
import type { CheckoutConfig } from "./config";
import {
  attachSession, getOrder, listOverdueOrders, recordPayment, releaseOrder, reserveOrder,
  type OrderStatus,
} from "./orders";
import type { PricedLine } from "./pricing";
import { ensureWebhook, verifyEvent } from "./webhook";

const TAX_SHIPPING = "txcd_92010001";

/** Stripe's shortest allowed session is 30 minutes; the extra minute covers clock drift. */
const HOLD_MINUTES = 31;

export function stripeClient(config: Pick<CheckoutConfig, "secretKey">): Stripe {
  // STRIPE_API_BASE points local tests at a stand-in for Stripe. It is ignored on Vercel.
  const base = !process.env.VERCEL && process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  return new Stripe(config.secretKey, {
    maxNetworkRetries: 2,
    timeout: 15_000,
    ...(base ? { host: base.hostname, port: Number(base.port), protocol: "http" as const } : {}),
  });
}

/**
 * Live orders always calculate tax, and Stripe refuses the session if Stripe Tax isn't set up. A test
 * account usually has no business address yet, so test orders go through without tax until it does.
 */
async function canCalculateTax(stripe: Stripe, config: CheckoutConfig): Promise<boolean> {
  if (config.mode === "live") return true;
  try {
    if ((await stripe.tax.settings.retrieve()).status === "active") return true;
  } catch (err) {
    console.warn("[checkout] could not read Stripe Tax settings", err);
  }
  console.warn("[checkout] test order without tax: add the business address in Stripe Tax settings");
  return false;
}

/** Holds the stock, then opens a Stripe-hosted payment page for exactly that order. */
export async function startCheckout(config: CheckoutConfig, lines: PricedLine[], origin: string) {
  const stripe = stripeClient(config);
  const [taxEnabled] = await Promise.all([
    canCalculateTax(stripe, config),
    ensureWebhook(stripe, config).catch((err) => {
      if (config.mode === "live") throw err;
      console.error("[checkout] could not register the Stripe webhook", err);
    }),
    settleOverdueOrders(config).catch((err) => console.error("[checkout] overdue order check failed", err)),
  ]);

  const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);
  const order = await reserveOrder(config.mode, lines, expiresAt);
  let sessionId: string | null = null;

  try {
    const metadata = { order_id: order.id, reference: order.reference };
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: order.id,
      metadata,
      payment_intent_data: { metadata, description: `Off the Page order ${order.reference}` },
      // Cards (including Apple Pay and Google Pay) confirm immediately. Slower methods such as bank
      // debits would leave the last copy of a book tied up for days.
      allowed_payment_method_types: ["card"],
      line_items: lines.map((l) => ({
        quantity: l.quantity,
        price_data: {
          currency: "usd",
          unit_amount: l.unitPriceCents,
          tax_behavior: "exclusive" as const,
          product_data: {
            name: l.title,
            ...(l.variant ? { description: l.variant } : {}),
            tax_code: l.taxCode,
            metadata: { sku: l.sku },
          },
        },
      })),
      automatic_tax: { enabled: taxEnabled },
      shipping_address_collection: {
        allowed_countries:
          config.shippingCountries as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[],
      },
      shipping_options: config.shippingRates.map((rate) => ({
        shipping_rate_data: {
          type: "fixed_amount" as const,
          display_name: rate.label,
          fixed_amount: { amount: rate.amountCents, currency: "usd" },
          tax_behavior: "exclusive" as const,
          tax_code: TAX_SHIPPING,
        },
      })),
      expires_at: Math.floor(expiresAt.getTime() / 1000),
      success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/api/checkout/cancel?order=${order.id}`,
    });
    sessionId = session.id;
    if (!session.url) throw new Error("Stripe returned no checkout URL");
    await attachSession(order.id, session.id);
    return { orderId: order.id, url: session.url };
  } catch (err) {
    // The shopper never received a payment link, so nobody can pay for this order.
    if (sessionId) await stripe.checkout.sessions.expire(sessionId).catch(() => {});
    await releaseOrder(order.id, "failed");
    throw err;
  }
}

/** Applies whatever Stripe says about a session to our order. The only path to a paid order. */
export async function settleSession(session: Stripe.Checkout.Session): Promise<OrderStatus | null> {
  const orderId = session.client_reference_id;
  if (!orderId) return null;

  if (session.status === "complete" && session.payment_status === "paid") {
    const shipping = session.collected_information?.shipping_details;
    return recordPayment(orderId, {
      sessionId: session.id,
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null),
      currency: session.currency ?? "",
      subtotalCents: session.amount_subtotal ?? -1,
      shippingCents: session.total_details?.amount_shipping ?? 0,
      taxCents: session.total_details?.amount_tax ?? 0,
      totalCents: session.amount_total ?? 0,
      customerName: shipping?.name ?? session.customer_details?.name ?? null,
      customerEmail: session.customer_details?.email ?? null,
      shippingAddress: shipping?.address ?? null,
    });
  }
  if (session.status === "expired") await releaseOrder(orderId, "expired");
  return (await getOrder(orderId))?.status ?? null;
}

/**
 * Cancels an unpaid order. Stock goes back only after Stripe confirms the payment page is closed,
 * so a copy can't be resold while someone could still pay for it.
 */
export async function cancelOrder(config: CheckoutConfig, orderId: string): Promise<OrderStatus | null> {
  const order = await getOrder(orderId);
  if (!order || order.mode !== config.mode) return null;
  if (order.status !== "pending" || !order.stripe_session_id) return order.status;

  const stripe = stripeClient(config);
  try {
    await stripe.checkout.sessions.expire(order.stripe_session_id);
  } catch {
    // Already paid or already expired: ask Stripe which.
    return settleSession(await stripe.checkout.sessions.retrieve(order.stripe_session_id));
  }
  await releaseOrder(orderId, "canceled");
  return "canceled";
}

/** Safety net for a missed webhook: checks expired holds with Stripe before freeing their stock. */
export async function settleOverdueOrders(config: CheckoutConfig): Promise<void> {
  const overdue = await listOverdueOrders(config.mode);
  if (overdue.length === 0) return;
  const stripe = stripeClient(config);
  await Promise.all(
    overdue.map(async (order) => {
      if (!order.stripe_session_id) await releaseOrder(order.id, "failed");
      else await settleSession(await stripe.checkout.sessions.retrieve(order.stripe_session_id));
    }),
  );
}

export async function handleWebhook(config: CheckoutConfig, body: string, signature: string): Promise<string> {
  const event = await verifyEvent(stripeClient(config), config, body, signature);
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.expired":
      await settleSession(event.data.object);
  }
  return event.type;
}
