import { NextResponse, type NextRequest } from "next/server";
import type { Quote } from "@/lib/checkout/fulfillment";
import { quoteCart } from "@/lib/checkout/measurements";
import { parseRequestedLines, priceLines, type LineIssue } from "@/lib/checkout/pricing";
import { openCheckout } from "@/lib/checkout/tester";

export type OptionsResponse =
  | ({ status: "ok" } & Quote)
  | { status: "cart_changed"; issues: LineIssue[] }
  | { status: "closed" | "invalid" | "unavailable" };

const HTTP_STATUS: Record<OptionsResponse["status"], number> = { ok: 200, invalid: 400, cart_changed: 409, unavailable: 502, closed: 503 };
const respond = (body: OptionsResponse) => NextResponse.json(body, { status: HTTP_STATUS[body.status] });

/** Ways to get this cart and what each costs. Only for showing: /api/checkout works the price out again. */
export async function POST(request: NextRequest) {
  const config = await openCheckout();
  if (!config) return respond({ status: "closed" });
  const requested = parseRequestedLines(((await request.json().catch(() => null)) as { lines?: unknown } | null)?.lines);
  if (!requested) return respond({ status: "invalid" });
  const { lines, issues } = priceLines(requested);
  if (issues.length > 0) return respond({ status: "cart_changed", issues });
  try {
    return respond({ status: "ok", ...(await quoteCart(config, lines)) });
  } catch (err) {
    console.error("[checkout] no shipping options", err);
    return respond({ status: "unavailable" });
  }
}
