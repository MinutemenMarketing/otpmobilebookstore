import type { Metadata } from "next";
import { after, connection } from "next/server";
import { CheckoutFlow } from "@/components/Checkout/CheckoutFlow";
import { settleOverdueOrders } from "@/lib/checkout/checkout";
import { getCheckoutConfig, missingCheckoutSettings } from "@/lib/checkout/config";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  await connection(); // settings are read per request, not baked in at build time
  const config = getCheckoutConfig();
  if (config) {
    after(() => settleOverdueOrders(config).catch((err) => console.error("[checkout] overdue check failed", err)));
  }
  // Previews say which setting is missing. Shoppers on the real site only see that it isn't open.
  const setupNeeded = config || process.env.VERCEL_ENV === "production" ? [] : missingCheckoutSettings();
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-12 md:py-12">
      <CheckoutFlow
        settings={
          config && {
            testMode: config.mode === "test",
            clover: { sdkUrl: config.sdkUrl, publicToken: config.publicToken, merchantId: config.merchantId },
            shippingRates: config.shippingRates,
            salesTax: config.salesTax,
          }
        }
        setupNeeded={setupNeeded}
      />
    </div>
  );
}
