import { cookies } from "next/headers";
import { isAwaitingNotice } from "./checkout";
import { databaseUrl, paymentMode } from "./config";
import { getOrder, type Order } from "./orders";

/**
 * Clover sends every shopper back to the same three addresses, so a cookie has to say whose order it is.
 * Scripts on the page can't read it.
 */
const COOKIE = "otp-order";

export async function rememberOrder(orderId: string): Promise<void> {
  (await cookies()).set(COOKIE, orderId, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 24 * 60 * 60,
  });
}

export async function rememberedOrderId(): Promise<string | null> {
  const id = (await cookies()).get(COOKIE)?.value ?? "";
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

/** This shopper's latest order. Works after checkout closes too, so a receipt still opens. */
export async function currentOrder(): Promise<Order | null> {
  const id = await rememberedOrderId();
  if (!id || !databaseUrl()) return null;
  const order = await getOrder(id);
  return order && order.mode === paymentMode() ? order : null;
}

/** `confirming` means money may have moved and Clover hasn't said yet. */
export type PaymentState = "paid" | "confirming" | "unpaid";

export function paymentState(order: Order): PaymentState {
  if (order.paid_at) return "paid";
  return isAwaitingNotice(order) ? "confirming" : "unpaid";
}

/** For the failure and cancel pages: someone who did pay should see their receipt instead. */
export async function isPaid(): Promise<boolean> {
  try {
    const order = await currentOrder();
    return order !== null && order.paid_at !== null;
  } catch (err) {
    console.error("[checkout] could not load an order", err);
    return false;
  }
}
