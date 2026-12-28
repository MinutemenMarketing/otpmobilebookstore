import type { Metadata } from "next";
import { CheckoutFlow } from "@/components/Checkout/CheckoutFlow";
import { getCheckoutConfig, missingCheckoutSettings } from "@/lib/checkout/config";

export const metadata: Metadata = {
  title: "Checkout",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { canceled } = await searchParams;
  const open = getCheckoutConfig() !== null;
  // Previews say which setting is missing. Shoppers on the real site only see that it isn't open.
  const setupNeeded = open || process.env.VERCEL_ENV === "production" ? [] : missingCheckoutSettings();
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-12 md:py-12">
      <CheckoutFlow open={open} canceled={canceled === "1"} setupNeeded={setupNeeded} />
    </div>
  );
}
