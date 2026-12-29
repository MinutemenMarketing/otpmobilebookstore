import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { submitPayment, type PaymentOutcome } from "@/lib/checkout/checkout";
import { getCheckoutConfig, missingCheckoutSettings } from "@/lib/checkout/config";
import { parseContact } from "@/lib/checkout/contact";
import { StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines, type LineIssue } from "@/lib/checkout/pricing";
import { orderTotals } from "@/lib/checkout/totals";

export const maxDuration = 60;

/** Only `paid` and `processing` can mean money moved. Every other status means nothing was charged. */
export type CheckoutStatus = PaymentOutcome | "closed" | "invalid" | "cart_changed" | "total_changed" | "unavailable";

export interface CheckoutResponse {
  status: CheckoutStatus;
  issues?: LineIssue[];
}

const HTTP_STATUS: Record<CheckoutStatus, number> = {
  paid: 200, processing: 202, unpaid: 402, declined: 402, invalid: 400, cart_changed: 409, total_changed: 409,
  order_changed: 409, too_many_tries: 429, unavailable: 502, closed: 503,
};

const respond = (status: CheckoutStatus, issues?: LineIssue[]) =>
  NextResponse.json({ status, issues } satisfies CheckoutResponse, { status: HTTP_STATUS[status] });

export async function POST(request: NextRequest) {
  const config = getCheckoutConfig();
  if (!config) {
    console.error("[checkout] closed, missing settings:", missingCheckoutSettings().join(", "));
    return respond("closed");
  }

  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const requested = parseRequestedLines(body.lines);
  const contact = parseContact(body.contact);
  const shipping = config.shippingRates.find((rate) => rate.id === body.shippingId);
  const { orderId, cardToken } = body;
  if (
    !requested || !contact || !shipping ||
    typeof orderId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(orderId) ||
    typeof cardToken !== "string" || !/^clv_\w{1,200}$/.test(cardToken)
  ) {
    return respond("invalid");
  }

  const { lines, issues } = priceLines(requested);
  if (issues.length > 0) return respond("cart_changed", issues);

  const totals = orderTotals(lines, shipping, contact.state, config.salesTax);
  // Never charge an amount the shopper didn't see.
  if (totals.totalCents !== body.totalCents) return respond("total_changed");

  try {
    // Vercel sets this header itself, so the first address is the shopper's and can't be faked.
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "127.0.0.1";
    const status = await submitPayment(config, { orderId, lines, contact, shipping, totals, cardToken, ip });
    if (status === "paid") revalidatePath("/", "layout");
    return respond(status);
  } catch (err) {
    if (err instanceof StockError) {
      revalidatePath("/", "layout");
      return respond("cart_changed", err.issues);
    }
    console.error("[checkout] payment not taken", err);
    return respond("unavailable");
  }
}
