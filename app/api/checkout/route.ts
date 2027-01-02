import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { startCheckout, type CheckoutStart } from "@/lib/checkout/checkout";
import { missingCheckoutSettings } from "@/lib/checkout/config";
import { parseContact } from "@/lib/checkout/contact";
import { deliversTo, needsAddress, type FulfillmentMethod } from "@/lib/checkout/fulfillment";
import { quoteCart } from "@/lib/checkout/measurements";
import { StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines, type LineIssue } from "@/lib/checkout/pricing";
import { rememberedOrderId, rememberOrder } from "@/lib/checkout/shopper";
import { openCheckout } from "@/lib/checkout/tester";
import { orderTotals } from "@/lib/checkout/totals";

export const maxDuration = 60;

export type CheckoutStatus = CheckoutStart["status"] | "closed" | "invalid" | "cart_changed" | "total_changed" | "unavailable";

export interface CheckoutResponse {
  status: CheckoutStatus;
  /** Clover's payment page, with `redirect`. */
  url?: string;
  /** The paid order's number, with `paid`. */
  reference?: string;
  issues?: LineIssue[];
}

const HTTP_STATUS: Record<CheckoutStatus, number> = {
  redirect: 200, paid: 200, processing: 202, starting: 202, invalid: 400, cart_changed: 409, total_changed: 409,
  order_changed: 409, too_many_tries: 429, unavailable: 502, closed: 503,
};

const respond = (body: CheckoutResponse) => NextResponse.json(body, { status: HTTP_STATUS[body.status] });

/** Checks the cart, holds the stock and answers with Clover's payment page. No money moves here. */
export async function POST(request: NextRequest) {
  const config = await openCheckout();
  if (!config) {
    console.error("[checkout] closed, missing settings:", missingCheckoutSettings().join(", ") || "none, open to testers only");
    return respond({ status: "closed" });
  }

  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const requested = parseRequestedLines(body.lines);
  const { orderId } = body;
  if (
    !requested || typeof orderId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId)
  ) {
    return respond({ status: "invalid" });
  }

  const { lines, issues } = priceLines(requested);
  if (issues.length > 0) return respond({ status: "cart_changed", issues });

  let methods: FulfillmentMethod[];
  try {
    ({ methods } = await quoteCart(config, lines));
  } catch (err) {
    console.error("[checkout] no shipping price", err);
    return respond({ status: "unavailable" });
  }
  const method = methods.find((m) => m.id === body.methodId);
  // It was offered a moment ago, so a weight or price changed since.
  if (!method && config.fulfillment.some((rule) => rule.id === body.methodId)) return respond({ status: "total_changed" });
  const contact = method ? parseContact(body.contact, needsAddress(method)) : null;
  if (!method || !contact || !deliversTo(method, contact.zip)) return respond({ status: "invalid" });

  const totals = orderTotals(lines, method, contact.state, config.salesTax);
  // Never ask for an amount the shopper didn't see.
  if (totals.totalCents !== body.totalCents) return respond({ status: "total_changed" });

  try {
    const start = await startCheckout(config, {
      orderId, lines, contact, method, totals,
      // Vercel sets this header itself, so the first address is the shopper's and can't be faked.
      ip: request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "127.0.0.1",
      origin: request.nextUrl.origin,
      previousOrderId: await rememberedOrderId(),
      again: body.again === true,
    });
    if (start.status === "redirect") {
      await rememberOrder(start.orderId);
      revalidatePath("/", "layout"); // the held copies leave the shop right away
      return respond({ status: "redirect", url: start.url });
    }
    if (start.status === "paid") {
      await rememberOrder(start.orderId);
      return respond({ status: "paid", reference: start.reference });
    }
    return respond({ status: start.status });
  } catch (err) {
    if (err instanceof StockError) {
      revalidatePath("/", "layout");
      return respond({ status: "cart_changed", issues: err.issues });
    }
    console.error("[checkout] no payment page", err);
    return respond({ status: "unavailable" });
  }
}
