"use client";

import { useEffect } from "react";
import { useCart } from "@/lib/cart-context";

/** Empties the cart once per paid order, so reopening the receipt later can't wipe a new cart. */
export function ClearCart({ reference }: { reference: string }) {
  const { hydrated, clear } = useCart();
  useEffect(() => {
    if (!hydrated) return;
    const key = `otp-paid-${reference}`;
    try {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, "1");
    } catch {
      // storage unavailable: clearing is still right, the cart doesn't persist either
    }
    clear();
    // `clear` changes identity with every cart change; the reference is what matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, reference]);
  return null;
}
