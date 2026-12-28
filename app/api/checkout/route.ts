import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getCheckoutConfig, missingCheckoutSettings } from "@/lib/checkout/config";
import { StockError } from "@/lib/checkout/orders";
import { parseRequestedLines, priceLines } from "@/lib/checkout/pricing";
import { cancelOrder, startCheckout } from "@/lib/checkout/stripe";

const PENDING_COOKIE = "otp_pending_order";
const UUID_RE = /^[0-9a-f-]{36}$/;

export async function POST(request: NextRequest) {
  const config = getCheckoutConfig();
  if (!config) {
    console.error("[checkout] closed, missing settings:", missingCheckoutSettings().join(", "));
    return NextResponse.json({ error: "closed" }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { lines?: unknown } | null;
  const requested = parseRequestedLines(body?.lines);
  if (!requested) return NextResponse.json({ error: "invalid_cart" }, { status: 400 });

  const { lines, issues } = priceLines(requested);
  if (issues.length > 0) return NextResponse.json({ error: "cart_changed", issues }, { status: 409 });

  try {
    // Someone who pressed Back on the payment page still holds their own copies. Free those first
    // so they aren't told their own book is sold out.
    const previous = request.cookies.get(PENDING_COOKIE)?.value;
    if (previous && UUID_RE.test(previous)) await cancelOrder(config, previous);

    const { orderId, url } = await startCheckout(config, lines, request.nextUrl.origin);
    revalidatePath("/", "layout");
    const response = NextResponse.json({ url });
    response.cookies.set(PENDING_COOKIE, orderId, {
      httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: 86_400,
    });
    return response;
  } catch (err) {
    if (err instanceof StockError) {
      revalidatePath("/", "layout");
      return NextResponse.json({ error: "cart_changed", issues: err.issues }, { status: 409 });
    }
    console.error("[checkout] could not start checkout", err);
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
