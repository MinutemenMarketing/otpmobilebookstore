"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const POLL_MS = 2000;
const PATIENCE_MS = 60_000;

/** Clover's notice usually beats the shopper back here. When it doesn't, this swaps in the receipt once it lands. */
export function AwaitConfirmation({ reference }: { reference: string }) {
  const router = useRouter();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let stopped = false;
    const started = Date.now();
    async function check() {
      try {
        const response = await fetch("/api/checkout/status", { cache: "no-store" });
        const { state } = (await response.json()) as { state: string };
        if (stopped) return;
        if (state !== "confirming") return router.refresh();
      } catch {
        // offline or a bad connection: keep asking
      }
      if (stopped) return;
      const late = Date.now() - started > PATIENCE_MS;
      if (late) setSlow(true);
      timer = window.setTimeout(check, late ? POLL_MS * 5 : POLL_MS);
    }
    let timer = window.setTimeout(check, POLL_MS);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [router]);

  return (
    <div role="status">
      <h1 className="font-display text-2xl font-bold text-ink">
        {slow ? "We can't confirm this payment yet." : "Confirming your payment…"}
      </h1>
      <p className="mx-auto mt-2 max-w-[48ch] font-body text-sm text-ink-soft">
        {slow
          ? "Please don't pay again. We're still waiting for Clover, and we've put your books aside. Keep the order number below."
          : "Clover is sending us the result. Please don't pay again."}
      </p>
      <p className="tabular mt-4 font-body text-sm font-semibold text-ink">{reference}</p>
    </div>
  );
}
