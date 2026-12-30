import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CheckoutNotice } from "@/components/Checkout/CheckoutNotice";
import { isPaid } from "@/lib/checkout/shopper";

export const metadata: Metadata = {
  title: "Checkout canceled",
  robots: { index: false, follow: false },
};

/** Clover's Cancel URL. The order isn't closed here, because Clover's page can still be paid until it runs out. */
export default async function CanceledPage() {
  await connection(); // the order comes from a cookie, so there is nothing to render at build time
  if (await isPaid()) redirect("/checkout/success");
  return (
    <CheckoutNotice title="You left before paying." retry="Back to checkout">
      We haven&apos;t placed your order. Your cart is saved on this device.
    </CheckoutNotice>
  );
}
