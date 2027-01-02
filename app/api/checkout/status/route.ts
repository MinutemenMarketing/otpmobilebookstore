import { NextResponse } from "next/server";
import { currentOrder, paymentState, type PaymentState } from "@/lib/checkout/shopper";

/** Whether the order in this shopper's cookie is paid. The success page asks while it waits for Clover's notice. */
export async function GET() {
  let state: PaymentState = "confirming";
  try {
    const order = await currentOrder();
    state = order ? paymentState(order) : "unpaid";
  } catch (err) {
    console.error("[checkout] could not check an order", err);
  }
  return NextResponse.json({ state }, { headers: { "Cache-Control": "no-store" } });
}
