"use client";

import Link from "next/link";
import { useState } from "react";
import { useCart } from "@/lib/cart-context";
import type { LineIssue } from "@/lib/checkout/pricing";
import { formatCents } from "@/lib/money";
import { OrderSummary } from "./OrderSummary";

function describeIssue(issue: LineIssue): string {
  if (issue.kind === "price_changed") return `is now ${formatCents(issue.unitPriceCents ?? 0)}.`;
  if (issue.kind === "unavailable") return "can't be bought online right now.";
  return issue.available ? `has only ${issue.available} left.` : "just sold out.";
}

export function CheckoutFlow({
  open,
  canceled,
  setupNeeded,
}: {
  open: boolean;
  canceled: boolean;
  setupNeeded: string[];
}) {
  const { lines, subtotalCents, hydrated, applyIssues } = useCart();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<LineIssue[]>([]);

  async function handleCheckout() {
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: lines.map(({ lineId, quantity, unitPriceCents }) => ({ lineId, quantity, unitPriceCents })),
        }),
      });
      const result = (await response.json()) as { url?: string; issues?: LineIssue[] };
      if (response.ok && result.url) {
        window.location.assign(result.url);
        return; // stay disabled while the browser leaves
      }
      if (result.issues) setIssues(result.issues);
      else setError("We couldn't open the payment page. You haven't been charged. Please try again in a minute.");
    } catch {
      setError("We couldn't reach the store. You haven't been charged. Check your connection and try again.");
    }
    setSubmitting(false);
  }

  if (!hydrated) return <div className="py-24" aria-busy="true" />;

  if (lines.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <h1 className="font-display text-xl font-bold text-ink">Your cart is empty.</h1>
        <p className="font-body text-sm text-ink-soft">Add a book before checking out.</p>
        <Link
          href="/"
          className="inline-flex h-12 items-center bg-ink px-6 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange"
        >
          Shop books
        </Link>
      </div>
    );
  }

  const changed = issues.flatMap((issue) => {
    const line = lines.find((l) => l.lineId === issue.lineId);
    return line ? [{ issue, title: line.title }] : [];
  });

  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-6">
      <div>
        <h1 className="mb-1 font-display text-2xl font-bold text-ink">Review your order</h1>
        <p className="font-body text-sm text-ink-soft">
          You&apos;ll enter your address and card on Stripe&apos;s secure payment page.
        </p>
      </div>

      {canceled && (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Checkout canceled. You weren&apos;t charged, and your cart is still here.
        </p>
      )}

      {changed.length > 0 && (
        <div role="alert" className="flex flex-col gap-3 border border-tomato-red bg-cream-high px-4 py-3">
          <ul className="flex flex-col gap-1 font-body text-sm text-ink">
            {changed.map(({ issue, title }) => (
              <li key={issue.lineId}>
                <strong>{title}</strong> {describeIssue(issue)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              applyIssues(issues);
              setIssues([]);
            }}
            className="h-11 self-start border border-ink px-5 font-body text-sm font-semibold text-ink transition-colors hover:bg-ink hover:text-cream"
          >
            Update my cart
          </button>
        </div>
      )}

      <OrderSummary lines={lines} subtotalCents={subtotalCents} />

      {error && (
        <p role="alert" className="font-body text-sm font-semibold text-tomato-red">
          {error}
        </p>
      )}

      {open ? (
        <button
          type="button"
          onClick={handleCheckout}
          disabled={submitting || changed.length > 0}
          className="h-12 bg-ink px-8 font-body text-sm font-semibold text-cream transition-colors hover:bg-burnt-orange disabled:opacity-60"
        >
          {submitting ? "Opening payment page…" : "Continue to payment"}
        </button>
      ) : (
        <p role="status" className="border border-line bg-cream-high px-4 py-3 font-body text-sm text-ink">
          Online checkout isn&apos;t open yet. Your cart will stay saved on this device.
          {setupNeeded.length > 0 && (
            <span className="mt-1 block text-ink-soft">Preview only. Still missing: {setupNeeded.join(", ")}.</span>
          )}
        </p>
      )}
    </div>
  );
}
