import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getCheckoutConfig } from "@/lib/checkout/config";
import { getOrder } from "@/lib/checkout/orders";
import { cancelOrder } from "@/lib/checkout/stripe";

/** Where Stripe's "back" link lands. Order ids are random UUIDs, so they can't be guessed. */
export async function GET(request: NextRequest) {
  const config = getCheckoutConfig();
  const orderId = request.nextUrl.searchParams.get("order") ?? "";
  const target = new URL("/checkout?canceled=1", request.nextUrl.origin);

  if (config && /^[0-9a-f-]{36}$/.test(orderId)) {
    try {
      const status = await cancelOrder(config, orderId);
      revalidatePath("/", "layout");
      if (status === "paid" || status === "needs_review") {
        const order = await getOrder(orderId);
        target.pathname = "/checkout/success";
        target.search = `?session_id=${order?.stripe_session_id ?? ""}`;
      }
    } catch (err) {
      // The hold still ends on its own when the Stripe session expires.
      console.error("[checkout] cancel failed", err);
    }
  }
  return NextResponse.redirect(target, 303);
}
