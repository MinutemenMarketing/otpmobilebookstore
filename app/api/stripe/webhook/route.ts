import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { getCheckoutConfig } from "@/lib/checkout/config";
import { handleWebhook } from "@/lib/checkout/stripe";

export async function POST(request: Request) {
  const config = getCheckoutConfig();
  if (!config) return new Response("Checkout is not configured", { status: 503 });

  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  try {
    await handleWebhook(config, await request.text(), signature);
  } catch (err) {
    if (err instanceof Stripe.errors.StripeSignatureVerificationError) {
      return new Response("Invalid signature", { status: 400 });
    }
    // A 500 makes Stripe send the event again later.
    console.error("[checkout] webhook failed", err);
    return new Response("Webhook failed", { status: 500 });
  }
  revalidatePath("/", "layout");
  return new Response("ok");
}
