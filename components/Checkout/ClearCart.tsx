"use client";

import { useEffect } from "react";
import { useCart } from "@/lib/cart-context";

const keyFor = (reference: string) => `otp-paid-${reference}`;

/** Whether this device has already shown the receipt for a paid order. */
export function wasReceiptShown(reference: string): boolean {
  try {
    return window.localStorage.getItem(keyFor(reference)) !== null;
  } catch {
    return false;
  }
}

/** Empties the cart once per paid order, so reopening the receipt later can't wipe a new cart. */
export function ClearCart({ reference }: { reference: string }) {
  const { hydrated, clear } = useCart();
  useEffect(() => {
    if (!hydrated || wasReceiptShown(reference)) return;
    try {
      window.localStorage.setItem(keyFor(reference), "1");
    } catch {
      // storage unavailable: clearing is still right, the cart doesn't persist either
    }
    clear();
    // `clear` changes identity with every cart change; the reference is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, reference]);
  return null;
}
