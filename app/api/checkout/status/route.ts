import { NextResponse, type NextRequest } from "next/server";
import { settleOrder } from "@/lib/checkout/checkout";
import { getCheckoutConfig } from "@/lib/checkout/config";
import type { CheckoutResponse } from "../route";

/** Lets the checkout page find out what happened when a payment's answer got lost on the way back. */
export async function GET(request: NextRequest) {
  const config = getCheckoutConfig();
  const orderId = request.nextUrl.searchParams.get("order") ?? "";
  if (!config) return NextResponse.json({ status: "closed" } satisfies CheckoutResponse, { status: 503 });
  if (!/^[0-9a-f-]{36}$/.test(orderId)) return NextResponse.json({ status: "invalid" } satisfies CheckoutResponse, { status: 400 });

  try {
    return NextResponse.json({ status: await settleOrder(config, orderId) } satisfies CheckoutResponse);
  } catch (err) {
    console.error(`[checkout] could not check order ${orderId}`, err);
    return NextResponse.json({ status: "processing" } satisfies CheckoutResponse, { status: 202 });
  }
}
