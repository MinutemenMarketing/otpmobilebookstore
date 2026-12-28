import type { Metadata } from "next";
import { CheckoutFlow } from "@/components/Checkout/CheckoutFlow";
import { getCheckoutConfig } from "@/lib/checkout/config";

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
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 md:px-12 md:py-12">
      <CheckoutFlow open={getCheckoutConfig() !== null} canceled={canceled === "1"} />
    </div>
  );
}
