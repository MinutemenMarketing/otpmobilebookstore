import type { Metadata } from "next";
import { connection } from "next/server";
import { CheckoutFlow, type LastOrder } from "@/components/Checkout/CheckoutFlow";
import { missingCheckoutSettings } from "@/lib/checkout/config";
import { contactFromOrder } from "@/lib/checkout/contact";
import { currentOrder, paymentState } from "@/lib/checkout/shopper";
import { openCheckout } from "@/lib/checkout/tester";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

/** What this shopper's last trip to Clover came to, so they neither pay twice nor retype their address. */
async function loadLastOrder(): Promise<LastOrder | null> {
  try {
    const order = await currentOrder();
    if (!order) return null;
    const state = paymentState(order);
    return {
      state,
      reference: order.reference,
      unfinished: order.status === "pending" && state === "unpaid"
        ? { contact: contactFromOrder(order), methodId: order.fulfillment_id }
        : null,
    };
  } catch (err) {
    console.error("[checkout] could not load the last order", err);
    return null;
  }
}

export default async function CheckoutPage() {
  await connection(); // settings are read per request, not baked in at build time
  const config = await openCheckout();
  // Previews say which setting is missing. Shoppers on the real site only see that it isn't open.
  const setupNeeded = config || process.env.VERCEL_ENV === "production" ? [] : missingCheckoutSettings();
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-12 md:py-12">
      <CheckoutFlow
        settings={
          config && {
            testMode: config.mode === "test",
            privateTest: config.testersOnly,
            fulfillment: config.fulfillment,
            salesTax: config.salesTax.map(({ state, percent, taxesShipping }) => ({ state, percent, taxesShipping })),
          }
        }
        lastOrder={config && (await loadLastOrder())}
        setupNeeded={setupNeeded}
      />
    </div>
  );
}
