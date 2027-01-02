import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CheckoutNotice } from "@/components/Checkout/CheckoutNotice";
import { isPaid } from "@/lib/checkout/shopper";

export const metadata: Metadata = {
  title: "Payment not accepted",
  robots: { index: false, follow: false },
};

/** Clover's Failure URL: it gives up on a payment page after five declined tries. */
export default async function FailedPage() {
  await connection(); // the order comes from a cookie, so there is nothing to render at build time
  if (await isPaid()) redirect("/checkout/success");
  return (
    <CheckoutNotice title="Clover didn't accept the payment." retry="Try again">
      We haven&apos;t placed your order. Your cart is saved, so you can try again with a different card.
    </CheckoutNotice>
  );
}
