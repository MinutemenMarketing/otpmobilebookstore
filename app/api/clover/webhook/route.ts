import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getWebhookConfig } from "@/lib/checkout/config";
import { recordNotice } from "@/lib/checkout/orders";
import { isFromClover, readNotice, shapeOf } from "@/lib/checkout/webhook";

const MAX_BODY = 50_000;

/** Clover's payment notices. An order can only become paid through here, after its signature checks out. */
export async function POST(request: NextRequest) {
  const config = getWebhookConfig();
  if (!config) {
    console.error("[clover] a notice arrived before the webhook was set up");
    return NextResponse.json({ error: "not set up" }, { status: 503 });
  }

  const body = await request.text();
  if (body.length > MAX_BODY) return NextResponse.json({ error: "too large" }, { status: 413 });
  if (!isFromClover(body, request.headers.get("clover-signature"), config.secret)) {
    console.warn("[clover] refused a notice without a valid signature");
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const notice = readNotice(body);
  if (!notice) {
    console.error(`[clover] signed notice isn't a payment result (${shapeOf(body)})`);
    return NextResponse.json({ received: true });
  }

  try {
    const status = await recordNotice(config.mode, notice, config.merchantId);
    if (!status) console.error(`[clover] payment ${notice.paymentId} belongs to no website order`);
    else if (notice.approved) revalidatePath("/", "layout");
    return NextResponse.json({ received: true });
  } catch (err) {
    // An error answer tells Clover the notice wasn't handled. Saying "received" here would lose a payment.
    console.error(`[clover] could not record payment ${notice.paymentId}`, err);
    return NextResponse.json({ error: "not recorded" }, { status: 500 });
  }
}

/** For checking the address in a browser. */
export function GET() {
  return NextResponse.json({ ok: true, about: "Clover payment notices are received here." });
}
